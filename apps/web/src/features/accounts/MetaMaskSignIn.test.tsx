import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MetaMaskFlowStart } from "../../api/hostedAccounts";
const h = vi.hoisted(() => ({ connect: vi.fn(), start: vi.fn(), cancel: vi.fn(), ready: vi.fn(), busy: vi.fn() }));
vi.mock("./metamaskProvider", () => ({ connectMetaMask: h.connect }));
vi.mock("../../api/hostedAccounts", () => ({ hostedAccounts: { metamaskStart: h.start, metamaskCancel: h.cancel } }));
import { MetaMaskSignIn } from "./MetaMaskSignIn";
import { personalSignHex } from "./metamaskChallenge";

const address = "0x1234567890123456789012345678901234567890", signature = `0x${"ab".repeat(65)}`;
let container: HTMLDivElement, root: Root, request: ReturnType<typeof vi.fn>, dispose: ReturnType<typeof vi.fn>;
let handlers: Map<string, (data?: unknown) => void>, selected: string[], chain: string, flow: MetaMaskFlowStart;
beforeEach(async () => {
  vi.clearAllMocks(); handlers = new Map(); selected = [address]; chain = "0x1";
  const now = Date.now(), origin = window.location.origin;
  flow = { flowId: "browser-flow", address, chainId: "1", expiresAt: now + 300_000,
    message: `${origin} wants you to sign in with your Ethereum account:\n${address}\n\nSign in to Open Social, or create an Open Social account and wallet if none is linked. This signature does not authorize a transaction, payment, or token approval.\n\nURI: ${origin}/account-access\nVersion: 1\nChain ID: 1\nNonce: 0123456789abcdef\nIssued At: ${new Date(now).toISOString()}\nExpiration Time: ${new Date(now + 300_000).toISOString()}` };
  request = vi.fn(async ({ method }: { method: string }) => method === "eth_accounts" ? selected : method === "eth_chainId" ? chain : signature);
  dispose = vi.fn();
  h.connect.mockResolvedValue({ provider: { request, on: (name: string, fn: (data?: unknown) => void) => handlers.set(name, fn), removeListener: (name: string) => handlers.delete(name) }, address, chainId: "0x1", dispose });
  h.start.mockImplementation(async () => flow); h.cancel.mockResolvedValue({ ok: true }); h.ready.mockResolvedValue(undefined);
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  await act(async () => root.render(<MetaMaskSignIn mode="create" onReady={h.ready} onBusyChange={h.busy} />));
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.useRealTimers(); });
const button = (text: string) => [...container.querySelectorAll("button")].find(item => item.textContent === text)!;
async function start() { await act(async () => button("Continue with MetaMask").click()); }
function deferSignature() {
  let resolve!: (value: string) => void;
  const pending = new Promise<string>(done => { resolve = done; });
  request.mockImplementation(async ({ method }: { method: string }) => method === "personal_sign" ? pending : method === "eth_accounts" ? selected : chain);
  return resolve;
}
it("does not connect before a user action and signs only a validated SIWE message", async () => {
  expect(h.connect).not.toHaveBeenCalled(); await start();
  expect(h.start).toHaveBeenCalledWith("create", address, "0x1", undefined);
  expect(request.mock.calls.find(call => call[0].method === "personal_sign")?.[0]).toEqual({ method: "personal_sign", params: [personalSignHex(flow.message), address] });
  expect(request.mock.calls.every(call => ["eth_accounts", "eth_chainId", "personal_sign"].includes(call[0].method))).toBe(true);
  expect(h.ready).toHaveBeenCalledWith(flow.flowId, signature, expect.any(Function));
  expect(h.cancel).not.toHaveBeenCalled(); expect(dispose).toHaveBeenCalledOnce(); expect(handlers.size).toBe(0);
});
it("rejects a challenge for another domain without prompting for a signature", async () => {
  flow.message = flow.message.replace(window.location.origin, "https://attacker.example"); await start();
  expect(request.mock.calls.some(call => call[0].method === "personal_sign")).toBe(false);
  expect(container.textContent).toContain("did not match this site"); expect(h.cancel).toHaveBeenCalledWith(flow.flowId);
});
it.each([[4001, "declined"], [-32002, "already has a request waiting"], [4900, "disconnected"]])("shows actionable wallet error %s", async (code, text) => {
  request.mockImplementation(async ({ method }: { method: string }) => { if (method === "personal_sign") throw { code, message: "raw provider details" }; return method === "eth_accounts" ? selected : chain; });
  await start(); expect(container.textContent).toContain(text); expect(container.textContent).not.toContain("raw provider details"); expect(h.ready).not.toHaveBeenCalled();
});
it.each(["accountsChanged", "chainChanged", "disconnect"])("cancels a pending signature after %s and ignores its late result", async event => {
  const resolve = deferSignature(); await start();
  await act(async () => handlers.get(event)?.(event === "accountsChanged" ? ["0x2234567890123456789012345678901234567890"] : event === "chainChanged" ? "0x89" : undefined));
  await act(async () => resolve(signature));
  expect(h.ready).not.toHaveBeenCalled(); expect(h.cancel).toHaveBeenCalledWith(flow.flowId); expect(dispose).toHaveBeenCalledOnce();
});
it("rechecks the selected wallet even when a provider did not emit a change event", async () => {
  const resolve = deferSignature(); await start(); selected = ["0x2234567890123456789012345678901234567890"];
  await act(async () => resolve(signature)); expect(h.ready).not.toHaveBeenCalled(); expect(container.textContent).toContain("account or network changed");
});
it("lets the user cancel a waiting signature and does not finish on its late result", async () => {
  const resolve = deferSignature(); await start();
  await act(async () => button("Cancel MetaMask sign-in").click()); await act(async () => resolve(signature));
  expect(h.ready).not.toHaveBeenCalled(); expect(h.cancel).toHaveBeenCalledWith(flow.flowId); expect(button("Continue with MetaMask").disabled).toBe(false);
});
it("cancels a server flow whose response arrives after cancellation", async () => {
  let resolve!: (value: MetaMaskFlowStart) => void; h.start.mockReturnValue(new Promise(done => { resolve = done; }));
  await start(); await act(async () => button("Cancel MetaMask sign-in").click()); await act(async () => resolve(flow));
  expect(h.cancel).toHaveBeenCalledWith(flow.flowId); expect(request.mock.calls.some(call => call[0].method === "personal_sign")).toBe(false);
});
it("expires a pending signature and ignores later approval", async () => {
  vi.useFakeTimers(); const resolve = deferSignature(); await start();
  await act(async () => vi.advanceTimersByTime(300_001)); await act(async () => resolve(signature));
  expect(container.textContent).toContain("expired"); expect(h.ready).not.toHaveBeenCalled();
});
it("does not offer cancellation or duplicate submission once server completion starts", async () => {
  let resolve!: () => void; h.ready.mockReturnValue(new Promise<void>(done => { resolve = done; })); await start();
  expect(button("Cancel MetaMask sign-in")).toBeUndefined(); expect(button("Continue with MetaMask").disabled).toBe(true);
  await start(); expect(h.ready).toHaveBeenCalledOnce(); await act(async () => resolve());
});
