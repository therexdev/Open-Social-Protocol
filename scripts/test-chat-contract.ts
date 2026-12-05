/** Exercise the actual release WASM, including real owner signatures and rollback. */
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {readFileSync} from "node:fs";
import {Contract,Signer,utils} from "koilib";
import {CHAT_GROUPS_ABI,newChatGroup,newChatChannel,chatId,chatRule,encodeChatCommand,signChatCommand,toBase64url,fromBase64url,encode} from "@osp/sdk";
const require=createRequire(import.meta.url),{MockVM}=require("@koinos/mock-vm"),{KoinosError}=require("@koinos/mock-vm/src/errors.js"),meta=require("@koinos/mock-vm/src/constants.js"),{koinos}=require("@koinos/proto-js");
const vm=new MockVM(true);require("../packages/contracts/scripts/mock-vm-storage.cjs").fixMockStorageOrdering(vm);
const a=Signer.fromSeed("chat-wasm-alice"),b=Signer.fromSeed("chat-wasm-bob"),c=Signer.fromSeed("chat-wasm-carol"),owner=Signer.fromSeed("chat-wasm-contract"),identity=Signer.fromSeed("chat-wasm-identity").getAddress();
const chain=toBase64url(new Uint8Array(34).fill(7)),now=1800000000000,contract=new Contract({id:owner.getAddress(),abi:CHAT_GROUPS_ABI as never}),module=new WebAssembly.Module(readFileSync(process.env.CHAT_GROUPS_WASM_PATH || "packages/contracts/build/release/chat_groups.wasm"));
const put=(key:any,value:any)=>vm.db.putObject(meta.METADATA_SPACE,key,value);let checks=0;
async function call(method:string,args:any={},actor=a.getAddress(),authorized=[owner.getAddress()]):Promise<any>{
  const op=(await contract.encodeOperation({name:method,args})).call_contract!;
  put(meta.CONTRACT_ID_KEY,utils.decodeBase58(owner.getAddress()));put(meta.CHAIN_ID_KEY,fromBase64url(chain));
  put(meta.ENTRY_POINT_KEY,koinos.chain.value_type.encode({int32_value:op.entry_point}).finish());put(meta.CONTRACT_ARGUMENTS_KEY,fromBase64url(op.args));
  put(meta.HEAD_INFO_KEY,koinos.chain.head_info.encode({head_block_time:String(now),last_irreversible_block:"100",head_topology:{height:"100"}}).finish());
  put(meta.CALLER_KEY,koinos.chain.caller_data.encode({caller:new Uint8Array(),caller_privilege:0}).finish());
  put(meta.AUTHORITY_KEY,koinos.chain.list_type.encode({values:authorized.map(address=>({bytes_value:utils.decodeBase58(address),int32_value:0,bool_value:true}))}).finish());
  put(meta.CALL_CONTRACT_RESULTS_KEY,koinos.chain.list_type.encode({values:[{bytes_value:koinos.chain.exit_arguments.encode({code:0,res:{object:encode("identity.resolve_actor_result",{ok:true,signer:utils.decodeBase58(actor),reason:"",epoch:1})}}).finish()}]}).finish());
  vm.db.removeObject(meta.METADATA_SPACE,meta.CONTRACT_RESULT_KEY);vm.db.commitTransaction();
  let ready=false;const instance=new WebAssembly.Instance(module,{env:{invoke_system_call:(...args:number[])=>{assert(ready,"No host calls during instantiation");return vm.invokeSystemCall(...args);}}});vm.setInstance(instance);ready=true;
  try{(instance.exports._start as ()=>void)();assert.fail("Expected System.exit");}catch(e){if(!(e instanceof KoinosError)||(e as any).code!==0)throw e;}
  const result=vm.db.getObject(meta.METADATA_SPACE,meta.CONTRACT_RESULT_KEY)?.value??new Uint8Array();checks++;return contract.serializer!.deserialize(result,contract.abi!.methods![method]!.return!);
}
const group=newChatGroup(a.getAddress(),"Chat",[b.getAddress(),c.getAddress()]);
async function apply(g:any,signer=a,overrides:any={}){const bytes=await encodeChatCommand(chain,owner.getAddress(),signer.getAddress(),g,now+600000);return call("apply",{statement:toBase64url(bytes),signature:await signChatCommand(bytes,signer),...overrides},signer.getAddress(),[]);}
await assert.rejects(call("set_identity_contract",{address:identity},a.getAddress(),[]));
await call("set_identity_contract",{address:identity});assert.equal((await call("get_status")).version,2);
const first=await apply(group);assert.equal(first.value.revision,1);assert.equal(first.value.block,"101");
assert.equal((await apply(group)).value.revision,1,"same signed operation is idempotent");
group.revision=1;const noPower=structuredClone(group);noPower.name="Forged";await assert.rejects(apply(noPower,b),/owner permission required/);
await assert.rejects(apply({...group,revision:0,name:"Stale change"}),/group changed/);
const expired=await encodeChatCommand(chain,owner.getAddress(),a.getAddress(),group,now-1);await assert.rejects(call("apply",{statement:toBase64url(expired),signature:await signChatCommand(expired,a)}),/expired/);
const bytes=await encodeChatCommand(chain,owner.getAddress(),a.getAddress(),group,now+600000);await assert.rejects(call("apply",{statement:toBase64url(bytes),signature:await signChatCommand(bytes,b)}),/invalid actor signature/);
const tag={id:chatId(),name:"These Guys",color:"#087c6c"};group.tags.push(tag);group.members[1]!.tags=[tag.id];group.channels[0]!.permissions.manage={...chatRule(),tags:[tag.id]};
assert.equal((await apply(group)).value.revision,2);group.revision=2;
group.channels[0]!.name="Anything we want";assert.equal((await apply(group,b)).value.revision,3);group.revision=3;
const takeover=structuredClone(group);takeover.owner=b.getAddress();await assert.rejects(apply(takeover,b),/owner permission required/);
const escalate=structuredClone(group);escalate.members[2]!.tags=[tag.id];await assert.rejects(apply(escalate,b),/owner manages membership/);
const extra=structuredClone(group);extra.channels.push(newChatChannel(b.getAddress(),"Another"));await assert.rejects(apply(extra,b),/cannot create channels/);
group.createChannels={...chatRule(),tags:[tag.id]};await apply(group);group.revision=4;
group.channels.push(newChatChannel(b.getAddress(),"Research"));await apply(group,b);group.revision=5;
const leave={...group,members:group.members.filter(m=>m.account!==b.getAddress())};await apply(leave,b);leave.revision=6;
await assert.rejects(apply({...leave,name:"Outside"},b),/joining is not enabled/);
const record=await call("get_group",{id:group.id});assert.equal(record.value.revision,6);assert.equal(record.value.state.members.length,2);assert.equal(record.value.state.channels.length,2);
// Upgrade-compatible records without admission_authority remain closed to outsiders.
const relay=Signer.fromSeed("admission-relay"),d=Signer.fromSeed("applicant");
(leave as any).admissionAuthority=relay.getAddress();await apply(leave);leave.revision=7;
const joiner={...leave,members:[...leave.members,{account:d.getAddress(),tags:[]}]};
async function admit(next:any,countersigner=relay){const bytes=await encodeChatCommand(chain,owner.getAddress(),d.getAddress(),next,now+600000);return apply(next,d,{admission_signature:await signChatCommand(bytes,countersigner)});}
await assert.rejects(apply(joiner,d),/admission signature required/);
await assert.rejects(admit(joiner,a),/invalid admission signature/);
for(const change of [
 (g:any)=>{g.owner=d.getAddress();},(g:any)=>{g.members.at(-1).tags=[tag.id];},
 (g:any)=>{g.channels[0].name="Stolen room";},(g:any)=>{g.name="Renamed by applicant";},
 (g:any)=>{g.admissionAuthority=d.getAddress();},(g:any)=>{g.members.shift();},
 (g:any)=>{g.members.push({account:b.getAddress(),tags:[]});},(g:any)=>{g.closed=true;}
]){const modified=structuredClone(joiner);change(modified);await assert.rejects(admit(modified));}
assert.equal((await admit(joiner)).value.revision,8);assert.equal((await admit(joiner)).value.revision,8,"admission replay cannot add another member");
const joined=(await call("get_group",{id:group.id})).value;assert.deepEqual(joined.state.members.at(-1).tags,[]);assert.equal(joined.state.owner,a.getAddress());
console.log(`Chat release WASM: ${checks} successful calls; signature, expiry, revision, rollback, tags, delegated channels, escalation and self-leave checked.`);
