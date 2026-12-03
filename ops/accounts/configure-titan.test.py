#!/usr/bin/env python3
"""Test Titan configuration changes locally; no real credentials or services.

Run: python3 ops/accounts/configure-titan.test.py
"""
from contextlib import redirect_stderr, redirect_stdout
import getpass
import importlib.util
import io
import os
from pathlib import Path
import re
import subprocess
import tempfile
import unittest
from unittest.mock import patch
from urllib.parse import unquote, urlsplit
import warnings

SPEC = importlib.util.spec_from_file_location("configure_titan", Path(__file__).with_name("configure-titan.py"))
titan = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(titan)

EMAIL = "accounts+test@opensocial.online"
PASSWORD = "p@ss:/?#%$'\"\\ word+=;!雪🔑"
ORIGINAL = (
    b"# Keep the encryption key and OAuth identity exactly as they are.\r\n"
    b"OSP_ACCOUNTS_MASTER_KEY=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef\r\n"
    b"export OSP_ACCOUNTS_GOOGLE_CLIENT_ID = 'existing-google.apps.example'\r\n"
    b"\r\n"
    b"OSP_ACCOUNTS_SMTP_URL=previous-invalid-value\r\n"
    b"OTHER=\"preserve ${LITERAL} and \\\"quotes\\\"\" # comment\r\n"
    b"OSP_ACCOUNTS_MAIL_FROM='Old Sender <old@example.com>'\r\n"
    b"# OSP_ACCOUNTS_SMTP_URL is deliberately mentioned in a comment.\r\n"
    b"LAST=unchanged"
)
TARGET_LINE = re.compile(rb"\s*(?:export\s+)?OSP_ACCOUNTS_(?:SMTP_URL|MAIL_FROM)\s*=")


def unrelated_lines(value):
    return [line for line in value.splitlines(keepends=True) if not TARGET_LINE.match(line)]


