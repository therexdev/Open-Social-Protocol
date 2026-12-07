#!/usr/bin/env bash
# Packaging template. Run releases/0.16.4/install-chat-sharing.sh on the chat VPS.
set -Eeuo pipefail
umask 077
(( EUID == 0 )) || { echo 'Run with sudo bash.' >&2; exit 1; }
osp_target=/opt/osp-chat/apps/chat/dist/discovery.js
osp_node=/opt/osp-chat-runtime/bin/node
osp_sha=__DISCOVERY_SHA256__
test -x "$osp_node"
test -s "$osp_target"
systemctl is-active --quiet osp-chat
exec 9>/run/lock/osp-mainnet-update.lock
flock -n 9 || { echo 'Another Open Social update is running.' >&2; exit 1; }
curl --fail --silent --max-time 5 http://127.0.0.1:8792/healthz | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d.get("ok") and d.get("service")=="osp-chat" and d.get("groupDiscoveryVersion")==1, "Update chat discovery before installing message sharing."'
if [[ $(sha256sum "$osp_target" | cut -d ' ' -f 1) == "$osp_sha" ]]; then
  echo 'Chat message sharing is already installed.'
  exit 0
fi
install -d -m 700 /var/backups/osp
osp_backup=$(mktemp -d /var/backups/osp/chat-sharing-XXXXXXXX)
cp -a "$osp_target" "$osp_backup/discovery.js"
osp_stage=$(mktemp /opt/osp-chat/apps/chat/dist/.discovery-sharing-XXXXXXXX.mjs)
osp_changed=0
osp_fail(){
  local code=${1:-$?}
  trap - ERR INT TERM
  set +e
  rm -f -- "$osp_stage"
  if (( osp_changed )); then
    cp -a "$osp_backup/discovery.js" "$osp_target"
    systemctl restart osp-chat
  fi
  echo "Update stopped. Previous code is saved in $osp_backup" >&2
  exit "$code"
}
trap osp_fail ERR
trap 'osp_fail 130' INT
trap 'osp_fail 143' TERM
base64 --decode > "$osp_stage" <<'OSP_CHAT_DISCOVERY_MODULE'
__DISCOVERY_BASE64__
OSP_CHAT_DISCOVERY_MODULE
printf '%s  %s\n' "$osp_sha" "$osp_stage" | sha256sum --check --status
chown --reference="$osp_target" "$osp_stage"
chmod 644 "$osp_stage"
"$osp_node" --check "$osp_stage"
sudo -u osp-chat "$osp_node" --experimental-sqlite --input-type=module -e '
  import {pathToFileURL} from "node:url";
  const module=await import(pathToFileURL(process.argv[1]).href);
  if(typeof module.registerDiscovery!=="function")throw Error("The chat module could not be loaded.");
' "$osp_stage"
{
  printf '#!/usr/bin/env bash\nset -euo pipefail\n'
  printf 'cp -a %q %q\n' "$osp_backup/discovery.js" "$osp_target"
  printf 'systemctl restart osp-chat\n'
} > "$osp_backup/rollback.sh"
chmod 700 "$osp_backup/rollback.sh"
osp_changed=1
mv -f -- "$osp_stage" "$osp_target"
systemctl restart osp-chat
osp_ok=0
for attempt in {1..30}; do
  if curl --fail --silent --max-time 2 http://127.0.0.1:8792/healthz | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d.get("ok") and d.get("service")=="osp-chat"' 2>/dev/null; then osp_ok=1; break; fi
  sleep 1
done
[[ "$osp_ok" == 1 ]]
[[ $(sha256sum "$osp_target" | cut -d ' ' -f 1) == "$osp_sha" ]]
osp_changed=0
trap - ERR INT TERM
echo 'Public chat members can now include existing join links when posting messages to Open Social.'
echo "Rollback: sudo bash $osp_backup/rollback.sh"
