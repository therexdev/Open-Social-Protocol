import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ googleNonce: vi.fn() }));
vi.mock("../../api/hostedAccounts", () => ({ hostedAccounts: h }));
import { GoogleSignIn } from "./GoogleSignIn";

let root: Root, container: HTMLDivElement, width: number;
let resize: ResizeObserverCallback;
let credential: (value: { credential: string }) => void;
const initialize = vi.fn(), renderButton = vi.fn(), cancel = vi.fn(), disconnect = vi.fn();
const ready = vi.fn<(credential: string) => Promise<void>>();
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; }
beforeEach(() => {
  h.googleNonce.mockReset().mockResolvedValue({ nonce: "first-nonce" });
  initialize.mockReset().mockImplementation((options: { callback: typeof credential }) => { credential = options.callback; });
  renderButton.mockReset(); cancel.mockReset(); disconnect.mockReset(); ready.mockReset().mockResolvedValue(undefined);
  window.google = { accounts: { id: { initialize, renderButton, cancel } } };
  width = 380;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => ({ width } as DOMRect));
  vi.stubGlobal("ResizeObserver", class { constructor(callback: ResizeObserverCallback) { resize = callback; } observe() {} disconnect() { disconnect(); } });
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); delete window.google; vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const render = (disabled = false) => act(async () => { root.render(<GoogleSignIn clientId="test.apps.googleusercontent.com" onCredential={ready} disabled={disabled}/>); });

it("uses the official GIS control and fits its supported pill to the available width", async () => {
  await render();
  expect(initialize).toHaveBeenCalledWith(expect.objectContaining({ client_id: "test.apps.googleusercontent.com", nonce: "first-nonce", auto_select: false }));
  expect(renderButton).toHaveBeenCalledWith(container.querySelector(".provider-sign-in-google"), expect.objectContaining({ width: 380, shape: "pill", logo_alignment: "left", type: "standard", theme: "outline" }));
  expect(container.querySelector(".provider-sign-in-google")?.hasAttribute("hidden")).toBe(false);
  expect(container.querySelector("button")).toBeNull();
});

it("redraws on resize without rotating the active nonce or reinitializing the popup", async () => {
  await render();
  width = 280; await act(async () => resize([], {} as ResizeObserver));
  expect(renderButton).toHaveBeenLastCalledWith(expect.any(HTMLElement), expect.objectContaining({ width: 280 }));
  width = 600; await act(async () => resize([], {} as ResizeObserver));
  expect(renderButton).toHaveBeenLastCalledWith(expect.any(HTMLElement), expect.objectContaining({ width: 400 }));
  await act(async () => resize([], {} as ResizeObserver));
  expect(renderButton).toHaveBeenCalledTimes(3);
  expect(h.googleNonce).toHaveBeenCalledTimes(1); expect(initialize).toHaveBeenCalledTimes(1);
  await act(async () => root.render(<p>Other page</p>));
  expect(disconnect).toHaveBeenCalledTimes(1); expect(cancel).toHaveBeenCalledTimes(1);
});

it("blocks credentials while another method is busy and accepts a callback only once", async () => {
  await render(true);
  await act(async () => credential({ credential: "ignored" }));
  expect(ready).not.toHaveBeenCalled();
  expect(container.querySelector(".provider-sign-in-google")?.hasAttribute("inert")).toBe(true);
  await render(false);
  const pending = deferred<void>(); ready.mockReturnValue(pending.promise);
  await act(async () => { credential({ credential: "one" }); credential({ credential: "duplicate" }); });
  expect(ready).toHaveBeenCalledExactlyOnceWith("one");
  await act(async () => pending.resolve());
});

it("ignores a late nonce response after leaving the page", async () => {
  const pending = deferred<{ nonce: string }>(); h.googleNonce.mockReturnValue(pending.promise);
  await render(); await act(async () => root.render(<p>Other page</p>));
  await act(async () => pending.resolve({ nonce: "late-nonce" }));
  expect(initialize).not.toHaveBeenCalled(); expect(renderButton).not.toHaveBeenCalled();
});

it("ignores credentials from a popup after the sign-in component was removed", async () => {
  await render(); await act(async () => root.render(<p>Other page</p>));
  await act(async () => credential({ credential: "late-credential" }));
  expect(ready).not.toHaveBeenCalled();
});

it("offers a fresh nonce after an unsuccessful sign-in", async () => {
  ready.mockRejectedValueOnce(new Error("This account is not linked."));
  await render(); await act(async () => credential({ credential: "rejected" }));
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("This account is not linked.");
  expect(container.querySelector(".provider-sign-in-google")?.hasAttribute("inert")).toBe(true);
  h.googleNonce.mockResolvedValue({ nonce: "retry-nonce" });
  await act(async () => container.querySelector<HTMLButtonElement>("button")!.click());
  expect(initialize).toHaveBeenLastCalledWith(expect.objectContaining({ nonce: "retry-nonce" }));
  expect(container.querySelector('[role="alert"]')).toBeNull();
});
