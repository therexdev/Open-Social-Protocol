import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi, type Mock } from "vitest";
const h = vi.hoisted(() => ({ xStatus: vi.fn(), xCancel: vi.fn() }));
vi.mock("../../api/hostedAccounts", () => ({ hostedAccounts: h }));
import { XSignIn } from "./XSignIn";
import type { XFlowStart } from "../../api/hostedAccounts";

let root: Root, container: HTMLDivElement, popup: Window;
let start: Mock<() => Promise<XFlowStart>>, ready: Mock<Parameters<typeof XSignIn>[0]["onReady"]>, busy: Mock<(value: boolean) => void>;
const flow = (): XFlowStart => ({ flowId: "browser-bound-flow", authorizationUrl: "https://x.com/i/oauth2/authorize?state=opaque&code_challenge=hashed", expiresAt: Date.now() + 600_000 });
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; }
beforeEach(async () => {
  vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-03T12:00:00Z"));
  h.xStatus.mockReset().mockResolvedValue({ status: "pending" }); h.xCancel.mockReset().mockResolvedValue({ ok: true });
  popup = { opener: window, close: vi.fn(), location: { href: "about:blank" }, closed: false } as unknown as Window;
  vi.spyOn(window, "open").mockReturnValue(popup);
  start = vi.fn<() => Promise<XFlowStart>>().mockImplementation(async () => flow()); ready = vi.fn<Parameters<typeof XSignIn>[0]["onReady"]>().mockResolvedValue(undefined); busy = vi.fn<(value: boolean) => void>();
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  await render();
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.restoreAllMocks(); vi.useRealTimers(); });
async function render(props: Partial<Parameters<typeof XSignIn>[0]> = {}) {
  await act(async () => root.render(<XSignIn startFlow={start} onReady={ready} onBusyChange={busy} {...props}/>));
}
const button = (name: string) => [...container.querySelectorAll<HTMLButtonElement>("button")].find(element => element.textContent === name)!;
async function click(name = "Continue with X") { await act(async () => button(name).click()); }
async function tick(ms = 2_000) { await act(async () => vi.advanceTimersByTimeAsync(ms)); }

it("opens a window synchronously before starting authentication and prevents a duplicate click", async () => {
  const waiting = deferred<XFlowStart>(); start.mockReturnValue(waiting.promise);
  await click(); await click();
  expect(window.open).toHaveBeenCalledTimes(1); expect(start).toHaveBeenCalledTimes(1);
  expect(vi.mocked(window.open).mock.invocationCallOrder[0]).toBeLessThan(start.mock.invocationCallOrder[0]!);
  expect(popup.opener).toBeNull(); expect(busy).toHaveBeenCalledWith(true);
  await act(async () => waiting.resolve(flow()));
  expect(popup.location.href).toContain("https://x.com/i/oauth2/authorize?");
});

it("explains blocked popups without starting an unusable backend flow", async () => {
  vi.mocked(window.open).mockReturnValue(null); await click();
  expect(container.textContent).toContain("Allow pop-ups for Open Social");
  expect(start).not.toHaveBeenCalled(); expect(busy).not.toHaveBeenCalled();
});

it("polls the cookie-bound status and completes exactly once even when COOP reports the popup closed", async () => {
  Object.defineProperty(popup, "closed", { value: true });
  h.xStatus.mockResolvedValueOnce({ status: "pending" }).mockResolvedValue({ status: "ready" });
  await click(); await tick(); expect(ready).not.toHaveBeenCalled();
  await tick(); await tick(10_000);
  expect(h.xStatus).toHaveBeenCalledTimes(2); expect(h.xStatus).toHaveBeenCalledWith("browser-bound-flow");
  expect(ready).toHaveBeenCalledTimes(1); expect(ready).toHaveBeenCalledWith("browser-bound-flow", expect.any(Function));
  expect(popup.close).toHaveBeenCalled(); expect(h.xCancel).not.toHaveBeenCalled();
  expect(busy.mock.calls).toEqual([[true], [false]]);
});

