import { afterEach, expect, it } from "vitest";
import { Contract, Transaction } from "koilib";
import { ABIS, identityAbi } from "@osp/proto";
import { Signer, SponsorClient, ProtocolClient, CHAT_GROUPS_ABI, chatCommandDigest, chatLedgerState, encode, encodeChatCommand, signChatCommand, newChatGroup, toBase64url, type TransactionJson } from "@osp/sdk";
import { createServer } from "./server.js";
import { loadConfig } from "./config.js";
import { fakeProvider, fixtureDeployment, injectFetch, nonceValue, testConfig } from "./__tests__/helpers.js";
import { KoinosChatLedger, type AdminJob } from "../../chat/src/ledger.js";

const owner = Signer.fromSeed("chat-owner"), payer = Signer.fromSeed("existing-mana-sponsor"), relay = Signer.fromSeed("unfunded-chat-relay"), attacker = Signer.fromSeed("other-relay");
const contract = Signer.fromSeed("chat-groups-contract").getAddress();
const apps: Awaited<ReturnType<typeof createServer>>[] = [];
afterEach(async () => { for (const app of apps.splice(0)) await app.close(); });

async function fixture(enabled = true, paid = false) {
  const deployment = { ...fixtureDeployment(), economy: "token-free" as const, memberships: paid }, now = Date.now();
  let currentOwner = owner.getAddress();
  const provider = fakeProvider({ rc: { [payer.getAddress()]: "100000000000", [relay.getAddress()]: "0" }, onRead: op => {
    if (op.entry_point === ABIS.identity.methods.get_identity!.entry_point) return encode("identity.get_identity_result", { value: { account: owner.getAddress(), owner: currentOwner } });
    if (op.entry_point === ABIS.token.methods.get_membership!.entry_point) return encode("token.get_membership_result", { timestamp: String(now), values: [{quote:{account:owner.getAddress(),contract_id:deployment.contracts.token.address,version:1,tier:1},periods:[String(now-1000),String(now+86400000)]}] });
    return undefined;
  } });
  provider.getHeadInfo = async () => ({ head_block_time: String(now), head_topology: { id: "head", height: "100", previous: "previous" }, head_state_merkle_root: "root", last_irreversible_block: "90" });
  const app = await createServer({ deployment, signer: payer, provider, now: () => now, config: testConfig({ dailyManaRc: "400000000", maxRcPerOp: "200000000", autoSettleRewards: false, ...(enabled && { chatGroups: { contract, relay: relay.getAddress() } }) }) });
  apps.push(app);
  const sponsor = new SponsorClient({ endpoint: "https://sponsor.test", expectedChainId: deployment.chainId, fetch: injectFetch(app) });
  const group = newChatGroup(owner.getAddress(), "Builders", []);
  const statement = await encodeChatCommand(deployment.chainId, contract, owner.getAddress(), group, now + 60_000);
  const signature = await signChatCommand(statement, owner);
  const groups = new Contract({ id: contract, abi: CHAT_GROUPS_ABI as never });
  const operation = (await groups.functions.apply!({ statement: toBase64url(statement), signature }, { onlyOperation: true })).operation!;
  return { app, service: app.sponsorService, deployment, now, provider, sponsor, groups, group, statement, signature, operation, rotate: () => { currentOwner = attacker.getAddress(); } };
}

