#!/usr/bin/env bash
# Update the existing two-service mainnet deployment, including Docker stores
# which can no longer resolve a running container's original image ID.
# Recovery exports/images remain private on this VPS; never publish them.
set -Eeuo pipefail
umask 077

if (( EUID != 0 )); then
  echo "Run this script with sudo bash." >&2
  exit 1
fi

osp_source_dir="$(realpath -e "${1:-/opt/osp-accounts-performance}")"
osp_compose_file="$osp_source_dir/ops/mainnet/compose.yml"
test -s "$osp_compose_file"
test -s "$osp_source_dir/apps/accounts/src/server.mjs"
grep -Fq '"release": "2026-12-02-accounts-performance-0.8.1"' "$osp_source_dir/apps/web/public/release.json"
test -s /etc/osp/mainnet-indexer.env
test -s /etc/osp/mainnet-sponsor.env
exec 9>/run/lock/osp-mainnet-update.lock
flock -n 9 || { echo "Another backend update is running." >&2; exit 1; }

osp_compose=(docker compose -p osp-mainnet -f "$osp_compose_file")
osp_changed=0
osp_backup=""
osp_rollback_file=""

osp_fail() {
  local code="$1" line="$2"
  trap - ERR INT TERM
  set +e
  echo "Update stopped at line $line (exit $code)." >&2
  if (( osp_changed )); then
    "${osp_compose[@]}" logs --tail=100 indexer sponsor >"$osp_backup/failed-update.log" 2>&1
    echo "Attempting to restore the saved service images on the existing volumes." >&2
    if "${osp_compose[@]}" -f "$osp_rollback_file" up -d --no-build --force-recreate indexer sponsor; then
      echo "Saved service containers were recreated. Check their health before retrying." >&2
    else
      echo "Automatic recovery failed. Recovery command: sudo bash $osp_backup/rollback.sh" >&2
    fi
  else
    echo "The running services were not replaced or stopped by this script." >&2
  fi
  if [[ -n "$osp_backup" ]]; then echo "Backup directory: $osp_backup" >&2; fi
  exit "$code"
}
trap 'osp_fail "$?" "$LINENO"' ERR
trap 'osp_fail 130 "$LINENO"' INT
trap 'osp_fail 143 "$LINENO"' TERM

declare -A osp_ids osp_recovery
for osp_service in indexer sponsor; do
  osp_ids[$osp_service]="$(docker ps -q \
    --filter label=com.docker.compose.project=osp-mainnet \
    --filter "label=com.docker.compose.service=$osp_service")"
  [[ "${osp_ids[$osp_service]}" =~ ^[0-9a-f]{12,64}$ ]] || {
    echo "Expected exactly one running $osp_service container." >&2; exit 1;
  }
  osp_mount="$(docker inspect "${osp_ids[$osp_service]}" --format '{{range .Mounts}}{{if eq .Destination "/app/data"}}{{.Type}}:{{.Name}}{{end}}{{end}}')"
  if [[ "$osp_mount" != "volume:osp-mainnet_mainnet-$osp_service" ]]; then
    echo "Unexpected $osp_service data mount: $osp_mount. Nothing was stopped." >&2
    exit 1
  fi
done
"${osp_compose[@]}" config --quiet

install -d -m 700 /var/backups/osp
osp_backup="$(mktemp -d /var/backups/osp/accounts-update-XXXXXXXX)"
osp_suffix="${osp_backup##*/}"
install -m 600 /etc/osp/mainnet-indexer.env "$osp_backup/mainnet-indexer.env"
install -m 600 /etc/osp/mainnet-sponsor.env "$osp_backup/mainnet-sponsor.env"

