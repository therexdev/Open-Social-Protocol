import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { GAME_DAY, claimSchedule, callResult, gameStatus, type GameClaim, type GameChoice, type GameRecord, type RivalRecord } from "@osp/sdk";
import { useServices } from "../../api/services";
import { useVault } from "../../vault/context";
import { useSession, useSubmitContext } from "../session";
import { Avatar, Icon } from "../../components/Icon";
import { AccountLink, Button, Empty, Field, Notice, Spinner } from "../../components/ui";
import { useProfileName } from "../profile/useProfileName";
import { formatDateTime } from "../../util/format";
import { toast } from "../../stores/toasts";
import { answerGameClaim, checkPendingGame, claimPath, claimShareUrl, ClaimsClient, createGameClaim, pendingGameAction, retryPendingGame, resolveGameClaim, type LedgerHistory } from "./client";
import "./games.css";
import "./feed-card.css";
import { retryGameWithHigherAllowance } from "./client";
import { createPortal } from "react-dom";
import { AdminCorrectionForm, ResultHistory } from "./AdminCorrections";
import type { ResultChange, ResultAdminStatus } from "./client";
import { useSwipePresentation } from "./useSwipePresentation";

import { useClaimsClient } from "./useClaimsClient";
import { ClaimShareMenu } from "./ClaimShareMenu";
export { useClaimsClient } from "./useClaimsClient";
export { InlineClaim } from "./InlineClaim";

const message = (error: unknown) => error instanceof Error ? error.message : "The game could not connect. Please try again.";
const date = (time: number) => new Date(time).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
export const statusLabel = (c: GameClaim, now = Date.now()) => c.resultConfirming ? "Result confirming" : c.confirming ? "Confirming" : ({ open: "Open for predictions", locked: "Predictions locked", awaiting: "Awaiting result", resolved: c.resolution?.outcome === "yes" ? "Claim confirmed true" : "Claim confirmed false", invalid: "Invalid", unconfirmed: "Unconfirmed" })[gameStatus(c, now)];

export function GamesPage() {
  return <div className="page games-hub">
    <div className="games-tiles"><Link to="/games/claims" className="game-tile" aria-label="Open Claims game"><div className="game-tile-art" aria-hidden="true"><span className="game-art-orbit orbit-one"/><span className="game-art-orbit orbit-two"/><span className="game-art-card card-no"><Icon name="close" size={35}/></span><span className="game-art-card card-yes"><Icon name="check" size={38}/></span><span className="game-art-center"><Icon name="claims" size={58}/></span></div><div className="game-tile-body"><span className="game-tile-tag">The first Open Social game</span><h2>Claims</h2><p>Agree. Disagree. Or predict something else.</p><div className="game-tile-bottom"><span>Free to play</span><span className="btn btn-primary">Play Claims</span></div></div></Link></div>
  </div>;
}

function AccountGate() {
  const location = useLocation(), status = useVault(s => s.status);
  return <div className="claim-account-gate"><p>{status === "locked" ? "Unlock your account to make your call." : "Join Open Social to make your call and keep your record."}</p><Link className="btn btn-primary" to="/welcome" state={{ from: `${location.pathname}${location.search}` }}>{status === "locked" ? "Unlock account" : "Join Open Social"}</Link></div>;
}
export function PendingGameNotice({ onChanged, compact = false }: { onChanged?: (claimId?: string) => void; compact?: boolean }) {
  const ctx = useSubmitContext(), [, setVersion] = useState(0), [checking, setChecking] = useState(false), [error, setError] = useState("");
  const pending = pendingGameAction(ctx?.signer.getAddress(), ctx?.client.chainId);
  const busy = useRef(false), latest = useRef({ ctx, onChanged }); latest.current = { ctx, onChanged };
  const check = useCallback(async (retry: boolean | "higher" = false, automatic = false) => {
    const { ctx, onChanged } = latest.current;
    if (!ctx || busy.current) return;
    const saved = pendingGameAction(ctx.signer.getAddress(), ctx.client.chainId);
    if (!saved) return;
    busy.current = true; setChecking(true); if (!automatic) setError("");
    try {
      const status = await (retry === "higher" ? retryGameWithHigherAllowance(ctx) : retry ? retryPendingGame(ctx) : checkPendingGame(ctx));
      setVersion(v => v + 1);
      if (status !== "pending") {
        toast(status === "confirmed" ? "success" : "error", status === "confirmed" ? "Your game action was included" : "The game action was rejected");
        onChanged?.(status === "confirmed" ? saved.claimId : undefined);
      }
    } catch (e) { if (!automatic) setError(message(e)); }
    finally { busy.current = false; setChecking(false); }
  }, []);
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(() => { if (!document.hidden) void check(false, true); }, 5000);
    return () => clearInterval(timer);
  }, [pending?.transaction.id, pending?.account, pending?.chainId, check]);
  if (!pending || !ctx) return null;
  const notice = <Notice kind="info"><strong>{pending.insufficientRc ? "Your claim needs a higher Mana allowance." : "Checking your claim’s confirmation…"}</strong><p>Status updates automatically. Your saved action is retained.</p>
    <Button busy={checking} onClick={() => void check()}>Check status</Button>
    <Button disabled={checking} onClick={() => void check(pending.insufficientRc ? "higher" : true)}>{pending.insufficientRc ? "Retry with higher allowance" : "Retry saved transaction"}</Button>
    <p className="hint">{pending.insufficientRc ? "After the sponsor update, retry your saved claim with a higher allowance. Its prediction and dates stay fixed." : "Retry sends the saved transaction."} Only one version of this action can execute.</p>
    <details><summary>Transaction details</summary>{[pending.transaction, ...(pending.previousTransactions ?? [])].map(tx => <div key={tx.id}><code style={{ overflowWrap: "anywhere" }}>{tx.id}</code></div>)}</details>
    {error && <p>{error}</p>}</Notice>;
  return compact ? <details className="claims-pending-popover"><summary><Icon name="clock" size={16}/>{pending.insufficientRc ? "Claim needs attention" : "Checking your last call"}<span>View</span></summary>{notice}</details> : notice;
}

