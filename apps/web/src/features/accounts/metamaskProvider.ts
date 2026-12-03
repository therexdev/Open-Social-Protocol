export type MetaMaskProviderEvent = "accountsChanged" | "chainChanged" | "disconnect";
export type MetaMaskProviderListener = (...args: unknown[]) => void;

export interface EIP1193Provider {
  request(request: { method: string; params?: unknown[] }): Promise<unknown>;
  on(event: MetaMaskProviderEvent, listener: MetaMaskProviderListener): unknown;
  removeListener(event: MetaMaskProviderEvent, listener: MetaMaskProviderListener): unknown;
}

export interface MetaMaskConnection {
  provider: EIP1193Provider;
  address: string;
  chainId: string;
  dispose(): void;
}

type SDKClient = Awaited<ReturnType<typeof import("@metamask/connect-evm").createEVMClient>>;
type CodedError = Error & { code?: number };
const DISCOVERY_MS = 200;
const SDK_CLEANUP_MS = 5_000;
const SIGN_IN_METHODS = new Set(["eth_requestAccounts", "eth_accounts", "eth_chainId", "personal_sign"]);
const PENDING_MESSAGE = "A MetaMask request is still open. Complete or cancel it in MetaMask, then try again.";

// These are initialized only after a user chooses MetaMask. Ordinary page/feed loads
// neither import the mobile SDK nor open a wallet connection or discovery listener.
let sdkClient: Promise<SDKClient> | undefined;
let activeConnection: object | undefined;
let sdkResetRequired = false;

function connectionError(message: string, code?: number): CodedError {
  return Object.assign(new Error(message), code === undefined ? {} : { code });
}

function cancelledError(): Error {
  const error = new Error("MetaMask connection cancelled.");
  error.name = "AbortError";
  return error;
}

function safeConnectionError(error: unknown): Error {
  if (error instanceof Error && (error.name === "AbortError" || knownErrors.has(error))) return error;
  const code = typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
  if (code === 4001) return connectionError("The MetaMask connection was declined. Approve the connection in MetaMask to continue.", 4001);
  if (code === -32002) return connectionError(PENDING_MESSAGE, -32002);
  if (code === 4900 || code === 4901) return connectionError("MetaMask disconnected. Open or unlock MetaMask, then try again.", code);
  // Wallet/relay errors can contain URLs or request details. Never display those.
  return connectionError("Could not connect to MetaMask. Open or unlock MetaMask, then try again.");
}

const knownErrors = new WeakSet<Error>();
function fail(message: string): never {
  const error = connectionError(message);
  knownErrors.add(error);
  throw error;
}

function asProvider(value: unknown): EIP1193Provider | undefined {
  try {
    if (value && typeof value === "object" &&
      "request" in value && typeof value.request === "function" &&
      "on" in value && typeof value.on === "function" &&
      "removeListener" in value && typeof value.removeListener === "function") {
      return value as EIP1193Provider;
    }
  } catch { /* An unrelated wallet may expose inaccessible getters. */ }
  return undefined;
}

function legacyMetaMask(): EIP1193Provider | undefined {
  try {
    const ethereum = (window as Window & { ethereum?: unknown }).ethereum;
    if (!ethereum || typeof ethereum !== "object") return undefined;
    const candidates = "providers" in ethereum && Array.isArray(ethereum.providers) ? ethereum.providers : [ethereum];
    for (const candidate of candidates) {
      try {
        // Some older alternative wallets advertise isMetaMask for compatibility.
        if (candidate?.isMetaMask === true && !candidate.isBraveWallet && !candidate.isRabby && !candidate.isCoinbaseWallet) {
          const provider = asProvider(candidate);
          if (provider) return provider;
        }
      } catch { /* Continue looking for a usable MetaMask provider. */ }
    }
  } catch { /* Discovery can still use the official mobile SDK. */ }
  return undefined;
}

