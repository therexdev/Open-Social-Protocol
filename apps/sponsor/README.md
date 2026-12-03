# @osp/sponsor

The replaceable Mana sponsor for Open Social Protocol (spec section 10, `docs/sponsor-api.md`).
Users sign transactions as **payee** (their nonce), the sponsor validates, co-signs as **payer**
and broadcasts. The sponsor never modifies operations, publishes its policy on chain and over
HTTPS, refuses with stable categories and reports aggregate utilization. Anyone can run one;
clients keep an ordered list of sponsors and fall back to self-pay, so a sponsor going away never
removes a user's ability to act.

```sh
npm run build -w apps/sponsor      # tsc -> dist/
npm test -w apps/sponsor           # vitest, fully offline (fake provider + synthetic deployment)
npm run typecheck -w apps/sponsor  # strict typecheck of sources and tests
OSP_NETWORK=harbinger OSP_SPONSOR_WIF=5K... npm run sponsor   # http://0.0.0.0:8788
```

## Running your own sponsor (the replacement path)

1. Create a Koinos account for the sponsor and fund it with KOIN (Mana regenerates from the
   balance). Keep its WIF private key for the service only; it never leaves the process.
2. Make sure `deployments/<network>.json` exists (produced by the deploy-testnet workflow or
   `npm run deploy:testnet`). Without it the service still starts and answers `/healthz` with
   `state: "not_deployed"` and every API call with `503 temporarily_unavailable`.
3. Start the service behind HTTPS (a reverse proxy is fine) and set `OSP_SPONSOR_PUBLIC_URL`
   to the public base URL, e.g. `https://sponsor.example.org`.
4. On start the service compares the on-chain `sponsorship.sponsor_record` with its policy and,
   when it differs, submits a self-paid `sponsorship.set_sponsor` (`OSP_SPONSOR_REGISTER=true`,
   the default). RPC failures are logged, never fatal. The contract accepts `https://` endpoints
   (and `http://localhost...` for local testing only).
5. Point clients at it: add the URL to `deployments/<network>.json` `sponsors`, or set
   `VITE_OSP_SPONSOR_URL` for the web client / extension, or enter it in Settings. Clients verify
   the signed discovery document against the `sponsor` address before using it.

Nothing else is required. Several sponsors can serve the same network; each is independent.

## Policy

**Default allowlist**: every non-read-only method of `identity`, `relationships`,
`publications` and `communities` except the contract-account administration setters
(`set_identity_contract`, `set_relationships_contract`). `sponsorship` and `registry` methods
are never funded unless listed explicitly. The default also permits messaging
actions, legacy token Support and the token economy actions `vote`, `settle_reward`,
`promote`, and `cancel_promotion`. Economy administration and arbitrary token
transfer/burn remain excluded. Policy version now defaults to 2; see
[the rollout guide](../../docs/token-economy-testnet.md) for deployment overrides.

`OSP_SPONSOR_ALLOWLIST` replaces the default with a `contract:method` list, e.g.
`publications:publish,publications:react,relationships:*` (`*` = every non-admin write method
of that contract). Read-only and unknown methods are rejected at startup.

**Per transaction**: 1..`OSP_SPONSOR_MAX_OPS_PER_TX` `call_contract` operations, each addressed to
a deployed protocol contract with an allowlisted entry point, each `args` payload at most
`OSP_SPONSOR_MAX_BYTES_PER_OP` bytes, and `rc_limit <= OSP_SPONSOR_MAX_RC_PER_OP x operations`.

