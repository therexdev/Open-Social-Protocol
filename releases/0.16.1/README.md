Open Social frontend 0.16.1

The composer stays compact after uploads. Edit Media opens a separate scrolling media feed for captions and per-item options. Insert media retains authored placement between paragraphs. This changes only the frontend; installed 0.16.0 services and the upgraded Publications contract remain valid.

Apply media-composer.patch after the source patch in the 0.16.0 server package at commit 4a22d17349ac80cf32bd4621e400ba941ec58aa0. Build packages/proto and packages/sdk, then build apps/web with VITE_OSP_NETWORK=mainnet. Upload apps/web/dist to the website root, including .htaccess. The compiled frontend package is provided separately in chat.

Validation: 37 composer/editor tests; 8 desktop/mobile browser checks with isolated session/transport; mainnet production build and distribution smoke check. Existing hosting files, icons, manifest, privacy page, previews and licenses are preserved byte-for-byte.

Frontend artifact: OpenSocial-Mainnet-Edit-Media-0.16.1.zip
SHA-256: d426589fd5ea6e2a3ede5a401875006a666a30f3292f33070d6a642ddceddd0b
Source patch SHA-256: 5d2e24486b2381b7d9f8899c6ff2a5cd520a053915cdaa51f4e64effecc33e86
