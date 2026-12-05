import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GAME_DAY, type GameClaim } from "@osp/sdk";
import { ClaimsClient } from "./client";
import { ClaimCard, GamesPage, NewClaimPage, ClaimPage, PendingGameNotice } from "./Games";
import { ClaimsNavigation } from "./ClaimsNavigation";
import { useSwipeTabs } from "../../components/useSwipeTabs";
const f = vi.hoisted(() => ({ account: "bob" as string | undefined, correct: vi.fn(), answer: vi.fn(), check: vi.fn(), retry: vi.fn(), higher: vi.fn(), protocol: {} as any }));
vi.mock("../../api/services", () => ({ useServices: () => ({ protocol: f.protocol, indexer: { configured: false } }) }));
vi.mock("../../vault/context", () => ({ useVault: (selector: any) => selector({ status: f.account ? "unlocked" : "empty", session: f.account ? { identity: { account: f.account } } : undefined }) }));
vi.mock("../session", () => ({ useSubmitContext: () => f.account ? { signer: { getAddress: () => f.account }, client: f.protocol } : undefined, useSession: () => f.account ? { identity: { account: f.account, signer: { getAddress: () => f.account } }, keys: {} } : undefined }));
vi.mock("../profile/useProfileName", () => ({ useProfileName: (account: string) => account === "alice" ? "Alice" : account, useProfileInfo: () => undefined }));
vi.mock("../kai/VerificationBadge", () => ({ VerificationBadge: () => null }));
vi.mock("./client", async original => ({ ...await original<typeof import("./client")>(), correctGameClaim: f.correct, answerGameClaim: f.answer, checkPendingGame: f.check, retryPendingGame: f.retry, retryGameWithHigherAllowance: f.higher }));
let root: Root, host: HTMLDivElement;
function Location() { return <output data-location>{useLocation().pathname}{useLocation().search}</output>; }
const claim = (): GameClaim => ({ id: "a".repeat(43), author: "alice", resolver: "alice", statement: "This spacecraft will land before the deadline.", argument: "Its published mission plan supports this prediction.", sourceName: "Official mission results", sourceUrl: "https://example.org/mission", confirmsAt: Date.now() + 15 * GAME_DAY, closesAt: Date.now() + 7 * GAME_DAY, expiresAt: Date.now() + 45 * GAME_DAY, createdAt: Date.now(), votingDays: 7, agrees: 1, disagrees: 0 });
beforeEach(() => { vi.spyOn(ClaimsClient.prototype, "adminStatus").mockResolvedValue({enabled:false}); vi.spyOn(ClaimsClient.prototype, "resultHistory").mockResolvedValue({values:[],next_cursor:"0",now:String(Date.now())}); localStorage.clear(); f.correct.mockReset().mockResolvedValue(undefined); f.protocol = { chainId: "test-chain" }; f.check.mockReset().mockResolvedValue("pending"); f.retry.mockReset().mockResolvedValue("pending"); f.higher.mockReset().mockResolvedValue("pending"); f.account = "bob"; f.answer.mockReset().mockResolvedValue(undefined); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });
const render = async (node: React.ReactNode) => act(async () => { root.render(<MemoryRouter>{node}<Location/></MemoryRouter>); });
const button = (text: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.trim() === text)!;
it("opens the first game from a Games tile", async () => { await render(<GamesPage/>); expect(host.querySelector<HTMLAnchorElement>('a[aria-label="Open Claims game"]')?.getAttribute("href")).toBe("/games/claims"); });
it("orders Disagree, Make a Claim and Agree, and publishes an independent response route", async () => { const c = claim(); await render(<ClaimCard claim={c}/>); expect([...host.querySelectorAll(".claim-actions button")].map(b => b.textContent?.trim())).toEqual(["Disagree", "Make a Claim", "Agree"]); await act(async () => button("Make a Claim").click()); expect(host.querySelector("output")?.textContent).toBe(`/games/claims/new?replyTo=${c.id}`); expect(f.answer).not.toHaveBeenCalled(); });
it("records a direct disagreement without posting an alternative prediction", async () => { const c = claim(), changed = vi.fn(); await render(<ClaimCard claim={c} onChanged={changed}/>); await act(async () => button("Disagree").click()); expect(f.answer).toHaveBeenCalledTimes(1); expect(f.answer.mock.calls[0]?.[3]).toBe("disagree"); expect(changed).toHaveBeenCalledTimes(1); expect(host.querySelector("output")?.textContent).toBe("/"); });
it("does not advance a swipe card when the network rejects a call", async () => { f.answer.mockRejectedValue(new Error("Sponsor unavailable")); const advanced = vi.fn(); await render(<ClaimCard claim={claim()} swipe onAdvanced={advanced}/>); await act(async () => button("Agree").click()); expect(advanced).not.toHaveBeenCalled(); expect(host.textContent).toContain("Sponsor unavailable"); });
it("lets guests read predictions without source fields while requiring an account to vote", async () => { f.account = undefined; await render(<ClaimCard claim={claim()}/>); expect(host.textContent).toContain("This spacecraft will land"); expect(host.querySelector('a[href="https://example.org/mission"]')).toBeNull(); expect(button("Agree").disabled).toBe(true); expect(host.querySelector('a[href="/welcome"]')).toBeTruthy(); });
it("disables voting at the deadline and displays wrong calls without hiding them", async () => { const c = claim(); c.closesAt = Date.now() - 1; c.viewerChoice = "agree"; c.resolution = { outcome: "no", evidenceUrl: c.sourceUrl!, explanation: "The mission did not land.", resolver: "alice", resolvedAt: Date.now() }; await render(<ClaimCard claim={c}/>); expect(button("Disagree").disabled).toBe(true); expect(host.textContent).toContain("You were wrong"); expect(host.textContent).toContain("The mission did not land."); });
function pointer(type: string, x: number, y: number) { const event = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, button: 0 }); Object.defineProperty(event, "pointerId", { value: 1 }); host.querySelector(".claim-card-surface")!.dispatchEvent(event); }
it("swipes right to Agree and left to Disagree, with one saved call per gesture", async () => { const advance = vi.fn(); await render(<ClaimCard claim={claim()} swipe onAdvanced={advance}/>); await act(async () => { pointer("pointerdown", 100, 100); pointer("pointermove", 220, 104); pointer("pointerup", 220, 104); }); expect(f.answer.mock.calls[0]?.[3]).toBe("agree"); expect(advance).toHaveBeenCalledTimes(1); await act(async () => { pointer("pointerdown", 220, 100); pointer("pointermove", 100, 104); pointer("pointerup", 100, 104); }); expect(f.answer.mock.calls[1]?.[3]).toBe("disagree"); });
it("does not turn vertical scrolling or a cancelled gesture into a prediction", async () => { await render(<ClaimCard claim={claim()} swipe/>); await act(async () => { pointer("pointerdown", 100, 100); pointer("pointermove", 104, 145); pointer("pointermove", 220, 150); pointer("pointerup", 220, 150); }); expect(f.answer).not.toHaveBeenCalled(); await act(async () => { pointer("pointerdown", 100, 100); pointer("pointermove", 220, 102); pointer("pointercancel", 220, 102); pointer("pointerup", 220, 102); }); expect(f.answer).not.toHaveBeenCalled(); });
it("lets a swipe begin on the prediction text and provides a separate Details link", async () => {
  await render(<ClaimCard claim={claim()} swipe/>);
  const text = host.querySelector('.claim-statement')!;
  expect(text.closest('a')).toBeNull();
  await act(async () => {
    for (const [type, x] of [["pointerdown", 100], ["pointermove", 220], ["pointerup", 220]] as const) {
      const event = new MouseEvent(type, { clientX: x, clientY: 100, bubbles: true, button: 0 });
      Object.defineProperty(event, "pointerId", { value: 4 }); text.dispatchEvent(event);
    }
  });
  expect(f.answer).toHaveBeenCalledTimes(1);
  expect(f.answer.mock.calls[0]?.[3]).toBe("agree");
  expect([...host.querySelectorAll('a')].find(a => a.textContent === 'Details')?.getAttribute('href')).toContain('/games/claims/');
});
it("skips a card without recording a vote", async () => {
  const skip = vi.fn(); await render(<ClaimCard claim={claim()} swipe onSkipped={skip}/>);
  await act(async () => button("Skip").click());
  expect(skip).toHaveBeenCalledTimes(1); expect(f.answer).not.toHaveBeenCalled();
});
it("provides the game sections, creation and exit in one navigation bar", async () => {
  await act(async () => root.render(<MemoryRouter initialEntries={["/games/claims?tab=calls"]}><ClaimsNavigation/></MemoryRouter>));
  expect(host.querySelector('nav[aria-label="Claims game menu"] a[aria-current="page"]')?.textContent).toBe("My calls");
  expect(host.querySelector('a[aria-label="Exit Claims game"]')?.getAttribute('href')).toBe('/games');
  expect(host.querySelector('a[aria-label="Make a Claim"]')?.getAttribute('href')).toBe('/games/claims/new');
  expect(host.querySelectorAll('nav a')).toHaveLength(4);
});

