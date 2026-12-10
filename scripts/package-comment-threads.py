#!/usr/bin/env python3
"""Package the compact, docked comment composer and inline reply threads."""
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
assert metadata["release"] == "comment-threads-0.17.4"
for feature in ["compactCommentComposer", "fixedCommentDock", "inlineCommentThreads",
                "flatReplyNesting", "commentParentReferences", "preservedCommentDrafts",
                "supersededWalletRecovery", "staleTipQueueRecovery", "independentMembershipService",
                "chatAttachmentButtonSubmitFix", "confirmedEditRecovery", "chatAttachmentPreviewRail"]:
    assert metadata[feature] == 1, feature
archive_path = out / "OpenSocial-Mainnet-Comment-Threads-0.17.4.zip"
with zipfile.ZipFile(archive_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
    for path in sorted(dist.rglob("*")):
        if path.is_file():
            archive.write(path, path.relative_to(dist))
with zipfile.ZipFile(archive_path) as archive:
    assert archive.testzip() is None
    assert {".htaccess", "index.html", "sw.js", "release.json", "manifest.webmanifest"} <= set(archive.namelist())
    assert not any("fixture" in name for name in archive.namelist())
digest = hashlib.sha256(archive_path.read_bytes()).hexdigest()
archive_path.with_suffix(".zip.sha256").write_text(f"{digest}  {archive_path.name}\n")
print(json.dumps({"file": str(archive_path), "sha256": digest, "bytes": archive_path.stat().st_size}, indent=2))
