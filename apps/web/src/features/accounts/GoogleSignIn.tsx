import { useEffect, useRef, useState } from "react";
import { hostedAccounts } from "../../api/hostedAccounts";
import { Button, Notice } from "../../components/ui";
import { errorMessage } from "../../util/format";

interface GoogleApi {
  accounts: { id: {
    initialize(options: { client_id: string; nonce: string; callback: (value: { credential: string }) => void; auto_select: boolean }): void;
    renderButton(element: HTMLElement, options: { type: string; theme: string; size: string; text: string; width: number }): void;
    cancel(): void;
  } };
}
declare global { interface Window { google?: GoogleApi } }
let scriptPromise: Promise<void> | undefined;
function loadGoogle(): Promise<void> {
  if (window.google?.accounts) return Promise.resolve();
  if (!scriptPromise) scriptPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    const timer = window.setTimeout(() => { script.remove(); reject(new Error("Google sign-in did not load. Check your connection or try email sign-in.")); }, 15_000);
    script.src = "https://accounts.google.com/gsi/client"; script.async = true;
    script.onload = () => { window.clearTimeout(timer); resolve(); };
    script.onerror = () => { window.clearTimeout(timer); script.remove(); reject(new Error("Google sign-in could not load. Check your browser privacy settings or use email sign-in.")); };
    document.head.append(script);
  }).catch(error => { scriptPromise = undefined; throw error; });
  return scriptPromise;
}

/** The Google credential is held only for this request and is never saved in browser storage. */
export function GoogleSignIn({ clientId, onCredential, disabled = false }: { clientId: string; onCredential: (credential: string) => Promise<void>; disabled?: boolean }) {
  const element = useRef<HTMLDivElement>(null), callback = useRef(onCredential), blocked = useRef(disabled);
  callback.current = onCredential; blocked.current = disabled;
  const [error, setError] = useState(""), [loading, setLoading] = useState(true), [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setLoading(true); setError("");
    void Promise.all([loadGoogle(), hostedAccounts.googleNonce()]).then(([, { nonce }]) => {
      if (cancelled || !element.current) return;
      if (!window.google) throw new Error("Google sign-in is unavailable.");
      window.google.accounts.id.initialize({ client_id: clientId, nonce, auto_select: false, callback: value => {
        if (cancelled || blocked.current) return;
        void callback.current(value.credential).then(() => { if (!cancelled) setAttempt(value => value + 1); }, e => { if (!cancelled) setError(errorMessage(e)); });
      } });
      element.current.replaceChildren();
      window.google.accounts.id.renderButton(element.current, { type: "standard", theme: "outline", size: "large", text: "continue_with", width: 280 });
      setLoading(false);
    }).catch(e => { if (!cancelled) { setError(errorMessage(e)); setLoading(false); } });
    return () => { cancelled = true; window.google?.accounts.id.cancel(); };
  }, [clientId, attempt]);
  return <div className="stack">
    {loading && <p role="status">Loading Google sign-in…</p>}
    <div ref={element} aria-disabled={disabled} inert={disabled || !!error} />
    {error && <Notice kind="error">{error} <Button onClick={() => setAttempt(value => value + 1)}>Try Google again</Button></Notice>}
  </div>;
}
