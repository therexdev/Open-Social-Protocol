# KAI and memberships

Open Social provides `/kai` chat and web search, and `/account` for membership,
credit balances, purchases, usage, and an optional existing KAI connection.
Normal access uses the unlocked Open Social wallet to prove ownership internally.
There is no separate signup, API key, wallet extension, or KAI login step.
Credentials, conversations, and uncertain payments are encrypted with a key
derived from the Open Social vault. Locking the vault removes in-memory access.

## Approved version 1 terms

| Plan | Monthly | Quarterly total | Six-month total | Annual total | Credits each month |
| --- | ---: | ---: | ---: | ---: | ---: |
| Silver | $7 | $18 ($6/mo) | $33 ($5.50/mo) | $60 ($5/mo) | 1,000 |
| Gold | $9 | $24 ($8/mo) | $45 ($7.50/mo) | $84 ($7/mo) | 3,000 |
| Diamond | $11 | $30 ($10/mo) | $57 ($9.50/mo) | $108 ($9/mo) | 5,000 |

At 1,000 credits per $1, annual pricing leaves $4/month after the included
credits' retail value. This is a revenue allocation, not a net profit claim.
The contract sends the credit allocation to the configured KAI treasury and the
remainder to the Open Social treasury. Neither enters the redeemable OSAT reserve.

Periods use UTC calendar months and chain timestamps. January 31 anchors to
February's last day and then March 31. Each purchase preserves its terms.
Renewals and tier changes queue after existing paid time; there is no immediate
proration, automatic renewal, or automatic charge. Prepayment is capped at three
years. Included credits arrive monthly and unused included credits expire at the
next boundary. Bought credits remain separate. Spend order is daily free,
membership, then purchased credits only when the user opts in.

The checkmark denotes paid membership. It does not assert an identity check.
Badges disappear when the chain-recorded membership expires.

## Payment and credit boundaries

The upgrade extends the existing token contract in independent spaces 50–52.
It does not migrate OSAT balances or change its reserve accounting. Membership
payments use an exact KOIN approval, purchase, and zero-approval cleanup in one
atomic transaction. Version 1 USD prices and credit allocations are checked by
the contract. The quote signs chain, contract, account, owner, tier, term, amounts,
expiry and a single-use nonce. Quotes last at most five minutes.

KAI's existing validated price adapter issues the KOIN conversion; a raw DEX spot
price is not accepted. Quote unavailability pauses purchases, not existing paid
terms. Standalone credits reuse KAI's existing signed quote and two-operation
purchase contract. The browser rebuilds those operations locally and verifies
the signed amount against the selected USD amount.

Both flows use the Open Social signing wallet and its Mana. The shared wallet
journal prevents conflicting submissions. Signed transactions are saved before
broadcast. Unknown outcomes retain the exact transaction ID and are reconciled,
not sent again. Membership credits are imported only after the payment's block
is irreversible on the canonical chain. KAI keeps a durable confirmation queue.

## Activation

This code is not a mainnet activation. Deploy the matching KAI backend branch
first, with its `docs/OPEN_SOCIAL.md` configuration. The prepared mainnet file
uses the selected sponsor address `1knyv7SgkKVnhp4DLhtadWybetD1LCbv6` for
Open Social's membership revenue. The KAI treasury and quote signer must match
the backend.

Build and test:

```sh
npm ci
node scripts/build.mjs packages/proto packages/sdk apps/web
cd packages/contracts
node scripts/build.mjs release token
node scripts/test.mjs token
```

Simulate the token upgrade with the existing contract seed and a separate payer:

```sh
node --import tsx scripts/activate-memberships.ts --network mainnet \
  --treasury 1knyv7SgkKVnhp4DLhtadWybetD1LCbv6 \
  --ai-treasury 15CM9Qr4GKREDgqnyXJ8tckPj2biERTM1T \
  --quote-signer 1HdgLvVRbvrwnF547sbEbmSu5USTu7Gy1K
```

`--execute` is the explicit broadcast switch. The script checkpoints the signed
upload before broadcast and checks the deployed config before setting
`memberships: true` in the deployment manifest. Rebuild the front end afterward.
Do not replace the existing token address. Subsequent upgrades preserve the
configured treasuries and signer.

Front-end defaults pin KAI mainnet contracts. `VITE_OSP_KAI_URL` selects the KAI
service origin. Isolated environments also set `VITE_OSP_KAI_NATIVE`,
`VITE_OSP_KAI_CREDITS`, `VITE_OSP_KAI_VERIFIER`, and `VITE_OSP_KAI_TREASURY`.
These are public identifiers, never private keys. The KAI service must allow
the deployed Open Social origin. DuckDuckGo HTML/Lite enables automatic search
without a key. An existing backend-only `BRAVE_SEARCH_API_KEY` is optional.

## Saved chats and complete replies

New chat preserves the previous conversation. Saved chats can reopen, rename,
search and delete conversations. Completed chats are encrypted with a key derived
from the Open Social account before syncing through the KAI server; another
device imports/unlocks the same Open Social account to read them. Titles and
messages are encrypted, while the server sees opaque IDs, revisions and times.
Local copies remain encrypted in IndexedDB. No separate Koinos AI connection is
required. Drafts, authentication tokens and pending requests stay device-local.
Inference still processes the prompts needed to answer; history encryption does
not imply encrypted inference.

Sync runs after replies/edits, on focus/reconnection and periodically while the
app is visible. Revisions and tombstones protect concurrent edits and deletions;
conflicts preserve both conversations. An old backend retains device-local saves
and shows that syncing requires the server update. Install the backend release
described in `deploy/koin-mainnet/OPEN_SOCIAL_HISTORY.md` in the KAI repository,
then publish a fresh mainnet website build. No further contract change is needed.

The chat uses each model's configured reply maximum and remaining context budget.
GPT OSS 120B's configured reply limit is 8,192 tokens; Open Social's old 1,024-token
cap is removed. Its model context is configured for 131,072 tokens, with KAI's
existing conservative admission estimate. Replies stopped by the output limit
show Continue. Markdown headings, tables, links, lists and code are rendered by
the shared safe renderer, without executing HTML or fetching embedded images.

Before broadcasting, rehearse an actual payment, finality observation, monthly
grant, cancellation, and restored-wallet access on an isolated deployment.
The local suites cover these boundaries with disposable keys and chain fixtures;
they do not constitute a mainnet economic or infrastructure rehearsal.
# Image generation

Frontend 0.9.1 combines image generation with the complete Messages 0.9.0 source at `757bea565c821f9189c19bb4fa31527945d81cba`. It preserves that release's encrypted instant messaging, independent chat groups, tags and permissions. Publish this combined build rather than the earlier image bundle based on 0.8.10; the Messages 0.9.0 relay and contract deployment requirements still apply.

KAI's Create image button uses FLUX.2 klein 4B through the existing Open Social credit session. It generates one 1024×1024 PNG for 17.5 credits, using eligible free allowance first, then membership and purchased credits. The optional linked KAI account works through the same explicit account switch used for chat.

Image intents and the most recent image are saved in the unlocked account's encrypted local state. A retry recovers the original request, prompt and credit account without another generation charge. Images are separate from text-model selection and saved text-chat sync. Save image downloads the PNG; generating an image never publishes a post. This UI requires the image-enabled KAI backend, whose authenticated overview supplies `imageModels` availability.