it("shows only Prediction and Confirmation date in the composer", async () => {
  await render(<NewClaimPage/>);
  expect([...host.querySelectorAll(".claim-compose-form textarea, .claim-compose-form input, .claim-compose-form select")].map(el => el.tagName + ":" + (el.getAttribute("type") ?? ""))).toEqual(["TEXTAREA:", "INPUT:datetime-local"]);
  expect([...host.querySelectorAll(".claim-compose-form label")].map(el => el.textContent)).toEqual(["Prediction", "Confirmation date"]);
  expect(host.textContent).toContain("Voting closes automatically");
  expect(host.textContent).toContain("14 days"); expect(host.textContent).toContain("Unconfirmed");
});
it("offers right/wrong confirmation only to the prediction owner", async () => {
  const c = { ...claim(), rulesVersion: 2, confirmsAt: Date.now() - GAME_DAY, closesAt: Date.now() - 8 * GAME_DAY, expiresAt: Date.now() + 13 * GAME_DAY };
  vi.spyOn(ClaimsClient.prototype, "get").mockResolvedValue(c);
  vi.spyOn(ClaimsClient.prototype, "history").mockResolvedValue({ values: [], next_cursor: "0", now: String(Date.now()) });
  vi.spyOn(ClaimsClient.prototype, "list").mockResolvedValue({ items: [], nextCursor: null, now: Date.now() });
  // ClaimPage reads the route ID; provide it explicitly.
  const detail = <Routes><Route path="/:id?" element={<ClaimPage/>}/></Routes>;
  await act(async () => root.render(<MemoryRouter key={f.account} initialEntries={["/" + c.id]}>{detail}</MemoryRouter>));
  expect(host.querySelector(".claim-resolution-form")).toBeNull();
  f.account = "alice";
  await act(async () => root.render(<MemoryRouter key={f.account} initialEntries={["/" + c.id]}>{detail}</MemoryRouter>));
  expect([...host.querySelectorAll(".claim-resolution-form option")].map(el => el.textContent)).toEqual(["I was right", "I was wrong"]);
  expect(host.querySelectorAll(".claim-resolution-form input, .claim-resolution-form textarea")).toHaveLength(0);
});

