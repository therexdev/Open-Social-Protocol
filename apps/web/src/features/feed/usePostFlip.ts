import { useEffect, useRef, useState } from "react";

/** Swap faces only while the whole post is edge-on, and animate back on close. */
export function usePostFlip(open: boolean) {
  const [face, setFace] = useState(false);
  const [turn, setTurn] = useState<"to-kai" | "to-post">();
  const initial = useRef(true);
  useEffect(() => {
    if (initial.current && !open) return;
    initial.current = false;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { setFace(open); setTurn(undefined); return; }
    setTurn(open ? "to-kai" : "to-post");
    const swap = window.setTimeout(() => setFace(open), 320);
    const finish = window.setTimeout(() => setTurn(undefined), 680);
    return () => { window.clearTimeout(swap); window.clearTimeout(finish); };
  }, [open]);
  return { face, turn };
}
