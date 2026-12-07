#!/usr/bin/env python3
"""Package the compiled chat discovery update and the mainnet static frontend.

Usage: python3 scripts/package-chat-sharing.py OUTPUT_DIRECTORY
"""
import base64
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import zipfile

root = Path(__file__).resolve().parents[1]
out = Path(sys.argv[1]).resolve()
out.mkdir(parents=True, exist_ok=True)
release = root / "releases/0.16.4"
release.mkdir(parents=True, exist_ok=True)
module = (root / "apps/chat/dist/discovery.js").read_bytes()
module_sha = hashlib.sha256(module).hexdigest()
template = (root / "ops/chat/update-message-sharing.sh").read_text()
installer = template.replace("__DISCOVERY_SHA256__", module_sha).replace("__DISCOVERY_BASE64__", base64.encodebytes(module).decode().rstrip())
script = release / "install-chat-sharing.sh"
script.write_text(installer)
subprocess.run(["bash", "-n", str(script)], check=True)
metadata = json.loads((root / "apps/web/dist/release.json").read_text())
assert metadata["release"] == "chat-message-sharing-0.16.4"
assert metadata["classicPaletteCount"] == 11 and metadata["compactMediaComposer"] == 2
frontend = out / "OpenSocial-Mainnet-Chat-Sharing-0.16.4.zip"
with zipfile.ZipFile(frontend, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
    for path in sorted((root / "apps/web/dist").rglob("*")):
        if path.is_file():
            archive.write(path, path.relative_to(root / "apps/web/dist"))
with zipfile.ZipFile(frontend) as archive:
    assert archive.testzip() is None
    assert all(name in archive.namelist() for name in [".htaccess", "index.html", "sw.js", "release.json", "manifest.webmanifest"])
checksums = [(hashlib.sha256(frontend.read_bytes()).hexdigest(), frontend.name), (hashlib.sha256(script.read_bytes()).hexdigest(), script.name)]
(release / "SHA256SUMS").write_text("".join(f"{digest}  {name}\n" for digest, name in checksums))
print(json.dumps({"frontend": str(frontend), "bytes": frontend.stat().st_size, "frontend_sha256": checksums[0][0], "installer": str(script), "module_sha256": module_sha}, indent=2))