it("does not consume a late ready result after explicit cancellation", async () => {
  const response = deferred<{ status: "ready" }>(); h.xStatus.mockReturnValue(response.promise);
  await click(); await tick(); await click("Cancel X sign-in");
  await act(async () => response.resolve({ status: "ready" })); await tick(10_000);
  expect(ready).not.toHaveBeenCalled(); expect(h.xStatus).toHaveBeenCalledTimes(1);
  expect(h.xCancel).toHaveBeenCalledWith("browser-bound-flow"); expect(popup.close).toHaveBeenCalled();
});

it("cancels a flow whose start request finishes after the component unmounts", async () => {
  const response = deferred<XFlowStart>(); start.mockReturnValue(response.promise);
  await click(); await act(async () => root.render(<p>Another account</p>));
  await act(async () => response.resolve(flow())); await tick(10_000);
  expect(h.xCancel).toHaveBeenCalledWith("browser-bound-flow"); expect(h.xStatus).not.toHaveBeenCalled(); expect(ready).not.toHaveBeenCalled();
});

it("rejects a navigation URL outside X's fixed authorization endpoint", async () => {
  start.mockResolvedValue({ ...flow(), authorizationUrl: "https://x.com.evil.example/i/oauth2/authorize" });
  await click();
  expect(popup.location.href).toBe("about:blank"); expect(popup.close).toHaveBeenCalled();
  expect(container.textContent).toContain("could not be started"); expect(h.xCancel).toHaveBeenCalled(); expect(h.xStatus).not.toHaveBeenCalled();
});

it("shows a provider refusal and stops polling without opening a wallet", async () => {
  h.xStatus.mockResolvedValue({ status: "error", error: "X authorization was cancelled." });
  await click(); await tick(); await tick(10_000);
  expect(container.textContent).toContain("X authorization was cancelled."); expect(ready).not.toHaveBeenCalled(); expect(h.xStatus).toHaveBeenCalledTimes(1);
});

it("expires an unfinished flow and offers a new attempt", async () => {
  start.mockResolvedValue({ ...flow(), expiresAt: Date.now() + 10_000 });
  await click(); await tick(10_000);
  expect(container.textContent).toContain("X sign-in expired"); expect(button("Continue with X").disabled).toBe(false);
  expect(h.xCancel).toHaveBeenCalledWith("browser-bound-flow"); expect(ready).not.toHaveBeenCalled();
});

it("keeps the original completion intent while the parent disables other controls", async () => {
  const otherReady = vi.fn(); h.xStatus.mockResolvedValue({ status: "ready" });
  await click(); await render({ disabled: true, onReady: otherReady }); await tick();
  expect(ready).toHaveBeenCalledTimes(1); expect(otherReady).not.toHaveBeenCalled();
});

it("bounds network retries and never overlaps status requests", async () => {
  const response = deferred<{ status: "pending" }>(); h.xStatus.mockReturnValueOnce(response.promise).mockRejectedValue(new Error("Connection unavailable"));
  await click(); await tick(10_000); expect(h.xStatus).toHaveBeenCalledTimes(1);
  await act(async () => response.resolve({ status: "pending" })); await tick(20_000);
  expect(h.xStatus).toHaveBeenCalledTimes(4); expect(container.textContent).toContain("Connection unavailable"); expect(ready).not.toHaveBeenCalled();
});

it("shows final-operation errors without repeating the verified login", async () => {
  h.xStatus.mockResolvedValue({ status: "ready" }); ready.mockRejectedValue(new Error("This X account is already linked to another wallet."));
  await click(); await tick(); await tick(20_000);
  expect(container.textContent).toContain("already linked to another wallet"); expect(ready).toHaveBeenCalledTimes(1); expect(h.xStatus).toHaveBeenCalledTimes(1);
});

it("invalidates the assertion passed to final operations after unmount", async () => {
  const response = deferred<void>(); let assertCurrent!: () => void;
  h.xStatus.mockResolvedValue({ status: "ready" }); ready.mockImplementation((_id, assert) => { assertCurrent = assert; return response.promise; });
  await click(); await tick(); expect(container.textContent).toContain("Completing X sign-in");
  expect(button("Cancel X sign-in")).toBeUndefined(); assertCurrent();
  await act(async () => root.render(<p>Signed out</p>)); expect(assertCurrent).toThrow("cancelled");
  await act(async () => response.resolve());
  expect(container.textContent).toBe("Signed out"); expect(h.xCancel).toHaveBeenCalledWith("browser-bound-flow");
});
