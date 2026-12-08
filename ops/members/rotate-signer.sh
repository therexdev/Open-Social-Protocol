#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
mkdir -p deployment-progress
exec 9>deployment-progress/membership-signer.lock
flock -n 9 || { echo 'Another Open Social signer rotation is running.' >&2; exit 1; }
if [[ -z "${OSP_MAINNET_CONTRACT_SEED:-}" ]]; then
  read -r -s -p 'Existing Open Social mainnet contract seed: ' OSP_MAINNET_CONTRACT_SEED
  printf '\n'
  export OSP_MAINNET_CONTRACT_SEED
fi
if [[ -z "${KOINOS_MAINNET_DEPLOYER_WIF:-}" ]]; then
  read -r -s -p 'Existing Open Social deployment Mana payer WIF: ' KOINOS_MAINNET_DEPLOYER_WIF
  printf '\n'
  export KOINOS_MAINNET_DEPLOYER_WIF
fi
exec node --import tsx scripts/rotate-membership-signer.ts --network mainnet "$@"
