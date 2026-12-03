#!/usr/bin/env python3
import importlib.util
from pathlib import Path
import subprocess
import tempfile
import unittest

spec = importlib.util.spec_from_file_location("facebook_proxy", Path(__file__).with_name("configure-facebook-proxy.py"))
proxy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(proxy)

CONFIG = '''# Certbot file with braces in comments { }
server {
  listen 443 ssl;
  server_name accounts.opensocial.online;
  ssl_certificate /etc/letsencrypt/live/accounts.opensocial.online/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/accounts.opensocial.online/privkey.pem;
  location / { proxy_pass http://127.0.0.1:8791; }
}
server {
  listen 80;
  server_name accounts.opensocial.online;
  if ($host = accounts.opensocial.online) { return 301 https://$host$request_uri; }
  return 404;
}
server { listen 443 ssl; server_name example.com; return 200 "text with } and {"; }
'''


class ConfigureFacebookProxyTest(unittest.TestCase):
    def test_only_accounts_blocks_change_and_tls_remains_exact(self):
        changed = proxy.patch_site(CONFIG)
        self.assertEqual(changed.count(proxy.INCLUDE), 2)
        self.assertEqual(changed.replace("\n    # Keep Facebook OAuth authorization codes out of access logs.\n    " + proxy.INCLUDE + "\n", ""), CONFIG)
        self.assertEqual(proxy.patch_site(changed), changed)

    def test_existing_secure_inline_template_and_quoted_directives(self):
        template = Path(__file__).with_name("nginx.conf").read_text()
        self.assertEqual(proxy.patch_site(template), template)
        quoted = 'server { server_name "accounts.opensocial.online"; return 200 "quoted } ;"; }'
        self.assertEqual(proxy.patch_site(quoted).count(proxy.INCLUDE), 1)

    def test_conflicting_callback_or_wrong_site_refuses(self):
        for text in ('server { server_name other.example; }',
                     'server { server_name accounts.opensocial.online; location = /api/accounts/facebook/callback { proxy_pass http://wrong; } }',
                     'server { server_name accounts.opensocial.online;'):
            with self.subTest(text=text), self.assertRaises(ValueError):
                proxy.patch_site(text)

    def test_existing_x_callback_protection_is_preserved(self):
        x_include = "include /etc/nginx/snippets/osp-x-callback.conf;"
        initial = CONFIG.replace("  listen 443 ssl;", "  " + x_include + "\n  listen 443 ssl;", 1)
        changed = proxy.patch_site(initial)
        self.assertEqual(changed.count(x_include), 1)
        self.assertEqual(changed.count(proxy.INCLUDE), 2)
        self.assertEqual(proxy.patch_site(changed), changed)

    def fixture(self):
        temporary = tempfile.TemporaryDirectory(); self.addCleanup(temporary.cleanup)
        root = Path(temporary.name)
        site = root / "available"; site.write_text(CONFIG); site.chmod(0o644)
        link = root / "enabled"; link.symlink_to(site)
        return root, site, link, root / "snippets/callback.conf", root / "backups"

    def test_installs_validates_reloads_and_preserves_site_symlink(self):
        root, site, link, snippet, backups = self.fixture()
        calls = []
        def run(args, check): calls.append(args)
        proxy.configure(link, snippet, backups, run)
        self.assertTrue(link.is_symlink())
        self.assertIn(proxy.INCLUDE, site.read_text())
        self.assertEqual(site.stat().st_mode & 0o777, 0o644)
        self.assertEqual(calls, [["nginx", "-t"], ["nginx", "-t"], ["systemctl", "reload", "nginx"]])
        backup, = backups.iterdir()
        self.assertEqual((backup / "accounts-site.conf").read_text(), CONFIG)
        self.assertEqual(backup.stat().st_mode & 0o777, 0o700)
        self.assertEqual((backup / "accounts-site.conf").stat().st_mode & 0o777, 0o600)
        self.assertIn("access_log off;", snippet.read_text())
        self.assertIn("error_log /dev/null crit;", snippet.read_text())

    def test_bad_new_config_and_failed_reload_restore_previous_files(self):
        for failure in (2, 3):
            with self.subTest(failure=failure):
                root, site, link, snippet, backups = self.fixture()
                snippet.parent.mkdir(); snippet.write_text("# original snippet\n")
                calls = []
                def run(args, check):
                    calls.append(args)
                    if len(calls) == failure:
                        raise subprocess.CalledProcessError(1, args)
                with self.assertRaises(subprocess.CalledProcessError):
                    proxy.configure(link, snippet, backups, run)
                self.assertEqual(site.read_text(), CONFIG)
                self.assertEqual(snippet.read_text(), "# original snippet\n")
                self.assertTrue(link.is_symlink())
                self.assertEqual(calls[-2:], [["nginx", "-t"], ["systemctl", "reload", "nginx"]])

    def test_existing_invalid_config_is_not_changed(self):
        root, site, link, snippet, backups = self.fixture()
        def fail(args, check): raise subprocess.CalledProcessError(1, args)
        with self.assertRaises(subprocess.CalledProcessError):
            proxy.configure(link, snippet, backups, fail)
        self.assertEqual(site.read_text(), CONFIG)
        self.assertFalse(snippet.exists()); self.assertFalse(backups.exists())


if __name__ == "__main__":
    unittest.main(verbosity=2)
