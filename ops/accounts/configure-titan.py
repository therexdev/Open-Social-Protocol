#!/usr/bin/env python3
"""Set Titan SMTP credentials locally without printing or shell-expanding them."""
import argparse
import getpass
import os
from pathlib import Path
import re
import stat
import sys
import tempfile
from urllib.parse import quote
import warnings

CONFIG_PATH = Path("/etc/osp/accounts.env")


class ConfigError(Exception):
    pass


def build_smtp_url(email: str, password: str) -> str:
    if not re.fullmatch(r"[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", email):
        raise ConfigError("Enter a valid Titan mailbox address.")
    if not password:
        raise ConfigError("The Titan password must not be empty.")
    return f"smtps://{quote(email, safe='')}:{quote(password, safe='')}@smtp.titan.email:465"


def rewrite_env(original: bytes, email: str, password: str) -> bytes:
    url = build_smtp_url(email, password)
    try:
        content = original.decode("utf-8")
    except UnicodeError:
        raise ConfigError("The existing environment file is not UTF-8.") from None
    values = {
        "OSP_ACCOUNTS_SMTP_URL": url,
        "OSP_ACCOUNTS_MAIL_FROM": f"Open Social <{email}>",
    }
    seen = set()
    output = []
    for line in content.splitlines(keepends=True):
        body = line.rstrip("\r\n")
        if not body.strip() or body.lstrip().startswith("#"):
            output.append(line)
            continue
        match = re.fullmatch(r"\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)", body)
        if not match:
            raise ConfigError("The environment file contains an unsupported or multiline setting. Nothing was changed.")
        key, value = match.groups()
        value = value.lstrip()
        if value.startswith(("'", '"')):
            closing = False
            escaped = False
            for char in value[1:]:
                if escaped:
                    escaped = False
                elif char == "\\":
                    escaped = True
                elif char == value[0]:
                    closing = True
                    break
            if not closing:
                raise ConfigError("Multiline quoted settings require manual review. Nothing was changed.")
        if key not in values:
            output.append(line)
        elif key not in seen:
            ending = "\r\n" if line.endswith("\r\n") else "\n"
            output.append(f"{key}='{values[key]}'{ending}")
            seen.add(key)
    result = "".join(output)
    for key, value in values.items():
        if key not in seen:
            if result and not result.endswith("\n"):
                result += "\n"
            result += f"{key}='{value}'\n"
    return result.encode("utf-8")


def write_private_temp(directory: Path, prefix: str, data: bytes) -> Path:
    fd, name = tempfile.mkstemp(dir=directory, prefix=prefix)
    path = Path(name)
    try:
        with os.fdopen(fd, "wb") as stream:
            os.fchmod(stream.fileno(), 0o600)
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
    except BaseException:
        path.unlink(missing_ok=True)
        raise
    return path


def update_config(path: Path, email: str, password: str) -> Path:
    if not stat.S_ISREG(path.lstat().st_mode):
        raise ConfigError("Expected a regular accounts.env file; refusing a symbolic link or other file type.")
    original = path.read_bytes()
    updated = rewrite_env(original, email, password)
    backup = write_private_temp(path.parent, "accounts.env.before-titan-", original)
    replacement = write_private_temp(path.parent, ".accounts.env-titan-", updated)
    try:
        if path.is_symlink() or path.read_bytes() != original:
            raise ConfigError("The environment file changed during this update. Please retry.")
        os.replace(replacement, path)
        fd = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)
    finally:
        replacement.unlink(missing_ok=True)
    return backup


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--email", required=True, help="Titan sending mailbox")
    args = parser.parse_args()
    if os.geteuid() != 0:
        raise ConfigError("Run this helper with sudo python3.")
    if not sys.stdin.isatty():
        raise ConfigError("Run from an interactive terminal so the password can be entered privately.")
    os.umask(0o077)
    path = CONFIG_PATH
    if not stat.S_ISREG(path.lstat().st_mode):
        raise ConfigError("Expected a regular accounts.env file.")
    rewrite_env(path.read_bytes(), args.email, "preflight-check")
    warnings.simplefilter("error", getpass.GetPassWarning)
    password = getpass.getpass("Titan mailbox/app password (hidden): ")
    confirmation = getpass.getpass("Enter the same password again (hidden): ")
    if password != confirmation:
        raise ConfigError("The passwords did not match. Nothing was changed.")
    backup = update_config(path, args.email, password)
    print("Titan SMTP settings saved. Other account settings were preserved.")
    print(f"Private configuration backup: {backup}")


if __name__ == "__main__":
    try:
        main()
    except ConfigError as exc:
        sys.exit(str(exc))
    except (OSError, UnicodeError, getpass.GetPassWarning):
        sys.exit("Could not complete the configuration update. Check file access and terminal availability; keep the existing master key.")
    except (KeyboardInterrupt, EOFError):
        sys.exit("Configuration cancelled.")
