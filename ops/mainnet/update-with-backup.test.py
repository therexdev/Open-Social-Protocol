#!/usr/bin/env python3
"""Exercise deployment ordering/failure recovery without Docker, root, or networking.

Only the temporary copy's privilege guard and machine-specific /etc, /var/backups,
/run/lock paths are replaced. All external service commands use explicit fakes.
Run: python3 ops/mainnet/update-with-backup.test.py
"""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

SCRIPT = Path(__file__).with_name("update-with-backup.sh")
INDEXER = "a" * 12
SPONSOR = "b" * 12
FAKE = r'''#!/usr/bin/env python3
import json, os, pathlib, sys
name = pathlib.Path(sys.argv[0]).name
args = sys.argv[1:]
scenario = os.environ['OSP_TEST_SCENARIO']
with open(os.environ['OSP_TEST_LOG'], 'a') as f:
    f.write(json.dumps([name, *args]) + '\n')
def finish(code=0, text=''):
    if text: print(text)
    sys.exit(code)
if name == 'sleep': finish()
if name == 'curl':
    failed = scenario == 'health_failure' or (
        scenario == 'sponsor_health_failure' and any(':8790/' in arg for arg in args)
    )
    finish(22 if failed else 0, '{"ok":true}')
if name != 'docker': finish(99, 'Unexpected executable')
if args[0] == 'ps':
    service = 'indexer' if any('service=indexer' in a for a in args) else 'sponsor'
    if scenario == 'missing_container' and service == 'indexer': finish()
    if scenario == 'duplicate_container' and service == 'indexer': finish(0, 'a'*12 + '\n' + 'c'*12)
    finish(0, ('a' if service == 'indexer' else 'b') * 12)
if args[0] == 'inspect':
    service = 'indexer' if args[1] == 'a'*12 else 'sponsor'
    fmt = args[args.index('--format') + 1]
    if '.Env' in fmt: finish(98, 'Runtime secrets must never be inspected')
    if '.Mounts' in fmt:
        finish(0, 'bind:' if scenario == 'mount_mismatch' and service == 'indexer' else 'volume:osp-mainnet_mainnet-' + service)
    if fmt == '{{.Image}}': finish(0, 'sha256:missing-indexer' if service == 'indexer' else 'sha256:present-sponsor')
    finish(97, 'Unexpected inspect format')
if args[:2] == ['image', 'inspect']:
    finish(1 if args[2] == 'sha256:missing-indexer' and scenario != 'both_images_present' else 0)
if args[:2] == ['image', 'tag']: finish()
if args[:2] == ['container', 'export']:
    if scenario == 'export_failure': finish(31)
    pathlib.Path(args[args.index('--output') + 1]).write_bytes(b'mocked private root filesystem')
    finish()
if args[:2] == ['image', 'import']:
    if scenario == 'import_failure': finish(32)
    finish(0, 'sha256:reconstructed-image')
if args[0] == 'run':
    new = 'osp-mainnet-services:local' in args
    if scenario == 'recovery_smoke_failure' and not new: finish(33)
    if scenario == 'new_smoke_failure' and new: finish(34)
    finish(0, 'runtime ready')
if args[0] == 'stop': finish(35 if scenario == 'stop_failure' else 0)
if args[0] == 'cp':
    if scenario == 'copy_failure': finish(36)
    dest = pathlib.Path(args[-1]); dest.mkdir()
    (dest / 'database.sqlite').write_text('database')
    (dest / 'database.sqlite-wal').write_text('wal')
    finish()
if args[0] == 'compose':
    if 'config' in args: finish()
    if 'build' in args: finish(37 if scenario == 'build_failure' else 0)
    if 'logs' in args: finish(0, 'diagnostic application logs')
    if 'up' in args:
        rollback = any(a.endswith('rollback.compose.yml') for a in args)
        if scenario == 'rollback_failure': finish(39 if rollback else 38)
        if scenario == 'start_failure' and not rollback: finish(38)
        finish()
finish(96, 'Unexpected docker command: ' + repr(args))
'''


