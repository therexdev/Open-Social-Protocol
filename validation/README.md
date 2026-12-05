# Loading browser comparison

From the repository root, build proto/sdk and the root-site web bundle. Extract the prior 0.15.4 frontend ZIP into `../baseline-0154` (or set `OSP_BASELINE_DIR`). Install Playwright with Chromium separately. Then run:

```sh
node --import tsx validation/loading-browser.mts
```

When the browser runtime is outside this repository, `OSP_PLAYWRIGHT_MODULE` accepts an absolute path to its module. `OSP_CHROMIUM_MODULE` optionally points to a separately installed `@sparticuz/chromium` module. Neither is an application dependency.

The comparison mocks every external request. It cannot submit a transaction, and no wallet is unlocked. Claim RPC/content responses are delayed 250 ms, feed pages 150 ms, and full photo originals 1,500 ms. The application retains its normal 400 ms RPC start spacing. Eight sparse image pages test the gallery scan and preview queue. Results and inspection screenshots are written to `validation/loading-evidence/`. Timings are illustrative, not a live-server SLA. Sharing checks inspect the X draft URL without opening X or posting.

For gallery stability checks, set `OSP_SCENARIOS=images`, `OSP_BASELINE_DIR` to
an extracted 0.15.5 build, `OSP_OUTPUT_DIR` to a fresh evidence directory and
`OSP_WIDTH` to 390 (phone) or 1440 (desktop). The script samples visible card
overlap and undecoded images throughout loading; it also saves frame geometry.
