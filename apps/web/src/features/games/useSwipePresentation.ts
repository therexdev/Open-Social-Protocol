import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { GameChoice } from "@osp/sdk";

const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
const easing = "cubic-bezier(.22,.8,.25,1)";

/** Presentation only: tutorial frames never call a voting or transaction function. */
export function useSwipePresentation(surface: RefObject<HTMLDivElement | null>, showGuide: boolean, onGuideDone?: () => void, viewport?: RefObject<HTMLElement | null>) {
  const [feedback, setFeedback] = useState<{ choice: GameChoice; tutorial: boolean }>();
  const [staticGuide, setStaticGuide] = useState(false), [replay, setReplay] = useState(0);
  const mounted = useRef(true), done = useRef(onGuideDone); done.current = onGuideDone;
  const stop = useRef<() => void>(() => {}), animation = useRef<Animation | undefined>(undefined);
  const feedbackTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; stop.current(); animation.current?.cancel(); clearTimeout(feedbackTimer.current); };
  }, []);

  useEffect(() => {
    if (!showGuide && replay === 0) return;
    const element = surface.current;
    if (!element) return;
    let active = true, visible = !viewport, running = false;
    const timers: Array<ReturnType<typeof setTimeout>> = [];
    const motion = !reducedMotion() && element.animate ? element.animate([
      { transform: "translateX(0) rotate(0deg)", offset: 0 },
      { transform: "translateX(0) rotate(0deg)", offset: .10 },
      { transform: "translateX(52px) rotate(4deg)", offset: .22 },
      { transform: "translateX(52px) rotate(4deg)", offset: .35 },
      { transform: "translateX(0) rotate(0deg)", offset: .44 },
      { transform: "translateX(0) rotate(0deg)", offset: .52 },
      { transform: "translateX(-52px) rotate(-4deg)", offset: .65 },
      { transform: "translateX(-52px) rotate(-4deg)", offset: .78 },
      { transform: "translateX(0) rotate(0deg)", offset: .89 },
      { transform: "translateX(0) rotate(0deg)", offset: 1 },
    ].map(frame => ({ ...frame, easing })), { duration: 3000, easing: "linear" }) : undefined;
    const clearTimers = () => { timers.forEach(clearTimeout); timers.length = 0; };
    const feedbackAt = (ms: number) => ms >= 320 && ms < 1250 ? "agree" : ms >= 1600 && ms < 2650 ? "disagree" : undefined;
    // Visibility only starts/pauses the compositor animation. Scrolling needs no
    // frame-by-frame geometry reads, scroll listeners, or React state updates.
    const sync = () => {
      if (!active) return;
      const play = visible && !document.hidden;
      if (!motion) { setStaticGuide(play); return; }
      if (play === running) return;
      running = play; clearTimers();
      if (!play) { motion.pause(); setFeedback(current => current?.tutorial ? undefined : current); return; }
      const elapsed = Number(motion.currentTime ?? 0);
      const update = (ms: number) => { const choice = feedbackAt(ms); setFeedback(choice ? { choice, tutorial: true } : undefined); };
      update(elapsed); motion.play();
      for (const ms of [320, 1250, 1600, 2650]) if (ms > elapsed) timers.push(setTimeout(() => { if (active && running) update(ms); }, ms - elapsed));
    };
    motion?.pause();
    const observer = viewport?.current && typeof IntersectionObserver !== "undefined" ? new IntersectionObserver(entries => {
      const entry = entries[entries.length - 1];
      if (!entry) return;
      // Start after a useful part of the card is visible; avoid chattering near
      // the threshold while the user continues to scroll past it.
      visible = entry.isIntersecting && (visible || entry.intersectionRatio >= .3);
      sync();
    }, { threshold: [0, .3], rootMargin: "-64px 0px -48px 0px" }) : undefined;
    if (observer && viewport?.current) observer.observe(viewport.current);
    else visible = true;
    document.addEventListener("visibilitychange", sync);
    const cleanup = () => {
      active = false; clearTimers(); observer?.disconnect(); document.removeEventListener("visibilitychange", sync); motion?.cancel();
      if (mounted.current) { setFeedback(current => current?.tutorial ? undefined : current); setStaticGuide(false); }
    };
    stop.current = () => { cleanup(); if (mounted.current) done.current?.(); };
    setStaticGuide(false);
    sync();
    void motion?.finished.then(() => { if (active) stop.current(); }).catch(() => {});
    return cleanup;
  }, [surface, showGuide, replay, viewport]);

  const interrupt = useCallback(() => stop.current(), []);
  const dismiss = useCallback(async (choice: GameChoice, offset: number) => {
    interrupt(); clearTimeout(feedbackTimer.current);
    if (mounted.current) setFeedback({ choice, tutorial: false });
    feedbackTimer.current = setTimeout(() => { if (mounted.current) setFeedback(undefined); }, 750);
    const element = surface.current;
    if (!element) return;
    animation.current?.cancel();
    const direction = choice === "agree" ? 1 : -1;
    const motion = element.animate?.([
      { transform: `translateX(${offset}px) rotate(${offset / 24}deg)`, opacity: 1 },
      { transform: reducedMotion() ? "none" : `translateX(${direction * (window.innerWidth + 200)}px) rotate(${direction * 10}deg)`, opacity: 0 },
    ], { duration: reducedMotion() ? 0 : 240, easing, fill: "forwards" });
    animation.current = motion;
    await motion?.finished.catch(() => {});
  }, [surface, interrupt]);

  const restore = useCallback(async () => {
    clearTimeout(feedbackTimer.current);
    if (mounted.current) setFeedback(undefined);
    const element = surface.current;
    const from = element ? getComputedStyle(element).transform : "none";
    animation.current?.cancel(); animation.current = undefined;
    if (!element || !mounted.current) return;
    const motion = element.animate?.([{ transform: from, opacity: .15 }, { transform: "none", opacity: 1 }], { duration: reducedMotion() ? 0 : 180, easing });
    animation.current = motion;
    await motion?.finished.catch(() => {});
  }, [surface]);

  return { feedback, staticGuide, interrupt, dismiss, restore, replay: () => { interrupt(); setReplay(v => v + 1); } };
}
