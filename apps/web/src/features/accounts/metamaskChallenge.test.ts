import { describe, expect, it } from "vitest";
import type { MetaMaskFlowStart, MetaMaskMode } from "../../api/hostedAccounts";
import { normalizedChain, personalSignHex, validateMetaMaskChallenge } from "./metamaskChallenge";

const address = "0x1234567890123456789012345678901234567890", origin = "https://opensocial.online";
const account = "1Jv7ZKZJQyZWxHbmS7hjMEJ6y8Nm";
const now = Date.parse("2026-12-03T15:30:00.000Z");
export function challenge(mode: MetaMaskMode = "create", webOrigin = origin): MetaMaskFlowStart {
  const intent = mode === "link" ? `Link this Ethereum account to Open Social wallet ${account} for future sign-in.` : mode === "login" ? "Sign in to the Open Social account and wallet already linked to this Ethereum account." : "Sign in to Open Social, or create an Open Social account and wallet if none is linked.";
  return { flowId: "one-use-flow", address, chainId: "1", expiresAt: now + 300_000,
    message: `${webOrigin} wants you to sign in with your Ethereum account:\n${address}\n\n${intent} This signature does not authorize a transaction, payment, or token approval.\n\nURI: ${webOrigin}${mode === "link" ? "/linked-accounts" : "/account-access"}\nVersion: 1\nChain ID: 1\nNonce: abcdef0123456789\nIssued At: ${new Date(now).toISOString()}\nExpiration Time: ${new Date(now + 300_000).toISOString()}` };
}
describe("MetaMask sign-in challenge", () => {
  it.each(["login", "create", "link"] as const)("accepts the exact %s request for the active wallet/site", mode => {
    expect(() => validateMetaMaskChallenge(challenge(mode), { mode, address, chainId: "0x1", ...(mode === "link" && { account }) }, origin, now)).not.toThrow();
  });
  it.each([
    ["wrong domain", (flow: MetaMaskFlowStart) => { flow.message = flow.message.replace(origin, "https://attacker.example"); }],
    ["wrong URI", (flow: MetaMaskFlowStart) => { flow.message = flow.message.replace(`URI: ${origin}/account-access`, `URI: ${origin}/send`); }],
    ["wrong address", (flow: MetaMaskFlowStart) => { flow.address = "0x2234567890123456789012345678901234567890"; }],
    ["wrong chain", (flow: MetaMaskFlowStart) => { flow.chainId = "137"; }],
    ["expired", (flow: MetaMaskFlowStart) => { flow.expiresAt = now - 1; }],
    ["overlong expiry", (flow: MetaMaskFlowStart) => { flow.expiresAt = now + 900_000; }],
    ["invalid nonce", (flow: MetaMaskFlowStart) => { flow.message = flow.message.replace("abcdef0123456789", "ab cd"); }],
    ["wrong intent", (flow: MetaMaskFlowStart) => { flow.message = challenge("login").message; }],
    ["arbitrary appended data", (flow: MetaMaskFlowStart) => { flow.message += "\nAuthorize all spending"; }],
  ])("refuses %s before signing", (_label, mutate) => {
    const flow = challenge(); mutate(flow);
    expect(() => validateMetaMaskChallenge(flow, { mode: "create", address, chainId: "0x1" }, origin, now)).toThrow();
  });
  it("requires the precise current Koinos account when linking", () => {
    expect(() => validateMetaMaskChallenge(challenge("link"), { mode: "link", address, chainId: "1", account: `${account}a` }, origin, now)).toThrow();
  });
  it("encodes UTF-8 personal_sign data and normalizes chain IDs without number rounding", () => {
    expect(personalSignHex("OS ✓")).toBe("0x4f5320e29c93");
    expect(normalizedChain("0x20000000000001")).toBe("9007199254740993");
    expect(() => normalizedChain("0")).toThrow(); expect(() => normalizedChain("1e9")).toThrow();
  });
});
