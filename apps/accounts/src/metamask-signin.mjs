import { getAddress, verifyMessage } from "ethers";

/** Messages from this module may be shown to users. Never include a raw library
 * error, signature, or malformed provider input in them. */
export class MetaMaskSignInError extends Error {
  constructor(code = "invalid_metamask", message = "MetaMask sign-in could not be verified. Use a standard Ethereum account; contract-wallet signatures are not supported.") {
    super(message);
    this.name = "MetaMaskSignInError";
    this.code = code;
  }
}

export function normalizeMetaMaskAddress(value) {
  if (typeof value !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(value) || /^0x0{40}$/.test(value))
    throw new MetaMaskSignInError("invalid_metamask_address", "Choose a standard Ethereum account in MetaMask.");
  try { return getAddress(value); }
  catch { throw new MetaMaskSignInError("invalid_metamask_address", "Choose a valid Ethereum account in MetaMask."); }
}

export function normalizeMetaMaskChainId(value) {
  if (typeof value !== "string" || value.length > 80 || !/^(?:[0-9]+|0x[0-9a-fA-F]+)$/.test(value))
    throw new MetaMaskSignInError("invalid_metamask_chain", "MetaMask returned an invalid network. Reconnect and try again.");
  const id = BigInt(value);
  if (id < 1n || id >= (1n << 256n))
    throw new MetaMaskSignInError("invalid_metamask_chain", "MetaMask returned an invalid network. Reconnect and try again.");
  return id.toString(10);
}

/** Build the exact ERC-4361 challenge to store server-side. Account identifiers
 * are authentication labels; no key material is derived from this message. */
export function buildMetaMaskMessage({ webOrigin, address, chainId, mode, account, nonce, issuedAt, expiresAt }) {
  let origin;
  try {
    origin = new URL(webOrigin);
    if (origin.origin !== webOrigin ||
        !(origin.protocol === "https:" || origin.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname)))
      throw new Error();
  } catch { throw new MetaMaskSignInError("invalid_metamask_origin", "MetaMask sign-in is not configured for this site."); }
  if (!["login", "create", "link"].includes(mode) ||
      mode === "link" && (typeof account !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{20,64}$/.test(account)) ||
      mode !== "link" && account !== undefined ||
      typeof nonce !== "string" || !/^[A-Za-z0-9]{8,128}$/.test(nonce) ||
      !Number.isSafeInteger(issuedAt) || !Number.isSafeInteger(expiresAt) || issuedAt < 0 ||
      expiresAt <= issuedAt || expiresAt > 8_640_000_000_000_000)
    throw new MetaMaskSignInError("invalid_metamask_challenge", "MetaMask sign-in could not be started. Please try again.");
  const wallet = normalizeMetaMaskAddress(address), network = normalizeMetaMaskChainId(chainId);
  const intent = mode === "link"
    ? `Link this Ethereum account to Open Social wallet ${account} for future sign-in.`
    : mode === "create"
      ? "Sign in to Open Social, or create an Open Social account and wallet if none is linked."
      : "Sign in to the Open Social account and wallet already linked to this Ethereum account.";
  const statement = `${intent} This signature does not authorize a transaction, payment, or token approval.`;
  const uri = new URL(mode === "link" ? "/linked-accounts" : "/account-access", origin).href;
  return `${origin.protocol}//${origin.host} wants you to sign in with your Ethereum account:\n${wallet}\n\n${statement}\n\nURI: ${uri}\nVersion: 1\nChain ID: ${network}\nNonce: ${nonce}\nIssued At: ${new Date(issuedAt).toISOString()}\nExpiration Time: ${new Date(expiresAt).toISOString()}`;
}

/** Verify only an EOA/ERC-191 signature over the exact server-stored message.
 * The caller must separately enforce the cookie, nonce, expiry, intent and
 * one-use consumption. ERC-1271 contract signatures are deliberately unsupported;
 * verification must never silently fall back to a user-supplied RPC endpoint. */
export function verifyMetaMaskSignature({ message, address, signature }) {
  const expected = normalizeMetaMaskAddress(address);
  if (typeof message !== "string" || !message || Buffer.byteLength(message, "utf8") > 8192 ||
      typeof signature !== "string" || !/^0x(?:[0-9a-fA-F]{128}|[0-9a-fA-F]{130})$/.test(signature))
    throw new MetaMaskSignInError();
  let recovered;
  try { recovered = verifyMessage(message, signature); }
  catch { throw new MetaMaskSignInError(); }
  if (recovered.toLowerCase() !== expected.toLowerCase()) throw new MetaMaskSignInError();
  return expected;
}
