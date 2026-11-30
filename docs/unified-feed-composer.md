# Public / Private feed and unified composer

The header switch defaults to Public on the left. Private opens the existing
friends feed (`/?feed=friends`). The adjacent notification bell displays the
unread count and opens Activity. The old All posts / Public / Friends tabs
are removed.

The feed composer is one row: avatar, “What’s happening?”, and Upload. Tapping
the prompt opens the editor; Upload opens a combined image/video/audio picker
and carries its selection into the editor. New posts start with the current
feed's audience. Public uploads remain public; friends attachments retain the
existing encryption and audience lock after attaching media.

The editor automatically detects file types, supports mixed attachments, and
keeps text, captions, polls and media in one form. Record offers Audio / Video;
the chevron beside it reveals formatting above the editor. The privacy note
sits immediately below the editor, followed by Upload / Poll / Post in one row.
The existing explicit publish confirmation and encrypted draft recovery remain.

## Website rollout

No contracts, indexer, sponsor, or database update is needed.

Build from the repository root:

```bash
npm ci --no-audit --no-fund
VITE_OSP_NETWORK=mainnet npm run build:web
```

Upload the contents of `apps/web/dist/` to the existing Hostinger `public_html`,
including `.htaccess`, `post-preview.php`, `assets/` and `downloads/`. Reload
the website after replacing the files. The downloadable frontend ZIP contains
these files at its root and is configured for mainnet.

## Validation

- Web regression suite, including confirmation, polls, mentions, privacy and drafts.
- Mixed image/audio/video upload, friends encryption, failed-file retry,
  cancellation with a late result, and StrictMode selection handoff.
- Public/Private navigation and no friends-feed request while locked.
- Mainnet production build and web/extension distribution smoke checks.
- Browser layout checks at 320, 360, 390 pixels and desktop; visible unread count,
  Record options, formatting expansion and the single action row.

Uploads in automated tests use local mocks; these checks do not publish test
posts or spend live account resources.