it("uses the existing pool with an unfunded relay and shares the member's ordinary daily allowance", async () => {
  const f = await fixture();
  const signed = await relay.signTransaction(await f.sponsor.prepare(relay.getAddress(), [f.operation]));
  const result = await f.sponsor.sponsor(signed);
  expect(result.transaction.header).toMatchObject({ payer: payer.getAddress(), payee: relay.getAddress() });
  expect(await Signer.recoverAddresses(result.transaction)).toEqual(expect.arrayContaining([payer.getAddress(), relay.getAddress()]));
  expect(f.service.mana!.allowance(owner.getAddress(), f.now).remainingRc).toBe("200000000");
  expect(f.service.mana!.allowance(relay.getAddress(), f.now).remainingRc).toBe("400000000");
  await expect(f.sponsor.sponsor(signed)).rejects.toThrow(/already submitted/);
  expect(f.service.mana!.allowance(owner.getAddress(), f.now).reservedRc).toBe("200000000");
  const client = new ProtocolClient({ deployment: f.deployment, rpc: f.provider });
  const ordinary = await client.ops.relationships.follow({ follower: owner.getAddress(), target: attacker.getAddress() });
  await f.service.sponsor(await client.sign(await client.prepare([ordinary], { payer: payer.getAddress(), payee: owner.getAddress(), rcLimit: "200000000" }), owner));
  expect(f.service.mana!.allowance(owner.getAddress(), f.now).remainingRc).toBe("0");
  const another = { ...await f.sponsor.prepare(relay.getAddress(), [f.operation]), header: { ...signed.header, nonce: nonceValue(2) }, id: undefined };
  // Re-prepare with a distinct nonce so this checks the daily limit, not a duplicate ID.
  await Transaction.prepareTransaction(another); await relay.signTransaction(another);
  await expect(f.sponsor.sponsor(another)).rejects.toThrow(/allowance exhausted/);
  expect(f.provider.sent).toHaveLength(2);
});

it("checks the group member's paid term instead of the relay wallet for daily sponsorship",async()=>{
  const f=await fixture(true,true);
  for(let i=1;i<=3;i++){
    const tx=await f.sponsor.prepare(relay.getAddress(),[f.operation]);
    tx.header!.nonce=nonceValue(i);delete tx.id;
    await Transaction.prepareTransaction(tx);await relay.signTransaction(tx);
    await f.sponsor.sponsor(tx);
  }
  expect(f.provider.sent).toHaveLength(3);
  expect(f.service.mana!.allowance(owner.getAddress(),f.now).reservedRc).toBe("600000000");
});

it("does not sponsor group operations until explicitly configured and refuses other relay keys", async () => {
  const disabled = await fixture(false);
  await expect(disabled.sponsor.prepare(relay.getAddress(), [disabled.operation])).rejects.toThrow(/not sponsored/);
  const f = await fixture();
  await expect(f.sponsor.prepare(attacker.getAddress(), [f.operation])).rejects.toThrow(/configured relay/);
  await expect(f.sponsor.prepare(relay.getAddress(), [f.operation, f.operation])).rejects.toThrow(/one group update/);
  expect(f.provider.sent).toHaveLength(0);
});

it("rejects tampering, expired commands, wrong domains and previous owners without spending Mana", async () => {
  const f = await fixture();
  for (const [chain, address, expires] of [[f.deployment.chainId, contract, f.now - 1], [toBase64url(new Uint8Array(32).fill(1)), contract, f.now + 60_000], [f.deployment.chainId, attacker.getAddress(), f.now + 60_000]] as const) {
    const statement = await encodeChatCommand(chain, address, owner.getAddress(), f.group, expires);
    const op = (await f.groups.functions.apply!({ statement: toBase64url(statement), signature: await signChatCommand(statement, owner) }, { onlyOperation: true })).operation!;
    await expect(f.sponsor.prepare(relay.getAddress(), [op])).rejects.toThrow(/invalid|expired|network/);
  }
  const op = (await f.groups.functions.apply!({ statement: toBase64url(f.statement), signature: await signChatCommand(f.statement, attacker) }, { onlyOperation: true })).operation!;
  await expect(f.sponsor.prepare(relay.getAddress(), [op])).rejects.toThrow(/current owner/);
  f.rotate(); await expect(f.sponsor.prepare(relay.getAddress(), [f.operation])).rejects.toThrow(/current owner/);
  expect(f.service.mana!.allowance(owner.getAddress(), f.now).reservedRc).toBe("0");
  expect(f.provider.sent).toHaveLength(0);
});