it("checks a saved claim automatically and opens it after confirmation without resending", async () => {
  vi.useFakeTimers(); vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const key = "osp.games.pending.v1:test-chain:bob", changed = vi.fn();
  localStorage.setItem(key, JSON.stringify({ account: "bob", chainId: "test-chain", claimId: "saved-claim", transaction: { id: "original-tx" } }));
  f.check.mockImplementation(async () => { localStorage.removeItem(key); return "confirmed"; });
  await render(<PendingGameNotice onChanged={changed}/>);
  expect(host.textContent).toContain("Status updates automatically");
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
  expect(f.check).toHaveBeenCalledTimes(1); expect(f.retry).not.toHaveBeenCalled();
  expect(changed).toHaveBeenCalledWith("saved-claim");
  expect(host.textContent).not.toContain("Checking your claim");
});
it("retries a saved transaction only after the user clicks and guards concurrent clicks", async () => {
  localStorage.setItem("osp.games.pending.v1:test-chain:bob", JSON.stringify({ account: "bob", chainId: "test-chain", claimId: "saved-claim", transaction: { id: "original-tx" } }));
  await render(<PendingGameNotice/>);
  expect(f.retry).not.toHaveBeenCalled();
  await act(async () => { button("Retry saved transaction").click(); button("Retry saved transaction").click(); });
  expect(f.retry).toHaveBeenCalledTimes(1);
});

