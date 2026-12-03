#!/usr/bin/env bash
# Update only the existing accounts service. Backups contain wallet recovery
# material: keep this directory and the saved image private on the VPS.
set -Eeuo pipefail
umask 077

if (( EUID != 0 )); then
  echo "Run this script with sudo bash." >&2
  exit 1
fi
osp_source_dir="$(realpath -e "$(dirname -- "${BASH_SOURCE[0]}")/../..")"
osp_compose_file="$osp_source_dir/ops/accounts/compose.yml"
test -s "$osp_compose_file"
test -s "$osp_source_dir/apps/accounts/src/server.mjs"
test -s /etc/osp/accounts.env
exec 9>/run/lock/osp-accounts-update.lock
flock -n 9 || { echo "Another accounts update is running." >&2; exit 1; }

osp_compose=(docker compose -p osp-accounts -f "$osp_compose_file")
osp_changed=0
osp_backup=""
osp_rollback_file=""

osp_health() {
  local attempts="$1" i
  for (( i=1; i<=attempts; i++ )); do
    if curl --fail --silent --show-error --max-time 3 http://127.0.0.1:8791/healthz >"$osp_backup/health.json" 2>/dev/null &&
       curl --fail --silent --show-error --max-time 3 http://127.0.0.1:8791/api/accounts/config >"$osp_backup/config.json" 2>/dev/null &&
       python3 -c 'import json,sys; h=json.load(open(sys.argv[1])); c=json.load(open(sys.argv[2])); sys.exit(0 if h.get("ok") is True and h.get("service")=="osp-accounts" and c.get("enabled") is True else 1)' "$osp_backup/health.json" "$osp_backup/config.json" 2>/dev/null; then
      return 0
    fi
    if (( i < attempts )); then sleep 2; fi
  done
  return 1
}

osp_fail() {
  local code="$1" line="$2"
  trap - ERR INT TERM
  set +e
  echo "Accounts update stopped at line $line (exit $code)." >&2
  if (( osp_changed )); then
    "${osp_compose[@]}" logs --tail=100 accounts >"$osp_backup/failed-update.log" 2>&1
    echo "Restoring the saved application image using the current accounts data and settings..." >&2
    if docker compose -p osp-accounts -f "$osp_rollback_file" up -d --no-build --no-deps --force-recreate accounts && osp_health 12; then
      echo "The previous accounts application is running and healthy. No database or settings snapshot was restored." >&2
    else
      echo "Automatic recovery did not pass health checks. Recovery command: sudo bash $osp_backup/rollback.sh" >&2
    fi
  else
    echo "The existing accounts container was not stopped or replaced." >&2
  fi
  if [[ -n "$osp_backup" ]]; then echo "Private backup directory: $osp_backup" >&2; fi
  exit "$code"
}
trap 'osp_fail "$?" "$LINENO"' ERR
trap 'osp_fail 130 "$LINENO"' INT
trap 'osp_fail 143 "$LINENO"' TERM

osp_id="$(docker ps -q --filter label=com.docker.compose.project=osp-accounts --filter label=com.docker.compose.service=accounts)"
[[ "$osp_id" =~ ^[0-9a-f]{12,64}$ ]] || { echo "Expected exactly one running osp-accounts accounts container. Nothing was stopped." >&2; exit 1; }
osp_name="$(docker inspect "$osp_id" --format '{{.Name}}')"
[[ "$osp_name" == /osp-accounts-accounts-1 ]] || { echo "Unexpected accounts container name. Nothing was stopped." >&2; exit 1; }
osp_mount="$(docker inspect "$osp_id" --format '{{range .Mounts}}{{if eq .Destination "/app/data"}}{{.Type}}:{{.Name}}{{end}}{{end}}')"
[[ "$osp_mount" == volume:osp-accounts_accounts-data ]] || { echo "Unexpected accounts data mount: $osp_mount. Nothing was stopped." >&2; exit 1; }
osp_image="$(docker inspect "$osp_id" --format '{{.Image}}')"
if ! docker image inspect "$osp_image" >/dev/null 2>&1; then
  echo "Docker cannot find the running accounts container's original image. Nothing was stopped or rebuilt." >&2
  echo "Keep this container running. Resolve the missing image or prepare a verified recovery image before retrying; do not prune images or remove the container." >&2
  exit 1
fi

