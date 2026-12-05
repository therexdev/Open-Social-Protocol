import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useServices } from "../../api/services";
import type { PostView } from "../../api/indexer";
import type { PostContent } from "../../api/decrypt";
import { useVault } from "../../vault/context";
import { useSettings } from "../../stores/settings";
import { Button, Empty, Notice, Spinner } from "../../components/ui";
import { usePagedPosts } from "../feed/FeedPage";
import { FeedLoadMore } from "../feed/FeedLoadMore";
import { OpenedPostCard } from "../feed/PostCard";
import { usePostContent } from "../feed/usePostContent";
import { isVideoMedia, loadVideoPage } from "./videoFeed";

const version = (post: PostView) => `${post.postId}:${post.contentHash}:${post.state}`;

function Reel({ post, content, mediaIndex, refresh }: {
  post: PostView; content: PostContent; mediaIndex: number; refresh: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(false);
  const [nearby, setNearby] = useState(false);
  useEffect(() => {
    if (!host.current || typeof IntersectionObserver !== "function") return;
    const observer = new IntersectionObserver(entries => {
      setActive(entries.some(entry => entry.isIntersecting && entry.intersectionRatio >= .6));
    }, { root: host.current.closest(".reels-feed"), threshold: [0, .6] });
    observer.observe(host.current);
    const prepare = new IntersectionObserver(entries => setNearby(entries.some(entry => entry.isIntersecting)), {
      root: host.current.closest(".reels-feed"), rootMargin: `${host.current.clientHeight}px 0px`, threshold: 0,
    });
    prepare.observe(host.current);
    return () => { observer.disconnect(); prepare.disconnect(); };
  }, []);
  useEffect(() => {
    const node = host.current;
    if (!node) return;
    const measure = () => {
      node.style.setProperty("--reel-height", `${node.clientHeight}px`);
      node.style.setProperty("--reel-width", `${node.clientWidth}px`);
    };
    measure();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : undefined;
    observer?.observe(node);
    window.addEventListener("resize", measure);
    return () => { observer?.disconnect(); window.removeEventListener("resize", measure); };
  }, []);
  return <div ref={host} className="reel-item" role="listitem" onLoadedMetadataCapture={event => {
    const video = event.target;
    if (video instanceof HTMLVideoElement && video.videoWidth && video.videoHeight)
      host.current?.style.setProperty("--reel-ratio", String(video.videoWidth / video.videoHeight));
  }}>
    <OpenedPostCard post={post} content={content} onChanged={refresh} reel={{ active, nearby, mediaIndex }}/>
  </div>;
}

function VideoCandidate({ post, report, refresh, eager }: {
  post: PostView; report: (id: string, found: boolean) => void; refresh: () => void; eager: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(eager);
  useEffect(() => {
    if (ready) return;
    if (!host.current || typeof IntersectionObserver !== "function") { setReady(true); return; }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { setReady(true); observer.disconnect(); }
    }, { root: host.current.closest(".reels-feed"), rootMargin: "1000px 0px" });
    observer.observe(host.current);
    return () => observer.disconnect();
  }, [ready]);
  const content = usePostContent(post, undefined, ready);
  const media = content?.status === "plain" || content?.status === "decrypted" ? content.content.media : [];
  const found = media.some(isVideoMedia);
  useEffect(() => { if (content) report(version(post), found); }, [post, content, found, report]);
  if (!ready || !content) return <div className="reel-loading-slot" ref={host} aria-hidden="true"/>;
  return found ? <>{media.map((item, mediaIndex) => isVideoMedia(item) &&
    <Reel key={mediaIndex} post={post} content={content} mediaIndex={mediaIndex} refresh={refresh}/>)}</> : null;
}

function VideoFeed({ scope, viewer }: { scope: "public" | "friends"; viewer?: string }) {
  const { indexer } = useServices();
  const muted = useSettings(s => s.muted);
  const feed = usePagedPosts((cursor, progress) => loadVideoPage(query => indexer.feed(query), { scope, viewer, cursor }, progress), [indexer, scope, viewer], { indexer, deferNew: () => true });
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const report = useCallback((id: string, found: boolean) => setChecked(previous => previous[id] === found ? previous : { ...previous, [id]: found }), []);
  const candidates = feed.items.filter(post => !muted.includes(post.author));
  const checking = candidates.slice(0, 3).some(post => checked[version(post)] === undefined);
  const found = candidates.some(post => checked[version(post)]);
  const refresh = useCallback(() => { void feed.refresh(true); }, [feed.refresh]);
  const list = useRef<HTMLDivElement>(null);
  return <div className="reels-feed" ref={list} role="region" aria-label={scope === "friends" ? "Friends video feed" : "Public video feed"} tabIndex={0} data-no-swipe
    onKeyDown={event => {
      if (event.target !== event.currentTarget || !["ArrowDown", "ArrowUp", "PageDown", "PageUp"].includes(event.key)) return;
      event.preventDefault();
      event.currentTarget.scrollBy({ top: event.currentTarget.clientHeight * (["ArrowDown", "PageDown"].includes(event.key) ? 1 : -1), behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
    }}>
    {scope === "friends" && !viewer && <Notice>Unlock your account to see your friends’ videos. <Link to="/welcome">Unlock account</Link></Notice>}
    {feed.newCount > 0 && <Button onClick={() => { void feed.refresh(); list.current?.scrollTo({ top: 0 }); }}>New posts available · Show latest</Button>}
    {feed.error && <Notice kind="error">{feed.error} <Button onClick={() => void (feed.hasMore ? feed.more() : feed.refresh())}>Retry</Button></Notice>}
    <div className="reels-list" role="list">{candidates.map((post, index) => <VideoCandidate key={version(post)} post={post} report={report} refresh={refresh} eager={index < 3}/>)}</div>
    {(feed.loading || checking) && <Spinner label="Finding videos"/>}
    {!feed.loading && !checking && !found && !feed.error && !(scope === "friends" && !viewer) && <Empty>{feed.hasMore ? "No videos in these recent posts. Check older posts below." : "No videos yet. Share the first one."}</Empty>}
    {feed.hasMore && <FeedLoadMore active={!checking} hasMore={feed.hasMore} loading={feed.loading || checking} error={feed.error} more={feed.more}/>}
  </div>;
}

export function VideosPage() {
  useEffect(() => {
    document.documentElement.classList.add("videos-viewport");
    return () => document.documentElement.classList.remove("videos-viewport");
  }, []);
  const [params] = useSearchParams();
  const scope = params.get("feed") === "friends" ? "friends" : "public";
  const viewer = useVault(s => s.status === "unlocked" ? s.account : undefined);
  return <section className="videos-page">
    <h1 className="visually-hidden">Videos</h1>
    <VideoFeed key={`${scope}:${viewer ?? "guest"}`} scope={scope} viewer={viewer}/>
  </section>;
}