it("the real chat ledger completes through the sponsor API with zero relay Mana and checkpoints both signatures", async () => {
  const f = await fixture();
  const ledger = new KoinosChatLedger(f.deployment.chainId, contract, ["https://unused.test"], f.deployment.contracts.identity.address, identityAbi, relay.getPrivateKey("wif"), "https://sponsor.test");
  Object.defineProperty(ledger, "sponsor", { value: f.sponsor });
  ledger.provider.getAccountRc = async () => { throw Error("Must not request relay Mana"); };
  ledger.provider.getHeadInfo = async () => ({ last_irreversible_block: "100" } as any);
  ledger.record = async () => f.provider.sent.length ? { revision: 1, state: chatLedgerState(f.group), command_hash: toBase64url(chatCommandDigest(f.statement)), block: "99" } : undefined;
  const job: AdminJob = { actor: owner.getAddress(), group: f.group, statement: toBase64url(f.statement), signature: f.signature, createdAt: f.now };
  const saved: TransactionJson[] = [];
  await ledger.apply(job, (_id, tx) => { saved.push(structuredClone(tx!)); });
  expect(saved.map(tx => tx.signatures!.length)).toEqual([1, 2]);
  expect(f.provider.sent).toHaveLength(1);
  expect(ledger.funding).toBe("shared-sponsor");
  expect(f.service.mana!.allowance(owner.getAddress(), f.now).reservedRc).toBe("200000000");
});

it("requires both public addresses to enable chat sponsorship", () => {
  expect(() => loadConfig({ OSP_CHAT_RELAY_ACCOUNT: relay.getAddress() })).toThrow(/both/);
  expect(loadConfig({ OSP_CHAT_GROUPS_CONTRACT: contract, OSP_CHAT_RELAY_ACCOUNT: relay.getAddress() }).chatGroups).toEqual({ contract, relay: relay.getAddress() });
});

it("preserves the admission countersignature through the existing shared sponsor",async()=>{
  const f=await fixture();
  const admissionSignature=await signChatCommand(f.statement,relay);
  const operation=(await f.groups.functions.apply!({statement:toBase64url(f.statement),signature:f.signature,admission_signature:admissionSignature},{onlyOperation:true})).operation!;
  const signed=await relay.signTransaction(await f.sponsor.prepare(relay.getAddress(),[operation]));
  const result=await f.sponsor.sponsor(signed);
  expect(result.transaction.operations![0]).toEqual(operation);
  expect(result.transaction.header!.payer).toBe(payer.getAddress());
  expect(f.provider.sent).toHaveLength(1);
});

it("resumes the saved relay transaction after an interrupted sponsor request without a new nonce or duplicate charge", async () => {
  const f = await fixture();
  const ledger = new KoinosChatLedger(f.deployment.chainId, contract, ["https://unused.test"], f.deployment.contracts.identity.address, identityAbi, relay.getPrivateKey("wif"), "https://sponsor.test");
  Object.defineProperty(ledger, "sponsor", { value: f.sponsor });
  ledger.provider.getAccountRc = async () => { throw Error("Must not request relay Mana"); };
  ledger.provider.getHeadInfo = async () => ({ last_irreversible_block: "100" } as any);
  ledger.record = async () => f.provider.sent.length ? { revision: 1, state: chatLedgerState(f.group), command_hash: toBase64url(chatCommandDigest(f.statement)), block: "99" } : undefined;
  const job: AdminJob = { actor: owner.getAddress(), group: f.group, statement: toBase64url(f.statement), signature: f.signature, createdAt: f.now };
  const checkpoint = (id: string, tx?: TransactionJson) => { job.txId = id; job.transaction = structuredClone(tx); };
  const submit = f.sponsor.sponsor.bind(f.sponsor);
  f.sponsor.sponsor = async () => { throw Error("connection interrupted"); };
  await expect(ledger.apply(job, checkpoint)).rejects.toThrow(/connection interrupted/);
  const savedId = job.txId;
  expect(job.transaction!.signatures).toHaveLength(1);
  expect(f.provider.sent).toHaveLength(0);
  expect(f.service.mana!.allowance(owner.getAddress(), f.now).reservedRc).toBe("0");
  f.sponsor.prepare = async () => { throw Error("Retry must use the saved transaction"); };
  f.sponsor.sponsor = submit;
  await ledger.apply(job, checkpoint);
  expect(job.txId).toBe(savedId);
  expect(job.transaction!.signatures).toHaveLength(2);
  expect(f.provider.sent).toHaveLength(1);
  await ledger.apply(job, checkpoint);
  expect(f.provider.sent).toHaveLength(1);
  expect(f.service.mana!.allowance(owner.getAddress(), f.now).reservedRc).toBe("200000000");
});
