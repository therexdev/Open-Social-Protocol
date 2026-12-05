#!/usr/bin/env bash
# Configuration-only update. Run on the existing server; does not deploy contracts.
set -Eeuo pipefail
umask 077
(( EUID == 0 )) || { echo 'Run with sudo bash.' >&2; exit 1; }
osp_container=osp-mainnet-sponsor-1
osp_limit=1000000000 # 10 Mana per operation; the daily allowance is unchanged.
exec 9>/run/lock/osp-mainnet-update.lock
flock -n 9 || { echo 'Another Open Social backend update is running.' >&2; exit 1; }
osp_project=$(docker inspect "$osp_container" --format '{{index .Config.Labels "com.docker.compose.project"}}')
osp_files=$(docker inspect "$osp_container" --format '{{index .Config.Labels "com.docker.compose.project.config_files"}}')
[[ "$osp_project" == osp-mainnet && -n "$osp_files" ]]
osp_workdir=$(docker inspect "$osp_container" --format '{{index .Config.Labels "com.docker.compose.project.working_dir"}}')
test -d "$osp_workdir"
cd "$osp_workdir"
IFS=',' read -ra osp_file_list <<< "$osp_files"
osp_compose=(docker compose -p "$osp_project")
for osp_file in "${osp_file_list[@]}"; do test -s "$osp_file"; osp_compose+=(-f "$osp_file"); done
"${osp_compose[@]}" config --quiet
osp_image=$(docker inspect "$osp_container" --format '{{.Image}}')
docker image inspect "$osp_image" >/dev/null
osp_old_limit=$(curl -fsS --max-time 10 http://127.0.0.1:8790/healthz | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d.get("ok") and d.get("network")=="mainnet"; print(d["policy"]["maxRcPerOp"])')
[[ "$osp_old_limit" =~ ^[0-9]+$ ]]
if (( osp_old_limit >= osp_limit )); then
  echo "Sponsor limit is already $osp_old_limit RC per operation. No change needed."
  exit 0
fi
install -d -m 700 /var/backups/osp
osp_backup=$(mktemp -d /var/backups/osp/prediction-rc-XXXXXXXX)
osp_tag="osp-sponsor-rc:${osp_backup##*/}"
docker image tag "$osp_image" "$osp_tag"
osp_override="$osp_backup/increased-limit.compose.yml"
cat > "$osp_override" <<YAML
services:
  sponsor:
    image: $osp_tag
    environment:
      OSP_SPONSOR_MAX_RC_PER_OP: '$osp_limit'
YAML
cat > "$osp_backup/rollback.compose.yml" <<YAML
services:
  sponsor:
    image: $osp_tag
    environment:
      OSP_SPONSOR_MAX_RC_PER_OP: '$osp_old_limit'
YAML
{
  printf '#!/usr/bin/env bash\nset -euo pipefail\n'
  printf 'cd %q\n' "$osp_workdir"
  printf '%q ' "${osp_compose[@]}" -f "$osp_backup/rollback.compose.yml" up -d --no-build --pull never --no-deps --force-recreate sponsor
  printf '\n'
} > "$osp_backup/rollback.sh"
chmod 700 "$osp_backup/rollback.sh"
"${osp_compose[@]}" -f "$osp_override" config --quiet
osp_changed=0
osp_fail() {
  local osp_code=$?
  trap - ERR INT TERM
  if (( osp_changed )); then
    echo 'Sponsor update failed; restoring the previous limit.' >&2
    bash "$osp_backup/rollback.sh" || true
  fi
  echo "Recovery command: sudo bash $osp_backup/rollback.sh" >&2
  exit "$osp_code"
}
trap osp_fail ERR
trap 'false' INT TERM
osp_changed=1
"${osp_compose[@]}" -f "$osp_override" up -d --no-build --pull never --no-deps --force-recreate sponsor
osp_ok=0
for osp_attempt in {1..30}; do
  if curl -fsS --max-time 2 http://127.0.0.1:8790/healthz | python3 -c 'import json,sys; d=json.load(sys.stdin); sys.exit(0 if d.get("ok") and d.get("network")=="mainnet" and d.get("policy",{}).get("maxRcPerOp")=="1000000000" else 1)' 2>/dev/null; then osp_ok=1; break; fi
  sleep 2
done
[[ "$osp_ok" == 1 ]]
osp_changed=0
trap - ERR INT TERM
echo 'Sponsor limit updated: 1000000000 RC (10 Mana) per operation.'
echo 'Existing image, keys, data, allowlist and daily allowance retained.'
echo 'If automatic sponsor registration is enabled, the service refreshes its policy record using its existing key. No contracts are redeployed.'
echo "Keep this Compose override for future updates: $osp_override"
echo "Rollback: sudo bash $osp_backup/rollback.sh"
