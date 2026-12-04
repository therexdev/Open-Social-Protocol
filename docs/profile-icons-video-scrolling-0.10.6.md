# OpenSocial 0.10.6 — profile icons and video scrolling

The profile header no longer has separate Copy profile link or Copy address buttons. Tap or click the visible handle to copy the canonical profile URL, or the visible wallet address to copy the address. The About tab uses the same address action. A confirmation appears after copying; keyboard activation and the existing clipboard fallback remain available.

All six profile views now use icons in a single row: Posts (list), Groups (people), About (information), Photos (image), Music (notes), and Videos (play). The existing mobile and desktop tab orders are retained. Each icon has a tooltip and a hidden accessible label. Existing keyboard navigation and selected-tab behavior remain available.

The Videos page now uses the full available content width as its scrolling area while keeping each video centered at its existing size. Scrolling or swiping in the margins beside a video advances through the reels. The outer document stays fixed on Videos, and normal page scrolling returns when leaving that route. The navigation bars remain stable while the reel list scrolls.

## Upload

Extract **OpenSocial-0.10.6-Profile-Video-Updates.zip** into the existing website root, including `.htaccess`, `sw.js`, `release.json`, and the full `assets` folder. Keep older hashed assets for already-open tabs. Reopen the app and accept its update prompt to load version **0.10.6**.

The package includes the notification status and Chats footer changes from 0.10.5. No server or contract update is required.

## Validation

Profile tests verify canonical handle-link copying, address copying from the header and About view, icon labels, existing tab ordering, and profile redirect behavior. All 63 targeted profile, clipboard, video and application tests passed. The mainnet build includes TypeScript and shipped-app smoke checks. Browser validation checks that the six icons fit on one line at phone widths, and that scrolling beside a reel moves the video list while the document remains stationary.