it("prevents a new publication while the original claim is pending", async () => {
  localStorage.setItem("osp.games.pending.v1:test-chain:bob", JSON.stringify({ account: "bob", chainId: "test-chain", claimId: "saved-claim", transaction: { id: "original-tx" } }));
  await render(<NewClaimPage/>);
  expect(button("Publish Claim").disabled).toBe(true);
  expect(button("Retry saved transaction").disabled).toBe(false);
});
it("offers higher allowance only after the saved action has an RC rejection and requires a click", async () => {
  vi.useFakeTimers(); vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  localStorage.setItem("osp.games.pending.v1:test-chain:bob", JSON.stringify({ account: "bob", chainId: "test-chain", claimId: "saved-claim", insufficientRc: true, transaction: { id: "original-tx" } }));
  await render(<PendingGameNotice/>);
  expect(host.textContent).toContain("needs a higher Mana allowance");
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
  expect(f.check).toHaveBeenCalledTimes(1); expect(f.higher).not.toHaveBeenCalled();
  await act(async () => { button("Retry with higher allowance").click(); button("Retry with higher allowance").click(); });
  expect(f.higher).toHaveBeenCalledTimes(1); expect(f.retry).not.toHaveBeenCalled();
});

function mockMotion() {
  const previous = HTMLElement.prototype.animate;
  const animate = vi.fn((_frames: Keyframe[] | PropertyIndexedKeyframes | null, options?: number | KeyframeAnimationOptions) => {
    let finish!: () => void, reject!: (error: Error) => void;
    const finished = new Promise<void>((yes, no) => { finish = yes; reject = no; });
    const duration = typeof options === "number" ? options : Number(options?.duration ?? 0);
    let elapsed = 0, started = Date.now(), playing = true, timer = setTimeout(finish, duration);
    const currentTime = () => elapsed + (playing ? Date.now() - started : 0);
    return { finished, get currentTime() { return currentTime(); },
      pause: () => { elapsed = currentTime(); playing = false; clearTimeout(timer); },
      play: () => { if (playing) return; playing = true; started = Date.now(); timer = setTimeout(finish, duration - elapsed); },
      cancel: () => { clearTimeout(timer); reject(new Error("Animation cancelled")); },
    } as unknown as Animation;
  });
  HTMLElement.prototype.animate = animate;
  return { animate, restore: () => { HTMLElement.prototype.animate = previous; } };
}
it("demonstrates Agree then Disagree without voting and stops immediately on interaction", async () => {
  vi.useFakeTimers(); const motion = mockMotion(), done = vi.fn();
  try {
    await render(<ClaimCard claim={claim()} swipe showGuide onGuideDone={done}/>);
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    expect(document.querySelector('.claim-swipe-feedback strong')?.textContent).toBe('Agree');
    await act(async () => { await vi.advanceTimersByTimeAsync(1300); });
    expect(document.querySelector('.claim-swipe-feedback strong')?.textContent).toBe('Disagree');
    expect(f.answer).not.toHaveBeenCalled();
    await act(async () => pointer('pointerdown',100,100));
    expect(document.querySelector('.claim-swipe-feedback')).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
    expect(f.answer).not.toHaveBeenCalled(); expect(done).toHaveBeenCalled();
  } finally { motion.restore(); }
});
it("starts dismissal and centered feedback before confirmation, then advances exactly once", async () => {
  vi.useFakeTimers(); const motion = mockMotion(), advance = vi.fn();
  let confirm!: () => void; f.answer.mockReturnValue(new Promise<void>(resolve => { confirm = resolve; }));
  try {
    await render(<ClaimCard claim={claim()} swipe onAdvanced={advance}/>);
    await act(async () => button('Agree').click());
    expect(document.querySelector('.claim-swipe-feedback strong')?.textContent).toBe('Agree');
    expect(motion.animate).toHaveBeenCalledTimes(1);
    expect(f.answer).toHaveBeenCalledTimes(1); expect(advance).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(260); });
    expect(advance).not.toHaveBeenCalled(); expect(host.textContent).toContain('Saving your call');
    await act(async () => { confirm(); });
    expect(advance).toHaveBeenCalledTimes(1);
  } finally { motion.restore(); }
});
it("returns a dismissed card after a rejected vote instead of advancing", async () => {
  vi.useFakeTimers(); const motion = mockMotion(), advance = vi.fn();
  f.answer.mockRejectedValue(new Error('Sponsor unavailable'));
  try {
    await render(<ClaimCard claim={claim()} swipe onAdvanced={advance}/>);
    await act(async () => button('Disagree').click());
    await act(async () => { await vi.advanceTimersByTimeAsync(250); });
    expect(motion.animate).toHaveBeenCalledTimes(2);
    expect(host.textContent).toContain('Sponsor unavailable');
    expect(document.querySelector('.claim-swipe-feedback')).toBeNull();
    expect(advance).not.toHaveBeenCalled(); expect(button('Agree').disabled).toBe(false);
  } finally { motion.restore(); }
});
it("places the small Make a Claim control outside the moving card", async () => {
  await render(<ClaimCard claim={claim()} swipe/>);
  expect(button('Make a Claim').closest('.claim-card-surface')).toBeNull();
  expect(button('Make a Claim').closest('.claim-play-tools')).toBeTruthy();
  await act(async () => button('Make a Claim').click());
  expect(host.querySelector('output')?.textContent).toBe(`/games/claims/new?replyTo=${claim().id}`);
});

