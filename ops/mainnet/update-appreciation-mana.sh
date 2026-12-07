#!/usr/bin/env bash
# Update the existing sponsor only, preserving its actual Compose files and data volume.
set -Eeuo pipefail
umask 077
(( EUID == 0 )) || { echo 'Run with sudo bash.' >&2; exit 1; }
osp_release=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
test -s /etc/osp/mainnet-sponsor.env
grep -Fq 'pendingResourceRefusal: 1' "$osp_release/apps/sponsor/src/server.ts"
exec 9>/run/lock/osp-mainnet-update.lock
flock -n 9 || { echo 'Another backend update is running.' >&2; exit 1; }
osp_container=$(docker ps -q --filter label=com.docker.compose.project=osp-mainnet --filter label=com.docker.compose.service=sponsor)
[[ "$osp_container" =~ ^[0-9a-f]{12,64}$ ]] || { echo 'Expected one running mainnet sponsor.' >&2; exit 1; }
osp_files=$(docker inspect "$osp_container" --format '{{index .Config.Labels "com.docker.compose.project.config_files"}}')
[[ -n "$osp_files" ]]
IFS=',' read -ra osp_file_list <<< "$osp_files"
osp_compose=(docker compose -p osp-mainnet)
for osp_file in "${osp_file_list[@]}"; do test -s "$osp_file"; osp_compose+=(-f "$osp_file"); done
[[ $(docker inspect "$osp_container" --format '{{range .Mounts}}{{if eq .Destination "/app/data"}}{{.Type}}:{{.Name}}{{end}}{{end}}') == volume:osp-mainnet_mainnet-sponsor ]]
"${osp_compose[@]}" config --quiet
install -d -m 700 /var/backups/osp
osp_backup=$(mktemp -d /var/backups/osp/appreciation-mana-XXXXXXXX)
osp_image="osp-appreciation-mana:${osp_backup##*/}"
osp_recovery="osp-sponsor-recovery:${osp_backup##*/}"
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
echo 'Building the sponsor update while the current service keeps running...'
docker build -t "$osp_image" -f "$osp_release/ops/mainnet/Dockerfile" "$osp_release"
docker run --rm --network none "$osp_image" node --experimental-sqlite --input-type=module -e '
  const sdk=await import("./packages/sdk/dist/index.js");
  if(!sdk.isPendingAccountResourcesError(new Error(JSON.stringify({error:"insufficient pending account resources",code:104}))))throw Error("Missing pending-Mana recovery");
  await import("./apps/sponsor/dist/server.js"); console.log("Updated sponsor modules load successfully");
'
osp_old_image=$(docker inspect "$osp_container" --format '{{.Image}}')
if docker image inspect "$osp_old_image" >/dev/null 2>&1; then
  docker image tag "$osp_old_image" "$osp_recovery"
else
  docker export --output "$osp_backup/sponsor-rootfs.tar" "$osp_container"
  docker import --change 'USER node' --change 'WORKDIR /app' --change 'ENV PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin' --change 'CMD ["node","--experimental-sqlite","apps/sponsor/dist/main.js"]' "$osp_backup/sponsor-rootfs.tar" "$osp_recovery"
fi
install -m 600 /etc/osp/mainnet-sponsor.env "$osp_backup/mainnet-sponsor.env"
printf 'services:\n  sponsor:\n    image: %s\n' "$osp_recovery" > "$osp_backup/rollback.compose.yml"
{
  printf '#!/usr/bin/env bash\nset -euo pipefail\n'
  printf '%q ' "${osp_compose[@]}" -f "$osp_backup/rollback.compose.yml" up -d --no-build --no-deps --force-recreate sponsor
  printf '\n'
} > "$osp_backup/rollback.sh"
chmod 700 "$osp_backup/rollback.sh"
osp_override="$osp_backup/appreciation-mana.compose.yml"
printf 'services:\n  sponsor:\n    image: %s\n' "$osp_image" > "$osp_override"
"${osp_compose[@]}" -f "$osp_override" config --quiet
osp_changed=1
echo 'Briefly stopping the sponsor to back up its databases...'
docker stop --timeout 30 "$osp_container"
docker cp "$osp_container:/app/data" "$osp_backup/sponsor-data"
"${osp_compose[@]}" -f "$osp_override" up -d --no-build --no-deps --force-recreate sponsor
osp_ok=0
for attempt in {1..25}; do
  if curl --fail --silent --max-time 2 http://127.0.0.1:8790/healthz | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d.get("ok") and d.get("network")=="mainnet" and d.get("features",{}).get("pendingResourceRefusal")==1' 2>/dev/null; then osp_ok=1; break; fi
  sleep 2
done
[[ "$osp_ok" == 1 ]]
osp_changed=0
trap - ERR INT TERM
echo 'Sponsor update completed. Upload the 0.15.18 website package and reload the app.'
echo "Recovery command: sudo bash $osp_backup/rollback.sh"
echo "Keep this Compose override for future updates: $osp_override"
