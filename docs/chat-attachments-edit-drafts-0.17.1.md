# Chat attachments and saved edit recovery — 0.17.1

The chat attachment control inherited the browser's default submit behavior from
its form. Clicking + with text or an existing attachment could send the message
while opening the file picker. Chat icon controls now explicitly use
`type="button"`; the send arrow remains the submit button.

The second reported card is a local, unsent edit rejected by the version check,
not another published post. Read-only checks found one public post for the
reported author, with three revisions. The screenshot's local draft cannot be
inspected remotely, so its exact submission history remains unknown.

Edit reconciliation now checks the saved target, author, active state, revision
number and payload fingerprint when the attempt lookup has not caught up with
the post record. It also checks again if confirmation races with the initial
version check. Matching published edits are cleared from local storage even if
the local attempt had been marked failed. A competing payload at the same
revision remains saved and cannot overwrite the newer post.

Pending edits use compact status notices instead of rendering the entire edited
post again above the original. A conflict offers links to the current post and
saved changes, plus Discard edit. Discard deletes only that encrypted local
draft. Other publishing failures retain retry actions, and uncertain submissions
retain confirmation checks. Saved conflicting changes are not automatically
merged or published.

## Installation

Upload the contents of `OpenSocial-Mainnet-Chat-Edit-Fixes-0.17.1.zip` into the
existing website root, including `.htaccess`, `index.html`, `sw.js`, assets and
`release.json`. Preserve existing hashed assets and downloads for open sessions.
Reload the website or reopen the PWA afterward. This frontend
continues the independent-members 0.17.0 release. No VPS, contract or membership
service update is required.

Verify `/release.json` reports `chat-attachments-edit-drafts-0.17.1`.

## Validation

Regression tests click the actual attachment control with an existing attachment
and with text plus an attachment, add a second file, then explicitly send once.
Publication fixtures cover delayed attempt lookup, confirmation racing the
initial version check, and a competing revision that must remain unsent. UI
fixtures verify compact conflicts, draft-only discard, and cleanup of the exact
published payload. All transaction tests use synthetic accounts and transports.

All 58 targeted tests, the TypeScript/mainnet production build, its bundled-site
smoke check and project-boundary checks pass. A Chromium fixture checks the real
file chooser and explicit send at 1366px and 390px, plus compact edit notices and
local-only discard in White and Black themes. It blocks every external request
and reports no uncaught browser errors or horizontal overflow. Run it with
`node apps/web/validation/run-chat-attachment-browser.mjs`; set
`OSP_PLAYWRIGHT_MODULE` and `OSP_CHROMIUM_EXECUTABLE` if needed locally.

Build the frontend with `VITE_OSP_NETWORK=mainnet node scripts/build.mjs
packages/proto packages/sdk apps/web`. Its build runs TypeScript and the
production bundle smoke check. Package it with
`python3 scripts/package-chat-edit-fixes.py OUTPUT_DIRECTORY`.
