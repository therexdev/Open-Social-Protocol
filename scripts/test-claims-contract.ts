/** Runs the deployed-format WASM, not a reimplementation of the game rules. */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { Contract, Signer, utils } from "koilib";
import { claimsAbi } from "@osp/proto";
import { decode, encode, gameLedgerJson, contentReference, contentReferenceUri, utf8, toBase64url, fromBase64url, GAME_DAY } from "@osp/sdk";
const require = createRequire(import.meta.url), { MockVM } = require("@koinos/mock-vm"), { KoinosError } = require("@koinos/mock-vm/src/errors.js"), meta = require("@koinos/mock-vm/src/constants.js"), { koinos } = require("@koinos/proto-js");
const vm = new MockVM(true); require("../packages/contracts/scripts/mock-vm-storage.cjs").fixMockStorageOrdering(vm);
const owner = Signer.fromSeed("claims-test-contract"), pub = Signer.fromSeed("claims-test-publications").getAddress(), alice = Signer.fromSeed("claims-alice").getAddress(), bob = Signer.fromSeed("claims-bob").getAddress(), carol = Signer.fromSeed("claims-carol").getAddress();
const contract = new Contract({ id: owner.getAddress(), abi: claimsAbi as never }), module = new WebAssembly.Module(readFileSync(process.env.CLAIMS_WASM_PATH || "packages/contracts/build/release/claims.wasm"));
const t0 = 1800000000000, day = GAME_DAY, snapshot = contentReferenceUri(contentReference(utf8('{"question":"A measurable claim"}')));
let now = t0, checks = 0;
const put = (key: Uint8Array, value: Uint8Array) => vm.db.putObject(meta.METADATA_SPACE, key, value);
async function call(method: string, args: any = {}, caller = pub, authorized: string[] = []): Promise<any> {
  const operation = (await contract.encodeOperation({ name: method, args })).call_contract!;
  put(meta.CONTRACT_ID_KEY, utils.decodeBase58(owner.getAddress()));
  put(meta.ENTRY_POINT_KEY, koinos.chain.value_type.encode({ int32_value: operation.entry_point }).finish());
  put(meta.CONTRACT_ARGUMENTS_KEY, fromBase64url(operation.args));
  put(meta.HEAD_INFO_KEY, koinos.chain.head_info.encode({ head_block_time: String(now), last_irreversible_block: "100", head_topology: { height: "100" } }).finish());
  put(meta.CALLER_KEY, koinos.chain.caller_data.encode({ caller: caller ? utils.decodeBase58(caller) : new Uint8Array(), caller_privilege: 0 }).finish());
  put(meta.AUTHORITY_KEY, koinos.chain.list_type.encode({ values: authorized.map(a => ({ bytes_value: utils.decodeBase58(a), int32_value: 0, bool_value: true })) }).finish());
  vm.db.removeObject(meta.METADATA_SPACE, meta.CONTRACT_RESULT_KEY); vm.db.commitTransaction();
  let ready = false;
  const instance = new WebAssembly.Instance(module, { env: { invoke_system_call: (...args: number[]) => { assert(ready, "No system call during module instantiation"); return vm.invokeSystemCall(...args); } } });
  vm.setInstance(instance); ready = true;
  try { (instance.exports._start as () => void)(); assert.fail("Expected System.exit"); } catch (e) { if (!(e instanceof KoinosError) || (e as any).code !== 0) throw e; }
  checks++; const type = contract.abi!.methods![method]!.return!; return gameLedgerJson(decode(type, vm.db.getObject(meta.METADATA_SPACE, meta.CONTRACT_RESULT_KEY)?.value ?? new Uint8Array()));
}
const id = (n: number) => toBase64url(new Uint8Array(32).fill(n));
const create = (n: number, author = alice, days = 15, parent = "") => ({ post_id: id(n), author, content_hash: id(n + 100), snapshot_ref: snapshot, closes_at: String(t0 + Math.min(30, days - 7) * day), confirms_at: String(t0 + days * day), expires_at: String(t0 + (days + 14) * day), voting_days: 0, rules_version: 2, ...(parent && { parent_id: parent }) });
await assert.rejects(call("set_publications", { address: pub }), /authoriz/i);
await call("set_publications", { address: pub }, "", [owner.getAddress()]);
await assert.rejects(call("set_publications", { address: alice }, "", [owner.getAddress()]), /immutable/);
assert.equal((await call("get_status")).publications, pub);
await assert.rejects(call("register_claim", create(1), alice), /only Publications/);
await assert.rejects(call("register_claim", { ...create(1), voting_days: 14 }), /updated prediction rules/);
await assert.rejects(call("register_claim", { ...create(1), confirms_at: String(t0 + 8 * day - 1) }), /24 hours voting/);
await assert.rejects(call("register_claim", { ...create(1), snapshot_ref: "plain text on chain" }), /content-addressed/);
await assert.rejects(call("register_claim", create(2, bob, 15, id(99))), /referenced claim/);
await call("register_claim", create(1));
await assert.rejects(call("register_claim", create(1)), /already registered/);
await call("register_claim", create(2, bob, 90, id(1)));
assert.equal((await call("get_claim", { post_id: id(1), viewer: alice })).answer.option, 0);
assert.equal((await call("get_claim", { post_id: id(1), viewer: carol })).answer, undefined, "No ballot is distinct from Agree");
await assert.rejects(call("record_answer", { post_id: id(1), actor: alice, option: 1 }), /new claim/);
await call("record_answer", { post_id: id(1), actor: bob, option: 1 });
await assert.rejects(call("record_answer", { post_id: id(1), actor: bob, option: 1 }), /already selected/);
now++;
await call("record_answer", { post_id: id(1), actor: bob, option: 0 });
await assert.rejects(call("record_answer", { post_id: id(1), actor: bob, option: 2 }), /Agree or Disagree/);
let first = await call("get_claim", { post_id: id(1), viewer: bob });
assert.equal(first.value.agrees, 2); assert.equal(first.value.disagrees, 0); assert.equal(first.answer.first_option, 1); assert.equal(first.answer.changes, 1);
assert.equal((await call("get_history", { post_id: id(1) })).values.length, 3);
assert.equal((await call("list_claims", { parent_id: id(1) })).values[0].claim.post_id, id(2));
const page = await call("list_claims", { limit: 1 }); assert.equal(page.values.length, 1); assert.notEqual(page.next_cursor, "0"); assert.equal((await call("list_claims", { cursor: page.next_cursor, limit: 1 })).next_cursor, "0");
assert.equal((await call("list_calls", { account: bob })).values.length, 2);
assert.equal((await call("list_participants", { post_id: id(1) })).values.length, 2);
now = t0 + 8 * day - 1; await call("record_answer", { post_id: id(1), actor: carol, option: 1 });
now++; await assert.rejects(call("record_answer", { post_id: id(1), actor: bob, option: 1 }), /closed/);
const resolution = { post_id: id(1), actor: alice, outcome: 2, evidence_ref: snapshot, resolution_post: id(9) };
await assert.rejects(call("record_result", resolution), /date has not arrived/);
now = t0 + 15 * day;
await assert.rejects(call("record_result", { ...resolution, actor: bob }), /claim owner/);
await assert.rejects(call("record_result", { ...resolution, outcome: 0 }), /Right or Wrong/);
await call("record_result", resolution); await assert.rejects(call("record_result", resolution), /already resolved/);
first = await call("get_claim", { post_id: id(1) }); assert.equal(first.value.outcome, 2); assert.equal(first.value.resolved_block, "101");
now = t0 + 104 * day;
assert.equal((await call("get_claim", { post_id: id(2) })).value.outcome, 4, "Unconfirmed expiry needs no keeper transaction");
await assert.rejects(call("record_result", { ...resolution, post_id: id(2), actor: bob, outcome: 1 }), /Unconfirmed/);
await assert.rejects(call("record_result", { ...resolution, post_id: id(2), actor: carol, outcome: 3 }), /Unconfirmed/);
assert.equal((await call("get_history", { post_id: id(1) })).values.length, 4, "Expired/resolved records retain every answer");
// Exact lower and upper timing boundaries and owner-only registration.
now = t0;
await assert.rejects(call("register_claim", {...create(3), rules_version: 0}), /updated prediction rules/);
await assert.rejects(call("register_claim", {...create(3), resolver: bob}), /owner must confirm/);
await assert.rejects(call("register_claim", {...create(3), expires_at: String(t0+30*day)}), /fourteen days/);
await assert.rejects(call("register_claim", {...create(3), closes_at: String(t0+9*day)}), /automatic period/);
await assert.rejects(call("register_claim", {...create(3, alice, 8), closes_at: String(t0+day-1)}), /automatic period/);
await assert.rejects(call("register_claim", {...create(3, alice, 90), closes_at: String(t0+30*day+1)}), /automatic period/);
for (const [n, days, voting] of [[3,8,1],[4,37,30],[5,90,30]] as const) {
  await call("register_claim",create(n,alice,days));
  const c = (await call("get_claim",{post_id:id(n)})).value;
  assert.equal(c.closes_at,String(t0+voting*day)); assert.equal(c.rules_version,2);
}
// Browser-clock regression: mempool validation runs at chain time, which trails wall time.
now = t0;
const browserAhead = 12000;
await assert.rejects(call("register_claim", { ...create(6, alice, 90), closes_at: String(t0 + browserAhead + 30 * day) }), /automatic period/);
await call("register_claim", create(6, alice, 90));
now = t0 + 22 * day - 1;
await call("record_result",{...resolution,post_id:id(3),outcome:1});
now++;
assert.equal((await call("get_claim",{post_id:id(3)})).value.outcome,1,"A final-window confirmation remains resolved");
// Existing v1 storage bytes remain readable and retain their original expiry.
vm.db.putObject({system:false,zone:utils.decodeBase58(owner.getAddress()),id:2},fromBase64url(id(40)),encode("claims.claim_record",{
 post_id:fromBase64url(id(40)),author:utils.decodeBase58(alice),resolver:utils.decodeBase58(alice),created_at:String(t0),closes_at:String(t0+7*day),confirms_at:String(t0+14*day),expires_at:String(t0+44*day),agrees:1,voting_days:7,
}));
now=t0+30*day;
assert.equal((await call("get_claim",{post_id:id(40)})).value.outcome,0,"Legacy predictions keep their original deadlines");
now=t0+44*day;
assert.equal((await call("get_claim",{post_id:id(40)})).value.outcome,3,"Legacy expiry remains Invalid");
// Temporary administrator: owner appointment, append-only results and stale-write protection.
await assert.rejects(call("set_result_admin", {address:carol}, "", [carol]), /authoriz/i);
await call("set_result_admin", {address:carol}, "", [owner.getAddress()]);
assert.equal((await call("get_status")).admin_version,1);
assert.equal((await call("get_status")).result_admin,carol);
await call("set_publications", {address:pub}, "", [owner.getAddress()]);
assert.equal((await call("get_status")).result_admin,carol,"Reasserting the dependency preserves the admin");
const beforeCorrection=(await call("get_claim",{post_id:id(1)})).value;
const correction={post_id:id(1),actor:carol,outcome:1,evidence_ref:snapshot,resolution_post:id(80),expected_revision:"1",expected_outcome:2};
await assert.rejects(call("correct_result",correction,carol,[carol]),/only Publications/);
await assert.rejects(call("correct_result",{...correction,actor:alice}),/configured result admin/);
await assert.rejects(call("correct_result",{...correction,evidence_ref:""}),/public content-addressed/);
await assert.rejects(call("correct_result",{...correction,outcome:3}),/Right, Wrong or Unconfirmed/);
await assert.rejects(call("correct_result",{...correction,expected_revision:"0"}),/result changed/);
await assert.rejects(call("correct_result",{...correction,expected_outcome:1}),/result changed/);
await call("correct_result",correction);
const corrected=(await call("get_claim",{post_id:id(1)})).value;
assert.equal(corrected.outcome,1);assert.equal(corrected.result_revision,"2");assert.equal(corrected.admin_corrected,true);assert.equal(corrected.resolver,carol);
for(const key of ["author","content_hash","snapshot_ref","closes_at","confirms_at","expires_at","agrees","disagrees","history_count"])assert.deepEqual(corrected[key],beforeCorrection[key],`Correction preserves ${key}`);
await assert.rejects(call("correct_result",correction),/result changed/);
await assert.rejects(call("record_result",resolution),/already resolved/);
let changes=await call("get_result_history",{post_id:id(1),limit:1});
assert.equal(changes.values[0].previous.outcome,2);assert.equal(changes.values[0].previous.actor,alice);assert.equal(changes.values[0].previous.resolution_post,id(9));
assert.equal(changes.values[0].current.actor,carol);assert.equal(changes.values[0].current.evidence_ref,snapshot);assert.equal(changes.values[0].current.admin_correction,true);
assert.equal(changes.next_cursor,"1");
assert.equal((await call("get_result_history",{post_id:id(1),cursor:changes.next_cursor})).values[0].current.outcome,2,"Original owner result stays readable");
await call("set_result_admin",{},"",[owner.getAddress()]);
await assert.rejects(call("correct_result",{...correction,outcome:2,expected_revision:"2",expected_outcome:1}),/configured result admin/);
await call("set_result_admin",{address:bob},"",[owner.getAddress()]);
await assert.rejects(call("correct_result",{...correction,outcome:2,expected_revision:"2",expected_outcome:1}),/configured result admin/);
await call("correct_result",{...correction,actor:bob,outcome:2,expected_revision:"2",expected_outcome:1});
changes=await call("get_result_history",{post_id:id(1)});assert.equal(changes.values.length,3);assert.equal(changes.values[0].previous.actor,carol);
now=t0+104*day;
await call("correct_result",{...correction,actor:bob,post_id:id(2),expected_revision:"0",expected_outcome:4});
assert.equal((await call("get_result_history",{post_id:id(2)})).values[0].previous.outcome,4,"Expired state is preserved in history");
await call("correct_result",{...correction,actor:bob,post_id:id(40),outcome:4,expected_revision:"0",expected_outcome:3});
assert.equal((await call("get_claim",{post_id:id(40)})).value.outcome,4,"Legacy records can be neutralized without changing storage layout");
now=t0+89*day;
await assert.rejects(call("correct_result",{...correction,actor:bob,post_id:id(5),outcome:4,expected_revision:"0",expected_outcome:0}),/date has not arrived/);
now=t0+90*day;
await call("correct_result",{...correction,actor:bob,post_id:id(5),outcome:4,expected_revision:"0",expected_outcome:0});
assert.equal((await call("get_claim",{post_id:id(5)})).value.outcome,4);
// A result written by the pre-upgrade contract has no revision/history fields.
vm.db.putObject({system:false,zone:utils.decodeBase58(owner.getAddress()),id:2},fromBase64url(id(41)),encode("claims.claim_record",{
 post_id:fromBase64url(id(41)),author:utils.decodeBase58(alice),resolver:utils.decodeBase58(alice),created_at:String(t0),closes_at:String(t0+7*day),confirms_at:String(t0+14*day),expires_at:String(t0+28*day),agrees:1,rules_version:2,outcome:2,resolved_at:String(t0+15*day),resolved_block:"75",evidence_ref:snapshot,resolution_post:fromBase64url(id(42)),
}));
await call("correct_result",{...correction,actor:bob,post_id:id(41),outcome:1,expected_revision:"0",expected_outcome:2});
const migrated=(await call("get_result_history",{post_id:id(41)})).values[0];
assert.equal(migrated.previous.revision,"0");assert.equal(migrated.previous.actor,alice);assert.equal(migrated.previous.resolved_at,String(t0+15*day));assert.equal(migrated.previous.block,"75");assert.equal(migrated.previous.resolution_post,id(42));assert.equal(migrated.current.revision,"1");
console.log(`Claims release WASM: ${checks} successful calls; voting, owner confirmation, admin authorization/rotation/revocation, stale-write checks, immutable results history, legacy storage and expiry passed.`);
