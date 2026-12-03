#!/usr/bin/env python3
"""Add callback-only log suppression to the existing Certbot-managed site.

Run with sudo; this never replaces the complete nginx configuration or TLS setup.
"""
import os
import fcntl
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

SITE = Path("/etc/nginx/sites-enabled/osp-accounts")
SNIPPET = Path("/etc/nginx/snippets/osp-facebook-callback.conf")
BACKUPS = Path("/var/backups/osp")
INCLUDE = "include /etc/nginx/snippets/osp-facebook-callback.conf;"
CALLBACK = "/api/accounts/facebook/callback"
# Tokenize comments and quoted strings before considering braces/semicolons.
TOKENS = re.compile(r'''\s+|\#[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[{};]|[^\s{};#"']+''')


def patch_site(text):
    tokens = [(m.group(), m.start(), m.end()) for m in TOKENS.finditer(text)
              if not m.group().isspace() and not m.group().startswith("#")]
    stack, header, blocks = [], [], []
    for value, start, end in tokens:
        if value == "{":
            block = {"header": header, "start": start, "body": end,
                     "statements": [], "children": []}
            if stack:
                stack[-1]["children"].append(block)
            stack.append(block)
            header = []
        elif value == "}":
            if not stack or header:
                raise ValueError("Could not safely parse the accounts nginx site.")
            block = stack.pop()
            block["end"] = start
            blocks.append(block)
            header = []
        elif value == ";":
            if stack:
                stack[-1]["statements"].append(header)
            header = []
        else:
            header.append(value.strip('"\''))
    if stack or header:
        raise ValueError("Could not safely parse the accounts nginx site.")
    selected = [b for b in blocks if b["header"] == ["server"] and any(
        s and s[0] == "server_name" and "accounts.opensocial.online" in s[1:]
        for s in b["statements"])]
    if not selected:
        raise ValueError("No accounts.opensocial.online server block was found; no configuration was changed.")
    insertions = []
    for block in selected:
        if any(s == ["include", str(SNIPPET)] for s in block["statements"]):
            continue
        existing = [c for c in block["children"] if c["header"][:1] == ["location"] and CALLBACK in c["header"]]
        if existing:
            if len(existing) == 1 and existing[0]["header"] == ["location", "=", CALLBACK] and ["access_log", "off"] in existing[0]["statements"] and ["error_log", "/dev/null", "crit"] in existing[0]["statements"]:
                continue
            raise ValueError("An existing Facebook callback location needs manual review; no configuration was changed.")
        insertions.append(block["body"])
    for position in sorted(insertions, reverse=True):
        text = text[:position] + "\n    # Keep Facebook OAuth authorization codes out of access logs.\n    " + INCLUDE + "\n" + text[position:]
    return text


def atomic_write(path, data, mode):
    fd, name = tempfile.mkstemp(prefix=".osp-facebook-", dir=path.parent)
    try:
        with os.fdopen(fd, "wb") as output:
            output.write(data)
            output.flush()
            os.fsync(output.fileno())
        os.chmod(name, mode)
        os.replace(name, path)
    finally:
        Path(name).unlink(missing_ok=True)


def configure(site=SITE, snippet=SNIPPET, backups=BACKUPS, run=subprocess.run):
    site = site.resolve(strict=True)  # Preserve the sites-enabled symlink.
    original = site.read_bytes()
    revised = patch_site(original.decode("utf-8")).encode("utf-8")
    template = Path(__file__).with_name("nginx-facebook-callback.conf").read_bytes()
    # Validate the existing setup before touching it.
    run(["nginx", "-t"], check=True)
    previous_snippet = snippet.read_bytes() if snippet.exists() else None
    if revised == original and previous_snippet == template:
        print("Facebook callback access-log protection is already configured.")
        return
    backups.mkdir(mode=0o700, parents=True, exist_ok=True)
    backup = Path(tempfile.mkdtemp(prefix="facebook-nginx-", dir=backups))
    os.chmod(backup, 0o700)
    shutil.copy2(site, backup / "accounts-site.conf")
    os.chmod(backup / "accounts-site.conf", 0o600)
    if previous_snippet is not None:
        (backup / "previous-snippet.conf").write_bytes(previous_snippet)
        os.chmod(backup / "previous-snippet.conf", 0o600)
    site_mode = site.stat().st_mode & 0o777
    snippet_mode = snippet.stat().st_mode & 0o777 if previous_snippet is not None else 0o644
    snippet.parent.mkdir(mode=0o755, parents=True, exist_ok=True)
    try:
        atomic_write(snippet, template, snippet_mode)
        atomic_write(site, revised, site_mode)
        run(["nginx", "-t"], check=True)
        run(["systemctl", "reload", "nginx"], check=True)
    except BaseException:
        atomic_write(site, original, site_mode)
        if previous_snippet is None:
            snippet.unlink(missing_ok=True)
        else:
            atomic_write(snippet, previous_snippet, snippet_mode)
        try:
            run(["nginx", "-t"], check=True)
            run(["systemctl", "reload", "nginx"], check=True)
        except BaseException:
            print("Previous files restored, but nginx needs attention. Check sudo nginx -t.")
        print(f"Facebook proxy setup failed; previous files restored. Backup: {backup}")
        raise
    print("Facebook callback access-log protection enabled; existing HTTPS configuration preserved.")
    print(f"Backup: {backup}")


if __name__ == "__main__":
    if os.geteuid() != 0:
        raise SystemExit("Run this script with sudo python3.")
    try:
        with open("/run/lock/osp-facebook-proxy.lock", "w") as lock:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                raise SystemExit("Another Facebook proxy configuration update is running.")
            configure()
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        raise SystemExit(str(error))
