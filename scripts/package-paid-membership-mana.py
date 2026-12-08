#!/usr/bin/env python3
"""Package the compiled sponsor update and complete mainnet frontend."""
from pathlib import Path
import hashlib
import json
import shutil
import subprocess
import sys
import zipfile

root = Path(__file__).resolve().parents[1]
out = Path(sys.argv[1]).resolve()
out.mkdir(parents=True, exist_ok=True)
release = root / 'releases/0.16.5'
release.mkdir(parents=True, exist_ok=True)
payload = out / 'membership-mana-server'
payload.mkdir(exist_ok=True)
for source, name in [
    ('apps/sponsor/dist/server.js', 'server.js'),
    ('apps/sponsor/dist/manaBudget.js', 'manaBudget.js'),
    ('ops/mainnet/snapshot-service-databases.mjs', 'snapshot-service-databases.mjs'),
    ('ops/mainnet/update-paid-membership-mana.sh', 'install.sh'),
    ('docs/paid-membership-mana-0.16.5.md', 'README.md'),
]:
    shutil.copyfile(root / source, payload / name)
(payload / 'install.sh').chmod(0o755)
subprocess.run(['bash', '-n', str(payload / 'install.sh')], check=True)
for name in ['server.js', 'manaBudget.js', 'snapshot-service-databases.mjs']:
    # Sponsor modules are ESM inside their package. Check a temporary .mjs copy.
    check = payload / (name + '.mjs')
    check.write_bytes((payload / name).read_bytes())
    subprocess.run(['node', '--check', str(check)], check=True)
    check.unlink()
files = sorted(p for p in payload.iterdir() if p.is_file() and p.name != 'SHA256SUMS')
(payload / 'SHA256SUMS').write_text(''.join(hashlib.sha256(p.read_bytes()).hexdigest() + '  ' + p.name + '\n' for p in files))
server = release / 'OpenSocial-Membership-Mana-Server-0.16.5.zip'
with zipfile.ZipFile(server, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
    for p in sorted(payload.iterdir()):
        if p.is_file(): archive.write(p, p.name)
shutil.copyfile(server, out / server.name)
metadata = json.loads((root / 'apps/web/dist/release.json').read_text())
assert metadata['release'] == 'paid-membership-mana-0.16.5'
assert metadata['paidMembershipMana'] == 1 and metadata['chatMessageSharingVersion'] == 1
assert metadata['classicPaletteCount'] == 11 and metadata['compactMediaComposer'] == 2
frontend = out / 'OpenSocial-Mainnet-Membership-Mana-0.16.5.zip'
with zipfile.ZipFile(frontend, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
    for p in sorted((root / 'apps/web/dist').rglob('*')):
        if p.is_file(): archive.write(p, p.relative_to(root / 'apps/web/dist'))
for artifact in [server, frontend]:
    with zipfile.ZipFile(artifact) as archive: assert archive.testzip() is None
with zipfile.ZipFile(frontend) as archive:
    assert {'.htaccess', 'index.html', 'sw.js', 'release.json', 'manifest.webmanifest'} <= set(archive.namelist())
checksums = ''.join(hashlib.sha256(p.read_bytes()).hexdigest() + '  ' + p.name + '\n' for p in [server, frontend])
(release / 'SHA256SUMS').write_text(checksums)
print(checksums)
