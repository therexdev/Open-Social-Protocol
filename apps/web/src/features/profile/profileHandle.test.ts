import { expect, it, vi } from "vitest";
import { ProtocolClient, Signer, addressToBytes, concat, encode, NICKNAME_ENTRIES, NICKNAMES_CHAIN_ID } from "@osp/sdk";
import { ABIS } from "@osp/proto";
import { fakeProvider, fixtureDeployment } from "../../testing/fixtures";
import { buildProfileDocument } from "../../api/profiles";
import { profilePath, resolveHandleProfile } from "./profileHandle";

const account = Signer.fromSeed("url-account").getAddress(), other = Signer.fromSeed("url-other").getAddress();
function harness(selected = "mike-milas", owner = account, address = account) {
  const provider = fakeProvider({ chainId: NICKNAMES_CHAIN_ID, onRead: op => {
    if (op.entry_point === NICKNAME_ENTRIES.owner) return concat(Uint8Array.of(10, 25), addressToBytes(owner));
    if (op.entry_point === NICKNAME_ENTRIES.address) return concat(Uint8Array.of(10, 25), addressToBytes(address));
    if (op.entry_point === ABIS.identity.methods.get_identity!.entry_point) return encode("identity.get_identity_result", {
      value: { account, owner: account, profile_uri: buildProfileDocument({ display_name: "Mike", handle: selected }).uri },
    });
    throw Error("unexpected read");
  } });
  return { client: new ProtocolClient({ deployment: { ...fixtureDeployment(), network: "mainnet", chainId: NICKNAMES_CHAIN_ID }, rpc: provider }), provider };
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
