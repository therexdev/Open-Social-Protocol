"""Exercise the installer in temporary directories, without Docker or systemd.

Run: python3 ops/chat/test-update-discovery.py
Only fixed machine paths and the root guard are substituted in the fixture copy.
The production copy/staging/rollback shell code runs unchanged. Every external
service command is intercepted; no network calls or real service changes occur.
"""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

SOURCE = Path(__file__).with_name("update-discovery.sh").read_text()
PACKAGES = [("apps/chat", "src", "main.js"), ("packages/sdk", "src", "index.js"), ("packages/proto", "osp", "index.js")]
DISPATCH = r'''
import json, os, shutil, sys
from pathlib import Path
r = Path(os.environ["OSP_TEST_ROOT"])
name, args = Path(sys.argv[0]).name, sys.argv[1:]
with (r / "calls.jsonl").open("a") as f: f.write(json.dumps([name, args]) + "\n")
if name == "docker":
    if args[0] == "create": print("fixture-container")
    elif args[0] == "cp":
        relative = args[1].split(":/app/", 1)[1]
        if os.environ.get("OSP_TEST_FAIL") == "staging" and "packages/proto/" in relative: sys.exit(18)
        shutil.copytree(r / "image" / relative, args[2], dirs_exist_ok=True)
    elif args[0] not in ("build", "run", "rm"): raise AssertionError(args)
elif name == "curl":
    current = (r / "chat/apps/chat/dist/main.js").read_text()
    print(json.dumps({"ok": True, "funding": "shared-sponsor", "liveGroupUpdates": 1, "deliveryVersion": 2, "groupAdmissionSupport": int(current == "new-runtime")}))
elif name == "systemctl":
    assert args in (["stop", "osp-chat"], ["start", "osp-chat"]), args
elif name == "sudo":
    assert args[:2] == ["-u", "osp-chat"], args
    os.execv(args[2], args[2:])
elif name == "node":
    if "import.meta.resolve" in args[-1]: print((r / "chat/packages/sdk/dist/index.js").as_uri())
    elif os.environ.get("OSP_TEST_FAIL") == "activation" and (r / "chat/apps/chat/dist/main.js").read_text() == "new-runtime": sys.exit(19)
else: raise AssertionError(name)
'''


class Installer:
    def __init__(self, sources=True, script=SOURCE):
        self.temporary = tempfile.TemporaryDirectory(prefix="osp-installer-")
        self.root = r = Path(self.temporary.name)
        for base, source, entry in PACKAGES:
            self.write(f"chat/{base}/dist/{entry}", "old-runtime")
            self.write(f"image/{base}/dist/{entry}", "new-runtime")
            self.write(f"release/{base}/{source}/fixture.txt", "new-source")
            if sources:
                self.write(f"chat/{base}/{source}/fixture.txt", "old-source")
        self.write("release/apps/web/public/release.json", '{"release":"saved-images-discovery-0.9.6"}')
        self.write("chat.env", "fixture-config")
        self.write("chat.sqlite", "fixture-chat-data")
        executable = self.write("dispatch.py", "#!" + sys.executable + "\n" + DISPATCH)
        executable.chmod(0o755)
        (r / "bin").mkdir()
        for name in ("docker", "curl", "systemctl", "sudo", "node"):
            (r / "bin" / name).symlink_to(executable)
        substitutions = {
            "/opt/osp-chat-runtime/bin/node": str(r / "bin/node"),
            "/opt/osp-chat": str(r / "chat"),
            "/etc/osp-chat/chat.env": str(r / "chat.env"),
            "/run/lock/osp-mainnet-update.lock": str(r / "update.lock"),
            "/var/backups/osp": str(r / "backups"),
            "/var/lib/osp-chat-deployment-progress": str(r / "deployment-progress"),
            "(( EUID == 0 )) || { echo 'Run with sudo bash.' >&2; exit 1; }": ": # root guard replaced only in this isolated test copy",
        }
        for old, new in substitutions.items():
            assert old in script, old
            script = script.replace(old, new)
        self.script = self.write("release/ops/chat/update-discovery.sh", script)

    def write(self, path, contents):
        path = self.root / path
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(contents)
        return path

    def run(self, failure=""):
        return subprocess.run(["bash", str(self.script)], text=True, capture_output=True, timeout=20,
                              env={**os.environ, "PATH": str(self.root / "bin") + os.pathsep + os.environ["PATH"],
                                   "OSP_TEST_ROOT": str(self.root), "OSP_TEST_FAIL": failure})

    def service_calls(self):
        return [args for name, args in map(json.loads, (self.root / "calls.jsonl").read_text().splitlines()) if name == "systemctl"]

    def close(self):
        self.temporary.cleanup()


class UpdateDiscoveryTests(unittest.TestCase):
    def fixture(self, **kwargs):
        f = Installer(**kwargs)
        self.addCleanup(f.close)
        return f

    def assert_runtime(self, f, expected):
        for base, _, entry in PACKAGES:
            self.assertEqual((f.root / "chat" / base / "dist" / entry).read_text(), expected)
        self.assertEqual((f.root / "chat.env").read_text(), "fixture-config")
        self.assertEqual((f.root / "chat.sqlite").read_text(), "fixture-chat-data")

    def test_proto_uses_osp_sources_without_a_src_directory(self):
        f = self.fixture()
        result = f.run()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assert_runtime(f, "new-runtime")
        for base, source, _ in PACKAGES:
            self.assertEqual((f.root / "chat" / base / source / "fixture.txt").read_text(), "new-source")
        self.assertFalse((f.root / "chat/packages/proto/src").exists())
        self.assertEqual(f.service_calls(), [["stop", "osp-chat"], ["start", "osp-chat"]])

    def test_dist_only_installation_needs_no_development_sources(self):
        f = self.fixture(sources=False)
        result = f.run()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assert_runtime(f, "new-runtime")
        for base, source, _ in PACKAGES:
            self.assertFalse((f.root / "chat" / base / source).exists())

    def test_staging_failure_keeps_running_code_and_service_untouched(self):
        f = self.fixture()
        result = f.run("staging")
        self.assertNotEqual(result.returncode, 0)
        self.assert_runtime(f, "old-runtime")
        self.assertEqual(f.service_calls(), [])

    def test_failed_activation_restores_runtime_and_optional_sources(self):
        for sources in (True, False):
            with self.subTest(sources=sources):
                f = self.fixture(sources=sources)
                result = f.run("activation")
                self.assertNotEqual(result.returncode, 0)
                self.assert_runtime(f, "old-runtime")
                if sources:
                    for base, source, _ in PACKAGES:
                        self.assertEqual((f.root / "chat" / base / source / "fixture.txt").read_text(), "old-source")
                self.assertEqual(f.service_calls()[-1], ["start", "osp-chat"])


if __name__ == "__main__":
    unittest.main()
