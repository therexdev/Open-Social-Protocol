import { act, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useSwipeTabs } from "../../components/useSwipeTabs";
import { useSettings } from "../../stores/settings";
import { PostActionMenu, type PostAction } from "./PostActionMenu";
let root: Root, box: HTMLDivElement;
const run = vi.fn(), open = vi.fn(), swipe = vi.fn(), control = vi.fn();
const actions: PostAction[] = [
  { id: "appreciate", label: "Appreciate", icon: "heart", run: () => run("appreciate") }, { id: "reply", label: "Reply", icon: "message", run: () => run("reply") },
  { id: "share", label: "Share", icon: "share", run: () => run("share") }, { id: "kai", label: "Ask KAI", icon: "kai", run: () => run("kai") },
];
function View({ controls = false, variant = "post" }: { controls?: boolean; variant?: "post" | "message" }) {
  const host = useRef<HTMLElement>(null);
  return <section {...useSwipeTabs(swipe)}><article ref={host} tabIndex={0} onClick={open}><p>Post body</p><a href="#author">Author</a>
    {controls && ["love", "comments"].map(name => <button key={name} data-control={name} onClick={event => { event.stopPropagation(); control(name); }}>{name}</button>)}
    <PostActionMenu host={host} actions={actions} variant={variant}/></article></section>;
}
beforeEach(async () => { useSettings.setState({ postActionHand: "right" }); vi.clearAllMocks(); box = document.createElement("div"); document.body.append(box); root = createRoot(box); await act(async () => root.render(<View/>)); });
afterEach(async () => { await act(async () => root.unmount()); box.remove(); vi.useRealTimers(); vi.restoreAllMocks(); });
const surface = () => box.querySelector("article")!;
function pointer(type: string, x = 160, y = 240, target: Element = surface(), pointerType = "mouse") {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y });
  Object.defineProperties(event, { pointerType: { value: pointerType }, pointerId: { value: 1 }, isPrimary: { value: true } }); target.dispatchEvent(event);
  if (type === "pointermove" && vi.isFakeTimers()) vi.advanceTimersByTime(17);
}
it("has no extra action button and supports the context-menu keyboard shortcut and Escape", async () => {
  expect(box.querySelector("button")).toBeNull();
  await act(async () => surface().dispatchEvent(new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true })));
  expect(run).not.toHaveBeenCalled(); expect(document.querySelectorAll('[role="menuitem"]')).toHaveLength(4);
  document.querySelector<HTMLButtonElement>('[data-post-action="appreciate"]')!.focus();
  await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })));
  expect(document.activeElement?.textContent).toBe("Reply");
  await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  expect(document.querySelector('[role="menu"]')).toBeNull(); expect(document.activeElement).toBe(surface());
});
it("holds anywhere on the body and runs a slide selection only once without opening the post", async () => {
  vi.useFakeTimers();
  await act(async () => { pointer("pointerdown", 160, 240, box.querySelector("p")!); vi.advanceTimersByTime(450); });
  const target = bubbleTargets().kai!;
  await act(async () => { pointer("pointerup",target.x,target.y); surface().click(); });
  expect(surface().hasAttribute("data-holding")).toBe(false); expect(run).toHaveBeenCalledTimes(1); expect(open).not.toHaveBeenCalled(); expect(document.querySelector('[role="menu"]')).toBeNull();
});
it("cancels scrolling and pointer cancellation, and leaves links to their normal behavior", async () => {
  vi.useFakeTimers();
  await act(async () => { pointer("pointerdown"); pointer("pointermove", 160, 300); vi.advanceTimersByTime(500); });
  expect(document.querySelector('[role="menu"]')).toBeNull();
  await act(async () => { pointer("pointerdown"); vi.advanceTimersByTime(450); pointer("pointercancel"); });
  expect(document.querySelector('[role="menu"]')).toBeNull(); expect(run).not.toHaveBeenCalled();
  await act(async () => { pointer("pointerdown", 160, 240, box.querySelector("a")!); vi.advanceTimersByTime(500); });
  expect(document.querySelector('[role="menu"]')).toBeNull();
});
it("clamps the complete orbit inside the viewport and dismisses without navigating", async () => {
  vi.useFakeTimers();
  await act(async () => { pointer("pointerdown", 2, 2); vi.advanceTimersByTime(450); pointer("pointerup"); });
  const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
  expect(parseFloat(menu.style.left)).toBeGreaterThanOrEqual(118); expect(parseFloat(menu.style.top)).toBeGreaterThanOrEqual(118);
  await act(async () => { pointer("pointerdown"); surface().click(); });
  expect(open).not.toHaveBeenCalled(); expect(document.querySelector('[role="menu"]')).toBeNull();
});

