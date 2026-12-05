import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { GAME_DAY, GAME_WINDOWS, callResult, gameStatus, type ClaimInput, type GameClaim, type GameChoice, type GameRecord, type RivalRecord } from "@osp/sdk";
import { useServices } from "../../api/services";
import { useVault } from "../../vault/context";
import { useSession, useSubmitContext } from "../session";
import { Avatar, Icon } from "../../components/Icon";
import { AccountLink, Button, Empty, Field, Notice, Spinner } from "../../components/ui";
import { useProfileName } from "../profile/useProfileName";
import { formatDateTime } from "../../util/format";
import { toast } from "../../stores/toasts";
import { answerGameClaim, checkPendingGame, claimPath, claimShareUrl, ClaimsClient, createGameClaim, pendingGameAction, resolveGameClaim, type LedgerHistory } from "./client";
import "./games.css";

const clients = new WeakMap<object, ClaimsClient>();
export function useClaimsClient() {
  const { protocol } = useServices();
  return useMemo(() => { if (!protocol) return; let game = clients.get(protocol); if (!game) { game = new ClaimsClient(protocol); clients.set(protocol, game); } return game; }, [protocol]);
}
const message = (error: unknown) => error instanceof Error ? error.message : "The game could not connect. Please try again.";
const date = (time: number) => new Date(time).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
export const statusLabel = (c: GameClaim, now = Date.now()) => c.resultConfirming ? "Result confirming" : c.confirming ? "Confirming" : ({ open: "Open for predictions", locked: "Predictions locked", awaiting: "Awaiting result", resolved: c.resolution?.outcome === "yes" ? "Claim confirmed true" : "Claim confirmed false", invalid: "Invalid" })[gameStatus(c, now)];

export function GamesPage() {
  return <div className="page games-hub"><div className="games-heading"><span className="games-eyebrow">Open Social Games</span><h1>A little friendly competition.</h1><p>Make your call. Challenge your friends. See who was right.</p></div>
    <div className="games-tiles"><Link to="/games/claims" className="game-tile" aria-label="Open Claims game"><div className="game-tile-art" aria-hidden="true"><span className="game-art-orbit orbit-one"/><span className="game-art-orbit orbit-two"/><span className="game-art-card card-no"><Icon name="close" size={35}/></span><span className="game-art-card card-yes"><Icon name="check" size={38}/></span><span className="game-art-center"><Icon name="claims" size={58}/></span></div><div className="game-tile-body"><span className="game-tile-tag">The first Open Social game</span><h2>Claims</h2><p>Agree. Disagree. Or predict something else.</p><div className="game-tile-bottom"><span>Free to play</span><span className="btn btn-primary">Play Claims</span></div></div></Link></div>
    <p className="games-hub-note"><Icon name="people" size={19}/> Your predictions are part of your social world. Play here or make your call in the feed.</p>
  </div>;
}

function AccountGate() {
  const location = useLocation(), status = useVault(s => s.status);
  return <div className="claim-account-gate"><p>{status === "locked" ? "Unlock your account to make your call." : "Join Open Social to make your call and keep your record."}</p><Link className="btn btn-primary" to="/welcome" state={{ from: `${location.pathname}${location.search}` }}>{status === "locked" ? "Unlock account" : "Join Open Social"}</Link></div>;
}
export function PendingGameNotice({ onChanged }: { onChanged?: (claimId?: string) => void }) {
  const ctx = useSubmitContext(), [version, setVersion] = useState(0), [checking, setChecking] = useState(false), [error, setError] = useState("");
  const pending = pendingGameAction(ctx?.signer.getAddress(), ctx?.client.chainId);
  if (!pending || !ctx) return null;
  return <Notice kind="info"><strong>Your last call is still confirming.</strong><p>Check the existing transaction before sending another.</p><Button busy={checking} onClick={async () => { setChecking(true); setError(""); try { const result = await checkPendingGame(ctx); setVersion(version + 1); if (result === "pending") setError("Still waiting for the network. Your original transaction is retained."); else { toast(result === "confirmed" ? "success" : "error", result === "confirmed" ? "Your game action was included" : "The game action was rejected"); onChanged?.(result === "confirmed" ? pending.claimId : undefined); } } catch (e) { setError(message(e)); } finally { setChecking(false); } }}>Check status</Button>{error && <p>{error}</p>}</Notice>;
}

