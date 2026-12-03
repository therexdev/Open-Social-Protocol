# Open Social 0.9.5 — KAI workspace and image posts

This frontend builds on 0.9.4, preserving encrypted messaging, live social updates,
account integrations, image billing and saved KAI chats.

## Behavior

- KAI has visible Chat and Images modes. FLUX.2 klein 4B appears in the image
  model control, with the existing 17.5-credit price and 1024×1024 output.
  Chat and image drafts remain when switching modes. Only one shared inference
  request can run at a time; saved requests retain their original idempotency key.
- KAI retries discovery after reconnecting and refreshes its account/model catalog
  every 30 seconds while the KAI or membership page is visible. Background refresh
  retains the current usable view. An unavailable image model has a Check again
  control; the UI never bypasses server availability or billing checks.
- Images uses photo-first cards with existing Open Social action icons followed
  by author details. A dark caption overlay appears on hover or keyboard focus;
  touch devices show the preview without requiring hover. Captions are limited to
  three lines and 400 characters; opening the image opens the full post.
- Multiple-image posts show the first photo and a photo count. The original post
  retains all images and its complete formatted text. Verified/decrypted image
  loading and private-image access are unchanged.
- Hold actions use the existing floating menu and do not alter card height.
- The app contains the top header margin so the body begins at viewport y=0.
  Desktop messages fill the remaining height; mobile chat no longer adds unused
  bottom padding beneath an already full-height room.

## Publish

1. Back up the currently published Open Social website files.
2. Extract `OpenSocial-0.9.5-KAI-and-Image-Cards-Frontend.zip` locally.
3. Upload the extracted contents to the same website root that currently contains
   `index.html`. Include hidden `.htaccess`, `assets`, icons, privacy and downloads;
   do not upload an enclosing ZIP-named directory as a subfolder.
4. Overwrite same-name files. Keep old hashed assets during the rollout so open
   tabs can still load their existing chunks. No database/configuration files are
   included or changed.
5. Purge any hosting/CDN HTML cache, then reload Open Social (Ctrl+Shift+R).
   Installed PWAs may need to be closed completely and reopened.
6. Confirm Settings shows version 0.9.5. Check KAI Chat/Images, hover and click a
   photo in Images, and hold for actions on desktop and mobile.

No osp-chat, sponsor or accounts-service update is required for this frontend.

## Image service follow-up

The running KAI server advertises imageGenerationVersion 1, and the user confirmed
text chat works again. Image generation remains reported unavailable. That is not
proof that image generation itself has been restored by this frontend update.
The backend enables FLUX only after validating the authenticated Akash model and
pricing catalog. Inspect that catalog on koinos-scheduler to identify the exact
availability failure before changing the backend. Do not expose the API key or
make an unrequested paid inference as a diagnostic.

## Verification

983 frontend tests passed (2 existing skips), TypeScript, the mainnet production build and its online-account smoke test; KAI
connection-recovery, model availability and draft tests; caption tests; production
browser fixtures for Images and existing live updates; desktop/390px/320px KAI and
messaging layout checks. Browser fixtures use synthetic data and no real payment
or generation requests.