# Read the resolved configuration through a pipe; never print its environment.
# Refuse any project/volume/port drift before making changes.
"${osp_compose[@]}" config --format json | python3 -c '
import json,sys
try:
    c=json.load(sys.stdin); s=c["services"]["accounts"]
    mounts=[v for v in s.get("volumes",[]) if v.get("target")=="/app/data"]
    ports=s.get("ports",[])
    ok=(c.get("name")=="osp-accounts" and set(c["services"])=={"accounts"}
        and s.get("image")=="osp-accounts:local" and len(mounts)==1
        and mounts[0].get("type")=="volume" and mounts[0].get("source")=="accounts-data"
        and c.get("volumes",{}).get("accounts-data",{}).get("name")=="osp-accounts_accounts-data"
        and len(ports)==1 and str(ports[0].get("published"))=="8791"
        and ports[0].get("target")==8791 and ports[0].get("host_ip")=="127.0.0.1")
except Exception: ok=False
if not ok: print("Accounts compose configuration differs from the expected deployment. Nothing was stopped.",file=sys.stderr)
sys.exit(0 if ok else 1)
'

install -d -m 700 /var/backups/osp
osp_backup="$(mktemp -d /var/backups/osp/x-accounts-update-XXXXXXXX)"
osp_recovery="osp-accounts-recovery:${osp_backup##*/}"
install -m 600 /etc/osp/accounts.env "$osp_backup/accounts.env"
docker image tag "$osp_image" "$osp_recovery"
osp_rollback_file="$osp_backup/rollback.compose.yml"

# Standalone rollback survives moving/removing the new source directory.
# Always retain the latest live data and settings; old snapshots can resurrect
# unlinked login methods and must never be restored automatically.
cat >"$osp_rollback_file" <<YAML
name: osp-accounts
services:
  accounts:
    image: $osp_recovery
    env_file: /etc/osp/accounts.env
    environment:
      OSP_ACCOUNTS_HOST: 0.0.0.0
      OSP_ACCOUNTS_PORT: '8791'
      OSP_ACCOUNTS_DATA_DIR: /app/data
    ports: ['127.0.0.1:8791:8791']
    volumes: [accounts-data:/app/data]
    restart: unless-stopped
    init: true
    read_only: true
    tmpfs: ['/tmp:rw,noexec,nosuid,size=16m']
    cap_drop: [ALL]
    security_opt: ['no-new-privileges:true']
    healthcheck:
      test: [CMD, node, -e, "fetch('http://127.0.0.1:8791/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
      interval: 30s
      timeout: 5s
      start_period: 15s
      retries: 3
volumes:
  accounts-data:
    external: true
    name: osp-accounts_accounts-data
YAML
{
  printf '#!/usr/bin/env bash\nset -euo pipefail\n'
  printf 'if (( EUID != 0 )); then echo "Run with sudo bash." >&2; exit 1; fi\n'
  printf 'exec 9>/run/lock/osp-accounts-update.lock\nflock -n 9 || { echo "Another accounts update is running." >&2; exit 1; }\n'
  printf '%q ' docker compose -p osp-accounts -f "$osp_rollback_file" up -d --no-build --no-deps --force-recreate accounts
  printf '\n'
  printf '%s\n' 'curl --fail --silent --show-error --retry 10 --retry-all-errors --retry-delay 2 --retry-max-time 30 --max-time 3 http://127.0.0.1:8791/healthz' 'echo' 'echo "Restored application image only. The current accounts data and settings were retained."'
} >"$osp_backup/rollback.sh"
chmod 700 "$osp_backup/rollback.sh"

echo "Building the accounts update while the existing service remains running..."
"${osp_compose[@]}" build accounts
docker run --rm --network none --read-only osp-accounts:local node --input-type=module -e \
  'import fs from "node:fs"; import {DatabaseSync} from "node:sqlite"; fs.accessSync("apps/accounts/src/server.mjs"); const db=new DatabaseSync(":memory:"); db.close(); console.log("Accounts runtime ready:",process.version);'

echo "Briefly stopping accounts to copy its complete data directory..."
osp_changed=1
docker stop --timeout 30 "$osp_id"
docker cp "$osp_id:/app/data" "$osp_backup/data"
echo "Starting the updated accounts service on its existing data volume..."
"${osp_compose[@]}" up -d --no-build --no-deps --force-recreate accounts
if ! osp_health 24; then
  echo "Updated accounts service did not pass health and configuration checks." >&2
  false
fi
osp_changed=0
trap - ERR INT TERM
echo "Accounts update completed. Health and configuration checks passed."
echo "Private backup directory: $osp_backup"
echo "Rollback command: sudo bash $osp_backup/rollback.sh"
