#!/usr/bin/env bash
# Build first, then update only the existing sponsor and chat relay. No contract deployment.
set -Eeuo pipefail
umask 077
(( EUID == 0 )) || { echo 'Run with sudo bash.' >&2; exit 1; }
osp_release=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
osp_chat=/opt/osp-chat
osp_container=osp-mainnet-sponsor-1
osp_contract=1J7FY3j9vWRXBF4yUrtPNoDnJWAWdBXXci
osp_relay=1BkycZGR3WoFr4gdT5s1SmLVmKVp3Fqyjo
test -s /etc/osp-chat/chat.env
test -s "$osp_chat/apps/chat/dist/main.js"
test -s "$osp_release/deployments/chat-groups/mainnet.json"
grep -Fq 'live-social-updates-0.9.3' "$osp_release/apps/web/public/release.json"
exec 9>/run/lock/osp-mainnet-update.lock
flock -n 9 || { echo 'Another Open Social backend update is running.' >&2; exit 1; }

# Preserve the actual Compose files, including any prior deployment overrides.
osp_files=$(docker inspect "$osp_container" --format '{{index .Config.Labels "com.docker.compose.project.config_files"}}')
osp_project=$(docker inspect "$osp_container" --format '{{index .Config.Labels "com.docker.compose.project"}}')
[[ "$osp_project" == osp-mainnet && -n "$osp_files" ]]
IFS=',' read -ra osp_file_list <<< "$osp_files"
osp_compose=(docker compose -p "$osp_project")
for osp_file in "${osp_file_list[@]}"; do test -s "$osp_file"; osp_compose+=(-f "$osp_file"); done
[[ $(docker inspect "$osp_container" --format '{{range .Mounts}}{{if eq .Destination "/app/data"}}{{.Type}}:{{.Name}}{{end}}{{end}}') == volume:osp-mainnet_mainnet-sponsor ]]
"${osp_compose[@]}" config --quiet
osp_actual_relay=$(cd "$osp_chat" && /opt/osp-chat-runtime/bin/node --input-type=module -e 'import {readFileSync} from "node:fs"; import {Signer} from "koilib"; console.log(Signer.fromWif(readFileSync("/etc/osp-chat/payer.wif","utf8").trim()).getAddress())')
[[ "$osp_actual_relay" == "$osp_relay" ]] || { echo 'The chat signing address changed. Stop and review the sponsor configuration.' >&2; exit 1; }

