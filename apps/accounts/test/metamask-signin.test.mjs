import test from "node:test";
import assert from "node:assert/strict";
import { Wallet, Signature } from "ethers";
import { buildMetaMaskMessage, normalizeMetaMaskAddress, normalizeMetaMaskChainId, verifyMetaMaskSignature, MetaMaskSignInError } from "../src/metamask-signin.mjs";

const wallet = new Wallet("0x" + "11".repeat(32));
const other = new Wallet("0x" + "22".repeat(32));
const params = {
  webOrigin: "https://opensocial.online", address: wallet.address.toLowerCase(), chainId: "0x1", mode: "login",
  nonce: "0123456789abcdef0123456789abcdef", issuedAt: 1800000000000, expiresAt: 1800000300000,
};
const message = buildMetaMaskMessage(params);
const invalid = operation => assert.throws(operation, error => error instanceof MetaMaskSignInError && !/\b0x[0-9a-fA-F]{64}/.test(error.message));

test("builds standard SIWE fields with exact browser origin, checksummed account and UTC expiration", () => {
  assert.equal(message, `https://opensocial.online wants you to sign in with your Ethereum account:\n${wallet.address}\n\nSign in to the Open Social account and wallet already linked to this Ethereum account. This signature does not authorize a transaction, payment, or token approval.\n\nURI: https://opensocial.online/account-access\nVersion: 1\nChain ID: 1\nNonce: 0123456789abcdef0123456789abcdef\nIssued At: 2027-01-15T08:00:00.000Z\nExpiration Time: 2027-01-15T08:05:00.000Z`);
  const local = buildMetaMaskMessage({ ...params, webOrigin: "http://localhost:3000", chainId: "11155111" });
  assert.match(local, /^http:\/\/localhost:3000 wants/);
  assert.match(local, /URI: http:\/\/localhost:3000\/account-access\n/);
  assert.match(local, /Chain ID: 11155111\n/);
});

test("clearly distinguishes login, creation and linking a named Koinos wallet", () => {
  const create = buildMetaMaskMessage({ ...params, mode: "create" });
  const link = buildMetaMaskMessage({ ...params, mode: "link", account: "1BoatSLRHtKNngkdXEeobR76b53LETtpyT" });
  assert.match(create, /or create an Open Social account and wallet if none is linked/);
  assert.match(link, /Link this Ethereum account to Open Social wallet 1BoatSLRHtKNngkdXEeobR76b53LETtpyT/);
  assert.match(link, /URI: https:\/\/opensocial.online\/linked-accounts\n/);
  assert.notEqual(create, message); assert.notEqual(link, message);
});

test("normalizes address case and numeric chains while rejecting invalid checksums and values", () => {
  assert.equal(normalizeMetaMaskAddress(wallet.address.toLowerCase()), wallet.address);
  assert.equal(normalizeMetaMaskAddress(wallet.address), wallet.address);
  assert.equal(normalizeMetaMaskAddress("0x" + wallet.address.slice(2).toUpperCase()), wallet.address);
  for (const value of ["0x" + "00".repeat(20), "0x123", "bad", 1, null, wallet.address + "\n", "0x" + "g".repeat(40), "0x19e7e376e7c213B7E7e7E46CC70a5DD086DAff2A"])
    invalid(() => normalizeMetaMaskAddress(value));
  assert.equal(normalizeMetaMaskChainId("0x89"), "137");
  assert.equal(normalizeMetaMaskChainId("000137"), "137");
  assert.equal(normalizeMetaMaskChainId(((1n << 256n) - 1n).toString()), ((1n << 256n) - 1n).toString());
  for (const value of ["0", "0x0", "-1", "+1", "1.0", "0X1", "0x", "1e3", " 1", "1\n", 1, null, (1n << 256n).toString(), "1".repeat(81)])
    invalid(() => normalizeMetaMaskChainId(value));
});

test("verifies standard, zero-based recovery and EIP-2098 compact signatures locally", async () => {
  const signature = await wallet.signMessage(message);
  assert.equal(verifyMetaMaskSignature({ message, address: wallet.address.toLowerCase(), signature }), wallet.address);
  const parsed = Signature.from(signature);
  const zeroV = signature.slice(0, -2) + parsed.yParity.toString(16).padStart(2, "0");
  assert.equal(verifyMetaMaskSignature({ message, address: wallet.address, signature: zeroV }), wallet.address);
  assert.equal(verifyMetaMaskSignature({ message, address: wallet.address, signature: parsed.compactSerialized }), wallet.address);
});

test("rejects wrong signer, changed domain, intent, nonce, chain and arbitrary contract signatures", async () => {
  const signature = await wallet.signMessage(message);
  invalid(() => verifyMetaMaskSignature({ message, address: other.address, signature }));
  for (const changed of [
    message.replace("https://opensocial.online wants", "https://evil.example wants"),
    buildMetaMaskMessage({ ...params, mode: "create" }),
    buildMetaMaskMessage({ ...params, nonce: "2222222222222222" }),
    buildMetaMaskMessage({ ...params, chainId: "10" }),
    message + "\nResources:\n- https://evil.example/",
  ]) invalid(() => verifyMetaMaskSignature({ message: changed, address: wallet.address, signature }));
  for (const bad of ["0x", "0x" + "00".repeat(65), "0x" + "11".repeat(200), "0xnotasignature", signature + "00", undefined, null])
    invalid(() => verifyMetaMaskSignature({ message, address: wallet.address, signature: bad }));
  invalid(() => verifyMetaMaskSignature({ message: "a".repeat(8193), address: wallet.address, signature }));
});

test("rejects untrusted message fields and noncanonical origins before building a challenge", () => {
  for (const patch of [
    { webOrigin: "https://opensocial.online/path" }, { webOrigin: "https://user:pass@opensocial.online" },
    { webOrigin: "https://opensocial.online?query=secret" }, { webOrigin: "https://opensocial.online/" },
    { webOrigin: "http://opensocial.online" }, { webOrigin: "javascript:bad" },
    { mode: "transfer" }, { account: "unexpected" }, { mode: "link" }, { mode: "link", account: "bad\nInjected: yes" },
    { nonce: "short" }, { nonce: "12345678\nInjected" }, { nonce: "1234-5678" },
    { issuedAt: NaN }, { issuedAt: -1 }, { expiresAt: params.issuedAt }, { expiresAt: Infinity },
    { expiresAt: 8_640_000_000_000_001 },
  ]) invalid(() => buildMetaMaskMessage({ ...params, ...patch }));
});
