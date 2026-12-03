import { exportIdentity, importIdentity, toBase64url, type Identity, type IdentityExport } from "@osp/sdk";

export interface AccountsConfig { enabled: boolean; googleClientId?: string; xEnabled?: boolean; facebookEnabled?: boolean; metamaskEnabled?: boolean; emailEnabled: boolean; custody?: "hosted-encrypted" }
export interface AccountLink { id: string; provider: "google" | "email" | "x" | "facebook" | "metamask"; email: string; username?: string; displayName?: string; address?: string }
export interface HostedSession { identity: IdentityExport; account: string; links: AccountLink[] }
export interface LinkedAccounts { account: string; links: AccountLink[]; discoverable: boolean }
export interface OAuthFlowStart { authorizationUrl: string; flowId: string; expiresAt: number }
export interface OAuthFlowStatus { status: "pending" | "ready" | "error"; error?: string }
export type XFlowStart = OAuthFlowStart;
export type XFlowStatus = OAuthFlowStatus;
export type MetaMaskMode = "login" | "create" | "link";
export interface MetaMaskFlowStart { flowId: string; message: string; expiresAt: number; address: string; chainId: string }

/** A fixed deployment setting, never a user-supplied endpoint: requests contain account secrets. */
export function accountsBase(value = import.meta.env.VITE_OSP_ACCOUNTS_URL as string | undefined): string {
  const base = (value ?? "").trim().replace(/\/+$/, "");
  // Official mainnet releases must not send account requests to the static host
  // when a build omits the optional override. Self-hosted same-origin services
  // can opt in explicitly with VITE_OSP_ACCOUNTS_URL=/api/accounts.
  if (!base) return (import.meta.env.VITE_OSP_NETWORK ?? "").trim() === "mainnet"
    ? "https://accounts.opensocial.online/api/accounts" : "/api/accounts";
  if (base === "/api/accounts") return base;
  const url = new URL(base);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))) {
    throw new Error("Online sign-in requires an HTTPS account service.");
  }
  return base.endsWith("/api/accounts") ? base : `${base}/api/accounts`;
}

export class AccountsError extends Error {
  constructor(message: string, readonly status = 0, readonly code?: string) { super(message); }
}

export async function accountsRequest<T>(path: string, body?: object): Promise<T> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await fetch(`${accountsBase()}${path}`, {
      method: body === undefined ? "GET" : "POST", credentials: "include", cache: "no-store",
      headers: { Accept: "application/json", ...(body !== undefined && { "Content-Type": "application/json" }) },
      ...(body !== undefined && { body: JSON.stringify(body) }), signal: controller.signal,
    });
    const data = await response.json().catch(() => null) as ({ error?: string; code?: string } & T) | null;
    if (!response.ok) throw new AccountsError(data?.error ?? "Online sign-in is unavailable. Try again shortly.", response.status, data?.code);
    if (!data) throw new AccountsError("Online sign-in is not enabled on this site yet. You can still use an identity file.");
    return data;
  } catch (error) {
    if (error instanceof AccountsError) throw error;
    throw new AccountsError("Could not reach online sign-in. Check your connection and try again. Your identity file still works.");
  } finally { window.clearTimeout(timeout); }
}

export function identityExport(identity: Identity): IdentityExport {
  return JSON.parse(exportIdentity(identity)) as IdentityExport;
}

/** Validate before any persisted wallet state is touched. */
export function validateHostedSession(session: HostedSession): string {
  const imported = importIdentity(session.identity);
  if (imported.account !== session.account) throw new Error("The account service returned mismatched identity data.");
  return JSON.stringify(session.identity);
}

export async function signedAccountRequest<T>(path: string, action: string, payload: object, identity: Identity, assertCurrent?: () => void): Promise<T> {
  assertCurrent?.();
  const challenge = await accountsRequest<{ id: string; message: string; expiresAt: number }>("/challenge", { account: identity.account, action, payload });
  assertCurrent?.();
  const signature = toBase64url(await identity.signer.signMessage(challenge.message));
  assertCurrent?.();
  return accountsRequest<T>(path, { ...payload, proof: { id: challenge.id, signature } });
}

export const hostedAccounts = {
  config: () => accountsRequest<AccountsConfig>("/config"),
  login: (email: string, password: string) => accountsRequest<HostedSession>("/email/login", { email, password }),
  signup: (email: string, password: string) => accountsRequest<{ message: string }>("/email/signup", { email, password }),
  verify: (token: string, password: string) => accountsRequest<HostedSession>("/email/verify", { token, password }),
  forgot: (email: string) => accountsRequest<{ message: string }>("/email/forgot", { email }),
  reset: (token: string, password: string) => accountsRequest<HostedSession>("/email/reset", { token, password }),
  googleNonce: () => accountsRequest<{ nonce: string }>("/google/nonce", {}),
  google: (credential: string, create = true) => accountsRequest<HostedSession>("/google", { credential, create }),
  xStart: (mode: "login" | "create" | "link", account?: string) => accountsRequest<XFlowStart>("/x/start", { mode, ...(account && { account }) }),
  xStatus: (flowId: string) => accountsRequest<XFlowStatus>("/x/status", { flowId }),
  xCancel: (flowId: string) => accountsRequest<{ ok: boolean }>("/x/cancel", { flowId }),
  x: (flowId: string, create = true) => accountsRequest<HostedSession>("/x", { flowId, create }),
  facebookStart: (mode: "login" | "create" | "link", account?: string) => accountsRequest<OAuthFlowStart>("/facebook/start", { mode, ...(account && { account }) }),
  facebookStatus: (flowId: string) => accountsRequest<OAuthFlowStatus>("/facebook/status", { flowId }),
  facebookCancel: (flowId: string) => accountsRequest<{ ok: boolean }>("/facebook/cancel", { flowId }),
  facebook: (flowId: string, create = true) => accountsRequest<HostedSession>("/facebook", { flowId, create }),
  metamaskStart: (mode: MetaMaskMode, address: string, chainId: string, account?: string) => accountsRequest<MetaMaskFlowStart>("/metamask/start", { mode, address, chainId, ...(account && { account }) }),
  metamaskCancel: (flowId: string) => accountsRequest<{ ok: boolean }>("/metamask/cancel", { flowId }),
  metamask: (flowId: string, signature: string, create = true) => accountsRequest<HostedSession>("/metamask", { flowId, signature, create }),
  session: () => accountsRequest<HostedSession>("/session"),
  logout: () => accountsRequest<{ ok: boolean }>("/logout", {}),
};

export async function lookupEmailRecipient(email: string, identity: Identity): Promise<string> {
  const result = await signedAccountRequest<{ address: string | null }>("/lookup", "lookup", { account: identity.account, email }, identity);
  if (!result.address) throw new Error("No account accepts transfers at this email. Ask the recipient for their wallet address or to enable email lookup in Linked accounts.");
  return result.address;
}
