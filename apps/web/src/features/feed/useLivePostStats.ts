import { useEffect, useRef, useState, type RefObject } from "react";
import type { PostView } from "../../api/indexer";
import { useServices } from "../../api/services";
import { useLiveRefresh } from "../../api/liveUpdates";
import { useVault } from "../../vault/context";

/** Refresh engagement on visible cards, including older pages, without reopening media. */
export function useLivePostStats(post: PostView, host: RefObject<HTMLElement | null>, enabled = true): PostView {
  const { indexer } = useServices();
  const viewer = useVault(s => s.status === "unlocked" ? s.account : undefined);
  const [visible, setVisible] = useState(typeof IntersectionObserver !== "function");
  const [latest, setLatest] = useState<{ base: PostView; viewer?: string; indexer: typeof indexer; stats: Partial<PostView> }>();
  const reader = useRef<() => Promise<void>>(async () => {});
  useEffect(() => {
    if (!enabled || !host.current || typeof IntersectionObserver !== "function") return;
    const observer = new IntersectionObserver(entries => setVisible(entries.some(e => e.isIntersecting)), { rootMargin: "150px" });
    observer.observe(host.current);
    return () => observer.disconnect();
  }, [host, enabled]);
  useEffect(() => {
    if (!enabled || !visible) return;
    let active = true, sequence = 0;
    const refresh = async () => {
      if (host.current?.closest("[hidden]") || document.visibilityState === "hidden") return;
      const request = ++sequence;
      const next = await indexer.post(post.postId, viewer);
      if (active && request === sequence && next && next.postId === post.postId) {
        const { reactions, replyCount, appreciationEarned, economy, poll } = next;
        setLatest({ base: post, viewer, indexer, stats: { reactions, replyCount, appreciationEarned, economy, poll } });
      }
    };
    // Store this scoped reader for the shared update listener below.
    reader.current = refresh;
    void refresh().catch(() => {});
    return () => { active = false; };
  }, [indexer, viewer, post, visible, host, enabled]);
  useLiveRefresh(indexer, () => reader.current(), enabled && visible);
  return enabled && latest?.base === post && latest.viewer === viewer && latest.indexer === indexer ? { ...post, ...latest.stats } : post;
}
