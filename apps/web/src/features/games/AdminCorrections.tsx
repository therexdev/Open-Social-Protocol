import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import type { GameClaim } from "@osp/sdk";
import { useServices } from "../../api/services";
import { AccountLink, Button, Field, Notice } from "../../components/ui";
import { useSession } from "../session";
import { toast } from "../../stores/toasts";
import { correctGameClaim, type ClaimsClient, type ResultChange } from "./client";

export const resultLabel = (outcome: number) => ["Awaiting result", "Right", "Wrong", "Invalid", "Unconfirmed"][outcome] ?? "Unknown";

export function AdminCorrectionForm({ claim, game, onChanged }: { claim: GameClaim; game: ClaimsClient; onChanged: () => Promise<void> }) {
  const session = useSession(), { indexer } = useServices();
  const [outcome, setOutcome] = useState<"" | "yes" | "no" | "unconfirmed">("");
  const [reason, setReason] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const submitting = useRef(false);
  if (!session) return null;
  return <section className="claim-admin-form card"><h2>Admin correction</h2>
    <p>This replaces the scored result. Your reason will be public, and all earlier results will remain in the history.</p>
    <form onSubmit={async e => {
      e.preventDefault(); if (!outcome || submitting.current) return;
      submitting.current = true; setBusy(true); setError("");
      try {
        await correctGameClaim({ game, indexer, me: session.identity, keys: session.keys, claim, outcome, reason });
        toast("success", "Correction submitted", "Scores update after blockchain confirmation.");
        await onChanged(); setReason(""); setOutcome("");
      } catch (e) { setError(e instanceof Error ? e.message : "The correction could not be submitted."); }
      finally { submitting.current = false; setBusy(false); }
    }}>
      <fieldset disabled={busy}>
        <Field label="Correct result">{field => <select id={field} required value={outcome} onChange={e => setOutcome(e.target.value as typeof outcome)}><option value="">Choose a result</option><option value="yes">Claim was right</option><option value="no">Claim was wrong</option><option value="unconfirmed">Unconfirmed — no win or loss</option></select>}</Field>
        <Field label="Public reason">{field => <textarea id={field} required minLength={10} maxLength={2000} rows={4} value={reason} onChange={e => setReason(e.target.value)} placeholder="Explain the correction. Include a source link if it helps."/>}</Field>
        <Button type="submit" variant="primary" busy={busy} disabled={!outcome || reason.trim().length < 10}>Publish correction</Button>
      </fieldset>
    </form>{error && <Notice kind="error">{error}</Notice>}
  </section>;
}

export function ResultHistory({ entries, lib, more, loading, onMore }: { entries: ResultChange[]; lib: number; more: boolean; loading: boolean; onMore: () => void }) {
  if (!entries.length) return null;
  return <section className="claim-result-history card"><h2>Result history</h2><p>Earlier results and admin corrections stay on record.</p>
    <ol>{entries.map(({ previous, current, explanation }) => <li key={current.revision}>
      <strong>{current.admin_correction ? "Admin correction" : "Owner confirmation"}: {resultLabel(previous.outcome)} → {resultLabel(current.outcome)}</strong>
      <div><AccountLink account={current.actor}/> · {new Date(Number(current.resolved_at)).toLocaleString()} · {Number(current.block) <= lib ? "Confirmed" : "Confirming"}</div>
      {current.admin_correction && <p>{explanation || "The public correction reason is temporarily unavailable."}</p>}
      {previous.actor && <div>Previous result by <AccountLink account={previous.actor}/>{previous.resolved_at !== "0" && <> · {new Date(Number(previous.resolved_at)).toLocaleString()}</>}</div>}
      <div className="result-history-links">{previous.resolution_post && <Link to={`/post/${encodeURIComponent(previous.resolution_post)}`}>Earlier result post</Link>}{current.resolution_post && <Link to={`/post/${encodeURIComponent(current.resolution_post)}`}>{current.admin_correction ? "Correction post" : "Result post"}</Link>}</div>
    </li>)}</ol>{more && <Button busy={loading} variant="ghost" onClick={onMore}>Earlier results</Button>}
  </section>;
}
