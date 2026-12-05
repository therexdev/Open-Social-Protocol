import { appPath } from "../../util/appPath";
import {AppearanceSettings} from "./AppearanceSettings";
import { MobileSettings } from "./MobileSettings";
import { TippingSettings } from "../tipping/TippingSettings";
import { ProfileSettings } from "../profile/ProfileSettings";
import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useServices } from "../../api/services";
import { Button, Card, ConfirmDialog, Details, Field, Notice } from "../../components/ui";
import { APP_VERSION, DEPLOYMENT_REGISTRY, DOCS, knownNetworks, presetRpc, ENV } from "../../config";
import { parseList, useSettings, type PaymentPreference } from "../../stores/settings";
import { downloadText } from "../../util/download";
import { errorMessage } from "../../util/format";
import { useVault } from "../../vault/context";
import { Devices } from "./Devices";
import { RecoveryContacts } from "./RecoveryContacts";
import { Icon, type IconName } from "../../components/Icon";
import { clearMusicCache } from "../music/musicCache";
import { LocalPassphraseSetup } from "../accounts/LocalPassphraseSetup";

function GestureSettings() {
  const hand = useSettings(state => state.postActionHand ?? "right");
  const update = useSettings(state => state.update);
  return <Card title="Post action menu">
    <p>Hold a post to bring its actions into reach, above and away from your thumb.</p>
    <div className="post-hand-choice"><span className={hand === "right" ? "selected" : ""}>Right hand</span>
      <button type="button" role="switch" className="post-hand-switch" aria-label="Left-hand post menu" aria-checked={hand === "left"}
        onClick={() => update({ postActionHand: hand === "right" ? "left" : "right" })}><span/></button>
      <span className={hand === "left" ? "selected" : ""}>Left hand</span>
    </div>
    <p className="hint">{hand === "left" ? "Actions open from the right up to the top." : "Actions open from the left up to the top."} This preference is saved on this device.</p>
  </Card>;
}

function MusicCacheSection() {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  return <Card title="Downloaded music">
    <p>Keep up to 64 MiB on this device for faster repeat playback. Private music stays encrypted. Older downloads are removed automatically.</p>
    <Button busy={busy} onClick={() => {
      setBusy(true);
      void clearMusicCache().then(() => setMessage("Downloaded music cleared. Songs will download again when played."))
        .catch(() => setMessage("Could not clear downloaded music. Please try again."))
        .finally(() => setBusy(false));
    }}>Clear downloaded music</Button>
    {message && <p role="status">{message}</p>}
  </Card>;
}

