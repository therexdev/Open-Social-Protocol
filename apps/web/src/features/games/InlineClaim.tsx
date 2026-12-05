import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import type { GameClaim } from "@osp/sdk";
import type { PostView } from "../../api/indexer";
import { useServices } from "../../api/services";
import { useLiveRefresh } from "../../api/liveUpdates";
import { useVault } from "../../vault/context";
import { Notice } from "../../components/ui";
import { claimPath } from "./client";
import { useClaimsClient } from "./useClaimsClient";
import "./games.css";
import "./feed-card.css";
const loadCard = () => import("./Games").then(module => ({ default: module.ClaimCard }));
const ClaimCard = lazy(loadCard);

export function InlineClaim({ postId, post, feed = false }: { postId: string; post?: PostView; feed?: boolean }) {
  const game = useClaimsClient(), { indexer } = useServices(), account = useVault(s => s.session?.identity.account);
  const scope = useMemo(() => ({}), [game, account, postId, post?.contentHash, post?.versionNumber, post?.author, post?.state, post?.audience, post?.collectionId]);
  const [state, setState] = useState<{ scope: object; claim?: GameClaim; error?: string }>();
  const host = useRef<HTMLDivElement>(null), currentPost = useRef(post); currentPost.current = post;
  const version = useRef(0), [visible, setVisible] = useState(typeof IntersectionObserver !== "function");
  const refresh = useCallback(async (force = false) => {
    if (!game) return;
    const token = ++version.current, value = currentPost.current;
    try {
      const claim = value ? await game.feed(value, account, force) : await game.get(postId, account);
      if (token === version.current) setState({ scope, claim });
    } catch (error) {
      if (token === version.current) setState({ scope, error: error instanceof Error ? error.message : "The claim could not be loaded." });
    }
  }, [scope, game, account, postId]);
  useEffect(() => { void loadCard().catch(() => {}); void refresh(); return () => { version.current++; }; }, [refresh]);
  useEffect(() => {
    if (!host.current || typeof IntersectionObserver !== "function") return;
    const observer = new IntersectionObserver(entries => setVisible(entries.some(entry => entry.isIntersecting)), { rootMargin: "150px" });
    observer.observe(host.current); return () => observer.disconnect();
  }, []);
  useLiveRefresh(indexer, () => { if (!host.current?.closest("[hidden]")) return refresh(); }, visible);
  const current = state?.scope === scope ? state : undefined;
  const claim = current?.claim ?? (!current?.error && post ? game?.peekFeed(post, account) : undefined);
  const opening = <article className={`claim-card${feed ? " claim-card-feed" : ""}`} aria-busy="true" aria-label="Opening claim">
    <div className="claim-card-surface"><div className="row" aria-hidden="true"><span className="skeleton skeleton-avatar"/><span className="skeleton skeleton-name"/></div>
      <div className="claim-card-copy" aria-hidden="true"><span className="skeleton skeleton-line"/><span className="skeleton skeleton-line short"/></div>
      <span className="visually-hidden" role="status">Opening claim</span></div></article>;
  return <div ref={host}>{claim ? <Suspense fallback={opening}><ClaimCard key={postId} claim={claim} compact={!feed} swipe={feed} feed={feed} onChanged={() => void refresh(true)}/></Suspense>
    : current?.error ? <Notice kind="info">{current.error}<Link to={claimPath(postId)}>Open claim</Link></Notice> : opening}</div>;
}
