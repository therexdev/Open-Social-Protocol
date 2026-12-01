# Progressive feed loading

The home feed requests the newest five posts first and appends five more when the
reader is within 1,200 px of the end. There is one page request at a time, with a
manual Load more/Retry fallback. Public and Private retain separate loaded lists.
Reactions refresh the head without discarding posts already loaded while scrolling.
Failed pagination retries the same cursor and preserves the current list.

Only the first two cards open immediately. Other cards start their body, profile,
chain verification and media work within 1,000 px of the viewport. Opened cards
stay mounted; browser content visibility avoids rendering distant cards again.
Photos retain their existing near-viewport loading and stable aspect ratios, with
four simultaneous photo loads maximum. Queued photos are cancelled on unmount.
Videos show small posters; older public hosted videos request metadata near the
viewport. Whole private/legacy videos download only after Play. Recent topics
waits four seconds, checks at most ten public posts with one worker, and polls once
a minute. Hosted body discovery and verified body caching are shared by cards.

## Deploy

No contract migration or sponsor change is required. Publish the mainnet frontend
and rebuild/restart the indexer from the same source revision.

```sh
npm ci --no-audit --no-fund
VITE_OSP_NETWORK=mainnet node scripts/build.mjs packages/proto packages/sdk apps/web
```

Publish the contents of `apps/web/dist` to the existing frontend host. The provided
web ZIP contains those contents directly, including `.htaccess` and the PHP link
preview handler.

On the existing server checkout, fetch/check out the updated source, preserve the
current environment file and deployment configuration, then run:

```sh
sudo docker compose -f ops/mainnet/compose.yml build indexer
sudo docker compose -f ops/mainnet/compose.yml up -d --no-deps --force-recreate indexer
sudo docker compose -f ops/mainnet/compose.yml logs --tail=50 indexer
```

The optimized client uses `content=deferred` on `/v1/feed` and `/v2/feed`. The indexer
returns ledger references immediately for those requests; individual cards still
check current chain state, fingerprints and reading keys before display. Requests
without the flag retain the existing hydrated response. The client also works
against the older indexer, although each five-post page can still wait for server
hydration until the indexer is updated.

## Validation

The web tests cover automatic loading, a manual fallback, deferred card opening,
duplicate request prevention, pagination retries, account-switch races, bounded
image loads, private media lock behavior, streaming previews and Play during a
pending preview. API tests cover deferred responses and the v1 compatibility
fallback; indexer tests verify that deferred pages perform no hosted-body fetches.
The production build runs TypeScript and the shipped-SPA smoke check.