function EndpointsSection() {
  const settings = useSettings();
  const { resolved } = useServices();
  const [rpc, setRpc] = useState(settings.rpcUrls.join("\n"));
  const [indexer, setIndexer] = useState(settings.indexerUrl);
  const [sponsors, setSponsors] = useState(settings.sponsorUrls.join("\n"));
  const [gateways, setGateways] = useState((settings.ipfsGateways ?? []).join("\n"));
  const networks = knownNetworks();
  const save = () => {
    settings.update({ rpcUrls: parseList(rpc), indexerUrl: indexer.trim(), sponsorUrls: parseList(sponsors), ipfsGateways: parseList(gateways) });
  };
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <Field label="Network" hint={resolved.deployed ? `Contracts deployed (chain ${resolved.chainId ?? ""}).` : (resolved.deploymentMessage ?? "")}>
        {(id) => (
          <select id={id} value={settings.network} onChange={(e) => settings.update({ network: e.target.value })}>
            {networks.map((n) => (
              <option key={n} value={n}>
                {n}
                {DEPLOYMENT_REGISTRY.deployments[n] ? "" : " (not deployed)"}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="RPC endpoints (one per line, tried in order)" hint={`Default: ${presetRpc(settings.network).join(", ") || "none"}`}>
        {(id) => <textarea id={id} value={rpc} onChange={(e) => setRpc(e.target.value)} rows={2} spellCheck={false} placeholder={presetRpc(settings.network).join("\n")} />}
      </Field>
      <Field label="Indexer URL" hint={`Default: ${ENV.indexerUrl || resolved.deployment?.indexers?.[0] || "none configured"}`}>
        {(id) => <input id={id} type="url" value={indexer} onChange={(e) => setIndexer(e.target.value)} placeholder="https://indexer.example.org" />}
      </Field>
      <Field label="Sponsors (one per line, tried in order)" hint={`Default: ${(ENV.sponsorUrls.length > 0 ? ENV.sponsorUrls : (resolved.deployment?.sponsors ?? [])).join(", ") || "none"}`}>
        {(id) => <textarea id={id} value={sponsors} onChange={(e) => setSponsors(e.target.value)} rows={2} spellCheck={false} placeholder="https://sponsor.example.org" />}
      </Field>
      <Field label="Who pays for network actions" hint="Sponsors pay the network fee for you within their policy; otherwise your own account pays.">
        {(id) => (
          <select id={id} value={settings.payment} onChange={(e) => settings.update({ payment: e.target.value as PaymentPreference })}>
            <option value="sponsor-then-self">Sponsors first, then my own account</option>
            <option value="sponsor-only">Sponsors only (never pay myself)</option>
            <option value="self-only">Always pay from my own account</option>
          </select>
        )}
      </Field>
      <Field label="Legacy IPFS gateways (one per line)" hint="Optional. Defaults to ipfs.io, then dweb.link. These read older IPFS photos; changing gateways does not change posts or their privacy.">{id => <textarea id={id} rows={2} value={gateways} onChange={e => setGateways(e.target.value)} placeholder="https://your-gateway.example"/>}</Field>
      <div className="row">
        <Button type="submit" variant="primary">
          Save endpoints
        </Button>
        <Button
          variant="ghost"
          onClick={() => {
            settings.reset();
            setRpc("");
            setIndexer("");
            setSponsors("");
          }}
        >
          Reset to defaults
        </Button>
      </div>
    </form>
  );
}

function IdentitySection() {
  const vault = useVault();
  const settings = useSettings();
  const [error, setError] = useState<string | undefined>();
  const [passphrase, setPassphrase] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmForget, setConfirmForget] = useState(false);
  const [exported, setExported] = useState(false);
  const [keysForgotten, setKeysForgotten] = useState(false);
  const cachedKeys = vault.session?.keys.size ?? 0;

  const exportIdentity = () => {
    try {
      const json = vault.exportFile();
      downloadText(`open-social-identity-${vault.account?.slice(0, 8) ?? "account"}.json`, json);
      setExported(true);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const enroll = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await vault.enrollPasskey(passphrase);
      setPassphrase("");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <p>
        Account <span className="mono">{vault.account}</span>
      </p>
      <p>
        Your identity file contains the secret that controls this account and decrypts your friends-only posts. Store it somewhere safe and private; anyone
        with it can act as you. It works independently of linked online sign-in, on another device or in another client.
      </p>
      <p className="hint">Private message history and messaging keys stay on this browser. They are not included in your identity file.</p>
      <p><Link className="btn" to="/linked-accounts">Linked accounts · Google, email & recovery</Link></p>
      <LocalPassphraseSetup />
      <div className="row">
        <Button variant="primary" onClick={exportIdentity} disabled={vault.status !== "unlocked"}>
          Export identity file
        </Button>
        <Button onClick={() => vault.lock()} disabled={vault.status !== "unlocked"}>
          Lock now
        </Button>
      </div>
      {exported && <Notice kind="success">Saved. Keep the file private.</Notice>}
      <div className="stack">
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={vault.rememberedUntil !== undefined}
            disabled={busy || !vault.rememberAvailable || vault.status !== "unlocked"}
            onChange={(e) => {
              if (!e.target.checked) { vault.forgetRememberedDevice(); return; }
              setBusy(true);
              setError(undefined);
              void vault.rememberDevice().catch((e) => setError(errorMessage(e))).finally(() => setBusy(false));
            }}
          />
          Remember this device for 30 days
        </label>
        <p className="hint">Use only on your personal device. Anyone using this browser can access your account, private content and wallet without your passphrase. Lock now ends remembered sign-in.</p>
        {vault.rememberedUntil !== undefined && <p className="hint">Remembered until {new Date(vault.rememberedUntil).toLocaleString()}. Inactivity auto-lock is paused until then, including after reopening this browser.</p>}
        {!vault.rememberAvailable && <p className="hint">Remembered sign-in is unavailable in this browser. You can still adjust auto-lock below.</p>}
      </div>
      <Field label="Auto-lock after (minutes of inactivity, 0 = never)">
        {(id) => (
          <input
            id={id}
            type="number"
            min={0}
            max={720}
            disabled={vault.rememberedUntil !== undefined}
            value={settings.autoLockMinutes}
            onChange={(e) => {
              const minutes = Math.max(0, Number(e.target.value) || 0);
              settings.update({ autoLockMinutes: minutes });
              vault.setAutoLockMs(minutes * 60_000);
            }}
          />
        )}
      </Field>
      <p className="hint">Music uploads temporarily pause inactivity auto-lock while making progress. Normal auto-lock resumes when you pause, finish or leave the upload page. Lock now always stops signing.</p>
      {!vault.hostedUnlock && <Details summary="Passkey unlock">
        {vault.passkeyAvailable ? (
          vault.passkeyEnrolled ? (
            <div className="stack">
              <p>A passkey can unlock this account on this device. Your passphrase still works.</p>
              <Button onClick={() => void vault.removePasskey()}>Remove passkey</Button>
            </div>
          ) : (
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                void enroll();
              }}
            >
              <p>Unlock with your device's biometrics or PIN instead of typing the passphrase. Requires a passkey with the PRF extension.</p>
              <Field label="Confirm your passphrase">{(id) => <input id={id} type="password" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} autoComplete="current-password" />}</Field>
              <Button type="submit" busy={busy} disabled={passphrase.length === 0}>
                Set up passkey
              </Button>
            </form>
          )
        ) : (
          <p className="muted">Passkeys with the PRF extension are not available in this browser; the passphrase is used.</p>
        )}
      </Details>}
      {error && <Notice kind="error">{error}</Notice>}
      <Details summary="Cached reading keys">
        <p>
          Keys for friends-only posts are cached on this device ({cachedKeys} cached), encrypted under your account. Forgetting them is safe: they are
          fetched again from the network history when needed. Do this if posts stopped opening after switching indexers.
        </p>
        <Button
          onClick={() => {
            void vault.session?.keys.clear().then(() => setKeysForgotten(true));
          }}
          disabled={!vault.session}
        >
          Forget cached reading keys
        </Button>
        {keysForgotten && <Notice kind="success">Cached keys were forgotten.</Notice>}
      </Details>
      <Details summary="Remove this account from this device">
        <p>Removes the encrypted vault, cached keys, and private message history from this browser. Your identity file can restore your account, but cannot restore these messages.</p>
        <Button variant="danger" onClick={() => setConfirmForget(true)}>
          Remove from this device
        </Button>
        <ConfirmDialog open={confirmForget} title="Remove the account from this device?" confirmLabel="Remove" danger onCancel={() => setConfirmForget(false)} onConfirm={() => void vault.destroy().then(() => setConfirmForget(false))}>
          <p>Make sure you exported the identity file first. This cannot be undone.</p>
        </ConfirmDialog>
      </Details>
    </div>
  );
}

function AboutSection() {
  const { resolved } = useServices();
  return (
    <div className="stack">
      <p>
        Open Social is a protocol, not a service. This web client ({APP_VERSION}) is one of several interchangeable frontends; nothing here is required to use
        your account.
      </p>
      <ul>
        <li>
          <strong>Network:</strong> {resolved.network}. Account and social actions are recorded on Koinos. Current website text and media uploads are stored off-chain; supported private content is encrypted on this device.
        </li>
        <li>
          <strong>Indexer</strong> ({resolved.indexerUrl || "none"}): a read cache rebuilt from public chain history. Anyone can run one (`apps/indexer`) and you can
          point this client at it above.
        </li>
        <li>
          <strong>Sponsors</strong> ({resolved.sponsorUrls.join(", ") || "none"}): pay network fees on your behalf within a published policy. If they refuse or
          disappear you can pay yourself or pick another (`apps/sponsor`).
        </li>
        <li>
          <strong>Client:</strong> replace this app with any conforming client, for example the browser extension, by importing your identity file.
        </li>
        <li>
          <strong>RPC:</strong> any Koinos node for the selected network works.
        </li>
      </ul>
      <p>
        Source and documentation: <a href={DOCS.repository}>{DOCS.repository}</a>. Read our <a href={appPath("privacy/")} target="_blank" rel="noopener noreferrer" aria-label="Privacy Policy (opens in a new tab)">Privacy Policy</a> for details about account data, browser storage, and service records.
      </p>
    </div>
  );
}

export function SettingsPage() {
  const account = useVault((s) => s.account);
  const status = useVault((s) => s.status);
  const { resolved } = useServices();
  const location = useLocation();
  const requestedSection = new URLSearchParams(location.search).get("section");
  const allowedSections = ["account", "appearance", "mobile", "tipping", "connections", "devices", "network", "about"];
  const [section, setSection] = useState(requestedSection && allowedSections.includes(requestedSection) ? requestedSection : new URLSearchParams(location.search).has("tipping") ? "tipping" : "account");
  useEffect(() => { if (requestedSection && allowedSections.includes(requestedSection)) setSection(requestedSection); else if (new URLSearchParams(location.search).has("tipping")) setSection("tipping"); }, [location.search]);
  const sections: { value: string; label: string; icon: IconName; detail: string }[] = [
    { value: "account", label: "Account & security", icon: "profile", detail: "Your identity, backups, and account protection." },
    { value: "appearance", label: "Appearance & gestures", icon: "spark", detail: "Make the controls comfortable for the way you use Open Social." },
    { value: "mobile", label: "Notifications & mobile", icon: "bell", detail: "Chat and activity alerts on this device, plus touch feedback." },
    { value: "tipping", label: "Tipping", icon: "heart", detail: "Show your appreciation for others’ content with OSAT." },
    { value: "connections", label: "Privacy & connections", icon: "lock", detail: "Manage your friends, private conversations, and blocked accounts." },
    { value: "devices", label: "Devices & recovery", icon: "shield", detail: "Connected devices and people you trust." },
    { value: "network", label: "Network & endpoints", icon: "globe", detail: "Choose the services that connect you to the protocol." },
    { value: "about", label: "About Open Social", icon: "info", detail: "An open protocol. A social experience that belongs to you." },
  ];
  return (
    <div className="page settings-page">
      <div className="page-header"><div><h1>Settings</h1><p className="page-subtitle">Make this space your own.</p></div></div>
      <div className="settings-layout"><nav className="settings-nav" aria-label="Settings categories">{sections.map(item => <button key={item.value} className={`nav-item${section === item.value ? " active" : ""}`} aria-current={section === item.value ? "page" : undefined} onClick={() => setSection(item.value)}><Icon name={item.icon} size={20}/>{item.label}</button>)}</nav><div className="settings-content"><p className="settings-description">{sections.find(item => item.value === section)?.detail}</p>
      <section hidden={section !== "appearance"} aria-label="Appearance and gesture settings"><div className="stack"><AppearanceSettings/><GestureSettings/></div></section>
      <section hidden={section !== "mobile"} aria-label="Mobile settings"><MobileSettings/></section>
      <section hidden={section !== "tipping"} aria-label="Tipping settings"><TippingSettings/></section>
      <section hidden={section !== "network"} aria-label="Network settings">
      <Card title="Network and endpoints">
        <EndpointsSection />
      </Card>
      <MusicCacheSection />
      </section><section hidden={section !== "account"} aria-label="Account settings">
      {account && status === "unlocked" && <ProfileSettings key={account} account={account}/>}
      <Card title="Your account">
        {status === "unlocked" ? (
          <IdentitySection />
        ) : status === "locked" ? (
          <p>
            Unlock your account to export it or change its protection. <Link to="/welcome" state={{ from: "/settings" }}>Go to unlock</Link>
          </p>
        ) : (
          <p>
            No account on this device. <Link to="/welcome">Create or import one</Link>.
          </p>
        )}
      </Card>
      </section><section hidden={section !== "connections"} aria-label="Privacy settings"><Card title="Privacy & connections"><Link className="setting-link" to="/friends"><Icon name="people"/><span><strong>Friends & blocked accounts</strong><small>Choose who you connect with and share private posts with.</small></span><Icon name="arrow" size={18}/></Link><Link className="setting-link" to="/chats"><Icon name="message"/><span><strong>Private messaging</strong><small>Automatic connections, message history, and messaging browsers.</small></span><Icon name="arrow" size={18}/></Link><p className="hint">Choose Public or Friends each time you post. Public posts can be read by anyone; friends-only posts are encrypted.</p></Card></section><section hidden={section !== "devices"} aria-label="Device settings" className="stack">
      {account && status === "unlocked" && resolved.deployed && (
        <>
          <Card title="Recovery contacts">
            <RecoveryContacts account={account} />
          </Card>
          <Card title="Devices">
            <Devices account={account} />
          </Card>
        </>
      )}
      {account && status === "unlocked" && !resolved.deployed && (
        <Card title="Recovery contacts and devices">
          <p className="muted">Available once the protocol contracts are deployed on {resolved.network}.</p>
        </Card>
      )}
      {status !== "unlocked" && <Card><p>Unlock your account to manage devices and recovery contacts.</p><Link className="btn" to="/welcome" state={{ from: "/settings" }}>Go to unlock</Link></Card>}
      </section><section hidden={section !== "about"} aria-label="About settings">
      <Card title="About and decentralization">
        <AboutSection />
      </Card>
      </section></div></div>
    </div>
  );
}
