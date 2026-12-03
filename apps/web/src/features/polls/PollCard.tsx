import { markdownText } from "../../util/markdownText";
import { useEffect, useMemo, useRef, useState } from "react";
import { hydrateContent, type ContentLoader, type PollDefinition, type PollView, type TransactionJson } from "@osp/sdk";
import type { PostView } from "../../api/indexer";
import { useServices } from "../../api/services";
import { Button, Notice } from "../../components/ui";
import { useCanAct, useSubmitContext } from "../session";
import { submitAction } from "../../tx/submit";
import { checkActionConfirmation, unknownActionTransaction } from "../../tx/confirmation";
import { bytesOf } from "../../util/bytes";
import { errorMessage } from "../../util/format";
import { PostMarkdown } from "../../components/PostMarkdown";

/** Feed responses carry a content-addressed reference, not the poll wording.
 * Open it alongside the ballot RPC so public text need not wait for that read.
 * The loader checks the fingerprint and hydrateContent keeps ledger fields intact.
 */
function usePollWording(definition: PollDefinition | undefined, load: ContentLoader | undefined) {
  const hosted = definition?.question.startsWith("osp:content:v1:");
  const scope = useMemo(() => ({}), [load, definition?.question, JSON.stringify(definition?.options)]);
  const [opened, setOpened] = useState<{ scope: object; wording?: Pick<PollDefinition, "question" | "options">; error?: string }>();
  useEffect(() => {
    if (!hosted || !definition) return;
    let active = true;
    if (!load) {
      setOpened({ scope, error: "Connect to content hosting to load this poll." });
      return;
    }
    void hydrateContent(definition, load).then(value => {
      if (active) setOpened({ scope, wording: { question: value.question, options: value.options } });
    }).catch(() => {
      if (active) setOpened({ scope, error: "This poll's text could not be loaded. Checking again automatically." });
    });
    return () => { active = false; };
  }, [scope, hosted]);
  if (!hosted) return { definition };
  const current = opened?.scope === scope ? opened : undefined;
  return { definition: current?.wording && definition ? { ...definition, ...current.wording } : undefined, error: current?.error };
}

