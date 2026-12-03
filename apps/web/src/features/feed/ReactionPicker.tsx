import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { createPortal } from "react-dom";
import { appreciationAvailable, randomBytes, reactionTipAmount, REACTION } from "@osp/sdk";
import { sendReactionAppreciation, walletTransferStore, type ReactionTipProgress } from "../wallet/walletService";
import { useTippingPreferences } from "../tipping/preferences";
import type { PostView } from "../../api/indexer";
import { Icon } from "../../components/Icon";
import { AppreciationBurst, AppreciationHeart, type AppreciationCelebration } from "./AppreciationBurst";
import { Button } from "../../components/ui";
import { humanizeError, submitAction } from "../../tx/submit";
import { bytesOf } from "../../util/bytes";
import { useCanAct, useMe, useSession, useSubmitContext } from "../session";

export interface ReactionControl { open: () => void }
type Props = { ref?: Ref<ReactionControl>; author?: string; id: string; reactions: PostView["reactions"]; disabled?: boolean; onChanged?: () => void };

export function ReactionPicker(props: Props) {
  const me = useMe();
  return <Picker key={`${props.id}:${me?.account ?? ""}`} {...props}/>;
}

function Picker({ ref, id, author, reactions, disabled, onChanged }: Props) {
  const can = useCanAct(), ctx = useSubmitContext(), me = useMe(), session = useSession();
  const { preferences } = useTippingPreferences();
  const [busy, setBusy] = useState(false);
  const [celebration, setCelebration] = useState<AppreciationCelebration>();
  const sequence = useRef(0);
  const finishCelebration = useCallback(() => setCelebration(undefined), []);
  const [confirmed, setConfirmed] = useState<number>(), [error, setError] = useState("");
  const [tipProgress, setTipProgress] = useState<ReactionTipProgress>();
  const [tipNotice, setTipNotice] = useState("");
  const choosing = useRef(false);
  const trigger = useRef<HTMLDivElement>(null);
  const indexed = reactions.viewer?.includes(REACTION.LOVE) ? REACTION.LOVE : 0, selected = confirmed ?? indexed;
  const count = Math.max(0, (reactions.byType[String(REACTION.LOVE)] ?? 0) + (confirmed === undefined ? 0 : Number(!!confirmed) - Number(!!indexed)));
  useEffect(() => { if (indexed === confirmed) setConfirmed(undefined); }, [indexed, confirmed]);
  const choose = async (code: number) => {
    if (!ctx || disabled || !can.ok || choosing.current) return;
    choosing.current = true;
    setBusy(true); setError(""); setTipNotice("");
    const previous = confirmed;
    const remove = selected === code;
    setConfirmed(remove ? 0 : code);
    if (remove) setCelebration(undefined);
    else setCelebration({ sequence: ++sequence.current, queued: preferences.enabled && author !== me?.account && appreciationAvailable(ctx.client) });
    try {
      const actor = me?.account ?? ctx.signer.getAddress();
      const op = await ctx.client.ops.publications.react({ actor, post_id: bytesOf(id), reaction: code, remove });
      const requestedTip = reactionTipAmount(preferences, code, remove);
      const value = author === actor ? undefined : requestedTip;
      const operations = [op];
      let tipSent = false, skipped = "";
      if (value && appreciationAvailable(ctx.client)) {
        // Check funds once this intent reaches the front of the wallet queue,
        // so rapidly reacting does not flood the RPC with stale balance reads.
        operations.push(await ctx.client.ops.token.tip_reaction({ account: actor, post_id: bytesOf(id), reaction: code, value, nonce: randomBytes(16) }));
        tipSent = true;
      } else if (value) skipped = "Reaction saved. OSAT tipping is awaiting activation on this network.";
      if (tipSent) {
        if (!session || !author) throw new Error("Unlock your account and refresh this content before sending OSAT.");
        const store = await walletTransferStore(session, ctx.client);
        const result = await sendReactionAppreciation(ctx, operations, { account: actor, to: author, amount: value!, all: false, balance: { token: "osat", address: actor, contract: ctx.client.deployment.contracts.token.address, symbol: "OSAT", decimals: 8, balance: value!, available: value!, locked: "0" } }, store, setTipProgress);
        if (result.tipSkipped) skipped = result.tipSkipped;
        if (!result.tipSkipped) {
          setTipNotice(`Appreciated with ${preferences.amount} OSAT!`);
          setCelebration({ sequence: ++sequence.current, amount: preferences.amount });
          const paid = result.events.find(event => event.name === "osp.token.appreciation_tipped");
          const total = paid?.data.total ?? (await ctx.client.reads.token.get_appreciation_earnings({ post_id: bytesOf(id) }).catch(() => undefined))?.value;
          if (typeof total === "string" && /^\d+$/.test(total)) window.dispatchEvent(new CustomEvent("osp:appreciation-changed", { detail: { postId: id, total } }));
        }
      } else await submitAction(ctx, operations, { label: "Saving your reaction", success: remove ? "Reaction removed" : "Reaction saved", waitForReceipt: true, quietProgress: true });
      if (requestedTip && author === actor) setTipNotice("Reaction saved · your own content is not tipped");
      if (skipped) setError(skipped);
      setConfirmed(remove ? 0 : code); onChanged?.();
    } catch (e) { setConfirmed(previous); setCelebration(undefined); setError(humanizeError(e)); }
    finally { choosing.current = false; setBusy(false); setTipProgress(undefined); }
  };
  useImperativeHandle(ref, () => ({ open: () => { if (!disabled && !busy && can.ok) void choose(REACTION.LOVE); } }));
  const celebrationHost = trigger.current?.closest<HTMLElement>(".post-face-front, .post, .music-feed-card") ?? trigger.current;
  return <div className="reaction-picker" ref={trigger}>
    <Button variant="ghost" className={`engagement-icon appreciation-control${selected ? " reaction-selected" : ""}${busy ? " reaction-pending" : ""}`}
      title={can.reason ?? (selected ? "Remove appreciation" : preferences.enabled ? `Appreciate · ${preferences.amount} OSAT` : "Appreciate")}
      aria-label={selected ? "Remove appreciation" : "Appreciate"} aria-pressed={!!selected}
      disabled={!can.ok || disabled || busy} aria-busy={busy || undefined} onClick={() => void choose(REACTION.LOVE)}>
      <AppreciationHeart className="appreciation-icon"/> {count || ""}
    </Button>
    {celebration && celebrationHost && createPortal(<AppreciationBurst key={celebration.sequence} celebration={celebration} onDone={finishCelebration}/>, celebrationHost)}
    {busy && tipProgress && <span className="reaction-status" role="status" data-tip-state={tipProgress}><Icon name={tipProgress === "queued" || tipProgress === "waiting" ? "clock" : "refresh"} size={14}/>{tipProgress === "queued" ? `Reacted · tip queued · ${preferences.amount} OSAT` : tipProgress === "waiting" ? `Waiting for earlier payment · ${preferences.amount} OSAT` : tipProgress === "sending" ? `Sending ${preferences.amount} OSAT` : `Confirming ${preferences.amount} OSAT`}</span>}
    {!busy && tipNotice && <span className="reaction-status reaction-confirmed" role="status"><Icon name="check" size={14}/>{tipNotice}</span>}
    {error && <span className="reaction-error" role="alert">{error}</span>}
  </div>;
}
