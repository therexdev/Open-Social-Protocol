#!/usr/bin/env bash
set -euo pipefail
if [ "${EUID}" -ne 0 ]; then echo 'Run this installer with sudo.' >&2; exit 1; fi
repo=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
if [ "$repo" != /opt/osp-chat ]; then echo 'Clone this release into /opt/osp-chat first.' >&2; exit 1; fi
node_bin=$(command -v node)
"$node_bin" -e 'if(Number(process.versions.node.split(".")[0])<24)throw Error("Use ops/chat/install-node.sh to install the tested Node 24 runtime")'
test -f "$repo/apps/chat/dist/main.js" || { echo 'Build packages/proto, packages/sdk and apps/chat first.' >&2; exit 1; }
test -f "$repo/deployments/chat-groups/mainnet.json" || { echo 'Deploy chat_groups with the GitHub workflow, then git pull first.' >&2; exit 1; }
id osp-chat >/dev/null 2>&1 || useradd --system --home-dir /var/lib/osp-chat --shell /usr/sbin/nologin osp-chat
install -d -m 0750 -o osp-chat -g osp-chat /var/lib/osp-chat /var/lib/osp-chat/files
install -d -m 0750 -o root -g osp-chat /etc/osp-chat
if [ ! -f /etc/osp-chat/chat.env ]; then install -m 0640 -o root -g osp-chat "$repo/ops/chat/chat.env.example" /etc/osp-chat/chat.env; fi
"$node_bin" "$repo/ops/chat/create-payer.mjs" /etc/osp-chat/payer.wif
chown osp-chat:osp-chat /etc/osp-chat/payer.wif
cat > /etc/systemd/system/osp-chat.service <<EOF
[Unit]
Description=Open Social encrypted messaging
After=network-online.target
Wants=network-online.target
[Service]
Type=simple
User=osp-chat
Group=osp-chat
WorkingDirectory=/opt/osp-chat
EnvironmentFile=/etc/osp-chat/chat.env
ExecStart=$node_bin --experimental-sqlite /opt/osp-chat/apps/chat/dist/main.js
Restart=on-failure
RestartSec=5
TimeoutStopSec=30
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/var/lib/osp-chat
UMask=0077
[Install]
WantedBy=multi-user.target
EOF
install -m 0644 "$repo/ops/chat/nginx-location.conf" /etc/nginx/snippets/osp-chat.conf
systemctl daemon-reload
echo 'Installed. Fund the public chat payer above, configure optional R2 in /etc/osp-chat/chat.env, then start osp-chat.'
echo 'Add include /etc/nginx/snippets/osp-chat.conf; inside the HTTPS server block for sponsor.opensocial.online.'
