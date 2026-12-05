# Open Social 0.15.7 — media layout, loading, and Aura GIFs

The Images toolbar and promotion carousel no longer take gallery space. The gallery fills the available workspace. Six initial posts can prepare their verified previews immediately; metadata scans request 60 ledger entries instead of 20. Downloads are bounded to six, with at most two automatic full-resolution upgrades so four lanes remain available for previews. Existing decode-before-display and masonry positioning remain intact.

Videos use the available viewport, preserve video aspect ratio, and overlay author, caption and social actions along the bottom. Native playback controls remain accessible. The Add video / Scroll to explore toolbar is removed. Stream-manifest reads have the same priority as post reads; nearby reels prepare metadata without playing. Only the visible reel autoplays, muted. Private and legacy whole-file recordings still require Play. Offscreen post opening is deferred, while page scanning progressively returns the first video without waiting for the remaining batch.

The supplied Aura post publishes image/gif. Its on-chain photo record points to a 2,096,611-byte GIF with 23 frames at 498 × 498. The downloaded original matched the post's SHA-256 fingerprint. The frontend now accepts verified GIF bytes directly, preserving animation. This changes display support, not upload processing, server policy, contract behavior or audience checks.

## Validation

- 51 focused tests passed across photo rendering, image download scheduling, shared verified media, video playback, stream manifests, feed pagination, and RPC priorities.
- Production TypeScript check, Vite build, and distribution smoke check passed with mainnet, base `/`, and public URL `https://opensocial.online`.
- Browser checks use the production build at 390 × 844 and 1440 × 844. External APIs/RPC are fixtures; no wallet is connected and no transactions are submitted.
- Final CSS edge check: video and card top edges match within 1px; see `media-0157-video-edge/results.json`.
- Browser checks cover rendered GIF frame changes, natural video dimensions, author/footer overlays, no horizontal overflow, pause of the previous reel, playback of the next reel, the share chooser, and gallery frame-by-frame stability.
- `media-0157-final-{mobile,desktop}/results.json` contains the final-build checks. Both use the actual Aura GIF bytes with a synthetic post envelope. Original live post metadata and the on-chain photo record were independently read without signing.

Initial controlled comparisons with 0.15.6 (one run per size, not production promises):

| View | First gallery image, old → new | First video frame, old → new | Next video frame, old → new |
| --- | --- | --- | --- |
| 390px | 2.079s → 1.398s | 3.259s → 2.333s | 0.517s → 0.122s |
| 1440px | 3.316s → 1.516s | 8.623s → 2.942s | 0.602s → 0.217s |

Fixtures delay feed replies by 150ms, RPC by 250ms, previews by 250ms and full images by 1500ms. Sparse image pages contain one matching image per 20 ledger entries. These checks include real decoding and playback but do not measure live network load. Upstream media/RPC response times still affect loading. The updated gallery recorded zero overlapping, visible-placeholder, or undecoded-image frames in these checks. GIF rendering changed from Unsupported photo format to animated frames.

## Reproduce

Use `validation/media-browser.mts` from the repository root. Set `OSP_PLAYWRIGHT_MODULE` to a Playwright module if it is not installed locally; `OSP_CHROMIUM_MODULE` optionally selects an installed `@sparticuz/chromium` package. Set `OSP_WIDTH=390` or `1440`, `OSP_BUILDS=after` for only the new build, and `OSP_OUTPUT_DIR` for results. `OSP_GIF_FIXTURE` can point to the verified original GIF. The default is `../fixture-animated.gif`. Baseline is `../baseline-0156` unless `OSP_BASELINE_DIR` is supplied.

Generate local video and fallback GIF fixtures (these are synthetic images):

```bash
ffmpeg -v error -f lavfi -i testsrc2=size=960x540:rate=24 -t 3 -c:v libvpx -b:v 350k -an ../reel-landscape.webm -y
ffmpeg -v error -f lavfi -i testsrc2=size=360x640:rate=24 -t 3 -c:v libvpx -b:v 250k -an ../reel-portrait.webm -y
ffmpeg -v error -i ../reel-landscape.webm -vf 'fps=5,scale=240:-1' ../fixture-animated.gif -y
OSP_BUILDS=after OSP_WIDTH=390 node --import tsx validation/media-browser.mts
```

No server restart or contract upgrade is needed. Upload the full frontend ZIP contents to the live hosting root; this source branch does not deploy the website.
