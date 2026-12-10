# Compact comments and inline threads — 0.17.4

The feed's conversation panel now uses a compact reply composer anchored to its
bottom. The smaller avatar, shorter audience selector, recording menu and format
toggle share one row. The input has a small initial height, with its own scrolling
for long text. Upload, Post and Cancel remain outside the composer's scrollable
options. The sheet follows the visual viewport when the mobile keyboard opens;
scrolling comments does not move the composer or the underlying feed.

Comments with replies show a small avatar and text preview that expands the
thread inside the existing panel. Every descendant uses the same single indent
under the main comment. Each descendant names and previews its actual parent in
a tappable “Replying to” reference, which scrolls and focuses that comment within
the panel. The reference above a reply draft also reopens its thread if needed.
Comment bodies and reply controls keep the original conversation open. Explicit
profile, timestamp, edit and share links keep their usual destinations.

Replies retain their original on-chain `replyTo` IDs. Audience checks, encrypted
private replies, recording, uploads and background publication use the existing
publishing path. Opening an editor checks its current parent and audience; an
unavailable or deleted parent cannot accept a reply. Switching reply targets
preserves their unsent text while the conversation stays open. Cancel discards
that editor. Closing the panel does not add a new draft-persistence guarantee.

Expanded threads load up to four pages of ten direct children per action and
show a Load more control when further branches or older pages remain. Partial
results survive request failures. Live refreshes keep paginated tails, restart
pagination across a disconnected new head, prioritize newly submitted replies,
and ignore results from an old viewer or an unmounted conversation. Collapsing
and reopening a thread refreshes cached comments. Malformed parent edges and
repeated pagination cursors cannot create duplicate rows or an unbounded loop.

## Validation

Frontend regression coverage includes deep threads, pagination, partial failures,
viewer changes, reactivation, new replies to cached leaf comments, current parent
audiences and publishing to an exact nested parent. The browser smoke uses the
actual React components and CSS with isolated indexer and publishing fixtures;
external requests are blocked. It covers widths of 320, 360, 393 and 1366 pixels,
Green, Black, Classic Black and White themes, anchored scrolling, parent jumps,
draft switching, exact reply IDs, and a simulated 340-pixel keyboard viewport.
It does not request a real wallet transaction or a microphone recording.

The frontend production build includes its shipped-site smoke check. Reproduce:

```bash
npm ci --no-audit --no-fund
node scripts/build.mjs packages/proto packages/sdk
npm run test -w apps/web
VITE_OSP_NETWORK=mainnet node scripts/build.mjs packages/proto packages/sdk apps/web
node scripts/check-project-boundaries.mjs
python3 scripts/package-comment-threads.py OUTPUT_DIRECTORY
```

With Playwright Core and Chromium available, run
`node apps/web/scripts/smoke-comment-browser.mjs`. Optional environment variables
`OSP_PLAYWRIGHT_MODULE` and `OSP_CHROMIUM_PATH` select existing local installs.

## Installation

Upload the contents of `OpenSocial-Mainnet-Comment-Threads-0.17.4.zip` into the
existing website root, including `.htaccess`, `index.html`, `sw.js`,
`release.json` and `assets`. Preserve older hashed assets and existing downloads.
Reload the website or reopen the installed PWA. `release.json` should report
`comment-threads-0.17.4`.

This builds on 0.17.3 and retains its payment recovery, membership, chat, media
preview and earlier interface changes. No VPS or contract update is required.
