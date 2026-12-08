#!/usr/bin/env bash
# Release payload: install.sh, server.js, manaBudget.js, snapshot-service-databases.mjs, SHA256SUMS.
set -Eeuo pipefail
umask 077
(( EUID == 0 )) || { echo 'Run with sudo bash install.sh.' >&2; exit 1; }
osp_payload=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
(cd "$osp_payload" && sha256sum -c SHA256SUMS)
exec 9>/run/lock/osp-mainnet-update.lock
flock -n 9 || { echo 'Another Open Social update is running.' >&2; exit 1; }
osp_container=$(docker ps -q --filter label=com.docker.compose.project=osp-mainnet --filter label=com.docker.compose.service=sponsor)
[[ "$osp_container" =~ ^[0-9a-f]{12,64}$ ]] || { echo 'Expected one running mainnet sponsor.' >&2; exit 1; }
osp_files=$(docker inspect "$osp_container" --format '{{index .Config.Labels "com.docker.compose.project.config_files"}}')
[[ -n "$osp_files" ]]
IFS=',' read -ra osp_file_list <<< "$osp_files"
osp_compose=(docker compose -p osp-mainnet)
for osp_file in "${osp_file_list[@]}"; do test -s "$osp_file"; osp_compose+=(-f "$osp_file"); done
[[ $(docker inspect "$osp_container" --format '{{range .Mounts}}{{if eq .Destination "/app/data"}}{{.Type}}:{{.Name}}{{end}}{{end}}') == volume:osp-mainnet_mainnet-sponsor ]]
"${osp_compose[@]}" config --quiet
curl --fail --silent --max-time 5 http://127.0.0.1:8790/healthz | python3 -c 'import json,sys;d=json.load(sys.stdin);assert d.get("ok") and d.get("network")=="mainnet" and d.get("features",{}).get("pendingResourceRefusal")==1'
install -d -m 700 /var/backups/osp
osp_backup=$(mktemp -d /var/backups/osp/paid-membership-mana-XXXXXXXX)
osp_base="osp-membership-recovery:${osp_backup##*/}"
osp_image="osp-paid-membership-mana:${osp_backup##*/}"
osp_old_image=$(docker inspect "$osp_container" --format '{{.Image}}')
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
if docker image inspect "$osp_old_image" >/dev/null 2>&1; then
  docker image tag "$osp_old_image" "$osp_base"
else
  docker export --output "$osp_backup/sponsor-rootfs.tar" "$osp_container"
  docker import --change 'USER node' --change 'WORKDIR /app' --change 'ENV PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin' --change 'CMD ["node","--experimental-sqlite","apps/sponsor/dist/main.js"]' "$osp_backup/sponsor-rootfs.tar" "$osp_base"
fi
mkdir "$osp_backup/build"
install -m 644 "$osp_payload/server.js" "$osp_payload/manaBudget.js" "$osp_backup/build/"
cat > "$osp_backup/build/Dockerfile" <<'DOCKERFILE'
ARG OSP_BASE
FROM ${OSP_BASE}
COPY --chown=node:node --chmod=644 server.js manaBudget.js /app/apps/sponsor/dist/
USER node
WORKDIR /app
DOCKERFILE
echo 'Building the membership update on the currently installed sponsor runtime...'
docker build --build-arg "OSP_BASE=$osp_base" -t "$osp_image" "$osp_backup/build"
docker run --rm --network none "$osp_image" node --experimental-sqlite --input-type=module -e '
  import fs from "node:fs";
  const deployment=JSON.parse(fs.readFileSync("deployments/mainnet.json","utf8"));
  if(!deployment.memberships)throw Error("The installed mainnet deployment must enable memberships");
  const {createServer}=await import("./apps/sponsor/dist/server.js");
  const {loadConfig}=await import("./apps/sponsor/dist/config.js");
  const app=await createServer({config:{...loadConfig({}),dbPath:":memory:"}});
  try { if(app.sponsorService.status().features.paidMembershipMana!==1)throw Error("Missing membership exemption"); }
  finally { await app.close(); }
  console.log("Paid membership runtime verified");
'
osp_snapshot="$osp_payload/snapshot-service-databases.mjs"
docker run --rm --network none --user 0:0 \
  --mount type=volume,src=osp-mainnet_mainnet-sponsor,dst=/data,readonly \
  --mount "type=bind,src=$osp_backup,dst=/backup" \
  --mount "type=bind,src=$osp_snapshot,dst=/osp-sqlite-backup.mjs,readonly" \
  "$osp_image" node --experimental-sqlite /osp-sqlite-backup.mjs preflight sponsor /data /backup
printf 'services:\n  sponsor:\n    image: %s\n' "$osp_base" > "$osp_backup/rollback.compose.yml"
{
  printf '#!/usr/bin/env bash\nset -euo pipefail\n'
  printf '%q ' "${osp_compose[@]}" -f "$osp_backup/rollback.compose.yml" up -d --no-build --no-deps --force-recreate sponsor
  printf '\n'
} > "$osp_backup/rollback.sh"
chmod 700 "$osp_backup/rollback.sh"
osp_override="$osp_backup/paid-membership-mana.compose.yml"
printf 'services:\n  sponsor:\n    image: %s\n' "$osp_image" > "$osp_override"
"${osp_compose[@]}" -f "$osp_override" config --quiet
osp_changed=1
echo 'Briefly stopping the sponsor for a consistent database backup...'
docker stop --timeout 30 "$osp_container"
docker run --rm --network none --user 0:0 \
  --mount type=volume,src=osp-mainnet_mainnet-sponsor,dst=/data,readonly \
  --mount "type=bind,src=$osp_backup,dst=/backup" \
  --mount "type=bind,src=$osp_snapshot,dst=/osp-sqlite-backup.mjs,readonly" \
  "$osp_image" node --experimental-sqlite /osp-sqlite-backup.mjs snapshot sponsor /data /backup
"${osp_compose[@]}" -f "$osp_override" up -d --no-build --no-deps --force-recreate sponsor
osp_ok=0
for attempt in {1..30}; do
  if curl --fail --silent --max-time 2 http://127.0.0.1:8790/healthz | python3 -c 'import json,sys;d=json.load(sys.stdin);assert d.get("ok") and d.get("network")=="mainnet" and d.get("features",{}).get("paidMembershipMana")==1' 2>/dev/null; then osp_ok=1; break; fi
  sleep 2
done
[[ "$osp_ok" == 1 ]]
osp_changed=0
trap - ERR INT TERM
echo 'Active Silver, Gold and Diamond memberships now bypass daily sponsored Mana and action caps.'
echo 'Upload the matching 0.16.5 website ZIP. No contract upgrade is needed.'
echo "Rollback: sudo bash $osp_backup/rollback.sh"
echo "Keep this Compose override for future updates: $osp_override"