for osp_service in indexer sponsor; do
  osp_image="$(docker inspect "${osp_ids[$osp_service]}" --format '{{.Image}}')"
  osp_recovery[$osp_service]="osp-recovery-$osp_service:$osp_suffix"
  echo "Preserving the running $osp_service application..."
  if docker image inspect "$osp_image" >/dev/null 2>&1; then
    docker image tag "$osp_image" "${osp_recovery[$osp_service]}"
  else
    # Export contains the application filesystem, not mounted databases or
    # container ENV metadata. Recreate only the known Node runtime settings.
    docker container export --output "$osp_backup/$osp_service-rootfs.tar" "${osp_ids[$osp_service]}"
    docker image import \
      --change 'USER node' \
      --change 'WORKDIR /app' \
      --change 'ENV PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin' \
      --change 'ENV NODE_ENV=production' \
      --change 'ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]' \
      --change "CMD [\"node\",\"--experimental-sqlite\",\"apps/$osp_service/dist/main.js\"]" \
      "$osp_backup/$osp_service-rootfs.tar" "${osp_recovery[$osp_service]}"
  fi
  docker run --rm --network none --read-only "${osp_recovery[$osp_service]}" \
    node --experimental-sqlite --input-type=module -e \
    'import fs from "node:fs"; import {DatabaseSync} from "node:sqlite"; fs.accessSync(process.argv[1]); const db=new DatabaseSync(":memory:"); db.close(); console.log("Recovery runtime ready:", process.version);' \
    "apps/$osp_service/dist/main.js"
done

osp_rollback_file="$osp_backup/rollback.compose.yml"
cat >"$osp_rollback_file" <<YAML
services:
  indexer:
    image: ${osp_recovery[indexer]}
  sponsor:
    image: ${osp_recovery[sponsor]}
YAML
{
  printf '#!/usr/bin/env bash\nset -euo pipefail\n'
  printf '%q ' "${osp_compose[@]}" -f "$osp_rollback_file" up -d --no-build --force-recreate indexer sponsor
  printf '\n'
} >"$osp_backup/rollback.sh"
chmod 700 "$osp_backup/rollback.sh"

echo "Building the update while both services remain running..."
"${osp_compose[@]}" build indexer
docker run --rm --network none --read-only osp-mainnet-services:local \
  node --experimental-sqlite --input-type=module -e \
  'import fs from "node:fs"; import {DatabaseSync} from "node:sqlite"; for(const s of ["indexer","sponsor"]) fs.accessSync(`apps/${s}/dist/main.js`); const db=new DatabaseSync(":memory:"); db.close(); console.log("New runtime ready:", process.version);'

echo "Briefly stopping services for complete database backups..."
osp_changed=1
docker stop --timeout 30 "${osp_ids[indexer]}" "${osp_ids[sponsor]}"
docker cp "${osp_ids[indexer]}:/app/data" "$osp_backup/indexer"
docker cp "${osp_ids[sponsor]}:/app/data" "$osp_backup/sponsor"
echo "Starting the updated services on their existing data volumes..."
"${osp_compose[@]}" up -d --no-build indexer sponsor

osp_ready=0
for (( osp_attempt=1; osp_attempt<=24; osp_attempt++ )); do
  if (( osp_attempt == 1 || osp_attempt % 6 == 0 )); then
    echo "Waiting for service health checks ($osp_attempt/24)..."
  fi
  if curl --fail --silent --show-error --max-time 3 http://127.0.0.1:8789/health >"$osp_backup/indexer-health.json" 2>/dev/null &&
     curl --fail --silent --show-error --max-time 3 http://127.0.0.1:8790/healthz >"$osp_backup/sponsor-health.json" 2>/dev/null; then
    osp_ready=1
    break
  fi
  sleep 5
done
if (( ! osp_ready )); then
  echo "Updated services did not pass the HTTP health checks." >&2
  false
fi
osp_changed=0
trap - ERR INT TERM
echo "Backend update completed. Both HTTP health checks passed."
echo "Backup directory: $osp_backup"
echo "Rollback command: sudo bash $osp_backup/rollback.sh"
echo "Next: continue with the accounts DNS, Google, email and HTTPS setup."
