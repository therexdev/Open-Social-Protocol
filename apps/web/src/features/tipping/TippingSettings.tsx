import { Link } from "react-router-dom";
import { appreciationAvailable, TIP_AMOUNTS, type TipAmount } from "@osp/sdk";
import { Card, Notice } from "../../components/ui";
import { useServices } from "../../api/services";
import { useMe } from "../session";
import { useTippingPreferences } from "./preferences";

export function TippingSettings() {
  const { preferences: p, update } = useTippingPreferences();
  const me = useMe(), { protocol } = useServices();
  const ready = appreciationAvailable(protocol);
  return <Card title="Appreciation">
    <p>Show your appreciation for others’ content with OSAT.</p>
    {!ready && <Notice>OSAT appreciation is awaiting activation on this network. You can choose your preferences now; reactions remain free until it is available.</Notice>}
    {!me && <p>Unlock your account to manage automatic tipping.</p>}
    <label className="tipping-toggle"><span><strong>Automatic appreciation tipping</strong><small>Send your chosen OSAT amount when you appreciate with a heart.</small></span>
      <input type="checkbox" role="switch" aria-label="Automatic appreciation tipping" checked={p.enabled} disabled={!me} onChange={e => update({ enabled: e.target.checked })}/></label>
    <fieldset className="tipping-options" disabled={!me || !p.enabled}>
      <legend>Amount per appreciation</legend>
      <div className="tipping-amounts">{TIP_AMOUNTS.map(amount => <label key={amount} className={p.amount === amount ? "selected" : ""}><input type="radio" name="tip-amount" value={amount} checked={p.amount === amount} onChange={() => update({ amount: amount as TipAmount })}/>{amount} OSAT</label>)}</div>
    </fieldset>
    <p className="hint">Each new heart sends your selected amount when tipping is enabled. Removing a heart sends nothing and does not refund earlier tips. Your own content is never tipped.</p>
    <p><Link to="/wallet">Manage OSAT in your wallet</Link></p>
  </Card>;
}
