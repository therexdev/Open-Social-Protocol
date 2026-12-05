# OpenSocial 0.15.12 — Directional glass reflections

The 0.15.11 material still read as a flat colored surface with an even white outline. This refinement keeps its colors, typography and navigation, and changes how the edges catch light.

Cards use a thin directional reflective rim over a wider shaded bevel, with localized glints and soft reflections just inside their top and bottom edges. The rim inherits the element's rounded shape; its center is masked away, so the effect cannot cover text, photographs, menus or click targets. Controls use a smaller version of the rim. Primary buttons, public/private controls, active navigation and mobile KAI add curved highlights, a darker middle and reflected light near the bottom. Clear and default buttons use the same lens treatment.

On fine-pointer devices the edge highlights follow the pointer across the hovered control and its enclosing surfaces. The controller batches pointer input into a single frame, updates at most three matching surfaces, and runs no idle loop. It clears styles and pending frames on teardown, reduced motion, reduced transparency, coarse-pointer changes or a hidden tab. Touch scrolling and hit areas are unchanged; mobile controls retain static reflections and a pressed treatment.

The new border mask follows the native radius, rather than using an independent polygon or chamfer. Thread replies and nested Settings cards retain their borderless presentation. Reduced-transparency/forced-color modes suppress the decorative ring; browsers without mask compositing retain the native bevel and shadows.

## Install

Upload all contents of `OpenSocial-Mainnet-Glass-Reflections-0.15.12.zip` to the existing mainnet frontend root, including `.htaccess`, `index.html`, `sw.js`, `release.json`, assets and licenses. Keep older hashed assets for already-open sessions. Reload and accept the app update, then confirm version 0.15.12. This package is for root hosting, not a nested preview folder.

No server or smart-contract update is needed.

## Validation

TypeScript, the mainnet production build and the distributed-app smoke check pass. Twelve focused tests cover all theme palettes and contrast, composer behavior, background parallax, pointer batching, click passthrough and reflection lifecycle cleanup.

The production bundle is reviewed in an isolated browser with fixture data and no live writes: all eleven themes at desktop and mobile sizes, extra widths down to 320 px, hover highlights and reduced motion, upload picker, mobile menu, sidebar collapse, four-column Images and reduced-transparency fallback. Physical phones are not tested.