function discoverInjected(signal?: AbortSignal): Promise<EIP1193Provider | undefined> {
  return new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout>;
    const cleanup = () => {
      clearTimeout(timer);
      window.removeEventListener("eip6963:announceProvider", onAnnouncement);
      signal?.removeEventListener("abort", onAbort);
    };
    const onAbort = () => { cleanup(); reject(cancelledError()); };
    const onAnnouncement = (event: Event) => {
      try {
        const detail: unknown = (event as CustomEvent).detail;
        if (!detail || typeof detail !== "object" || !("info" in detail) || !("provider" in detail)) return;
        const info = detail.info;
        // The rdns is a discovery hint, not authentication. The server separately
        // verifies ownership of the selected address with a one-use signature.
        if (!info || typeof info !== "object" || !("rdns" in info) || info.rdns !== "io.metamask") return;
        const provider = asProvider(detail.provider);
        if (provider) { cleanup(); resolve(provider); }
      } catch { /* Ignore malformed/unrelated announcements and their icons. */ }
    };
    window.addEventListener("eip6963:announceProvider", onAnnouncement);
    signal?.addEventListener("abort", onAbort, { once: true });
    timer = setTimeout(() => { cleanup(); resolve(legacyMetaMask()); }, DISCOVERY_MS);
    if (signal?.aborted) { onAbort(); return; }
    window.dispatchEvent(new Event("eip6963:requestProvider"));
  });
}

function readAddress(value: unknown): string {
  const address = Array.isArray(value) ? value[0] : undefined;
  if (typeof address !== "string" || !/^0x[0-9a-f]{40}$/i.test(address)) {
    fail("MetaMask did not provide an Ethereum address. Select an account in MetaMask, then try again.");
  }
  return address;
}

function readChainId(value: unknown): string {
  if (typeof value !== "string" || !/^0x[0-9a-f]{1,14}$/i.test(value)) {
    fail("MetaMask returned an unsupported network. Select an Ethereum network in MetaMask, then try again.");
  }
  const chain = BigInt(value);
  if (chain < 1n || chain > BigInt(Number.MAX_SAFE_INTEGER)) {
    fail("MetaMask returned an unsupported network. Select an Ethereum network in MetaMask, then try again.");
  }
  return `0x${chain.toString(16)}`;
}

async function loadSDK(): Promise<SDKClient> {
  if (!sdkClient) {
    sdkClient = import("@metamask/connect-evm").then(({ createEVMClient }) => createEVMClient({
      dapp: { name: "Open Social", url: window.location.origin },
      // SDK 2.1 requires a configured chain even for personal_sign. Its login
      // methods read wallet/session state and route signatures to the wallet;
      // this flow makes no RPC-node requests and needs no Infura API key.
      api: { supportedNetworks: { "0x1": "https://ethereum-rpc.publicnode.com" } },
      analytics: { enabled: false },
      ui: { headless: false, preferExtension: true, showInstallModal: false },
      skipAutoAnnounce: true,
    })).catch((error: unknown) => { sdkClient = undefined; throw error; });
  }
  return sdkClient;
}

/**
 * Connect only after a user action. Injection works in the desktop extension and
 * MetaMask browser; the lazy SDK supplies mobile deep links and desktop QR.
 * Disposing the temporary connection never unlinks an Open Social account.
 */
