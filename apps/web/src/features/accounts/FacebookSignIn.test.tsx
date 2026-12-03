import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi, type Mock } from "vitest";
const h = vi.hoisted(() => ({ facebookStatus: vi.fn(), facebookCancel: vi.fn() }));
vi.mock("../../api/hostedAccounts", () => ({ hostedAccounts: h }));
import { FacebookSignIn } from "./FacebookSignIn";
import type { OAuthFlowStart } from "../../api/hostedAccounts";

let root: Root, container: HTMLDivElement, popup: Window;
let start: Mock<() => Promise<OAuthFlowStart>>, ready: Mock<Parameters<typeof FacebookSignIn>[0]["onReady"]>, busy: Mock<(value: boolean) => void>;
const flow = (): OAuthFlowStart => ({ flowId: "browser-bound-flow", authorizationUrl: "https://www.facebook.com/v27.0/dialog/oauth?state=opaque&response_type=code", expiresAt: Date.now() + 600_000 });
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; }
beforeEach(async () => {
  vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-03T12:00:00Z"));
  h.facebookStatus.mockReset().mockResolvedValue({ status: "pending" }); h.facebookCancel.mockReset().mockResolvedValue({ ok: true });
  popup = { opener: window, close: vi.fn(), location: { href: "about:blank" }, closed: false } as unknown as Window;
  vi.spyOn(window, "open").mockReturnValue(popup);
  start = vi.fn<() => Promise<OAuthFlowStart>>().mockImplementation(async () => flow()); ready = vi.fn<Parameters<typeof FacebookSignIn>[0]["onReady"]>().mockResolvedValue(undefined); busy = vi.fn<(value: boolean) => void>();
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  await render();
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.restoreAllMocks(); vi.useRealTimers(); });
async function render(props: Partial<Parameters<typeof FacebookSignIn>[0]> = {}) {
  await act(async () => root.render(<FacebookSignIn startFlow={start} onReady={ready} onBusyChange={busy} {...props}/>));
}
const button = (name: string) => [...container.querySelectorAll<HTMLButtonElement>("button")].find(element => element.textContent === name)!;
async function click(name = "Continue with Facebook") { await act(async () => button(name).click()); }
async function tick(ms = 2_000) { await act(async () => vi.advanceTimersByTimeAsync(ms)); }

it("opens a window synchronously before starting authentication and prevents a duplicate click", async () => {
  const waiting = deferred<OAuthFlowStart>(); start.mockReturnValue(waiting.promise);
  await click(); await click();
  expect(window.open).toHaveBeenCalledTimes(1); expect(start).toHaveBeenCalledTimes(1);
  expect(vi.mocked(window.open).mock.invocationCallOrder[0]).toBeLessThan(start.mock.invocationCallOrder[0]!);
  expect(popup.opener).toBeNull(); expect(busy).toHaveBeenCalledWith(true);
  await act(async () => waiting.resolve(flow()));
  expect(popup.location.href).toContain("https://www.facebook.com/v27.0/dialog/oauth?");
});

it("explains blocked popups without starting an unusable backend flow", async () => {
  vi.mocked(window.open).mockReturnValue(null); await click();
  expect(container.textContent).toContain("Allow pop-ups for Open Social");
  expect(start).not.toHaveBeenCalled(); expect(busy).not.toHaveBeenCalled();
});

it("polls the cookie-bound status and completes exactly once even when COOP reports the popup closed", async () => {
  Object.defineProperty(popup, "closed", { value: true });
  h.facebookStatus.mockResolvedValueOnce({ status: "pending" }).mockResolvedValue({ status: "ready" });
  await click(); await tick(); expect(ready).not.toHaveBeenCalled();
  await tick(); await tick(10_000);
  expect(h.facebookStatus).toHaveBeenCalledTimes(2); expect(h.facebookStatus).toHaveBeenCalledWith("browser-bound-flow");
  expect(ready).toHaveBeenCalledTimes(1); expect(ready).toHaveBeenCalledWith("browser-bound-flow", expect.any(Function));
  expect(popup.close).toHaveBeenCalled(); expect(h.facebookCancel).not.toHaveBeenCalled();
  expect(busy.mock.calls).toEqual([[true], [false]]);
});

