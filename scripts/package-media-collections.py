#!/usr/bin/env python3
"""Package the committed release as a pinned patch, deployment artifacts and web ZIP."""
from pathlib import Path
import hashlib,json,shutil,subprocess,sys,zipfile
repo=Path(__file__).resolve().parent.parent
out=Path(sys.argv[1]).resolve();out.mkdir(parents=True,exist_ok=True)
base=subprocess.check_output(['git','rev-parse','88a58f8'],cwd=repo,text=True).strip()
head=subprocess.check_output(['git','rev-parse','HEAD'],cwd=repo,text=True).strip()
server=out/'server-package';server.mkdir(exist_ok=True)
patch=subprocess.check_output(['git','format-patch','--stdout','--binary',base+'..HEAD'],cwd=repo)
assert patch and b'media_collection_version' in patch
(server/'media-collections.patch').write_bytes(patch)
contract=server/'media-contract-artifacts';contract.mkdir(exist_ok=True)
for extension in ['wasm','abi']:
 shutil.copy2(repo/'packages/contracts/build/release'/('publications.'+extension),contract)
shutil.copy2(repo/'docs/media-collections-0.16.0.md',server/'README.md')
installer=r'''#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
(( EUID == 0 )) || { echo 'Run with sudo bash install.sh.' >&2; exit 1; }
osp_distribution=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
cd "$osp_distribution"
sha256sum -c SHA256SUMS
osp_source="$osp_distribution/source"
osp_patch_hash=$(sha256sum "$osp_distribution/media-collections.patch" | cut -d ' ' -f 1)
if [[ -f "$osp_source/.git/osp-media-release" ]]; then
  [[ $(cat "$osp_source/.git/osp-media-release") == "$osp_patch_hash" ]] || { echo 'This checkout belongs to a different release.' >&2; exit 1; }
  git -C "$osp_source" diff --quiet
else
  if [[ ! -d "$osp_source/.git" ]]; then
    mkdir -p "$osp_source"
    git -C "$osp_source" init --quiet
    git -C "$osp_source" remote add origin https://github.com/therexdev/Open-Social-Protocol.git
  fi
  osp_current=$(git -C "$osp_source" rev-parse --verify HEAD 2>/dev/null || true)
  [[ -z "$osp_current" || "$osp_current" == "BASE_COMMIT" ]] || { echo 'Preserve this checkout and use a fresh release directory.' >&2; exit 1; }
  git -C "$osp_source" diff --quiet
  git -C "$osp_source" fetch --depth 1 origin BASE_COMMIT
  git -C "$osp_source" checkout --detach BASE_COMMIT
  git -C "$osp_source" -c user.name='Open Social Release' -c user.email='release@opensocial.online' am "$osp_distribution/media-collections.patch"
  printf '%s\n' "$osp_patch_hash" > "$osp_source/.git/osp-media-release"
fi
mkdir -p "$osp_source/media-contract-artifacts"
cp "$osp_distribution"/media-contract-artifacts/publications.{wasm,abi} "$osp_source/media-contract-artifacts/"
bash "$osp_source/ops/mainnet/update-media-collections.sh"
echo 'Run: sudo bash upgrade.sh simulate, then sudo bash upgrade.sh upgrade.'
'''.replace('BASE_COMMIT',base)
(server/'install.sh').write_text(installer)
(server/'upgrade.sh').write_text('''#!/usr/bin/env bash
set -Eeuo pipefail
osp_distribution=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
bash "$osp_distribution/source/ops/mainnet/upgrade-media-collections.sh" "${1:-simulate}"
''')
for name in ['install.sh','upgrade.sh']:(server/name).chmod(0o755)
(server/'release.json').write_text(json.dumps({'release':'0.16.0','base':base,'sourceCommit':head,'publications':'1CcbVwFrj4X7zTgKdNLYRgi8Vt7BtcrJJa','mediaCollectionVersion':1,'maxMedia':50,'maxVideoSourceBytes':4000000000,'maxVideoMinutes':240},indent=2)+'\n')
files=sorted(path for path in server.rglob('*') if path.is_file() and path.name!='SHA256SUMS')
(server/'SHA256SUMS').write_text(''.join(hashlib.sha256(path.read_bytes()).hexdigest()+'  '+str(path.relative_to(server))+'\n' for path in files))
for folder,name in [(repo/'apps/web/dist','OpenSocial-Mainnet-Collections-0.16.0.zip'),(server,'OpenSocial-Collections-Server-0.16.0.zip')]:
 with zipfile.ZipFile(out/name,'w',zipfile.ZIP_DEFLATED,compresslevel=9) as archive:
  for path in sorted(folder.rglob('*')):
   if path.is_file():archive.write(path,path.relative_to(folder))
 print(name,(out/name).stat().st_size,hashlib.sha256((out/name).read_bytes()).hexdigest())
