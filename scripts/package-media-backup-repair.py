#!/usr/bin/env python3
"""Package the standalone backup repair for the already-built 0.16.0 VPS image."""
from pathlib import Path
import hashlib
import json
import shutil
import subprocess
import sys
import zipfile

repo = Path(__file__).resolve().parent.parent
out = Path(sys.argv[1]).resolve(); out.mkdir(parents=True, exist_ok=True)
folder = out / 'backup-repair'; folder.mkdir(exist_ok=True)
original_tree = '16d61263c16e904b53e712c21d42afcf45277c4f'
for name in ['update-media-collections.sh', 'snapshot-service-databases.mjs']:
    shutil.copy2(repo / 'ops/mainnet' / name, folder / name)
resume = r'''#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
(( EUID == 0 )) || { echo 'Run: sudo bash resume.sh' >&2; exit 1; }
osp_repair=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
cd "$osp_repair"
sha256sum -c SHA256SUMS
osp_installed=/opt/osp-collections-0.16.0-fixed
osp_source="$osp_installed/source"
test -s "$osp_installed/upgrade.sh"
(cd "$osp_installed" && sha256sum -c SHA256SUMS)
[[ $(git -C "$osp_source" rev-parse 'HEAD^{tree}') == ORIGINAL_TREE ]] || {
  echo 'The installed source differs from the verified 0.16.0 package. Preserve it for review.' >&2
  exit 1
}
git -C "$osp_source" diff --quiet
bash "$osp_repair/update-media-collections.sh" --release-dir "$osp_source" --reuse-image
cd "$osp_installed"
bash upgrade.sh simulate
bash upgrade.sh upgrade
'''.replace('ORIGINAL_TREE', original_tree)
(folder / 'resume.sh').write_text(resume)
(folder / 'resume.sh').chmod(0o755)
(folder / 'README.md').write_text('''# Open Social 0.16.0 database backup repair

Run `sudo bash resume.sh` from this directory on the existing VPS. The repair
verifies `/opt/osp-collections-0.16.0-fixed`, reuses the already-built media image,
checks backup storage while services are online, then briefly stops the writers
and snapshots their SQLite databases and journals into the private backup folder.
It validates only the copies; the original volumes stay mounted read-only.

The updater retains the existing Compose configuration, volumes and credentials.
A backup failure restarts the saved services. A health-check failure also invokes
recovery, retaining a schema-compatible indexer if migration has already run.
No database snapshot is automatically restored over indexed activity.

After backend health checks pass, the wrapper runs contract simulation and the
existing Publications upgrade. Enter the original contract seed and deployer WIF
privately when prompted in the VPS terminal. Upload the original frontend ZIP
after the upgrade completes. The frontend and contract artifacts are unchanged.
''')
(folder / 'release.json').write_text(json.dumps({
    'repair': 'sqlite-backup-0.16.0',
    'sourceCommit': subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=repo, text=True).strip(),
    'installedSourceTree': original_tree,
    'reusesImage': 'osp-media-collections:0.16.0',
}, indent=2) + '\n')
files = sorted(p for p in folder.iterdir() if p.is_file() and p.name != 'SHA256SUMS')
(folder / 'SHA256SUMS').write_text(''.join(hashlib.sha256(p.read_bytes()).hexdigest() + '  ' + p.name + '\n' for p in files))
archive = out / 'OpenSocial-Collections-Backup-Repair-0.16.0.zip'
with zipfile.ZipFile(archive, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for file in sorted(folder.iterdir()):
        if file.is_file():
            z.write(file, file.name)
print(archive.name, archive.stat().st_size, hashlib.sha256(archive.read_bytes()).hexdigest())
