#!/usr/bin/env bash
# Standalone Members payload installer. No KAI server, key or database is used.
set -Eeuo pipefail
umask 077
(( EUID == 0 )) || { echo 'Run with sudo bash install-service.sh.' >&2; exit 1; }
osp_payload=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
(cd "$osp_payload" && sha256sum -c SHA256SUMS)
exec 9>/run/lock/osp-mainnet-update.lock
flock -n 9 || { echo 'Another Open Social update is running.' >&2; exit 1; }
osp_node=$(command -v node)
"$osp_node" -e 'const [major,minor]=process.versions.node.split(".").map(Number);if(major<22||(major===22&&minor<5))throw Error("Use the existing Open Social Node 24 runtime (minimum 22.5)")'
id osp-members >/dev/null 2>&1 || useradd --system --home-dir /var/lib/osp-members --shell /usr/sbin/nologin osp-members
runuser -u osp-members -- "$osp_node" --version >/dev/null
install -d -m 0755 /opt/osp-members /opt/osp-members/releases
install -d -m 0700 -o osp-members -g osp-members /var/lib/osp-members
install -d -m 0755 -o root -g osp-members /etc/osp-members
install -d -m 0700 /var/backups/osp
osp_id=$(sha256sum "$osp_payload/SHA256SUMS" | cut -d ' ' -f 1)
osp_release="/opt/osp-members/releases/$osp_id"
if [[ ! -f "$osp_release/.installed" ]]; then
  mkdir -p "$osp_release"
  chmod 0755 "$osp_release"
  install -m 0644 "$osp_payload/server.mjs" "$osp_payload/package.json" "$osp_payload/package-lock.json" "$osp_release/"
  install -m 0644 "$osp_payload/deployment.json" "$osp_release/deployment.json"
  cp -a "$osp_payload/contract-tools" "$osp_release/"
  # npm runs as root, but its public runtime files must be readable by the
  # dedicated service user. Keep the outer private-state umask unchanged.
  (cd "$osp_release" && umask 022 && npm ci --omit=dev --ignore-scripts)
fi
# Public code only: never traverse the service's key/state folder or the
# contract operator's private deployment-progress directory.
osp_readable_runtime() {
  chmod -R a+rX "$osp_release/node_modules"
  chmod 0755 "$osp_release/contract-tools"
  for osp_public in scripts deployments packages; do
    chmod -R a+rX "$osp_release/contract-tools/$osp_public"
  done
}
osp_readable_runtime
(cd "$osp_release" && runuser -u osp-members -- "$osp_node" --experimental-sqlite --input-type=module -e 'await Promise.all([import("koilib"),import("fastify"),import("@fastify/cors"),import("node:sqlite")]);console.log("Members runtime imports passed as the service user")')
touch "$osp_release/.installed"
chmod 0644 "$osp_release/.installed"
osp_env=/etc/osp-members/members.env
if [[ ! -f "$osp_env" ]]; then
  cat > "$osp_env" <<ENV
OSP_MEMBERS_STATE=/var/lib/osp-members
OSP_MEMBERS_DEPLOYMENT=$osp_release/deployment.json
OSP_MEMBERS_PUBLIC_URL=https://sponsor.opensocial.online/api/members
OSP_MEMBERS_HOST=127.0.0.1
OSP_MEMBERS_PORT=8794
OSP_MEMBERS_RPC=https://api.koinos.io,https://api.koinosblocks.com
OSP_MEMBERS_ORIGINS=https://opensocial.online,https://www.opensocial.online
OSP_MEMBERS_QUOTE_WIF_FILE=/var/lib/osp-members/quote.wif
ENV
  chmod 0640 "$osp_env"
  chown root:osp-members "$osp_env"
else
  echo 'Preserving existing Members environment settings.'
fi
# The key generator loads dependencies from the installed release, never KAI.
install -m 0644 "$osp_payload/generate-quote-key.mjs" "$osp_release/generate-quote-key.mjs"
osp_signer=$(runuser -u osp-members -- "$osp_node" "$osp_release/generate-quote-key.mjs" /var/lib/osp-members/quote.wif)
printf '%s\n' "$osp_signer" > /etc/osp-members/quote-signer.pub
chmod 0644 /etc/osp-members/quote-signer.pub
printf '%s\n' "$osp_release/contract-tools" > /etc/osp-members/contract-tools.path
chmod 0644 /etc/osp-members/contract-tools.path
osp_backup=$(mktemp -d /var/backups/osp/members-service-XXXXXXXX)
if [[ -f /etc/systemd/system/osp-members.service ]]; then cp -p /etc/systemd/system/osp-members.service "$osp_backup/osp-members.service"; fi
cat > /etc/systemd/system/osp-members.service <<UNIT
[Unit]
Description=Open Social independent memberships and pricing
After=network-online.target
Wants=network-online.target
[Service]
Type=simple
User=osp-members
Group=osp-members
WorkingDirectory=$osp_release
EnvironmentFile=$osp_env
ExecStart=$osp_node --experimental-sqlite $osp_release/server.mjs
Restart=on-failure
RestartSec=5
TimeoutStopSec=180
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/var/lib/osp-members
UMask=0077
[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable osp-members.service
systemctl restart osp-members.service
osp_ready=0
for osp_attempt in {1..15}; do
  if curl --fail --silent --max-time 3 http://127.0.0.1:8794/healthz | python3 -c 'import sys,json;v=json.load(sys.stdin);assert v.get("ok") and v.get("scope")=="open-social"' 2>/dev/null; then osp_ready=1; break; fi
  sleep 2
done
[[ "$osp_ready" == 1 ]] || { echo 'Members did not become healthy; preserve the service journal and state.' >&2; exit 1; }
install -m 0644 "$osp_payload/nginx-location.conf" /etc/nginx/snippets/osp-members.conf
"$osp_node" "$osp_payload/install-nginx.mjs"
echo "Open Social membership quote signer: $osp_signer"
echo 'Keep /var/lib/osp-members/quote.wif private and backed up. No key is copied from KAI.'
echo 'Next: run the one-time KAI issuer cleanup, then simulate and execute the Open Social signer rotation.'
echo "Contract tools: $osp_release/contract-tools"
echo "Service configuration backup: $osp_backup"
