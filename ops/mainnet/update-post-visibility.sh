#!/usr/bin/env bash
# Update only the indexer. Keep live data, the sponsor and the chat service in place.
set -Eeuo pipefail
umask 077
(( EUID == 0 )) || { echo 'Run with sudo bash.' >&2; exit 1; }
osp_release=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
osp_compose="$osp_release/ops/mainnet/compose.yml"
osp_image=osp-post-visibility:0.11.0
test -s /etc/osp/mainnet-indexer.env
test -s /etc/osp/mainnet-sponsor.env
grep -Fq '"postVisibilityEditingVersion": 1' "$osp_release/apps/web/public/release.json"
exec 9>/run/lock/osp-mainnet-update.lock
flock -n 9 || { echo 'Another Open Social backend update is running.' >&2; exit 1; }
osp_id=$(docker ps -q --filter label=com.docker.compose.project=osp-mainnet --filter label=com.docker.compose.service=indexer)
[[ "$osp_id" =~ ^[0-9a-f]{12,64}$ ]] || { echo 'Expected one running mainnet indexer.' >&2; exit 1; }
osp_mount=$(docker inspect "$osp_id" --format '{{range .Mounts}}{{if eq .Destination "/app/data"}}{{.Type}}:{{.Name}}{{end}}{{end}}')
[[ "$osp_mount" == volume:osp-mainnet_mainnet-indexer ]] || { echo 'Unexpected indexer storage. Nothing was stopped.' >&2; exit 1; }
install -d -m 700 /var/backups/osp
osp_backup=$(mktemp -d /var/backups/osp/post-visibility-XXXXXXXX)
osp_previous="osp-visibility-before:${osp_backup##*/}"
osp_old=$(docker inspect "$osp_id" --format '{{.Image}}')
if docker image inspect "$osp_old" >/dev/null 2>&1; then
  docker tag "$osp_old" "$osp_previous"
else
  docker export --output "$osp_backup/indexer-rootfs.tar" "$osp_id"
  docker import --change 'USER node' --change 'WORKDIR /app' --change 'ENV PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin' \
    --change 'ENV NODE_ENV=production' --change 'ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]' "$osp_backup/indexer-rootfs.tar" "$osp_previous"
fi
cat >"$osp_backup/rollback.compose.yml" <<YAML
services:
  indexer:
    image: $osp_previous
YAML
{
  printf '#!/usr/bin/env bash\nset -euo pipefail\n'
  printf 'docker compose -p osp-mainnet -f %q -f %q up -d --no-deps --no-build --force-recreate indexer\n' "$osp_compose" "$osp_backup/rollback.compose.yml"
} >"$osp_backup/rollback.sh"
chmod 700 "$osp_backup/rollback.sh"
osp_changed=0
osp_fail(){
  local code=${1:-$?}
  trap - ERR INT TERM
  if (( osp_changed )); then bash "$osp_backup/rollback.sh" || true; fi
  echo "Indexer update stopped. Recovery files: $osp_backup" >&2
  exit "$code"
}
trap osp_fail ERR
trap 'osp_fail 130' INT
trap 'osp_fail 143' TERM
echo 'Building the indexer and Publications upgrade while services keep running...'
docker build -f "$osp_release/ops/mainnet/Dockerfile.visibility" -t "$osp_image" "$osp_release"
docker run --rm --network none --read-only "$osp_image" node --experimental-sqlite --input-type=module -e 'await import("./apps/indexer/dist/projections.js"); console.log("Updated indexer loads successfully")'
cat >"$osp_backup/update.compose.yml" <<YAML
services:
  indexer:
    image: $osp_image
YAML
osp_changed=1
docker stop --time 30 "$osp_id"
docker cp "$osp_id:/app/data" "$osp_backup/indexer-data"
docker compose -p osp-mainnet -f "$osp_compose" -f "$osp_backup/update.compose.yml" up -d --no-deps --no-build --force-recreate indexer
osp_ready=0
for osp_attempt in {1..30}; do
  if curl --fail --silent --max-time 3 http://127.0.0.1:8789/v1/status | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d.get("healthy") and d.get("postVisibilityVersion")==1' 2>/dev/null; then osp_ready=1; break; fi
  sleep 2
done
[[ "$osp_ready" == 1 ]]
osp_changed=0
trap - ERR INT TERM
echo 'The indexer is ready for visibility edits. The contract has not been upgraded yet.'
echo "Application rollback (retains live data): sudo bash $osp_backup/rollback.sh"