export function PollCard({ post, onChanged }: { post: PostView; onChanged?: () => void }) {
  const { protocol } = useServices(), submit = useSubmitContext(), can = useCanAct();
  const viewer = submit?.signer.getAddress();
  const scope = useMemo(() => ({}), [protocol, post.postId, viewer]);
  const currentScope = useRef<object | undefined>(scope);
  currentScope.current = scope;
  const [opened, setOpened] = useState<{ scope: object; view: PollView | undefined }>();
  const view = opened?.scope === scope ? opened.view : undefined;
  const [selected, setSelected] = useState<number>();
  const [busy, setBusy] = useState(false), [error, setError] = useState<string>();
  const submitting = useRef<object | undefined>(undefined);
  type AnswerOutcome = { scope: object; option: number; status: "confirmed" | "pending"; transaction?: TransactionJson };
  const [outcome, setOutcome] = useState<AnswerOutcome>();
  const outcomeRef = useRef<AnswerOutcome | undefined>(undefined);
  const rememberOutcome = (value: AnswerOutcome | undefined) => { outcomeRef.current = value; setOutcome(value); };
  const [feedback, setFeedback] = useState<{ kind: "info" | "success"; message: string }>();
  const [checking, setChecking] = useState(false);
  const checkingRef = useRef<object | undefined>(undefined);
  const refreshPoll = useRef<(() => Promise<void>) | undefined>(undefined);
  const [clock, setClock] = useState(Date.now());
  useEffect(() => {
    let active = true, reading = false;
    currentScope.current = scope;
    setSelected(undefined); setError(undefined); setBusy(false); setFeedback(undefined); setChecking(false);
    submitting.current = undefined; checkingRef.current = undefined; rememberOutcome(undefined);
    const read = async () => {
      if (!protocol || reading) return;
      reading = true;
      try {
        const current = await protocol.reads.publications.get_poll({ post_id: bytesOf(post.postId), ...(viewer && { viewer }) });
        if (active) {
          setOpened({ scope, view: current }); setClock(Date.now()); setError(undefined);
          const saved = outcomeRef.current;
          if (saved?.scope === scope && saved.status === "confirmed" && current?.ballot?.option === saved.option) rememberOutcome(undefined);
        }
      } catch (e) {
        if (active) {
          if (outcomeRef.current?.scope === scope && outcomeRef.current.status === "confirmed")
            setFeedback({ kind: "success", message: "Answer confirmed. Updated totals will appear when the connection recovers." });
          else setError(errorMessage(e));
        }
      }
      finally { reading = false; }
    };
    refreshPoll.current = read;
    const refresh = () => { if (!document.hidden) void read(); };
    void read();
    const timer = setInterval(refresh, 15000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false; clearInterval(timer); document.removeEventListener("visibilitychange", refresh);
      if (currentScope.current === scope) currentScope.current = undefined;
      if (refreshPoll.current === read) refreshPoll.current = undefined;
    };
  }, [scope]);
  const record = view?.value ?? post.poll;
  const wording = usePollWording(record?.definition, protocol?.contracts?.contentLoader);
  const closesAt = Number(record?.definition.closes_at);
  useEffect(() => {
    setClock(Date.now());
    if (!Number.isFinite(closesAt)) return;
    // A single deadline timer avoids re-rendering every poll every second.
    // Reschedule far-future dates beyond the browser's maximum timer delay.
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      const remaining = closesAt - Date.now();
      if (remaining <= 0) { setClock(Date.now()); return; }
      timer = setTimeout(schedule, Math.min(remaining, 2_147_483_647));
    };
    schedule();
    return () => clearTimeout(timer);
  }, [closesAt]);
  if (!record) return null;
  if (!wording.definition) return <section className="poll-card" aria-label="Poll">
    {wording.error || error ? <Notice kind="error">{error || wording.error}</Notice> : <div role="status" aria-label="Loading poll">
      <span className="skeleton skeleton-line"/>
      {record.definition.options.map((_, i) => <div key={i} className="poll-option" aria-hidden="true"><span className="skeleton skeleton-line short"/></div>)}
    </div>}
  </section>;
  const poll = { ...record, definition: wording.definition };
  const closed = Math.max(clock, Number(view?.now ?? 0)) >= Number(poll.definition.closes_at);
  const saved = outcome?.scope === scope ? outcome : undefined;
  const previousAnswer = saved?.status === "confirmed" ? saved.option : view?.ballot?.option;
  const current = selected ?? previousAnswer;
  const pending = saved?.status === "pending";
  const notifyChanged = () => { try { void Promise.resolve(onChanged?.()).catch(() => {}); } catch { /* confirmation remains authoritative */ } };
  const answer = async () => {
    if (!submit || !can.ok || busy || pending || submitting.current === scope || !view?.value || current === undefined || current === previousAnswer || closed) return;
    submitting.current = scope;
    setBusy(true); setError(undefined); setFeedback({ kind: "info", message: "Preparing your answer…" });
    try {
      const op = await submit.client.ops.publications.answer_poll({ actor: submit.signer.getAddress(), post_id: bytesOf(post.postId), option: current });
      if (currentScope.current !== scope) return;
      await submitAction(submit, [op], { label: "Recording your poll answer", success: "Answer recorded.", onProgress: progress => {
        if (currentScope.current === scope) setFeedback({ kind: progress.stage === "confirmed" ? "success" : "info", message: progress.message });
      } });
      if (currentScope.current !== scope) return;
      rememberOutcome({ scope, option: current, status: "confirmed" });
      setSelected(undefined); setFeedback({ kind: "success", message: "Your answer is confirmed." });
      // A failed or stale totals read must not turn a confirmed vote into a failure
      // or offer the same vote again. Keep the confirmed choice until it is observed.
      void refreshPoll.current?.(); notifyChanged();
    } catch (e) {
      if (currentScope.current === scope) {
        const transaction = unknownActionTransaction(e);
        if (transaction) {
          rememberOutcome({ scope, option: current, status: "pending", transaction });
          setFeedback({ kind: "info", message: "Your answer was sent. Confirmation is still pending; check its status before voting again." });
        } else { setFeedback(undefined); setError(errorMessage(e)); }
      }
    } finally {
      if (submitting.current === scope) submitting.current = undefined;
      if (currentScope.current === scope) setBusy(false);
    }
  };
  const check = async () => {
    if (!submit || !saved?.transaction || checkingRef.current === scope) return;
    checkingRef.current = scope; setChecking(true); setError(undefined);
    try {
      const status = await checkActionConfirmation(submit, saved.transaction);
      if (currentScope.current !== scope) return;
      if (status === "confirmed") {
        rememberOutcome({ scope, option: saved.option, status: "confirmed" }); setSelected(undefined);
        setFeedback({ kind: "success", message: "Your answer is confirmed." }); void refreshPoll.current?.(); notifyChanged();
      } else if (status === "reverted") {
        rememberOutcome(undefined); setFeedback(undefined); setError("The network rejected this answer. You can review your choice and try again.");
      } else setFeedback({ kind: "info", message: "Confirmation is still pending. Your answer has not been sent again." });
    } catch { if (currentScope.current === scope) setFeedback({ kind: "info", message: "Could not check confirmation yet. Your answer has not been sent again." }); }
    finally {
      if (checkingRef.current === scope) checkingRef.current = undefined;
      if (currentScope.current === scope) setChecking(false);
    }
  };
  return <section className="poll-card" aria-label="Poll">
    <div className="poll-question"><PostMarkdown text={poll.definition.question}/></div>
    <fieldset disabled={busy || pending || closed || !can.ok}><legend>Choose one answer</legend>
      {poll.definition.options.map((option, i) => {
        const count = poll.counts[i] ?? 0, percent = poll.participants ? Math.round(count * 100 / poll.participants) : 0;
        return <label className="poll-option" key={i}><span className="poll-option-label"><input type="radio" name={`poll-${post.postId}`} checked={current === i} onChange={() => { setSelected(i); setFeedback(undefined); }}/><span className="poll-option-text"><PostMarkdown text={option} inline/></span><span>{percent}% · {count}</span></span><progress value={count} max={Math.max(1, poll.participants)} aria-label={`${markdownText(option)}: ${count} answers`}/></label>;
      })}
    </fieldset>
    <p className="hint">{closed ? "Closed" : "Closes"} <time dateTime={new Date(Number(poll.definition.closes_at)).toISOString()}>{new Date(Number(poll.definition.closes_at)).toLocaleString()}</time></p>
    {!closed && <Button variant="primary" busy={busy} disabled={!can.ok || pending || !view?.value || current === undefined || current === previousAnswer} onClick={() => void answer()}>{busy ? "Saving answer…" : pending ? "Confirmation pending" : !view?.value ? "Checking poll…" : previousAnswer !== undefined ? "Change answer" : "Submit answer"}</Button>}
    {pending && <Button variant="ghost" busy={checking} onClick={() => void check()}>{checking ? "Checking confirmation…" : "Check status"}</Button>}
    {feedback && <Notice kind={feedback.kind}>{feedback.message}</Notice>}
    {!can.ok && <p className="hint">{can.reason}</p>}
    {error && <Notice kind="error">{error}</Notice>}
  </section>;
}
