import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {Signer} from "koilib";
import {createChatCrypto,signChat,chatId,chatRule,newChatGroup,newChatChannel,encodeChatCommand,signChatCommand,toBase64url,encryptChatEvent,decryptChatEvent,chatLedgerState,chatCommandDigest,fromBase64url,verifyChatRecipients} from "@osp/sdk";
import {createChatServer} from "./server.js";
const chain=toBase64url(new Uint8Array(32).fill(9)),signers=[1,2,3].map(n=>new Signer({privateKey:n.toString(16).padStart(64,"0")}));
async function fixture(){
  const path=mkdtempSync(join(tmpdir(),"osp-chat-test-"));const records=new Map<string,any>();
  const ledger={contractVersion:2,admissionAuthority:signers[2]!.getAddress(),signAdmission:async(bytes:Uint8Array)=>signChatCommand(bytes,signers[2]!),chainId:chain,contract:signers[2]!.getAddress(),registered:async()=>true,record:async(id:string)=>records.get(id),apply:async(job:any)=>{records.set(job.group.id,{revision:job.group.revision+1,state:chatLedgerState(job.group),command_hash:toBase64url(chatCommandDigest(fromBase64url(job.statement)))});}};
  const {app,store}=await createChatServer({db:join(path,"db.sqlite"),files:join(path,"files"),ledger,origins:["https://opensocial.online"],checkChain:false});
  await app.ready();
  async function login(signer:Signer){
    const crypto=await createChatCrypto(chain,signer,"Test browser"),challenge=(await app.inject({method:"POST",url:"/api/chat/v1/challenge",payload:{account:signer.getAddress()}})).json();
    const signature=await signChat(chain,"login",{nonce:challenge.nonce,device:crypto.device.id,expires:challenge.expires},signer);
    const session=await app.inject({method:"POST",url:"/api/chat/v1/session",payload:{nonce:challenge.nonce,device:crypto.device,signature}});assert.equal(session.statusCode,200,session.body);
    const headers={authorization:`Bearer ${session.json().token}`};
    async function api(url:string,payload?:any,method?:any){return app.inject({url:`/api/chat/v1${url}`,method:method??(payload?"POST":"GET"),headers,...(payload&&{payload})});}
    assert.equal((await api("/prekeys",{keys:crypto.prekeys})).statusCode,200);
    return {signer,crypto,api};
  }
  const alice=await login(signers[0]!),bob=await login(signers[1]!);
  return {app,store,ledger,records,alice,bob,login,close:async()=>{await app.close();rmSync(path,{recursive:true,force:true});}};
}
type Fixture=Awaited<ReturnType<typeof fixture>>;
test("the service can be installed before the contract upgrade without interrupting existing direct chats",async()=>{
  const f=await fixture();try{
    f.ledger.contractVersion=1;
    const health=(await f.app.inject({url:"/healthz"})).json();assert.equal(health.groupAdmissionSupport,1);assert.equal(health.groupDiscoveryVersion,undefined);
    assert.equal((await f.alice.api("/direct",{peer:f.bob.signer.getAddress()})).statusCode,200);
    assert.equal((await f.alice.api("/discover")).statusCode,503);
  }finally{await f.close();}
});
test("a block arriving during account verification prevents an unsolicited group addition",async()=>{
  const f=await fixture();let release!:()=>void,entered!:()=>void;const gate=new Promise<void>(r=>release=r),checking=new Promise<void>(r=>entered=r);
  f.ledger.registered=async()=>{entered();await gate;return true;};
  try{
    const g=newChatGroup(f.alice.signer.getAddress(),"Live",[]);seed(f,g);
    const next={...g,members:[...g.members,{account:f.bob.signer.getAddress(),tags:[]}]};
    const bytes=await encodeChatCommand(chain,f.ledger.contract,f.alice.signer.getAddress(),next,Date.now()+300000);
    const pending=f.alice.api("/groups/propose",{group:next,statement:toBase64url(bytes),signature:await signChatCommand(bytes,f.alice.signer)});
    await checking;await f.bob.api("/blocks",{peer:f.alice.signer.getAddress(),blocked:true});release();
    assert.equal((await pending).statusCode,403);assert.equal(f.store.pending(g.id),undefined);assert.equal(f.store.group(g.id)!.members.length,1);
  }finally{release();await f.close();}
});
async function propose(f:Fixture,g:any){const bytes=await encodeChatCommand(chain,f.ledger.contract,f.alice.signer.getAddress(),g,Date.now()+300000);const response=await f.alice.api("/groups/propose",{group:g,statement:toBase64url(bytes),signature:await signChatCommand(bytes,f.alice.signer)});assert.equal(response.statusCode,200,response.body);}
async function wire(f:Fixture,g:any,channel=g.channels[0],action:"message"|"reaction"="message",target?:string){
  const a=f.alice,response=await a.api(`/groups/${g.id}/channels/${channel.id}/recipients?delivery=2`);assert.equal(response.statusCode,200,response.body);const recipients=response.json();
  await verifyChatRecipients(recipients,f.records.get(g.id),{chainId:chain,contract:f.ledger.contract});
  return encryptChatEvent(a.crypto,chain,a.signer,recipients,{id:chatId(),group:g.id,channel:channel.id,sender:a.signer.getAddress(),device:a.crypto.device.id,action,createdAt:Date.now(),...(target&&{target})},action==="message"?{content:{text:"Still chatting"}}:{reaction:"❤️",active:true},async device=>(await a.api("/claim",{group:g.id,channel:channel.id,device:device.id,claim:chatId()})).json().key);
}
function seed(f:Fixture,g:any){g.revision=1;f.store.setGroup(g);f.records.set(g.id,{revision:1,state:chatLedgerState(g)});}
test("offline delivery is durable, encrypted, idempotent, and does not use the ledger",async()=>{
  const f=await fixture();try{
    const {alice:a,bob:b}=f;const res=await a.api("/direct",{peer:b.signer.getAddress()});assert.equal(res.statusCode,200,res.body);const g=res.json().group,c=g.channels[0];
    const recipients=(await a.api(`/groups/${g.id}/channels/${c.id}/recipients`)).json();
    const header={id:chatId(),group:g.id,channel:c.id,sender:a.signer.getAddress(),device:a.crypto.device.id,action:"message" as const,createdAt:Date.now()};
    const event=await encryptChatEvent(a.crypto,chain,a.signer,recipients,header,{content:{text:"A secret offline message"}},async device=>(await a.api("/claim",{group:g.id,channel:c.id,device:device.id,claim:chatId()})).json().key);
    const posted=await a.api("/events",event);assert.equal(posted.statusCode,200,posted.body);const replay=await a.api("/events",event);assert.equal(replay.statusCode,200,replay.body);assert.equal(replay.json().event.sequence,posted.json().event.sequence);
    assert.equal(f.store.get("SELECT COUNT(*) AS n FROM events").n,1);assert.equal(f.store.get("SELECT payload FROM events").payload.includes("A secret"),false);
    const received=await b.api(`/groups/${g.id}/channels/${c.id}/events`);assert.equal((await decryptChatEvent(b.crypto,chain,received.json().events[0])).content?.text,"A secret offline message");
    assert.equal((await a.api("/events",{...event,ciphertext:"tampered"})).statusCode,400);
  }finally{await f.close();}
});
test("custom tags govern visibility, direct adds need no acceptance, blocks are enforced",async()=>{
  const f=await fixture();try{
    const {alice:a,bob:b}=f,g=newChatGroup(a.signer.getAddress(),"Private working group",[b.signer.getAddress()]);
    const tag={id:chatId(),name:"These Guys",color:"#087c6c"};g.tags.push(tag);g.members[0]!.tags=[tag.id];g.channels[0]!.permissions.view={...chatRule(),tags:[tag.id]};f.store.setGroup({...g,revision:1});
    assert.equal((await b.api("/groups")).json().groups[0].channels.length,0);
    assert.equal((await b.api(`/groups/${g.id}/channels/${g.channels[0]!.id}/events`)).statusCode,403);
    assert.equal((await b.api(`/groups/${g.id}/admin`)).statusCode,403);
    assert.equal((await b.api(`/groups/${g.id}/prepare-channel`,{channel:{...g.channels[0],name:"Changed without permission"},revision:1})).statusCode,403);
    assert.equal((await b.api("/direct",{peer:a.signer.getAddress()})).statusCode,200);
    await a.api("/blocks",{peer:b.signer.getAddress(),blocked:true});assert.equal((await b.api("/direct",{peer:a.signer.getAddress()})).statusCode,403);
  }finally{await f.close();}
});
test("signed group administration validates intent, revision and public records",async()=>{
  const f=await fixture();try{
    const {alice:a,bob:b}=f,g=newChatGroup(a.signer.getAddress(),"Builders",[b.signer.getAddress()]);
    const statement=await encodeChatCommand(chain,f.ledger.contract,a.signer.getAddress(),g,Date.now()+300000),signature=await signChatCommand(statement,a.signer);
    const response=await a.api("/groups/propose",{group:g,statement:toBase64url(statement),signature});assert.equal(response.statusCode,200,response.body);
    await new Promise(r=>setImmediate(r));assert.equal(f.store.group(g.id)?.revision,1);
    assert.equal((await a.api("/groups/propose",{group:{...g,name:"Forged"},statement:toBase64url(statement),signature})).statusCode,403);
    const leave=(await b.api(`/groups/${g.id}/prepare-leave`,{})).json();assert.ok(leave.proposal);
    const left=await b.api(`/groups/${g.id}/apply-channel`,{proposal:leave.proposal,signature:await signChatCommand(fromBase64url(leave.statement),b.signer)});assert.equal(left.statusCode,200,left.body);await new Promise(r=>setImmediate(r));
    assert.equal(f.store.group(g.id)?.members.length,1);
    const next={...f.store.group(g.id)!,members:g.members};const again=await encodeChatCommand(chain,f.ledger.contract,a.signer.getAddress(),next,Date.now()+300000);
    assert.equal((await a.api("/groups/propose",{group:next,statement:toBase64url(again),signature:await signChatCommand(again,a.signer)})).statusCode,403);
  }finally{await f.close();}
});
test("revoked devices lose API access and key claims cannot cross channel boundaries",async()=>{
  const f=await fixture();try{
    const {alice:a,bob:b}=f;const g=newChatGroup(a.signer.getAddress(),"Only Alice",[]);f.store.setGroup({...g,revision:1});
    assert.equal((await b.api("/claim",{group:g.id,channel:g.channels[0]!.id,device:a.crypto.device.id,claim:chatId()})).statusCode,404);
    assert.equal((await a.api(`/devices/${a.crypto.device.id}`,undefined,"DELETE")).statusCode,200);assert.equal((await a.api("/groups")).statusCode,401);
  }finally{await f.close();}
});
test("members keep sending, reacting and reading throughout a delayed addition; new access starts after confirmation",async()=>{
  const f=await fixture();let release!:()=>void;const gate=new Promise<void>(r=>release=r),apply=f.ledger.apply;
  f.ledger.apply=async job=>{await gate;await apply(job);};
  try{
    const {alice:a,bob:b}=f,carol=await f.login(signers[2]!),g=newChatGroup(a.signer.getAddress(),"Live group",[b.signer.getAddress()]);seed(f,g);
    const first=await wire(f,g);assert.equal((await a.api("/events",first)).statusCode,200);
    const next=structuredClone(g);next.members.push({account:carol.signer.getAddress(),tags:[]});await propose(f,next);
    const snapshot=await b.api("/groups"),shown=snapshot.json().groups[0];assert.equal(snapshot.headers["cache-control"],"private, no-store");assert.equal(shown.pending,false);assert.equal(shown.updating,true);assert.equal(shown.members.length,2);
    const continued=await wire(f,g);assert.equal(continued.epoch,first.epoch);assert.equal(continued.groupSession,first.groupSession);
    assert.equal((await a.api("/events",continued)).statusCode,200);
    assert.equal((await a.api("/events",await wire(f,g,g.channels[0],"reaction",first.id))).statusCode,200);
    const path=`/groups/${g.id}/channels/${g.channels[0]!.id}`;
    assert.equal((await b.api(`${path}/events`)).json().events.length,3);
    assert.equal((await b.api(`${path}/typing`,{})).statusCode,200);
    assert.equal((await b.api(`${path}/read`,{sequence:f.store.lastSequence()})).statusCode,200);
    assert.equal((await carol.api(`${path}/events`)).statusCode,404);
    release();await new Promise(r=>setImmediate(r));assert.equal(f.store.group(g.id)?.revision,2);
    assert.equal((await carol.api(`${path}/events`)).json().events.length,0);
    const after=await wire(f,g);assert.notEqual(after.epoch,first.epoch);assert.equal(after.recipients.length,3);
    assert.equal((await a.api("/events",after)).statusCode,200);
    const received=(await carol.api(`${path}/events`)).json().events;assert.equal(received.length,1);assert.equal((await decryptChatEvent(carol.crypto,chain,received[0])).content?.text,"Still chatting");
  }finally{release();await new Promise(r=>setImmediate(r));await f.close();}
});
test("pending restrictions reject old audiences immediately without pausing other channels or retained members",async()=>{
  const f=await fixture();let release!:()=>void;const gate=new Promise<void>(r=>release=r),apply=f.ledger.apply;f.ledger.apply=async job=>{await gate;await apply(job);};
  try{
    const {alice:a,bob:b}=f,g=newChatGroup(a.signer.getAddress(),"Rooms",[b.signer.getAddress()]);g.channels.push(newChatChannel(a.signer.getAddress(),"Other room"));seed(f,g);
    const stale=await wire(f,g),unaffected=await wire(f,g,g.channels[1]);
    const next=structuredClone(g);next.channels[0]!.permissions.view={everyone:false,tags:[],people:[a.signer.getAddress()]};await propose(f,next);
    assert.equal((await a.api("/events",stale)).statusCode,409);
    assert.equal((await a.api("/events",unaffected)).statusCode,200);
    const restricted=await wire(f,g);assert.equal(restricted.recipients.length,1);assert.notEqual(restricted.groupSession,stale.groupSession);assert.equal((await a.api("/events",restricted)).statusCode,200);
    assert.equal((await b.api(`/groups/${g.id}/channels/${g.channels[0]!.id}/events`)).statusCode,403);
    assert.equal((await b.api(`/groups/${g.id}/channels/${g.channels[1]!.id}/events`)).statusCode,200);
    assert.equal((await b.api("/groups")).json().groups[0].channels.length,1);
  }finally{release();await new Promise(r=>setImmediate(r));await f.close();}
});
test("an administrative retry does not take existing conversations offline",async()=>{
  const f=await fixture();f.ledger.apply=async()=>{throw Error("RPC temporarily unavailable");};
  try{
    const g=newChatGroup(f.alice.signer.getAddress(),"Before",[f.bob.signer.getAddress()]);seed(f,g);await propose(f,{...g,name:"After"});await new Promise(r=>setImmediate(r));
    const group=(await f.alice.api("/groups")).json().groups[0];assert.equal(group.pending,false);assert.equal(group.updating,true);assert.equal(group.name,"After");assert.match(group.failure,/RPC/);
    assert.equal((await f.alice.api("/events",await wire(f,g))).statusCode,200);
  }finally{await f.close();}
});

