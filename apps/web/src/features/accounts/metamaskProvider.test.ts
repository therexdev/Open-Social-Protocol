import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { EIP1193Provider, MetaMaskConnection, MetaMaskProviderListener } from "./metamaskProvider";

const sdk = vi.hoisted(() => ({
  imports: 0,
  create: vi.fn(),
  connect: vi.fn(),
  getProvider: vi.fn(),
  disconnect: vi.fn(),
}));
vi.mock("@metamask/connect-evm", () => {
  sdk.imports += 1;
  return { createEVMClient: sdk.create };
});

const address = "0x1234567890123456789012345678901234567890";
const otherAddress = "0xabcdefabcdefabcdefabcdefabcdefabcdefabcd";
let connectMetaMask: typeof import("./metamaskProvider").connectMetaMask;
const cleanups: (() => void)[] = [];
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
function fakeProvider() {
  const state = { address, chainId: "0x1" };
  const listeners = new Map<string, Set<MetaMaskProviderListener>>();
  const request = vi.fn(async ({ method }: { method: string; params?: unknown[] }): Promise<unknown> => {
    if (method === "eth_requestAccounts" || method === "eth_accounts") return [state.address];
    if (method === "eth_chainId") return state.chainId;
    if (method === "personal_sign") return "0xsigned";
    throw new Error("Unexpected wallet method");
  });
  const provider: EIP1193Provider & { isMetaMask: true } = {
    isMetaMask: true,
    request,
    on: vi.fn((event, listener) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(listener);
    }),
    removeListener: vi.fn((event, listener) => listeners.get(event)?.delete(listener)),
  };
  return { provider, state, request, listeners, emit: (event: string, value?: unknown) => listeners.get(event)?.forEach(listener => listener(value)) };
}
function announce(provider: unknown, rdns = "io.metamask") {
  const handler = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: { info: { rdns }, provider } }));
  window.addEventListener("eip6963:requestProvider", handler);
  cleanups.push(() => window.removeEventListener("eip6963:requestProvider", handler));
}
function inject(provider: unknown) {
  Object.defineProperty(window, "ethereum", { configurable: true, value: provider });
}
async function discover<T>(promise: Promise<T>): Promise<T> {
  await vi.advanceTimersByTimeAsync(201);
  return promise;
}
function remember(connection: MetaMaskConnection) { cleanups.push(connection.dispose); return connection; }

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  delete (window as Window & { ethereum?: unknown }).ethereum;
  sdk.create.mockReset().mockResolvedValue(sdk);
  sdk.connect.mockReset().mockResolvedValue({ accounts: [address], chainId: "0x1" });
  sdk.getProvider.mockReset().mockReturnValue(fakeProvider().provider);
  sdk.disconnect.mockReset().mockResolvedValue(undefined);
  ({ connectMetaMask } = await import("./metamaskProvider"));
});
afterEach(async () => {
  cleanups.splice(0).reverse().forEach(cleanup => cleanup());
  await vi.advanceTimersByTimeAsync(0);
  vi.restoreAllMocks();
  vi.useRealTimers();
  delete (window as Window & { ethereum?: unknown }).ethereum;
});

it("does not import the mobile SDK, discover providers, or contact wallets on module/page load", async () => {
  const discovery = vi.fn();
  window.addEventListener("eip6963:requestProvider", discovery);
  cleanups.push(() => window.removeEventListener("eip6963:requestProvider", discovery));
  await vi.advanceTimersByTimeAsync(1_000);
  expect(sdk.imports).toBe(0);
  expect(sdk.create).not.toHaveBeenCalled();
  expect(discovery).not.toHaveBeenCalled();
});

