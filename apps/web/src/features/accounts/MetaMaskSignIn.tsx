import { useEffect, useRef, useState } from "react";
import { hostedAccounts, type MetaMaskMode } from "../../api/hostedAccounts";
import { Button, Notice } from "../../components/ui";
import { errorMessage } from "../../util/format";
import { SignInButton } from "./SignInButton";
import { connectMetaMask, type MetaMaskConnection } from "./metamaskProvider";
import { normalizedChain, personalSignHex, validateMetaMaskChallenge } from "./metamaskChallenge";

interface Props {
  mode: MetaMaskMode;
  account?: string;
  onReady: (flowId: string, signature: string, assertCurrent: () => void) => Promise<void>;
  onBusyChange?: (busy: boolean) => void;
  disabled?: boolean;
}
interface Attempt {
  controller: AbortController;
  connection?: MetaMaskConnection;
  flowId?: string;
  deadline?: number;
  cleanup?: () => void;
  cancelled: boolean;
  notifyBusy?: Props["onBusyChange"];
}
function notify(callback: Props["onBusyChange"], busy: boolean) {
  try { void Promise.resolve(callback?.(busy)).catch(() => {}); } catch { /* UI observers do not control authentication. */ }
}
function cancelFlow(flowId: string) { void hostedAccounts.metamaskCancel(flowId).catch(() => {}); }
function walletFailure(error: unknown): Error {
  const code = (error as { code?: unknown })?.code;
  if (code === 4001) return new Error("The MetaMask request was declined. Choose Continue with MetaMask when you are ready to try again.");
  if (code === -32002) return new Error("MetaMask already has a request waiting. Open MetaMask and finish or reject it, then try again.");
  if (code === 4900 || code === 4901) return new Error("MetaMask disconnected. Open the wallet, reconnect, and try again.");
  return new Error("MetaMask could not complete the sign-in request. Open the wallet, check for a waiting request, and try again.");
}

/** A connected Ethereum wallet is only an identity proof. The account service
 * opens the separate, existing Open Social wallet after verification. */
