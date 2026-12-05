import { useEffect, useRef, useState, type ReactNode } from "react";

/** Keep loaded cards mounted; only open new bodies and start their RPC/media work near the reader. */
export function DeferredFeedItem({ children, active, eager = false, placeholder }: { children: ReactNode; active: boolean; eager?: boolean; placeholder?: ReactNode }) {
  const host = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(eager && active);
  useEffect(() => {
    if (!active || ready) return;
    if (eager || !host.current || typeof IntersectionObserver !== "function") { setReady(true); return; }
    let cancelled = false;
    const observer = new IntersectionObserver(entries => {
      if (!cancelled && entries.some(entry => entry.isIntersecting)) { setReady(true); observer.disconnect(); }
    }, { rootMargin: "1000px 0px" });
    observer.observe(host.current);
    return () => { cancelled = true; observer.disconnect(); };
  }, [active, eager, ready]);
  return <div ref={host} className="feed-item">{ready ? children : placeholder ?? <div className="post feed-item-placeholder" aria-label="Loading post"><span className="skeleton skeleton-name"/><span className="skeleton skeleton-line"/><span className="skeleton skeleton-line short"/></div>}</div>;
}
