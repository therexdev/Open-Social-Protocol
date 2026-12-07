# Media composer 0.16.1

Selecting media keeps the normal post composer visible. Upload accepts up to 50
mixed attachments. The composer shows a count, at most three small previews and
a fourth tile with the remaining count. A clearly labelled **Edit Media** button
is the only action that opens the per-item editing feed. There are no caption or
description fields beneath the post input.

Edit Media is a separate modal on desktop and a separate full-height view on
mobile. Its header and **Done** action stay visible while the media feed scrolls.
Each item has its own caption and reorder/remove controls. Accessibility text and
individual audiences stay collapsed. Captions remain optional. Done or Escape
returns to the same post without losing text, captions, ordering or uploads.
Removing the last attachment closes the editor, and the next upload starts in
the ordinary composer. Uploads can continue while the media editor is closed.

**Insert media** remains available in the post editor to place attachments at the
cursor between paragraphs. It retains stable attachment ids through caption and
order changes. The collection's own text remains separate from each item's
caption, and the existing per-item engagement/access model is unchanged.

This release updates the frontend only. Upload the frontend ZIP contents to the
hosting root, including `.htaccess` and every asset, then reload the site/PWA.
The installed 0.16.0 services and upgraded Publications contract remain valid.
`release.json` identifies this build as `media-composer-edit-media-0.16.1`.

Validation covers 50 uploads without opening the editor, caption and order
retention, ordinary posting after all media are removed, and closing the editor
while an upload is still running. The local browser harness uses the production
composer, rich editor, modal and styles with an isolated session and transport.
It exercises desktop/mobile layout, mixed uploads, explicit Edit Media, inline
placement, publishing payloads and a 50-image selection without live transactions.