test("discoverable automatic joins require both signatures, preserve live chat and isolate restricted history",async()=>{
 const f=await fixture();let release!:()=>void;const gate=new Promise<void>(r=>release=r),apply=f.ledger.apply;f.ledger.apply=async job=>{await gate;await apply(job);};
 try{
  const a=f.alice,b=f.bob,g=newChatGroup(a.signer.getAddress(),"Open builders",[]);g.description="Build things";g.discovery={listed:true,links:true,approval:"automatic"};g.admissionAuthority=f.ledger.admissionAuthority;
  const privateRoom=newChatChannel(a.signer.getAddress(),"Secret staff");privateRoom.permissions.view={...chatRule(),people:[a.signer.getAddress()]};g.channels.push(privateRoom);seed(f,g);
  const list=(await b.api("/discover?q=builders")).json();assert.equal(list.groups.length,1);assert.equal(list.groups[0].channels,undefined);assert.equal(list.groups[0].owner,undefined);
  const old=await wire(f,g);assert.equal((await a.api("/events",old)).statusCode,200);
  const prepared=(await b.api(`/groups/${g.id}/join`,{})).json();assert.equal(prepared.state,"prepared");
  assert.equal((await b.api(`/groups/${g.id}/apply-join`,{proposal:prepared.proposal,signature:await signChatCommand(fromBase64url(prepared.statement),a.signer)})).statusCode,403);
  const res=await b.api(`/groups/${g.id}/apply-join`,{proposal:prepared.proposal,signature:await signChatCommand(fromBase64url(prepared.statement),b.signer)});assert.equal(res.statusCode,200,res.body);
  assert.equal((await b.api(`/groups/${g.id}/channels/${g.channels[0]!.id}/events`)).statusCode,404);
  assert.equal((await a.api("/events",await wire(f,g))).statusCode,200,"existing members keep posting during admission");
  release();await new Promise(r=>setImmediate(r));
  const joined=(await b.api("/groups")).json().groups[0];assert.equal(joined.channels.length,1);assert.deepEqual(joined.members.find((m:any)=>m.account===b.signer.getAddress()).tags,[]);
  assert.equal((await b.api(`/groups/${g.id}/channels/${privateRoom.id}/events`)).statusCode,403);assert.equal((await b.api(`/groups/${g.id}/channels/${g.channels[0]!.id}/events`)).json().events.length,0);
 }finally{release();await new Promise(r=>setImmediate(r));await f.close();}
});
test("members can read an existing public join link while private links and invitation controls stay owner-only",async()=>{
 const f=await fixture();try{
  const a=f.alice,b=f.bob,outsider=await f.login(signers[2]!);
  const g=newChatGroup(a.signer.getAddress(),"Public builders",[b.signer.getAddress()]);g.discovery={listed:true,links:true,approval:"manual"};seed(f,g);
  const path=`/groups/${g.id}/invite`;
  assert.equal((await b.api(path)).json().token,null,"reading never creates a join link");
  const original=(await a.api(path,{})).json().token;
  assert.equal((await b.api(path)).json().token,original);
  assert.equal((await outsider.api(path)).statusCode,404);
  assert.equal((await b.api(path,{})).statusCode,404,"only the owner rotates links");
  assert.equal((await b.api(path,undefined,"DELETE")).statusCode,404,"only the owner revokes links");
  assert.equal((await a.api(path)).json().token,original);
  g.discovery.listed=false;seed(f,g);
  assert.equal((await b.api(path)).statusCode,404);assert.equal((await a.api(path)).json().token,original);
  g.discovery.listed=true;g.discovery.links=false;seed(f,g);
  assert.equal((await b.api(path)).statusCode,404);assert.equal((await a.api(path)).json().token,null);
  g.discovery.links=true;g.members=g.members.filter(member=>member.account!==b.signer.getAddress());seed(f,g);
  assert.equal((await b.api(path)).statusCode,404,"removed members cannot read invitations");
  g.closed=true;seed(f,g);assert.equal((await a.api(path)).statusCode,404);
 }finally{await f.close();}
});
test("hidden invite links are revocable; manual requests are owner-controlled, blocked accounts are excluded",async()=>{
 const f=await fixture();try{
  const a=f.alice,b=f.bob,g=newChatGroup(a.signer.getAddress(),"Hidden",[]);g.discovery={listed:false,links:true,approval:"manual"};seed(f,g);
  assert.equal((await b.api("/discover")).json().groups.length,0);assert.equal((await b.api(`/groups/${g.id}/join`,{})).statusCode,404);
  assert.equal((await b.api(`/groups/${g.id}/invite`,{})).statusCode,404);
  const link=(await a.api(`/groups/${g.id}/invite`,{})).json().token;assert.equal((await b.api(`/invites/${link}`)).statusCode,200);
  const asked=await b.api(`/groups/${g.id}/join`,{invite:link});assert.equal(asked.json().state,"pending");assert.equal(f.store.group(g.id)!.members.length,1);
  assert.equal((await b.api(`/groups/${g.id}/requests`)).statusCode,404);assert.equal((await a.api(`/groups/${g.id}/requests`)).json().requests.length,1);
  await a.api(`/groups/${g.id}/requests/decline`,{account:b.signer.getAddress()});assert.equal((await b.api(`/groups/${g.id}/join`,{invite:link})).statusCode,403);
  await a.api(`/groups/${g.id}/invite`,{});assert.equal((await b.api(`/invites/${link}`)).statusCode,404);
  const next={...g,discovery:{...g.discovery!,listed:true}};seed(f,next);await a.api("/blocks",{peer:b.signer.getAddress(),blocked:true});assert.equal((await b.api("/discover")).json().groups.length,0);
 }finally{await f.close();}
});
test("owner approval permits a voluntary return but never an unsolicited re-add after leaving",async()=>{
 const f=await fixture();try{
  const a=f.alice,b=f.bob,g=newChatGroup(a.signer.getAddress(),"Return",[]);g.discovery={listed:true,links:false,approval:"manual"};seed(f,g);
  f.store.run("INSERT INTO left_groups(account,grp) VALUES(?,?)",b.signer.getAddress(),g.id);
  assert.equal((await b.api(`/groups/${g.id}/join`,{})).json().state,"pending");
  await propose(f,{...g,members:[...g.members,{account:b.signer.getAddress(),tags:[]}]});await new Promise(r=>setImmediate(r));
  assert.equal((await b.api("/groups")).json().groups.length,1);assert.equal((await a.api(`/groups/${g.id}/requests`)).json().requests.length,0);
  const leave=(await b.api(`/groups/${g.id}/prepare-leave`,{})).json();
  assert.equal((await b.api(`/groups/${g.id}/apply-channel`,{proposal:leave.proposal,signature:await signChatCommand(fromBase64url(leave.statement),b.signer)})).statusCode,200);
  await new Promise(r=>setImmediate(r));
  assert.equal((await b.api(`/groups/${g.id}/join`,{})).json().state,"pending");
  assert.equal((await a.api(`/groups/${g.id}/requests`)).json().requests.length,1,"a previously approved member can request to return again");
 }finally{await f.close();}
});
