import { useState } from "react";
import { Button, Field, Notice } from "../../components/ui";
import { errorMessage } from "../../util/format";
import { useVault } from "../../vault/context";

export function LocalPassphraseSetup() {
  const vault = useVault();
  const [password, setPassword] = useState(""), [confirm, setConfirm] = useState(""), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  if (!vault.hostedUnlock) return null;
  return <form className="stack" onSubmit={e => {
    e.preventDefault(); setError("");
    if (password !== confirm) { setError("The passphrases do not match."); return; }
    setBusy(true);
    void vault.setLocalPassphrase(password).catch(e => setError(errorMessage(e))).finally(() => setBusy(false));
  }}>
    <p>You currently unlock this device with online sign-in. Optionally add a local passphrase to unlock without the account service and enable device passkeys.</p>
    <Field label="New local passphrase" hint="At least 8 characters. This only protects this browser; your email password is separate.">{id => <input id={id} type="password" autoComplete="new-password" minLength={8} required value={password} onChange={e => setPassword(e.target.value)} disabled={busy} />}</Field>
    <Field label="Repeat local passphrase">{id => <input id={id} type="password" autoComplete="new-password" required value={confirm} onChange={e => setConfirm(e.target.value)} disabled={busy} />}</Field>
    <Button type="submit" busy={busy}>Set local passphrase</Button>{error && <Notice kind="error">{error}</Notice>}
  </form>;
}