class TitanConfigurationTest(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory(prefix="osp-titan-test-")
        self.addCleanup(scratch.cleanup)
        self.directory = Path(scratch.name)
        self.path = self.directory / "accounts.env"
        self.path.write_bytes(ORIGINAL)
        # The result and backup must both become private, regardless of old mode.
        self.path.chmod(0o644)

    def test_exotic_password_is_encoded_and_round_trips(self):
        url = titan.build_smtp_url(EMAIL, PASSWORD)
        parsed = urlsplit(url)
        self.assertEqual(parsed.scheme, "smtps")
        self.assertEqual(parsed.hostname, "smtp.titan.email")
        self.assertEqual(parsed.port, 465)
        self.assertEqual(unquote(parsed.username), EMAIL)
        self.assertEqual(unquote(parsed.password), PASSWORD)
        self.assertEqual((parsed.path, parsed.query, parsed.fragment), ("", "", ""))
        output = titan.rewrite_env(ORIGINAL, EMAIL, PASSWORD)
        line = next(line for line in output.decode().splitlines() if line.startswith("OSP_ACCOUNTS_SMTP_URL="))
        assignment = line.split("=", 1)[1]
        self.assertTrue(assignment.startswith("'") and assignment.endswith("'"))
        self.assertEqual(assignment[1:-1], url)
        for unsafe in ("$", "'", '"', "\\", " "):
            self.assertNotIn(unsafe, assignment[1:-1])
        self.assertNotIn(PASSWORD.encode(), output)

    def test_unrelated_bytes_and_line_endings_are_preserved(self):
        rewritten = titan.rewrite_env(ORIGINAL, EMAIL, PASSWORD)
        self.assertEqual(unrelated_lines(rewritten), unrelated_lines(ORIGINAL))
        self.assertIn(b"OSP_ACCOUNTS_MAIL_FROM='Open Social <accounts+test@opensocial.online>'\r\n", rewritten)
        self.assertTrue(rewritten.endswith(b"LAST=unchanged"))
        self.assertEqual(titan.rewrite_env(rewritten, EMAIL, PASSWORD), rewritten)

    def test_duplicate_targets_collapse_and_missing_targets_get_separate_lines(self):
        original = ORIGINAL + (
            b"\n export OSP_ACCOUNTS_SMTP_URL = old-duplicate\n"
            b"OSP_ACCOUNTS_MAIL_FROM=old-duplicate\n"
        )
        rewritten = titan.rewrite_env(original, EMAIL, PASSWORD)
        targets = [line for line in rewritten.splitlines() if TARGET_LINE.match(line)]
        self.assertEqual(len(targets), 2)
        self.assertEqual(unrelated_lines(rewritten), unrelated_lines(original))
        missing = b"# fixture\r\nOSP_ACCOUNTS_MASTER_KEY=exact-no-final-newline"
        appended = titan.rewrite_env(missing, EMAIL, PASSWORD)
        self.assertTrue(appended.startswith(missing + b"\nOSP_ACCOUNTS_SMTP_URL="))
        self.assertEqual(len([line for line in appended.splitlines() if TARGET_LINE.match(line)]), 2)

    def test_malformed_or_multiline_settings_are_rejected_without_changes(self):
        fixtures = (
            b"OSP_ACCOUNTS_SMTP_URL smtps://missing-equals\n",
            b"OSP_ACCOUNTS_SMTP_URL='first line\nsecond line'\n",
            b'UNRELATED="unterminated\n',
            b'UNRELATED="only escaped closing quote\\"\n',
            b"not an environment assignment\n",
            b"UNRELATED=\xff\n",
        )
        for original in fixtures:
            with self.subTest(original=original):
                self.path.write_bytes(original)
                with self.assertRaises(titan.ConfigError):
                    titan.update_config(self.path, EMAIL, PASSWORD)
                self.assertEqual(self.path.read_bytes(), original)
                self.assertEqual(list(self.directory.iterdir()), [self.path])

    def test_invalid_mailbox_and_empty_password_are_rejected(self):
        for email, password in (("bad-address", PASSWORD), ("a@example.com\nOTHER=x", PASSWORD), (EMAIL, "")):
            with self.subTest(email=email):
                with self.assertRaises(titan.ConfigError):
                    titan.update_config(self.path, email, password)
                self.assertEqual(self.path.read_bytes(), ORIGINAL)
                self.assertEqual(list(self.directory.iterdir()), [self.path])

    def test_update_is_atomic_private_backed_up_and_has_no_service_side_effect(self):
        inode_before = self.path.stat().st_ino
        output = io.StringIO()
        with redirect_stdout(output), redirect_stderr(output), \
                patch.object(subprocess, "run", side_effect=AssertionError("No external services")), \
                patch.object(subprocess, "Popen", side_effect=AssertionError("No external services")), \
                patch.object(os, "system", side_effect=AssertionError("No shell commands")):
            backup = titan.update_config(self.path, EMAIL, PASSWORD)
        self.assertEqual(output.getvalue(), "")
        self.assertNotEqual(self.path.stat().st_ino, inode_before)
        self.assertEqual(self.path.read_bytes(), titan.rewrite_env(ORIGINAL, EMAIL, PASSWORD))
        self.assertEqual(backup.read_bytes(), ORIGINAL)
        self.assertEqual(backup.parent, self.directory)
        for file in (self.path, backup):
            self.assertEqual(file.stat().st_mode & 0o777, 0o600)
        first_update = self.path.read_bytes()
        second_backup = titan.update_config(self.path, EMAIL, "different-password")
        self.assertNotEqual(second_backup, backup)
        self.assertEqual(second_backup.read_bytes(), first_update)
        self.assertEqual(backup.read_bytes(), ORIGINAL)
        self.assertEqual(set(self.directory.iterdir()), {self.path, backup, second_backup})

    def test_failed_atomic_replace_keeps_original_and_private_backup(self):
        with patch.object(titan.os, "replace", side_effect=OSError("mocked replace failure")):
            with self.assertRaises(OSError):
                titan.update_config(self.path, EMAIL, PASSWORD)
        self.assertEqual(self.path.read_bytes(), ORIGINAL)
        backups = list(self.directory.glob("accounts.env.before-titan-*"))
        self.assertEqual(len(backups), 1)
        self.assertEqual(backups[0].read_bytes(), ORIGINAL)
        self.assertEqual(backups[0].stat().st_mode & 0o777, 0o600)
        self.assertEqual(set(self.directory.iterdir()), {self.path, backups[0]})

    def test_concurrent_change_is_preserved_instead_of_overwritten(self):
        original_write = titan.write_private_temp
        newer = ORIGINAL + b"\nADDED_BY_ANOTHER_PROCESS=keep-me\n"

        def change_during_write(directory, prefix, data):
            result = original_write(directory, prefix, data)
            if prefix == ".accounts.env-titan-":
                self.path.write_bytes(newer)
            return result

        with patch.object(titan, "write_private_temp", side_effect=change_during_write):
            with self.assertRaisesRegex(titan.ConfigError, "changed during"):
                titan.update_config(self.path, EMAIL, PASSWORD)
        self.assertEqual(self.path.read_bytes(), newer)
        self.assertFalse(list(self.directory.glob(".accounts.env-titan-*")))

    def test_symlink_is_rejected_without_changing_its_target(self):
        link = self.directory / "linked.env"
        link.symlink_to(self.path)
        with self.assertRaises(titan.ConfigError):
            titan.update_config(link, EMAIL, PASSWORD)
        self.assertEqual(self.path.read_bytes(), ORIGINAL)
        self.assertTrue(link.is_symlink())
        self.assertEqual(set(self.directory.iterdir()), {self.path, link})

    def run_main(self, *, passwords=(PASSWORD, PASSWORD), root=True, terminal=True, warning=False):
        output = io.StringIO()

        def warn_no_echo(_prompt):
            warnings.warn("Mock terminal cannot disable echo", getpass.GetPassWarning)
            raise AssertionError("Never fall back to reading an echoed password")

        old_umask = os.umask(0o022)
        try:
            with redirect_stdout(output), redirect_stderr(output), warnings.catch_warnings(), \
                    patch.object(titan, "CONFIG_PATH", self.path), \
                    patch.object(titan.sys, "argv", ["configure-titan.py", "--email", EMAIL]), \
                    patch.object(titan.os, "geteuid", return_value=0 if root else 1000), \
                    patch.object(titan.sys.stdin, "isatty", return_value=terminal), \
                    patch.object(titan.getpass, "getpass", side_effect=warn_no_echo if warning else passwords) as prompt:
                try:
                    titan.main()
                except BaseException as error:
                    return error, output.getvalue(), prompt.call_count
                return None, output.getvalue(), prompt.call_count
        finally:
            os.umask(old_umask)

    def test_main_prompts_twice_and_does_not_print_secrets(self):
        error, output, prompts = self.run_main()
        self.assertIsNone(error)
        self.assertEqual(prompts, 2)
        self.assertIn("settings saved", output)
        for secret in (PASSWORD, titan.build_smtp_url(EMAIL, PASSWORD), "0123456789abcdef", "existing-google"):
            self.assertNotIn(secret, output)
        self.assertEqual(self.path.read_bytes(), titan.rewrite_env(ORIGINAL, EMAIL, PASSWORD))

    def test_main_refuses_nonroot_nonterminal_mismatch_and_echo_fallback(self):
        cases = (
            ({"root": False}, titan.ConfigError, 0),
            ({"terminal": False}, titan.ConfigError, 0),
            ({"passwords": (PASSWORD, "mismatch")}, titan.ConfigError, 2),
            ({"warning": True}, getpass.GetPassWarning, 1),
        )
        for arguments, error_type, expected_prompts in cases:
            with self.subTest(arguments=arguments):
                error, output, prompts = self.run_main(**arguments)
                self.assertIsInstance(error, error_type)
                self.assertEqual(prompts, expected_prompts)
                self.assertEqual(self.path.read_bytes(), ORIGINAL)
                self.assertEqual(list(self.directory.iterdir()), [self.path])
                self.assertNotIn(PASSWORD, output + str(error))


if __name__ == "__main__":
    unittest.main(verbosity=2)
