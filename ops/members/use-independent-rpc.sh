#!/usr/bin/env bash
# Configuration-only Open Social infrastructure correction; no KAI settings,
# application code, database, payer key or financial snapshot is replaced.
set -Eeuo pipefail
(( EUID == 0 )) || { echo 'Run with sudo bash use-independent-rpc.sh.' >&2; exit 1; }
umask 077
exec 9>/run/lock/osp-mainnet-update.lock
flock -n 9 || { echo 'Another Open Social update is running.' >&2; exit 1; }
install -d -m 0700 /var/backups/osp
osp_backup=$(mktemp -d /var/backups/osp/independent-rpc-XXXXXXXX)
osp_container=$(docker ps -q --filter label=com.docker.compose.project=osp-mainnet --filter label=com.docker.compose.service=sponsor)
[[ "$osp_container" =~ ^[0-9a-f]{12,64}$ ]] || { echo 'Expected one running Open Social mainnet sponsor.' >&2; exit 1; }
osp_files=$(docker inspect "$osp_container" --format '{{index .Config.Labels "com.docker.compose.project.config_files"}}')
IFS=',' read -ra osp_list <<< "$osp_files"
osp_compose=(docker compose -p osp-mainnet)
for osp_file in "${osp_list[@]}"; do test -s "$osp_file"; osp_compose+=(-f "$osp_file"); done
osp_override="$osp_backup/independent-rpc.compose.yml"
cat > "$osp_override" <<'YAML'
services:
  sponsor:
    environment:
      OSP_RPC: https://api.koinos.io,https://api.koinosblocks.com
  indexer:
    environment:
      OSP_RPC: https://api.koinos.io,https://api.koinosblocks.com
YAML
"${osp_compose[@]}" -f "$osp_override" config --quiet
"${osp_compose[@]}" -f "$osp_override" up -d --no-build --no-deps sponsor indexer
if [[ -f /etc/osp-chat/chat.env ]]; then
 cp -p /etc/osp-chat/chat.env "$osp_backup/chat.env"
 python3 - <<'PY'
from pathlib import Path
p=Path('/etc/osp-chat/chat.env');source=p.read_text();lines=source.splitlines();value='OSP_CHAT_RPC=https://api.koinos.io,https://api.koinosblocks.com';rows=[i for i,line in enumerate(lines)if line.startswith('OSP_CHAT_RPC=')]
if len(rows)>1:raise SystemExit('Duplicate chat RPC settings; preserved for operator review')
if rows:lines[rows[0]]=value
else:lines.append(value)
p.write_text('\n'.join(lines)+'\n')
PY
 systemctl restart osp-chat.service
fi
echo "Open Social RPC defaults now use independent public nodes. Keep this Compose override: $osp_override"
echo "Configuration-only backup: $osp_backup"
echo 'Run the read-only project-boundary audit again; no financial database was restored.'
