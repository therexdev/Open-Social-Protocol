import { X_ORIGINS } from "../shared/hosts";
import { useCallback, useEffect, useState } from "react";
import { APP_VERSION, FACEBOOK_ORIGINS } from "../shared/config";
import { errorMessage } from "../shared/format";
import type { AdapterStatusView, SettingsView, VaultStatusView } from "../shared/protocol";
import { rpc } from "../shared/rpc";
import type { Settings } from "../shared/settings";

function lines(values: string[]): string {
  return values.join("\n");
}
function parseLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export function OptionsApp({ adaptersOnly = false }: { adaptersOnly?: boolean } = {}) {
  const [view, setView] = useState<SettingsView | undefined>();
  const [adapters, setAdapters] = useState<AdapterStatusView | undefined>();
  const [vault, setVault] = useState<VaultStatusView | undefined>();
  const [form, setForm] = useState<Partial<Settings>>({});
  const [rpcText, setRpcText] = useState("");
  const [sponsorText, setSponsorText] = useState("");
  const [message, setMessage] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [passphrase, setPassphrase] = useState("");
  const [exported, setExported] = useState<string | undefined>();

  const load = useCallback(async () => {
    try {
      const [s, a, v] = await Promise.all([rpc<SettingsView>("settings.get"), rpc<AdapterStatusView>("adapter.status"), rpc<VaultStatusView>("vault.status")]);
      setView(s);
      setAdapters(a);
      setVault(v);
      setForm(s.settings);
      setRpcText(lines(s.settings.rpcUrls));
      setSponsorText(lines(s.settings.sponsorUrls));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(label: string, fn: () => Promise<unknown>) {
    setError(undefined);
    setMessage(undefined);
    try {
      await fn();
      setMessage(label);
      await load();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  async function enableFacebook() {
    await act("Facebook enabled. Look for “Open Social enabled” at the bottom left of Facebook, then open Create post for the cross-post checkbox.", async () => {
      // The permission prompt must be triggered from this page (user gesture); the service worker registers the script.
      const granted = await chrome.permissions.request({ origins: FACEBOOK_ORIGINS });
      if (!granted) throw new Error("Permission was not granted.");
      await rpc("adapter.enable", { adapter: "facebook" });
    });
  }

  async function disableFacebook() {
    await act("Facebook adapter disabled and permission removed.", () => rpc("adapter.disable", { adapter: "facebook" }));
  }

  async function enableX() {
    await act("X enabled. Open your X timeline or composer.", async () => {
      if (!await chrome.permissions.request({ origins: X_ORIGINS })) throw Error("Permission was not granted.");
      await rpc("adapter.enable", { adapter: "x" });
    });
  }

  async function saveEndpoints() {
    await act("Settings saved.", () =>
      rpc("settings.update", {
        patch: {
          network: form.network,
          rpcUrls: parseLines(rpcText),
          indexerUrl: form.indexerUrl ?? "",
          sponsorUrls: parseLines(sponsorText),
          payment: form.payment,
          autoLockMinutes: Number(form.autoLockMinutes ?? 15),
        },
      }),
    );
  }

  if (!view || !adapters || !vault) return <div className="options">{error ? <div className="error">{error}</div> : "Loading…"}</div>;
  // Device-only vaults cannot self-pay: the device key holds no KOIN/Mana and cannot sign as the account.
  const deviceOnly = vault.mode === "device";

  return (
    <div className="options">
      {!adaptersOnly && <h1>Open<span className="options-brand-accent">Social</span></h1>}
      <p className="muted">
        Version {APP_VERSION} · network <strong>{view.resolved.network}</strong> · {view.resolved.deployed ? "contracts deployed" : view.resolved.deploymentMessage}
      </p>
      {message && <div className="notice">{message}</div>}
      {error && <div className="error">{error}</div>}

      <section className="card">
        <h2>Facebook adapter</h2>
        <p className="muted">
          Adds a clearly labeled "Also publish to Open Social Protocol" control to the Facebook composer. It reads your composer text when you press Post with cross-posting checked. The Open Social copy waits for Facebook’s published post link; Facebook keeps its own audience setting. Requires access to {FACEBOOK_ORIGINS.join(" and ")}.
        </p>
        <p>
          Status: {adapters.facebook.registered ? <span className="pill good">enabled</span> : adapters.facebook.granted ? <span className="pill warn">permission granted, not active</span> : <span className="pill">off</span>}
        </p>
        {adapters.facebook.attachmentWarning && <p className="notice">{adapters.facebook.attachmentWarning}</p>}
        <div className="row">
          {adapters.facebook.registered ? (
            <button className="danger" onClick={disableFacebook}>
              Disable and remove site access
            </button>
          ) : (
            <button className="primary" onClick={enableFacebook}>
              Enable (asks for site access)
            </button>
          )}
        </div>
        <label className="row" style={{ marginTop: 12 }}>
          <input type="checkbox" style={{ width: "auto" }} checked={form.facebookAutoCheck !== false}
            onChange={e => act("Cross-posting default updated.", () => rpc("settings.update", { patch: { facebookAutoCheck: e.target.checked } }))} />
          <span>Automatically check “Also publish to Open Social” on new Facebook posts</span>
        </label>
        <label className="row" style={{ marginTop: 12 }}>
          <input type="checkbox" style={{ width: "auto" }} checked={form.facebookAttribution !== false}
            onChange={e => act(e.target.checked ? "Open Social link enabled." : "Open Social link disabled.", () => rpc("settings.update", { patch: { facebookAttribution: e.target.checked } }))} />
          <span>Add “Join Me On Open Social: ” and my profile link when I click Post</span>
        </label>
        <label className="row" style={{ marginTop: 12 }}>
          <input
            type="checkbox"
            style={{ width: "auto" }}
            disabled={!adapters.facebook.registered}
            checked={adapters.feedInsertion}
            onChange={(e) => act(e.target.checked ? "Labeled feed cards enabled." : "Labeled feed cards disabled.", () => rpc("settings.update", { patch: { feedInsertion: e.target.checked } }))}
          />
          <span>Show Open Social post cards in the Facebook feed: latest five first, then more as you scroll</span>
        </label>
        <label style={{ marginTop: 12 }}>
          <span className="lbl">Posts to include in Facebook</span>
          <select disabled={!adapters.feedInsertion} value={form.feedScope ?? "all"} onChange={(e) => act("Facebook feed updated.", () => rpc("settings.update", { patch: { feedScope: e.target.value } }))}>
            <option value="all">Everyone and friends</option>
            <option value="public">Everyone</option>
            <option value="friends">Friends</option>
          </select>
        </label>
        <p className="muted">Unlock the browser connection to cross-post or interact with feed cards. Cards automatically follow Facebook’s light or dark appearance.</p>
      </section>

      <section className="card">
        <h2>X integration</h2>
        <p className="muted">Cross-post from the X composer and show Open Social posts in your Home timeline, with heart appreciation, polls, comments and media. Uses the same browser authorization as Facebook.</p>
        <p>Status: {adapters.x?.registered ? "enabled" : adapters.x?.granted ? "permission granted, not active" : "off"}</p>
        {adapters.x?.attachmentWarning && <p className="notice">{adapters.x.attachmentWarning}</p>}
        <div className="row">{adapters.x?.registered ? <button className="danger" onClick={() => act("X disabled and site access removed.", () => rpc("adapter.disable", { adapter: "x" }))}>Disable X and remove site access</button>
          : <button className="primary" onClick={enableX}>Enable X (asks for site access)</button>}</div>
        <label className="row" style={{ marginTop: 12 }}><input type="checkbox" style={{ width: "auto" }} checked={form.xAutoCheck !== false}
          onChange={e => act("X cross-posting default updated.", () => rpc("settings.update", { patch: { xAutoCheck: e.target.checked } }))} />
          <span>Automatically check “Also publish to Open Social” on new X posts</span></label>
        <label className="row" style={{ marginTop: 12 }}><input type="checkbox" style={{ width: "auto" }} checked={form.xAttribution !== false}
          onChange={e => act("X profile invitation updated.", () => rpc("settings.update", { patch: { xAttribution: e.target.checked } }))} />
          <span>Add “Join Me On Open Social: ” and my profile link when I post on X</span></label>
        <label className="row" style={{ marginTop: 12 }}><input type="checkbox" style={{ width: "auto" }} disabled={!adapters.x?.registered} checked={form.xFeedInsertion === true}
          onChange={e => act("X feed updated.", () => rpc("settings.update", { patch: { xFeedInsertion: e.target.checked } }))} />
          <span>Show Open Social post cards in the X Home timeline</span></label>
        <label><span className="lbl">Posts to include in X</span><select disabled={!adapters.x?.registered || !form.xFeedInsertion} value={form.xFeedScope ?? "all"} onChange={e => act("X feed updated.", () => rpc("settings.update", { patch: { xFeedScope: e.target.value } }))}>
          <option value="all">Everyone and friends</option><option value="public">Everyone</option><option value="friends">Friends</option>
        </select></label>
        <p className="muted">Cross-posting is checked by default; you can uncheck it on each post. The Open Social copy includes your text and published X link after X confirms posting. Choose Public or Friends independently of X’s audience. Native X attachments stay on X. Unlock the browser connection to cross-post or interact; cards follow X’s appearance.</p>
      </section>

      {!adaptersOnly && <>
      <section className="card">
        <h2>Endpoints</h2>
        <label>
          <span className="lbl">Network</span>
          <select value={form.network ?? ""} onChange={(e) => setForm({ ...form, network: e.target.value })}>
            {view.networks.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="lbl">RPC endpoints (one per line; empty = deployment defaults: {view.resolved.rpcUrls.join(", ") || "none"})</span>
          <textarea value={rpcText} onChange={(e) => setRpcText(e.target.value)} />
        </label>
        <label>
          <span className="lbl">Indexer URL (empty = deployment default: {view.resolved.indexerUrl || "none"})</span>
          <input type="url" value={form.indexerUrl ?? ""} onChange={(e) => setForm({ ...form, indexerUrl: e.target.value })} placeholder="https://indexer.example.org" />
        </label>
        <label>
          <span className="lbl">Sponsors (one per line; empty = deployment defaults: {view.resolved.sponsorUrls.join(", ") || "none"})</span>
          <textarea value={sponsorText} onChange={(e) => setSponsorText(e.target.value)} />
        </label>
        <label>
          <span className="lbl">Payment</span>
          <select value={form.payment ?? "sponsor-then-self"} onChange={(e) => setForm({ ...form, payment: e.target.value as Settings["payment"] })}>
            <option value="sponsor-then-self">{deviceOnly ? "Sponsored (this browser cannot pay itself)" : "Sponsored when possible, otherwise pay myself"}</option>
            <option value="self-only" disabled={deviceOnly}>
              Always pay myself{deviceOnly ? " (needs the identity seed in this browser)" : ""}
            </option>
            <option value="sponsor-only">Sponsored only (fail otherwise)</option>
          </select>
        </label>
        {deviceOnly && (
          <p className="muted">
            This browser holds only a device key, which cannot pay for transactions itself: publications go through a sponsor.
            {view.resolved.sponsorUrls.length === 0 && <strong> No sponsor is configured; add one above to publish without paying from your own account.</strong>}
          </p>
        )}
        <label>
          <span className="lbl">Auto-lock after minutes of inactivity (0 = never)</span>
          <input type="number" min={0} max={1440} value={form.autoLockMinutes ?? 15} onChange={(e) => setForm({ ...form, autoLockMinutes: Number(e.target.value) })} />
        </label>
        <button className="primary" onClick={saveEndpoints}>
          Save
        </button>
      </section>

      <section className="card">
        <h2>Account</h2>
        <p className="muted">
          {vault.status === "empty" ? "No account in this browser." : `Account ${vault.account} · vault ${vault.status} · ${vault.mode === "device" ? "device key only (identity seed not stored here)" : "identity seed stored here"}`}
          {vault.device && ` · device ${vault.device.address} until ${new Date(Number(vault.device.expiresAt)).toLocaleDateString()}`}
        </p>
        <div className="row">
          <button onClick={() => act("Locked.", () => rpc("vault.lock"))} disabled={vault.status !== "unlocked"}>
            Lock now
          </button>
        </div>
        <label style={{ marginTop: 12 }}>
          <span className="lbl">Passphrase (for export / removal)</span>
          <input type="password" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} autoComplete="current-password" />
        </label>
        <div className="row">
          <button
            disabled={vault.status === "empty" || passphrase.length === 0}
            onClick={() =>
              act("Identity exported below. Store it safely; it is the whole account.", async () => {
                const { identity } = await rpc<{ identity: string }>("vault.export", { passphrase });
                setExported(identity);
              })
            }
          >
            Export identity file
          </button>
          <button
            className="danger"
            disabled={vault.status === "empty" || passphrase.length === 0}
            onClick={() => {
              if (confirm("Remove the account from this browser? Only the identity file can restore it.")) void act("Account removed from this browser.", () => rpc("vault.destroy", { passphrase }));
            }}
          >
            Remove account from this browser
          </button>
        </div>
        {exported && (
          <div style={{ marginTop: 8 }}>
            <textarea readOnly value={exported} />
            <a download={`osp-identity-${vault.account}.json`} href={`data:application/json;charset=utf-8,${encodeURIComponent(exported)}`}>
              Download identity file
            </a>
          </div>
        )}
      </section>

      <section className="card">
        <h2>About and security model</h2>
        <ul className="muted">
          <li>Keys stay in the extension. Facebook receives only post identifiers; friends-only text is displayed in protected extension frames. The adapter can prepare a composer draft, finish it with a published Facebook link, or request feed identifiers.</li>
          <li>Facebook signing and decryption stay in the service worker. The standalone panel has its own encrypted full-account vault and talks directly to the protocol; it never gives keys to Facebook.</li>
          <li>By default this browser holds a 30-day device key with publish / react / comment / relationships capabilities, plus the reading key. The identity seed is not kept unless you chose so.</li>
          <li>Choose Public or Friends in the composer, then click Post to publish. Public posts can be read by anyone; copies already received cannot be taken back.</li>
          <li>Retries reuse the same idempotency key; unknown outcomes are looked up on chain before anything is re-sent.</li>
          <li>No telemetry.</li>
        </ul>
      </section>
      </>}
    </div>
  );
}
