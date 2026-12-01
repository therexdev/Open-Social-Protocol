import { afterEach, expect, it } from "vitest";
import { ProtocolClient, Signer, NICKNAMES_CHAIN_ID, NICKNAMES_MAINNET, NICKNAME_ENTRIES, nicknameMintOperation,
  encodeProfile, profileHash, toBase64url, encode, type OperationJson } from "@osp/sdk";
import { ABIS } from "@osp/proto";
import { buildAllowlist, parseAllowlist } from "./policy.js";
import { validateOperations, type ValidationContext } from "./validate.js";
import { fakeProvider, fixtureDeployment, testConfig } from "./__tests__/helpers.js";
import { createServer } from "./server.js";

const signer = Signer.fromSeed("handle-account"), payer = Signer.fromSeed("handle-sponsor");
const account = signer.getAddress(), other = Signer.fromSeed("foreign-handle").getAddress();
const deployment = { ...fixtureDeployment(), network: "mainnet", chainId: NICKNAMES_CHAIN_ID };
const client = new ProtocolClient({ deployment, rpc: fakeProvider({ chainId: NICKNAMES_CHAIN_ID }) });
const context: ValidationContext = { contracts: client.contracts, sponsor: payer.getAddress(), chainId: NICKNAMES_CHAIN_ID,
  allowlist: buildAllowlist(deployment), limits: { maxBytesPerOp: 65536, maxOpsPerTx: 4, maxRcPerOp: "2500000000" } };
const profile = encodeProfile({ display_name: "Mike", handle: "mike-milas" });
const profileArgs = { account, profile_hash: profileHash(profile), profile_uri: `data:application/x-osp-profile;base64,${toBase64url(profile)}` };
async function write(register = false, to = account) {
  return register ? client.ops.identity.register({ ...profileArgs, account: to, encryption_key: new Uint8Array(32).fill(2), key_version: 1 })
    : client.ops.identity.update_profile({ ...profileArgs, account: to });
}
it("sponsors exactly one matching claim and profile write, including signup", async () => {
  for (const register of [true, false]) {
    const ops = [nicknameMintOperation(account, "mike-milas"), await write(register)];
    expect((await validateOperations(ops, account, context)).map(op => op.contract)).toEqual(["nicknames", "identity"]);
  }
});
it("rejects standalone, bulk and foreign-account claims", async () => {
  const claim = nicknameMintOperation(account, "mike-milas");
  for (const ops of [[claim], [claim, claim, await write()], [nicknameMintOperation(other, "mike-milas"), await write()],
    [claim, await write(false, other)], [claim, { call_contract: { contract_id: NICKNAMES_MAINNET, entry_point: NICKNAME_ENTRIES.owner, args: "" } }]]) {
    await expect(validateOperations(ops, account, context)).rejects.toThrow();
  }
});
it("does not sponsor registry transfers, approvals, administration or a different chain", () => {
  expect(parseAllowlist("nicknames:mint", deployment)).toHaveLength(1);
  expect(() => parseAllowlist("nicknames:transfer", deployment)).toThrow();
  expect(() => parseAllowlist("nicknames:mint", fixtureDeployment())).toThrow();
  expect(buildAllowlist(deployment).entries.filter(op => op.contract === "nicknames").map(op => op.method)).toEqual(["mint"]);
});

const apps: Awaited<ReturnType<typeof createServer>>[] = [];
afterEach(async () => { for (const app of apps.splice(0)) await app.close(); });
it("charges the signup account's Mana allowance for the complete atomic bundle", async () => {
  const now = Date.now();
  const provider = fakeProvider({ chainId: NICKNAMES_CHAIN_ID, rc: { [payer.getAddress()]: "1000000000000" }, onRead: op => {
    if (op.entry_point === ABIS.identity.methods.get_identity!.entry_point) return encode("identity.get_identity_result", {});
    return undefined;
  } });
  provider.getHeadInfo = async () => ({ head_block_time: String(now), head_topology: { id: "head", height: "100", previous: "previous" }, head_state_merkle_root: "root", last_irreversible_block: "90" });
  const app = await createServer({ deployment, signer: payer, provider, now: () => now,
    config: testConfig({ dailyManaRc: "5000000000", dailyOps: Number.MAX_SAFE_INTEGER, maxRcPerOp: "2500000000", autoSettleRewards: false }) });
  apps.push(app);
  const realClient = new ProtocolClient({ deployment, rpc: provider });
  const operations: OperationJson[] = [nicknameMintOperation(account, "mike-milas"), await write(true)];
  const transaction = await realClient.sign(await realClient.prepare(operations, { payer: payer.getAddress(), payee: account, rcLimit: "2500000000" }), signer);
  await app.sponsorService.sponsor(transaction);
  expect(provider.sent).toHaveLength(1);
  expect(provider.sent[0]!.transaction.operations).toEqual(operations);
  expect(app.sponsorService.mana!.allowance(account, now).reservedRc).toBe("2500000000");
});