function mockViewport() {
  let report!: IntersectionObserverCallback;
  const disconnect = vi.fn();
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: IntersectionObserverCallback) { report = callback; }
    observe() {} disconnect = disconnect;
  });
  return { enter: (ratio = .8) => report([{ isIntersecting: ratio > 0, intersectionRatio: ratio } as IntersectionObserverEntry], {} as IntersectionObserver), disconnect };
}
it("waits for feed visibility, keeps the prompt inside the card, and pauses offscreen", async () => {
  vi.useFakeTimers(); const motion = mockMotion(), viewport = mockViewport();
  try {
    await render(<ClaimCard claim={claim()} swipe feed/>);
    await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
    expect(host.querySelector('.claim-feed-feedback')).toBeNull();
    await act(async () => { viewport.enter(); await vi.advanceTimersByTimeAsync(500); });
    expect(host.querySelector('.claim-card-feed > .claim-feed-feedback strong')?.textContent).toBe('Agree');
    await act(async () => { viewport.enter(0); await vi.advanceTimersByTimeAsync(5000); });
    expect(host.querySelector('.claim-feed-feedback')).toBeNull();
    await act(async () => { viewport.enter(); await vi.advanceTimersByTimeAsync(1150); });
    expect(host.querySelector('.claim-feed-feedback strong')?.textContent).toBe('Disagree');
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(host.querySelector('.claim-feed-feedback')).toBeNull();
    expect(viewport.disconnect).toHaveBeenCalled(); expect(f.answer).not.toHaveBeenCalled();
  } finally { motion.restore(); }
});
it("keeps the tutorial moving through vertical touch scrolling without voting", async () => {
  vi.useFakeTimers(); const motion = mockMotion(), viewport = mockViewport();
  try {
    await render(<ClaimCard claim={claim()} swipe feed/>);
    await act(async () => { viewport.enter(); await vi.advanceTimersByTimeAsync(400); pointer('pointerdown',100,100); pointer('pointermove',103,180); pointer('pointercancel',103,180); });
    expect(host.querySelector('.claim-feed-feedback strong')?.textContent).toBe('Agree');
    await act(async () => { await vi.advanceTimersByTimeAsync(1250); });
    expect(host.querySelector('.claim-feed-feedback strong')?.textContent).toBe('Disagree');
    expect(f.answer).not.toHaveBeenCalled();
  } finally { motion.restore(); }
});
it("returns the same feed card after one deliberate horizontal vote", async () => {
  vi.useFakeTimers(); const motion = mockMotion(), viewport = mockViewport(), changed = vi.fn();
  try {
    await render(<ClaimCard claim={claim()} swipe feed onChanged={changed}/>);
    await act(async () => { viewport.enter(); await vi.advanceTimersByTimeAsync(400); pointer('pointerdown',100,100); pointer('pointermove',220,103); pointer('pointerup',220,103); });
    expect(f.answer).toHaveBeenCalledTimes(1); expect(f.answer.mock.calls[0]?.[3]).toBe('agree');
    await act(async () => { await vi.advanceTimersByTimeAsync(500); });
    expect(changed).toHaveBeenCalledTimes(1); expect(button('Agree').disabled).toBe(false);
    expect(host.querySelector('.claim-card-feed')).not.toBeNull();
    expect(host.querySelector('.claim-play-tools')).toBeNull();
    expect(button('Make a Claim').closest('.claim-card-surface')).not.toBeNull();
    expect(host.querySelector('a[aria-label="Open discussion"]')).not.toBeNull();
  } finally { motion.restore(); }
});
it("does not demonstrate voting on a closed feed claim", async () => {
  vi.useFakeTimers(); const motion = mockMotion();
  try {
    await render(<ClaimCard claim={{ ...claim(), closesAt: Date.now() - 1 }} swipe feed/>);
    await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
    expect(motion.animate).not.toHaveBeenCalled(); expect(button('Agree').disabled).toBe(true);
  } finally { motion.restore(); }
});
it("does not switch the feed's Public/Private tab when swiping a claim", async () => {
  const switchTab = vi.fn();
  function Feed() { const tabs = useSwipeTabs(switchTab); return <div {...tabs}><ClaimCard claim={claim()} swipe feed/></div>; }
  await render(<Feed/>);
  await act(async () => {
    for (const [type, x] of [['touchstart',220],['touchend',100]] as const) {
      const event = new Event(type, { bubbles:true });
      Object.defineProperty(event,type === 'touchstart' ? 'touches' : 'changedTouches',{value:[{clientX:x,clientY:200}]});
      host.querySelector('.claim-statement')!.dispatchEvent(event);
    }
  });
  expect(switchTab).not.toHaveBeenCalled(); expect(f.answer).not.toHaveBeenCalled();
});

