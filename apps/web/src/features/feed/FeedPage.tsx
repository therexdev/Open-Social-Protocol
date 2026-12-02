import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { isMusicFeedItem, type TimelineItem, type PostView } from "../../api/indexer";
import { useServices } from "../../api/services";
import { Button, Empty, Notice } from "../../components/ui";
import { errorMessage } from "../../util/format";
import { useVault } from "../../vault/context";
import { Icon } from "../../components/Icon";
import { useSwipeTabs } from "../../components/useSwipeTabs";
import { usePublishing } from "../composer/PublishingProvider";
import { PendingPosts } from "../composer/PendingPosts";
import { PromotedFeed } from "../tokens/PromotedFeed";
import { QuickComposer } from "../../components/QuickComposer";
import { useProfileName } from "../profile/useProfileName";
import { FeedViewControl, loadFeedView, type FeedView } from "./FeedViewControl";
import { FeedLoadMore } from "./FeedLoadMore";

type Tab = "public" | "friends";

export function usePagedPosts<T extends { postId: string } = PostView>(load: (cursor?: string) => Promise<{ items: T[]; nextCursor: string | null }>, deps: unknown[]) {
  const version = useRef(0);
  const inFlight = useRef<object | undefined>(undefined);
  const failedPage = useRef(false);
  const [items, setItems] = useState<T[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | undefined>();
  const refresh = useCallback(async (quiet = false) => {
    if (quiet && inFlight.current) return;
    const request = ++version.current;
    const token = {}; inFlight.current = token;
    failedPage.current = false;
    setLoading(true);
    setError(undefined);
    try {
      const page = await load();
      if (request !== version.current) return;
      setItems(previous => quiet ? [...page.items, ...previous.filter(p => !page.items.some(n => n.postId === p.postId))] : page.items);
      if (!quiet) setCursor(page.nextCursor);
    } catch (e) {
      if (request === version.current) setError(errorMessage(e));
    } finally {
      if (inFlight.current === token) inFlight.current = undefined;
      if (request === version.current) setLoading(false);
    }
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  const more = useCallback(async () => {
    if (!cursor || inFlight.current) return;
    const token = {}; inFlight.current = token;
    const request = version.current;
    setLoading(true);
    setError(undefined);
    try {
      const page = await load(cursor);
      if (request !== version.current) return;
      setItems((prev) => [...prev, ...page.items.filter((p) => !prev.some((q) => q.postId === p.postId))]);
      // A broken server must not make an automatic loader request the same page forever.
      setCursor(page.nextCursor === cursor ? null : page.nextCursor);
      failedPage.current = false;
    } catch (e) {
      if (request === version.current) { failedPage.current = true; setError(errorMessage(e)); }
    } finally {
      if (inFlight.current === token) inFlight.current = undefined;
      if (request === version.current) setLoading(false);
    }
  }, [cursor, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    setItems([]);
    setCursor(null);
    void refresh();
    return () => { version.current++; inFlight.current = undefined; };
  }, [refresh]);
  useEffect(() => {
    if (!error) return;
    const retry = () => {
      if (document.visibilityState !== "hidden" && !inFlight.current) void (failedPage.current ? more() : refresh());
    };
    const timer = window.setInterval(retry, 15_000);
    window.addEventListener("focus", retry);
    window.addEventListener("online", retry);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", retry);
      window.removeEventListener("online", retry);
    };
  }, [error, refresh, more]);
  return { items, loading, error, refresh, more, hasMore: cursor !== null };
}

export function FeedSkeleton() {
  return <div className="feed-skeleton" role="status" aria-label="Loading posts">{[0, 1, 2].map(i => <div className="post skeleton-card" key={i} aria-hidden="true"><div className="row"><span className="skeleton skeleton-avatar"/><div className="skeleton skeleton-name"/></div><div className="skeleton skeleton-line"/><div className="skeleton skeleton-line short"/><div className="skeleton skeleton-line"/></div>)}</div>;
}

function FeedPanel({ scope, viewer, active }: { scope: Tab; viewer: string | undefined; active: boolean }) {
  const { indexer } = useServices();
  const feed = usePagedPosts<TimelineItem>(async cursor => {
    if (scope === "friends" && !viewer) return { items: [], nextCursor: null };
    return indexer.timeline({ scope, ...(viewer && { viewer }), ...(cursor && { cursor }), limit: 5, deferContent: true });
  }, [indexer, scope, viewer]);
  const publishing = usePublishing();
  const pending = publishing.posts.filter(d => !d.galleryOnly && !d.collectionId && !d.replyTo && (scope !== "public" || d.audience === 0));
  const hasPending = pending.length > 0;
  useEffect(() => {
    if (!active || !hasPending) return;
    const refresh = () => { if (document.visibilityState !== "hidden") void feed.refresh(true); };
    const timer = window.setInterval(refresh, 3000);
    return () => window.clearInterval(timer);
  }, [active, hasPending, feed.refresh]);
  return <section hidden={!active} id={`feed-${scope}`} aria-label={scope === "public" ? "Public posts" : "Friends posts"} className="feed-panel">
    {scope === "friends" && !viewer && <Notice kind="info">Unlock your account to see posts from your friends.</Notice>}
    {feed.error && <Notice kind="error">{feed.error}</Notice>}
    {!indexer.configured && <Empty>Configure an indexer in Settings to load posts.</Empty>}
    {indexer.configured && !feed.loading && feed.items.length === 0 && !hasPending && !feed.error && !(scope === "friends" && !viewer) && <Empty>{scope === "friends" ? "Nothing from your friends yet. Posts you and your friends publish appear here." : "No posts yet. Be the first to say hello."}</Empty>}
    <PendingPosts posts={pending} indexed={feed.items.filter((item): item is PostView => !isMusicFeedItem(item))}/>
    <PromotedFeed items={feed.items} viewer={viewer} scope={scope} active={active} onChanged={() => void feed.refresh(true)}/>
    {feed.loading && feed.items.length === 0 && !hasPending && <FeedSkeleton/>}
    <FeedLoadMore active={active} hasMore={feed.hasMore} loading={feed.loading} error={feed.error} more={feed.more}/>
    <div className="row feed-pagination"><Button variant="ghost" onClick={() => void feed.refresh()} disabled={feed.loading}><Icon name="refresh"/> Refresh</Button></div>
  </section>;
}

export function FeedPage() {
  const [view, setView] = useState<FeedView>(loadFeedView);
  const changeView = (next: FeedView) => { setView(next); try { localStorage.setItem("osp.feed.view", next); } catch { /* preference remains active for this visit */ } };
  const account = useVault(s => s.account);
  const status = useVault(s => s.status);
  const viewer = status === "unlocked" ? account : undefined;
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get("feed") === "friends" ? "friends" : "public";
  const name = useProfileName(account ?? "");
  const options: Tab[] = ["public", "friends"];
  const [visited, setVisited] = useState<Tab[]>([tab]);
  useEffect(() => { setVisited(previous => previous.includes(tab) ? previous : [...previous, tab]); }, [tab]);
  const [direction, setDirection] = useState(1);
  const changeTab = (next: Tab) => { setDirection(options.indexOf(next) > options.indexOf(tab) ? 1 : -1); setParams(next === "public" ? {} : { feed: next }, { replace: true }); };
  const swipe = useSwipeTabs(direction => { const next = options[options.indexOf(tab) + direction]; if (next) changeTab(next); });
  return <div className={`page feed-page feed-view-${view}`}>
    <div className="feed-heading"><div><h1>Your feed</h1><p>{tab === "friends" ? "A little closer to your people." : "Good things happen when we connect."}</p></div><FeedViewControl view={view} onChange={changeView}/></div>
    <Link to={tab === "friends" ? "/compose?audience=friends" : "/compose"} className="btn btn-primary mobile-compose" aria-label="New post"><Icon name="plus"/></Link>
    <QuickComposer account={account} name={name} audience={tab === "friends" ? "friends" : "public"}/>
    <div className="feed-panels" style={{ "--feed-enter": `${direction * 12}px` } as CSSProperties} {...swipe} key={viewer ?? "locked"}>
      {options.filter(scope => visited.includes(scope) || scope === tab).map(scope => <FeedPanel key={scope} scope={scope} viewer={viewer} active={tab === scope}/>)}
    </div>
  </div>;
}
