import { useEffect, useId, useImperativeHandle, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject, type Ref, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "../../components/Icon";
import { useSettings } from "../../stores/settings";
import { placePostActionArc, postActionArc } from "./postActionArc";
import { messageActionLayout, placeMessageActions, type ActionOffset } from "./messageActionLayout";
import { useHoldActionMenu, type MenuInput } from "./useHoldActionMenu";
import { hapticFeedback } from "../../util/haptics";
import { AppreciationHeart } from "./AppreciationBurst";
export { POST_CONTROL } from "./useHoldActionMenu";

export interface PostAction { id: string; label: string; shortLabel?: string; icon?: IconName; content?: ReactNode; group?: "reaction"; run: () => void; disabled?: boolean }
export interface ActionMenuControl { open: (anchor?: HTMLElement) => void }
type Position = { left: number; top: number; offsets: ActionOffset[]; input: MenuInput };
type Target = { id: string; rect: DOMRect };
let activeMenu: (() => void) | undefined;

/** Fixed hit areas, animated artwork and one selection owner per open menu. */
export function PostActionMenu({ actions, host, disabled = false, variant = "post", label = "Post actions", control, onOpenChange }: { actions: PostAction[]; host: RefObject<HTMLElement | null>; disabled?: boolean; variant?: "post" | "message"; label?: string; control?: Ref<ActionMenuControl>; onOpenChange?: (open:boolean)=>void }) {
  const hand = useSettings(state => state.postActionHand ?? "right");
  const [position, setPosition] = useState<Position>();
  const [hovered, setHovered] = useState<string>();
  const hoveredRef = useRef<string | undefined>(undefined), menu = useRef<HTMLDivElement>(null), targets = useRef<Target[]>([]);
  const current = useRef({ actions, onOpenChange }); current.current = { actions, onOpenChange };
  const keyboardMenu = useRef(false), isOpen = useRef(false), id = useId();
  const target = (next: string | undefined) => {
    if (next === hoveredRef.current) return;
    hoveredRef.current = next; setHovered(next);
    if (next) hapticFeedback("target");
  };
  const close = (restore = false) => {
    hold.cancel(); targets.current = [];
    if (activeMenu === dismiss) activeMenu = undefined;
    if (host.current) delete host.current.dataset.actionMenuOpen;
    setPosition(undefined); hoveredRef.current = undefined; setHovered(undefined);
    if (isOpen.current) { isOpen.current = false; current.current.onOpenChange?.(false); }
    if (restore && keyboardMenu.current) host.current?.focus({ preventScroll: true });
  };
  const closeRef = useRef(close); closeRef.current = close;
  const dismiss = useRef(() => closeRef.current()).current;
  const place = (x: number, y: number, input: MenuInput) => {
    if (activeMenu && activeMenu !== dismiss) activeMenu();
    activeMenu = dismiss; keyboardMenu.current = input === "keyboard";
    targets.current = []; target(undefined);
    const viewport = window.visualViewport;
    const view = { left: viewport?.offsetLeft ?? 0, top: viewport?.offsetTop ?? 0, width: viewport?.width ?? window.innerWidth, height: viewport?.height ?? window.innerHeight };
    const offsets = variant === "message" ? messageActionLayout(current.current.actions.map(action => action.group), view.width) : postActionArc(hand, current.current.actions.length);
    setPosition({ ...(variant === "message" ? placeMessageActions(x, y, view, offsets) : placePostActionArc(x, y, view, hand)), offsets, input });
    if (host.current) host.current.dataset.actionMenuOpen = "true";
    if (!isOpen.current) { isOpen.current = true; current.current.onOpenChange?.(true); }
  };
  const measure = () => {
    targets.current = [...menu.current?.querySelectorAll<HTMLButtonElement>("[data-post-action]") ?? []]
      .map(button => ({ id: button.dataset.postAction!, rect: button.getBoundingClientRect() })).filter(value => value.rect.width > 0);
  };
  const actionAt = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (!targets.current.length) measure();
    let selected: PostAction | undefined, distance = Infinity;
    for (const { id, rect } of targets.current) {
      const action = current.current.actions.find(action => action.id === id && !action.disabled);
      if (!action || x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) continue;
      const candidate = Math.hypot(x - rect.left - rect.width / 2, y - rect.top - rect.height / 2);
      if (candidate < distance) { selected = action; distance = candidate; }
    }
    return selected;
  };
  const hold = useHoldActionMenu({ host, disabled,
    open: (x, y, input) => { hapticFeedback("open"); place(x, y, input); },
    move: (x, y, moved) => target(moved ? actionAt(x, y)?.id : undefined),
    release: (x, y, moved) => {
      const action = moved ? actionAt(x, y) : undefined;
      if (action) { close(); action.run(); } else target(undefined);
    },
    dismiss: () => close(),
  });
  useImperativeHandle(control, () => ({ open: (anchor?: HTMLElement) => {
    if (disabled) return;
    const rect = (anchor ?? host.current)?.getBoundingClientRect();
    if (rect) { hold.cancel(); place(rect.left + rect.width / 2, rect.top, "keyboard"); }
  } }));
  const actionIds = actions.map(action => `${action.id}:${action.group ?? ""}`).join("|");
  useLayoutEffect(() => { if (position) measure(); }, [position, actionIds]);
  useEffect(() => { if (disabled) closeRef.current(); }, [disabled]);
  useEffect(() => () => { if (activeMenu === dismiss) activeMenu = undefined; }, [dismiss]);
  useEffect(() => {
    if (!position) return;
    if (keyboardMenu.current) menu.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({ preventScroll: true });
    const outside = (event: Event) => {
      if (menu.current?.contains(event.target as Node)) return;
      if (hold.gesture.current?.held && event.type === "focusin") return;
      if (host.current?.contains(event.target as Node)) hold.suppressClick.current = true;
      closeRef.current();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); closeRef.current(true); return; }
      if (!["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const buttons = [...menu.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []];
      const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : (index + (["ArrowLeft", "ArrowUp"].includes(event.key) ? -1 : 1) + buttons.length) % buttons.length;
      buttons[next]?.focus({ preventScroll: true });
    };
    const dismiss = () => closeRef.current();
    document.addEventListener("pointerdown", outside); document.addEventListener("focusin", outside); document.addEventListener("keydown", key);
    window.addEventListener("resize", dismiss); window.addEventListener("scroll", dismiss, true); window.addEventListener("blur", dismiss);
    window.visualViewport?.addEventListener("resize", dismiss); window.visualViewport?.addEventListener("scroll", dismiss);
    return () => {
      document.removeEventListener("pointerdown", outside); document.removeEventListener("focusin", outside); document.removeEventListener("keydown", key);
      window.removeEventListener("resize", dismiss); window.removeEventListener("scroll", dismiss, true); window.removeEventListener("blur", dismiss);
      window.visualViewport?.removeEventListener("resize", dismiss); window.visualViewport?.removeEventListener("scroll", dismiss);
    };
  }, [!!position]);
  return position && createPortal(<div ref={menu} id={id} role="menu" aria-label={label} className={`post-action-orbit${variant === "message" ? " chat-action-orbit" : ""}`} style={{ left: position.left, top: position.top }} data-hand={hand} data-input={position.input} data-no-swipe>
    {actions.map((action, index) => {
      const offset = position.offsets[index];
      if (!offset) return null;
      return <button key={action.id} role="menuitem" type="button" aria-label={action.label} title={action.shortLabel ? action.label : undefined} data-post-action={action.id} data-action-group={action.group} disabled={action.disabled}
        className={`post-action-bubble${hovered === action.id ? " is-target" : ""}`} style={{ "--bubble-x": `${offset.x}px`, "--bubble-y": `${offset.y}px`, "--bubble-index": index } as CSSProperties}
        onPointerEnter={event => { if (event.pointerType === "mouse" && !hold.gesture.current?.held) target(action.disabled ? undefined : action.id); }}
        onPointerLeave={event => { if (event.pointerType === "mouse" && !hold.gesture.current?.held) target(undefined); }}
        onClick={event => { event.stopPropagation(); close(true); action.run(); }}>
        <span className="post-action-art"><span className="post-action-disc">{action.content ?? (action.icon === "heart" ? <AppreciationHeart/> : action.icon && <Icon name={action.icon} size={25}/>)}</span><span className="post-action-label">{action.shortLabel ?? action.label}</span></span>
      </button>;
    })}
  </div>, host.current?.closest("dialog[open]") ?? document.body);
}
