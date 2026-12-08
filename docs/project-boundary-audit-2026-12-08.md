# Open Social / Koinos AI ownership audit — 2026-12-08

**Source corrections prepared and locally verified; production cutover pending.**
The old shared-pricing installer has been retired. Source changes and public
endpoint checks do not certify private installed configuration or a completed
on-chain signer rotation. Follow [the rollout guide](project-boundary-rollout-0.17.0.md).

The approved connection is the embedded agent and AI-credit purchase/use,
including an optionally connected existing KAI account. Open Social owns its
social product, membership plans, membership pricing/signing, paid-member Mana
policy and infrastructure. Both products can independently read the same public
pool without depending on each other's application services.

## Findings and corrections

| Component | Finding | Result in the correction |
| --- | --- | --- |
| Feed, posts, relationships, ordinary social chats, login, media, predictions | Owned by Open Social apps/contracts; no KAI backend dependency found in those server implementations | Retained in Open Social |
| Paid-member daily Mana exemption | Open Social sponsor reads paid status from its token contract | Preserved; no KAI membership session or price needed |
| Membership prices and signed offers | KAI previously used its runtime price and native credit verifier to issue Open Social membership quotes | New `apps/members` service owns pricing, plans, sessions, durable intents and a separately generated Open Social key |
| Membership page, payment and confirmation | Previously depended on KAI's session/overview/quote routes | Moved to `features/members`; its own client and service work while KAI is unavailable |
| Profile badges | Already read Open Social's contract, but were placed under `features/kai` | Moved with their images and context into `features/members`; website and extension imports corrected |
| Default blockchain RPC | Mainnet defaults and browser batch preference included `api.koinosai.com` | Independent verified public RPC defaults; known shipped browser presets migrate, custom settings remain |
| KAI membership issuer | Pricing, plan definitions and quote signing were misplaced in `therexdev/kai` | Removed production issuer/plans; quote route returns 410; guarded one-time cleanup provided |
| Included AI credits | KAI reconciles irreversible Open Social receipts into its own credit ledger | Retained at the permitted credit boundary; accepts the contract's independently rotated Open Social signer without using a KAI signing key |
| Agent text, models, images, credit ledger and optional account linking | KAI's agent/credit implementation | Retained in KAI |
| Saved agent conversations and generated images | Agent-specific metadata/history in the KAI prepaid service; encrypted saved payloads/images | Retained within the agent integration; ordinary social chats remain separate. No existing data deleted or silently migrated |
| KAI Core desktop | No Open Social references found in tracked non-document code in the inspected `therexdev/kai-core` checkout | No reverse application dependency found there; no desktop update required |

## Verified shared authority

Before cutover, both `https://api.koinos.io` and
`https://api.koinosblocks.com` independently returned the expected mainnet chain
ID and identical membership configuration for
`12h59VFjudRFPi82FG7GMbktF8B9MyUqsx`. Its configured quote signer was
`1HdgLvVRbvrwnF547sbEbmSu5USTu7Gy1K`, also KAI's credit verifier. The coupling
was real shared signing authority, not just a hostname. Existing membership
setup had no signer-rotation method.

The correction adds only a contract-owner-authorized quote-signer setter to the
existing token contract. The deployment helper atomically upgrades it and sets
the new Open Social signer, checks the original contract address, simulates by
default, durably checkpoints before broadcast, resumes the same signed ID and
requires irreversible canonical confirmation. Existing OSAT state, reserve,
membership receipts/schedules, plan terms and payment treasuries are preserved.
No KAI private key is copied into Open Social. The key generated on the Open
Social VPS signs offers only and does not need KOIN funding.

