import { useEffect, useId, useImperativeHandle, useRef, useState, type Ref } from "react";
import { createPortal } from "react-dom";
import { appreciationAvailable, randomBytes, reactionTipAmount, REACTION } from "@osp/sdk";
import { sendReactionAppreciation, walletTransferStore, type ReactionTipProgress } from "../wallet/walletService";
import { useTippingPreferences } from "../tipping/preferences";
import type { PostView } from "../../api/indexer";
import { Icon } from "../../components/Icon";
import { Button } from "../../components/ui";
import { humanizeError, submitAction } from "../../tx/submit";
import { bytesOf } from "../../util/bytes";
import { useCanAct, useMe, useSession, useSubmitContext } from "../session";

const choices = [
  { code: REACTION.LOVE, label: "Love", icon: "❤️" },
  { code: REACTION.HAPPY, label: "Happy", icon: "😊" },
  { code: REACTION.SAD, label: "Sad", icon: "😢" },
  { code: REACTION.WORRIED, label: "Worried", icon: "😟" },
  { code: REACTION.SURPRISED, label: "Surprised", icon: "😮" },
];

export interface ReactionControl { open: () => void }
type Props = { ref?: Ref<ReactionControl>; author?: string; id: string; reactions: PostView["reactions"]; disabled?: boolean; onChanged?: () => void };

export function ReactionPicker(props: Props) {
  const me = useMe();
  return <Picker key={`${props.id}:${me?.account ?? ""}`} {...props}/>;
}

function Picker({ ref, id, author, reactions, disabled, onChanged }: Props) {
  const can = useCanAct(), ctx = useSubmitContext(), me = useMe(), session = useSession();
  const { preferences } = useTippingPreferences();
  const [position, setPosition] = useState<{ left: number; top: number }>(), [busy, setBusy] = useState(false);
  const open = !!position;
  const [confirmed, setConfirmed] = useState<number>(), [error, setError] = useState("");
  const [tipProgress, setTipProgress] = useState<ReactionTipProgress>();
  const [tipNotice, setTipNotice] = useState("");
  const choosing = useRef(false);
  const trigger = useRef<HTMLDivElement>(null), bubble = useRef<HTMLDivElement>(null), bubbleId = useId();
  const indexed = reactions.viewer?.[0] ?? 0, selected = confirmed ?? indexed;
  const choice = choices.find(item => item.code === selected);
  const count = Math.max(0, reactions.total + (confirmed === undefined ? 0 : Number(!!confirmed) - (reactions.viewer?.length ?? 0)));
  useEffect(() => { if (indexed === confirmed) setConfirmed(undefined); }, [indexed, confirmed]);
  const place = () => {
    const rect = trigger.current?.getBoundingClientRect();
    if (!rect) return;
    const width = Math.min(204, window.innerWidth - 16);
    setPosition({ left: Math.max(8, Math.min(window.innerWidth - width - 8, rect.left + rect.width / 2 - width / 2)),
      top: rect.top >= 56 ? rect.top - 52 : rect.bottom + 4 });
  };
  useImperativeHandle(ref, () => ({ open: () => { if (can.ok && !disabled && !busy) place(); } }));
  useEffect(() => {
    if (!open) return;
    const menu = bubble.current;
    (menu?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]') ?? menu?.querySelector("button"))?.focus();
    const outside = (event: Event) => {
      if (!trigger.current?.contains(event.target as Node) && !menu?.contains(event.target as Node)) setPosition(undefined);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); setPosition(undefined); trigger.current?.querySelector("button")?.focus(); }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
      window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true);
    };
  }, [open]);

  const choose = async (code: number) => {
    if (!ctx || disabled || !can.ok || choosing.current) return;
    choosing.current = true;
    setBusy(true); setPosition(undefined); setError(""); setTipNotice("");
    const previous = confirmed;
    const remove = selected === code;
    setConfirmed(remove ? 0 : code);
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
          setTipNotice(`Sent ${preferences.amount} OSAT`);
          const paid = result.events.find(event => event.name === "osp.token.appreciation_tipped");
          const total = paid?.data.total ?? (await ctx.client.reads.token.get_appreciation_earnings({ post_id: bytesOf(id) }).catch(() => undefined))?.value;
          if (typeof total === "string" && /^\d+$/.test(total)) window.dispatchEvent(new CustomEvent("osp:appreciation-changed", { detail: { postId: id, total } }));
        }
      } else await submitAction(ctx, operations, { label: "Saving your reaction", success: remove ? "Reaction removed" : "Reaction saved", waitForReceipt: true, quietProgress: true });
      if (requestedTip && author === actor) setTipNotice("Reaction saved · your own content is not tipped");
      if (skipped) setError(skipped);
      setConfirmed(remove ? 0 : code); onChanged?.();
    } catch (e) { setConfirmed(previous); setError(humanizeError(e)); }
    finally { choosing.current = false; setBusy(false); setTipProgress(undefined); }
  };
  const summary = choices.map(c => reactions.byType[String(c.code)] ? `${c.label} ${reactions.byType[String(c.code)]}` : "").filter(Boolean).join(", ");
  return <div className="reaction-picker" ref={trigger}>
    <Button variant="ghost" className={`engagement-icon${selected ? " reaction-selected" : ""}${busy ? " reaction-pending" : ""}`} title={can.reason ?? (summary || "React")}
      aria-label={choice ? `Change reaction, ${choice.label}` : "React"} aria-expanded={open} aria-controls={bubbleId}
      disabled={!can.ok || disabled || busy} aria-busy={busy || undefined} onClick={() => open ? setPosition(undefined) : place()}>
      {choice?.code === REACTION.LOVE ? <Icon name="heart" size={18} className="is-liked"/> : choice ? <span aria-hidden="true">{choice.icon}</span> : <Icon name="heart" size={18}/>} {count || ""}
    </Button>
    {busy && tipProgress && <span className="reaction-status" role="status" data-tip-state={tipProgress}><Icon name={tipProgress === "queued" || tipProgress === "waiting" ? "clock" : "refresh"} size={14}/>{tipProgress === "queued" ? `Reacted · tip queued · ${preferences.amount} OSAT` : tipProgress === "waiting" ? `Waiting for earlier payment · ${preferences.amount} OSAT` : tipProgress === "sending" ? `Sending ${preferences.amount} OSAT` : `Confirming ${preferences.amount} OSAT`}</span>}
    {!busy && tipNotice && <span className="reaction-status reaction-confirmed" role="status"><Icon name="check" size={14}/>{tipNotice}</span>}
    {position && createPortal(<div ref={bubble} style={position} id={bubbleId} className="reaction-options" role="group" aria-label="Choose a reaction">
      {choices.map(c => <button key={c.code} type="button" aria-pressed={selected === c.code}
        aria-label={selected === c.code ? `Remove ${c.label} reaction` : c.label} title={preferences.enabled && selected !== c.code && (preferences.allReactions || preferences.reactions.includes(c.code)) ? `${c.label} · send ${preferences.amount} OSAT` : c.label}
        onClick={() => void choose(c.code)}>{c.icon}</button>)}
    </div>, trigger.current?.closest("dialog[open]") ?? document.body)}
    {error && <span className="reaction-error" role="alert">{error}</span>}
  </div>;
}
