import { useCallback, useEffect, useState } from "react";
import { importIdentity } from "@osp/sdk";
import { Link } from "react-router-dom";
import { identityExport, signedAccountRequest, type LinkedAccounts, type AccountLink } from "../../api/hostedAccounts";
import { Button, Card, ConfirmDialog, Field, Notice, Spinner } from "../../components/ui";
import { downloadText, readFileText } from "../../util/download";
import { errorMessage } from "../../util/format";
import { useVault, useVaultStore } from "../../vault/context";
import { HOSTED_CONSENT } from "./AccountAccessPage";
import { GoogleSignIn } from "./GoogleSignIn";
import { useAccountsConfig } from "./useAccountsConfig";

export function LinkedAccountsPage() {
  const account = useVault(state => state.account);
  return <LinkedAccountPanel key={account} />;
}

function LinkedAccountPanel() {
  const vault = useVault(), store = useVaultStore(), session = vault.session;
  const { config, loading, retry } = useAccountsConfig();
  const [linked, setLinked] = useState<LinkedAccounts>(), [busy, setBusy] = useState(false), [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(""), [message, setMessage] = useState(""), [consent, setConsent] = useState(false);
  const [email, setEmail] = useState(""), [password, setPassword] = useState(""), [confirm, setConfirm] = useState("");
  const [backupChecked, setBackupChecked] = useState(false), [remove, setRemove] = useState<AccountLink | "all">();
  const [localPassword, setLocalPassword] = useState(""), [localConfirm, setLocalConfirm] = useState("");
  const assertCurrent = useCallback(() => {
    if (!session || store.getState().session !== session) throw new Error("Your account was locked or changed. Unlock it again to continue.");
  }, [session, store]);
  const request = useCallback(<T,>(path: string, action: string, payload: object) => {
    assertCurrent();
    return signedAccountRequest<T>(path, action, payload, session!.identity, assertCurrent);
  }, [session, assertCurrent]);
  const refresh = useCallback(async () => {
    if (!session) return;
    setRefreshing(true);
    try {
      const data = await request<LinkedAccounts>("/links", "links", { account: session.identity.account });
      assertCurrent(); setLinked(data);
      if (data.links.length) await request("/sync", "sync", { identity: identityExport(session.identity) });
    } finally { setRefreshing(false); }
  }, [request, session, assertCurrent]);
  useEffect(() => { if (config?.enabled && session) void refresh().catch(e => setError(errorMessage(e))); }, [config, session, refresh]);
  const run = async (operation: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setError(""); setMessage("");
    try { await operation(); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };
  const exportBackup = () => {
    try { downloadText(`open-social-identity-${vault.account?.slice(0, 8)}.json`, vault.exportFile()); setMessage("Recovery file downloaded. Keep it private and separate from this device."); }
    catch (e) { setError(errorMessage(e)); }
  };
  const checkBackup = async (file: File) => {
    setBackupChecked(false); setError("");
    try {
      const imported = importIdentity(await readFileText(file));
      assertCurrent();
      if (imported.account !== session!.identity.account || imported.keyVersion !== session!.identity.keyVersion) throw new Error("This is not the current recovery file for this account. Download the latest file above and select that file.");
      setBackupChecked(true);
    } catch (e) { setError(errorMessage(e)); }
  };
  const removesLast = remove === "all" || linked?.links.length === 1;
  const needsLocalPassword = removesLast && vault.hostedUnlock;
  const unlink = () => run(async () => {
    if (!remove || !backupChecked || !session) throw new Error("Check your recovery file before unlinking.");
    if (needsLocalPassword) {
      if (localPassword.length < 8 || localPassword !== localConfirm) throw new Error("Choose matching local passphrases of at least 8 characters.");
      await vault.setLocalPassphrase(localPassword);
    }
    const result = await request<{ ok: boolean; links: AccountLink[]; hostedAccessRemoved: boolean }>("/unlink", "unlink", { account: session.identity.account, identityId: remove === "all" ? "all" : remove.id, backupConfirmed: true });
    assertCurrent();
    setLinked({ account: session.identity.account, links: result.links, discoverable: result.hostedAccessRemoved ? false : !!linked?.discoverable });
    setRemove(undefined); setLocalPassword(""); setLocalConfirm("");
    setMessage(result.hostedAccessRemoved ? "All online sign-in methods and active hosted recovery data were removed. Your wallet is unchanged. Use your local passphrase or recovery file from now on." : "Sign-in method removed. Your wallet and recovery file are unchanged.");
  });
  if (!session) return <div className="page narrow"><Notice><Link to="/welcome">Unlock your account</Link> to manage sign-in methods.</Notice></div>;
  return <div className="page narrow stack">
    <div><h1>Linked accounts</h1><p>Manage how you sign in to this same Open Social account and wallet.</p><p className="mono">{session.identity.account}</p></div>
    {error && <Notice kind="error">{error}</Notice>}{message && <Notice kind="success">{message}</Notice>}
    <Card title="Your independent recovery file">
      <p>Your recovery file works even if you lose access to Google or email. Anyone with this file can control your wallet and private content, so keep it somewhere safe.</p>
      <Button variant="primary" onClick={exportBackup}>Download recovery file</Button>
      <p className="hint">Private message history and messaging keys remain on their original browser.</p>
      <Field label="Check your saved recovery file" hint="Required before unlinking. This check runs on your device; the selected file is not uploaded.">{id => <input id={id} type="file" accept="application/json,.json" disabled={busy} onChange={e => { const file = e.target.files?.[0]; if (file) void checkBackup(file); else setBackupChecked(false); }} />}</Field>
      {backupChecked && <Notice kind="success">Recovery file verified for this account.</Notice>}
    </Card>
    {loading ? <Spinner label="Checking account service" /> : !config?.enabled ? <Card title="Online sign-in"><Notice>Google and email linking are not available right now. Your local account and recovery file continue to work.</Notice><Button onClick={retry}>Try again</Button></Card> : <>
      <Card title="Sign-in methods" actions={<Button disabled={busy || refreshing} onClick={() => void run(refresh)}>Refresh</Button>}>
        {refreshing && !linked && <Spinner label="Loading linked accounts" />}
        {linked && (linked.links.length ? <div className="stack">{linked.links.map(item => <div className="row" key={item.id}><div><strong>{item.provider === "google" ? "Google" : "Email and password"}</strong><p>{item.email}</p></div><Button disabled={busy || !backupChecked} onClick={() => setRemove(item)}>Unlink</Button></div>)}<Button variant="danger" disabled={busy || !backupChecked} onClick={() => setRemove("all")}>Unlink all and remove hosted recovery data</Button></div> : <p>No online sign-in methods are linked. Your recovery file and local unlock control access.</p>)}
        <p className="hint">To replace an email or Google account, link the new one first, confirm it, then unlink the old one. You do not need access to the old email when you have restored your recovery file.</p>
      </Card>
      <Card title="Link Google or email">
        <div className="stack"><p>{HOSTED_CONSENT}</p><label className="checkbox-row"><input type="checkbox" checked={consent} disabled={busy} onChange={e => setConsent(e.target.checked)} />I understand and want to link online sign-in to this wallet.</label>
        {config.googleClientId && (consent ? <GoogleSignIn clientId={config.googleClientId} disabled={busy} onCredential={async credential => {
          setBusy(true); setError(""); setMessage("");
          try { await request("/google/link", "link-google", { credential, identity: identityExport(session.identity) }); await refresh(); setMessage("Google linked. Sign in with this Google account to open the same wallet on another device."); }
          finally { setBusy(false); }
        }} /> : <p className="hint">Accept above to link Google.</p>)}
        {config.emailEnabled && <form className="stack" onSubmit={e => { e.preventDefault(); void run(async () => {
          if (!consent) throw new Error("Read and accept how online sign-in works first.");
          if (password !== confirm) throw new Error("The passwords do not match.");
          await request("/email/link", "link-email", { email: email.trim(), password, identity: identityExport(session.identity) });
          setPassword(""); setConfirm(""); setMessage("Check your email and follow the confirmation link to finish linking. Existing sign-in methods continue to work.");
        }); }}>
          <Field label="Email address to link">{id => <input id={id} type="email" autoComplete="email" value={email} required disabled={busy} onChange={e => setEmail(e.target.value)} />}</Field>
          <Field label="Online password" hint="At least 12 characters. This can be different from your local device passphrase.">{id => <input id={id} type="password" autoComplete="new-password" minLength={12} value={password} required disabled={busy} onChange={e => setPassword(e.target.value)} />}</Field>
          <Field label="Repeat online password">{id => <input id={id} type="password" autoComplete="new-password" value={confirm} required disabled={busy} onChange={e => setConfirm(e.target.value)} />}</Field>
          <Button variant="primary" type="submit" disabled={!consent} busy={busy}>Send email confirmation</Button>
        </form>}</div>
      </Card>
      {linked && linked.links.length > 0 && <Card title="Receive tokens by email">
        <label className="checkbox-row"><input type="checkbox" checked={linked.discoverable} disabled={busy} onChange={e => {
          const enabled = e.target.checked;
          void run(async () => { await request("/discovery", "discovery", { account: session.identity.account, enabled }); setLinked({ ...linked, discoverable: enabled }); });
        }} />Let people find my wallet using an exact linked email address</label>
        <p className="hint">Off by default. When enabled, signed-in senders who know your verified email can look up your wallet address. Your email is not added to your public profile. Turning this off or unlinking the email stops future lookups.</p>
      </Card>}
    </>}
    <Link to="/settings">Back to account settings</Link>
    <ConfirmDialog open={!!remove} title={removesLast ? "Remove online access?" : "Unlink sign-in method?"} confirmLabel={removesLast ? "Remove online access" : "Unlink"} danger busy={busy} onConfirm={() => void unlink()} onCancel={() => setRemove(undefined)}>
      <p>{removesLast ? "This removes all remaining linked sign-in methods, active hosted recovery data, and hosted sessions. Your wallet, public profile, and recovery file stay the same." : `Remove ${remove?.email ?? "this method"} from this wallet?`}</p>
      <p>Removing online access does not invalidate recovery files or keys already copied to another device. Your checked recovery file remains usable.</p>
      {needsLocalPassword && <div className="stack"><p>Choose a local passphrase so this device can still unlock after you remove the last online sign-in method.</p><Field label="Local passphrase">{id => <input id={id} type="password" autoComplete="new-password" minLength={8} value={localPassword} onChange={e => setLocalPassword(e.target.value)} disabled={busy} />}</Field><Field label="Repeat local passphrase">{id => <input id={id} type="password" autoComplete="new-password" value={localConfirm} onChange={e => setLocalConfirm(e.target.value)} disabled={busy} />}</Field></div>}
    </ConfirmDialog>
  </div>;
}
