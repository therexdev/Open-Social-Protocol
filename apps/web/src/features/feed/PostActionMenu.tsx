import { useEffect, useId, useImperativeHandle, useRef, useState, type CSSProperties, type RefObject, type Ref, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "../../components/Icon";
import { useSettings } from "../../stores/settings";
import { placePostActionArc, postActionArc } from "./postActionArc";
import { hapticFeedback } from "../../util/haptics";
import { AppreciationHeart } from "./AppreciationBurst";

export interface PostAction { id: string; label: string; shortLabel?: string; icon?: IconName; content?: ReactNode; group?: "reaction"; run: () => void; disabled?: boolean }
export interface ActionMenuControl { open: (anchor?: HTMLElement) => void }
export const POST_CONTROL = "a,button,input,textarea,select,video,audio,[contenteditable],[role=button],[data-post-control]";
type Gesture = { source: "pointer" | "touch"; id: number; x: number; y: number; held: boolean };

/** Hold the post, slide to a bubble, and lift. Before the hold, native scrolling wins. */
export function PostActionMenu({ actions, host, disabled = false, variant = "post", label = "Post actions", control, onOpenChange }: { actions: PostAction[]; host: RefObject<HTMLElement | null>; disabled?: boolean; variant?: "post" | "message"; label?: string; control?: Ref<ActionMenuControl>; onOpenChange?: (open:boolean)=>void }) {
  const hand = useSettings(state => state.postActionHand ?? "right");
  const arc = variant==="message"?actions.map(action=>{const row=actions.filter(a=>a.group===action.group),index=row.indexOf(action);return {x:(index-(row.length-1)/2)*48,y:action.group==="reaction"?-86:-16};}):postActionArc(hand, actions.length), keyboardMenu = useRef(false);
  const [position, setPosition] = useState<{ left: number; top: number }>();
  const [hovered, setHovered] = useState<string>();
  const hoveredRef = useRef<string | undefined>(undefined);
  const target = (next: string | undefined) => {
    if (next === hoveredRef.current) return;
    hoveredRef.current = next; setHovered(next);
    if (next) hapticFeedback("target");
  };
  const menu = useRef<HTMLDivElement>(null), timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const releaseTouch = useRef<() => void>(() => {});
  const gesture = useRef<Gesture>(undefined), suppressClick = useRef(false), currentActions = useRef(actions), id = useId();
  currentActions.current = actions;
  const close = (restore = false) => {
    clearTimeout(timer.current); gesture.current = undefined; releaseTouch.current();
    if (host.current) delete host.current.dataset.holding;
    setPosition(undefined); hoveredRef.current = undefined; setHovered(undefined);
    onOpenChange?.(false);
    if (restore && keyboardMenu.current) host.current?.focus({ preventScroll: true });
  };
  const place = (x: number, y: number) => {
    const viewport = window.visualViewport;
    onOpenChange?.(true);
    if(variant==="message"){
      const left=viewport?.offsetLeft??0,top=viewport?.offsetTop??0,width=viewport?.width??window.innerWidth,height=viewport?.height??window.innerHeight;
      const half=Math.max(1,...["reaction",undefined].map(group=>currentActions.current.filter(a=>a.group===group).length))*24+8;
      setPosition({left:Math.max(left+half,Math.min(left+width-half,x)),top:Math.max(top+124,Math.min(top+height-40,y))});return;
    }
    setPosition(placePostActionArc(x, y, {
      left: viewport?.offsetLeft ?? 0, top: viewport?.offsetTop ?? 0,
      width: viewport?.width ?? window.innerWidth, height: viewport?.height ?? window.innerHeight,
    }, hand));
  };
  useImperativeHandle(control,()=>({open:(anchor?:HTMLElement)=>{if(disabled)return;keyboardMenu.current=true;const rect=(anchor??host.current)?.getBoundingClientRect();if(rect)place(rect.left+rect.width/2,rect.top);}}));
  useEffect(()=>{if(disabled)close();},[disabled]);
  // The outer target stays still as its artwork lifts. Choose the nearest target
  // where adjacent square hit areas meet, rather than relying on touch event.target.
  const actionAt = (x: number, y: number) => {
    let selected: string | undefined, distance = Infinity;
    for (const button of menu.current?.querySelectorAll<HTMLButtonElement>("[data-post-action]") ?? []) {
      if (button.disabled) continue;
      const rect = button.getBoundingClientRect();
      if (!rect.width || x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) continue;
      const candidate = Math.hypot(x - rect.left - rect.width / 2, y - rect.top - rect.height / 2);
      if (candidate < distance) { selected = button.dataset.postAction; distance = candidate; }
    }
    return currentActions.current.find(action => action.id === selected && !action.disabled);
  };
  useEffect(() => {
    const surface = host.current;
    if (!surface || disabled) return;
    const eligible = (target: EventTarget | null) => {
      if (!(target instanceof Element) || target.closest("article") !== surface) return false;
      const control = target.closest(POST_CONTROL);
      return !control || control.matches(".image-zoom-trigger");
    };
    const begin = (source: Gesture["source"], id: number, x: number, y: number) => {
      clearTimeout(timer.current); suppressClick.current = false; keyboardMenu.current = false;
      surface.dataset.holding = "true";
      gesture.current = { source, id, x, y, held: false };
      timer.current = setTimeout(() => {
        const began = gesture.current;
        if (!began) return;
        began.held = true; suppressClick.current = true;
        if (began.source === "pointer") surface.setPointerCapture?.(began.id);
        hapticFeedback("open");
        place(began.x, began.y);
      }, 420);
    };
    const move = (event: Event, x: number, y: number) => {
      const began = gesture.current;
      if (!began) return;
      if (!began.held) {
        if (Math.hypot(x - began.x, y - began.y) > 12) { suppressClick.current = true; close(); }
        return;
      }
      if (event.cancelable) event.preventDefault();
      target(Math.hypot(x - began.x, y - began.y) >= 28 ? actionAt(x, y)?.id : undefined);
    };
    const finish = (event: Event, x: number, y: number) => {
      clearTimeout(timer.current); delete surface.dataset.holding;
      const began = gesture.current; gesture.current = undefined; releaseTouch.current();
      if (!began?.held) return;
      if (event.cancelable) event.preventDefault();
      suppressClick.current = true;
      const action = Math.hypot(x - began.x, y - began.y) >= 28 ? actionAt(x, y) : undefined;
      if (action) { close(); action.run(); }
      else {
        target(undefined);
        if (began.source === "pointer") menu.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({ preventScroll: true });
      }
    };
    const pointerDown = (event: globalThis.PointerEvent) => {
      if (gesture.current?.source === "touch") return;
      if (gesture.current && event.pointerId !== gesture.current.id) { close(); return; }
      if (event.button !== 0 || !event.isPrimary || !eligible(event.target)) return;
      begin("pointer", event.pointerId, event.clientX, event.clientY);
    };
    const pointerMove = (event: globalThis.PointerEvent) => {
      if (gesture.current?.source === "pointer" && gesture.current.id === event.pointerId) move(event, event.clientX, event.clientY);
    };
    const pointerUp = (event: globalThis.PointerEvent) => {
      if (gesture.current?.source === "pointer" && gesture.current.id === event.pointerId) finish(event, event.clientX, event.clientY);
    };
    const cancelPointer = (event: globalThis.PointerEvent) => {
      // Android may cancel the pointer stream while the original touch is still
      // active. The touch stream owns that gesture until touchend/touchcancel.
      if (gesture.current?.source === "pointer" && gesture.current.id === event.pointerId) close();
    };
    const touchStart = (event: TouchEvent) => {
      if (event.touches.length !== 1) { if (gesture.current) close(); return; }
      if (!eligible(event.target)) return;
      const touch = event.touches[0]!;
      begin("touch", touch.identifier, touch.clientX, touch.clientY);
      // Only this active press needs a non-passive move listener. Ordinary feed
      // scrolling does not pass through one listener for every loaded post.
      document.addEventListener("touchstart", additionalTouch, { passive: true, capture: true });
      document.addEventListener("touchmove", touchMove, { passive: false, capture: true });
      document.addEventListener("touchend", touchEnd, { passive: false, capture: true });
      document.addEventListener("touchcancel", touchCancel, true);
      releaseTouch.current = () => {
        document.removeEventListener("touchstart", additionalTouch, true); document.removeEventListener("touchmove", touchMove, true);
        document.removeEventListener("touchend", touchEnd, true); document.removeEventListener("touchcancel", touchCancel, true);
        releaseTouch.current = () => {};
      };
    };
    const touchMove = (event: TouchEvent) => {
      const began = gesture.current;
      if (began?.source !== "touch") return;
      const touch = Array.from(event.touches).find(touch => touch.identifier === began.id);
      if (touch) move(event, touch.clientX, touch.clientY);
    };
    const touchEnd = (event: TouchEvent) => {
      const began = gesture.current;
      if (began?.source !== "touch") return;
      const touch = Array.from(event.changedTouches).find(touch => touch.identifier === began.id);
      if (touch) finish(event, touch.clientX, touch.clientY);
    };
    const touchCancel = (event: TouchEvent) => {
      const began = gesture.current;
      if (began?.source === "touch" && Array.from(event.changedTouches ?? []).some(touch => touch.identifier === began.id)) close();
    };
    const additionalTouch = (event: TouchEvent) => { if (gesture.current && event.touches.length > 1) close(); };
    const click = (event: MouseEvent) => {
      if (!suppressClick.current) return;
      suppressClick.current = false;
      // A cancelled scroll often produces no click. Its suppression must not
      // swallow the next independent tap on a heart, comment, link, or input.
      // Only the body/image click generated by the original gesture is blocked.
      if (!eligible(event.target)) return;
      delete surface.dataset.holding; event.preventDefault(); event.stopImmediatePropagation();
    };
    const context = (event: Event) => { if (!(event.target as Element).closest(POST_CONTROL) || gesture.current?.held) {event.preventDefault();if(variant==="message"&&!gesture.current?.held){const point=event as MouseEvent;keyboardMenu.current=true;place(point.clientX,point.clientY);}} };
    const key = (event: KeyboardEvent) => {
      if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
      keyboardMenu.current = true; event.preventDefault();
      const rect = surface.getBoundingClientRect(); place(rect.left + rect.width / 2, rect.top + Math.min(rect.height / 2, 200));
    };
    const dismiss = () => close();
    surface.addEventListener("pointerdown", pointerDown); surface.addEventListener("pointermove", pointerMove, { passive: false });
    surface.addEventListener("pointerup", pointerUp); surface.addEventListener("pointercancel", cancelPointer); surface.addEventListener("lostpointercapture", cancelPointer);
    surface.addEventListener("touchstart", touchStart, { passive: true });
    surface.addEventListener("click", click, true); surface.addEventListener("contextmenu", context); surface.addEventListener("keydown", key);
    window.addEventListener("scroll", dismiss, true);
    return () => {
      clearTimeout(timer.current); gesture.current = undefined; releaseTouch.current(); delete surface.dataset.holding;
      surface.removeEventListener("pointerdown", pointerDown); surface.removeEventListener("pointermove", pointerMove); surface.removeEventListener("pointerup", pointerUp);
      surface.removeEventListener("pointercancel", cancelPointer); surface.removeEventListener("lostpointercapture", cancelPointer); surface.removeEventListener("touchstart", touchStart);
      surface.removeEventListener("click", click, true); surface.removeEventListener("contextmenu", context); surface.removeEventListener("keydown", key);
      window.removeEventListener("scroll", dismiss, true);
    };
  }, [host, disabled, hand, variant]);
  useEffect(() => {
    if (!position) return;
    if (!gesture.current?.held) menu.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({ preventScroll: true });
    const outside = (event: Event) => {
      if (menu.current?.contains(event.target as Node)) return;
      if (host.current?.contains(event.target as Node)) suppressClick.current = true;
      close();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); close(true); }
      if (!["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const buttons = [...menu.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []];
      const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : (current + (["ArrowLeft", "ArrowUp"].includes(event.key) ? -1 : 1) + buttons.length) % buttons.length;
      buttons[next]?.focus({ preventScroll: true });
    };
    const dismiss = () => close();
    document.addEventListener("pointerdown", outside); document.addEventListener("focusin", outside); document.addEventListener("keydown", key);
    window.addEventListener("resize", dismiss);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("focusin", outside); document.removeEventListener("keydown", key); window.removeEventListener("resize", dismiss); };
  }, [!!position]);
  return position && createPortal(<div ref={menu} id={id} role="menu" aria-label={label} className={`post-action-orbit${variant==="message"?" chat-action-orbit":""}`} style={position} data-hand={hand} data-no-swipe>
    {actions.map((action, index) => {
      const offset = arc[index]!;
      return <button key={action.id} role="menuitem" type="button" aria-label={action.label} title={action.shortLabel ? action.label : undefined} data-post-action={action.id} data-action-group={action.group} disabled={action.disabled}
        className={`post-action-bubble${hovered === action.id ? " is-target" : ""}`} style={{ "--bubble-x": `${offset.x}px`, "--bubble-y": `${offset.y}px`, "--bubble-index": index } as CSSProperties}
        onPointerEnter={event => { if (event.pointerType !== "mouse") target(action.id); }}
        onPointerLeave={() => target(undefined)}
        onClick={event => { event.stopPropagation(); close(true); action.run(); }}>
        <span className="post-action-disc">{action.content??(action.icon === "heart" ? <AppreciationHeart/> : action.icon&&<Icon name={action.icon} size={25}/>)}</span><span className="post-action-label">{action.shortLabel ?? action.label}</span>
      </button>;
    })}
  </div>, host.current?.closest("dialog[open]") ?? document.body);
}