class DeploymentBackupTest(unittest.TestCase):
    def run_helper(self, scenario="normal"):
        scratch = tempfile.TemporaryDirectory(prefix="osp-deploy-test-")
        self.addCleanup(scratch.cleanup)
        root = Path(scratch.name)
        source = root / "source"
        (source / "ops/mainnet").mkdir(parents=True)
        (source / "apps/accounts/src").mkdir(parents=True)
        (source / "apps/web/public").mkdir(parents=True)
        shutil.copyfile(SCRIPT.with_name("compose.yml"), source / "ops/mainnet/compose.yml")
        (source / "apps/accounts/src/server.mjs").write_text("// fixture\n")
        release = "wrong-release" if scenario == "release_mismatch" else "2026-12-02-accounts-performance-0.8.1"
        (source / "apps/web/public/release.json").write_text(json.dumps({"release": release}) + "\n")
        etc = root / "etc/osp"; etc.mkdir(parents=True)
        for service in ("indexer", "sponsor"):
            (etc / f"mainnet-{service}.env").write_text("TEST_SECRET=NEVER_ECHO_THIS_TEST_SECRET\n")
        (root / "run/lock").mkdir(parents=True)
        content = SCRIPT.read_text()
        self.assertIn("if (( EUID != 0 )); then", content)
        content = content.replace("if (( EUID != 0 )); then", "if false; then", 1)
        for original in ("/etc/osp", "/var/backups/osp", "/run/lock"):
            content = content.replace(original, str(root) + original)
        script = root / "run.sh"; script.write_text(content)
        binaries = root / "bin"; binaries.mkdir()
        for executable in ("docker", "curl", "sleep"):
            path = binaries / executable; path.write_text(FAKE); path.chmod(0o755)
        log = root / "calls.jsonl"
        env = os.environ.copy()
        env.update(PATH=f"{binaries}:{env['PATH']}", OSP_TEST_SCENARIO=scenario, OSP_TEST_LOG=str(log))
        result = subprocess.run(["bash", str(script), str(source)], text=True, capture_output=True, env=env, timeout=20)
        calls = [json.loads(line) for line in log.read_text().splitlines()] if log.exists() else []
        self.assertNotIn("NEVER_ECHO_THIS_TEST_SECRET", result.stdout + result.stderr)
        # No mutation of the real server or unexpected reliance on container metadata.
        self.assertFalse(any(call[:2] == ["docker", "commit"] for call in calls))
        self.assertFalse(any(".Env" in arg for call in calls for arg in call))
        self.assertFalse(any(call[:2] == ["docker", "start"] for call in calls))
        return result, calls, root

    def test_missing_image_is_exported_and_both_databases_copied_before_replacement(self):
        result, calls, root = self.run_helper()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("Backend update completed", result.stdout)
        index = lambda predicate: next(i for i, call in enumerate(calls) if predicate(call))
        export = index(lambda c: c[:3] == ["docker", "container", "export"])
        imp = index(lambda c: c[:3] == ["docker", "image", "import"])
        build = index(lambda c: c[:2] == ["docker", "compose"] and "build" in c)
        stop = index(lambda c: c[:2] == ["docker", "stop"])
        copies = [i for i, c in enumerate(calls) if c[:2] == ["docker", "cp"]]
        start = index(lambda c: c[:2] == ["docker", "compose"] and "up" in c)
        self.assertLess(export, imp); self.assertLess(imp, build); self.assertLess(build, stop)
        self.assertEqual(len(copies), 2)
        self.assertTrue(all(stop < item < start for item in copies))
        self.assertEqual([calls[i][2] for i in copies], [f"{INDEXER}:/app/data", f"{SPONSOR}:/app/data"])
        self.assertTrue(any(c[:4] == ["docker", "image", "tag", "sha256:present-sponsor"] for c in calls))
        self.assertFalse(any("--force-recreate" in c for c in calls))
        health_urls = [c[-1] for c in calls if c[0] == "curl"]
        self.assertEqual(health_urls, ["http://127.0.0.1:8789/health", "http://127.0.0.1:8790/healthz"])
        for call in calls:
            if call[:2] == ["docker", "run"]:
                self.assertIn("--read-only", call)
                self.assertEqual(call[call.index("--network") + 1], "none")
        backups = list((root / "var/backups/osp").glob("accounts-update-*"))
        self.assertEqual(len(backups), 1)
        backup = backups[0]
        self.assertEqual(backup.stat().st_mode & 0o777, 0o700)
        for service in ("indexer", "sponsor"):
            self.assertTrue((backup / service / "database.sqlite-wal").exists())
        self.assertEqual((backup / "mainnet-sponsor.env").stat().st_mode & 0o777, 0o600)
        override = (backup / "rollback.compose.yml").read_text()
        self.assertIn("osp-recovery-indexer:", override)
        self.assertIn("osp-recovery-sponsor:", override)
        self.assertNotIn("volumes:", override)
        self.assertTrue(all(c[c.index("-p") + 1] == "osp-mainnet" for c in calls if c[:2] == ["docker", "compose"]))
        rollback = (backup / "rollback.sh").read_text()
        self.assertIn("--no-build --force-recreate indexer sponsor", rollback)
        self.assertIn("-p osp-mainnet", rollback)
        subprocess.run(["bash", "-n", str(backup / "rollback.sh")], check=True)

    def test_available_images_are_tagged_without_export_or_import(self):
        result, calls, _ = self.run_helper("both_images_present")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(sum(c[:3] == ["docker", "image", "tag"] for c in calls), 2)
        self.assertFalse(any(c[:3] in (["docker", "container", "export"], ["docker", "image", "import"]) for c in calls))

    def test_preparation_failures_leave_services_running(self):
        for scenario in ("export_failure", "import_failure", "recovery_smoke_failure", "build_failure", "new_smoke_failure"):
            with self.subTest(scenario=scenario):
                result, calls, _ = self.run_helper(scenario)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn("not replaced or stopped", result.stderr)
                self.assertFalse(any(c[:2] == ["docker", "stop"] or c[:2] == ["docker", "compose"] and "up" in c for c in calls))

    def test_failures_after_stop_recreate_using_recovery_override(self):
        for scenario in ("stop_failure", "copy_failure", "start_failure", "health_failure", "sponsor_health_failure"):
            with self.subTest(scenario=scenario):
                result, calls, root = self.run_helper(scenario)
                self.assertNotEqual(result.returncode, 0)
                self.assertNotIn("Backend update completed", result.stdout)
                rollbacks = [c for c in calls if c[:2] == ["docker", "compose"] and "up" in c and "--force-recreate" in c]
                self.assertEqual(len(rollbacks), 1)
                call = rollbacks[0]
                self.assertIn("--no-build", call)
                self.assertTrue(any(arg.endswith("rollback.compose.yml") for arg in call))
                self.assertEqual(call[-2:], ["indexer", "sponsor"])
                self.assertEqual(call[call.index("-p") + 1], "osp-mainnet")
                self.assertTrue(list((root / "var/backups/osp").glob("*/failed-update.log")))
                self.assertEqual(sum(c[:2] == ["docker", "compose"] and "build" in c for c in calls), 1)
                if scenario in ("health_failure", "sponsor_health_failure"):
                    self.assertEqual(sum(c[0] == "sleep" for c in calls), 24)
                    self.assertTrue(any(c[0] == "curl" for c in calls))

    def test_failed_rollback_reports_manual_recovery_command(self):
        result, _, _ = self.run_helper("rollback_failure")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("Automatic recovery failed", result.stderr)
        self.assertIn("rollback.sh", result.stderr)
        self.assertNotIn("Saved service containers were recreated", result.stderr)

    def test_mount_or_container_mismatch_prevents_mutations(self):
        for scenario in ("mount_mismatch", "missing_container", "duplicate_container", "release_mismatch"):
            with self.subTest(scenario=scenario):
                result, calls, root = self.run_helper(scenario)
                self.assertNotEqual(result.returncode, 0)
                self.assertFalse(any(c[:2] == ["docker", "stop"] or c[:2] == ["docker", "cp"] or c[:2] == ["docker", "run"] for c in calls))
                self.assertFalse(any(c[:3] in (["docker", "image", "tag"], ["docker", "container", "export"], ["docker", "image", "import"]) for c in calls))
                self.assertFalse((root / "var/backups/osp").exists())


if __name__ == "__main__":
    unittest.main(verbosity=2)
