import { useEffect, useId, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "../../components/Icon";

export interface PostAction { id: string; label: string; icon: IconName; run: () => void; disabled?: boolean }

/** A tap opens ordinary buttons; a deliberate hold also supports slide-and-release selection. */
export function PostActionMenu({ actions }: { actions: PostAction[] }) {
  const [position, setPosition] = useState<{ left: number; top: number }>();
  const [hovered, setHovered] = useState<string>();
  const trigger = useRef<HTMLButtonElement>(null), menu = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const gesture = useRef<{ pointer: number; x: number; y: number; held: boolean }>(undefined);
  const suppressClick = useRef(false), id = useId();
  const close = (restore = false) => {
    setPosition(undefined); setHovered(undefined);
    if (restore) trigger.current?.focus({ preventScroll: true });
  };
  const place = () => {
    const rect = trigger.current?.getBoundingClientRect();
    if (!rect) return;
    const width = Math.min(296, window.innerWidth - 24);
    setPosition({ left: Math.max(12, Math.min(window.innerWidth - width - 12, rect.right - width)),
      top: Math.max(12, Math.min(window.innerHeight - 208, rect.top - 202)) });
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!position) return;
    if (!gesture.current?.held) menu.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    const outside = (event: Event) => {
      if (!trigger.current?.contains(event.target as Node) && !menu.current?.contains(event.target as Node)) close();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); close(true); }
      if (!["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const buttons = [...menu.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []];
      const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
        : (current + (["ArrowLeft", "ArrowUp"].includes(event.key) ? -1 : 1) + buttons.length) % buttons.length;
      buttons[next]?.focus();
    };
    const dismiss = () => { gesture.current = undefined; close(); };
    document.addEventListener("pointerdown", outside); document.addEventListener("focusin", outside); document.addEventListener("keydown", key);
    window.addEventListener("resize", dismiss); window.addEventListener("scroll", dismiss, true);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("focusin", outside); document.removeEventListener("keydown", key);
      window.removeEventListener("resize", dismiss); window.removeEventListener("scroll", dismiss, true); };
  }, [!!position]);
  const finish = (event: PointerEvent<HTMLButtonElement>, cancelled = false) => {
    clearTimeout(timer.current);
    const began = gesture.current; gesture.current = undefined;
    if (!began?.held || began.pointer !== event.pointerId) return;
    suppressClick.current = true;
    const target = document.elementFromPoint?.(event.clientX, event.clientY)?.closest<HTMLButtonElement>("[data-post-action]");
    const action = actions.find(action => action.id === target?.dataset.postAction);
    if (!cancelled && action && !action.disabled) { close(true); action.run(); }
    else if (cancelled) close(true);
    else menu.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
  };
  return <>
    <button ref={trigger} type="button" className="btn btn-ghost engagement-icon post-action-trigger" aria-label="Post actions"
      title="Post actions · tap, or hold and slide" aria-haspopup="menu" aria-expanded={!!position} aria-controls={id}
      onContextMenu={event => event.preventDefault()}
      onPointerDown={event => {
        if (event.button !== 0 || !event.isPrimary) return;
        suppressClick.current = false;
        gesture.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, held: false };
        event.currentTarget.setPointerCapture?.(event.pointerId);
        timer.current = setTimeout(() => { if (gesture.current) { gesture.current.held = true; place(); } }, 320);
      }}
      onPointerMove={event => {
        const began = gesture.current; if (!began || began.pointer !== event.pointerId) return;
        if (!began.held) { if (Math.hypot(event.clientX - began.x, event.clientY - began.y) > 12) { clearTimeout(timer.current); gesture.current = undefined; suppressClick.current = true; } return; }
        const target = document.elementFromPoint?.(event.clientX, event.clientY)?.closest<HTMLButtonElement>("[data-post-action]");
        setHovered(target?.dataset.postAction);
      }}
      onPointerUp={event => finish(event)} onPointerCancel={event => finish(event, true)}
      onLostPointerCapture={() => { clearTimeout(timer.current); gesture.current = undefined; }}
      onClick={() => {
        if (suppressClick.current) { suppressClick.current = false; return; }
        if (position) close(true); else place();
      }}><Icon name="more" size={20}/></button>
    {position && createPortal(<div ref={menu} id={id} role="menu" aria-label="Post actions" className="post-action-fan"
      style={{ ...position, "--fan-count": actions.length } as CSSProperties} data-no-swipe>
      <span className="post-action-hint">Choose an action</span>
      <div className="post-action-options">{actions.map((action, index) => <button key={action.id} role="menuitem" type="button"
        data-post-action={action.id} disabled={action.disabled} className={hovered === action.id ? "is-target" : ""}
        style={{ "--fan-index": index } as CSSProperties} onClick={() => { close(true); action.run(); }}>
        <Icon name={action.icon} size={24}/><span>{action.label}</span>
      </button>)}</div>
      <span className="post-action-caption">Tap an action, or hold and slide</span>
    </div>, trigger.current?.closest("dialog[open]") ?? document.body)}
  </>;
}