export async function connectMetaMask(assertCurrent: () => void = () => {}, signal?: AbortSignal): Promise<MetaMaskConnection> {
  assertCurrent();
  if (signal?.aborted) throw cancelledError();
  if (activeConnection) throw connectionError(PENDING_MESSAGE, -32002);
  const token = {};
  activeConnection = token;
  let client: SDKClient | undefined;
  let provider: EIP1193Provider | undefined;
  let disposed = false;
  let changed = false;
  let address: string | undefined;
  let chainId: string | undefined;
  let watching = false;
  let completed = false;
  let cleanupStarted = false;

  const check = () => {
    assertCurrent();
    if (signal?.aborted || disposed) throw cancelledError();
    if (changed) fail("The MetaMask account or network changed. Start again with the account you want to use.");
  };
  const onAccounts = (accounts: unknown) => {
    if (!Array.isArray(accounts) || typeof accounts[0] !== "string" || accounts[0].toLowerCase() !== address?.toLowerCase()) changed = true;
  };
  const onChain = (chain: unknown) => {
    try { if (readChainId(chain) !== chainId) changed = true; } catch { changed = true; }
  };
  const onDisconnect = () => { changed = true; };
  const release = () => {
    if (cleanupStarted) return;
    cleanupStarted = true;
    signal?.removeEventListener("abort", onAbort);
    if (provider && watching) {
      provider.removeListener("accountsChanged", onAccounts);
      provider.removeListener("chainChanged", onChain);
      provider.removeListener("disconnect", onDisconnect);
    }
    if (!client) {
      if (activeConnection === token) activeConnection = undefined;
      return;
    }
    // SDK connect() can wait forever for an event even after disconnect() has
    // completed. Release ownership after cleanup, not after that stale promise.
    // Only this release calls disconnect. Bound cleanup too, and require a
    // refresh if the SDK cannot reset.
    let cleanupTimer: ReturnType<typeof setTimeout>;
    const timeout = new Promise<boolean>(resolve => { cleanupTimer = setTimeout(() => resolve(false), SDK_CLEANUP_MS); });
    const cleanup = Promise.resolve().then(() => client!.disconnect()).then(() => true, () => false);
    void Promise.race([cleanup, timeout]).then(ok => {
      clearTimeout(cleanupTimer);
      if (!ok) sdkResetRequired = true;
      if (activeConnection === token) activeConnection = undefined;
    });
  };
  const dispose = () => {
    disposed = true;
    if (completed) release();
  };
  let rejectAborted: (error: Error) => void = () => {};
  const aborted = new Promise<never>((_resolve, reject) => { rejectAborted = reject; });
  const onAbort = () => {
    dispose();
    rejectAborted(cancelledError());
    // Native EIP-1193 prompts cannot be force-cancelled. The SDK can disconnect,
    // but callbacks in its unfinished connect() may still mutate its singleton
    // after that reset. Require a fresh page before another SDK attempt; injected
    // connections remain available once cleanup releases the operation lock.
    if (client && !completed) {
      sdkResetRequired = true;
      release();
    }
  };
  signal?.addEventListener("abort", onAbort, { once: true });

  const operation = (async (): Promise<MetaMaskConnection> => {
    try {
      provider = await discoverInjected(signal);
      check();
      if (provider) {
        address = readAddress(await provider.request({ method: "eth_requestAccounts" }));
        check();
        chainId = readChainId(await provider.request({ method: "eth_chainId" }));
      } else {
        if (sdkResetRequired) fail("Refresh this page to reset the previous MetaMask mobile connection, then try again.");
        client = await loadSDK();
        check();
        const connected = await client.connect({ chainIds: ["0x1"] });
        check();
        provider = client.getProvider() as EIP1193Provider;
        address = readAddress(connected.accounts);
        chainId = readChainId(connected.chainId);
        if (chainId !== "0x1") fail("For this MetaMask mobile connection, select Ethereum Mainnet in MetaMask and try again. No transaction or gas is needed.");
      }
      check();
      provider.on("accountsChanged", onAccounts);
      provider.on("chainChanged", onChain);
      provider.on("disconnect", onDisconnect);
      watching = true;
      const currentAddress = readAddress(await provider.request({ method: "eth_accounts" }));
      check();
      const currentChain = readChainId(await provider.request({ method: "eth_chainId" }));
      check();
      if (currentAddress.toLowerCase() !== address.toLowerCase() || currentChain !== chainId) {
        fail("The MetaMask account or network changed. Start again with the account you want to use.");
      }
      const rawProvider = provider;
      const signInProvider: EIP1193Provider = {
        request: async (request) => {
          check();
          if (!SIGN_IN_METHODS.has(request.method)) fail("This connection is only for Open Social sign-in.");
          return rawProvider.request(request);
        },
        on: (event, listener) => rawProvider.on(event, listener),
        removeListener: (event, listener) => rawProvider.removeListener(event, listener),
      };
      completed = true;
      return { provider: signInProvider, address, chainId, dispose };
    } catch (error: unknown) {
      completed = true;
      disposed = true;
      release();
      throw safeConnectionError(error);
    }
  })();
  return Promise.race([operation, aborted]);
}
