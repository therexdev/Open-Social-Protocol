import { expect, it, vi } from "vitest";
import { ProtocolClient, Signer, addressToBytes, concat, contentReference, contentReferenceUri, encode, NICKNAME_ENTRIES, NICKNAMES_CHAIN_ID } from "@osp/sdk";
import { ABIS } from "@osp/proto";
import { fakeProvider, fixtureDeployment } from "../../testing/fixtures";
import { buildProfileDocument } from "../../api/profiles";
import { consumeProfileRedirect, profilePath, profileRedirectState, readProfileRedirect, resolveHandleProfile, resolveProfileHandle } from "./profileHandle";

const account = Signer.fromSeed("url-account").getAddress(), other = Signer.fromSeed("url-other").getAddress();
function harness(selected = "mike-milas", owner = account, address = account, hosted = false) {
  const document = buildProfileDocument({ display_name: "Mike", handle: selected });
  const provider = fakeProvider({ chainId: NICKNAMES_CHAIN_ID, onRead: op => {
    if (op.entry_point === NICKNAME_ENTRIES.owner) return concat(Uint8Array.of(10, 25), addressToBytes(owner));
    if (op.entry_point === NICKNAME_ENTRIES.address) return concat(Uint8Array.of(10, 25), addressToBytes(address));
    if (op.entry_point === ABIS.identity.methods.get_identity!.entry_point) return encode("identity.get_identity_result", {
      value: { account, owner: account, profile_hash: document.hash,
        profile_uri: hosted ? contentReferenceUri(contentReference(document.bytes)) : document.uri },
    });
    throw Error("unexpected read");
  } });
  const client = new ProtocolClient({ deployment: { ...fixtureDeployment(), network: "mainnet", chainId: NICKNAMES_CHAIN_ID }, rpc: provider });
  if (hosted) client.contracts.contentLoader = vi.fn().mockResolvedValue(document.bytes);
  return { client, provider };
}
it("uses addresses by default and separate registered-handle URLs", () => {
  expect(profilePath(account)).toBe(`/u/${account}`);
  expect(profilePath(account, "mike-milas")).toBe("/@mike-milas");
  expect(profilePath(account, "bad/name")).toBe(`/u/${account}`);
});
it("requires an explicit signed profile choice in addition to registry ownership and destination", async () => {
  expect(await resolveHandleProfile(harness().client, "mike-milas")).toBe(account);
  expect(await resolveHandleProfile(harness("").client, "mike-milas")).toBeUndefined();
  expect(await resolveHandleProfile(harness("another-handle").client, "mike-milas")).toBeUndefined();
  expect(await resolveHandleProfile(harness("mike-milas", other).client, "mike-milas")).toBeUndefined();
  expect(await resolveHandleProfile(harness("mike-milas", account, other).client, "mike-milas")).toBeUndefined();
});
it("reports a lookup outage without declaring the name unregistered", async () => {
  const { client, provider } = harness();
  provider.readContract = vi.fn().mockRejectedValue(Error("offline"));
  await expect(resolveHandleProfile(client, "mike-milas")).rejects.toThrow("offline");
});

it.each([false, true])("resolves an address to its current signed handle, including hosted profiles (%s)", async hosted => {
  const { client } = harness("mike-milas", account, account, hosted);
  expect(await resolveProfileHandle(client, account)).toBe("mike-milas");
  expect(await resolveHandleProfile(client, "mike-milas")).toBe(account);
  if (hosted) expect(client.contracts.contentLoader).toHaveBeenCalled();
});
it("keeps address URLs for cleared, transferred, or redirected handles", async () => {
  expect(await resolveProfileHandle(harness("").client, account)).toBeUndefined();
  expect(await resolveProfileHandle(harness("mike-milas", other).client, account)).toBeUndefined();
  expect(await resolveProfileHandle(harness("mike-milas", account, other).client, account)).toBeUndefined();
});
it("does not turn a reverse lookup outage into an absent handle", async () => {
  const { client, provider } = harness();
  provider.readContract = vi.fn().mockRejectedValue(Error("offline"));
  await expect(resolveProfileHandle(client, account)).rejects.toThrow("offline");
});
it("scopes a redirect handoff to the client and exact handle, expires it, and consumes it once", () => {
  const client = harness().client, otherClient = harness().client;
  const clock = vi.spyOn(Date, "now").mockReturnValue(1000);
  try {
    const state = profileRedirectState(client, account, "mike-milas");
    expect(readProfileRedirect(client, "mike-milas", state)?.account).toBe(account);
    expect(readProfileRedirect(otherClient, "mike-milas", state)).toBeUndefined();
    expect(readProfileRedirect(client, "another-handle", state)).toBeUndefined();
    consumeProfileRedirect(client, state);
    expect(readProfileRedirect(client, "mike-milas", state)).toBeUndefined();
    const expired = profileRedirectState(client, account, "mike-milas");
    clock.mockReturnValue(11_000);
    expect(readProfileRedirect(client, "mike-milas", expired)).toBeUndefined();
    expect(profileRedirectState(client, account, "mike-milas", 1000)).toBeUndefined();
  } finally { clock.mockRestore(); }
});
