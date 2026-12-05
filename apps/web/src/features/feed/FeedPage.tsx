import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { isMusicFeedItem, type TimelineItem, type PostView, type IndexerClient } from "../../api/indexer";
import { useLiveRefresh } from "../../api/liveUpdates";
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
import { useEffectiveFeedView } from "./FeedViewControl";
import { FeedLoadMore } from "./FeedLoadMore";

type Tab = "public" | "friends";

export function usePagedPosts<T extends { postId: string } = PostView>(load: (cursor?: string, progress?: (items: T[]) => void) => Promise<{ items: T[]; nextCursor: string | null }>, deps: unknown[], live?: { indexer: IndexerClient; active?: boolean; deferNew?: () => boolean }) {
  const version = useRef(0);
  const inFlight = useRef<object | undefined>(undefined);
  const failedPage = useRef(false);
  const [items, setItems] = useState<T[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | undefined>();
  const [newCount, setNewCount] = useState(0);
  const currentItems = useRef(items); currentItems.current = items;
  const deferNew = useRef(live?.deferNew); deferNew.current = live?.deferNew;
  const refresh = useCallback(async (quiet = false, automatic = false) => {
    if (quiet && inFlight.current) return;
    const request = ++version.current;
    const token = {}; inFlight.current = token;
    failedPage.current = false;
    if (!quiet) { setLoading(true); setError(undefined); }
    try {
      const page = await load(undefined, partial => {
        // Image scans can reveal their first verified candidates while fetching
        // the rest. Never replace a populated timeline during a quiet refresh.
        if (!quiet && request === version.current) setItems(partial);
      });
      if (request !== version.current) return;
      const previous = currentItems.current;
      const buffered = automatic && previous.length > 0 && deferNew.current?.();
      const connected = page.items.some(n => previous.some(p => p.postId === n.postId));
      if (buffered) {
        const updates = new Map(page.items.map(p => [p.postId, p]));
        setItems(previous.map(p => updates.get(p.postId) ?? p));
        setNewCount(page.items.filter(n => !previous.some(p => p.postId === n.postId)).length);
      } else {
        // If the entire head is new, restart pagination there so no posts in the gap are skipped.
        setItems(quiet && connected ? [...page.items, ...previous.filter(p => !page.items.some(n => n.postId === p.postId))] : page.items);
        if (!quiet || !connected) setCursor(page.nextCursor);
        setNewCount(0);
      }
      setError(undefined);
    } catch (e) {
      if (request === version.current && !automatic) setError(errorMessage(e));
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
      const page = await load(cursor, partial => {
        if (request === version.current) setItems(prev => [...prev, ...partial.filter(p => !prev.some(q => q.postId === p.postId))]);
      });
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
    setNewCount(0);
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
  useLiveRefresh(live?.indexer, () => refresh(true, true), live?.active !== false);
  return { items, loading, error, refresh, more, newCount, hasMore: cursor !== null };
}

export function FeedSkeleton() {
  return <div className="feed-skeleton" role="status" aria-label="Loading posts">{[0, 1, 2].map(i => <div className="post skeleton-card" key={i} aria-hidden="true"><div className="row"><span className="skeleton skeleton-avatar"/><div className="skeleton skeleton-name"/></div><div className="skeleton skeleton-line"/><div className="skeleton skeleton-line short"/><div className="skeleton skeleton-line"/></div>)}</div>;
}

function FeedPanel({ scope, viewer, active }: { scope: Tab; viewer: string | undefined; active: boolean }) {
  const { indexer } = useServices();
  const feed = usePagedPosts<TimelineItem>(async cursor => {
    if (scope === "friends" && !viewer) return { items: [], nextCursor: null };
    return indexer.timeline({ scope, ...(viewer && { viewer }), ...(cursor && { cursor }), limit: 5, deferContent: true });
  }, [indexer, scope, viewer], { indexer, active, deferNew: () => window.scrollY > 200 || !!document.querySelector("dialog[open]") });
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
    {feed.newCount > 0 && <Button className="live-posts-button" onClick={() => { void feed.refresh(); window.scrollTo({ top: 0, behavior: "smooth" }); }}>New posts available · Show latest</Button>}
    <PromotedFeed items={feed.items} viewer={viewer} scope={scope} active={active} onChanged={() => void feed.refresh(true)}/>
    {feed.loading && feed.items.length === 0 && !hasPending && <FeedSkeleton/>}
    <FeedLoadMore active={active} hasMore={feed.hasMore} loading={feed.loading} error={feed.error} more={feed.more}/>
    <div className="row feed-pagination"><Button variant="ghost" onClick={() => void feed.refresh()} disabled={feed.loading}><Icon name="refresh"/> Refresh</Button></div>
  </section>;
}

export function FeedPage() {
  const view = useEffectiveFeedView();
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
    <h1 className="visually-hidden">Your feed</h1>
    <Link to={tab === "friends" ? "/compose?audience=friends" : "/compose"} className="btn btn-primary mobile-compose" aria-label="New post"><Icon name="plus"/></Link>
    <QuickComposer account={account} name={name} audience={tab === "friends" ? "friends" : "public"}/>
    <div className="feed-panels" style={{ "--feed-enter": `${direction * 12}px` } as CSSProperties} {...swipe} key={viewer ?? "locked"}>
      {options.filter(scope => visited.includes(scope) || scope === tab).map(scope => <FeedPanel key={scope} scope={scope} viewer={viewer} active={tab === scope}/>)}
    </div>
  </div>;
}