export function MetaMaskSignIn({ mode, account, onReady, onBusyChange, disabled = false }: Props) {
  const alive = useRef(false), current = useRef<Attempt | undefined>(undefined);
  const [busy, setBusy] = useState(false), [finishing, setFinishing] = useState(false);
  const [message, setMessage] = useState(""), [error, setError] = useState("");
  const stop = (attempt: Attempt, cancel: boolean) => {
    attempt.cancelled = true;
    window.clearTimeout(attempt.deadline); attempt.cleanup?.(); attempt.controller.abort(); attempt.connection?.dispose();
    if (cancel && attempt.flowId) cancelFlow(attempt.flowId);
    if (current.current !== attempt) return;
    current.current = undefined;
    if (alive.current) { setBusy(false); setFinishing(false); }
    notify(attempt.notifyBusy, false);
  };
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; if (current.current) stop(current.current, true); };
  }, []);

  const begin = () => {
    if (disabled || current.current || !alive.current) return;
    const attempt: Attempt = { controller: new AbortController(), cancelled: false, notifyBusy: onBusyChange };
    current.current = attempt;
    const assertCurrent = () => {
      if (!alive.current || attempt.cancelled || current.current !== attempt) throw new Error("MetaMask sign-in was cancelled. Please try again.");
    };
    const fail = (failure: unknown) => {
      if (!alive.current || current.current !== attempt || attempt.cancelled) return;
      setError(errorMessage(failure)); setMessage(""); stop(attempt, true);
    };
    // Capture the account/intent from this click, not a later render.
    const ready = onReady, requestedMode = mode, requestedAccount = account;
    setError(""); setBusy(true); setFinishing(false); setMessage("Open MetaMask to connect your Ethereum account…"); notify(attempt.notifyBusy, true);
    attempt.deadline = window.setTimeout(() => fail(new Error("MetaMask sign-in timed out. Close any waiting wallet request and try again.")), 5 * 60_000);
    void (async () => {
      const connection = await connectMetaMask(assertCurrent, attempt.controller.signal);
      attempt.connection = connection;
      if (attempt.cancelled || !alive.current || current.current !== attempt) { connection.dispose(); return; }
      const { provider, address, chainId } = connection;
      const changed = () => fail(new Error("The MetaMask account or network changed. Continue again with the account you want to use."));
      const accountsChanged = (accounts: unknown) => {
        if (!Array.isArray(accounts) || typeof accounts[0] !== "string" || accounts[0].toLowerCase() !== address.toLowerCase()) changed();
      };
      const chainChanged = (chain: unknown) => {
        try { if (normalizedChain(chain) !== normalizedChain(chainId)) changed(); } catch { changed(); }
      };
      const disconnected = () => fail(new Error("MetaMask disconnected. Reconnect and try again."));
      provider.on?.("accountsChanged", accountsChanged); provider.on?.("chainChanged", chainChanged); provider.on?.("disconnect", disconnected);
      attempt.cleanup = () => {
        provider.removeListener?.("accountsChanged", accountsChanged); provider.removeListener?.("chainChanged", chainChanged); provider.removeListener?.("disconnect", disconnected);
      };
      const checkWallet = async () => {
        assertCurrent();
        let accounts: unknown, chain: unknown;
        try { accounts = await provider.request({ method: "eth_accounts" }); assertCurrent(); chain = await provider.request({ method: "eth_chainId" }); }
        catch (failure) { assertCurrent(); throw walletFailure(failure); }
        assertCurrent();
        if (!Array.isArray(accounts) || typeof accounts[0] !== "string" || accounts[0].toLowerCase() !== address.toLowerCase() || normalizedChain(chain) !== normalizedChain(chainId)) { changed(); assertCurrent(); }
      };
      await checkWallet();
      const flow = await hostedAccounts.metamaskStart(requestedMode, address, chainId, requestedAccount);
      attempt.flowId = flow.flowId;
      if (attempt.cancelled || !alive.current || current.current !== attempt) { cancelFlow(flow.flowId); return; }
      validateMetaMaskChallenge(flow, { mode: requestedMode, account: requestedAccount, address, chainId });
      window.clearTimeout(attempt.deadline);
      attempt.deadline = window.setTimeout(() => fail(new Error("The MetaMask sign-in message expired. Reject any waiting wallet request and try again.")), flow.expiresAt - Date.now());
      await checkWallet();
      setMessage("Check the Open Social sign-in message in MetaMask and sign it. This does not send a transaction or spend tokens.");
      let signature: unknown;
      try { signature = await provider.request({ method: "personal_sign", params: [personalSignHex(flow.message), address] }); }
      catch (failure) { assertCurrent(); throw walletFailure(failure); }
      assertCurrent();
      if (typeof signature !== "string" || !/^0x(?:[0-9a-fA-F]{128}|[0-9a-fA-F]{130})$/.test(signature)) throw new Error("MetaMask returned an invalid signature. Use a standard Ethereum account and try again.");
      await checkWallet();
      // Once a signed server request starts it cannot be unsent. Stop offering
      // Cancel, but retain stale-account checks before local vault activation.
      window.clearTimeout(attempt.deadline); setFinishing(true); setMessage("Verifying MetaMask sign-in and opening your Open Social wallet…");
      await ready(flow.flowId, signature, assertCurrent);
      if (alive.current && current.current === attempt && !attempt.cancelled) { setMessage(""); stop(attempt, false); }
    })().catch(fail);
  };
  return <div className="provider-sign-in stack">
    <SignInButton provider="metamask" disabled={disabled || busy} busy={busy} onClick={begin} />
    <p className="hint provider-sign-in__note">Sign a message to access your separate Open Social wallet. No gas or token approval. Standard Ethereum accounts only.</p>
    {busy && message && <p role="status">{message}</p>}
    {busy && !finishing && <Button variant="ghost" onClick={() => { if (current.current) stop(current.current, true); setMessage(""); setError(""); }}>Cancel MetaMask sign-in</Button>}
    {error && <Notice kind="error">{error}</Notice>}
  </div>;
}
