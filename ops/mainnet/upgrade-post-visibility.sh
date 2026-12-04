#!/usr/bin/env bash
# Read existing backup credentials privately; never write them to a file or arguments.
set -Eeuo pipefail
umask 077
(( EUID == 0 )) || { echo 'Run with sudo bash.' >&2; exit 1; }
osp_action=${1:-simulate}
[[ "$osp_action" == simulate || "$osp_action" == upgrade ]] || { echo 'Use simulate or upgrade.' >&2; exit 1; }
exec 9>/run/lock/osp-mainnet-update.lock
flock -n 9 || { echo 'Another Open Social update is running.' >&2; exit 1; }
curl --fail --silent --max-time 5 http://127.0.0.1:8789/v1/status | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d.get("healthy") and d.get("postVisibilityVersion")==1, "Run update-post-visibility.sh first."'
osp_image=osp-post-visibility:0.11.0
docker image inspect "$osp_image" >/dev/null
install -d -m 700 /var/lib/osp-post-visibility-deployment
trap 'unset OSP_MAINNET_CONTRACT_SEED KOINOS_MAINNET_DEPLOYER_WIF' EXIT
read -rsp 'Original OSP_MAINNET_CONTRACT_SEED (hidden): ' OSP_MAINNET_CONTRACT_SEED
printf '\n'
read -rsp 'Original KOINOS_MAINNET_DEPLOYER_WIF (hidden): ' KOINOS_MAINNET_DEPLOYER_WIF
printf '\n'
export OSP_MAINNET_CONTRACT_SEED KOINOS_MAINNET_DEPLOYER_WIF
docker run --rm --user 0:0 --env OSP_MAINNET_CONTRACT_SEED --env KOINOS_MAINNET_DEPLOYER_WIF \
  --mount type=bind,src=/var/lib/osp-post-visibility-deployment,dst=/app/deployment-progress \
  "$osp_image" node --import tsx scripts/upgrade-post-visibility.ts --network mainnet --action "$osp_action"
