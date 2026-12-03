#!/usr/bin/env bash
# Update the existing chat service and its SDK; retain the database, keys and sponsor.
set -Eeuo pipefail
umask 077
(( EUID == 0 )) || { echo 'Run with sudo bash.' >&2; exit 1; }
osp_release=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
osp_chat=/opt/osp-chat
osp_node=/opt/osp-chat-runtime/bin/node
test -s /etc/osp-chat/chat.env
test -s "$osp_chat/apps/chat/dist/main.js"
test -s "$osp_chat/packages/sdk/dist/index.js"
test -x "$osp_node"
grep -Fq 'saved-images-discovery-0.9.6' "$osp_release/apps/web/public/release.json"
exec 9>/run/lock/osp-mainnet-update.lock
flock -n 9 || { echo 'Another Open Social backend update is running.' >&2; exit 1; }
osp_before=$(curl --fail --silent --max-time 5 http://127.0.0.1:8792/healthz)
python3 -c 'import json,sys; d=json.loads(sys.argv[1]); sys.exit(0 if d.get("ok") and d.get("funding")=="shared-sponsor" else 1)' "$osp_before"
osp_can_rollback=$(python3 -c 'import json,sys; d=json.loads(sys.argv[1]); print(1 if d.get("groupAdmissionSupport")==1 or d.get("groupDiscoveryVersion",0)==0 else 0)' "$osp_before")
osp_sdk_path=$(cd "$osp_chat/apps/chat" && "$osp_node" --input-type=module -e 'console.log(import.meta.resolve("@osp/sdk"))')
[[ "$osp_sdk_path" == file:///opt/osp-chat/packages/sdk/dist/index.js ]] || { echo 'The chat SDK is installed at a different location. Stop and review the service paths.' >&2; exit 1; }

install -d -m 700 /var/backups/osp
osp_backup=$(mktemp -d /var/backups/osp/chat-discovery-XXXXXXXX)
osp_image=osp-live-chat:${osp_backup##*/}
osp_temporary=""
osp_changed=0
osp_package_paths() {
  case "$1" in
    chat) osp_base=apps/chat; osp_source=src ;;
    sdk) osp_base=packages/sdk; osp_source=src ;;
    proto) osp_base=packages/proto; osp_source=osp ;;
    *) return 1 ;;
  esac
}
osp_fail() {
  local code=${1:-$?}
  trap - ERR INT TERM
  set +e
  [[ -z "$osp_temporary" ]] || docker rm "$osp_temporary" >/dev/null
  if (( osp_changed && osp_can_rollback )); then
    echo 'Update failed before activation; restoring the compatible saved chat application and SDK.' >&2
    bash "$osp_backup/rollback.sh"
  fi
  echo "Update stopped. Recovery files: $osp_backup" >&2
  exit "$code"
}
trap osp_fail ERR
trap 'osp_fail 130' INT
trap 'osp_fail 143' TERM

echo 'Building while the current chat service keeps running...'
docker build -t "$osp_image" -f "$osp_release/ops/mainnet/Dockerfile" "$osp_release"
docker run --rm --network none "$osp_image" node --experimental-sqlite --input-type=module -e 'await import("./apps/chat/dist/server.js"); await import("./apps/chat/dist/ledger.js"); console.log("Chat service modules load successfully")'
osp_temporary=$(docker create "$osp_image")
for osp_part in chat sdk proto; do
  osp_package_paths "$osp_part"
  mkdir "$osp_backup/staged-$osp_part"
  docker cp "$osp_temporary:/app/$osp_base/dist/." "$osp_backup/staged-$osp_part/"
  chown -R --reference="$osp_chat/$osp_base/dist" "$osp_backup/staged-$osp_part"
  find "$osp_backup/staged-$osp_part" -type d -exec chmod 755 {} +
  find "$osp_backup/staged-$osp_part" -type f -exec chmod 644 {} +
  cp -a "$osp_chat/$osp_base/dist" "$osp_backup/$osp_part-dist"
  # Runtime-only deployments need dist, not development source directories.
  # Protobuf sources, when installed, live in osp/ rather than src/.
  if [[ -d "$osp_chat/$osp_base/$osp_source" ]]; then
    cp -a "$osp_chat/$osp_base/$osp_source" "$osp_backup/$osp_part-source"
    cp -a "$osp_release/$osp_base/$osp_source" "$osp_backup/staged-$osp_part-source"
    chown -R --reference="$osp_chat/$osp_base/$osp_source" "$osp_backup/staged-$osp_part-source"
    find "$osp_backup/staged-$osp_part-source" -type d -exec chmod 755 {} +
    find "$osp_backup/staged-$osp_part-source" -type f -exec chmod 644 {} +
  fi
done
docker rm "$osp_temporary" >/dev/null
osp_temporary=""
{
  printf '#!/usr/bin/env bash\nset -euo pipefail\n'
  # Refuse an old v1-only application after the irreversible contract upgrade.
  if ! python3 -c 'import json,sys; sys.exit(0 if json.loads(sys.argv[1]).get("groupAdmissionSupport")==1 else 1)' "$osp_before"; then
    printf 'if [[ -f /var/lib/osp-chat-deployment-progress/chat-discovery/mainnet.json ]]; then echo "Contract upgrade started; keep the compatible service code and repair forward. No rollback was performed." >&2; exit 1; fi\n'
  fi
  printf 'systemctl stop osp-chat\n'
  for osp_part in chat sdk proto; do
    osp_package_paths "$osp_part"
    printf 'cp -a %q/. %q/\n' "$osp_backup/$osp_part-dist" "$osp_chat/$osp_base/dist"
    if [[ -d "$osp_backup/$osp_part-source" ]]; then
      printf 'cp -a %q/. %q/\n' "$osp_backup/$osp_part-source" "$osp_chat/$osp_base/$osp_source"
    fi
  done
  printf 'systemctl start osp-chat\n'
} > "$osp_backup/rollback.sh"
chmod 700 "$osp_backup/rollback.sh"

echo 'Installing the prepared update and restarting chat...'
osp_changed=1
systemctl stop osp-chat
for osp_part in chat sdk proto; do
  osp_package_paths "$osp_part"
  cp -a "$osp_backup/staged-$osp_part/." "$osp_chat/$osp_base/dist/"
  if [[ -d "$osp_backup/staged-$osp_part-source" ]]; then
    cp -a "$osp_backup/staged-$osp_part-source/." "$osp_chat/$osp_base/$osp_source/"
  fi
done
(cd "$osp_chat" && sudo -u osp-chat "$osp_node" --experimental-sqlite --input-type=module -e 'await import("./apps/chat/dist/server.js"); console.log("Installed chat modules load successfully")')
systemctl start osp-chat
osp_ok=0
for attempt in {1..30}; do
  if curl --fail --silent --max-time 2 http://127.0.0.1:8792/healthz | python3 -c 'import json,sys; d=json.load(sys.stdin); sys.exit(0 if d.get("ok") and d.get("funding")=="shared-sponsor" and d.get("liveGroupUpdates")==1 and d.get("deliveryVersion")==2 and d.get("groupAdmissionSupport")==1 else 1)' 2>/dev/null; then osp_ok=1; break; fi
  sleep 2
done
[[ "$osp_ok" == 1 ]]
osp_changed=0
trap - ERR INT TERM
echo 'Updated: chat supports the existing contract and the discovery upgrade. Run upgrade-discovery-contract.sh next.'
echo 'Chat data, account keys, and the current Mana sponsor were preserved.'
echo "Application backup: $osp_backup (do not downgrade a v2 contract to the old service)."