export function ClaimCard({ claim, onChanged, onAdvanced, onSkipped, swipe = false, compact = false, showGuide = false, onGuideDone, feed = false }: { claim: GameClaim; onChanged?: () => void; onAdvanced?: () => void; onSkipped?: () => void; swipe?: boolean; compact?: boolean; showGuide?: boolean; onGuideDone?: () => void; feed?: boolean }) {
  const game = useClaimsClient(), ctx = useSubmitContext(), account = useVault(s => s.session?.identity.account), navigate = useNavigate(), name = useProfileName(claim.author);
  const [busy, setBusy] = useState<GameChoice>(), [error, setError] = useState(""), [offset, setOffset] = useState(0);
  const inFlight = useRef(false), gesture = useRef<{ id: number; x: number; y: number; horizontal: boolean; cancelled: boolean } | undefined>(undefined);
  const surface = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLElement>(null), [feedGuide, setFeedGuide] = useState(true), drag = useRef(0);
  const now = Math.max(Date.now(), game?.now ?? 0), status = gameStatus(claim, now), open = status === "open", total = claim.agrees + claim.disagrees;
  const presentation = useSwipePresentation(surface, swipe && (feed ? feedGuide && open && !claim.viewerChoice && !claim.textUnavailable : showGuide), feed ? () => setFeedGuide(false) : onGuideDone, feed ? frame : undefined);
  const mine = claim.viewerChoice ? callResult(claim, claim.viewerChoice, now) : undefined;
  const vote = async (choice: GameChoice) => {
    if (!game || !ctx || !open || busy || inFlight.current || choice === claim.viewerChoice || claim.textUnavailable || choice === "disagree" && account === claim.author) return;
    inFlight.current = true; setBusy(choice); setError("");
    const movement = swipe ? presentation.dismiss(choice, drag.current) : Promise.resolve();
    try {
      await Promise.all([answerGameClaim(game, ctx, claim, choice, account), movement]);
      if (!swipe) toast("success", `You ${choice === "agree" ? "agreed" : "disagreed"} with ${name}`, "Your call is on Koinos and is awaiting final confirmation.");
      onChanged?.();
      if (feed) await presentation.restore();
      onAdvanced?.();
    }
    catch (e) { if (swipe) await presentation.restore(); setError(message(e)); } finally { inFlight.current = false; setBusy(undefined); setOffset(0); drag.current = 0; }
  };
  const eligible = open && !!account && !busy && !claim.textUnavailable;
  const hint = presentation.feedback ?? (swipe && Math.abs(offset) > 35 ? { choice: offset > 0 ? "agree" as const : "disagree" as const, tutorial: false } : undefined);
  const feedback = hint && <div className={`claim-swipe-feedback${feed ? " claim-feed-feedback" : ""} feedback-${hint.choice}`} role="status" key={`${hint.tutorial}:${hint.choice}`}><Icon name={hint.choice === "agree" ? "check" : "close"} size={30}/><strong>{hint.choice === "agree" ? "Agree" : "Disagree"}</strong>{hint.tutorial && <span>Swipe {hint.choice === "agree" ? "right" : "left"}</span>}</div>;
  return <article ref={frame} data-no-swipe={swipe ? true : undefined} className={`claim-card${feed ? " claim-card-feed" : ""}${compact ? " claim-card-compact" : ""}${swipe ? " claim-card-swipe" : ""}`} aria-label={`Prediction by ${name}`} onPointerDownCapture={swipe ? e => { const action = (e.target as Element).closest("a,button,input,textarea,select"); if (!feed || action) { if (action?.matches("a,button")) action.setPointerCapture?.(e.pointerId); presentation.interrupt(); } } : undefined}>
    {swipe && busy && <div className="claim-saving-call" role="status"><Spinner label="Saving your call…"/></div>}
    {swipe && feedback && (feed ? feedback : createPortal(feedback, document.body))}
    <div ref={surface} className={`claim-card-surface${offset ? " is-dragging" : ""}${claim.statement.length > 220 ? " claim-long-text" : ""}`} style={{ "--claim-drag": `${offset}px`, "--claim-rotation": `${offset / 24}deg` } as CSSProperties}
      tabIndex={swipe ? 0 : undefined} aria-label={swipe ? "Prediction card. Right to agree, left to disagree." : undefined}
      onKeyDown={e => { if (!swipe || e.target !== e.currentTarget || !eligible) return; if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); void vote(e.key === "ArrowRight" ? "agree" : "disagree"); } }}
      onPointerDown={e => { if (!swipe || !eligible || e.button !== 0 || (e.target as Element).closest("a,button,input,textarea,select")) return; gesture.current = { id: e.pointerId, x: e.clientX, y: e.clientY, horizontal: false, cancelled: false }; }}
      onPointerMove={e => { const g = gesture.current; if (!g || g.id !== e.pointerId || g.cancelled) return; const dx = e.clientX - g.x, dy = e.clientY - g.y; if (!g.horizontal) { if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) { g.cancelled = true; return; } if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.3) { g.horizontal = true; presentation.interrupt(); e.currentTarget.setPointerCapture?.(e.pointerId); } } if (g.horizontal) { drag.current = Math.max(-180, Math.min(180, dx)); setOffset(drag.current); } }}
      onPointerUp={e => { const g = gesture.current; if (!g || g.id !== e.pointerId) return; gesture.current = undefined; const dx = e.clientX - g.x; if (g.horizontal && !g.cancelled && Math.abs(dx) >= 90) void vote(dx > 0 ? "agree" : "disagree"); setOffset(0); drag.current = 0; }}
      onPointerCancel={() => { gesture.current = undefined; setOffset(0); drag.current = 0; }}>
      <header className="claim-card-header"><div className="claim-person"><Avatar account={claim.author} name={name}/><div><AccountLink account={claim.author} name={name}/><span>made a claim · {date(claim.createdAt)}</span></div></div><span className={`claim-state state-${status}`}>{statusLabel(claim, now)}</span></header>
      {claim.parentId && <Link className="claim-response-link" to={claimPath(claim.parentId)}><Icon name="message" size={15}/> An independent claim in response</Link>}
      <div className="claim-card-copy">
      {swipe ? <h2 className="claim-statement">{claim.statement}</h2> : <Link className="claim-statement-link" to={claimPath(claim.id)}><h2 className="claim-statement">{claim.statement}</h2></Link>}
      {claim.argument && <p className="claim-argument">{claim.argument.length > (compact ? 200 : 480) ? claim.argument.slice(0, compact ? 200 : 480) + "…" : claim.argument}</p>}
      </div>
      <div className="claim-dates"><div><Icon name="clock" size={17}/><span>{open ? "Calls close" : "Calls closed"}<strong title={formatDateTime(String(claim.closesAt))}>{date(claim.closesAt)}</strong></span></div><div><Icon name="badge" size={17}/><span>Confirmation date<strong title={formatDateTime(String(claim.confirmsAt))}>{date(claim.confirmsAt)}</strong></span></div></div>
      <div className="claim-split" aria-label={`${claim.agrees} accounts agree and ${claim.disagrees} accounts disagree`}><div className="claim-split-labels"><span>{claim.disagrees} disagree</span><span>{claim.agrees} agree</span></div><div className="claim-split-track"><span style={{ width: `${total ? claim.disagrees / total * 100 : 50}%` }}/></div><span className="claim-accounts">{total} {total === 1 ? "account" : "accounts"}</span></div>
      {claim.viewerChoice && <p className={`claim-your-call call-${mine}`}><Icon name={mine === "wrong" ? "close" : mine === "right" ? "check" : "profile"} size={17}/>{claim.author === account ? "Your prediction" : `You ${claim.viewerChoice === "agree" ? "agreed" : "disagreed"} with ${name}`}{mine === "right" ? " · You were right" : mine === "wrong" ? " · You were wrong" : (mine === "invalid" || mine === "unconfirmed") ? " · No result scored" : ""}</p>}
      {claim.resolution && <div className="claim-result"><strong>{claim.resolution.adminCorrection && <span className="claim-admin-badge">Admin corrected</span>}{claim.resolution.outcome === "yes" ? "This claim was true." : claim.resolution.outcome === "no" ? "This claim was false." : claim.resolution.outcome === "unconfirmed" ? claim.resolution.adminCorrection ? "Unconfirmed — no win or loss." : "Unconfirmed — the owner did not confirm in time." : "This claim is invalid."}</strong>{claim.resolution.explanation && <p>{claim.resolution.explanation}</p>}{/^https:\/\//.test(claim.resolution.evidenceUrl) && <a href={claim.resolution.evidenceUrl} target="_blank" rel="noreferrer noopener">View the evidence</a>}<span>{claim.resolution.automatic ? "Expired without a recorded result" : <>Resolved by <AccountLink account={claim.resolution.resolver}/>{claim.resolution.resolver === claim.author ? " · Claim author" : ""}</>}</span></div>}
      <div className="claim-actions"><Button className="claim-disagree" aria-pressed={claim.viewerChoice === "disagree"} disabled={!eligible || claim.viewerChoice === "disagree" || account === claim.author} busy={busy === "disagree"} onClick={() => void vote("disagree")}><Icon name="close"/>Disagree</Button>{!swipe && <Button className="claim-make" onClick={() => navigate(`/games/claims/new?replyTo=${encodeURIComponent(claim.id)}`)}><Icon name="edit"/><span>Make a Claim</span></Button>}<Button className="claim-agree" aria-pressed={claim.viewerChoice === "agree"} disabled={!eligible || claim.viewerChoice === "agree"} busy={busy === "agree"} onClick={() => void vote("agree")}><Icon name="check"/>Agree</Button></div>
      {!account && <AccountGate/>}
      {feed && presentation.staticGuide && <p className="claim-static-guide">Swipe right to Agree · left to Disagree</p>}
      <footer className="claim-card-footer">{feed && <Button className="claim-create-small" disabled={!!busy} onClick={() => navigate(`/games/claims/new?replyTo=${encodeURIComponent(claim.id)}`)}><Icon name="plus" size={15}/>Make a Claim</Button>}<Link to={claimPath(claim.id)}>{swipe ? "Details" : "Claim & history"}</Link>{feed && <Link to={`/post/${claim.id}`} aria-label="Open discussion" title="Open discussion"><Icon name="message" size={17}/></Link>}{swipe && onSkipped && <Button variant="ghost" disabled={!!busy} onClick={onSkipped}>Skip</Button>}<ClaimShareMenu claim={claim}/></footer>
      {error && <Notice kind="error">{error}</Notice>}
    </div>
    {swipe && !feed && <div className="claim-play-tools">
      <Button className="claim-create-small" disabled={!!busy} onClick={() => navigate(`/games/claims/new?replyTo=${encodeURIComponent(claim.id)}`)}><Icon name="plus" size={17}/>Make a Claim</Button>
      <Button variant="ghost" className="claim-replay-guide" aria-label="Replay swipe guide" title="Replay swipe guide" disabled={!!busy} onClick={presentation.replay}><Icon name="refresh" size={17}/></Button>
      {presentation.staticGuide && <span className="claim-static-guide">Swipe right to Agree · left to Disagree</span>}
    </div>}
  </article>;
}

function useClaimList(mode: "play" | "authored" | "calls", refreshKey: number) {
  const game = useClaimsClient(), account = useVault(s => s.session?.identity.account), [items, setItems] = useState<GameClaim[]>([]), [cursor, setCursor] = useState<string | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState("");
  const version = useRef(0), pending = useRef(false);
  const load = useCallback(async (after?: string) => {
    if (pending.current) return;
    const token = version.current; pending.current = true; setLoading(true); setError("");
    try { if (!game) throw Error("Connect to Open Social in Settings to play."); if (mode !== "play" && !account) { setItems([]); setCursor(null); return; }
      const page = mode === "calls" ? await game.calls(account!, after) : await game.list({ cursor: after, viewer: account, ...(mode === "authored" && { author: account }) });
      if (token === version.current) { setItems(previous => after ? [...previous, ...page.items.filter(c => !previous.some(p => p.id === c.id))] : page.items); setCursor(page.nextCursor); }
    } catch (e) { if (token === version.current) setError(message(e)); } finally { if (token === version.current) { pending.current = false; setLoading(false); } }
  }, [game, account, mode]);
  useEffect(() => { version.current++; pending.current = false; setItems([]); void load(); return () => { version.current++; pending.current = false; }; }, [load, refreshKey]);
  return { items, cursor, loading, error, load, setItems };
}
export function ClaimsPage() {
  const [params] = useSearchParams(), tab = ["claims", "calls", "records"].includes(params.get("tab") ?? "") ? params.get("tab")! : "play", [refresh, setRefresh] = useState(0), [skipped, setSkipped] = useState<Set<string>>(() => new Set()), account = useVault(s => s.session?.identity.account);
  const mode = tab === "claims" ? "authored" : tab === "calls" ? "calls" : "play";
  const list = useClaimList(mode, refresh), game = useClaimsClient();
  const active = list.items.find(c => !skipped.has(c.id) && gameStatus(c, Math.max(Date.now(), game?.now ?? 0)) === "open" && !c.viewerChoice && !c.textUnavailable);
  const [filter, setFilter] = useState("all"), [showGuide, setShowGuide] = useState(true);
  useEffect(() => { if (tab !== "play" || list.loading || list.error || !list.cursor) return; if (list.items.filter(c => !skipped.has(c.id) && !c.viewerChoice && gameStatus(c) === "open").length < 3) void list.load(list.cursor); }, [tab, skipped, list.items, list.cursor, list.loading, list.error]);
  return <div className={`page claims-page${tab === "play" ? " claims-immersive-play" : ""}`}>
    <PendingGameNotice compact={tab === "play"} onChanged={() => setRefresh(v => v + 1)}/>
    {tab === "records" ? (params.get("account") || account) ? <><p className="game-record-note">Prediction record for <AccountLink account={params.get("account") || account!}/></p><GameRecords account={params.get("account") || account!}/></> : <AccountGate/> : <>
      {list.error && <Notice kind="error">{list.error}<Button variant="ghost" onClick={() => void list.load()}>Try again</Button></Notice>}
      {list.loading && list.items.length === 0 && <Spinner label="Loading claims from Koinos"/>}
      {tab !== "play" && !account && <AccountGate/>}
      {tab === "play" ? <div className="claims-play" aria-label="Swipe predictions">
        {active ? <ClaimCard key={active.id} claim={active} swipe showGuide={showGuide} onGuideDone={() => setShowGuide(false)} onSkipped={() => setSkipped(v => new Set(v).add(active.id))} onChanged={() => { void game?.get(active.id, account).then(c => list.setItems(items => items.map(v => v.id === c.id ? c : v))).catch(() => {}); }} onAdvanced={() => setSkipped(v => new Set(v).add(active.id))}/> : !list.loading && !list.error && <div className="claims-empty"><span className="claims-empty-icon"><Icon name="claims" size={42}/></span><h2>{list.items.length ? "You’re all caught up." : "Who’s making the first call?"}</h2><p>{list.items.length ? "Your calls are saved. Come back for new predictions or publish one of your own." : "Write your prediction, choose its confirmation date, and invite people to agree or disagree."}</p><Link className="btn btn-primary" to="/games/claims/new">Make a Claim</Link><Button variant="ghost" onClick={() => setRefresh(v => v + 1)}>Check for new claims</Button>{skipped.size > 0 && <Button variant="ghost" onClick={() => setSkipped(new Set())}>Revisit skipped claims</Button>}</div>}

      </div> : <>
        {tab === "calls" && <div className="game-result-filters" role="group" aria-label="Filter your calls">{["all", "right", "wrong", "pending", "unconfirmed", "invalid"].map(f => <Button key={f} aria-pressed={filter === f} variant="ghost" onClick={() => setFilter(f)}>{f === "all" ? "All calls" : f[0]!.toUpperCase() + f.slice(1)}</Button>)}</div>}
        <div className="claims-list">{list.items.filter(c => tab !== "calls" || filter === "all" || c.viewerChoice && callResult(c, c.viewerChoice) === filter).map(c => <ClaimCard key={c.id} claim={c} compact onChanged={() => setRefresh(v => v + 1)}/>)}</div>
        {!list.loading && !list.error && account && list.items.length === 0 && <Empty>{tab === "claims" ? "Your predictions will appear here when you publish your first claim." : "Your agreements and disagreements will appear here after your first call."}</Empty>}
      </>}
      {tab !== "play" && list.cursor && <Button busy={list.loading} onClick={() => void list.load(list.cursor!)}>Load more claims</Button>}
    </>}
  </div>;
}

function RivalCard({ rival }: { rival: RivalRecord }) {
  const [open, setOpen] = useState(false), name = useProfileName(rival.account);
  return <article className="game-rival"><div className="game-rival-person"><Avatar account={rival.account} name={name}/><div><span>Your record with</span><AccountLink account={rival.account} name={name}/></div><Button variant="ghost" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide calls" : "View calls"}</Button></div><div className="game-rival-score"><div><strong>{rival.wins}</strong><span>You right<br/>{name} wrong</span></div><span className="rival-versus">vs</span><div><strong>{rival.losses}</strong><span>{name} right<br/>You wrong</span></div></div><div className="game-rival-ties"><span>Both right <strong>{rival.bothRight}</strong></span><span>Both wrong <strong>{rival.bothWrong}</strong></span><span>Pending <strong>{rival.pending}</strong></span><span>Unconfirmed <strong>{rival.unconfirmed}</strong></span>{rival.invalid > 0 && <span>Invalid <strong>{rival.invalid}</strong></span>}</div>{open && <ul className="rival-rounds">{rival.rounds.map((r, i) => <li key={`${r.claimId}:${r.otherClaimId ?? ""}:${i}`}><Link to={claimPath(r.claimId)}>{r.result === "wins" ? "You were right" : r.result === "losses" ? `${name} was right` : r.result === "bothRight" ? "Both right" : r.result === "bothWrong" ? "Both wrong" : r.result === "invalid" ? "Invalid" : r.result === "unconfirmed" ? "Unconfirmed" : "Awaiting result"}</Link>{r.otherClaimId && <Link to={claimPath(r.otherClaimId)}>Competing independent claim</Link>}</li>)}</ul>}</article>;
}
export function GameRecords({ account }: { account: string }) {
  const game = useClaimsClient(), [record, setRecord] = useState<GameRecord>(), [error, setError] = useState(""), [refresh, setRefresh] = useState(0);
  useEffect(() => { const controller = new AbortController(); setRecord(undefined); setError(""); if (game) void game.records(account, controller.signal).then(r => { if (!controller.signal.aborted) setRecord(r.record); }).catch(e => { if (!controller.signal.aborted) setError(message(e)); }); return () => controller.abort(); }, [game, account, refresh]);
  if (error) return <Notice kind="error">{error}<Button onClick={() => setRefresh(v => v + 1)}>Try again</Button></Notice>;
  if (!record) return <Spinner label="Reading your prediction record"/>;
  return <section className="game-records"><div className="game-scoreboard">{([{ label: "Right calls", value: record.calls.right, className: "score-right" }, { label: "Wrong calls", value: record.calls.wrong, className: "score-wrong" }, { label: "Pending", value: record.calls.pending }, { label: "Unconfirmed", value: record.calls.unconfirmed }, ...(record.calls.invalid ? [{ label: "Invalid", value: record.calls.invalid }] : [])]).map(s => <div key={s.label} className={s.className}><strong>{s.value}</strong><span>{s.label}</span></div>)}</div><p className="game-record-note">Your last call before voting closes determines your result. Earlier calls remain in the history. Independent counterclaims are scored against their own outcomes.</p><h2>You and your people</h2>{record.rivals.length ? <div className="game-rivals">{record.rivals.map(r => <RivalCard key={r.account} rival={r}/>)}</div> : <Empty>Agree, disagree, or make an independent claim in response to someone. Your record with each person will appear here.</Empty>}<Button variant="ghost" onClick={() => setRefresh(v => v + 1)}><Icon name="refresh"/>Refresh record</Button></section>;
}

const localTime = (time: number) => { const d = new Date(time); return new Date(time - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
export function NewClaimPage() {
  const game = useClaimsClient(), session = useSession(), { indexer } = useServices(), navigate = useNavigate(), [params] = useSearchParams(), parentId = params.get("replyTo") || undefined;
  const [parent, setParent] = useState<GameClaim>(), [statement, setStatement] = useState(""), [confirms, setConfirms] = useState(() => localTime(Date.now() + 37 * GAME_DAY + 60000)), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const attempt = useRef(crypto.getRandomValues(new Uint8Array(16))), lock = useRef(false);
  useEffect(() => { let alive = true; if (parentId && game) void game.get(parentId).then(c => { if (alive) setParent(c); }).catch(e => { if (alive) setError(message(e)); }); return () => { alive = false; }; }, [game, parentId]);
  if (!session) return <div className="page"><AccountGate/></div>;
  const savedAction = pendingGameAction(session.identity.signer.getAddress(), game?.protocol.chainId);
  const now = Math.max(Date.now(), game?.now ?? 0);
  let timing: ReturnType<typeof claimSchedule> | undefined;
  try { timing = claimSchedule(new Date(confirms).getTime(), now); } catch { /* Validation explains an invalid date on submit. */ }
  const submit = async (event: FormEvent) => {
    event.preventDefault(); if (!game || lock.current) return; lock.current = true; setBusy(true); setError("");
    try { const id = await createGameClaim({ game, indexer, me: session.identity, keys: session.keys, attemptId: attempt.current, input: { statement, confirmsAt: new Date(confirms).getTime(), parentId } }); toast("success", "Your claim was published", "Your prediction and dates are fixed."); navigate(claimPath(id)); }
    catch (e) { if (!pendingGameAction(session.identity.signer.getAddress(), game.protocol.chainId)) setError(message(e)); } finally { lock.current = false; setBusy(false); }
  };
  return <div className="page claim-compose">
    <header className="claim-compose-title"><h1>Make a Claim</h1></header>
    {parentId && <div className="claim-parent-context"><Icon name="message"/><div><span>In response to {parent && <AccountLink account={parent.author}/>}</span><p>{parent?.statement ?? "Loading the original claim…"}</p><small>Your prediction has its own dates, votes and result.</small></div></div>}
    <form className="claim-compose-form" onSubmit={e => void submit(e)}><fieldset disabled={busy}>
      <Field label="Prediction" hint="Write a statement people can Agree or Disagree with.">{id => <textarea id={id} value={statement} onChange={e => setStatement(e.target.value)} minLength={10} maxLength={500} required rows={4} placeholder="By this date, I predict that…"/>}</Field>
      <Field label="Confirmation date" hint={`Allow at least 24 hours of voting, followed by 7 days before confirmation. Times: ${Intl.DateTimeFormat().resolvedOptions().timeZone}.`}>{id => <input id={id} type="datetime-local" value={confirms} min={localTime(now + 8 * GAME_DAY + 60000)} onChange={e => setConfirms(e.target.value)} required/>}</Field>
      {timing && <p className="hint claim-automatic-dates">Voting closes automatically: <strong>{formatDateTime(String(timing.closesAt))}</strong>. Confirm your result by <strong>{formatDateTime(String(timing.expiresAt))}</strong>.</p>}
      <div className="claim-publish-terms"><Icon name="lock" size={18}/><p>Your prediction and dates are fixed when published. From the confirmation date, you have 14 days to confirm whether you were right or wrong. Otherwise, it closes as Unconfirmed and does not count as a win or loss. An admin may correct a result with a public reason; earlier results stay on record.</p></div>
      <div className="claim-form-actions"><Button type="submit" variant="primary" busy={busy} disabled={!game || !!savedAction || !!parentId && !parent}>{busy ? "Publishing claim…" : "Publish Claim"}</Button><Link className="btn btn-ghost" to="/games/claims">Cancel</Link></div>
    </fieldset></form>{error && <Notice kind="error">{error}</Notice>}<PendingGameNotice onChanged={id => { if (id) navigate(claimPath(id)); else setError("The previous game action was rejected. Review your claim and try again."); }}/>
  </div>;
}

export function ClaimPage() {
  const { id } = useParams(), game = useClaimsClient(), account = useVault(s => s.session?.identity.account), session = useSession(), { indexer } = useServices();
  const [claim, setClaim] = useState<GameClaim>(), [error, setError] = useState(""), [history, setHistory] = useState<LedgerHistory[]>([]), [cursor, setCursor] = useState("0"), [hasMore, setHasMore] = useState(false), [loadingHistory, setLoadingHistory] = useState(false), [related, setRelated] = useState<GameClaim[]>([]);
  const [outcome, setOutcome] = useState<"yes" | "no">("yes"), [busy, setBusy] = useState(false);
  const [admin, setAdmin] = useState<ResultAdminStatus>({enabled:false}), [results, setResults] = useState<ResultChange[]>([]), [resultsCursor, setResultsCursor] = useState("0"), [loadingResults, setLoadingResults] = useState(false);
  const version = useRef(0);
  const refresh = useCallback(async () => { if (!game || !id) return; const token = ++version.current; try { const c = await game.get(id, account); if (token === version.current) { setClaim(c); setError(""); } const status = await game.adminStatus().catch(() => ({enabled:false}));
      if (token === version.current) setAdmin(status);
      const [h, r, resultPage] = await Promise.all([game.history(id), game.list({ parentId: id, viewer: account }), game.resultHistory(id)]);
      if (token === version.current) { setResults(resultPage.values); setResultsCursor(resultPage.next_cursor); } if (token === version.current) { setHistory(h.values); setCursor(h.next_cursor); setHasMore(h.next_cursor !== "0"); setRelated(r.items); } } catch (e) { if (token === version.current) setError(message(e)); } }, [game, id, account]);
  useEffect(() => { setClaim(undefined); setHistory([]); setRelated([]); setAdmin({enabled:false}); setResults([]); setResultsCursor("0"); setLoadingResults(false); void refresh(); const timer = setInterval(() => { if (!document.hidden) void refresh(); }, 20000); return () => { version.current++; clearInterval(timer); }; }, [refresh]);
  const canResolve = claim && game && !claim.resolution && !claim.resultConfirming && game.now >= claim.confirmsAt && game.now < claim.expiresAt && account === (claim.rulesVersion === 2 ? claim.author : claim.resolver);
  return <div className="page claim-detail"><PendingGameNotice onChanged={() => void refresh()}/>{error && <Notice kind="error">{error}<Button variant="ghost" onClick={() => void refresh()}>Try again</Button></Notice>}{!claim && !error && <Spinner label="Opening claim"/>}{claim && <><ClaimCard claim={claim} onChanged={() => void refresh()}/><p className="claim-resolution-authority">Claim owner: <AccountLink account={claim.author}/>. The owner confirms whether they were right or wrong. Confirmation deadline: {formatDateTime(String(claim.expiresAt))}.</p>
      {canResolve && session && <section className="claim-resolution-form card"><h2>Were you right or wrong?</h2><p>Your confirmation is public and can only be recorded once. Any admin correction will keep your original result in the history.</p><form onSubmit={async e => { e.preventDefault(); if (busy) return; setBusy(true); try { await resolveGameClaim({ game, indexer, me: session.identity, keys: session.keys, claim, outcome }); toast("success", "Result submitted", "It will count in records after final confirmation."); await refresh(); } catch (err) { setError(message(err)); } finally { setBusy(false); } }}><Field label="Your result">{field => <select id={field} value={outcome} onChange={e => setOutcome(e.target.value as typeof outcome)}><option value="yes">I was right</option><option value="no">I was wrong</option></select>}</Field><Button type="submit" variant="primary" busy={busy}>Confirm result</Button></form></section>}
      {game && admin.enabled && account === admin.account && game.now >= claim.confirmsAt && !claim.resultConfirming && <AdminCorrectionForm key={`${claim.id}:${claim.resultRevision}`} claim={claim} game={game} onChanged={refresh}/>}
      <ResultHistory entries={results} lib={game?.lib ?? 0} more={resultsCursor !== "0"} loading={loadingResults} onMore={() => { if (!game || !id || loadingResults) return; const token = version.current; setLoadingResults(true); void game.resultHistory(id, resultsCursor).then(page => { if (token === version.current) { setResults(v => [...v, ...page.values]); setResultsCursor(page.next_cursor); } }).catch(e => { if (token === version.current) setError(message(e)); }).finally(() => setLoadingResults(false)); }}/>
      <section className="claim-history card"><h2>Every call stays on record</h2><p>First answers, changes of mind, and final calls. The latest call before the deadline determines the result.</p>{history.length === 0 ? <Empty>No calls yet.</Empty> : <ol>{history.map((entry, i) => <li key={`${entry.block}:${entry.at}:${entry.value.actor}:${i}`}><Avatar account={entry.value.actor}/><div><AccountLink account={entry.value.actor}/><span>{entry.value.changes ? "changed to " : "predicted "}<strong>{entry.value.option === 0 ? "Agree" : "Disagree"}</strong></span><time>{new Date(Number(entry.at)).toLocaleString()}</time></div><span className="claim-history-finality">{Number(entry.block) <= (game?.lib ?? 0) ? "Confirmed" : "Confirming"}</span></li>)}</ol>}{hasMore && <Button busy={loadingHistory} onClick={async () => { if (!game || !id) return; setLoadingHistory(true); try { const h = await game.history(id, cursor); setHistory(v => [...v, ...h.values]); setCursor(h.next_cursor); setHasMore(h.next_cursor !== "0"); } catch (e) { setError(message(e)); } finally { setLoadingHistory(false); } }}>Earlier calls</Button>}</section>
      <section className="claim-related"><div className="row"><h2>Other claims in this conversation</h2><Link className="btn btn-ghost" to={`/games/claims/new?replyTo=${encodeURIComponent(claim.id)}`}>Make a Claim</Link></div><p>Each has its own prediction, votes and outcome.</p>{related.length ? related.map(c => <ClaimCard key={c.id} claim={c} compact/>) : <Empty>No alternative claims yet.</Empty>}</section>
    </>}</div>;
}
