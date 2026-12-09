# Smooth chat actions and attachment previews — 0.17.2

The reported recording showed chat action discs remaining raised, text selection
competing with a hold, and the menu overlapping the press point.

## Interaction changes

- A 380ms hold opens the message menu above the press, with 48px of clearance
  below all action hit areas. At the top edge it uses the space below the finger;
  narrow viewports wrap action rows and keep them within the visible viewport.
- The shared gesture hook gives one pointer/touch stream ownership of a press.
  Active document listeners are removed on lift, cancellation, scroll, blur or
  unmount. Ordinary scrolling wins before the hold threshold.
- Hit areas stay in place while their artwork animates. Geometry is measured
  when the menu opens and reused during movement. Target updates run at most
  once per animation frame, with a short lift/lower transition and no stagger.
- Touch highlighting comes from the current slide target; touch hover cannot
  leave a disc raised. Existing configurable haptics and keyboard controls remain.
- Native text selection/callouts are suppressed during the chat gesture, and
  an action's handled lift cannot also trigger swipe-to-reply. Image holds open
  actions while ordinary image taps still open the image.
- Only one action menu stays open at a time. A lift between actions keeps the
  menu available for an ordinary tap, matching the previous interaction.

## Attachment previews

The composer shows 70px square image/video previews in one horizontal strip.
The strip scrolls independently instead of wrapping into more rows. Each
finished attachment has its filename and a remove button; videos show a paused
frame with a video indicator. Unavailable previews and other file types retain
their filename, icon and removal control.

Newly selected files preview immediately from local object URLs while uploading,
without downloading the same uploaded media again. Restored draft previews use
the existing verified decryption path, deferred until near the visible strip.
URLs and local File references are released when tiles are removed, sent or
unmounted. They are never written into the outgoing message or encrypted draft.
Completed uploads remain attached if a later file fails. Changing rooms cannot
append a late upload to the new room.

## Validation

Focused frontend tests cover slide target changes, selection suppression,
outside-host pointer movement, interruptions, reentry, haptics, viewport edge
placement, encrypted draft previews, local media previews, URL cleanup and
preventing a second reply action on lift.

The browser runner uses native Chromium touch events with animations enabled.
It checks all reaction and command targets, lowering after leaving a target,
thumb clearance, four repeated selections, cancelled holds, a second finger,
absence of text selection or duplicate swipe replies, and eight attachments in
one horizontal rail. A generated H.264 test video supplies a real paused video
frame. New-file thumbnails avoid redownload; remove never sends the message.
The fixture blocks all external requests and uses synthetic accounts.

The full frontend suite passes: 1,256 tests passed and 2 were skipped. The
mainnet TypeScript/production build, shipped-site smoke check and project
boundary check also pass. The optional browser runner is:

```bash
node apps/web/validation/run-chat-attachment-browser.mjs
```

It requires Playwright/Chromium and ffmpeg. `OSP_PLAYWRIGHT_MODULE`,
`OSP_CHROMIUM_EXECUTABLE` and `OSP_CHROMIUM_MODULE` can select local installations.
Browser touch emulation was used; physical phone behavior was not measured.

## Installation

Upload the contents of `OpenSocial-Mainnet-Smooth-Chats-0.17.2.zip` into the
existing website root, including `.htaccess`, assets, `index.html`, `sw.js` and
`release.json`. Preserve older hashed assets and existing downloads. Reload the
website or reopen the PWA afterward. `/release.json` should report
`chat-gestures-previews-0.17.2`.

No VPS or contract update is needed. The release includes the independent
membership changes from 0.17.0 and chat/edit fixes from 0.17.1.

To reproduce the upload ZIP:

```bash
VITE_OSP_NETWORK=mainnet node scripts/build.mjs packages/proto packages/sdk apps/web
python3 scripts/package-chat-gestures-previews.py OUTPUT_DIRECTORY
```
