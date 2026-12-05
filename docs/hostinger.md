# Hosting the reference web client on Hostinger from GitHub

The reference client is a static Vite build (`apps/web/dist`). Two supported paths:

For the ready-to-upload `opensocial.online` testnet deployment and moving an existing
account from `social.usekoinos.com`, follow [opensocial-online.md](opensocial-online.md).

## Path 1 - Hostinger Node.js web app (build on Hostinger)
1. hPanel -> Websites -> Add website -> **Node.js web app** -> **Import Git repository** ->
   connect GitHub and select `therexdev/Open-Social-Protocol`.
2. Branch: the branch you want to publish (e.g. `main` after merging this work).
3. Review build settings (override the auto-detected values):
   * Framework: Vite (or "Other")
   * Node version: 22
   * Install command: `npm install`
   * Build command: `npm run build`
   * Output directory: `apps/web/dist`
   * Root directory: repository root (leave empty). Do not point it at `apps/web`; the
     workspace packages `@osp/proto` and `@osp/sdk` are built by the root build command.
4. Optional environment variables (build time): `VITE_OSP_NETWORK=harbinger`,
   `VITE_OSP_INDEXER_URL=https://...`, `VITE_OSP_SPONSOR_URL=https://...`,
   `VITE_OSP_RPC_URLS=https://testnet.koinosfoundation.org/jsonrpc`.
5. Deploy. Every push to the selected branch triggers a rebuild.

## Path 2 - static branch (no build on Hostinger)
`.github/workflows/deploy-web.yml` builds the client on every push and force-pushes the
contents of `apps/web/dist` to the `hostinger-static` branch. In hPanel use
Websites -> Git -> Create repository with that branch and `public_html` as the install path,
then enable the auto-deploy webhook shown in hPanel (add its URL as a GitHub webhook on push).
This path works on any Hostinger plan, including plain web hosting.

## SPA routing
The build includes a `.htaccess` rewriting unknown paths to `index.html` so deep links
(`/post/<id>`) work on Apache/LiteSpeed hosting. Post URLs now pass through the
packaged `post-preview.php` handler so sharing sites receive public text and image
metadata before JavaScript runs. PHP 8.1+ is required for that handler; see
[link-preview setup and verification](social-link-previews.md). All other routes
continue to use `index.html` directly. A static-only Node/CDN deployment must
provide an equivalent server/edge route for crawler previews.

## Testing inside a folder

Build for the exact destination folder instead of moving the root-hosted build:

```bash
VITE_OSP_NETWORK=mainnet \
VITE_OSP_BASE_PATH=/dev/temp/DB568/ \
VITE_OSP_PUBLIC_SITE_URL=https://opensocial.online/dev/temp/DB568 \
npm run build -w apps/web
```

Upload the contents of `apps/web/dist/`, including the hidden `.htaccess`, directly
inside `public_html/dev/temp/DB568/`. Do not add another `dist` directory. Visit
`https://opensocial.online/dev/temp/DB568/games` for the games page. The build
prefixes assets, navigation, refresh fallbacks, public links and install metadata.
Its service worker and caches use the preview folder. Root-hosted builds still
use `/` by default.

This is a frontend preview on mainnet, using the existing mainnet accounts and
contracts. A folder on the same hostname shares the browser account vault with
the main app. It is not an isolated testnet or separate account store.