install -d -m 700 /var/backups/osp
osp_backup=$(mktemp -d /var/backups/osp/shared-chat-XXXXXXXX)
osp_suffix=${osp_backup##*/}
osp_image=osp-shared-chat:$osp_suffix
osp_recovery=osp-sponsor-recovery:$osp_suffix
osp_old_image=$(docker inspect "$osp_container" --format '{{.Image}}')
osp_stage="$osp_backup/staged-chat"
osp_temporary=""
osp_changed=0

osp_fail() {
  local code=${1:-$?}
  trap - ERR INT TERM
  set +e
  [[ -z "$osp_temporary" ]] || docker rm "$osp_temporary" >/dev/null
  if (( osp_changed )); then
    echo 'Update failed; restoring the saved sponsor and chat application.' >&2
    bash "$osp_backup/rollback.sh"
  fi
  echo "Update stopped. Backup and recovery files: $osp_backup" >&2
  exit "$code"
}
trap osp_fail ERR
trap 'osp_fail 130' INT
trap 'osp_fail 143' TERM

echo 'Building the new service image while the current services keep running...'
docker build -t "$osp_image" -f "$osp_release/ops/mainnet/Dockerfile" "$osp_release"
docker run --rm --network none "$osp_image" node --experimental-sqlite --input-type=module -e 'await import("./apps/chat/dist/ledger.js"); await import("./apps/sponsor/dist/server.js"); console.log("Service modules load successfully")'
mkdir "$osp_stage"
osp_temporary=$(docker create "$osp_image")
docker cp "$osp_temporary:/app/apps/chat/dist/." "$osp_stage/"
docker rm "$osp_temporary" >/dev/null
osp_temporary=""
# Staging is private; installed code must retain the service's readable ownership
# and directory permissions rather than inheriting this backup directory's mode.
chown -R --reference="$osp_chat/apps/chat/dist" "$osp_stage"
find "$osp_stage" -type d -exec chmod 755 {} +
find "$osp_stage" -type f -exec chmod 644 {} +

if docker image inspect "$osp_old_image" >/dev/null 2>&1; then
  docker image tag "$osp_old_image" "$osp_recovery"
else
  docker export --output "$osp_backup/sponsor-rootfs.tar" "$osp_container"
  docker import --change 'USER node' --change 'WORKDIR /app' --change 'ENV PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin' --change 'CMD ["node","--experimental-sqlite","apps/sponsor/dist/main.js"]' "$osp_backup/sponsor-rootfs.tar" "$osp_recovery"
fi
cp -a /etc/osp-chat/chat.env "$osp_backup/chat.env"
cp -a "$osp_chat/apps/chat/dist" "$osp_backup/chat-dist"
cp -a "$osp_chat/apps/chat/src" "$osp_backup/chat-src"
printf 'services:\n  sponsor:\n    image: %s\n' "$osp_recovery" > "$osp_backup/rollback.compose.yml"
{
  printf '#!/usr/bin/env bash\nset -euo pipefail\n'
  printf '%q ' "${osp_compose[@]}" -f "$osp_backup/rollback.compose.yml" up -d --no-build --no-deps --force-recreate sponsor; printf '\n'
  printf 'systemctl stop osp-chat\n'
  printf 'cp -a %q/. %q/\n' "$osp_backup/chat-dist" "$osp_chat/apps/chat/dist"
  printf 'cp -a %q/. %q/\n' "$osp_backup/chat-src" "$osp_chat/apps/chat/src"
  printf 'cp -a %q %q\n' "$osp_backup/chat.env" /etc/osp-chat/chat.env
  printf 'systemctl start osp-chat\n'
} > "$osp_backup/rollback.sh"
chmod 700 "$osp_backup/rollback.sh"
osp_override="$osp_backup/shared-sponsor.compose.yml"
cat > "$osp_override" <<YAML
services:
  sponsor:
    image: $osp_image
    environment:
      OSP_CHAT_GROUPS_CONTRACT: $osp_contract
      OSP_CHAT_RELAY_ACCOUNT: $osp_relay
YAML
"${osp_compose[@]}" -f "$osp_override" config --quiet

osp_changed=1
"${osp_compose[@]}" -f "$osp_override" up -d --no-build --no-deps --force-recreate sponsor
osp_ok=0
for attempt in {1..30}; do
  if curl --fail --silent --max-time 2 http://127.0.0.1:8790/.well-known/osp-sponsor.json | python3 -c 'import json,sys; d=json.load(sys.stdin); sys.exit(0 if any(x["contract"]==sys.argv[1] for x in d["policy"]["allowed"]) else 1)' "$osp_contract" 2>/dev/null; then osp_ok=1; break; fi
  sleep 2
done
[[ "$osp_ok" == 1 ]]
systemctl stop osp-chat
cp -a "$osp_stage/." "$osp_chat/apps/chat/dist/"
for osp_name in ledger main server; do install -m 644 "$osp_release/apps/chat/src/$osp_name.ts" "$osp_chat/apps/chat/src/$osp_name.ts"; done
python3 - <<'PY'
from pathlib import Path
p=Path('/etc/osp-chat/chat.env')
lines=[line for line in p.read_text().splitlines() if not line.strip().startswith('OSP_CHAT_SPONSOR_URL=')]
p.write_text('\n'.join(lines)+'\nOSP_CHAT_SPONSOR_URL=http://127.0.0.1:8790\n')
PY
systemctl start osp-chat
osp_ok=0
for attempt in {1..30}; do
  if curl --fail --silent --max-time 2 http://127.0.0.1:8792/healthz | python3 -c 'import json,sys; d=json.load(sys.stdin); sys.exit(0 if d.get("ok") and d.get("funding")=="shared-sponsor" else 1)' 2>/dev/null; then osp_ok=1; break; fi
  sleep 2
done
[[ "$osp_ok" == 1 ]]
osp_changed=0
trap - ERR INT TERM
echo 'Updated: group administration uses the existing Mana sponsor. No KOIN funding of the chat key is needed.'
echo 'Indexer, accounts, nginx, contracts, and database volumes were not replaced.'
echo "Recovery command: sudo bash $osp_backup/rollback.sh"
echo "Compose override (keep this file for future sponsor updates): $osp_override"
