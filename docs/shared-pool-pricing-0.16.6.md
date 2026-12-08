# Superseded by the independent Open Social 0.17.0 rollout

The earlier shared KAI-server pricing installer is retired. Use
`project-boundary-rollout-0.17.0.md`; membership pricing and signing must run in
Open Social. The existing frontend/source below is historical context only.

# Shared pool pricing — 0.16.6

The Members page displays the pricing source returned by the KAI service instead
of hardcoding KoinDX or assuming one vUSDT is always one USD. Older servers fall
back to their capabilities label, and unavailable source details use a generic
verified KOIN/USD label. Exact KOIN amounts remain in the purchase review.

This complete frontend retains the paid-membership daily-Mana exemption and all
features from 0.16.5. Upload the ZIP contents, including `.htaccess`, to the
existing opensocial.online website root. No blockchain deployment is required.

Pricing is enabled on the **KAI scheduler VPS**, separately from the Open Social
sponsor VPS. The server update, installation commands and recovery details are in
https://github.com/therexdev/kai/blob/codex/shared-pool-pricing/deploy/koin-mainnet/SHARED_POOL_PRICING.md

The shared source is the Ethereum Uniswap v4 vKOIN/USDT pool used by Koin Vault
and Koinos AI, with the Chainlink USDT/USD feed for USD conversion. Payments remain
in native KOIN. The price cache survives brief restarts without collecting a fresh
five-minute window. New purchases pause if verified evidence becomes too old;
existing credits remain usable.

Validation: mainnet TypeScript/production build and packaged-site smoke passed;
Members, credit payment, KAI client and account loading tests passed. The backend
was checked against live read-only Ethereum data and restart reuse with RPC
unavailable. The production scheduler was not updated from this development
session.
