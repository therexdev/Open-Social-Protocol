import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Button, Card, Field, Notice, Spinner } from "../../../web/src/components/ui";
import { useVault } from "../../../web/src/vault/context";
import { useProfileName } from "../../../web/src/features/profile/useProfileName";
import type { VaultStatusView } from "../shared/protocol";
import { rpc } from "../shared/rpc";
import { OptionsApp } from "../options/App";
import { DeviceAuth } from "./DeviceAuth";
import { Unlock } from "./Onboarding";
import { usePanel } from "./store";
import { UnfinishedPosts } from "./UnfinishedPosts";
import { Composer } from "./Composer";

export function useFacebookAccount() {
  const { status, error, refreshStatus, loadQueue } = usePanel();
  useEffect(() => {
    void refreshStatus(); void loadQueue();
    const refresh = (changes: Record<string, unknown>, area: string) => {
      if (area === "session" && "osp.session" in changes || area === "local" && "osp.vault" in changes) void refreshStatus();
      if (area === "local" && "osp.crossposts" in changes) void loadQueue();
    };
    chrome.storage.onChanged.addListener(refresh);
    const timer = setInterval(() => void refreshStatus(), 30_000);
    return () => { clearInterval(timer); chrome.storage.onChanged.removeListener(refresh); };
  }, [refreshStatus, loadQueue]);
  return { status, error, refreshStatus };
}

/** The existing restricted worker account is for host-site integration only. */
export function FacebookSettings() {
  const { status, error, refreshStatus } = useFacebookAccount();
  const native = useVault(), [passphrase, setPassphrase] = useState("");
  const [busy, setBusy] = useState(false), [failure, setFailure] = useState("");
  const [reconnected, setReconnected] = useState(false);
  const name = useProfileName(status?.account || "");
  if (!status) return error ? <Notice kind="error">{error}</Notice> : <Spinner label="Opening browser connections"/>;
  const mismatch = native.account && status.account && native.account !== status.account;
  const authorize = native.status === "unlocked" && !mismatch ? () => native.exportFile() : undefined;
  const expired = status.device && Number(status.device.expiresAt) <= Date.now();
  return <div className="page"><h1>Browser connections</h1>
    <Card><p>Connect once to interact with Open Social posts inside Facebook and X, and cross-post from either composer. This uses a separate, restricted browser authorization.</p>
      {status.account && <p>Connected account: <strong>{name}</strong></p>}
      {mismatch && <Notice kind="warning">The site integration is connected to a different account from the one open in this panel. Facebook and X actions use {name}. Existing authorization has been preserved.</Notice>}
      {reconnected && !status.deviceAuthorized && <Notice kind="success">Your browser connection is ready. Authorize this browser below using your new connection passphrase.</Notice>}
      {status.status === "empty" ? native.status === "unlocked" ? <form className="stack" onSubmit={e => { e.preventDefault(); setBusy(true); setFailure("");
        void rpc("vault.import", { identity: native.exportFile(), passphrase }).then(() => { setPassphrase(""); return refreshStatus(); }).catch(e => setFailure(e.message)).finally(() => setBusy(false)); }}>
        <Field label="Passphrase for the browser connection (at least 8 characters)">{id=><input id={id} type="password" autoComplete="new-password" value={passphrase} onChange={e=>setPassphrase(e.target.value)}/>}</Field>
        <Button type="submit" variant="primary" busy={busy} disabled={passphrase.length<8}>Connect this account</Button>
      </form> : <Link className="btn btn-primary" to="/welcome">Sign in to connect your account</Link>
      : status.status === "locked" ? <div className="legacy-tools"><Unlock/></div>
      : !status.deviceAuthorized || expired ? <div className="legacy-tools"><DeviceAuth identity={authorize}/></div>
      : <div className="row"><span className="hint">Site interactions are unlocked.</span><Button onClick={()=>void rpc("vault.lock").then(refreshStatus)}>Lock site connection</Button></div>}
      {status.status === "unlocked" && status.deviceAuthorized && !expired && authorize && <details className="legacy-tools"><summary>Renew site authorization</summary><DeviceAuth identity={authorize}/></details>}
      {(failure || error) && <Notice kind="error">{failure || error}</Notice>}
      {status.account && (authorize ? <ReconnectConnection key={status.account} name={name} identity={authorize} onReconnected={async () => {
        setFailure(""); setReconnected(true); usePanel.getState().clearError(); await refreshStatus();
      }}/>
        : !mismatch && <p className="hint">Cannot unlock this connection? <Link to="/welcome" state={{from:"/connections"}}>Unlock or restore your full account</Link>, then return here and choose Reconnect existing account.</p>)}
    </Card>
    <div className="legacy-tools"><OptionsApp adaptersOnly/></div>
  </div>;
}

function ReconnectConnection({ name, identity, onReconnected }: { name: string; identity: () => string; onReconnected: () => Promise<void> }) {
  const [passphrase, setPassphrase] = useState("");
  const [confirm, setConfirm] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return <details open={open} onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>Reconnect existing account</summary>
    {open && <form className="stack" onSubmit={async e => {
      e.preventDefault();
      if (busy) return;
      if (passphrase !== confirm) { setError("The passphrases do not match."); return; }
      setBusy(true); setError("");
      try {
        await rpc("vault.reconnect", { identity: identity(), passphrase });
        setPassphrase(""); setConfirm(""); setOpen(false);
        await onReconnected();
      } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
      finally { setBusy(false); }
    }}>
      <p>Use your unlocked account <strong>{name}</strong> to replace this browser connection and choose a new connection passphrase. You do not need the old connection passphrase.</p>
      <p className="hint">Your account, posts, messages and saved drafts stay in place. You will authorize a new browser device next. The previous device authorization remains until it expires or you revoke it in Account &amp; settings → Devices.</p>
      <Field label="New browser connection passphrase (at least 8 characters)">{id => <input id={id} type="password" autoComplete="new-password" minLength={8} required disabled={busy} value={passphrase} onChange={e => setPassphrase(e.target.value)}/>}</Field>
      <Field label="Repeat new browser connection passphrase">{id => <input id={id} type="password" autoComplete="new-password" required disabled={busy} value={confirm} onChange={e => setConfirm(e.target.value)}/>}</Field>
      {error && <Notice kind="error">{error}</Notice>}
      <Button type="submit" variant="primary" busy={busy} disabled={passphrase.length < 8 || !confirm}>Reconnect this account</Button>
    </form>}
  </details>;
}

export function FacebookDrafts() {
  const { status } = useFacebookAccount(), { queue, prefill } = usePanel();
  if (!queue.some(q => q.record.koinosStatus !== "ok")) return null;
  return <details className="card legacy-tools"><summary>Unfinished browser posts</summary>
    {status?.status !== "unlocked" ? <p><Link to="/connections">Unlock the browser connection</Link> to finish saved cross-posts.</p> : <>
      {prefill && <><Composer/><Button onClick={()=>usePanel.getState().setPrefill(undefined)}>Close saved draft</Button></>}
      <UnfinishedPosts/>
    </>}
  </details>;
}
