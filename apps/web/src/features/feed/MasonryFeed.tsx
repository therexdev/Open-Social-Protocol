import { useLayoutEffect, useRef, type ReactNode } from "react";

/** Row spans keep chronological DOM order and fill each column as cards resize. */
export function MasonryFeed({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const grid = host.current;
    if (!grid) return;
    // The normal feed uses browser layout. Do not observe every text/image update
    // (or keep gallery spans) when there is no masonry layout to maintain.
    if (!enabled) {
      for (const item of Array.from(grid.children) as HTMLElement[]) item.style.gridRowEnd = "";
      return;
    }
    const bodies = new Set<Element>();
    const measure = () => {
      const masonry = getComputedStyle(grid).display === "grid";
      // Read all heights before changing any spans. Interleaving these forces
      // the browser to lay out the whole growing feed once for every card.
      const spans = (Array.from(grid.children) as HTMLElement[]).map(item => {
        const body = item.firstElementChild;
        return { item, span: masonry && body ? `span ${Math.ceil(body.getBoundingClientRect().height) + 14}` : "" };
      });
      for (const { item, span } of spans) {
        if (item.style.gridRowEnd !== span) item.style.gridRowEnd = span;
      }
    };
    // ResizeObserver runs before paint. Deferring its work another frame lets
    // newly decoded images overlap the following cards for that entire frame.
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : undefined;
    // Observe card bodies, not the grid whose height our row spans change.
    // This avoids a resize feedback loop while still detecting column resizing.
    const observeBodies = () => {
      const current = new Set(Array.from(grid.children).flatMap(item => item.firstElementChild ? [item.firstElementChild] : []));
      let changed = false;
      for (const body of bodies) if (!current.has(body)) { observer?.unobserve(body); bodies.delete(body); changed = true; }
      for (const body of current) if (!bodies.has(body)) { observer?.observe(body); bodies.add(body); changed = true; }
      return changed;
    };
    observeBodies();
    // Deferred cards replace their skeletons; observe the new content as well.
    const changes = new MutationObserver(() => {
      observeBodies();
      // A decoded image replaces descendants of an already observed card.
      // Update its span before another frame can expose the old row height.
      measure();
    });
    changes.observe(grid, { childList: true, subtree: true });
    window.addEventListener("resize", measure);
    measure();
    return () => { observer?.disconnect(); changes.disconnect(); window.removeEventListener("resize", measure); };
  }, [enabled]);
  return <div ref={host} className={`post-list${enabled ? " masonry-feed" : ""}`}>{children}</div>;
}