it("shows admin controls only to the configured account, after the date and when both upgrades are active", async () => {
  const c = {...claim(),confirmsAt:Date.now()-GAME_DAY,resultRevision:"1"};
  vi.spyOn(ClaimsClient.prototype,"get").mockResolvedValue(c);
  vi.spyOn(ClaimsClient.prototype,"history").mockResolvedValue({values:[],next_cursor:"0",now:String(Date.now())});
  vi.spyOn(ClaimsClient.prototype,"list").mockResolvedValue({items:[],nextCursor:null,now:Date.now()});
  const admin = vi.mocked(ClaimsClient.prototype.adminStatus).mockResolvedValue({enabled:true,account:"bob"});
  let key=0;
  const detail=async()=>act(async()=>root.render(<MemoryRouter key={key++} initialEntries={["/"+c.id]}><Routes><Route path="/:id" element={<ClaimPage/>}/></Routes></MemoryRouter>));
  await detail(); expect(host.querySelector('.claim-admin-form')).not.toBeNull();
  expect(button('Publish correction').disabled).toBe(true);
  f.account="alice"; await detail(); expect(host.querySelector('.claim-admin-form')).toBeNull();
  f.account="bob"; admin.mockResolvedValue({enabled:false,account:"bob"}); await detail(); expect(host.querySelector('.claim-admin-form')).toBeNull();
  admin.mockResolvedValue({enabled:true,account:"bob"}); c.confirmsAt=Date.now()+GAME_DAY; await detail(); expect(host.querySelector('.claim-admin-form')).toBeNull();
});

