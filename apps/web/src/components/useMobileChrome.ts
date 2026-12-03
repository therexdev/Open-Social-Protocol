import { useEffect, useState } from "react";

/** Reclaim the mobile viewport while reading, without moving the feed or reacting to scroll jitter. */
export function useMobileChrome({ enabled, resetKey, blocked = false }: { enabled: boolean; resetKey: string; blocked?: boolean }) {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    setHidden(false);
    if (!enabled || blocked) return;
    const mobile = window.matchMedia?.("(max-width: 760px)");
    if (!mobile) return;
    const position = () => Math.max(0, Math.min(window.scrollY, Math.max(0, document.documentElement.scrollHeight - window.innerHeight)));
    let previous = position(), direction = 0, distance = 0, frame = 0;
    const reveal = () => { previous = position(); direction = 0; distance = 0; setHidden(false); };
    const editing = () => document.activeElement instanceof Element && !!document.activeElement.closest("input, textarea, select, [contenteditable='true']");
    const update = () => {
      frame = 0;
      if (!mobile.matches || editing() || document.querySelector("dialog[open]")) { reveal(); return; }
      const current = position(), delta = current - previous;
      previous = current;
      if (current <= 12) { reveal(); return; }
      if (Math.abs(delta) < 2) return;
      const next = Math.sign(delta);
      distance = next === direction ? distance + Math.abs(delta) : Math.abs(delta);
      direction = next;
      if (direction > 0 && current > 64 && distance >= 48) setHidden(true);
      else if (direction < 0 && distance >= 12) setHidden(false);
    };
    const scroll = () => { if (mobile.matches && !frame) frame = window.requestAnimationFrame(update); };
    const focus = (event: FocusEvent) => {
      if (event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable='true'], .topbar, .mobile-nav, dialog[open]")) reveal();
    };
    const key = (event: KeyboardEvent) => { if (event.key === "Tab") reveal(); };
    window.addEventListener("scroll", scroll, { passive: true });
    window.addEventListener("orientationchange", reveal);
    document.addEventListener("focusin", focus);
    document.addEventListener("keydown", key);
    mobile.addEventListener("change", reveal);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", scroll); window.removeEventListener("orientationchange", reveal);
      document.removeEventListener("focusin", focus); document.removeEventListener("keydown", key);
      mobile.removeEventListener("change", reveal);
    };
  }, [enabled, resetKey, blocked]);
  return enabled && !blocked && hidden;
}
