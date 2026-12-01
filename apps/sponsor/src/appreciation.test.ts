import { afterEach, expect, it, vi } from "vitest";
import { appreciationPurchaseOperations, decode, encode, fromBase64url, ProtocolClient, Signer, SponsorClient, verifySponsorDiscovery } from "@osp/sdk";
import { ABIS } from "@osp/proto";
import { createServer } from "./server.js";
import { fakeProvider, fixtureDeployment, injectFetch, testConfig } from "./__tests__/helpers.js";
const deployment = { ...fixtureDeployment(), economy: "token-free" as const, appreciation: true };
const alice = Signer.fromSeed("appreciation alice"), sponsor = Signer.fromSeed("appreciation sponsor"), native = Signer.fromSeed("appreciation native").getAddress();
let app: Awaited<ReturnType<typeof createServer>> | undefined;
afterEach(async () => { await app?.close(); app = undefined; });
it("sponsors bounded purchases, redemptions and paired reactions without admitting arbitrary approvals", async () => {
  const provider = fakeProvider({ onRead: () => encode("token.get_appreciation_config_result", { value: { version: 1, identity: deployment.contracts.identity.address, publications: deployment.contracts.publications.address, native_token: native, supply: "0" } }) });
  provider.invokeGetContractAddress = vi.fn(async () => ({ value: { address: native } })) as never;
  app = await createServer({ config: testConfig(), deployment, signer: sponsor, provider });
  await app.sponsorService.initializeWallet();
  const remote = new SponsorClient({ endpoint: "https://sponsor.test", fetch: injectFetch(app) });
  const client = new ProtocolClient({ deployment, rpc: provider, sponsors: [remote] });
  expect(verifySponsorDiscovery(await remote.discover()).valid).toBe(true);
  const purchase = await appreciationPurchaseOperations(client, alice.getAddress(), alice.getAddress(), "100000000");
  expect((await client.submit({ operations: purchase, signer: alice, selfPayFallback: false })).sponsored).toBe(true);
  const redemption = await client.ops.token.redeem_appreciation({ account: alice.getAddress(), to: alice.getAddress(), value: "25000000", nonce: new Uint8Array(16) });
  expect((await client.submit({ operations: [redemption], signer: alice, selfPayFallback: false })).sponsored).toBe(true);
  const post_id = new Uint8Array(32), reaction = await client.ops.publications.react({ actor: alice.getAddress(), post_id, reaction: 1 });
  const tip = await client.ops.token.tip_reaction({ account: alice.getAddress(), post_id, reaction: 1, value: "25000000", nonce: new Uint8Array(16) });
  expect((await client.submit({ operations: [reaction, tip], signer: alice, selfPayFallback: false })).sponsored).toBe(true);
  const sent = provider.sent.length;
  await expect(client.submit({ operations: [purchase[0]!], signer: alice, selfPayFallback: false })).rejects.toThrow();
  expect(provider.sent).toHaveLength(sent);
  expect(app.sponsorService.allowlist?.describe()).not.toContain("token.init_appreciation");
  expect(app.sponsorService.allowlist?.describe()).not.toContain("token.grant_test_tokens");
});

it("charges a purchase's social account under the production Mana policy, including a recovered owner", async () => {
  const account = Signer.fromSeed("appreciation recovered profile").getAddress();
  let currentOwner = alice.getAddress();
  const now = Date.now();
  const provider = fakeProvider({ rc: { [sponsor.getAddress()]: "1000000000000" }, onRead: op => {
    if (op.entry_point === ABIS.identity.methods.get_identity!.entry_point) {
      const args = decode<{ account: string }>("identity.get_identity_arguments", fromBase64url(op.args!));
      return encode("identity.get_identity_result", args.account === account ? { value: { account, owner: currentOwner } } : {});
    }
    if (op.entry_point === ABIS.token.methods.get_appreciation_config!.entry_point)
      return encode("token.get_appreciation_config_result", { value: { version: 1, identity: deployment.contracts.identity.address, publications: deployment.contracts.publications.address, native_token: native } });
    return undefined;
  } });
  provider.invokeGetContractAddress = vi.fn(async () => ({ value: { address: native } })) as never;
  provider.getHeadInfo = async () => ({ head_block_time: String(now), head_topology: { id: "head", height: "100", previous: "previous" }, head_state_merkle_root: "root", last_irreversible_block: "90" });
  app = await createServer({ config: testConfig({ dailyManaRc: "5000000000", dailyOps: Number.MAX_SAFE_INTEGER, autoSettleRewards: false }), deployment, signer: sponsor, provider, now: () => now });
  await app.sponsorService.initializeWallet();
  const remote = new SponsorClient({ endpoint: "https://sponsor.test", fetch: injectFetch(app) });
  const client = new ProtocolClient({ deployment, rpc: provider, sponsors: [remote] });
  const purchase = await appreciationPurchaseOperations(client, account, alice.getAddress(), "100000000");
  expect((await client.submit({ operations: purchase, signer: alice, selfPayFallback: false })).sponsored).toBe(true);
  expect(app.sponsorService.mana!.allowance(account, now).reservedRc).toBe("600000000");
  expect(app.sponsorService.mana!.allowance(alice.getAddress(), now).reservedRc).toBe("0");
  const sent = provider.sent.length;
  await expect(client.submit({ operations: [purchase[0]!], signer: alice, selfPayFallback: false })).rejects.toThrow();
  currentOwner = sponsor.getAddress();
  await expect(client.submit({ operations: purchase, signer: alice, selfPayFallback: false })).rejects.toThrow();
  expect(provider.sent).toHaveLength(sent);
});