it("prefers the EIP-6963 MetaMask provider over a legacy injection without importing the SDK", async () => {
  const modern = fakeProvider(), legacy = fakeProvider();
  modern.state.chainId = "0xa";
  inject(legacy.provider);
  announce(modern.provider);
  const connected = remember(await connectMetaMask());
  expect(connected.address).toBe(address);
  expect(connected.chainId).toBe("0xa");
  expect(modern.request.mock.calls.map(([request]) => request.method)).toEqual(["eth_requestAccounts", "eth_chainId", "eth_accounts", "eth_chainId"]);
  expect(legacy.request).not.toHaveBeenCalled();
  expect(sdk.create).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

it("uses a MetaMask legacy provider in an in-app browser or multiple injected wallets", async () => {
  const legacy = fakeProvider(), unrelated = fakeProvider();
  inject({ providers: [{ ...unrelated.provider, isRabby: true }, legacy.provider] });
  announce(unrelated.provider, "com.some-other-wallet");
  remember(await discover(connectMetaMask()));
  expect(legacy.request).toHaveBeenCalled();
  expect(unrelated.request).not.toHaveBeenCalled();
  expect(sdk.create).not.toHaveBeenCalled();
});

it("lazy-loads the official mobile/QR transport without analytics or an API key", async () => {
  const connected = remember(await discover(connectMetaMask()));
  expect(sdk.create).toHaveBeenCalledWith({
    dapp: { name: "Open Social", url: window.location.origin },
    api: { supportedNetworks: { "0x1": "https://ethereum-rpc.publicnode.com" } },
    analytics: { enabled: false },
    ui: { headless: false, preferExtension: true, showInstallModal: false },
    skipAutoAnnounce: true,
  });
  expect(sdk.connect).toHaveBeenCalledWith({ chainIds: ["0x1"] });
  expect(connected.address).toBe(address);
  await connected.provider.request({ method: "personal_sign", params: ["0x6d657373616765", address] });
  expect(sdk.getProvider().request.mock.calls.map(([request]: [{ method: string }]) => request.method)).toEqual(["eth_accounts", "eth_chainId", "personal_sign"]);
  connected.dispose();
  await vi.advanceTimersByTimeAsync(0);
  expect(sdk.disconnect).toHaveBeenCalledTimes(1);
});

it("allows only login methods and never forwards transactions, approvals, eth_sign, or network switches", async () => {
  const wallet = fakeProvider(); announce(wallet.provider);
  const connected = remember(await connectMetaMask());
  wallet.request.mockClear();
  for (const method of ["eth_sendTransaction", "eth_sendRawTransaction", "eth_sign", "eth_signTypedData_v4", "wallet_switchEthereumChain", "wallet_requestPermissions", "eth_getBalance"]) {
    await expect(connected.provider.request({ method, params: [] })).rejects.toThrow("only for Open Social sign-in");
  }
  expect(wallet.request).not.toHaveBeenCalled();
  await expect(connected.provider.request({ method: "personal_sign", params: ["0x6d657373616765", address] })).resolves.toBe("0xsigned");
});

it("rejects a remote session on an unconfigured chain instead of silently switching or pinning it", async () => {
  sdk.connect.mockResolvedValue({ accounts: [address], chainId: "0x89" });
  const result = connectMetaMask().catch(error => error);
  expect((await discover(result)).message).toContain("select Ethereum Mainnet");
  expect(sdk.getProvider().request).not.toHaveBeenCalled();
  expect(sdk.disconnect).toHaveBeenCalled();
});

it("rejects an address or network changed between connection approval and the final state check", async () => {
  const wallet = fakeProvider(); announce(wallet.provider);
  wallet.request.mockImplementation(async ({ method }) => method === "eth_requestAccounts" ? [address] : method === "eth_accounts" ? [otherAddress] : "0x1");
  await expect(connectMetaMask()).rejects.toThrow("account or network changed");
  expect([...wallet.listeners.values()].every(set => set.size === 0)).toBe(true);
});

it.each([
  { event: "accountsChanged", value: [otherAddress] },
  { event: "chainChanged", value: "0xa" },
  { event: "disconnect", value: undefined },
])("blocks further signing after $event", async ({ event, value }) => {
  const wallet = fakeProvider(); announce(wallet.provider);
  const connected = remember(await connectMetaMask());
  wallet.emit(event, value);
  wallet.request.mockClear();
  await expect(connected.provider.request({ method: "personal_sign", params: ["0x00", address] })).rejects.toThrow("account or network changed");
  expect(wallet.request).not.toHaveBeenCalled();
  connected.dispose();
  expect([...wallet.listeners.values()].every(set => set.size === 0)).toBe(true);
});

it("honors cancellation before discovery and during its timeout without importing the SDK", async () => {
  const controller = new AbortController();
  const result = connectMetaMask(undefined, controller.signal).catch(error => error);
  controller.abort();
  expect((await result).name).toBe("AbortError");
  await vi.advanceTimersByTimeAsync(500);
  expect(sdk.create).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
  await expect(connectMetaMask(undefined, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
});

it("ignores a late wallet approval after cancellation and prevents overlapping prompts", async () => {
  const wallet = fakeProvider(); announce(wallet.provider);
  const approval = deferred<unknown>();
  wallet.request.mockReturnValueOnce(approval.promise);
  const controller = new AbortController();
  const result = connectMetaMask(undefined, controller.signal).catch(error => error);
  await vi.advanceTimersByTimeAsync(0);
  controller.abort();
  expect((await result).name).toBe("AbortError");
  await expect(connectMetaMask()).rejects.toMatchObject({ code: -32002 });
  approval.resolve([address]);
  await vi.advanceTimersByTimeAsync(0);
  expect(wallet.request).toHaveBeenCalledTimes(1);
  remember(await connectMetaMask());
});

it("requires a fresh SDK after cancellation while allowing injection and ignoring late SDK approval", async () => {
  const approval = deferred<{ accounts: string[]; chainId: string }>();
  sdk.connect.mockReturnValueOnce(approval.promise);
  const controller = new AbortController();
  const result = connectMetaMask(undefined, controller.signal).catch(error => error);
  await vi.advanceTimersByTimeAsync(201);
  controller.abort();
  expect((await result).name).toBe("AbortError");
  await vi.advanceTimersByTimeAsync(0);
  const retry = connectMetaMask().catch(error => error);
  expect((await discover(retry)).message).toContain("Refresh this page");
  expect(sdk.connect).toHaveBeenCalledTimes(1);
  const wallet = fakeProvider(); announce(wallet.provider);
  const second = remember(await connectMetaMask());
  expect(second.address).toBe(address);
  expect(sdk.disconnect).toHaveBeenCalledTimes(1);
  approval.resolve({ accounts: [address], chainId: "0x1" });
  await vi.advanceTimersByTimeAsync(0);
  expect(sdk.disconnect).toHaveBeenCalledTimes(1);
  expect(sdk.getProvider).not.toHaveBeenCalled();
  await expect(second.provider.request({ method: "personal_sign", params: ["0x00", address] })).resolves.toBe("0xsigned");
});

it("gives a refresh recovery path if SDK disconnect itself hangs instead of blocking forever", async () => {
  sdk.connect.mockReturnValueOnce(new Promise(() => {}));
  sdk.disconnect.mockReturnValueOnce(new Promise(() => {}));
  const controller = new AbortController();
  const result = connectMetaMask(undefined, controller.signal).catch(error => error);
  await vi.advanceTimersByTimeAsync(201);
  controller.abort();
  expect((await result).name).toBe("AbortError");
  await vi.advanceTimersByTimeAsync(5_001);
  const retry = connectMetaMask().catch(error => error);
  expect((await discover(retry)).message).toContain("Refresh this page");
  expect(sdk.connect).toHaveBeenCalledTimes(1);
});

it("rechecks the caller scope before prompting and disposes successful temporary SDK sessions", async () => {
  let current = true;
  const assertCurrent = () => { if (!current) throw new Error("stale attempt"); };
  const pending = connectMetaMask(assertCurrent).catch(error => error);
  current = false;
  await discover(pending);
  expect(sdk.create).not.toHaveBeenCalled();
  current = true;
  const first = remember(await discover(connectMetaMask(assertCurrent)));
  first.dispose();
  await vi.advanceTimersByTimeAsync(0);
  const second = remember(await discover(connectMetaMask(assertCurrent)));
  expect(second.address).toBe(first.address);
  expect(sdk.create).toHaveBeenCalledTimes(1);
  expect(sdk.connect).toHaveBeenCalledTimes(2);
  await expect(first.provider.request({ method: "personal_sign" })).rejects.toMatchObject({ name: "AbortError" });
});

it.each([4001, -32002, 4900, 4901])("preserves actionable wallet error code %s without exposing raw details", async code => {
  const wallet = fakeProvider(); announce(wallet.provider);
  wallet.request.mockRejectedValueOnce({ code, message: "https://rpc.example/secret?token=private" });
  const error = await connectMetaMask().catch(value => value);
  expect(error.code).toBe(code);
  expect(error.message).not.toContain("secret");
});

it.each([{ accounts: [] }, { accounts: ["private-not-an-address"] }])("rejects malformed account responses", async ({ accounts }) => {
  const wallet = fakeProvider(); announce(wallet.provider);
  wallet.request.mockResolvedValueOnce(accounts);
  await expect(connectMetaMask()).rejects.toThrow("did not provide an Ethereum address");
});
