#!/usr/bin/env bash
set -euo pipefail
umask 077
update_root="${OSP_PREDICTIONS_UPDATE_DIR:-$HOME/osp-predictions-0.15.0}"
mode=upgrade
admin_target=''
if [[ "${1:-}" == --set-admin && $# == 2 && -n "$2" ]]; then
  mode=setting
  admin_target="$2"
elif [[ $# != 0 ]]; then
  printf '%s\n' 'Usage: bash run-upgrade.sh [--set-admin ADDRESS_OR_disabled]' >&2
  exit 2
fi
archive="$update_root/operator-update.zip"
release="$update_root/OpenSocial-Predictions-0.15.0-Operator-Update"
expected_hash='5e68f11622a6abb1ea155ba9a4af2f047baa6d489c64c4da17934ecc9e840b85'
trap 'unset KOINOS_MAINNET_DEPLOYER_WIF OSP_MAINNET_CONTRACT_SEED' EXIT
for command_name in python3 sha256sum node npm awk; do
  command -v "$command_name" >/dev/null || { printf 'Required program missing: %s\n' "$command_name" >&2; exit 1; }
done
printf '%s  %s\n' "$expected_hash" "$archive" | sha256sum --check --status
if [[ ! -d "$release" ]]; then
  python3 -m zipfile -e "$archive" "$update_root"
fi
cd "$release"
printf 'Working directory: %s\n' "$PWD"
node --version
if [[ ! -f .predictions-prepared ]]; then
  sha256sum --check --status SHA256SUMS
  printf '%s\n' 'Installing dependencies and testing the release contracts...'
  npm ci --no-audit --no-fund
  node scripts/build.mjs packages/proto packages/sdk
  node --import tsx scripts/test-claims-contract.ts
  node --import tsx scripts/test-claims-integration.ts
  touch .predictions-prepared
else
  awk '$2 != "deployments/mainnet.json" && $2 != "deployments/claims/mainnet.json"' SHA256SUMS | sha256sum --check --status
  printf '%s\n' 'Using the prepared release and retaining saved transaction checkpoints.'
fi
if [[ "$mode" == upgrade ]] && node -e 'const fs=require("node:fs");const m=JSON.parse(fs.readFileSync("deployments/claims/mainnet.json","utf8"));process.exit(m.adminCorrections===1 ? 0 : 1)'; then
  node --import tsx scripts/upgrade-claims-admin.ts --network mainnet --action verify
  printf '%s\n' 'This contract update is already deployed and verified.'
  exit 0
fi
if [[ "$mode" == setting ]]; then
  printf 'Preparation passed. You are changing the MAINNET result admin to: %s\n' "$admin_target"
else
  printf '%s\n' 'Preparation passed. You are upgrading the existing MAINNET Claims and Publications contracts.'
  printf '%s\n' 'Result admin: 1EiR6tc8jtVK6boR5w1chjq17XEXXHiNk4'
fi
printf '%s\n' 'Enter the ORIGINAL credentials at the hidden prompts. Do not create a new seed.'
IFS= read -r -s -p 'Original mainnet deployer WIF: ' KOINOS_MAINNET_DEPLOYER_WIF </dev/tty
printf '\n'
IFS= read -r -s -p 'Original mainnet contract seed: ' OSP_MAINNET_CONTRACT_SEED </dev/tty
printf '\n'
[[ -n "$KOINOS_MAINNET_DEPLOYER_WIF" && -n "$OSP_MAINNET_CONTRACT_SEED" ]] || { printf '%s\n' 'Both credentials are required.' >&2; exit 1; }
export KOINOS_MAINNET_DEPLOYER_WIF OSP_MAINNET_CONTRACT_SEED
if [[ "$mode" == setting ]]; then
  node --import tsx scripts/set-claims-result-admin.ts --network mainnet --admin "$admin_target" --action simulate
  node --import tsx scripts/set-claims-result-admin.ts --network mainnet --admin "$admin_target" --action apply
  node --import tsx scripts/set-claims-result-admin.ts --network mainnet --admin "$admin_target" --action verify
else
  node --import tsx scripts/upgrade-claims-admin.ts --network mainnet --action accounts
  node --import tsx scripts/upgrade-claims-admin.ts --network mainnet --action simulate
  node --import tsx scripts/upgrade-claims-admin.ts --network mainnet --action deploy
  node --import tsx scripts/upgrade-claims-admin.ts --network mainnet --action verify
  printf '%s\n' 'Upload the separate frontend ZIP contents to /dev/temp/DB568/ on your web hosting.'
fi
printf '%s\n' 'Verified. Keep this directory and its transaction checkpoints.'
