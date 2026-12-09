import { useEffect, useRef, type RefObject } from "react";

export const POST_CONTROL = "a,button,input,textarea,select,video,audio,[contenteditable],[role=button],[data-post-control]";
export type MenuInput = "touch" | "mouse" | "keyboard";
type Gesture = { source: "pointer" | "touch"; id: number; x: number; y: number; held: boolean; input: MenuInput };
interface HoldOptions {
  host: RefObject<HTMLElement | null>;
  disabled: boolean;
  open(x: number, y: number, input: MenuInput): void;
  move(x: number, y: number, moved: boolean): void;
  release(x: number, y: number, moved: boolean): void;
  dismiss(): void;
}

/** One event stream owns a press. Document listeners exist only for that press. */
export function useHoldActionMenu(options: HoldOptions) {
  const latest = useRef(options); latest.current = options;
  const gesture = useRef<Gesture | undefined>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const frame = useRef<number | undefined>(undefined);
  const releaseListeners = useRef(() => {});
  const suppressClick = useRef(false);
  const cancel = () => {
    clearTimeout(timer.current);
    if (frame.current !== undefined) cancelAnimationFrame(frame.current);
    frame.current = undefined; gesture.current = undefined;
    releaseListeners.current(); releaseListeners.current = () => {};
    if (options.host.current) delete options.host.current.dataset.holding;
  };
  useEffect(() => {
    const surface = options.host.current;
    if (!surface || options.disabled) return;
    const eligible = (target: EventTarget | null) => {
      if (!(target instanceof Element) || target.closest("article") !== surface) return false;
      const control = target.closest(POST_CONTROL);
      return !control || control.matches(".image-zoom-trigger,.chat-image-button");
    };
    const dismiss = () => { cancel(); latest.current.dismiss(); };
    const move = (event: Event, x: number, y: number) => {
      const began = gesture.current;
      if (!began) return;
      if (!began.held) {
        if (Math.hypot(x - began.x, y - began.y) > 12) { suppressClick.current = true; dismiss(); }
        return;
      }
      if (event.cancelable) event.preventDefault();
      if (frame.current !== undefined) cancelAnimationFrame(frame.current);
      frame.current = requestAnimationFrame(() => {
        frame.current = undefined;
        if (gesture.current === began) latest.current.move(x, y, Math.hypot(x - began.x, y - began.y) >= 28);
      });
    };
    const finish = (event: Event, x: number, y: number) => {
      const began = gesture.current;
      cancel();
      if (!began?.held) return;
      if (event.cancelable) event.preventDefault();
      suppressClick.current = true;
      latest.current.release(x, y, Math.hypot(x - began.x, y - began.y) >= 28);
    };
    const pointerMove = (event: PointerEvent) => { if (gesture.current?.source === "pointer" && gesture.current.id === event.pointerId) move(event, event.clientX, event.clientY); };
    const pointerUp = (event: PointerEvent) => { if (gesture.current?.source === "pointer" && gesture.current.id === event.pointerId) finish(event, event.clientX, event.clientY); };
    const pointerCancel = (event: PointerEvent) => { if (gesture.current?.source === "pointer" && gesture.current.id === event.pointerId) dismiss(); };
    const touchMove = (event: TouchEvent) => {
      const began = gesture.current;
      if (began?.source !== "touch") return;
      const touch = Array.from(event.touches).find(point => point.identifier === began.id);
      if (touch) move(event, touch.clientX, touch.clientY);
    };
    const touchEnd = (event: TouchEvent) => {
      const began = gesture.current;
      if (began?.source !== "touch") return;
      const touch = Array.from(event.changedTouches).find(point => point.identifier === began.id);
      if (touch) finish(event, touch.clientX, touch.clientY);
    };
    const touchCancel = (event: TouchEvent) => { if (gesture.current?.source === "touch" && Array.from(event.changedTouches).some(point => point.identifier === gesture.current!.id)) dismiss(); };
    const additionalTouch = (event: TouchEvent) => { if (event.touches.length > 1) dismiss(); };
    const selection = (event: Event) => { if (gesture.current && event.cancelable) event.preventDefault(); };
    const begin = (source: Gesture["source"], id: number, x: number, y: number, input: MenuInput) => {
      cancel(); suppressClick.current = false;
      surface.dataset.holding = "true";
      const began: Gesture = { source, id, x, y, held: false, input }; gesture.current = began;
      timer.current = setTimeout(() => {
        if (gesture.current !== began) return;
        began.held = true; suppressClick.current = true;
        const selected = window.getSelection();
        if (selected?.anchorNode && surface.contains(selected.anchorNode)) selected.removeAllRanges();
        latest.current.open(x, y, input);
      }, 380);
      if (source === "touch") {
        document.addEventListener("touchstart", additionalTouch, { passive: true, capture: true });
        document.addEventListener("touchmove", touchMove, { passive: false, capture: true });
        document.addEventListener("touchend", touchEnd, { passive: false, capture: true });
        document.addEventListener("touchcancel", touchCancel, true);
      } else {
        document.addEventListener("pointermove", pointerMove, { passive: false, capture: true });
        document.addEventListener("pointerup", pointerUp, { passive: false, capture: true });
        document.addEventListener("pointercancel", pointerCancel, true);
      }
      document.addEventListener("selectstart", selection, true);
      window.addEventListener("blur", dismiss);
      window.addEventListener("scroll", dismiss, true);
      releaseListeners.current = () => {
        document.removeEventListener("touchstart", additionalTouch, true); document.removeEventListener("touchmove", touchMove, true);
        document.removeEventListener("touchend", touchEnd, true); document.removeEventListener("touchcancel", touchCancel, true);
        document.removeEventListener("pointermove", pointerMove, true); document.removeEventListener("pointerup", pointerUp, true); document.removeEventListener("pointercancel", pointerCancel, true);
        document.removeEventListener("selectstart", selection, true); window.removeEventListener("blur", dismiss); window.removeEventListener("scroll", dismiss, true);
      };
    };
    const pointerDown = (event: PointerEvent) => {
      if (gesture.current?.source === "touch" || event.pointerType === "touch" && "ontouchstart" in window) return;
      if (gesture.current && gesture.current.id !== event.pointerId) { dismiss(); return; }
      if (event.button === 0 && event.isPrimary && eligible(event.target)) begin("pointer", event.pointerId, event.clientX, event.clientY, event.pointerType === "touch" ? "touch" : "mouse");
    };
    const touchStart = (event: TouchEvent) => {
      if (event.touches.length !== 1) { if (gesture.current) dismiss(); return; }
      if (!eligible(event.target)) return;
      const point = event.touches[0]!; begin("touch", point.identifier, point.clientX, point.clientY, "touch");
    };
    const click = (event: MouseEvent) => {
      if (!suppressClick.current) return;
      suppressClick.current = false;
      if (eligible(event.target)) { event.preventDefault(); event.stopImmediatePropagation(); }
    };
    const context = (event: MouseEvent) => {
      if (!eligible(event.target) && !gesture.current?.held) return;
      event.preventDefault();
      if (!gesture.current && event.button === 2) latest.current.open(event.clientX, event.clientY, "mouse");
    };
    const key = (event: KeyboardEvent) => {
      if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
      event.preventDefault();
      const rect = surface.getBoundingClientRect(); latest.current.open(rect.left + rect.width / 2, rect.top + Math.min(rect.height / 2, 200), "keyboard");
    };
    surface.addEventListener("pointerdown", pointerDown); surface.addEventListener("touchstart", touchStart, { passive: true });
    surface.addEventListener("click", click, true); surface.addEventListener("contextmenu", context); surface.addEventListener("keydown", key);
    return () => {
      cancel(); surface.removeEventListener("pointerdown", pointerDown); surface.removeEventListener("touchstart", touchStart);
      surface.removeEventListener("click", click, true); surface.removeEventListener("contextmenu", context); surface.removeEventListener("keydown", key);
    };
  }, [options.host, options.disabled]);
  return { cancel, gesture, suppressClick };
}
