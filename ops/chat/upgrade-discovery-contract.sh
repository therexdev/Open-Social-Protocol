#!/usr/bin/env bash
# Read backup secrets privately. No environment file or key is written to disk.
set -Eeuo pipefail
umask 077
(( EUID == 0 )) || { echo 'Run with sudo bash.' >&2; exit 1; }
osp_release=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
exec 9>/run/lock/osp-mainnet-update.lock
flock -n 9 || { echo 'Another Open Social update is running.' >&2; exit 1; }
curl --fail --silent --max-time 5 http://127.0.0.1:8792/healthz | python3 -c 'import json,sys; d=json.load(sys.stdin); sys.exit(0 if d.get("ok") and d.get("groupAdmissionSupport")==1 else "Run update-discovery.sh successfully before upgrading the contract.")'
osp_image=osp-chat-discovery:0.9.6
docker build -f "$osp_release/ops/chat/Dockerfile.discovery" -t "$osp_image" "$osp_release"
install -d -m 700 /var/lib/osp-chat-deployment-progress
trap 'unset OSP_MAINNET_CONTRACT_SEED KOINOS_MAINNET_DEPLOYER_WIF' EXIT
read -rsp 'Original OSP_MAINNET_CONTRACT_SEED (hidden): ' OSP_MAINNET_CONTRACT_SEED
printf '\n'
read -rsp 'Original KOINOS_MAINNET_DEPLOYER_WIF (hidden): ' KOINOS_MAINNET_DEPLOYER_WIF
printf '\n'
export OSP_MAINNET_CONTRACT_SEED KOINOS_MAINNET_DEPLOYER_WIF
# Docker reads the exported values; they never appear in process arguments.
docker run --rm --env OSP_MAINNET_CONTRACT_SEED --env KOINOS_MAINNET_DEPLOYER_WIF \
 --mount type=bind,src=/var/lib/osp-chat-deployment-progress,dst=/app/deployment-progress \
 "$osp_image"
unset OSP_MAINNET_CONTRACT_SEED KOINOS_MAINNET_DEPLOYER_WIF
systemctl restart osp-chat
osp_ok=0
for attempt in {1..30}; do
  if curl --fail --silent --max-time 2 http://127.0.0.1:8792/healthz | python3 -c 'import json,sys; d=json.load(sys.stdin); sys.exit(0 if d.get("ok") and d.get("groupDiscoveryVersion")==1 and d.get("funding")=="shared-sponsor" else 1)' 2>/dev/null; then osp_ok=1; break; fi
  sleep 2
done
[[ "$osp_ok" == 1 ]] || { echo 'Contract update completed; chat has not reported ready yet. Preserve this release and check journalctl -u osp-chat.' >&2; exit 1; }
echo 'Group discovery, join links and approval requests are ready. The current Mana sponsor is unchanged.'
