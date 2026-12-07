#!/usr/bin/env bash
# Upgrade the running mainnet services using their actual Compose configuration.
set -Eeuo pipefail
umask 077
(( EUID == 0 )) || { echo 'Run with sudo bash.' >&2; exit 1; }
osp_update_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
osp_release_dir="$osp_update_dir/../.."
osp_reuse_image=0
while (( $# )); do
  case "$1" in
    --release-dir) (( $# >= 2 )) || { echo '--release-dir requires a path.' >&2; exit 1; }; osp_release_dir=$2; shift 2 ;;
    --reuse-image) osp_reuse_image=1; shift ;;
    *) echo "Unknown update argument: $1" >&2; exit 1 ;;
  esac
done
osp_release=$(realpath -e -- "$osp_release_dir")
osp_snapshot_script="$osp_update_dir/snapshot-service-databases.mjs"
test -s "$osp_snapshot_script"
exec 9>/run/lock/osp-mainnet-update.lock
flock -n 9 || { echo 'Another Open Social update is running.' >&2; exit 1; }
for osp_required in /etc/osp/mainnet-sponsor.env /etc/osp/mainnet-indexer.env "$osp_release/media-contract-artifacts/publications.wasm" "$osp_release/media-contract-artifacts/publications.abi"; do test -s "$osp_required"; done
osp_docker_data=$(docker info --format '{{.DockerRootDir}}')
osp_free=$(df --output=avail -B1 "$osp_docker_data" | tail -1 | tr -d ' ')
(( osp_free >= 8 * 1024 * 1024 * 1024 )) || { echo 'Free at least 8 GB on the Docker data disk before enabling large uploads.' >&2; exit 1; }
osp_sponsor=$(docker ps -q --filter label=com.docker.compose.project=osp-mainnet --filter label=com.docker.compose.service=sponsor)
osp_indexer=$(docker ps -q --filter label=com.docker.compose.project=osp-mainnet --filter label=com.docker.compose.service=indexer)
[[ "$osp_sponsor" =~ ^[0-9a-f]{12,64}$ && "$osp_indexer" =~ ^[0-9a-f]{12,64}$ ]] || { echo 'Expected one running mainnet sponsor and indexer.' >&2; exit 1; }
osp_files=$(docker inspect "$osp_sponsor" --format '{{index .Config.Labels "com.docker.compose.project.config_files"}}')
IFS=',' read -ra osp_file_list <<< "$osp_files"
osp_compose=(docker compose -p osp-mainnet)
for osp_file in "${osp_file_list[@]}"; do test -s "$osp_file"; osp_compose+=(-f "$osp_file"); done
"${osp_compose[@]}" config --quiet
[[ $(docker inspect "$osp_sponsor" --format '{{range .Mounts}}{{if eq .Destination "/app/data"}}{{.Type}}:{{.Name}}{{end}}{{end}}') == volume:osp-mainnet_mainnet-sponsor ]]
[[ $(docker inspect "$osp_indexer" --format '{{range .Mounts}}{{if eq .Destination "/app/data"}}{{.Type}}:{{.Name}}{{end}}{{end}}') == volume:osp-mainnet_mainnet-indexer ]]
install -d -m 700 /var/backups/osp
osp_backup=$(mktemp -d /var/backups/osp/media-collections-XXXXXXXX)
osp_image=osp-media-collections:0.16.0
osp_changed=0
osp_fail() {
  local code=${1:-$?}
  trap - ERR INT TERM
  set +e
  if (( osp_changed )); then bash "$osp_backup/rollback.sh"; fi
  echo "Update stopped. Recovery files: $osp_backup" >&2
  exit "$code"
}
trap osp_fail ERR
trap 'osp_fail 130' INT
trap 'osp_fail 143' TERM
if (( osp_reuse_image )); then
  echo 'Reusing the existing media release image; checking it before changing services...'
  docker image inspect "$osp_image" >/dev/null
else
  echo 'Building the update while the current services keep running...'
  docker build -t "$osp_image" -f "$osp_release/ops/mainnet/Dockerfile.media-collections" "$osp_release"
fi
docker run --rm --network none "$osp_image" node --experimental-sqlite scripts/verify-media-collections-build.mjs
# Catch inaccessible databases or an unwritable backup destination while both
# services are still online. The helper reads no SQLite source connection.
for osp_service in sponsor indexer; do
  docker run --rm --network none --user 0:0 \
    --mount "type=volume,src=osp-mainnet_mainnet-$osp_service,dst=/data,readonly" \
    --mount "type=bind,src=$osp_backup,dst=/backup" \
    --mount "type=bind,src=$osp_snapshot_script,dst=/osp-sqlite-backup.mjs,readonly" \
    "$osp_image" node --experimental-sqlite /osp-sqlite-backup.mjs preflight "$osp_service" /data /backup
done
for osp_service in sponsor indexer; do
  osp_cid=$(docker ps -q --filter label=com.docker.compose.project=osp-mainnet --filter label=com.docker.compose.service="$osp_service")
  osp_old=$(docker inspect "$osp_cid" --format '{{.Image}}')
  osp_recovery="osp-media-recovery:$osp_service-${osp_backup##*/}"
  if docker image inspect "$osp_old" >/dev/null 2>&1; then docker image tag "$osp_old" "$osp_recovery"; else
    docker export --output "$osp_backup/$osp_service-rootfs.tar" "$osp_cid"
    docker import --change 'USER node' --change 'WORKDIR /app' --change 'ENV PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin' --change "CMD [\"node\",\"--experimental-sqlite\",\"apps/$osp_service/dist/main.js\"]" "$osp_backup/$osp_service-rootfs.tar" "$osp_recovery"
  fi
  printf '  %s:\n    image: %s\n' "$osp_service" "$osp_recovery" >> "$osp_backup/rollback.services.yml"
done
{ printf 'services:\n'; cat "$osp_backup/rollback.services.yml"; } > "$osp_backup/rollback.compose.yml"
install -m 600 /etc/osp/mainnet-sponsor.env "$osp_backup/mainnet-sponsor.env"
install -m 600 /etc/osp/mainnet-indexer.env "$osp_backup/mainnet-indexer.env"
osp_override="$osp_backup/media-collections.compose.yml"
printf 'services:\n  sponsor:\n    image: %s\n  indexer:\n    image: %s\n' "$osp_image" "$osp_image" > "$osp_override"
# Keep a compatible indexer rather than restoring a database snapshot over newly
# indexed activity when recovery runs after the additive migration.
{
  printf '#!/usr/bin/env bash\nset -Eeuo pipefail\numask 077\n'
  printf 'install -m 600 %q /etc/osp/mainnet-sponsor.env\n' "$osp_backup/mainnet-sponsor.env"
  printf '%q ' "${osp_compose[@]}" -f "$osp_backup/rollback.compose.yml" up -d --no-build --no-deps --force-recreate sponsor
  printf '\n'
  # Restore the old indexer if its migration never ran; otherwise retain the
  # compatible reader rather than rolling a live database backwards.
  printf 'osp_schema=$('
  printf '%q ' docker run --rm --user 0:0 --mount type=volume,src=osp-mainnet_mainnet-indexer,dst=/data "$osp_image" node --experimental-sqlite --input-type=module -e 'import fs from "node:fs";import{DatabaseSync}from"node:sqlite";const p="/data/indexer-mainnet.sqlite";if(!fs.existsSync(p))console.log(0);else{const d=new DatabaseSync(p,{readOnly:true});console.log(d.prepare("SELECT value FROM meta WHERE key=?").get("schema_version")?.value ?? 0);d.close();}'
  printf ')\nif (( osp_schema <= 10 )); then\n'
  printf '%q ' "${osp_compose[@]}" -f "$osp_backup/rollback.compose.yml" up -d --no-build --no-deps --force-recreate indexer
  printf '\nelse\n'
  printf '%q ' "${osp_compose[@]}" -f "$osp_backup/media-collections.compose.yml" up -d --no-build --no-deps indexer
  printf '\nfi\n'
  printf 'echo %q\n' 'Sponsor restored; indexer preserved at a compatible schema. Queued media remain saved for the next update.'
} > "$osp_backup/rollback.sh"
chmod 700 "$osp_backup/rollback.sh"
osp_changed=1
python3 - /etc/osp/mainnet-sponsor.env <<'PY'
import sys,os
path=sys.argv[1]
values={'OSP_SPONSOR_MAX_OPS_PER_TX':'512','OSP_SPONSOR_BURST_OPS':'1024','OSP_SPONSOR_DAILY_OPS':'5000','OSP_MEDIA_MAX_UPLOAD_BYTES':'4000007652','OSP_MEDIA_DAILY_FILES':'512','OSP_MEDIA_MAX_FILES':'100000','OSP_MEDIA_MAX_BYTES':'1000000000000'}
lines=open(path).read().splitlines();out=[]
for line in lines:
 key=line.split('=',1)[0]
 if key in values:out.append(key+'='+values.pop(key))
 else:out.append(line)
out.extend(k+'='+v for k,v in values.items())
temp=path+'.media-update';fd=os.open(temp,os.O_WRONLY|os.O_CREAT|os.O_TRUNC,0o600)
with os.fdopen(fd,'w') as f:f.write('\n'.join(out)+'\n');f.flush();os.fsync(f.fileno())
os.replace(temp,path)
PY
osp_changed=1
# Briefly stop writers for consistent database snapshots. Upload staging bytes stay
# in the same persistent volume; no large media files are copied into backups.
"${osp_compose[@]}" stop sponsor indexer
for osp_service in sponsor indexer; do
  docker run --rm --network none --user 0:0 \
    --mount "type=volume,src=osp-mainnet_mainnet-$osp_service,dst=/data,readonly" \
    --mount "type=bind,src=$osp_backup,dst=/backup" \
    --mount "type=bind,src=$osp_snapshot_script,dst=/osp-sqlite-backup.mjs,readonly" \
    "$osp_image" node --experimental-sqlite /osp-sqlite-backup.mjs snapshot "$osp_service" /data /backup
done
osp_override="$osp_backup/media-collections.compose.yml"
printf 'services:\n  sponsor:\n    image: %s\n  indexer:\n    image: %s\n' "$osp_image" "$osp_image" > "$osp_override"
"${osp_compose[@]}" -f "$osp_override" up -d --no-build --no-deps --force-recreate indexer sponsor
for osp_try in {1..45}; do
  if curl --fail --silent --max-time 3 http://127.0.0.1:8790/v1/media | python3 -c 'import json,sys;d=json.load(sys.stdin);assert d.get("publicationJobs")==1 and d.get("multipart",{}).get("durable")==1' &&
     curl --fail --silent --max-time 3 http://127.0.0.1:8789/v1/status | python3 -c 'import json,sys;assert json.load(sys.stdin).get("mediaCollectionVersion")==1'; then
    trap - ERR INT TERM
    echo "Backend updated. Recovery files: $osp_backup"
    echo "Next: run upgrade-media-collections.sh simulate, then upgrade, then upload the frontend."
    exit 0
  fi
  sleep 2
done
osp_fail 1
