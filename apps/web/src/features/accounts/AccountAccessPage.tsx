import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { hostedAccounts, identityExport, signedAccountRequest, validateHostedSession, type HostedSession } from "../../api/hostedAccounts";
import { Button, Card, Field, Notice, Spinner } from "../../components/ui";
import { errorMessage } from "../../util/format";
import { useVault, useVaultStore } from "../../vault/context";
import { GoogleSignIn } from "./GoogleSignIn";
import { XSignIn } from "./XSignIn";
import { FacebookSignIn } from "./FacebookSignIn";
import { SignInButton } from "./SignInButton";
import { MetaMaskSignIn } from "./MetaMaskSignIn";
import { useAccountsConfig } from "./useAccountsConfig";
import { PrivacyNotice } from "../../components/PrivacyNotice";

type Mode = "login" | "create" | "forgot" | "reset" | "verify";
export const HOSTED_CONSENT = "Online sign-in stores an encrypted copy of your account recovery data on Open Social’s server, including your wallet and private-content keys. The service can restore access after you sign in. Keep your own recovery file, too.";

export function AccountAccessPage() {
  const vault = useVault(), vaultStore = useVaultStore(), navigate = useNavigate(), location = useLocation();
  const alive = useRef(true), attempt = useRef(0);
  const [authScope, setAuthScope] = useState(0);
  useEffect(() => {
    alive.current = true;
    const unsubscribe = vaultStore.subscribe((state, before) => {
      if ((before.status === "unlocked" && state.status !== "unlocked") || (before.account && state.account !== before.account)) {
        attempt.current++; setAuthScope(value => value + 1);
      }
    });
    return () => { alive.current = false; attempt.current++; unsubscribe(); };
  }, [vaultStore]);
  const { config, loading, retry } = useAccountsConfig();
  const [link] = useState(() => {
    const query = new URLSearchParams(location.search);
    return { action: query.get("action"), token: query.get("token") ?? "" };
  });
  const [mode, setMode] = useState<Mode>(link.action === "reset-password" ? "reset" : link.action === "verify-email" ? "verify" : "login");
  const [email, setEmail] = useState(""), [password, setPassword] = useState(""), [confirm, setConfirm] = useState("");
  const [consent, setConsent] = useState(false), [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [message, setMessage] = useState("");
  // Remove emailed bearer tokens before loading external sign-in widgets or leaving this page.
  useEffect(() => { if (link.token) navigate("/account-access", { replace: true }); }, [link.token, navigate]);

  const assertAttempt = (ticket: number) => {
    if (!alive.current || ticket !== attempt.current) throw new Error("Sign-in was cancelled. Please try again.");
  };
  const finish = async (result: HostedSession, ticket: number, assertFlow?: () => void) => {
    const assertCurrent = () => { assertFlow?.(); assertAttempt(ticket); };
    assertCurrent();
    const json = validateHostedSession(result);
    const identity = await vault.openHosted(json, remember, assertCurrent);
    assertCurrent();
    if (identity.keyVersion > result.identity.keyVersion) {
      await signedAccountRequest("/sync", "sync", { identity: identityExport(identity) }, identity, assertCurrent);
    }
    assertCurrent();
    setPassword(""); setConfirm("");
    navigate("/welcome", { replace: true, ...(mode === "verify" && { state: { from: "/linked-accounts" } }) });
  };
  const run = async (operation: (ticket: number) => Promise<void>) => {
    if (busy) return;
    const ticket = ++attempt.current;
    setBusy(true); setError(""); setMessage("");
    try { await operation(ticket); } catch (e) { if (alive.current && ticket === attempt.current) setError(errorMessage(e)); } finally { if (alive.current) setBusy(false); }
  };
  const submit = () => run(async ticket => {
    if ((mode === "create" || mode === "reset") && password !== confirm) throw new Error("The passwords do not match.");
    if (mode === "create") {
      if (!consent) throw new Error("Read and accept how online sign-in works first.");
      const result = await hostedAccounts.signup(email.trim(), password);
      assertAttempt(ticket);
      setMessage(result.message || "Check your email to confirm your address and finish creating your account."); setPassword(""); setConfirm("");
    } else if (mode === "forgot") {
      const result = await hostedAccounts.forgot(email.trim());
      assertAttempt(ticket);
      setMessage(result.message || "If this email is linked, a password reset link is on its way.");
    } else if (mode === "reset") {
      if (!link.token) throw new Error("Open the password reset link from your email.");
      await finish(await hostedAccounts.reset(link.token, password), ticket);
    } else if (mode === "verify") {
      if (!link.token) throw new Error("Open the confirmation link from your email.");
      await finish(await hostedAccounts.verify(link.token, password), ticket);
    } else await finish(await hostedAccounts.login(email.trim(), password), ticket);
  });
  const switchMode = (next: Mode) => { attempt.current++; setMode(next); setPassword(""); setConfirm(""); setError(""); setMessage(""); };
  if (vault.status === "loading") return <Spinner label="Opening your saved account" />;
  return <div className="page narrow"><Card title={mode === "create" ? "Create your Open Social account" : mode === "forgot" ? "Reset your email password" : mode === "reset" ? "Choose a new password" : mode === "verify" ? "Confirm your email" : "Sign in to Open Social"}>
    <div className="stack">
      <PrivacyNotice />
      {vault.account && <Notice>Account <span className="mono">{vault.account}</span> is saved on this device. Sign in with a method already linked to it. To connect a new method to this wallet, <Link to="/linked-accounts">open Linked accounts</Link> after unlocking or <Link to="/recover">restore its recovery file</Link>.</Notice>}
      {loading ? <Spinner label="Checking online sign-in" /> : !config?.enabled ? <Notice>Online sign-in is not available right now. You can still <Link to="/welcome">create a local account</Link> or <Link to="/recover">use your recovery file</Link>. <Button onClick={retry}>Try again</Button></Notice> : <>
        {(mode === "login" || mode === "create") && <>
          <p>Use the same account and wallet on your devices. Download a recovery file in Linked accounts to keep access if you lose access to a linked account.</p>
          <p className="hint">{HOSTED_CONSENT}</p>
          <label className="checkbox-row"><input type="checkbox" checked={consent} disabled={busy} onChange={e => setConsent(e.target.checked)} />I understand and want to use online sign-in.</label>
          <div className="provider-options" aria-label="Sign-in options">
          {config.googleClientId && (consent ? <GoogleSignIn clientId={config.googleClientId} disabled={busy} onCredential={async credential => {
            const ticket = ++attempt.current;
            setBusy(true); setError("");
            try { await finish(await hostedAccounts.google(credential, !vault.account), ticket); } finally { if (alive.current) setBusy(false); }
          }} /> : <SignInButton provider="google" disabled />)}
          {config.xEnabled && (consent ? <XSignIn key={authScope} disabled={busy}
            startFlow={() => hostedAccounts.xStart(vault.account ? "login" : "create")}
            onBusyChange={value => { if (alive.current) { setBusy(value); if (value) { attempt.current++; setError(""); setMessage(""); } } }}
            onReady={async (flowId, assertFlow) => {
              const ticket = attempt.current;
              assertFlow(); assertAttempt(ticket);
              const result = await hostedAccounts.x(flowId, !vault.account);
              assertFlow(); await finish(result, ticket, assertFlow);
            }} /> : <SignInButton provider="x" disabled />)}
          {config.facebookEnabled && (consent ? <FacebookSignIn key={`facebook:${authScope}`} disabled={busy}
            startFlow={() => hostedAccounts.facebookStart(vault.account ? "login" : "create")}
            onBusyChange={value => { if (alive.current) { setBusy(value); if (value) { attempt.current++; setError(""); setMessage(""); } } }}
            onReady={async (flowId, assertFlow) => {
              const ticket = attempt.current;
              assertFlow(); assertAttempt(ticket);
              const result = await hostedAccounts.facebook(flowId, !vault.account);
              assertFlow(); await finish(result, ticket, assertFlow);
            }} /> : <SignInButton provider="facebook" disabled />)}
          {config.metamaskEnabled && (consent ? <MetaMaskSignIn key={`metamask:${authScope}`} disabled={busy} mode={vault.account ? "login" : "create"}
            onBusyChange={value => { if (alive.current) { setBusy(value); if (value) { attempt.current++; setError(""); setMessage(""); } } }}
            onReady={async (flowId, signature, assertFlow) => {
              const ticket = attempt.current;
              assertFlow(); assertAttempt(ticket);
              const result = await hostedAccounts.metamask(flowId, signature, !vault.account);
              assertFlow(); await finish(result, ticket, assertFlow);
            }} /> : <SignInButton provider="metamask" disabled />)}
          </div>
          {!consent && <p className="hint">Accept above to choose a sign-in method.</p>}
        </>}
        {(mode === "login" || mode === "create") && config.emailEnabled && (config.googleClientId || config.xEnabled || config.facebookEnabled || config.metamaskEnabled) && <div className="account-auth-divider"><span>or use email</span></div>}
        {(config.emailEnabled || mode === "verify" || mode === "reset") && <form className="stack account-email-form" onSubmit={e => { e.preventDefault(); void submit(); }}>
          {(mode === "login" || mode === "create" || mode === "forgot") && <Field label="Email address">{id => <input id={id} type="email" autoComplete="email" required value={email} disabled={busy} onChange={e => setEmail(e.target.value)} />}</Field>}
          {(mode === "login" || mode === "create" || mode === "reset") && <Field label="Password" hint={mode === "login" ? undefined : "Use at least 12 characters. This is your online sign-in password."}>{id => <input id={id} type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} minLength={mode === "login" ? 1 : 12} required value={password} disabled={busy} onChange={e => setPassword(e.target.value)} />}</Field>}
          {(mode === "create" || mode === "reset") && <Field label="Repeat password">{id => <input id={id} type="password" autoComplete="new-password" required value={confirm} disabled={busy} onChange={e => setConfirm(e.target.value)} />}</Field>}
          {mode === "verify" && <><p>Only confirm if you requested this email. Enter the password you chose when creating or linking your account.</p><Field label="Password chosen for this confirmation">{id => <input id={id} type="password" autoComplete="current-password" required value={password} disabled={busy} onChange={e => setPassword(e.target.value)} />}</Field></>}
          {vault.rememberAvailable && mode !== "create" && mode !== "forgot" && <div><label className="checkbox-row"><input type="checkbox" checked={remember} disabled={busy} onChange={e => setRemember(e.target.checked)} />Remember this device for 30 days</label><p className="hint">Use only on a personal device. Anyone using this browser can access your wallet while remembered.</p></div>}
          <SignInButton provider="email" type="submit" busy={busy} disabled={mode === "create" && (!consent || !!vault.account)}>{mode === "create" ? "Create account and send confirmation" : mode === "forgot" ? "Send password reset link" : mode === "reset" ? "Save password and sign in" : mode === "verify" ? "Confirm email and continue" : "Sign in with email"}</SignInButton>
        </form>}
        {mode === "login" && config.emailEnabled && <div className="row">{!vault.account && <Button variant="ghost" disabled={busy} onClick={() => switchMode("create")}>Create an email account</Button>}<Button variant="ghost" disabled={busy} onClick={() => switchMode("forgot")}>Forgot password?</Button></div>}
        {mode !== "login" && <Button variant="ghost" disabled={busy} onClick={() => switchMode("login")}>Back to sign in</Button>}
      </>}
      {error && <Notice kind="error">{error}</Notice>}{message && <Notice kind="success">{message}</Notice>}
      <div className="row"><Link to="/recover">Use a recovery file</Link><Link to="/welcome">Local account options</Link></div>
      <p className="hint">Private message history and its keys remain on their original browser.</p>
    </div>
  </Card></div>;
}
