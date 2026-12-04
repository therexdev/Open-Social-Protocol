import { useEffect, useRef, useState, type ImgHTMLAttributes } from "react";
import { createPortal } from "react-dom";

type OriginalLoader = (signal: AbortSignal) => Promise<{ src: string; release: () => void }>;
/** The small verified preview remains visible while a requested original loads. */
export function ZoomableImage({ src, alt = "Photo", loadOriginal, identity, ...props }: ImgHTMLAttributes<HTMLImageElement> & { loadOriginal?: OriginalLoader; identity?: string }) {
  const [expanded, setExpanded] = useState<string>();
  const imageId = identity ?? src;
  useEffect(() => setExpanded(undefined), [imageId]);
  return <>
    <button type="button" className="image-zoom-trigger" aria-label={`View full image: ${alt || "Photo"}`}
      onClick={event => { event.preventDefault(); event.stopPropagation(); setExpanded(imageId); }}>
      <img {...props} src={src} alt={alt}/>
    </button>
    {src && expanded === imageId && <ImageDialog src={src} alt={alt} loadOriginal={loadOriginal} onClose={() => setExpanded(undefined)}/>}
  </>;
}

function ImageDialog({ src, alt, onClose, loadOriginal }: { src: string; alt: string; onClose: () => void; loadOriginal?: OriginalLoader }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [original, setOriginal] = useState<string>(), [error, setError] = useState(false), [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!loadOriginal) return;
    const controller = new AbortController();
    let release: (() => void) | undefined;
    setError(false); setOriginal(undefined);
    void loadOriginal(controller.signal).then(value => {
      if (controller.signal.aborted) { value.release(); return; }
      release = value.release; setOriginal(value.src);
    }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => { controller.abort(); release?.(); };
  }, [loadOriginal, retry]);
  useEffect(() => {
    const dialog = ref.current!;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
    dialog.querySelector<HTMLButtonElement>("button")?.focus();
    return () => {
      if (dialog.open && typeof dialog.close === "function") dialog.close();
      document.body.style.overflow = overflow;
      if (previous?.isConnected) previous.focus();
    };
  }, []);
  return createPortal(<dialog ref={ref} className="image-lightbox" aria-label="Full image viewer"
    onCancel={event => { event.preventDefault(); onClose(); }} onClose={onClose}
    onKeyDown={event => { event.stopPropagation(); if (event.key === "Escape") { event.preventDefault(); onClose(); } }}
    onClick={event => { event.stopPropagation(); if (event.target === event.currentTarget) onClose(); }}>
    <div className="image-lightbox-frame">
      <button type="button" className="image-lightbox-close" aria-label="Close image viewer" onClick={onClose}>
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6"/></svg>
      </button>
      <img src={original ?? src} alt={alt || "Full image"} decoding="async" onError={() => { if (original) { setOriginal(undefined); setError(true); } }}/>
      {loadOriginal && !original && <p className="image-lightbox-status" role="status">{error ? <>Original unavailable. <button type="button" onClick={() => setRetry(n => n + 1)}>Retry original</button></> : "Loading full image…"}</p>}
    </div>
  </dialog>, document.body);
}