it("does not consume a late ready result after explicit cancellation", async () => {
  const response = deferred<{ status: "ready" }>(); h.facebookStatus.mockReturnValue(response.promise);
  await click(); await tick(); await click("Cancel Facebook sign-in");
  await act(async () => response.resolve({ status: "ready" })); await tick(10_000);
  expect(ready).not.toHaveBeenCalled(); expect(h.facebookStatus).toHaveBeenCalledTimes(1);
  expect(h.facebookCancel).toHaveBeenCalledWith("browser-bound-flow"); expect(popup.close).toHaveBeenCalled();
});

it("cancels a flow whose start request finishes after the component unmounts", async () => {
  const response = deferred<OAuthFlowStart>(); start.mockReturnValue(response.promise);
  await click(); await act(async () => root.render(<p>Another account</p>));
  await act(async () => response.resolve(flow())); await tick(10_000);
  expect(h.facebookCancel).toHaveBeenCalledWith("browser-bound-flow"); expect(h.facebookStatus).not.toHaveBeenCalled(); expect(ready).not.toHaveBeenCalled();
});

it("rejects a navigation URL outside Facebook's fixed authorization endpoint", async () => {
  start.mockResolvedValue({ ...flow(), authorizationUrl: "https://www.facebook.com.evil.example/v27.0/dialog/oauth" });
  await click();
  expect(popup.location.href).toBe("about:blank"); expect(popup.close).toHaveBeenCalled();
  expect(container.textContent).toContain("could not be started"); expect(h.facebookCancel).toHaveBeenCalled(); expect(h.facebookStatus).not.toHaveBeenCalled();
});

it("shows a provider refusal and stops polling without opening a wallet", async () => {
  h.facebookStatus.mockResolvedValue({ status: "error", error: "Facebook authorization was cancelled." });
  await click(); await tick(); await tick(10_000);
  expect(container.textContent).toContain("Facebook authorization was cancelled."); expect(ready).not.toHaveBeenCalled(); expect(h.facebookStatus).toHaveBeenCalledTimes(1);
});

it("expires an unfinished flow and offers a new attempt", async () => {
  start.mockResolvedValue({ ...flow(), expiresAt: Date.now() + 10_000 });
  await click(); await tick(10_000);
  expect(container.textContent).toContain("Facebook sign-in expired"); expect(button("Continue with Facebook").disabled).toBe(false);
  expect(h.facebookCancel).toHaveBeenCalledWith("browser-bound-flow"); expect(ready).not.toHaveBeenCalled();
});

it("keeps the original completion intent while the parent disables other controls", async () => {
  const otherReady = vi.fn(); h.facebookStatus.mockResolvedValue({ status: "ready" });
  await click(); await render({ disabled: true, onReady: otherReady }); await tick();
  expect(ready).toHaveBeenCalledTimes(1); expect(otherReady).not.toHaveBeenCalled();
});

it("bounds network retries and never overlaps status requests", async () => {
  const response = deferred<{ status: "pending" }>(); h.facebookStatus.mockReturnValueOnce(response.promise).mockRejectedValue(new Error("Connection unavailable"));
  await click(); await tick(10_000); expect(h.facebookStatus).toHaveBeenCalledTimes(1);
  await act(async () => response.resolve({ status: "pending" })); await tick(20_000);
  expect(h.facebookStatus).toHaveBeenCalledTimes(4); expect(container.textContent).toContain("Connection unavailable"); expect(ready).not.toHaveBeenCalled();
});

it("shows final-operation errors without repeating the verified login", async () => {
  h.facebookStatus.mockResolvedValue({ status: "ready" }); ready.mockRejectedValue(new Error("This Facebook account is already linked to another wallet."));
  await click(); await tick(); await tick(20_000);
  expect(container.textContent).toContain("already linked to another wallet"); expect(ready).toHaveBeenCalledTimes(1); expect(h.facebookStatus).toHaveBeenCalledTimes(1);
});

it("invalidates the assertion passed to final operations after unmount", async () => {
  const response = deferred<void>(); let assertCurrent!: () => void;
  h.facebookStatus.mockResolvedValue({ status: "ready" }); ready.mockImplementation((_id, assert) => { assertCurrent = assert; return response.promise; });
  await click(); await tick(); expect(container.textContent).toContain("Completing Facebook sign-in");
  expect(button("Cancel Facebook sign-in")).toBeUndefined(); assertCurrent();
  await act(async () => root.render(<p>Signed out</p>)); expect(assertCurrent).toThrow("cancelled");
  await act(async () => response.resolve());
  expect(container.textContent).toBe("Signed out"); expect(h.facebookCancel).toHaveBeenCalledWith("browser-bound-flow");
});
