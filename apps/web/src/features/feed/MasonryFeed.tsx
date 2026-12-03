import { useLayoutEffect, useRef, type ReactNode } from "react";

/** Row spans keep chronological DOM order and fill each column as cards resize. */
export function MasonryFeed({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const grid = host.current;
    if (!grid) return;
    const items = Array.from(grid.children) as HTMLElement[];
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const masonry = enabled && getComputedStyle(grid).display === "grid";
        for (const item of items) {
          const body = item.firstElementChild;
          item.style.gridRowEnd = masonry && body ? `span ${Math.ceil(body.getBoundingClientRect().height) + 14}` : "";
        }
      });
    };
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : undefined;
    observer?.observe(grid);
    items.forEach(item => { if (item.firstElementChild) observer?.observe(item.firstElementChild); });
    // Deferred cards replace their skeletons; observe the new content as well.
    const changes = new MutationObserver(() => {
      items.forEach(item => { if (item.firstElementChild) observer?.observe(item.firstElementChild); });
      measure();
    });
    changes.observe(grid, { childList: true, subtree: true });
    window.addEventListener("resize", measure);
    measure();
    return () => { cancelAnimationFrame(frame); observer?.disconnect(); changes.disconnect(); window.removeEventListener("resize", measure); };
  }, [enabled, children]);
  return <div ref={host} className={`post-list${enabled ? " masonry-feed" : ""}`}>{children}</div>;
}
