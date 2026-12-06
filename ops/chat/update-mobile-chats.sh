#!/usr/bin/env bash
# Code and configuration only. Chat/indexer databases and sponsor remain in place.
set -Eeuo pipefail
umask 077
(( EUID == 0 )) || { echo 'Run with sudo bash.' >&2; exit 1; }
osp_release=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
osp_chat=/opt/osp-chat
osp_node=/opt/osp-chat-runtime/bin/node
osp_compose="$osp_release/ops/mainnet/compose.yml"
test -x "$osp_node"
test -s /etc/osp-chat/chat.env
test -s /etc/osp/mainnet-indexer.env
test -s "$osp_chat/apps/chat/dist/main.js"
test -d "$osp_chat/node_modules"
"$osp_node" --input-type=module -e '
  import {readFileSync} from "node:fs";
  const release=JSON.parse(readFileSync(process.argv[1],"utf8"));
  if(release.phonePushVersion!==1||release.composedLinkPreviewsVersion!==1||release.notificationDetailsVersion!==1)throw Error("This source release does not include the detailed notification server update.");
' "$osp_release/apps/web/public/release.json"
exec 9>/run/lock/osp-mainnet-update.lock
flock -n 9 || { echo 'Another Open Social backend update is running.' >&2; exit 1; }
curl --fail --silent --max-time 5 http://127.0.0.1:8792/healthz | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d.get("ok") and d.get("funding")=="shared-sponsor" and d.get("groupAdmissionSupport")==1, "Update the chat discovery service first."'
osp_indexer=$(docker compose -f "$osp_compose" ps -q indexer)
test -n "$osp_indexer"
osp_old_image=$(docker inspect --format '{{.Image}}' "$osp_indexer")
install -d -m 700 /var/backups/osp
osp_backup=$(mktemp -d /var/backups/osp/mobile-chats-XXXXXXXX)
osp_image="osp-mobile-chats:${osp_backup##*/}"
docker tag "$osp_old_image" "osp-mobile-chats:before-${osp_backup##*/}"
cp -a /etc/osp-chat/chat.env "$osp_backup/chat.env"
cp -a /etc/osp/mainnet-indexer.env "$osp_backup/indexer.env"
osp_temporary=""
osp_changed=0
osp_fail(){
  local code=${1:-$?}
  trap - ERR INT TERM
  set +e
  [[ -z "$osp_temporary" ]] || docker rm "$osp_temporary" >/dev/null
  if (( osp_changed )); then bash "$osp_backup/rollback.sh"; fi
  echo "Update stopped. Recovery files: $osp_backup" >&2
  exit "$code"
}
trap osp_fail ERR
trap 'osp_fail 130' INT
trap 'osp_fail 143' TERM
echo 'Building the update while the current services keep running...'
docker build -t "$osp_image" -f "$osp_release/ops/mainnet/Dockerfile" "$osp_release"
docker run --rm --network none "$osp_image" node --experimental-sqlite --input-type=module -e 'await import("./apps/chat/dist/server.js"); await import("./apps/indexer/dist/linkPreview.js"); await import("web-push"); console.log("Server modules load successfully")'
osp_temporary=$(docker create "$osp_image")
mkdir -p "$osp_backup/staged"
# Workspace packages and all runtime dependencies must move together.
for osp_path in apps/chat packages/sdk packages/proto node_modules; do
  mkdir -p "$osp_backup/staged/$(dirname "$osp_path")" "$osp_backup/previous/$(dirname "$osp_path")"
  docker cp "$osp_temporary:/app/$osp_path" "$osp_backup/staged/$osp_path"
  cp -a "$osp_chat/$osp_path" "$osp_backup/previous/$osp_path"
done
docker rm "$osp_temporary" >/dev/null
osp_temporary=""
chown -R osp-chat:osp-chat "$osp_backup/staged"
{
  printf '#!/usr/bin/env bash\nset -euo pipefail\n'
  printf 'systemctl stop osp-chat\n'
  for osp_path in apps/chat packages/sdk packages/proto node_modules; do
    printf 'rm -rf -- %q\ncp -a %q %q\n' "$osp_chat/$osp_path" "$osp_backup/previous/$osp_path" "$osp_chat/$osp_path"
  done
  printf 'cp -a %q /etc/osp-chat/chat.env\ncp -a %q /etc/osp/mainnet-indexer.env\n' "$osp_backup/chat.env" "$osp_backup/indexer.env"
  printf 'docker tag %q osp-mainnet-services:local\n' "$osp_old_image"
  printf 'docker compose -f %q up -d --no-deps --force-recreate indexer\n' "$osp_compose"
  printf 'systemctl start osp-chat\n'
} > "$osp_backup/rollback.sh"
chmod 700 "$osp_backup/rollback.sh"

echo 'Installing notification configuration and restarting the indexer and chat service...'
osp_changed=1
"$osp_node" "$osp_release/ops/chat/configure-mobile-push.mjs"
docker tag "$osp_image" osp-mainnet-services:local
docker compose -f "$osp_compose" up -d --no-deps --force-recreate indexer
systemctl stop osp-chat
for osp_path in apps/chat packages/sdk packages/proto node_modules; do
  rm -rf -- "$osp_chat/$osp_path"
  cp -a "$osp_backup/staged/$osp_path" "$osp_chat/$osp_path"
done
(cd "$osp_chat" && sudo -u osp-chat "$osp_node" --experimental-sqlite --input-type=module -e 'await import("./apps/chat/dist/server.js"); console.log("Installed chat modules load successfully")')
systemctl start osp-chat
osp_ok=0
for attempt in {1..30}; do
  if curl --fail --silent --max-time 2 http://127.0.0.1:8792/healthz | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d.get("ok") and d.get("phonePushVersion")==1 and d.get("notificationDetailsVersion")==1 and d.get("pushAvailable") and d.get("activityPushConfigured") and d.get("funding")=="shared-sponsor"' 2>/dev/null; then osp_ok=1; break; fi
  sleep 2
done
[[ "$osp_ok" == 1 ]]
# Verify the actual authenticated activity bridge, without printing its secret.
"$osp_node" --input-type=module -e '
  import {readFileSync} from "node:fs";
  const env=readFileSync("/etc/osp-chat/chat.env","utf8");
  const token=env.match(/^OSP_PUSH_DELIVERY_TOKEN=(.+)$/m)?.[1];
  const url=env.match(/^OSP_PUSH_INDEXER_URL=(.+)$/m)?.[1];
  const response=await fetch(`${url}/internal/push/activity`,{method:"POST",headers:{authorization:`Bearer ${token}`,"content-type":"application/json"},body:JSON.stringify({accounts:[]}),signal:AbortSignal.timeout(10000)});
  const data=await response.json();
  if(!response.ok||!Array.isArray(data.cursors)||data.notificationDetailsVersion!==1)throw Error("Activity bridge did not pass its detailed notification check");
  console.log("Activity notification connection passed");'
osp_changed=0
trap - ERR INT TERM
echo 'Detailed phone notifications and direct links are ready. Upload the matching frontend next.'
echo "Application rollback (retains live messages and activity): sudo bash $osp_backup/rollback.sh"
