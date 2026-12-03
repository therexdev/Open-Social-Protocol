import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { appreciationAvailable, formatWalletAmount, parseWalletAmount, walletBalance, walletTransferOperation, type WalletBalance, type WalletToken } from "@osp/sdk";
import { useServices } from "../../api/services";
import { Button, Card, CopyButton, Field, Notice } from "../../components/ui";
import { humanizeError } from "../../tx/submit";
import { resolveWalletRecipient } from "./resolveRecipient";
import { useMe, useSession, useSubmitContext } from "../session";
import { checkWalletTransfer, sendAppreciationExchange, sendWalletTransfer, useWalletActivity, walletActivityBusy, walletActivityKey, walletTransferStore, type PendingWalletTransfer, type TransferStore, type WalletReview } from "./walletService";

export function WalletPage() {
  const me = useMe(), { protocol } = useServices();
  return <WalletPanel key={`${protocol?.chainId}:${protocol?.deployment.contracts.token.address}:${me?.account}:${me?.signer.getAddress()}`} />;
}
function WalletPanel() {
  const me = useMe(), session = useSession(), ctx = useSubmitContext(), { protocol, resolved } = useServices();
  const activityKey = protocol && me ? walletActivityKey(protocol, me.account, me.signer.getAddress()) : "";
  const activity = useWalletActivity(state => state.activities[activityKey]);
  const [token, setToken] = useState<WalletToken>(protocol?.deployment?.economy === "token-free" && !protocol.deployment.appreciation ? "native" : "osat"), [balance, setBalance] = useState<WalletBalance>();
  const appreciation = appreciationAvailable(protocol);
  const [exchangeAmount, setExchangeAmount] = useState("10");
  const [to, setTo] = useState(""), [amount, setAmount] = useState(""), [all, setAll] = useState(false);
  const [loading, setLoading] = useState(false), [localBusy, setBusy] = useState(false), [error, setError] = useState("");
  const [preparing, setPreparing] = useState<"buy" | "redeem" | "transfer">();
  const busy = localBusy || walletActivityBusy(activity);
  const [notice, setNotice] = useState(""), [review, setReview] = useState<WalletReview>();
  const [store, setStore] = useState<TransferStore>(), [pending, setPending] = useState<PendingWalletTransfer>();
  const running = useRef(false), reconciling = useRef(false), generation = useRef(0), alive = useRef(true);
  const nativeSymbol = resolved.network === "mainnet" ? "KOIN" : "tKOIN";
  useEffect(() => { alive.current = true; return () => { alive.current = false; generation.current++; }; }, []);
  useEffect(() => {
    let cancelled = false;
    if (session && protocol) void walletTransferStore(session, protocol).then(async s => {
      const saved = await s.load();
      if (!cancelled) { setStore(s); setPending(saved); }
    }).catch(e => { if (!cancelled) setError(humanizeError(e)); });
    return () => { cancelled = true; };
  }, [session, protocol]);
  useEffect(() => {
    if (!store) return;
    let cancelled = false;
    void store.load().then(saved => { if (!cancelled) setPending(saved); }).catch(e => { if (!cancelled) setError(humanizeError(e)); });
    return () => { cancelled = true; };
  }, [store, activity]);
  const refresh = useCallback(async () => {
    if (!protocol || !me) return;
    const version = ++generation.current;
    setLoading(true);
    try {
      const next = await walletBalance(protocol, token, me.account, me.signer.getAddress());
      if (alive.current && version === generation.current) setBalance(next);
    } catch (e) {
      if (alive.current && version === generation.current) { setBalance(undefined); setError(humanizeError(e)); }
    } finally { if (alive.current && version === generation.current) setLoading(false); }
  }, [protocol, token, me]);
  useEffect(() => { setBalance(undefined); setReview(undefined); setAmount(""); setAll(false); setError(""); void refresh(); return () => { generation.current++; }; }, [refresh]);
  useEffect(() => { if (activity?.phase === "confirmed" && !running.current) void refresh(); }, [activity, refresh]);
  const changeToken = (value: WalletToken) => { generation.current++; setBalance(undefined); setReview(undefined); setAmount(""); setAll(false); setToken(value); setError(""); };
  const prepare = async () => {
    if (!protocol || !me || !store || pending || busy || running.current) return;
    running.current = true; setBusy(true); setPreparing("transfer"); setError(""); setNotice("");
    try {
      const saved = await store.load();
      if (saved) { if (alive.current) setPending(saved); throw new Error("A wallet transfer is pending. Check its status first."); }
      const fresh = await walletBalance(protocol, token, me.account, me.signer.getAddress());
      const value = all ? fresh.available : parseWalletAmount(amount, fresh.decimals);
      const recipient = await resolveWalletRecipient(to, me, protocol);
      await walletTransferOperation(protocol, fresh, recipient, value);
      if (!alive.current) return;
      setBalance(fresh); setAmount(formatWalletAmount(value, fresh.decimals));
      setReview({ balance: fresh, to: recipient, amount: value, all, account: me.account });
    } catch (e) { if (alive.current) setError(humanizeError(e)); }
    finally { running.current = false; if (alive.current) { setBusy(false); setPreparing(undefined); } }
  };
  const prepareExchange = async (exchange: "buy" | "redeem") => {
    if (!protocol || !me || !store || pending || busy || running.current) return;
    running.current = true; setBusy(true); setPreparing(exchange); setError(""); setNotice("");
    try {
      const saved = await store.load();
      if (saved) { if (alive.current) setPending(saved); throw new Error("Check your pending wallet transaction first."); }
      const value = parseWalletAmount(exchangeAmount, 8);
      const source = await walletBalance(protocol, exchange === "buy" ? "native" : "osat", me.account, me.signer.getAddress());
      if (BigInt(source.available) < BigInt(value)) throw new Error(`Not enough ${source.symbol} available.`);
      if (alive.current) setReview({ balance: source, to: me.signer.getAddress(), amount: value, all: false, account: me.account, exchange });
    } catch (e) { if (alive.current) setError(humanizeError(e)); }
    finally { running.current = false; if (alive.current) { setBusy(false); setPreparing(undefined); } }
  };
  const confirm = async () => {
    if (!ctx || !review || !store || busy || pending || running.current) return;
    running.current = true; setBusy(true); setError("");
    setReview(undefined);
    try {
      const id = await (review.exchange ? sendAppreciationExchange : sendWalletTransfer)(ctx, review, store, p => { if (alive.current) setPending(p); });
      if (!alive.current) return;
      setPending(undefined); setReview(undefined); setAmount(""); setAll(false);
      setNotice(review.exchange ? `${review.exchange === "buy" ? "Bought" : "Redeemed"} ${formatWalletAmount(review.amount, 8)} OSAT. Transaction ${id}` : `Sent ${formatWalletAmount(review.amount, review.balance.decimals)} ${review.balance.symbol}. Transaction ${id}`);
      await refresh();
    } catch (e) {
      const saved = await store.load();
      if (alive.current) { setPending(saved); setReview(undefined); setError(humanizeError(e)); }
    } finally { running.current = false; if (alive.current) setBusy(false); }
  };
  const check = useCallback(async (manual = true) => {
    if (!ctx || !pending || !store || running.current || reconciling.current || walletActivityBusy(useWalletActivity.getState().activities[activityKey])) return;
    reconciling.current = true;
    if (manual) { setBusy(true); setError(""); }
    try {
      const state = await checkWalletTransfer(ctx, pending, store);
      if (!alive.current) return;
      if (state === "pending") { if (manual) setNotice("Confirmation is still pending. Your saved transaction will be checked automatically; it has not been sent again."); }
      else {
        setPending(await store.load()); setReview(undefined);
        setNotice(state === "confirmed" ? pending.exchange === "buy" ? "Purchase confirmed. Your OSAT is available." : pending.exchange === "redeem" ? "Redemption confirmed. Your KOIN is available." : "Transfer confirmed. The recipient received the tokens." : "The network rejected the transaction. You can review a new transaction.");
        await refresh();
      }
    } catch (e) { if (manual && alive.current) setError(humanizeError(e)); }
    finally { reconciling.current = false; if (manual && alive.current) setBusy(false); }
  }, [ctx, pending, store, activityKey, refresh]);
  useEffect(() => {
    if (!pending) return;
    const poll = () => { if (document.visibilityState !== "hidden") void check(false); };
    poll();
    const timer = window.setInterval(poll, 5000);
    window.addEventListener("focus", poll);
    document.addEventListener("visibilitychange", poll);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", poll); document.removeEventListener("visibilitychange", poll); };
  }, [pending, check]);
  const blocked = busy || Boolean(pending) || !store;
  const symbol = token === "osat" ? "OSAT" : nativeSymbol;
  const activityStatus = activity && activity.phase !== "failed" && <Notice kind={activity.phase === "confirmed" ? "success" : "info"}>
    {walletActivityBusy(activity) && <span className="spinner" aria-hidden="true"/>} {activity.message}
    {activity.transactionId && <p className="wallet-address">Transaction {activity.transactionId}</p>}
    {walletActivityBusy(activity) && <p className="hint">You can keep browsing. Your wallet will retain this status when you return.</p>}
  </Notice>;
  return <div className="page-stack wallet-page">
    <div><h1>Wallet</h1><p>Send OSAT or {nativeSymbol}. Open Social covers the Mana.</p></div>
    {!store && !error && <p role="status">Loading your wallet…</p>}
    {(error || activity?.phase === "failed") && <Notice kind="error">{error || activity?.message}</Notice>}
    {notice && <Notice>{notice}</Notice>}
    {!activity?.exchange && activityStatus}
    {pending && <Card title={pending.exchange === "buy" ? "OSAT purchase awaiting confirmation" : pending.exchange === "redeem" ? "OSAT redemption awaiting confirmation" : "Transfer awaiting confirmation"}>
      <p>{pending.exchange === "buy" ? `Buying ${formatWalletAmount(pending.amount, 8)} OSAT for ${formatWalletAmount(pending.amount, 8)} ${nativeSymbol}` : pending.exchange === "redeem" ? `Redeeming ${formatWalletAmount(pending.amount, 8)} OSAT for ${nativeSymbol}` : <>{formatWalletAmount(pending.amount, pending.balance.decimals)} {pending.balance.symbol} to <span className="wallet-address">{pending.to}</span></>}</p>
      <p className="hint">Checking confirmation automatically. Leaving or refreshing this page keeps the saved transaction; it will not be sent again.</p>
      <p className="wallet-address">{pending.transaction.id}</p>
      <Button onClick={() => void check()} busy={busy}>{pending.exchange === "buy" ? "Check purchase status" : pending.exchange === "redeem" ? "Check redemption status" : "Check transfer status"}</Button>
    </Card>}
    {appreciation && <Card title="Open Social Appreciation Token">
      <p>Show your appreciation for others’ content with OSAT.</p>
      <p><strong>Current rate: 1 OSAT = 1 {nativeSymbol}</strong></p>
      {activity?.exchange && activityStatus}
      {review?.exchange ? <div className="form-stack" aria-label="OSAT confirmation">
        <p role="status"><strong>{review.exchange === "buy" ? `Confirm purchase of ${formatWalletAmount(review.amount, 8)} OSAT for ${formatWalletAmount(review.amount, 8)} ${nativeSymbol}?` : `Confirm redemption of ${formatWalletAmount(review.amount, 8)} OSAT for ${formatWalletAmount(review.amount, 8)} ${nativeSymbol}?`}</strong></p>
        <p className="hint">{review.exchange === "buy" ? "Your OSAT will be added to your Open Social account." : "Your KOIN will be sent to your signing wallet."} Mana is covered by Open Social.</p>
        <div className="button-row"><Button variant="primary" busy={busy} disabled={Boolean(pending)} onClick={() => void confirm()}>{review.exchange === "buy" ? "Confirm purchase" : "Confirm redemption"}</Button><Button disabled={busy} onClick={() => setReview(undefined)}>Cancel</Button></div>
      </div> : <>
      <Field label="OSAT amount">{id => <input id={id} inputMode="decimal" value={exchangeAmount} disabled={blocked || Boolean(review)} onChange={e => setExchangeAmount(e.target.value)}/>}</Field>
      <div className="button-row"><Button variant="primary" busy={preparing === "buy"} disabled={blocked || Boolean(review)} onClick={() => void prepareExchange("buy")}>{preparing === "buy" ? "Checking KOIN…" : "Buy OSAT"}</Button><Button busy={preparing === "redeem"} disabled={blocked || Boolean(review)} onClick={() => void prepareExchange("redeem")}>{preparing === "redeem" ? "Checking OSAT…" : "Redeem OSAT"}</Button></div>
      {preparing && <p role="status">{preparing === "buy" ? "Checking your available KOIN before opening purchase confirmation…" : preparing === "redeem" ? "Checking your available OSAT before opening redemption confirmation…" : "Checking your transfer…"}</p>}
      </>}
      <p className="hint">For tipping on Open Social. Contracts are project-controlled and upgradeable. Redemption rates and availability may change. <Link to="/tokens">Details</Link></p>
    </Card>}
    <Card title="Your balance" actions={<Button onClick={() => { setError(""); void refresh(); }} disabled={busy || loading || !protocol}>Refresh</Button>}>
      <Field label="Token">{id => <select id={id} value={token} disabled={blocked || Boolean(review)} onChange={e => changeToken(e.target.value as WalletToken)}>{(appreciation || protocol?.deployment?.economy !== "token-free") && <option value="osat">OSAT — Open Social {appreciation ? "Appreciation Token" : "action tokens"}</option>}<option value="native">{nativeSymbol} — Koinos native token</option></select>}</Field>
      <p className="token-number">{balance ? formatWalletAmount(balance.balance, balance.decimals) : "—"} <small>{symbol}</small></p>
      {balance && <p>{formatWalletAmount(balance.available, balance.decimals)} {symbol} available to send{balance.locked !== "0" ? ` · ${formatWalletAmount(balance.locked, balance.decimals)} ${symbol} recharging` : ""}</p>}
      <p className="hint">Network: {resolved.network}{token === "osat" ? appreciation ? ". OSAT appreciation tokens are available for tipping, transfer or redemption." : ". Send all includes only fully charged OSAT." : protocol?.deployment?.economy === "token-free" && !appreciation ? ". Previous Mana use can temporarily lock some tokens. Native wallet transfers use your own Mana during this launch." : ". Previous Mana use can temporarily lock some tokens. This transfer’s Mana is covered by Open Social."}</p>
      {balance && <div className="wallet-receive"><span className="hint">Your {symbol} address</span><code className="wallet-address">{balance.address}</code><CopyButton text={balance.address} label="Copy address" /></div>}
      {token === "native" && balance && me && balance.address !== me.account && <p className="hint">Native tokens are held by your current signing wallet. Your Open Social profile has a separate address.</p>}
    </Card>
    <Card title={review && !review.exchange ? "Review transfer" : "Send tokens"}>
      {review && !review.exchange ? <div className="form-stack">
        <p className="token-number">{formatWalletAmount(review.amount, review.balance.decimals)} <small>{review.balance.symbol}</small></p>
        <dl className="wallet-review"><dt>To</dt><dd>{review.to}</dd><dt>From</dt><dd>{review.balance.address}</dd><dt>Network</dt><dd>{resolved.network}</dd><dt>Mana</dt><dd>Covered by Open Social · no transfer fee</dd></dl>
        {to.trim() !== review.to && <p className="hint">Resolved from {to.trim()}. Confirm the wallet address above before sending. No tokens are sent by email.</p>}
        <div className="button-row"><Button onClick={() => setReview(undefined)} disabled={busy}>Edit</Button><Button variant="primary" onClick={() => void confirm()} busy={busy} disabled={Boolean(pending)}>Confirm send</Button></div>
      </div> : <form className="form-stack" onSubmit={e => { e.preventDefault(); void prepare(); }}>
        <Field label="Recipient address" hint="Wallet address, @nickname, or a verified email whose owner enabled email lookup. Review the resolved address before sending.">{id => <input id={id} value={to} onChange={e => setTo(e.target.value)} autoComplete="off" spellCheck={false} disabled={blocked}/>}</Field>
        <Field label={`Amount (${symbol})`} hint={token === "osat" && !appreciation ? "Whole OSAT tokens." : "Up to 8 decimal places."}>{id => <div className="wallet-amount"><input id={id} inputMode={token === "osat" && !appreciation ? "numeric" : "decimal"} value={amount} onChange={e => { setAmount(e.target.value); setAll(false); }} disabled={blocked}/><Button disabled={blocked || !balance || loading || balance.available === "0"} onClick={() => { if (balance) { setAmount(formatWalletAmount(balance.available, balance.decimals)); setAll(true); } }}>Send all</Button></div>}</Field>
        <p className="hint">Send all uses the available balance when you review. Mana is provided by the platform. If sponsorship is unavailable, you can try again later; your account will not pay Mana.</p>
        <Button type="submit" variant="primary" busy={preparing === "transfer"} disabled={blocked || loading || !balance || balance.available === "0" || !to.trim() || !amount}>Review transfer</Button>
      </form>}
    </Card>
    <p><Link to="/tokens">OSAT details and activity</Link></p>
  </div>;
}