it("requires an explicit result and public reason, then submits one correction for the displayed revision", async () => {
  const c={...claim(),confirmsAt:Date.now()-GAME_DAY,resultRevision:"5"};
  vi.spyOn(ClaimsClient.prototype,"get").mockResolvedValue(c);
  vi.spyOn(ClaimsClient.prototype,"history").mockResolvedValue({values:[],next_cursor:"0",now:String(Date.now())});
  vi.spyOn(ClaimsClient.prototype,"list").mockResolvedValue({items:[],nextCursor:null,now:Date.now()});
  vi.mocked(ClaimsClient.prototype.adminStatus).mockResolvedValue({enabled:true,account:"bob"});
  await act(async()=>root.render(<MemoryRouter initialEntries={["/"+c.id]}><Routes><Route path="/:id" element={<ClaimPage/>}/></Routes></MemoryRouter>));
  const select=host.querySelector<HTMLSelectElement>('.claim-admin-form select')!, textarea=host.querySelector<HTMLTextAreaElement>('.claim-admin-form textarea')!;
  expect(select.value).toBe(""); expect(button('Publish correction').disabled).toBe(true);
  await act(async()=>{select.value="no";select.dispatchEvent(new Event('change',{bubbles:true}));});
  expect(button('Publish correction').disabled).toBe(true);
  await act(async()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(textarea,'Official results show the prediction was wrong.'); textarea.dispatchEvent(new Event('input',{bubbles:true}));});
  expect(button('Publish correction').disabled).toBe(false);
  const form=host.querySelector('.claim-admin-form form')!;
  await act(async()=>{form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));});
  expect(f.correct).toHaveBeenCalledTimes(1); expect(f.correct.mock.calls[0]![0]).toMatchObject({claim:{resultRevision:"5"},outcome:"no",reason:'Official results show the prediction was wrong.'});
});

it("shows public correction history to guests including the earlier result and both posts", async()=>{
  f.account=undefined; const c={...claim(),confirmsAt:Date.now()-GAME_DAY};
  vi.spyOn(ClaimsClient.prototype,"get").mockResolvedValue(c);
  vi.spyOn(ClaimsClient.prototype,"history").mockResolvedValue({values:[],next_cursor:"0",now:String(Date.now())});
  vi.spyOn(ClaimsClient.prototype,"list").mockResolvedValue({items:[],nextCursor:null,now:Date.now()});
  const previous={outcome:1,actor:'alice',evidence_ref:'',resolved_at:'1800000000000',block:'10',resolution_post:'old-post',revision:'1',admin_correction:false};
  vi.mocked(ClaimsClient.prototype.resultHistory).mockResolvedValue({values:[{previous,current:{...previous,outcome:2,actor:'bob',revision:'2',admin_correction:true,resolution_post:'correction-post'},explanation:'Official results show the prediction was wrong.'}],next_cursor:'0',now:String(Date.now())});
  await act(async()=>root.render(<MemoryRouter initialEntries={["/"+c.id]}><Routes><Route path="/:id" element={<ClaimPage/>}/></Routes></MemoryRouter>));
  expect(host.textContent).toContain('Admin correction: Right → Wrong'); expect(host.textContent).toContain('Official results show');
  expect(host.querySelector('a[href="/post/old-post"]')).not.toBeNull(); expect(host.querySelector('a[href="/post/correction-post"]')).not.toBeNull();
  expect(host.querySelector('.claim-admin-form')).toBeNull();
});
