# Images and claim loading — 0.15.5

The Images gallery previously stopped scanning as soon as one image post was found. Full-size upgrades also outranked previews for the next posts. Claim text could appear before its separately queued ledger, tally, and finality reads finished.

This release fills image batches toward six candidates (at most five feed pages per scan), reveals early candidates without waiting for the entire scan, opens the first six post bodies, and prefetches previews within 1,000 pixels. Background original upgrades use one slot; first previews retain capacity, and opening an image immediately promotes its original request.

Claim discovery, head, publication verification, snapshot download and ledger reads overlap where independent. The configured Koinos AI RPC supports bounded read batches. Only `chain.read_contract` and `chain.get_head_info` are eligible; unsupported batch endpoints fall back to paced single reads. Network verification, cooldown, write serialization and unknown-transaction recovery remain in place. No writes are batched or replayed by this optimization.

The feed displays the verified full claim with its current counts together. It skips unused ordinary-post content/engagement work and does not wait for hosted result explanations before displaying a final ledger outcome. Details still loads those explanations. Display caches are bounded and scoped to the client, account and exact post revision; voting and corrections read fresh state.

Validation: 215 targeted tests covering RPC ordering/fallback/rate limits, media priority/cancellation/privacy, publication visibility, claim deployment verification, pagination/account switching, share UI and Mana payment preferences. Production TypeScript/build/smoke checks passed. `validation/loading-browser.mts` compares the prior 0.15.4 ZIP with the production build using synthetic posts and mocked read-only services; see `validation/loading-evidence/results.json`. These timings measure controlled network delays, not live server performance. In the final comparison, full claim plus tally readiness improved from 4,858 ms to 2,082 ms. The image gallery had four previews ready at the checkpoint instead of two; the first preview remained about 1.4 seconds in both builds. The first image still needs its normal visibility and content checks; the primary gallery gain is more previews prepared ahead of scrolling.

This is a full root-site frontend release for https://opensocial.online/. No server restart, contract change, key or blockchain transaction is required. Source changes do not deploy the site.

The source branch restores the verified 0.15.0 operator source and carries forward the 0.15.1–0.15.4 frontend changes (menu simplification, claim sharing, automatic Mana fallback, feed verification and caching) before applying 0.15.5. The original 0.15.4 static ZIP is the browser comparison baseline.
