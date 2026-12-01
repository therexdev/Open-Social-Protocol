import { describe, expect, it, vi } from "vitest";
import { ProtocolClient } from "./client/protocolClient.js";
import { Signer } from "koilib";
import { fixtureDeployment, fakeProvider } from "./testing/fixtures.js";
import { addressToBytes } from "./ids.js";
import { concat, fromBase64url, toBase64url, utf8 } from "./encoding.js";
import { checkHandle, decodeNicknameMint, handleError, lookupNickname, nicknameMatches, nicknameMintOperation, nicknameRegistry, NICKNAME_ENTRIES, NICKNAMES_CHAIN_ID, normalizeHandle, prepareHandle } from "./nicknames.js";

const account = Signer.fromSeed("nickname-owner").getAddress(), other = Signer.fromSeed("other-owner").getAddress();
function clientWith(owner?: string, address = owner) {
  const deployment = { ...fixtureDeployment(), network: "mainnet", chainId: NICKNAMES_CHAIN_ID };
  const provider = fakeProvider({ chainId: NICKNAMES_CHAIN_ID, onRead: op => {
    if (op.entry_point === NICKNAME_ENTRIES.owner) return owner ? concat(Uint8Array.of(10, 25), addressToBytes(owner)) : new Uint8Array();
    if (op.entry_point === NICKNAME_ENTRIES.address) return concat(Uint8Array.of(10, 25), addressToBytes(address!));
    if (op.entry_point === NICKNAME_ENTRIES.available) { const text = utf8("@mike-milas is available"); return concat(Uint8Array.of(10, text.length), text); }
    throw Error("unexpected read");
  } });
  return { client: new ProtocolClient({ deployment, rpc: provider }), provider };
}
describe("nickname selection", () => {
  it("normalizes user entry and enforces registry syntax without inventing availability", () => {
    expect(normalizeHandle(" @Mike-Milas ")).toBe("mike-milas");
    for (const name of ["ab", "mike_milas", "mike--milas", "alice.koin", "1alice", "alice..abc", "mike-milas.", "élla"]) expect(handleError(name)).toBeTruthy();
    for (const name of ["mike-milas", "alice123", "kai.social"]) expect(handleError(name)).toBeUndefined();
  });
  it("encodes a real mint bundle and refuses hidden or malformed fields", () => {
    const op = nicknameMintOperation(account, "mike-milas").call_contract!;
    expect(decodeNicknameMint(op.args!)).toEqual({ account, handle: "mike-milas" });
    expect(() => decodeNicknameMint(toBase64url(concat(fromBase64url(op.args!), Uint8Array.of(24, 1))))).toThrow("Non-canonical");
  });
  it("claims available names but does not remint an owned name", async () => {
    expect(await prepareHandle(clientWith().client, account, "mike-milas")).toHaveLength(1);
    expect(await prepareHandle(clientWith(account).client, account, "mike-milas")).toEqual([]);
  });
  it("does not treat pointing at someone as ownership or send to the NFT owner", async () => {
    const record = await lookupNickname(clientWith(other, account).client, "mike-milas");
    expect(record).toEqual({ owner: other, address: account, handle: "mike-milas" });
    expect(nicknameMatches(record, account)).toBe(false);
    await expect(checkHandle(clientWith(other, account).client, account, "mike-milas")).rejects.toThrow("another account");
    await expect(checkHandle(clientWith(account, other).client, account, "mike-milas")).rejects.toThrow("another address");
  });
  it("does not turn RPC failure into an available handle", async () => {
    const { client, provider } = clientWith();
    provider.readContract = vi.fn().mockRejectedValue(Error("RPC offline"));
    await expect(prepareHandle(client, account, "mike-milas")).rejects.toThrow("RPC offline");
  });
  it("does not mint an inaccessible nickname to an account's lost original wallet after recovery", async () => {
    await expect(prepareHandle(clientWith().client, account, "mike-milas", other)).rejects.toThrow("original wallet key");
    expect(await prepareHandle(clientWith(account).client, account, "mike-milas", other)).toEqual([]);
  });
  it("keeps blank handles network-free and rejects the wrong chain", async () => {
    const { client, provider } = clientWith();
    provider.getChainId = vi.fn().mockResolvedValue("wrong");
    expect(await prepareHandle(client, account, "")).toEqual([]);
    expect(provider.getChainId).not.toHaveBeenCalled();
    await expect(prepareHandle(client, account, "mike-milas")).rejects.toThrow("wrong network");
    expect(nicknameRegistry(fixtureDeployment())).toBeUndefined();
  });
});