**Actor binding (anti quota gaming)**: every operation is decoded and the acting account of the
method (`account`, `author`, `actor`, `requester`, `approver`, `follower`, `creator`, `owner`,
`sponsor`, or `guardian` for `identity.propose_recovery`; see `ACTOR_FIELDS` in
`src/policy.ts`) must equal `header.payee`. When the operation names a `device` as a signing
authority (`update_profile`, `publications.*`, `relationships.*`, `communities.*`), the device
may be the payee instead (spec section 3.2: the device signs). For `identity.authorize_device`
and `identity.revoke_device` the `device` is the key being (de)authorised, not a signer, and the
chain requires the owner: only `account == payee` or the owner lookup applies
(`DEVICE_IS_SUBJECT` in `src/policy.ts`). When neither matches and no signing device is named,
the sponsor reads `identity.get_identity(actor).owner` once per account and accepts a payee
that is the identity's current owner key (recovered identities, spec section 3.3); an RPC
failure during that lookup is `temporarily_unavailable`. Methods anyone may call
(`identity.execute_recovery`, `communities.execute_owner_transfer`) have no actor to bind. Usage
is always charged to the payee, and a signature must recover to the payee, so a user can only
spend their own quota.

**Per user (payee)**: `OSP_SPONSOR_DAILY_OPS` operations per UTC day (persisted in SQLite) and
`OSP_SPONSOR_BURST_OPS` operations per `OSP_SPONSOR_BURST_WINDOW_SEC` seconds (in memory).
The operations are **reserved before the broadcast**, in one synchronous step with the check
(`QuotaStore.reserve`), so requests that arrive while another one is waiting on the node see
them: a batch of pre-signed transactions cannot exceed the quota. The reservation is released
only when nothing was broadcast (chain rejection, transport failure) and committed with the
receipt data otherwise. Reverted transactions count: the sponsor paid for them. A timeout
receipt counts too: the sponsor may have paid.

**Signature checks**: the merkle root and transaction id are recomputed from the submitted
header and operations; a mismatch (anything changed after signing) is `invalid_signature`. At
least one signature must recover to the payee. Signatures are verified before any owner lookup,
so an unsigned or forged request never costs the sponsor an RPC call (`/v1/prepare` has no
signature to verify and performs the lookup for the operations it is asked to build). The
sponsor only appends its own signature: the returned transaction is the submitted `id`,
`header`, `operations` and `signatures` with one more signature at the end, which is what the
SDK's `verifySponsorResult` checks before trusting a sponsor's answer.

## Environment

| Variable | Default | Meaning |
| --- | --- | --- |
| `OSP_NETWORK` | `harbinger` | Reads `deployments/<network>.json` (chain id, RPC list, contract addresses) |
| `OSP_DEPLOYMENT_FILE` | - | Explicit manifest path (overrides the network lookup) |
| `OSP_RPC` | manifest `rpc` | Comma-separated RPC override (failover in order) |
| `OSP_SPONSOR_WIF` | - | Payer private key (WIF). **Required to serve**; without it `/healthz` reports `no_key` |
| `OSP_SPONSOR_PORT` | `8788` | Listen port |
| `OSP_SPONSOR_HOST` | `0.0.0.0` | Listen host |
| `OSP_SPONSOR_PUBLIC_URL` | `http://localhost:<port>` | Public base URL (discovery `endpoint`, on-chain record) |
| `OSP_SPONSOR_DB` | `./data/sponsor-<network>.sqlite` | SQLite file for quotas and utilization (`:memory:` allowed) |
| `OSP_SPONSOR_DAILY_OPS` | `200` | Operations per payee per UTC day |
| `OSP_SPONSOR_BURST_OPS` | `180` | Operations per payee per burst window |
| `OSP_SPONSOR_BURST_WINDOW_SEC` | `60` | Burst window |
| `OSP_SPONSOR_MAX_BYTES_PER_OP` | `24576` | Ceiling on each operation's encoded `args` |
| `OSP_SPONSOR_MAX_RC_PER_OP` | `200000000` | RC ceiling per operation (`rc_limit <= ceiling x ops`) |
| `OSP_SPONSOR_MAX_OPS_PER_TX` | `4` | Operations per transaction |
| `OSP_SPONSOR_ALLOWLIST` | default policy | `contract:method,...` override |
| `OSP_SPONSOR_POLICY_VERSION` | `2` | Policy version in discovery and on chain; bump when the policy changes |
| `OSP_SPONSOR_REGISTER` | `true` | Register/update the on-chain sponsor record on start |
| `OSP_AUTO_SETTLE_REWARDS` | `true` on Harbinger, `false` elsewhere | Pay Mana to settle matured OSAT rewards to their authors |
| `OSP_REWARD_INDEXER_URL` | `http://127.0.0.1:8787` | Indexer to poll for matured rewards when automatic settlement is enabled |
| `OSP_SPONSOR_LOG_LEVEL` | `info` | Fastify/pino log level |

