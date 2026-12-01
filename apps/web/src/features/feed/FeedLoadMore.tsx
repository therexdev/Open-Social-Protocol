import { useEffect, useRef } from "react";
import { Button } from "../../components/ui";

/** Fetch the next five posts while the reader is still above the end of the list. */
export function FeedLoadMore({ active, hasMore, loading, error, more }: {
  active: boolean; hasMore: boolean; loading: boolean; error?: string; more: () => Promise<void>;
}) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!active || !hasMore || loading || error || !host.current || typeof IntersectionObserver !== "function") return;
    let requested = false;
    const observer = new IntersectionObserver(entries => {
      if (requested || !entries.some(entry => entry.isIntersecting) || document.visibilityState === "hidden") return;
      requested = true; observer.disconnect(); void more();
    }, { rootMargin: "1200px 0px" });
    observer.observe(host.current);
    const resume = () => {
      if (!requested && document.visibilityState !== "hidden" && host.current) { observer.disconnect(); observer.observe(host.current); }
    };
    document.addEventListener("visibilitychange", resume);
    return () => { requested = true; observer.disconnect(); document.removeEventListener("visibilitychange", resume); };
  }, [active, hasMore, loading, error, more]);
  return <div ref={host} className="feed-load-more">
    {hasMore && <Button variant="ghost" onClick={() => void more()} busy={loading} disabled={loading}>{error ? "Retry loading posts" : loading ? "Loading more posts…" : "Load more"}</Button>}
    <span className="visually-hidden" role="status">{loading && hasMore ? "Loading more posts" : ""}</span>
  </div>;
}
