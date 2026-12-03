import type { MetaMaskFlowStart, MetaMaskMode } from "../../api/hostedAccounts";

export interface MetaMaskIntent { mode: MetaMaskMode; address: string; chainId: string; account?: string }
export function normalizedChain(value: unknown): string {
  if (typeof value !== "string" || value.length > 80 || !/^(?:[0-9]+|0x[0-9a-fA-F]+)$/.test(value)) throw new Error("MetaMask returned an invalid network. Reconnect and try again.");
  const id = BigInt(value);
  if (id < 1n || id >= 1n << 256n) throw new Error("MetaMask returned an invalid network. Reconnect and try again.");
  return id.toString(10);
}

/** Only sign the exact human-readable login intent requested by this page. */
export function validateMetaMaskChallenge(flow: MetaMaskFlowStart, intent: MetaMaskIntent, origin = window.location.origin, now = Date.now()): void {
  const invalid = () => { throw new Error("The MetaMask sign-in message did not match this site or request. Nothing was signed. Please try again."); };
  if (!flow || typeof flow.flowId !== "string" || !/^[A-Za-z0-9_-]{1,256}$/.test(flow.flowId) ||
      typeof flow.message !== "string" || flow.message.length > 8192 ||
      typeof flow.address !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(flow.address) || /^0x0{40}$/.test(flow.address) ||
      flow.address.toLowerCase() !== intent.address.toLowerCase() ||
      normalizedChain(flow.chainId) !== normalizedChain(intent.chainId) ||
      !Number.isSafeInteger(flow.expiresAt) || flow.expiresAt <= now || flow.expiresAt > now + 6 * 60_000) return invalid();
  const lines = flow.message.split("\n"), nonce = lines[8]?.slice("Nonce: ".length), issued = lines[9]?.slice("Issued At: ".length);
  const issuedAt = Date.parse(issued ?? "");
  if (lines.length !== 11 || !nonce || !/^[A-Za-z0-9]{8,128}$/.test(nonce) || !Number.isFinite(issuedAt) ||
      issuedAt > now + 30_000 || issuedAt < now - 6 * 60_000 || flow.expiresAt <= issuedAt || flow.expiresAt - issuedAt > 5 * 60_000 ||
      intent.mode === "link" && (!intent.account || !/^[1-9A-HJ-NP-Za-km-z]{20,64}$/.test(intent.account))) return invalid();
  const statement = intent.mode === "link"
    ? `Link this Ethereum account to Open Social wallet ${intent.account} for future sign-in.`
    : intent.mode === "create"
      ? "Sign in to Open Social, or create an Open Social account and wallet if none is linked."
      : "Sign in to the Open Social account and wallet already linked to this Ethereum account.";
  const expected = `${origin} wants you to sign in with your Ethereum account:\n${flow.address}\n\n${statement} This signature does not authorize a transaction, payment, or token approval.\n\nURI: ${origin}${intent.mode === "link" ? "/linked-accounts" : "/account-access"}\nVersion: 1\nChain ID: ${normalizedChain(intent.chainId)}\nNonce: ${nonce}\nIssued At: ${new Date(issuedAt).toISOString()}\nExpiration Time: ${new Date(flow.expiresAt).toISOString()}`;
  if (flow.message !== expected) invalid();
}

export function personalSignHex(message: string): string {
  return `0x${Array.from(new TextEncoder().encode(message), byte => byte.toString(16).padStart(2, "0")).join("")}`;
}
