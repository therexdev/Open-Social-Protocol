import { Link } from "react-router-dom";
import { appreciationAvailable, TIP_AMOUNTS, type TipAmount } from "@osp/sdk";
import { Card, Notice } from "../../components/ui";
import { useServices } from "../../api/services";
import { useMe } from "../session";
import { useTippingPreferences } from "./preferences";

export const TIPPING_REACTIONS = [
  { code: 1, label: "Love", icon: "❤️" }, { code: 2, label: "Happy", icon: "😊" },
  { code: 3, label: "Sad", icon: "😢" }, { code: 4, label: "Worried", icon: "😟" }, { code: 5, label: "Surprised", icon: "😮" },
];
export function TippingSettings() {
  const { preferences: p, update } = useTippingPreferences();
  const me = useMe(), { protocol } = useServices();
  const ready = appreciationAvailable(protocol);
  return <Card title="Tipping">
    <p>Show your appreciation for others’ content with OSAT.</p>
    {!ready && <Notice>OSAT appreciation is awaiting activation on this network. You can choose your preferences now; reactions remain free until it is available.</Notice>}
    {!me && <p>Unlock your account to manage automatic tipping.</p>}
    <label className="tipping-toggle"><span><strong>Automatic reaction tipping</strong><small>Send OSAT when you add a reaction you’ve selected.</small></span>
      <input type="checkbox" role="switch" aria-label="Automatic reaction tipping" checked={p.enabled} disabled={!me} onChange={e => update({ enabled: e.target.checked })}/></label>
    <fieldset className="tipping-options" disabled={!me || !p.enabled}>
      <legend>Amount per reaction</legend>
      <div className="tipping-amounts">{TIP_AMOUNTS.map(amount => <label key={amount} className={p.amount === amount ? "selected" : ""}><input type="radio" name="tip-amount" value={amount} checked={p.amount === amount} onChange={() => update({ amount: amount as TipAmount })}/>{amount} OSAT</label>)}</div>
      <label className="tipping-toggle"><span>Tip for all reactions</span><input type="checkbox" role="switch" checked={p.allReactions} onChange={e => update({ allReactions: e.target.checked })}/></label>
      {!p.allReactions && <div className="tipping-reactions" role="group" aria-label="Reactions that send OSAT">{TIPPING_REACTIONS.map(reaction => <label key={reaction.code} className={p.reactions.includes(reaction.code) ? "selected" : ""}><input type="checkbox" checked={p.reactions.includes(reaction.code)} onChange={e => update({ reactions: e.target.checked ? [...p.reactions, reaction.code] : p.reactions.filter(code => code !== reaction.code) })}/><span aria-hidden="true">{reaction.icon}</span>{reaction.label}</label>)}</div>}
      {!p.allReactions && !p.reactions.length && <p className="hint">Select at least one reaction to send tips.</p>}
    </fieldset>
    <p className="hint">Each new matching reaction sends your selected amount. Removing a reaction sends nothing and does not refund earlier tips. Your own content is never tipped.</p>
    <p><Link to="/wallet">Manage OSAT in your wallet</Link></p>
  </Card>;
}