## API

All responses are JSON with CORS for every origin. Errors are
`{ "error": { "category", "message", ...details } }` with the categories from
`docs/sponsor-api.md` and these statuses: `quota_exceeded` 429 (plus a `retry-after` header),
`method_not_allowed` 403, `too_large` 413, `chain_mismatch` / `invalid_signature` /
`invalid_transaction` 400, `temporarily_unavailable` 503.

Responses default to `Cache-Control: no-store`. Signed discovery uses
`public, max-age=300` and an ETag; `If-None-Match` returns a bodyless 304 when
unchanged. `Server-Timing: app;dur=...` exposes request duration in milliseconds
through CORS, without transaction or account data. R2 object uploads retain their
content-addressed keys and `public, max-age=31536000, immutable` metadata.

* `GET /healthz` - `{ ok, state: serving|not_deployed|invalid_deployment|no_key, message, sponsor, chainId, rpc, policy, allowed, ... }`; 200 when serving, 503 otherwise.
* `GET /.well-known/osp-sponsor.json` - signed discovery document (`signSponsorDiscovery`, cached):
  `version`, `sponsor`, `network { name, chainId, rpc }`, `policy { version, allowed: [{ contract, entryPoints, methods }], maxBytesPerOp, maxRcPerOp, maxOpsPerTx, perUser { dailyOps, burstOps, burstWindowSec } }`, `endpoint`, `protocolVersion`, `contracts`, `signature`.
  Verify with `verifySponsorDiscovery` from `@osp/sdk`.
* `POST /v1/prepare` `{ payee, operations }` -> `{ transaction }`: an unsigned transaction with
  `header.payer` = sponsor, `header.payee` = user, the payee's next nonce, `chain_id` and
  `rc_limit = min(maxRcPerOp x ops, sponsor's available RC)`. Operations are validated first.
* `POST /v1/sponsor` `{ transaction }` -> `{ transaction, receipt }`: validate, reserve quota,
  append the sponsor signature, broadcast (`chain.submit_transaction` with `broadcast: true`),
  commit the usage. A reverted transaction answers `400 invalid_transaction` with `error.logs`
  and the `receipt` (usage counted). A node that rejects the transaction or cannot be reached
  answers `400 invalid_transaction` / `503 temporarily_unavailable` and releases the reservation
  (nothing was broadcast, nothing is counted). A node that **times out** answers `200` with the
  submitted transaction and a receipt carrying `rpc_error` (usage counted: the transaction may be
  in the mempool or a block). Clients must treat that as an unknown outcome and look the result
  up before retrying, never re-submit through another sponsor or self-pay; `@osp/sdk` raises
  `TransactionOutcomeUnknownError` for it and does exactly that.
* `GET /v1/utilization` - `{ generatedAt, limits, today, yesterday }` where each day carries
  `accepted`, `acceptedOps`, `reverted`, `rcUsed`, `refused { <category>: n }`, `refusedTotal`
  and `users` (a count). No per-user data is exposed.

With `@osp/sdk`:

```ts
const client = new ProtocolClient({ deployment, sponsors: ["https://sponsor.example.org"] });
const { sponsored, receipt } = await client.submit({ operations, signer: me.signer });
```

