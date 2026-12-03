import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {Signer} from "koilib";
import {createChatCrypto,signChat,chatId,chatRule,newChatGroup,encodeChatCommand,signChatCommand,toBase64url,encryptChatEvent,decryptChatEvent,chatLedgerState,chatCommandDigest,fromBase64url} from "@osp/sdk";
import {createChatServer} from "./server.js";
const chain=toBase64url(new Uint8Array(32).fill(9)),signers=[1,2,3].map(n=>new Signer({privateKey:n.toString(16).padStart(64,"0")}));
async function fixture(){
  const path=mkdtempSync(join(tmpdir(),"osp-chat-test-"));const records=new Map<string,any>();
  const ledger={chainId:chain,contract:signers[2]!.getAddress(),registered:async()=>true,record:async(id:string)=>records.get(id),apply:async(job:any)=>{records.set(job.group.id,{revision:job.group.revision+1,state:chatLedgerState(job.group),command_hash:toBase64url(chatCommandDigest(fromBase64url(job.statement)))});}};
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
  return {app,store,ledger,alice,bob,login,close:async()=>{await app.close();rmSync(path,{recursive:true,force:true});}};
}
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