The live KAI capabilities still reported the old unavailable KoinDX price when
inspected; the former proposed shared-pool update had not been activated.
Its KAI installer and activator now refuse to run. The one-time issuer-removal
source is published separately in KAI at
[`7ae9afe`](https://github.com/therexdev/kai/commit/7ae9afe447340e46e2c075b55f1dfc0817a6d6ee).
That cleanup preserves KAI's native price policy, verifier, image support,
balances, monthly grants/spent amounts and financial recovery journals.

## Independent external price reference

Open Social reads Ethereum Uniswap v4 vKOIN/USDT pool
`0xd833a3afa936ca389966a9ed3a3d9abf7ec45c11b0d575aaaf6ca4d354687da6`
directly through two public Ethereum RPC hosts. It checks a common finalized
block, contract/token identities, pool liquidity, an executable 10-USDT buy
quote and a Chainlink USDT/USD round. This is a finalized snapshot, not a
five-minute historical average. Free historical RPC limits made the latter
unreliable. No KAI/Vault API, server, account, key or database participates.

The price convention treats one vKOIN as one native KOIN without asserting bridge
redemption. Public pool prices can change and the public RPCs are external
dependencies. Evidence is saved atomically and reused on a brief restart with
its original observation time: maximum age 30 minutes, USDT round 24 hours and
within 1% of USD, offers at most 60 seconds. A transport outage can use only
still-valid evidence. Invalid/disagreeing or expired evidence stops new offers;
existing memberships and Mana entitlement remain independent of price service
availability.

## Verification

- 14 standalone service/integration tests: real browser-to-service scoped auth
  and signatures with KAI unavailable, tampered quotes, durable intents/restart,
  stale prices, receipt operations, irreversible confirmation and fork handling.
- 57 token contract tests, including owner-only rotation, preserved receipts,
  rejection of the previous signer and an independent service signature accepted
  by the AssemblyScript implementation.
- 218 SDK tests and 1,234 frontend tests (two opt-in checks skipped); production
  website/extension builds with their distribution smoke checks.
- 313 KAI cleanup regression checks, covering billing/recovery, agent and image
  behavior, receipt verification and the independently rotated signer.
- Owner-rotation checkpoint/finality tests, source-boundary guard, artifact
  checksums and an isolated bundled-service smoke with outgoing network denied.
- Three configuration-rollout tests against a fake Docker daemon: exact image
  and Compose-override preservation, pre-mutation refusal of ambiguous state,
  and detection of an unexpected image after restart.
- Live independent pool read and immediate saved-cache restart with all outgoing
  network calls disabled.

The full source boundary guard runs before the root test command. Payment
fixtures use disposable test keys; no mainnet purchase or contract transaction
was submitted in this audit session.

## Coverage and remaining live verification

### Operator-provided pre-migration server reports

The owner supplied the following read-only audit results on 2026-12-08. They
corroborate the source/public-endpoint findings and identify the installed base;
they do not show that any migration command has been run.

| Host | Observed installed state | Consequence |
| --- | --- | --- |
| `koinos-scheduler` | `kai-koin-prepaid.service` active under its own user, release `0e696e55fc60ac24680d4cc2931ec32a2e665777` | Matches the cleanup updater's required installed release |
| `koinos-scheduler` | Open Social `legacyQuoteSigner` and native KAI `nativeCreditVerifier` both `1HdgLvVRbvrwnF547sbEbmSu5USTu7Gy1K`; native pricing still `koindx-vusdt-usd-reference` | Shared authority persists; independent Open Social service/key and contract rotation are still needed |
| `osp-harbinger` | `osp-chat.service` active; Open Social sponsor and indexer in Docker; no `osp-members.service` listed | Existing social infrastructure is on Open Social; independent membership service is not present in the report |
| `osp-harbinger` | Sponsor and indexer `OSP_RPC` start with `https://api.koinosai.com`, followed by the two independent public endpoints | Real remaining infrastructure dependency; apply the configuration-only RPC helper |

The reported running sponsor image is
`sha256:84cc5b9fa62fb78461d1a4e8b317dd7e1c3bc06abafaace0a30293672b27514d`;
the indexer image is
`sha256:380a6590111595bdcfd3528c29bda541f8957974589a69e9665727cc132b95d6`.
The RPC helper now pins whichever exact IDs are running, disables image pulls,
and verifies them after restart. It preserves installed application code and
Compose overrides rather than resolving a potentially changed image tag.

`openSocialUsesKaiRpc: false` on the KAI host only reports that no inspected
Open Social infrastructure there uses that RPC. It is not a clean bill of health
for the shared quote signer, KAI membership issuer or other server. Likewise,
`KAI_OPEN_SOCIAL_CONFIG` remains necessary for the approved agent/credit adapter;
deleting that entire configuration would break the permitted integration.

### Remaining verification

The audit covers the inspected Open Social, KAI service, KAI Core and Koin Vault
repository snapshots and public endpoints. It does not prove the state of every
private plugin, uninspected repository or installed machine. A redacted read-only
`ops/audit-project-boundaries.mjs` reports service roles/locations, public RPC
origins, selected public config and the dedicated quote key's permissions. Run
it on both VPSs before and after cutover; it prints no secret key content,
tokens, database rows or private file hashes.

Pre-migration redacted server reports have been provided as recorded above.
Service installation, one-time KAI cleanup, the original owner's on-chain upgrade/signer
rotation and publication of the corrected frontend remain deployment steps.
Afterward require the independent Open Social `/readiness` response to show
`ready: true`, matching service/on-chain signer and current verified pricing.
No production separation is claimed until those steps and reports are verified.