`ProtocolClient.submit` reads the discovery document and caps `rc_limit` at
`policy.maxRcPerOp x operations` for the sponsored attempt (an explicit `rcLimit` overrides
it), verifies that the sponsor returned exactly the signed transaction plus its signature, and
falls back to the next sponsor or self-pay on a refusal. `POST /v1/prepare`
(`SponsorClient.prepare`) applies the same ceiling for clients that build transactions
themselves.

## On-chain registration

`src/register.ts` builds the `sponsorship.set_sponsor` arguments from the policy (`endpoint`,
`policy_uri = <endpoint>/.well-known/osp-sponsor.json`, `policy_version`, `allowed` as
`allowed_call { contract_id, entry_points }`, `max_rc_per_op`, `max_ops_per_user_per_day`,
`max_bytes_per_op`, `active: true`), compares it with `get_sponsor` and submits a self-paid
transaction only when something differs. To retire a sponsor, call
`sponsorship.deactivate_sponsor` from the sponsor key (any koilib script) and stop the service.

## Capacity guidance

Mana regenerates over five days, so a sponsor's usable budget is roughly its Mana balance every
five days. Reserve about **5x the expected daily RC** as Mana: with the defaults
(`200000000` RC ceiling per operation, `200` operations per user per day) one very active user
could consume up to 4 x 10^10 RC per day at the ceiling, but typical protocol operations use a
small fraction of it (the deploy script and `GET /v1/utilization` report measured `rc_used`).
Size the balance from observed `rcUsed` per day x 5, plus headroom, and lower
`OSP_SPONSOR_MAX_RC_PER_OP` / `OSP_SPONSOR_DAILY_OPS` rather than running dry: when the balance
cannot cover `rc_limit`, `/v1/prepare` lowers `rc_limit` to the available RC and broadcasts start
failing, which clients see as refusals and route around (another sponsor or self-pay).

## Layout

```
src/config.ts    environment parsing, deployment manifest lookup
src/policy.ts    default allowlist, override parsing, actor-field map, discovery policy
src/validate.ts  pure transaction/operation validation with typed refusals
src/quota.ts     node:sqlite daily usage + in-memory burst window + utilization
src/server.ts    SponsorService + Fastify routes
src/register.ts  on-chain set_sponsor (self-paid, best effort)
src/main.ts      entry point
src/__tests__/   offline fixtures (synthetic deployment, fake provider, inject fetch)
```

### Private messaging v2

`POST /v2/private/allocate` accepts `{ reservationId, actor, signature }`. The signature
is an OSP v2 `allocate` statement from the current owner of a finalized on-chain usage
reservation. The SQLite quota database stores the single reservation-to-alias assignment;
back it up and retain it across upgrades. A random grant id is used on-chain, never the
reservation id or owner proof. The server verifies ownership, finality, sponsor identity,
and exact amounts, then spends from its conserved prepaid pool. Arbitrary allocation
operations are refused by the normal sponsorship endpoints, including explicit allowlists.

The sponsor knows this private mapping. Do not enable request-body logging or expose the
SQLite database. Other operators can implement the same service without becoming message
relays. Reservations cannot be transferred to another sponsor after prepayment.

### Optional IPFS photo uploads

The service also supports a replaceable, signed `/v1/media` upload API. Enable Pinata's
free-tier adapter with `OSP_MEDIA_PROVIDER=pinata` and `OSP_MEDIA_PINATA_JWT_FILE` pointing
to a permission-600 JWT file, or use `OSP_MEDIA_PROVIDER=kubo` with your own private node.
Private images are encrypted by the frontend before uploading. Credentials remain on the
server; the protocol records standard IPFS references. See [portable IPFS photos](../../docs/ipfs-media.md)
for wire format, limits, pinning/retention, and reverse-proxy configuration.

Photo archives use up to 20 chunks per photo. The default burst allowance covers a post with eight maximum-size photos (168 storage operations plus key distribution and publication); daily quotas still apply. See [photo library rollout](../../docs/photo-library.md) before enabling archives on a live network.
