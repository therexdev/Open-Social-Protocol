/** Real Publications + Claims WASM in one mock transaction, with nested calls.
 * Only the existing identity/relationship lookups are fixtures. */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { Contract, Signer, utils } from "koilib";
import { ABIS, claimsAbi } from "@osp/proto";
import { AUDIENCE, decode, gameLedgerJson, contentHash, contentReference, contentReferenceUri, encryptContent, encode, postId, utf8, toBase64url, fromBase64url, GAME_DAY } from "@osp/sdk";
const require = createRequire(import.meta.url), { MockVM } = require("@koinos/mock-vm"), { KoinosError } = require("@koinos/mock-vm/src/errors.js"), meta = require("@koinos/mock-vm/src/constants.js"), { koinos } = require("@koinos/proto-js");
const vm = new MockVM(true); require("../packages/contracts/scripts/mock-vm-storage.cjs").fixMockStorageOrdering(vm);
const pubOwner = Signer.fromSeed("game-integration-publications"), gameOwner = Signer.fromSeed("game-integration-claims"), alice = Signer.fromSeed("game-integration-alice"), bob = Signer.fromSeed("game-integration-bob"), identity = Signer.fromSeed("game-integration-identity").getAddress(), relationships = Signer.fromSeed("game-integration-relationships").getAddress();
const pub = new Contract({ id: pubOwner.getAddress(), abi: ABIS.publications as never }), game = new Contract({ id: gameOwner.getAddress(), abi: claimsAbi as never });
const modules = new Map([[pub.getId(), new WebAssembly.Module(readFileSync(process.env.PUBLICATIONS_WASM_PATH || "packages/contracts/build/release/publications.wasm"))], [game.getId(), new WebAssembly.Module(readFileSync(process.env.CLAIMS_WASM_PATH || "packages/contracts/build/release/claims.wasm"))]]);
const chain = toBase64url(new Uint8Array(34).fill(5)), t0 = 1800000000000, day = GAME_DAY;
let now = t0, actor = alice.getAddress(), nested = 0;
const put = (key: Uint8Array, value: Uint8Array) => vm.db.putObject(meta.METADATA_SPACE, key, value);
const get = (key: Uint8Array) => vm.db.getObject(meta.METADATA_SPACE, key)?.value;
const contextKeys = [meta.CONTRACT_ID_KEY, meta.ENTRY_POINT_KEY, meta.CONTRACT_ARGUMENTS_KEY, meta.CONTRACT_RESULT_KEY, meta.CALLER_KEY];
function execute(address: string, entryPoint: number, bytes: Uint8Array, caller = ""): Uint8Array {
  const saved = contextKeys.map(key => get(key));
  put(meta.CONTRACT_ID_KEY, utils.decodeBase58(address)); put(meta.ENTRY_POINT_KEY, koinos.chain.value_type.encode({ int32_value: entryPoint }).finish()); put(meta.CONTRACT_ARGUMENTS_KEY, bytes);
  put(meta.CALLER_KEY, koinos.chain.caller_data.encode({ caller: caller ? utils.decodeBase58(caller) : new Uint8Array(), caller_privilege: 0 }).finish()); vm.db.removeObject(meta.METADATA_SPACE, meta.CONTRACT_RESULT_KEY);
  let instance: WebAssembly.Instance;
  instance = new WebAssembly.Instance(modules.get(address)!, { env: { invoke_system_call: (sid: number, retPtr: number, retLen: number, argPtr: number, argLen: number, retBytes: number) => {
    if (sid !== koinos.chain.system_call_id.call) return vm.invokeSystemCall(sid, retPtr, retLen, argPtr, argLen, retBytes);
    const memory = instance.exports.memory as WebAssembly.Memory, buffer = new Uint8Array(memory.buffer, argPtr, argLen), input = koinos.chain.call_arguments.decode(buffer), target = utils.encodeBase58(input.contract_id);
    let result: Uint8Array;
    if (modules.has(target)) { nested++; result = execute(target, input.entry_point, input.args, address); vm.setInstance(instance); }
    else if (target === identity) { const request = decode<any>("identity.resolve_actor_arguments", input.args); result = encode("identity.resolve_actor_result", { ok: true, signer: request.account, epoch: 1 }); }
    else if (target === relationships) result = encode("relationships.is_blocked_result", { blocked: false });
    else throw Error(`Unexpected cross-contract call to ${target}`);
    const output = koinos.chain.call_result.encode({ value: result }).finish(); assert(output.length <= retLen); new Uint8Array(memory.buffer, retPtr, output.length).set(output); new Uint32Array(memory.buffer, retBytes, 1)[0] = output.length; return 0;
  } } });
  vm.setInstance(instance);
  try { (instance.exports._start as () => void)(); throw Error("Expected System.exit"); } catch (e) { if (!(e instanceof KoinosError) || (e as any).code !== 0) throw e; }
  const result = get(meta.CONTRACT_RESULT_KEY) ?? new Uint8Array();
  contextKeys.forEach((key, i) => { if (saved[i]) put(key, saved[i]); else vm.db.removeObject(meta.METADATA_SPACE, key); });
  return result;
}
async function call(contract: Contract, method: string, args: any = {}, signer = alice.getAddress()): Promise<any> {
  actor = signer;
  put(meta.CHAIN_ID_KEY, fromBase64url(chain));
  put(meta.HEAD_INFO_KEY, koinos.chain.head_info.encode({ head_block_time: String(now), last_irreversible_block: "100", head_topology: { height: "100" } }).finish());
  put(meta.AUTHORITY_KEY, koinos.chain.list_type.encode({ values: [{ bytes_value: utils.decodeBase58(signer), int32_value: 0, bool_value: true }] }).finish());
  vm.db.commitTransaction();
  const operation = (await contract.encodeOperation({ name: method, args })).call_contract!;
  const result = execute(contract.getId(), operation.entry_point, fromBase64url(operation.args));
  const type = contract.abi!.methods![method]!.return!; return gameLedgerJson(decode(type, result));
}
await call(pub, "set_identity_contract", { address: identity }, pubOwner.getAddress());
await call(pub, "set_relationships_contract", { address: relationships }, pubOwner.getAddress());
await call(pub, "set_token_contract", { token_free: true }, pubOwner.getAddress());
await call(game, "set_publications", { address: pub.getId() }, gameOwner.getAddress());
await call(pub, "set_claims_contract", { address: game.getId() }, pubOwner.getAddress());
const snapshot = contentReferenceUri(contentReference(utf8('{"question":"My measurable prediction","options":["Agree","Disagree"]}')));
function publication(sequence: number, extra: any = {}) {
  const content = { version: 1, text: `Measurable prediction ${sequence}`, external_ref: "osp:claim:v1" }, envelope = encryptContent({ content, aad: { chainId: chain, author: alice.getAddress(), audience: AUDIENCE.EVERYONE, epoch: 0, versionNumber: 1 } }).bytes, hash = contentHash(envelope);
  const id = postId({ chainId: chain, author: alice.getAddress(), sequence: String(sequence), contentHash: hash });
  return { author: alice.getAddress(), sequence: String(sequence), post_id: toBase64url(id), envelope: toBase64url(envelope), content_hash: toBase64url(hash), audience: 0, poll: { question: snapshot, options: ["0", "1"], closes_at: String(t0 + 8 * day), forecast: { confirms_at: String(t0 + 15 * day), expires_at: String(t0 + 29 * day), voting_days: 0, rules_version: 2 } }, ...extra };
}
const first = publication(1); await call(pub, "publish", first);
const original = (await call(game, "get_claim", { post_id: first.post_id, viewer: alice.getAddress() }));
assert.equal(original.value.author, alice.getAddress()); assert.equal(original.answer.option, 0); assert.equal(original.value.agrees, 1);
assert.equal((await call(pub, "get_poll", { post_id: first.post_id })).value.counts[0], 1);
await call(pub, "answer_poll", { actor: bob.getAddress(), post_id: first.post_id, option: 1 }, bob.getAddress());
assert.equal((await call(game, "get_claim", { post_id: first.post_id, viewer: bob.getAddress() })).answer.option, 1);
assert.equal((await call(pub, "get_poll", { post_id: first.post_id })).value.counts[1], 1);
await assert.rejects(call(pub, "answer_poll", { actor: alice.getAddress(), post_id: first.post_id, option: 1 }), /new claim/);
assert.equal((await call(pub, "get_poll", { post_id: first.post_id })).value.counts[0], 1, "Rejected ledger callback rolls native poll state back");
const bad = publication(2); bad.poll.forecast.confirms_at = String(t0 + 7 * day);
await assert.rejects(call(pub, "publish", bad), /24 hours voting/);
assert.equal((await call(pub, "get_post", { post_id: bad.post_id })).value, undefined, "Failed registration rolls publication back");
assert.equal((await call(pub, "get_author_state", { author: alice.getAddress() })).value.next_sequence, "2", "Rejected registration does not consume the author's sequence");
const thirdPartyResolver = publication(2); (thirdPartyResolver.poll.forecast as any).resolver = bob.getAddress();
await assert.rejects(call(pub, "publish", thirdPartyResolver), /owner must confirm/);
assert.equal((await call(pub, "get_author_state", {author:alice.getAddress()})).value.next_sequence,"2");
const second = publication(2); await call(pub, "publish", second);
const result = publication(3, { poll: undefined, forecast_resolution: { post_id: first.post_id, outcome: 2, evidence_ref: snapshot } });
await assert.rejects(call(pub, "publish", result), /date has not arrived/);
assert.equal((await call(pub, "get_post", { post_id: result.post_id })).value, undefined, "Early resolution leaves no misleading public result post");
now = t0 + 15 * day; await call(pub, "publish", result);
assert.equal((await call(game, "get_claim", { post_id: first.post_id })).value.outcome, 2);
await call(pub, "set_lifecycle", { author: alice.getAddress(), post_id: first.post_id, version: first.content_hash, state: 2 });
assert.equal((await call(game, "get_claim", { post_id: first.post_id })).value.outcome, 2);
assert.equal((await call(game, "get_history", { post_id: first.post_id })).values.length, 2, "Moderation never removes the ledger record");
now=t0+29*day;
assert.equal((await call(game,"get_claim",{post_id:second.post_id})).value.outcome,4);
const late=publication(4,{poll:undefined,forecast_resolution:{post_id:second.post_id,outcome:1,evidence_ref:snapshot}});
await assert.rejects(call(pub,"publish",late),/Unconfirmed/);
assert.equal((await call(pub,"get_post",{post_id:late.post_id})).value,undefined,"Late confirmation leaves no result post");
// A configured Open Social admin publishes a correction through the same
// authenticated Publications relay; failures must leave no result post behind.
await call(game,"set_result_admin",{address:bob.getAddress()},gameOwner.getAddress());
assert.equal((await call(pub,"get_claims_contract")).admin_version,1);
const fix=publication(4,{poll:undefined,forecast_resolution:{post_id:first.post_id,outcome:1,evidence_ref:snapshot,admin_correction:true,expected_revision:"1",expected_outcome:2}});
await assert.rejects(call(pub,"publish",fix),/configured result admin/);
assert.equal((await call(pub,"get_post",{post_id:fix.post_id})).value,undefined);
// The fixture resolves actor from its signer; the publish author is that same account.
function adminPost(sequence:number,revision:string,outcome:number,previous:number){
 const envelope=encryptContent({content:{text:"Admin correction: the earlier outcome was wrong.",external_ref:"osp:claim-correction:v1"}}).bytes,hash=contentHash(envelope);
 return {author:bob.getAddress(),sequence:String(sequence),post_id:toBase64url(postId({chainId:chain,author:bob.getAddress(),sequence:String(sequence),contentHash:hash})),content_hash:toBase64url(hash),envelope:toBase64url(envelope),audience:0,forecast_resolution:{post_id:first.post_id,outcome,evidence_ref:snapshot,admin_correction:true,expected_revision:revision,expected_outcome:previous}};
}
const corrected=adminPost(1,"1",1,2);
await assert.rejects(call(pub,"publish",corrected,alice.getAddress()),/authoriz/i);
await call(pub,"publish",corrected,bob.getAddress());
let value=(await call(game,"get_claim",{post_id:first.post_id})).value;
assert.equal(value.outcome,1);assert.equal(value.resolver,bob.getAddress());assert.equal(value.admin_corrected,true);assert.equal(value.resolution_post,corrected.post_id);
assert((await call(pub,"get_post",{post_id:corrected.post_id})).value,"Correction and public explanation post commit together");
const stale=adminPost(2,"1",2,1);await assert.rejects(call(pub,"publish",stale,bob.getAddress()),/result changed/);
assert.equal((await call(pub,"get_post",{post_id:stale.post_id})).value,undefined,"Stale correction rolls publication back");
assert.equal((await call(pub,"get_author_state",{author:bob.getAddress()})).value.next_sequence,"2");
const neutral=adminPost(2,"2",4,1);await call(pub,"publish",neutral,bob.getAddress());
value=(await call(game,"get_claim",{post_id:first.post_id})).value;assert.equal(value.outcome,4);
const history=await call(game,"get_result_history",{post_id:first.post_id});
assert.equal(history.values.length,3);assert.equal(history.values[2].current.resolution_post,result.post_id);assert.equal(history.values[1].previous.outcome,2);
await call(game,"set_result_admin",{},gameOwner.getAddress());
await assert.rejects(call(pub,"publish",adminPost(3,"3",1,4),bob.getAddress()),/configured result admin/);
assert(nested >= 10);
console.log(`Publications + Claims release WASM: ${nested} real nested calls; atomic registration, free ballots, result/correction publication rollback, admin revocation and retained history passed.`);