it("mirrors the quarter-circle for the saved left-hand preference", async () => {
  vi.useFakeTimers();
  await act(async () => useSettings.getState().update({ postActionHand: "left" }));
  await act(async () => { pointer("pointerdown"); vi.advanceTimersByTime(450); });
  const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
  expect(menu.dataset.hand).toBe("left");
  for (const bubble of menu.querySelectorAll<HTMLElement>('[role="menuitem"]')) {
    expect(parseFloat(bubble.style.getPropertyValue("--bubble-x"))).toBeGreaterThanOrEqual(0);
    expect(parseFloat(bubble.style.getPropertyValue("--bubble-y"))).toBeLessThanOrEqual(0);
  }
});

function bubbleTargets() {
  const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
  const targets: Record<string,{x:number;y:number}> = {};
  for (const button of menu.querySelectorAll<HTMLButtonElement>('[data-post-action]')) {
    const x = parseFloat(menu.style.left) + parseFloat(button.style.getPropertyValue("--bubble-x"));
    const y = parseFloat(menu.style.top) + parseFloat(button.style.getPropertyValue("--bubble-y"));
    vi.spyOn(button,"getBoundingClientRect").mockReturnValue({ x:x-35,y:y-35,left:x-35,top:y-35,right:x+35,bottom:y+35,width:70,height:70,toJSON:()=>({}) });
    targets[button.dataset.postAction!] = {x,y};
  }
  return targets;
}
function touch(type: string,x:number,y:number,target:Element=surface(),identifier=7) {
  const point = { identifier,clientX:x,clientY:y,target };
  const event = new Event(type,{bubbles:true,cancelable:true});
  Object.defineProperties(event,{touches:{value:type === "touchend" || type === "touchcancel" ? [] : [point]},changedTouches:{value:[point]}});
  target.dispatchEvent(event);if(type === "touchmove" && vi.isFakeTimers())vi.advanceTimersByTime(17);return event;
}
it("tracks a real touch past pointer cancellation, highlights on/off targets, and selects only on lift",async()=>{
  vi.useFakeTimers();
  await act(async()=>{pointer("pointerdown",250,300,surface(),"touch");touch("touchstart",250,300);vi.advanceTimersByTime(450);});
  const targets=bubbleTargets();
  await act(async()=>{pointer("pointercancel",250,300,surface(),"touch");pointer("lostpointercapture",250,300,surface(),"touch");});
  expect(document.querySelector('[role="menu"]')).not.toBeNull();
  let moving!:Event;
  await act(async()=>{moving=touch("touchmove",targets.reply!.x,targets.reply!.y);});
  expect(moving.defaultPrevented).toBe(true);expect(document.querySelector('[data-post-action="reply"]')!.classList.contains("is-target")).toBe(true);expect(run).not.toHaveBeenCalled();
  await act(async()=>{touch("touchmove",700,700);});
  expect(document.querySelector(".is-target")).toBeNull();
  await act(async()=>{touch("touchmove",targets.share!.x,targets.share!.y);});
  expect(document.querySelector('[data-post-action="share"]')!.classList.contains("is-target")).toBe(true);
  let release!:Event;
  await act(async()=>{release=touch("touchend",targets.share!.x,targets.share!.y);surface().click();});
  expect(release.defaultPrevented).toBe(true);expect(run).toHaveBeenCalledExactlyOnceWith("share");expect(open).not.toHaveBeenCalled();expect(document.querySelector('[role="menu"]')).toBeNull();
});
it("does not also switch feeds when a held touch slides horizontally to Appreciate",async()=>{
  vi.useFakeTimers();await act(async()=>{touch("touchstart",250,300,box.querySelector("p")!);vi.advanceTimersByTime(450);});
  const target=bubbleTargets().appreciate!;
  await act(async()=>{touch("touchmove",target.x,target.y,box.querySelector("p")!);touch("touchend",target.x,target.y,box.querySelector("p")!);});
  expect(run).toHaveBeenCalledExactlyOnceWith("appreciate");expect(swipe).not.toHaveBeenCalled();
});
it("allows normal scrolling before the hold and cancels an interrupted touch without selecting",async()=>{
  vi.useFakeTimers();let moving!:Event;
  await act(async()=>{touch("touchstart",200,300);moving=touch("touchmove",200,350);vi.advanceTimersByTime(450);});
  expect(moving.defaultPrevented).toBe(false);expect(document.querySelector('[role="menu"]')).toBeNull();
  await act(async()=>{touch("touchstart",200,300);vi.advanceTimersByTime(450);touch("touchcancel",200,300);});
  expect(run).not.toHaveBeenCalled();expect(document.querySelector('[role="menu"]')).toBeNull();
});
it("leaves the menu tappable when a held touch is released between the actions",async()=>{
  vi.useFakeTimers();await act(async()=>{touch("touchstart",250,300);vi.advanceTimersByTime(450);touch("touchend",250,300);});
  expect(run).not.toHaveBeenCalled();expect(document.querySelector('[role="menu"]')).not.toBeNull();
  await act(async()=>document.querySelector<HTMLButtonElement>('[data-post-action="reply"]')!.click());
  expect(run).toHaveBeenCalledExactlyOnceWith("reply");
});

