# Feed responsiveness 0.8.3

The previous frontend could show `osp:content:v1:...` in polls while waiting for
their wording, and serialize post verification behind membership and poll reads.
The poll now shows a skeleton and fetches fingerprint-checked wording alongside
its ballot. Voting still requires the authoritative chain result.

RPC reads overlap within three slots, with the existing 400 ms minimum between
starts and endpoint cooldowns. Post/media verification takes priority over queued
badge and poll reads; aged reads still progress. Writes remain exclusive, ordered,
and are never retried automatically after an uncertain result.

Photos and video posters whose verified envelope supplies a size and fingerprint
can read their content-addressed R2 object directly, avoiding a separate photo
metadata RPC. A bounded fallback preserves older archive photos. Shared discovery,
size/hash checks, encrypted-byte caching, and session-scoped decryption remain.

Ordinary feeds no longer run gallery layout observers. Gallery measurement reads
all card heights before writing spans, reuses its observers, and releases replaced
card bodies. Polls no longer rerender every second or overlap periodic requests.

## Deploy the frontend

Upload the contents of the 0.8.3 frontend ZIP into the existing `public_html`.
Keep the folder structure and include `.htaccess`. Upload `assets/` first and
`sw.js`/`index.html` last. Keep older hashed assets temporarily for open tabs.
Refresh normally or accept the app update; do not clear wallet/site storage.

This release requires no server command, contract change, account migration, or
email-setting change. It builds on the indexer update already deployed for 0.8.1.

## Enable caching for the media objects

Live responses from `media-mainnet.opensocial.online/osp/...` had
`Cache-Control: public, max-age=31536000, immutable` but
`CF-Cache-Status: DYNAMIC`. Cloudflare was not treating these extensionless objects
as cache-eligible. A bypass rule or Development Mode can also cause this status;
inspect those if the rule below does not change it.

In Cloudflare, select `opensocial.online`, then **Caching → Cache Rules → Create
rule**. Name it `Open Social media` and use this custom expression:

```text
(http.host eq "media-mainnet.opensocial.online" and starts_with(http.request.uri.path, "/osp/"))
```

- Cache eligibility: **Eligible for cache**.
- Edge TTL: **Use cache-control header if present, bypass cache if not**.
- Browser TTL: **Respect origin**.
- Leave the cache key at its default and deploy the rule.

This matches the immutable content-addressed objects. Private attachments are
stored here as ciphertext; caching does not provide their decryption keys.
Do not broaden the expression to the account service, feed API, or entire domain.
Successful GETs for the same object from the same region should move from MISS
to HIT when eligible; a browser memory-cache hit is a separate thing. Very large
videos can exceed the CDN's per-object cache limit.

References:
- https://developers.cloudflare.com/cache/interaction-cloudflare-products/r2/
- https://developers.cloudflare.com/cache/troubleshooting/investigating-uncached-responses/
- https://developers.cloudflare.com/cache/how-to/cache-rules/settings/

## Measurements and remaining work

A warm anonymous production visit on 0.8.2 received its feed at 475 ms and its
five hosted envelopes by about 855 ms, but started the first post RPC at 2,100 ms
after two membership reads and a poll read. First post text appeared at 2,484 ms.
These are individual observations, not a guaranteed speed on every connection.
Cold measurements were affected by the test environment's proxy connection setup.

A matched warm-browser comparison using the same live read APIs and each local
production build measured first post text at 2,242 ms on 0.8.2 versus 974 ms on
0.8.3, and its cached image at 2,274 ms versus 993 ms. The first two contract reads
were post checks in 0.8.3; badge checks followed. The old poll reference appeared
from 324 to 1,919 ms, while the new build never rendered it and showed wording at
713 ms. Both runs preserved the image's natural aspect ratio and had no browser
errors or long tasks. This comparison isolates frontend scheduling on a repeat
visit; it is not a cold-load or whole-platform performance guarantee.

A controlled six-read test with 1.2-second responses improves from 7.2 seconds to
3.2 seconds while preserving the request-rate ceiling. Tests cover ordering,
cooldowns, wrong networks, uncertain writes, hash failures, legacy fallback,
cancellation, session locking, poll loading, and gallery measurement batching.
The broad web regression run passed 796 tests, with one new ABI-name assertion
corrected and rechecked in the final targeted suites. Final targeted checks passed
31 core/poll/layout tests, 44 media tests, and the final 16 RPC/protocol tests after
the real-browser scheduling correction. TypeScript, production build, distribution
smoke checks, and all five browser comparison assertions passed.

Large older avatars still use their original image bytes, and older recordings
without posters need metadata before preview. Smaller avatar assets and adaptive
video delivery remain separate improvements; this release does not claim to
transcode existing uploads.
