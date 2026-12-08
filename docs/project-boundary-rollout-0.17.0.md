# Independent Open Social membership rollout — 0.17.0

Open Social owns membership prices, quote signing, the Members page, membership
confirmation, badges and social Mana policy. KAI remains the embedded agent and
AI-credit provider, including optional existing-account use. Its native credit
price/verifier settings do not change. No KAI desktop update is required.

The former shared KAI pricing installer is retired. Do not run it. The live
Open Social membership contract currently trusts KAI's credit-verifier key, so
both the independent service and the owner-authorized signer rotation below are
needed. Moving a price setting alone does not separate the projects.

The operator's pre-migration audit confirms KAI is on the required
`0e696e55fc60ac24680d4cc2931ec32a2e665777` release. Open Social's sponsor and
indexer still prefer the KAI-hosted RPC, and no independent Members service is
listed. These read-only reports verify the starting point, not an installation.

## 1. Open Social VPS: install its independent service

On **osp-harbinger**, run the following complete download, verification and
installation block. The public package downloads directly onto the server;
there is no manual file transfer. Signing keys are generated or entered locally.

```bash
sudo bash <<'OSP_MEMBERS_UPDATE'
set -Eeuo pipefail
umask 077
install -d -m 0700 /opt/osp-members-install-0.17.0
cd /opt/osp-members-install-0.17.0
osp_release_url='https://raw.githubusercontent.com/therexdev/Open-Social-Protocol/codex/project-boundary-audit/releases/0.17.0'
curl --fail --location --retry 3 "$osp_release_url/OpenSocial-Members-Service-0.17.0.zip" -o OpenSocial-Members-Service-0.17.0.zip.part
curl --fail --location --retry 3 "$osp_release_url/OpenSocial-Members-Service-0.17.0.zip.sha256" -o archive.sha256
mv OpenSocial-Members-Service-0.17.0.zip.part OpenSocial-Members-Service-0.17.0.zip
sha256sum -c archive.sha256
unzip -oq OpenSocial-Members-Service-0.17.0.zip
bash install-service.sh
OSP_MEMBERS_UPDATE
```

For a specific reviewed release, use its immutable commit ID in the download URL
and its published archive SHA-256. Stop on any failed download or checksum.
All KAI and Open Social server-update handoffs must include the download and
installation commands; manual transfer is reserved for files the operator must
populate with sensitive details.

This creates `osp-members.service` on localhost port 8794, its own SQLite state
under `/var/lib/osp-members`, a new private quote key owned by `osp-members`, and
the existing-domain route `https://sponsor.opensocial.online/api/members/`.
It does not install Open Social on the KAI server, move any KAI key or replace a
financial database. Existing private keys are never overwritten. Securely back
up `/var/lib/osp-members/quote.wif` on the Open Social side.

The installer verifies the payload, retains existing environment settings, backs
up the old systemd unit if present, and adds a reviewed nginx include to the one
matching existing sponsor TLS vhost. `nginx -t` must pass before reload. If an
unusual/multiple-vhost layout prevents automatic insertion, add
`include /etc/nginx/snippets/osp-members.conf;` to the correct HTTPS vhost, test
nginx and reload. No new DNS name is required.

Runtime dependencies are installed with a public-code umask and checked by
importing them as `osp-members` before marking the release installed or loading
the quote key. Existing restrictive dependency permissions are repaired only in
the public runtime directories. Keys, state and private deployment checkpoints
retain their original permissions. This also supports retrying a partial install
that reported `ERR_MODULE_NOT_FOUND` for `koilib` after a successful npm install.

`/healthz` confirms the process is serving. `/readiness` remains HTTP 503 until
its new public signer is selected on-chain and a verified price is available;
this is expected before step 3. The service key signs only offers, so it needs no
KOIN funding to start. The existing separate deployment payer funds the contract
upgrade's Mana.

## 2. KAI VPS: one-time removal of the misplaced issuer

On **koinos-scheduler**, run the bounded cleanup from the KAI repository:

```bash
git clone --single-branch --branch codex/project-boundary-audit https://github.com/therexdev/kai.git /opt/kai-osp-boundary-cleanup-20261208
cd /opt/kai-osp-boundary-cleanup-20261208
npm ci --include=dev --ignore-scripts
/usr/bin/node deploy/koin-mainnet/update-open-social-boundary.js
```

It requires the existing image-editing release
`0e696e55fc60ac24680d4cc2931ec32a2e665777`. It retires membership quoting (HTTP
410), removes Open Social price/plan definitions from KAI and keeps its credit
receipt verifier compatible with an independently rotated Open Social signer.
It retains agent data, credit balances, monthly grants/spent amounts, pending
payment recovery, KAI keys and native pricing configuration. This is a one-time
cleanup of misplaced functionality, not an ongoing Open Social update dependency.

