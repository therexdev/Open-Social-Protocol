# OpenSocial 0.12.2 — unclipped bottom post corners

The bottom-corner defect was reproduced in the deployed 0.12.1 feed. The loaded post had an 18-pixel rounded border, a translucent background, a backdrop blur and a downward shadow. Its footer had no background, and there was no remaining rim pseudo-element. The surrounding `.feed-item` still used `content-visibility: auto`, which forces paint containment and clips the card's overflow at the rectangular wrapper boundary. This cut off the lower glass/shadow region despite the card's correct border radius.

Feed items now allow visible overflow without paint containment. The existing `DeferredFeedItem` IntersectionObserver, placeholders, progressive page loading and media queues still delay work until the reader approaches a card. All eleven Liquid Glass palettes and their corner geometry remain intact. No broad overflow clipping is added to posts, so action menus and floating shadows can extend beyond the card.

## Install

Upload the contents of **OpenSocial-0.12.2-Post-Corners.zip** to the existing website root, including `.htaccess`, `sw.js`, `release.json` and all `assets`. Retain older hashed assets for open tabs. Reopen OpenSocial and accept its app update so it loads version 0.12.2 and the new stylesheet.

Frontend update only; no server, database or contract change. Source: `codex/refractive-glass-themes`.

## Validation

The deployed defect and the wrapper's computed paint-containment style were inspected in a real browser. Focused checks cover viewport-delayed card loading, preserved mounted cards, progressive/manual pagination, masonry layout, themes, saved settings and motion. The mainnet production build includes TypeScript and shipped-app smoke checks. The updated build's visual rendering still needs review after upload because the separate browser cannot reach this workspace's local preview server.
