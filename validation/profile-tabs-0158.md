# Open Social 0.15.8 — persistent profile sections

Profile section selection now comes from the URL. Clicking a section writes `?tab=music`, `?tab=photos`, `?tab=videos`, `?tab=groups`, or `?tab=about`; Posts uses the base profile URL. `?tab=images` also opens Photos. Unknown tab values safely show Posts. Existing unrelated query parameters are retained.

Previously, tab clicks changed only component state. A delayed verified address-to-handle redirect remounted the page and restored its default Posts tab. The URL now carries the selection through that redirect. Handle verification is scoped to the protocol client, normalized handle, and explicit retry, so changing only the section or fragment does not unmount the verified profile. The one-use verified redirect handoff is retained in mounted component state. Visiting a different handle/client still requires its own verification.

Background profile posts continue loading while another section is selected. Reloads, copied URLs, and browser Back/Forward restore the URL's section. Other section-specific reads, such as the Photos gallery's own feed request, still run normally.

Validation:

- 40 tests passed across ProfileNavigation, ProfilePage, ProfileUrl, HandleProfilePage, and profileHandle.
- The regression test selects Music while a handle lookup is pending, completes the redirect, and then resolves the background posts. Music stays selected and the completed posts remain hidden.
- Additional tests verify all six profile sections, the images alias, invalid values, background request continuity across query/fragment changes, Back/Forward, fresh verified handoff, forged/consumed handoffs, retry, and a different profile's verification.
- Production TypeScript, Vite build and distribution smoke check passed.
- `profile-tabs-browser.mts` runs the built app in Chromium at phone and desktop widths against read-only fixtures. It delays posts until after Music is selected, checks retained post DOM across section changes, checks URL updates for every section, uses Back/Forward, reloads Music, and opens a direct Photos link. Results are in `profile-tabs-0158/results.json`.

Full frontend build: mainnet configuration, base `/`, public site `https://opensocial.online`. Upload to the live hosting root. No server or contract changes are needed. The source branch does not deploy the site.
