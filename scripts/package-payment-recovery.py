#!/usr/bin/env python3
"""Package the mainnet wallet and reaction queue recovery frontend."""
import hashlib
import json
from pathlib import Path
import sys
import zipfile

root = Path(__file__).resolve().parents[1]
dist = root / "apps/web/dist"
out = Path(sys.argv[1]).resolve()
out.mkdir(parents=True, exist_ok=True)
metadata = json.loads((dist / "release.json").read_text())
assert metadata["release"] == "payment-recovery-0.17.3"
for feature in ["supersededWalletRecovery", "staleTipQueueRecovery", "independentMembershipService",
                "independentMainnetRpc", "chatMessageSharingVersion", "chatAttachmentButtonSubmitFix",
                "confirmedEditRecovery", "aboveThumbChatActions", "chatAttachmentThumbnails", "chatAttachmentPreviewRail"]:
    assert metadata[feature] == 1, feature
assert metadata["reactionTipQueue"] == 3
assert metadata["smoothChatHoldActions"] == 2
archive_path = out / "OpenSocial-Mainnet-Payment-Recovery-0.17.3.zip"
with zipfile.ZipFile(archive_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
    for path in sorted(dist.rglob("*")):
        if path.is_file():
            archive.write(path, path.relative_to(dist))
with zipfile.ZipFile(archive_path) as archive:
    assert archive.testzip() is None
    assert {".htaccess", "index.html", "sw.js", "release.json", "manifest.webmanifest"} <= set(archive.namelist())
digest = hashlib.sha256(archive_path.read_bytes()).hexdigest()
archive_path.with_suffix(".zip.sha256").write_text(f"{digest}  {archive_path.name}\n")
print(json.dumps({"file": str(archive_path), "sha256": digest, "bytes": archive_path.stat().st_size}, indent=2))
