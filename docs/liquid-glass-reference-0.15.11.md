# OpenSocial 0.15.11 — Liquid Glass reference styling

The previous theme put mostly white panels over a pale background. This revision follows the supplied Liquid Glass reference: saturated teal ribbons behind cooler translucent glass, rounded layered reflections, small edge highlights, deeper floating shadows, and consistent Inter typography. The same material is used for all eleven existing color choices, including neutral White and smoked Black.

The composer now has one compact glass well with the existing media upload button at its right edge. Image, video and audio selection still use the same upload flow. Mobile KAI has the reference's raised accent treatment. Existing menus, destinations, sidebar collapse, Spaces redirects, wide image columns, edge-to-edge post media, and account/network behavior remain intact.

The locally bundled Inter variable font uses the SIL Open Font License included at `licenses/Inter-OFL.txt`. No font service or extra runtime request to a third-party origin is required. Only the existing two decorative background layers move; reduced motion, reduced transparency and missing-backdrop-filter fallbacks remain supported. Menus and dialogs use a denser material for readability over underlying text.

## Upload

Upload the contents of `OpenSocial-Mainnet-Liquid-Glass-0.15.11.zip` to the existing mainnet frontend root, including `.htaccess`, `index.html`, `sw.js`, `release.json`, the full `assets` directory and `licenses`. Keep older hashed assets for already-open sessions. Reload and accept the app update; verify version 0.15.11. This root-hosting package is not a build for a nested preview folder.

No server, database or smart-contract update is required.

## Validation

The production mainnet build passes TypeScript and the distributed-app smoke check, including online sign-in configuration. Ten focused appearance, parallax lifecycle and composer tests pass. The contrast invariant now also covers accent text on translucent surfaces, across all eleven palettes.

Browser review uses the actual production bundle with isolated fixture data and no live writes. It covers desktop and mobile theme rendering, narrow screens, the mobile menu, sidebar collapse, media picker, four-column Images layout and the system reduced-transparency fallback. Physical iOS/Android devices are not tested.
