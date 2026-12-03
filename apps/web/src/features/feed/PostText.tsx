import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { PostMarkdown } from "../../components/PostMarkdown";
import { fitPostPreview } from "../../util/postPreview";

export function PostText({ text, expanded = false, linkBase = "" }: { text: string; expanded?: boolean; linkBase?: string }) {
  const [show, setShow] = useState(false);
  const [fitted, setFitted] = useState({ text, limit: 600 });
  const body = useRef<HTMLDivElement>(null), collapsed = !expanded && !show;
  const limit = fitted.text === text ? fitted.limit : 600;
  const expand = useCallback(() => setShow(true), []);
  useLayoutEffect(() => {
    const node = body.current;
    if (!collapsed || !node) return;
    // Keep the initial bounded tree so widening a card can reveal more text again.
    const source = node.firstElementChild!.cloneNode(true) as HTMLElement;
    const measure = () => {
      const limit = fitPostPreview(source, node);
      setFitted(previous => previous.text === text && previous.limit === limit ? previous : { text, limit });
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure);
    observer?.observe(node);
    document.fonts?.addEventListener("loadingdone", measure);
    return () => { observer?.disconnect(); document.fonts?.removeEventListener("loadingdone", measure); };
  }, [text, collapsed]);
  return <><div ref={body} className={`post-text${collapsed ? " post-text-preview" : ""}`}><PostMarkdown text={text} linkBase={linkBase} preview={collapsed ? { limit, onExpand: expand } : undefined}/></div>
    {show && !expanded && <button type="button" className="btn btn-ghost" onClick={() => { setFitted({ text, limit: 600 }); setShow(false); }}>Show less</button>}</>;
}