export function ClaimCard({ claim, onChanged, onAdvanced, swipe = false, compact = false }: { claim: GameClaim; onChanged?: () => void; onAdvanced?: () => void; swipe?: boolean; compact?: boolean }) {
  const game = useClaimsClient(), ctx = useSubmitContext(), account = useVault(s => s.session?.identity.account), navigate = useNavigate(), name = useProfileName(claim.author);
  const [busy, setBusy] = useState<GameChoice>(), [error, setError] = useState(""), [offset, setOffset] = useState(0);
  const inFlight = useRef(false), gesture = useRef<{ id: number; x: number; y: number; horizontal: boolean; cancelled: boolean } | undefined>(undefined);
  const now = Math.max(Date.now(), game?.now ?? 0), status = gameStatus(claim, now), open = status === "open", total = claim.agrees + claim.disagrees;
  const mine = claim.viewerChoice ? callResult(claim, claim.viewerChoice, now) : undefined;
  const vote = async (choice: GameChoice) => {
    if (!game || !ctx || !open || busy || inFlight.current || choice === claim.viewerChoice || claim.textUnavailable) return;
    inFlight.current = true; setBusy(choice); setError("");
    try { await answerGameClaim(game, ctx, claim, choice, account); toast("success", `You ${choice === "agree" ? "agreed" : "disagreed"} with ${name}`, "Your call is on Koinos and is awaiting final confirmation."); onChanged?.(); onAdvanced?.(); }
    catch (e) { setError(message(e)); } finally { inFlight.current = false; setBusy(undefined); setOffset(0); }
  };
  const eligible = open && !!account && !busy && !claim.textUnavailable;
  return <article className={`claim-card${compact ? " claim-card-compact" : ""}${swipe ? " claim-card-swipe" : ""}`} aria-label={`Prediction by ${name}`}>
    <div className="claim-card-surface" style={{ "--claim-drag": `${offset}px`, "--claim-rotation": `${offset / 24}deg` } as CSSProperties}
      tabIndex={swipe ? 0 : undefined} aria-label={swipe ? "Prediction card. Right to agree, left to disagree." : undefined}
      onKeyDown={e => { if (!swipe || e.target !== e.currentTarget || !eligible) return; if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); void vote(e.key === "ArrowRight" ? "agree" : "disagree"); } }}
      onPointerDown={e => { if (!swipe || !eligible || e.button !== 0 || (e.target as Element).closest("a,button,input,textarea,select")) return; gesture.current = { id: e.pointerId, x: e.clientX, y: e.clientY, horizontal: false, cancelled: false }; }}
      onPointerMove={e => { const g = gesture.current; if (!g || g.id !== e.pointerId || g.cancelled) return; const dx = e.clientX - g.x, dy = e.clientY - g.y; if (!g.horizontal) { if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) { g.cancelled = true; return; } if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.3) { g.horizontal = true; e.currentTarget.setPointerCapture?.(e.pointerId); } } if (g.horizontal) setOffset(Math.max(-180, Math.min(180, dx))); }}
      onPointerUp={e => { const g = gesture.current; gesture.current = undefined; const dx = e.clientX - (g?.x ?? e.clientX); if (g?.horizontal && !g.cancelled && Math.abs(dx) >= 90) void vote(dx > 0 ? "agree" : "disagree"); setOffset(0); }}
      onPointerCancel={() => { gesture.current = undefined; setOffset(0); }}>
      {swipe && Math.abs(offset) > 35 && <div className={`claim-swipe-stamp ${offset > 0 ? "stamp-agree" : "stamp-disagree"}`} aria-hidden="true">{offset > 0 ? "AGREE" : "DISAGREE"}</div>}
      <header className="claim-card-header"><div className="claim-person"><Avatar account={claim.author} name={name}/><div><AccountLink account={claim.author} name={name}/><span>made a claim · {date(claim.createdAt)}</span></div></div><span className={`claim-state state-${status}`}>{statusLabel(claim, now)}</span></header>
      {claim.parentId && <Link className="claim-response-link" to={claimPath(claim.parentId)}><Icon name="message" size={15}/> An independent claim in response</Link>}
      <Link className="claim-statement-link" to={claimPath(claim.id)}><h2 className="claim-statement">{claim.statement}</h2></Link>
      {claim.argument && <p className="claim-argument">{claim.argument.length > (compact ? 200 : 480) ? claim.argument.slice(0, compact ? 200 : 480) + "…" : claim.argument}</p>}
      <div className="claim-dates"><div><Icon name="clock" size={17}/><span>{open ? "Calls close" : "Calls closed"}<strong title={formatDateTime(String(claim.closesAt))}>{date(claim.closesAt)}</strong></span></div><div><Icon name="badge" size={17}/><span>Confirmation date<strong title={formatDateTime(String(claim.confirmsAt))}>{date(claim.confirmsAt)}</strong></span></div></div>
      {!claim.textUnavailable && <a className="claim-source" href={claim.sourceUrl} target="_blank" rel="noreferrer noopener"><Icon name="link" size={16}/><span>Source of truth<strong>{claim.sourceName}</strong></span></a>}
      <div className="claim-split" aria-label={`${claim.agrees} accounts agree and ${claim.disagrees} accounts disagree`}><div className="claim-split-labels"><span>{claim.disagrees} disagree</span><span>{claim.agrees} agree</span></div><div className="claim-split-track"><span style={{ width: `${total ? claim.disagrees / total * 100 : 50}%` }}/></div><span className="claim-accounts">{total} {total === 1 ? "account" : "accounts"} · {claim.votingDays}-day voting</span></div>
      {claim.viewerChoice && <p className={`claim-your-call call-${mine}`}><Icon name={mine === "wrong" ? "close" : mine === "right" ? "check" : "profile"} size={17}/>{claim.author === account ? "Your prediction" : `You ${claim.viewerChoice === "agree" ? "agreed" : "disagreed"} with ${name}`}{mine === "right" ? " · You were right" : mine === "wrong" ? " · You were wrong" : mine === "invalid" ? " · No result scored" : ""}</p>}
      {claim.resolution && <div className="claim-result"><strong>{claim.resolution.outcome === "yes" ? "This claim was true." : claim.resolution.outcome === "no" ? "This claim was false." : "This claim is invalid."}</strong><p>{claim.resolution.explanation}</p>{/^https:\/\//.test(claim.resolution.evidenceUrl) && <a href={claim.resolution.evidenceUrl} target="_blank" rel="noreferrer noopener">View the evidence</a>}<span>{claim.resolution.automatic ? "Expired without a recorded result" : <>Resolved by <AccountLink account={claim.resolution.resolver}/>{claim.resolution.resolver === claim.author ? " · Claim author" : ""}</>}</span></div>}
      <div className="claim-actions"><Button className="claim-disagree" aria-pressed={claim.viewerChoice === "disagree"} disabled={!eligible || claim.viewerChoice === "disagree" || account === claim.author} busy={busy === "disagree"} onClick={() => void vote("disagree")}><Icon name="close"/>Disagree</Button><Button className="claim-make" onClick={() => navigate(`/games/claims/new?replyTo=${encodeURIComponent(claim.id)}`)}><Icon name="edit"/><span>Make a Claim</span></Button><Button className="claim-agree" aria-pressed={claim.viewerChoice === "agree"} disabled={!eligible || claim.viewerChoice === "agree"} busy={busy === "agree"} onClick={() => void vote("agree")}><Icon name="check"/>Agree</Button></div>
      {!account && <AccountGate/>}
      <footer className="claim-card-footer"><Link to={claimPath(claim.id)}>Claim & history</Link><Button variant="ghost" onClick={async () => { try { await navigator.clipboard.writeText(claimShareUrl(claim.id)); toast("success", "Claim link copied"); } catch { setError("Copy this claim's address from your browser to share it."); } }}><Icon name="share" size={16}/>Share</Button><a href={`https://twitter.com/intent/tweet?url=${encodeURIComponent(claimShareUrl(claim.id))}&text=${encodeURIComponent(claim.statement)}`} target="_blank" rel="noopener noreferrer" aria-label="Share claim on X">Share on X</a></footer>
      {error && <Notice kind="error">{error}</Notice>}
    </div>
  </article>;
}

export function InlineClaim({ postId }: { postId: string }) {
  const game = useClaimsClient(), account = useVault(s => s.session?.identity.account), [claim, setClaim] = useState<GameClaim>(), [error, setError] = useState("");
  const version = useRef(0);
  const refresh = useCallback(async () => { if (!game) return; const token = ++version.current; try { const c = await game.get(postId, account); if (token === version.current) { setClaim(c); setError(""); } } catch (e) { if (token === version.current) setError(message(e)); } }, [game, postId, account]);
  useEffect(() => { setClaim(undefined); void refresh(); return () => { version.current++; }; }, [refresh]);
  return claim ? <ClaimCard claim={claim} compact onChanged={() => void refresh()}/> : error ? <Notice kind="info">{error}<Link to={claimPath(postId)}>Open claim</Link></Notice> : <Spinner label="Opening claim"/>;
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
const gameTabs = [{ id: "play", label: "Play", icon: "play" }, { id: "claims", label: "My claims", icon: "claims" }, { id: "calls", label: "My calls", icon: "check" }, { id: "records", label: "Head-to-head", icon: "people" }] as const;
export function ClaimsPage() {
  const [params, setParams] = useSearchParams(), tab = params.get("tab") ?? "play", [refresh, setRefresh] = useState(0), [skipped, setSkipped] = useState<Set<string>>(() => new Set()), account = useVault(s => s.session?.identity.account);
  const mode = tab === "claims" ? "authored" : tab === "calls" ? "calls" : "play";
  const list = useClaimList(mode, refresh), game = useClaimsClient();
  const active = list.items.find(c => !skipped.has(c.id) && gameStatus(c, Math.max(Date.now(), game?.now ?? 0)) === "open" && !c.viewerChoice && !c.textUnavailable);
  const [filter, setFilter] = useState("all");
  useEffect(() => { if (tab !== "play" || list.loading || list.error || !list.cursor) return; if (list.items.filter(c => !skipped.has(c.id) && !c.viewerChoice && gameStatus(c) === "open").length < 3) void list.load(list.cursor); }, [tab, skipped, list.items, list.cursor, list.loading, list.error]);
  return <div className="page claims-page"><header className="games-page-header"><div><Link to="/games" className="games-back"><Icon name="games" size={17}/>Games</Link><h1>Claims</h1><p>Put your predictions to the test.</p></div><Link className="btn btn-primary" to="/games/claims/new"><Icon name="plus"/>Make a Claim</Link></header>
    <nav className="games-tabs" aria-label="Claims sections">{gameTabs.map(t => <button key={t.id} type="button" className={tab === t.id ? "active" : ""} aria-current={tab === t.id ? "page" : undefined} onClick={() => setParams(t.id === "play" ? {} : { tab: t.id })}><Icon name={t.icon} size={18}/><span>{t.label}</span></button>)}</nav>
    <PendingGameNotice onChanged={() => setRefresh(v => v + 1)}/>
    {tab === "records" ? (params.get("account") || account) ? <><p className="game-record-note">Prediction record for <AccountLink account={params.get("account") || account!}/></p><GameRecords account={params.get("account") || account!}/></> : <AccountGate/> : <>
      {list.error && <Notice kind="error">{list.error}<Button variant="ghost" onClick={() => void list.load()}>Try again</Button></Notice>}
      {list.loading && list.items.length === 0 && <Spinner label="Loading claims from Koinos"/>}
      {tab !== "play" && !account && <AccountGate/>}
      {tab === "play" ? <div className="claims-play"><div className="claim-play-guide"><span><Icon name="close" size={16}/>Swipe left to disagree</span><span>Swipe right to agree<Icon name="check" size={16}/></span></div>
        {active ? <ClaimCard key={active.id} claim={active} swipe onChanged={() => { void game?.get(active.id, account).then(c => list.setItems(items => items.map(v => v.id === c.id ? c : v))).catch(() => {}); }} onAdvanced={() => setSkipped(v => new Set(v).add(active.id))}/> : !list.loading && !list.error && <div className="claims-empty"><span className="claims-empty-icon"><Icon name="claims" size={42}/></span><h2>{list.items.length ? "You’re all caught up." : "Who’s making the first call?"}</h2><p>{list.items.length ? "Your calls are saved. Come back for new predictions or publish one of your own." : "Create a measurable prediction, name your source of truth, and invite people to agree or disagree."}</p><Link className="btn btn-primary" to="/games/claims/new">Make a Claim</Link><Button variant="ghost" onClick={() => setRefresh(v => v + 1)}>Check for new claims</Button>{skipped.size > 0 && <Button variant="ghost" onClick={() => setSkipped(new Set())}>Revisit skipped claims</Button>}</div>}
        {active && <div className="claim-play-bottom"><span>{list.items.filter(c => !skipped.has(c.id) && !c.viewerChoice && gameStatus(c) === "open").length} ready to play</span><Button variant="ghost" disabled={list.loading} onClick={() => setSkipped(v => new Set(v).add(active.id))}>Skip this claim</Button></div>}
      </div> : <>
        {tab === "calls" && <div className="game-result-filters" role="group" aria-label="Filter your calls">{["all", "right", "wrong", "pending", "invalid"].map(f => <Button key={f} aria-pressed={filter === f} variant="ghost" onClick={() => setFilter(f)}>{f === "all" ? "All calls" : f[0]!.toUpperCase() + f.slice(1)}</Button>)}</div>}
        <div className="claims-list">{list.items.filter(c => tab !== "calls" || filter === "all" || c.viewerChoice && callResult(c, c.viewerChoice) === filter).map(c => <ClaimCard key={c.id} claim={c} compact onChanged={() => setRefresh(v => v + 1)}/>)}</div>
        {!list.loading && !list.error && account && list.items.length === 0 && <Empty>{tab === "claims" ? "Your predictions will appear here when you publish your first claim." : "Your agreements and disagreements will appear here after your first call."}</Empty>}
      </>}
      {tab !== "play" && list.cursor && <Button busy={list.loading} onClick={() => void list.load(list.cursor!)}>Load more claims</Button>}
    </>}
  </div>;
}

function RivalCard({ rival }: { rival: RivalRecord }) {
  const [open, setOpen] = useState(false), name = useProfileName(rival.account);
  return <article className="game-rival"><div className="game-rival-person"><Avatar account={rival.account} name={name}/><div><span>Your record with</span><AccountLink account={rival.account} name={name}/></div><Button variant="ghost" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide calls" : "View calls"}</Button></div><div className="game-rival-score"><div><strong>{rival.wins}</strong><span>You right<br/>{name} wrong</span></div><span className="rival-versus">vs</span><div><strong>{rival.losses}</strong><span>{name} right<br/>You wrong</span></div></div><div className="game-rival-ties"><span>Both right <strong>{rival.bothRight}</strong></span><span>Both wrong <strong>{rival.bothWrong}</strong></span><span>Pending <strong>{rival.pending}</strong></span><span>Invalid <strong>{rival.invalid}</strong></span></div>{open && <ul className="rival-rounds">{rival.rounds.map((r, i) => <li key={`${r.claimId}:${r.otherClaimId ?? ""}:${i}`}><Link to={claimPath(r.claimId)}>{r.result === "wins" ? "You were right" : r.result === "losses" ? `${name} was right` : r.result === "bothRight" ? "Both right" : r.result === "bothWrong" ? "Both wrong" : r.result === "invalid" ? "Invalid" : "Awaiting result"}</Link>{r.otherClaimId && <Link to={claimPath(r.otherClaimId)}>Competing independent claim</Link>}</li>)}</ul>}</article>;
}
export function GameRecords({ account }: { account: string }) {
  const game = useClaimsClient(), [record, setRecord] = useState<GameRecord>(), [error, setError] = useState(""), [refresh, setRefresh] = useState(0);
  useEffect(() => { const controller = new AbortController(); setRecord(undefined); setError(""); if (game) void game.records(account, controller.signal).then(r => { if (!controller.signal.aborted) setRecord(r.record); }).catch(e => { if (!controller.signal.aborted) setError(message(e)); }); return () => controller.abort(); }, [game, account, refresh]);
  if (error) return <Notice kind="error">{error}<Button onClick={() => setRefresh(v => v + 1)}>Try again</Button></Notice>;
  if (!record) return <Spinner label="Reading your prediction record"/>;
  return <section className="game-records"><div className="game-scoreboard">{([{ label: "Right calls", value: record.calls.right, className: "score-right" }, { label: "Wrong calls", value: record.calls.wrong, className: "score-wrong" }, { label: "Pending", value: record.calls.pending }, { label: "Invalid", value: record.calls.invalid }]).map(s => <div key={s.label} className={s.className}><strong>{s.value}</strong><span>{s.label}</span></div>)}</div><p className="game-record-note">Your last call before voting closes determines your result. Earlier calls remain in the history. Independent counterclaims are scored against their own outcomes.</p><h2>You and your people</h2>{record.rivals.length ? <div className="game-rivals">{record.rivals.map(r => <RivalCard key={r.account} rival={r}/>)}</div> : <Empty>Agree, disagree, or make an independent claim in response to someone. Your record with each person will appear here.</Empty>}<Button variant="ghost" onClick={() => setRefresh(v => v + 1)}><Icon name="refresh"/>Refresh record</Button></section>;
}

const localTime = (time: number) => { const d = new Date(time); return new Date(time - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
export function NewClaimPage() {
  const game = useClaimsClient(), session = useSession(), { indexer } = useServices(), navigate = useNavigate(), [params] = useSearchParams(), parentId = params.get("replyTo") || undefined;
  const [parent, setParent] = useState<GameClaim>(), [statement, setStatement] = useState(""), [argument, setArgument] = useState(""), [sourceUrl, setSourceUrl] = useState(""), [sourceName, setSourceName] = useState(""), [days, setDays] = useState<7 | 30 | 90>(7), [confirms, setConfirms] = useState(() => localTime(Date.now() + 15 * GAME_DAY)), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const attempt = useRef(crypto.getRandomValues(new Uint8Array(16))), lock = useRef(false);
  useEffect(() => { let alive = true; if (parentId && game) void game.get(parentId).then(c => { if (alive) setParent(c); }).catch(e => { if (alive) setError(message(e)); }); return () => { alive = false; }; }, [game, parentId]);
  if (!session) return <div className="page"><AccountGate/></div>;
  const submit = async (event: FormEvent) => {
    event.preventDefault(); if (!game || lock.current) return; lock.current = true; setBusy(true); setError("");
    try { const id = await createGameClaim({ game, indexer, me: session.identity, keys: session.keys, attemptId: attempt.current, input: { statement, argument, sourceUrl, sourceName, confirmsAt: new Date(confirms).getTime(), votingDays: days, parentId } }); toast("success", "Your claim was published", "The question, source and dates are fixed on Koinos."); navigate(claimPath(id)); }
    catch (e) { setError(message(e)); } finally { lock.current = false; setBusy(false); }
  };
  return <div className="page claim-compose"><header className="games-page-header"><div><Link to="/games/claims" className="games-back">Claims</Link><h1>Make a Claim</h1><p>What do you think will happen?</p></div></header>{parentId && <div className="claim-parent-context"><Icon name="message"/><div><span>In response to {parent && <AccountLink account={parent.author}/>}</span><p>{parent?.statement ?? "Loading the original claim…"}</p><small>Your prediction has its own source, dates, votes and result.</small></div></div>}
    <form className="claim-compose-form" onSubmit={e => void submit(e)}><fieldset disabled={busy}><Field label="Your prediction" hint="Write a specific, measurable statement people can Agree or Disagree with.">{id => <textarea id={id} value={statement} onChange={e => setStatement(e.target.value)} minLength={10} maxLength={500} required rows={3} placeholder="By this date, I predict that…"/>}</Field><Field label="Your argument" hint="Explain why you believe this will happen.">{id => <textarea id={id} value={argument} onChange={e => setArgument(e.target.value)} maxLength={1800} rows={4} placeholder="Here’s why I think I’ll be right…"/>}</Field><div className="claim-form-row"><Field label="Voting period">{id => <select id={id} value={days} onChange={e => { const next = Number(e.target.value) as 7 | 30 | 90; setDays(next); const min = Date.now() + (next + 7) * GAME_DAY + 3600000; if (new Date(confirms).getTime() < min) setConfirms(localTime(min)); }}>{GAME_WINDOWS.map(d => <option key={d} value={d}>{d} days</option>)}</select>}</Field><Field label="Confirmation date" hint={`Voting closes at least 7 days earlier. Times: ${Intl.DateTimeFormat().resolvedOptions().timeZone}.`}>{id => <input id={id} type="datetime-local" value={confirms} min={localTime(Date.now() + (days + 7) * GAME_DAY + 60000)} onChange={e => setConfirms(e.target.value)} required/>}</Field></div><Field label="Source of truth" hint="Link to the exact public report, data series or official result that will establish the answer.">{id => <input id={id} type="url" placeholder="https://…" value={sourceUrl} onChange={e => setSourceUrl(e.target.value)} maxLength={2000} required/>}</Field><Field label="Source / data series name">{id => <input id={id} placeholder="Name the report and the measurement" value={sourceName} onChange={e => setSourceName(e.target.value)} minLength={2} maxLength={160} required/>}</Field><div className="claim-publish-terms"><Icon name="lock" size={18}/><p>The claim, source and dates are fixed when published. You will record its result using the named source. Your decision and all answer changes stay public. An unresolved claim becomes Invalid 30 days after its confirmation date.</p></div><div className="claim-form-actions"><Button type="submit" variant="primary" busy={busy} disabled={!game || !!parentId && !parent}>{busy ? "Publishing claim…" : "Publish Claim"}</Button><Link className="btn btn-ghost" to="/games/claims">Cancel</Link></div></fieldset></form>{error && <Notice kind="error">{error}</Notice>}<PendingGameNotice onChanged={id => { if (id) navigate(claimPath(id)); }}/></div>;
}

export function ClaimPage() {
  const { id } = useParams(), game = useClaimsClient(), account = useVault(s => s.session?.identity.account), session = useSession(), { indexer } = useServices();
  const [claim, setClaim] = useState<GameClaim>(), [error, setError] = useState(""), [history, setHistory] = useState<LedgerHistory[]>([]), [cursor, setCursor] = useState("0"), [hasMore, setHasMore] = useState(false), [loadingHistory, setLoadingHistory] = useState(false), [related, setRelated] = useState<GameClaim[]>([]);
  const [outcome, setOutcome] = useState<"yes" | "no" | "invalid">("yes"), [evidence, setEvidence] = useState(""), [explanation, setExplanation] = useState(""), [busy, setBusy] = useState(false);
  const version = useRef(0);
  const refresh = useCallback(async () => { if (!game || !id) return; const token = ++version.current; try { const c = await game.get(id, account); if (token === version.current) { setClaim(c); setError(""); } const [h, r] = await Promise.all([game.history(id), game.list({ parentId: id, viewer: account })]); if (token === version.current) { setHistory(h.values); setCursor(h.next_cursor); setHasMore(h.next_cursor !== "0"); setRelated(r.items); } } catch (e) { if (token === version.current) setError(message(e)); } }, [game, id, account]);
  useEffect(() => { setClaim(undefined); setHistory([]); setRelated([]); void refresh(); const timer = setInterval(() => { if (!document.hidden) void refresh(); }, 20000); return () => { version.current++; clearInterval(timer); }; }, [refresh]);
  const canResolve = claim && game && !claim.resolution && !claim.resultConfirming && game.now >= claim.confirmsAt && game.now < claim.expiresAt && account === claim.resolver;
  return <div className="page claim-detail"><Link to="/games/claims" className="games-back"><Icon name="games" size={17}/>Play Claims</Link><PendingGameNotice onChanged={() => void refresh()}/>{error && <Notice kind="error">{error}<Button variant="ghost" onClick={() => void refresh()}>Try again</Button></Notice>}{!claim && !error && <Spinner label="Opening claim"/>}{claim && <><ClaimCard claim={claim} onChanged={() => void refresh()}/><p className="claim-resolution-authority">Designated resolver: <AccountLink account={claim.resolver}/>{claim.resolver === claim.author ? " · Claim author" : ""}. Their evidence and decision are public.</p>
      {canResolve && session && <section className="claim-resolution-form card"><h2>Confirm the outcome</h2><p>Use the source agreed when this claim was published. This result can only be recorded once.</p><form onSubmit={async e => { e.preventDefault(); if (busy) return; setBusy(true); try { await resolveGameClaim({ game, indexer, me: session.identity, keys: session.keys, claim, outcome, evidenceUrl: evidence, explanation }); toast("success", "Result submitted", "It will count in records after final confirmation."); await refresh(); } catch (err) { setError(message(err)); } finally { setBusy(false); } }}><Field label="Result">{field => <select id={field} value={outcome} onChange={e => setOutcome(e.target.value as typeof outcome)}><option value="yes">The claim was true</option><option value="no">The claim was false</option><option value="invalid">Invalid / cannot be established</option></select>}</Field><Field label="Public evidence URL">{field => <input id={field} type="url" required value={evidence} onChange={e => setEvidence(e.target.value)} maxLength={2000}/>}</Field><Field label="Explain the result">{field => <textarea id={field} required minLength={10} maxLength={4000} value={explanation} onChange={e => setExplanation(e.target.value)}/>}</Field><Button type="submit" variant="primary" busy={busy}>Record result</Button></form></section>}
      <section className="claim-history card"><h2>Every call stays on record</h2><p>First answers, changes of mind, and final calls. The latest call before the deadline determines the result.</p>{history.length === 0 ? <Empty>No calls yet.</Empty> : <ol>{history.map((entry, i) => <li key={`${entry.block}:${entry.at}:${entry.value.actor}:${i}`}><Avatar account={entry.value.actor}/><div><AccountLink account={entry.value.actor}/><span>{entry.value.changes ? "changed to " : "predicted "}<strong>{entry.value.option === 0 ? "Agree" : "Disagree"}</strong></span><time>{new Date(Number(entry.at)).toLocaleString()}</time></div><span className="claim-history-finality">{Number(entry.block) <= (game?.lib ?? 0) ? "Confirmed" : "Confirming"}</span></li>)}</ol>}{hasMore && <Button busy={loadingHistory} onClick={async () => { if (!game || !id) return; setLoadingHistory(true); try { const h = await game.history(id, cursor); setHistory(v => [...v, ...h.values]); setCursor(h.next_cursor); setHasMore(h.next_cursor !== "0"); } catch (e) { setError(message(e)); } finally { setLoadingHistory(false); } }}>Earlier calls</Button>}</section>
      <section className="claim-related"><div className="row"><h2>Other claims in this conversation</h2><Link className="btn btn-ghost" to={`/games/claims/new?replyTo=${encodeURIComponent(claim.id)}`}>Make a Claim</Link></div><p>Each has its own prediction, votes and outcome.</p>{related.length ? related.map(c => <ClaimCard key={c.id} claim={c} compact/>) : <Empty>No alternative claims yet.</Empty>}</section>
    </>}</div>;
}