it("does not select a bubble animating past the finger until the reader deliberately slides",async()=>{
  vi.useFakeTimers();await act(async()=>{touch("touchstart",250,300);vi.advanceTimersByTime(425);});
  const button=document.querySelector<HTMLButtonElement>('[data-post-action="appreciate"]')!;
  vi.spyOn(button,"getBoundingClientRect").mockReturnValue({x:215,y:265,left:215,top:265,right:285,bottom:335,width:70,height:70,toJSON:()=>({})});
  await act(async()=>{touch("touchmove",252,302);touch("touchend",252,302);});
  expect(run).not.toHaveBeenCalled();expect(document.querySelector('[role="menu"]')).not.toBeNull();
});

it.each(["love", "comments"])("does not swallow the first %s tap after scrolling cancels a body gesture", async name => {
  await act(async () => root.render(<View controls/>));
  const button = box.querySelector<HTMLButtonElement>(`[data-control="${name}"]`)!;
  await act(async () => {
    pointer("pointerdown", 160, 240, box.querySelector("p")!);
    pointer("pointermove", 160, 300); pointer("pointerup", 160, 300);
    pointer("pointerdown", 180, 350, button); pointer("pointerup", 180, 350, button); button.click();
  });
  expect(control).toHaveBeenCalledExactlyOnceWith(name); expect(open).not.toHaveBeenCalled();
});

it("keeps controls keyboard-accessible after a cancelled touch with no generated click", async () => {
  await act(async () => root.render(<View controls/>));
  await act(async () => { touch("touchstart", 200, 300); touch("touchmove", 200, 350); touch("touchcancel", 200, 350); });
  await act(async () => box.querySelector<HTMLButtonElement>('[data-control="comments"]')!.click());
  expect(control).toHaveBeenCalledExactlyOnceWith("comments");
});

it("dismisses a held menu and activates a tapped comment control in the same press", async () => {
  vi.useFakeTimers(); await act(async () => root.render(<View controls/>));
  await act(async () => { pointer("pointerdown", 160, 240); vi.advanceTimersByTime(450); pointer("pointerup", 160, 240); });
  expect(document.querySelector('[role="menu"]')).not.toBeNull();
  const button = box.querySelector<HTMLButtonElement>('[data-control="comments"]')!;
  await act(async () => { pointer("pointerdown", 180, 350, button); button.focus(); pointer("pointerup", 180, 350, button); button.click(); });
  expect(control).toHaveBeenCalledExactlyOnceWith("comments");
  expect(document.querySelector('[role="menu"]')).toBeNull(); expect(open).not.toHaveBeenCalled();
});

