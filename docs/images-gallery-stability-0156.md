# Image gallery stability — 0.15.6

Opening Images could briefly stack cards on top of each other. Its one-pixel masonry rows were updated in a requestAnimationFrame scheduled from ResizeObserver, leaving the old row spans in place for a paint. Deferred generic post skeletons also appeared and disappeared while their image posts were being verified. First previews were inserted before browser decoding supplied their intrinsic dimensions.

The image gallery now uses natural column layout on phones and measures desktop masonry in the pre-paint resize callback. Body measurements remain batched before writes. Only card bodies are observed, avoiding a feedback loop from the grid height that the spans themselves change. Quiet reserved spaces replace transient generic skeletons; an image card becomes visible once its main preview is ready. Other post content and KAI panels retain their normal visibility.

MediaPhoto decodes verified previews and originals before displaying them and supplies the decoded width and height. Browsers without Image.decode use the load event. Existing private-photo revocation, preview fallback, cancellation, source verification, original upgrades, and zoom behavior remain covered by tests. Image prefetching and request priorities from 0.15.5 remain in place.

Validation:
- 44 targeted tests passed across MediaPhoto, ZoomableImage, gallery layout, progressive pagination and media scheduling.
- Production TypeScript, build and frontend smoke checks passed.
- Chromium comparisons at 390px and 1440px used the actual 0.15.5 and 0.15.6 bundles with synthetic posts and delayed read-only services. The phone baseline sampled overlapping frames; the new build sampled zero. Neither new viewport showed visible loading-card placeholders or undecoded image elements. No page errors were recorded, and the same number of previews were ready at the checkpoint (four on phone, eight on desktop).
- Results: validation/images-stability-mobile/results.json and validation/images-stability-desktop/results.json. Measurements are controlled fixtures, not live-server guarantees.

Full frontend upload to the live site root only. No server, contract, wallet or deployment action is required.