If the exact-release guard stops, preserve its output and running service; do
not bypass the guard or restore an older financial database. Agent/credit APIs
continue using their existing endpoints. Old membership quote reviews may need
to be refreshed during the coordinated cutover.

## 3. Open Social VPS: owner-authorized signer rotation

Use the contract-tools folder printed by the service installer. The key address
below is public; the private quote key stays in the Open Social service folder.

```bash
cd "$(cat /etc/osp-members/contract-tools.path)"
sudo bash rotate-signer.sh --quote-signer "$(cat /etc/osp-members/quote-signer.pub)"
```

The script privately prompts in the terminal for the **existing Open Social
mainnet contract seed** and **existing separate deployment payer WIF** if they
are not already set. Do not paste them into chat or a command argument. The
first command only simulates the existing-token upgrade and signer change.
After it passes, execute the same reviewed transaction:

```bash
sudo bash rotate-signer.sh --quote-signer "$(cat /etc/osp-members/quote-signer.pub)" --execute
```

The helper verifies the original token address and native chain, checkpoints the
signed transaction before broadcast, verifies its irreversible upload/config
result and records the new public deployment metadata. An interrupted execution
resumes its exact saved transaction. It adds only a contract-owner-only signer
setter and selects the dedicated Open Social signer. OSAT balances, reserves,
paid membership receipts/schedules, plan terms and both payment treasuries remain
unchanged. KAI's native credit contract/verifier is not upgraded or rotated.

```bash
curl --fail --silent --show-error https://sponsor.opensocial.online/api/members/readiness
```

Require `ready: true`, `scope: "open-social"`, matching `serviceQuoteSigner` and
`configuredQuoteSigner`, and `purchasePricing.state: "ready"`. Existing paid
receipts remain valid; an unsigned/expired review from the old signer should be
refreshed. No live membership purchase is performed by the installer or rotator.

## 4. Publish the complete Open Social frontend and infrastructure correction

Upload the contents of `OpenSocial-Mainnet-Independent-Members-0.17.0.zip` into the
existing website root, including `.htaccess`, `index.html`, `sw.js`, `release.json`
and all assets. Preserve older hashed assets for already-open tabs. The Members
page uses the Open Social endpoint and chain directly; the AI credit/agent panel
can be unavailable independently. Existing uncertain membership transactions are
recovered from the wallet journal, not sent again. Authentication saves cannot
clear a pending purchase in another tab.

On the Open Social VPS, apply its independent public RPC defaults:

```bash
cd /opt/osp-members-install-0.17.0
sudo bash use-independent-rpc.sh
sudo node audit-project-boundaries.mjs
```

The helper pins the exact running sponsor and indexer image IDs, disables image
pulls, preserves the existing Compose overrides and verifies both image IDs after
restart. This retains the installed sponsor code, including its Mana policy,
while changing only Open Social's public RPC endpoint
settings, and restarts its sponsor/indexer/chat services. It never changes KAI
runtime settings or restores a database. Keep its printed Compose override for
future updates. Custom frontend RPC overrides are preserved; known previously
shipped KAI-hosted defaults migrate to the independent public defaults.

## Price, data and restart boundaries

The independent service reads the same Ethereum Uniswap v4 vKOIN/USDT pool used
as the external reference in Koin Vault/KAI, without calling either application:
`0xd833a3afa936ca389966a9ed3a3d9abf7ec45c11b0d575aaaf6ca4d354687da6`.
It verifies the same finalized block, pool state/liquidity, executable 10-USDT buy
quote and Chainlink USDT/USD round through two public Ethereum RPC hosts. This
is a finalized snapshot reference, **not** a five-minute historical average.
Historical calls were subject to public-endpoint limits; no observation-window
warmup is needed for the independent reader. It uses one vKOIN per native KOIN
for the chosen conversion convention, without asserting bridge redemption.

Verified evidence is saved atomically in the private Open Social state folder.
A brief restart reuses it immediately while a background refresh continues.
The original finalized observation must remain within 30 minutes, the USDT/USD
round within 24 hours and within 1% of USD; offers last at most 60 seconds. A
transport outage can use the saved price only within those original bounds.
Expired, inconsistent or invalid evidence stops new offers; it cannot create a
new timestamp for an old price. Existing memberships and social Mana entitlement
remain on the Open Social contract and do not depend on this price reader.

AI inference, credit purchases, linked KAI accounts and agent-specific encrypted
saved conversations/generated images remain inside the explicitly permitted
agent/credit integration. Ordinary social posts/chats, login and media stay in
Open Social. No existing agent/credit data is discarded or silently migrated.

The included read-only audit reports public origins, configured roles, service
locations and quote-key permissions without printing secrets. Run it on both
servers before and after rollout to verify private installed configuration as
well as the source. Source changes and tests alone do not prove the live system
has completed the migration.