it.each(["post","message"] as const)("pulses once on hold and each new %s bubble, and respects Off",async variant=>{
  const vibrate=vi.fn();Object.defineProperty(navigator,"vibrate",{value:vibrate,configurable:true});
  await act(async()=>{useSettings.setState({hapticStrength:3});root.render(<View variant={variant}/>);});vi.useFakeTimers();
  await act(async()=>{touch("touchstart",250,300);vi.advanceTimersByTime(450);});expect(vibrate).toHaveBeenCalledExactlyOnceWith(75);
  const targets=bubbleTargets();
  await act(async()=>{touch("touchmove",targets.reply!.x,targets.reply!.y);touch("touchmove",targets.reply!.x,targets.reply!.y);});expect(vibrate.mock.calls.map(v=>v[0])).toEqual([75,48]);
  await act(async()=>{touch("touchmove",700,700);touch("touchmove",targets.reply!.x,targets.reply!.y);});expect(vibrate).toHaveBeenCalledTimes(3);
  await act(async()=>{useSettings.getState().update({hapticStrength:0});touch("touchmove",700,700);touch("touchmove",targets.share!.x,targets.share!.y);});expect(vibrate).toHaveBeenCalledTimes(3);
  await act(async()=>touch("touchcancel",0,0));delete (navigator as any).vibrate;useSettings.setState({hapticStrength:3});
});

it("tracks mouse slides and lift outside the original message without leaving a stuck menu", async () => {
  vi.useFakeTimers(); await act(async () => root.render(<View variant="message"/>));
  await act(async () => { pointer("pointerdown", 250, 400); vi.advanceTimersByTime(400); });
  const target = bubbleTargets().reply!;
  await act(async () => { pointer("pointermove", target.x, target.y, document.body); pointer("pointerup", target.x, target.y, document.body); });
  expect(run).toHaveBeenCalledExactlyOnceWith("reply"); expect(document.querySelector('[role="menu"]')).toBeNull();
  await act(async () => { touch("touchstart", 250, 400); vi.advanceTimersByTime(400); });
  expect(document.querySelector('[role="menu"]')).not.toBeNull();
});

it("clears every lifted bubble while sliding away, blocks text selection and ignores a native touch context menu", async () => {
  vi.useFakeTimers(); await act(async () => root.render(<View variant="message"/>));
  await act(async () => { touch("touchstart", 250, 400); vi.advanceTimersByTime(400); });
  const menu = document.querySelector<HTMLElement>('[role="menu"]')!, top = menu.style.top, targets = bubbleTargets();
  expect(parseFloat(top) + 44).toBeLessThanOrEqual(400 - 48);
  const select = new Event("selectstart", { bubbles: true, cancelable: true });
  await act(async () => { surface().dispatchEvent(select); surface().dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 250, clientY: 400 })); });
  expect(select.defaultPrevented).toBe(true); expect(menu.style.top).toBe(top);
  for (const action of actions) {
    const point = targets[action.id]!;
    await act(async () => touch("touchmove", point.x, point.y));
    expect([...menu.querySelectorAll(".is-target")].map(button => (button as HTMLElement).dataset.postAction)).toEqual([action.id]);
  }
  await act(async () => touch("touchmove", 700, 700));
  expect(menu.querySelector(".is-target")).toBeNull();
  await act(async () => touch("touchend", 700, 700)); expect(run).not.toHaveBeenCalled();
});

it("cancels a held gesture on interruption and recovers on the next hold", async () => {
  vi.useFakeTimers();
  await act(async () => { touch("touchstart", 250, 400); vi.advanceTimersByTime(400); window.dispatchEvent(new Event("blur")); });
  expect(document.querySelector('[role="menu"]')).toBeNull(); expect(surface().hasAttribute("data-holding")).toBe(false);
  await act(async () => { touch("touchstart", 250, 400); vi.advanceTimersByTime(400); });
  const point = bubbleTargets().share!;
  await act(async () => { touch("touchmove", point.x, point.y); touch("touchend", point.x, point.y); });
  expect(run).toHaveBeenCalledExactlyOnceWith("share");
});
