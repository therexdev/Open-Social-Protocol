import { test } from "node:test";
import assert from "node:assert/strict";
import { Signer, Transaction, type TransactionJson } from "koilib";
import { identityAbi } from "@osp/proto";
import { newChatGroup, encodeChatCommand, signChatCommand, toBase64url, chatCommandDigest, chatLedgerState } from "@osp/sdk";
import { KoinosChatLedger, type AdminJob } from "./ledger.js";

async function fixture() {
  const signer = new Signer({ privateKey: "1".padStart(64, "0") });
  const contract = new Signer({ privateKey: "2".padStart(64, "0") }).getAddress();
  const chain = toBase64url(new Uint8Array(32).fill(7));
  const ledger = new KoinosChatLedger(chain, contract, ["https://invalid.test"], contract, identityAbi, signer.getPrivateKey("wif"));
  const group = newChatGroup(signer.getAddress(), "Test group", []);
  const statement = await encodeChatCommand(chain, contract, signer.getAddress(), group, Date.now() + 60_000);
  const job: AdminJob = { actor: signer.getAddress(), group, statement: toBase64url(statement), signature: await signChatCommand(statement, signer), createdAt: Date.now() };
  let record: any;
  const sent: Array<{ transaction: TransactionJson; broadcast: boolean }> = [];
  ledger.record = async () => record;
  ledger.provider.getAccountRc = async () => "1000000";
  ledger.provider.getNextNonce = async () => "KAE=";
  ledger.provider.getHeadInfo = async () => ({ last_irreversible_block: "10" } as any);
  ledger.provider.sendTransaction = async (transaction, broadcast = true) => {
    sent.push({ transaction: structuredClone(transaction), broadcast });
    if (broadcast) record = { revision: 1, state: chatLedgerState(group), command_hash: toBase64url(chatCommandDigest(statement)), block: "1" };
    return { transaction, receipt: { id: transaction.id, rc_used: "10000", reverted: false } } as any;
  };
  return { ledger, job, sent };
}

test("an unfunded chat payer fails before signing, simulation, broadcast or checkpoint and recovers when funded", async () => {
  const f = await fixture(); let saved = 0;
  f.ledger.provider.getAccountRc = async () => "0";
  await assert.rejects(f.ledger.apply(f.job, () => { saved++; }), /dedicated payer.*KOIN/);
  assert.equal(f.sent.length, 0); assert.equal(saved, 0);
  f.ledger.provider.getAccountRc = async () => "1000000";
  await f.ledger.apply(f.job, () => { saved++; });
  assert.equal(saved, 1); assert.equal(f.sent.length, 2);
  assert.equal(f.sent[0]!.transaction.header!.rc_limit, "1000000");
  assert.equal(f.sent[1]!.transaction.header!.rc_limit, "21000");
  const tx = f.sent[1]!.transaction;
  assert.equal(tx.id, Transaction.computeTransactionId(tx.header!));
  assert.equal(tx.signatures?.length, 1);
});

test("a balance lost after simulation never broadcasts or saves an unusable zero-limit transaction", async () => {
  const f = await fixture(); let reads = 0;
  f.ledger.provider.getAccountRc = async () => ++reads === 1 ? "1000000" : "0";
  await assert.rejects(f.ledger.apply(f.job, () => assert.fail("must not checkpoint")), /Mana/);
  assert.equal(f.sent.length, 1); assert.equal(f.sent[0]!.broadcast, false);
});
