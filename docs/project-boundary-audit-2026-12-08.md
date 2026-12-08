# Open Social / Koinos AI ownership audit — 2026-12-08

Status: audit and correction in progress. This is not a declaration that the
production deployment has been migrated or verified. The shared KAI-server
pricing installer is superseded and must not be used for this correction.

The owner explicitly permits the embedded KAI agent and credit purchases/use of
an optionally connected KAI account. Open Social owns its social product,
memberships, pricing authority, paid-member sponsorship and social infrastructure.
An external public pool may be used independently by both products without
connecting their application services.

## Verified findings

| Component | Current evidence | Ownership assessment |
| --- | --- | --- |
| Feed, posts, relationships, ordinary social chats, login, media, predictions | Open Social apps/contracts; no KAI service calls in their server implementations | Correct project ownership |
| Paid-member Mana exemption | Open Social sponsor reads Open Social token contract directly | Correct ownership; preserve |
| Profile membership badges | Open Social frontend reads Open Social contract directly, although components are under `features/kai` | Runtime authority is correct; module placement should be corrected |
| Membership price and signed quote | `therexdev/kai/lib/open-social/service.js` uses KAI runtime price reader and verifier signer | Wrong project ownership; needs Open Social service and key |
| Membership page availability | Membership quote/status/purchase confirmation run through KAI client session and overview | Unwanted dependency; membership must work with AI service unavailable |
| Mainnet blockchain RPC | Open Social manifests/SDK/environment examples prefer `api.koinosai.com`; browser batching pins this host | Unwanted default dependency; use independent verified public RPCs |
| Agent text, image generation, model catalog, credit ledger, account linking | KAI API behind scoped wallet sessions | Within permitted agent/credit integration |
| Agent saved chat/image state | Open Social-specific metadata tables in KAI prepaid database; encrypted chat payloads; at-rest-encrypted generated images | Audit separately from ordinary social chats; preserve existing user data and avoid coupling membership availability to these features |
| Membership included AI credits | KAI reconciles irreversible Open Social purchase receipts and credits its own ledger | Permitted credit boundary; it must not own Open Social pricing or signing |
| KAI Core desktop reverse dependency | No Open Social references found in tracked non-document code in inspected `therexdev/kai-core` checkout | No application-level reverse dependency found in this checkout |

## Public live checks

Both `https://api.koinos.io` and `https://api.koinosblocks.com` independently
returned the expected mainnet chain ID and the same current membership config.
The Open Social membership contract is `12h59VFjudRFPi82FG7GMbktF8B9MyUqsx`.
Its configured quote signer is `1HdgLvVRbvrwnF547sbEbmSu5USTu7Gy1K`, which is also
the KAI credit verifier. This confirms a shared signing authority, not just a
misleading hostname. The contract currently has one-time membership setup and
no signer-rotation method, so separating signing authority requires a reviewed
Open Social contract upgrade as well as its own backend.

The public KAI capabilities still report the old unavailable KoinDX price.
The proposed shared pricing update had not been activated when checked.

## Correction requirements

1. Open Social pricing/membership quote service and private signer live in the
   Open Social repository and deployment. No KAI runtime or credit database is
   required for membership status, quoting, payment confirmation or Mana policy.
2. The membership frontend uses that service independently. Agent/credit panels
   may call KAI, but their failure cannot block membership purchase or status.
3. Add an owner-authorized signer-rotation path to the existing Open Social
   contract. Preserve balances, reserves, membership receipts and schedules.
   Never copy KAI's private signing key into Open Social.
4. Remove KAI-hosted RPC defaults and the hardcoded KAI batching preference.
5. Retire KAI's membership quote issuer after cutover. Keep only agent/credit
   APIs and independent credit-entitlement verification at the integration edge.
6. Preserve existing encrypted agent history, saved images, credit balances,
   purchase journals and uncertain transactions during staged migration.

## Verification limits

The audit covers the inspected repository snapshots and public live endpoints.
Private installed environment files, systemd units, operator secrets and runtime
filesystem ownership are not remotely accessible in this session. They need
redacted on-server inspection before production separation can be certified.
