import { useEffect, useRef, useState } from "react";
import { hostedAccounts, type XFlowStart } from "../../api/hostedAccounts";
import { Button, Notice } from "../../components/ui";
import { errorMessage } from "../../util/format";

interface Props {
  startFlow: () => Promise<XFlowStart>;
  onReady: (flowId: string, assertCurrent: () => void) => Promise<void>;
  onBusyChange?: (busy: boolean) => void;
  disabled?: boolean;
}
interface Attempt {
  popup: Window;
  flowId?: string;
  timer?: number;
  deadline?: number;
  cancelled: boolean;
  notifyBusy?: Props["onBusyChange"];
}

function closePopup(popup: Window) {
  try { popup.close(); } catch { /* COOP may sever access to the X window. */ }
}
function notify(callback: Props["onBusyChange"], busy: boolean) {
  try { void Promise.resolve(callback?.(busy)).catch(() => {}); } catch { /* UI observers do not control authentication. */ }
}
function cancelFlow(flowId: string) {
  void hostedAccounts.xCancel(flowId).catch(() => {});
}

/** X authentication stays in its own window. Polling our cookie-bound flow also
 * works when the provider's COOP policy removes opener/window communication. */
export function XSignIn({ startFlow, onReady, onBusyChange, disabled = false }: Props) {
  const alive = useRef(false), current = useRef<Attempt | undefined>(undefined);
  const [busy, setBusy] = useState(false), [finishing, setFinishing] = useState(false);
  const [message, setMessage] = useState(""), [error, setError] = useState("");
  const stop = (attempt: Attempt, cancel: boolean) => {
    attempt.cancelled = true;
    window.clearTimeout(attempt.timer); window.clearTimeout(attempt.deadline);
    closePopup(attempt.popup);
    if (cancel && attempt.flowId) cancelFlow(attempt.flowId);
    if (current.current !== attempt) return;
    current.current = undefined;
    if (alive.current) { setBusy(false); setFinishing(false); }
    notify(attempt.notifyBusy, false);
  };
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (current.current) stop(current.current, true);
    };
  }, []);

  const begin = () => {
    if (disabled || current.current || !alive.current) return;
    setError(""); setMessage("");
    // This must precede every await or browsers will block the authentication tab.
    let popup: Window | null = null;
    try { popup = window.open("about:blank", "_blank", "popup,width=600,height=760"); } catch { /* Display the same actionable error as a blocked popup. */ }
    if (!popup) { setError("Allow pop-ups for Open Social, then try Continue with X again."); return; }
    try { popup.opener = null; } catch { /* Polling does not require an opener. */ }
    const attempt: Attempt = { popup, cancelled: false, notifyBusy: onBusyChange };
    current.current = attempt;
    const assertCurrent = () => {
      if (!alive.current || attempt.cancelled || current.current !== attempt) throw new Error("X sign-in was cancelled. Please try again.");
    };
    const fail = (failure: unknown) => {
      if (!alive.current || current.current !== attempt || attempt.cancelled) return;
      setError(errorMessage(failure)); setMessage(""); stop(attempt, true);
    };
    // Keep the exact callbacks/intent from this click, even if the parent rerenders.
    const ready = onReady, start = startFlow;
    setBusy(true); setFinishing(false); setMessage("Opening X sign-in…"); notify(attempt.notifyBusy, true);
    void (async () => {
      const flow = await start();
      attempt.flowId = flow.flowId;
      if (attempt.cancelled || !alive.current || current.current !== attempt) { cancelFlow(flow.flowId); return; }
      const url = new URL(flow.authorizationUrl);
      if (url.origin !== "https://x.com" || url.pathname !== "/i/oauth2/authorize" || url.username || url.password ||
          !flow.flowId || !Number.isFinite(flow.expiresAt) || flow.expiresAt <= Date.now() || flow.expiresAt > Date.now() + 11 * 60_000)
        throw new Error("X sign-in could not be started. Please try again.");
      assertCurrent();
      popup.location.href = url.href;
      setMessage("Finish signing in on X, then return here. You can cancel below.");
      attempt.deadline = window.setTimeout(() => fail(new Error("X sign-in expired. Please try again.")), flow.expiresAt - Date.now());
      let failures = 0;
      const poll = async () => {
        if (attempt.cancelled || !alive.current || current.current !== attempt) return;
        let delay = 2_000;
        try {
          const status = await hostedAccounts.xStatus(flow.flowId);
          assertCurrent(); failures = 0;
          if (status.status === "error") { fail(new Error(status.error || "X sign-in was not completed. Please try again.")); return; }
          if (status.status === "ready") {
            // Do not schedule another poll or offer cancellation once the signed
            // account operation starts; a request already sent cannot be unsent.
            window.clearTimeout(attempt.deadline);
            setFinishing(true); setMessage("Completing X sign-in…");
            try {
              await ready(flow.flowId, assertCurrent);
              if (alive.current && current.current === attempt && !attempt.cancelled) { setMessage(""); stop(attempt, false); }
            } catch (failure) { fail(failure); }
            return;
          }
          if (status.status !== "pending") { fail(new Error("X sign-in returned an unexpected response. Please try again.")); return; }
          setMessage("Finish signing in on X, then return here. You can cancel below.");
        } catch (failure) {
          if (attempt.cancelled || !alive.current || current.current !== attempt) return;
          if (++failures >= 3) { fail(failure); return; }
          delay = 2_000 * 2 ** failures;
          setMessage("Reconnecting to X sign-in… Your account has not been changed.");
        }
        if (!attempt.cancelled && alive.current && current.current === attempt) attempt.timer = window.setTimeout(() => void poll(), delay);
      };
      attempt.timer = window.setTimeout(() => void poll(), 2_000);
    })().catch(fail);
  };
  return <div className="stack">
    <Button disabled={disabled || busy} busy={busy} onClick={begin}>Continue with X</Button>
    {busy && message && <p role="status">{message}</p>}
    {busy && !finishing && <Button variant="ghost" onClick={() => {
      if (current.current) stop(current.current, true);
      setMessage(""); setError("");
    }}>Cancel X sign-in</Button>}
    {error && <Notice kind="error">{error}</Notice>}
  </div>;
}
