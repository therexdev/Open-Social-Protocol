import Fastify, { type FastifyRequest, type FastifyReply } from "fastify";
import cors from "@fastify/cors";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync, readFileSync, renameSync, existsSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { Signer } from "koilib";
import {
  chatDigest, chatDeliveryEpoch, channelCan, chatCan, validateChatGroup, canChangeChatGroup, directChatGroup, CHAT_PERMISSIONS, type ChatPermission,
  verifyChat, verifyChatDevice, verifyChatPrekey, unsignedChatEvent, unsignedChatDevice,
  decodeChatCommand, encodeChatCommand, chatCommandDigest, fromBase64url, toBase64url,
  chatRecordMatches, type ChatGroup, type ChatDevice, type ChatWireEvent, type ChatRecipients,
} from "@osp/sdk";
import { registerDiscovery } from "./discovery.js";
import { PushDelivery, type PushConfig } from "./push.js";
import { ChatStore } from "./store.js";
import type { ChatLedger, AdminJob } from "./ledger.js";

type Session={account:string;device:string;expires:number};
type Failure=Error&{statusCode:number;code:string};
const error=(status:number,code:string,message:string):never=>{throw Object.assign(new Error(message),{statusCode:status,code});};
const id=(v:unknown):v is string=>typeof v==="string"&&/^[A-Za-z0-9_-]{43}=$/.test(v);
const account=(v:unknown):v is string=>typeof v==="string"&&/^[1-9A-HJ-NP-Za-km-z]{24,40}$/.test(v);
const token=()=>randomBytes(32).toString("base64url");
export interface ChatServerOptions {
  push?:PushConfig;
  db:string; files:string; ledger:ChatLedger; origins:string[]; maxFileBytes?:number;
  writeObject?:(bytes:Uint8Array,digest:string)=>Promise<string>;
  readObject?:(location:string)=>Promise<Uint8Array>;
  checkChain?:boolean; clock?:()=>number;
}
export async function createChatServer(options:ChatServerOptions){
  const app=Fastify({logger:false,bodyLimit:2*1024*1024,trustProxy:"127.0.0.1"});
  const store=new ChatStore(options.db),now=options.clock??Date.now,maxFile=options.maxFileBytes??256*1024*1024;
  const push=options.push?new PushDelivery(store,options.push,undefined,now):undefined;push?.start();
  mkdirSync(options.files,{recursive:true,mode:0o700});
  const sessions=new Map<string,Session>(), challenges=new Map<string,{account:string;expires:number}>();
  const watchers=new Set<{account:string;device:string;reply:FastifyReply;expires:number}>();
  const activeJobs=new Set<string>();
  const typing=new Map<string,Map<string,number>>();
  let closed=false;
  await app.register(cors,{origin:(origin,cb)=>cb(null,!origin||options.origins.includes(origin)),methods:["GET","POST","PUT","DELETE","OPTIONS"],allowedHeaders:["Content-Type","Authorization","X-Chat-Digest"],maxAge:600});
  app.addHook("onRequest",async(_request,reply)=>{reply.header("Cache-Control","private, no-store");});
  app.addContentTypeParser("application/octet-stream",{parseAs:"buffer",bodyLimit:maxFile+32},(_request,body,done)=>done(null,body));
  app.setErrorHandler((e:Failure,_req,reply)=>reply.code(e.statusCode??500).send({error:e.code??"server_error",message:e.statusCode&&e.statusCode<500?e.message:"Messaging is temporarily unavailable. Your draft is safe."}));
  function limit(key:string,max:number,window=60000,increment=1){
    const r=store.get("SELECT start,count FROM rate_buckets WHERE key=?",key);
    if(!r||now()-r.start>=window){store.run("INSERT INTO rate_buckets(key,start,count) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET start=excluded.start,count=excluded.count",key,now(),increment);return;}
    if(r.count+increment>max)error(429,"rate_limit","Please wait a moment before trying again.");
    store.run("UPDATE rate_buckets SET count=count+? WHERE key=?",increment,key);
  }
  function auth(req:FastifyRequest):Session{
    const header=req.headers.authorization, s=header?.startsWith("Bearer ")?sessions.get(header.slice(7)):undefined;
    if(!s||s.expires<=now())return error(401,"session_expired","Reconnect messaging to continue.");
    const d=store.get("SELECT active,account FROM devices WHERE id=?",s.device);
    if(!d?.active||d.account!==s.account)return error(403,"device_revoked","This messaging device was removed. Add this browser again from message settings.");
    return s;
  }
  function notify(accounts:string[]){
    for(const w of watchers)if(accounts.includes(w.account)){if(w.expires<=now()){w.reply.raw.end();watchers.delete(w);}else w.reply.raw.write(`data: {"type":"refresh"}\n\n`);}
  }
  function groupFor(gid:string,s:Session,allowPending=false):ChatGroup{
    const g=store.group(gid);
    if(!g||g.closed||!g.members.some(m=>m.account===s.account)||store.get("SELECT 1 FROM left_groups WHERE account=? AND grp=?",s.account,gid))return error(404,"not_found","This conversation is not available.");
    if(g.kind==="direct"&&g.members.some(m=>m.account!==s.account&&store.blocked(m.account,s.account)))return error(403,"blocked","This conversation is blocked.");
    const job=store.pending(gid);
    if(job?.external)return error(409,"permissions_pending","This group's access settings need to be refreshed.");
    if(job?.group&&(job.group.closed||!job.group.members.some((m:any)=>m.account===s.account)))return error(403,"permission_denied","You no longer have access to this group.");
    return g;
  }
  function allowed(g:ChatGroup,c:ChatGroup["channels"][number],who:string,permission:ChatPermission):boolean{
    if(!channelCan(g,c,who,permission))return false;
    const next=store.pending(g.id)?.group as ChatGroup|undefined,room=next?.channels.find(v=>v.id===c.id);
    return !next||!!room&&channelCan(next,room,who,permission);
  }
  function stable(g:ChatGroup){if(store.pending(g.id))error(409,"settings_saving","The previous settings change is still saving. Your conversation can continue.");return g;}
  function channelFor(gid:string,cid:string,s:Session,permission:"view"|"send"|"upload"|"react"|"moderate"|"manage"="view",allowPending=false){
    const g=groupFor(gid,s,allowPending),c=g.channels.find(c=>c.id===cid);
    if(!c||!allowed(g,c,s.account,permission))return error(403,"permission_denied","You do not have access to this channel or action.");
    if(g.kind==="group"&&g.revision===0&&permission!=="view")return error(409,"group_initializing","Your new group is getting ready. Your message will retry automatically.");
    return {g,c};
  }
  function recipients(g:ChatGroup,cid:string,version:1|2=1):ChatRecipients{
    const c=g.channels.find(c=>c.id===cid)!;
    const members=g.members.filter(m=>allowed(g,c,m.account,"view")&&!store.get("SELECT 1 FROM left_groups WHERE account=? AND grp=?",m.account,g.id));
    const devices=store.devices(members.map(m=>m.account)).sort((a,b)=>a.id.localeCompare(b.id));
    const job=store.pending(g.id) as AdminJob|undefined;
    return {group:g,channel:c,devices,epoch:chatDeliveryEpoch(g,cid,devices,version),...(version===2&&{deliveryVersion:2 as const}),...(job?.statement&&{transition:{statement:job.statement,signature:job.signature,...(job.admissionSignature&&{admissionSignature:job.admissionSignature})}}),unavailable:members.filter(m=>!devices.some(d=>d.account===m.account)).map(m=>m.account)};
  }
  function publicGroup(g:ChatGroup,s:Session){
    const next=store.pending(g.id)?.group as ChatGroup|undefined;
    const channels=g.channels.filter(c=>allowed(g,c,s.account,"view")).map(c=>next?{...c,name:next.channels.find(v=>v.id===c.id)?.name??c.name,permissions:Object.fromEntries(CHAT_PERMISSIONS.map(p=>[p,{everyone:false,tags:[],people:g.members.filter(m=>allowed(g,c,m.account,p)).map(m=>m.account)}]))}:c);
    const counts:Record<string,any>={};
    for(const c of channels){
      const a=store.get("SELECT start,read_seq FROM access WHERE grp=? AND channel=? AND account=?",g.id,c.id,s.account);
      const last=store.get("SELECT COALESCE(MAX(seq),0) AS n FROM events WHERE grp=? AND channel=?",g.id,c.id).n;
      const unread=store.get("SELECT COUNT(*) AS n FROM events WHERE grp=? AND channel=? AND kind='message' AND seq>? AND sender<>?",g.id,c.id,Math.max(a?.start??0,a?.read_seq??0),s.account).n;
      counts[c.id]={last:Number(last),unread:Number(unread)};
    }
    const row=store.get("SELECT pending,failure FROM groups WHERE id=?",g.id);
    return {...g,...(g.owner===s.account&&{joinRequests:Number(store.get("SELECT COUNT(*) AS n FROM join_requests WHERE grp=? AND status='pending'",g.id).n)}),...(next&&{name:next.name,description:next.description,picture:next.picture,avatar:next.avatar,members:g.members.filter(m=>next.members.some(n=>n.account===m.account))}),channels,counts,pending:!!row?.pending&&(g.revision===0||!!store.pending(g.id)?.external),updating:!!row?.pending,failure:row?.failure??undefined,preferences:JSON.parse(store.get("SELECT value FROM preferences WHERE account=? AND grp=?",s.account,g.id)?.value??"{}")};
  }
  async function processJob(gid:string){
    if(closed||activeJobs.size)return;
    const job=store.pending(gid) as AdminJob|undefined;if(!job||!job.group)return;
    const first=store.all("SELECT id,pending FROM groups WHERE pending IS NOT NULL").map(r=>({id:r.id,job:JSON.parse(r.pending)})).filter(r=>r.job.group).sort((a,b)=>a.job.createdAt-b.job.createdAt)[0];
    if(first?.id!==gid)return;
    activeJobs.add(gid);
    try{
      await options.ledger.apply(job,(txId,transaction)=>{if(closed)throw Error("Service is stopping");job.txId=txId;job.transaction=transaction;store.run("UPDATE groups SET pending=? WHERE id=?",JSON.stringify(job),gid);});
      if(closed)return;
      const previous=store.group(gid)!;const next={...job.group,revision:job.group.revision+1};
      store.setGroup(next);
      notify([...new Set([...previous.members,...next.members].map(m=>m.account))]);
    }catch(e){
      if(closed)return;
      const message=e instanceof Error?e.message:"Group update failed";
      // Keep uncertain broadcasts for reconciliation; never silently roll back permissions.
      store.run("UPDATE groups SET failure=? WHERE id=?",message,gid);notify(job.group.members.map(m=>m.account));
    }finally{activeJobs.delete(gid);}
  }
  const base="/api/chat/v1";
  app.get("/healthz",async()=>({ok:true,service:"osp-chat",version:1,phonePushVersion:1,pushAvailable:!!push,activityPushConfigured:!!push?.config.indexerUrl,liveGroupUpdates:1,deliveryVersion:2,groupAdmissionSupport:1,...((options.ledger.contractVersion??1)>=2&&{groupDiscoveryVersion:1,admissionAuthority:options.ledger.admissionAuthority}),chainId:options.ledger.chainId,groupContract:options.ledger.contract,funding:options.ledger.funding??"dedicated",storage:options.writeObject?"r2":"encrypted-disk"}));
  app.get(`${base}/health`,async()=>({ok:true,version:1,liveGroupUpdates:1,deliveryVersion:2,groupAdmissionSupport:1,...((options.ledger.contractVersion??1)>=2&&{groupDiscoveryVersion:1,admissionAuthority:options.ledger.admissionAuthority}),chainId:options.ledger.chainId,groupContract:options.ledger.contract,funding:options.ledger.funding??"dedicated",maxFileBytes:maxFile}));
  app.get(`${base}/push`,async req=>{const s=auth(req);return {available:!!push,publicKey:push?.config.publicKey,enabled:push?.has(s.account,s.device)??false,activity:!!push?.config.indexerUrl};});
  app.post(`${base}/push`,async req=>{const s=auth(req);limit(`push:${s.account}`,20);if(!push)return error(503,"push_unavailable","Phone notifications need the server update.");await push.subscribe(s.account,s.device,req.body as any);return {ok:true};});
  app.delete(`${base}/push`,async req=>{const s=auth(req);push?.remove(s.account,s.device);return {ok:true};});
  registerDiscovery(app,{base,store,ledger:options.ledger,now,auth,notify,limit,processJob});
  app.post(`${base}/challenge`,async(req)=>{
    limit(`challenge:${req.ip}`,60);const b=req.body as any;
    if(!account(b?.account))error(400,"invalid_account","Enter a valid Open Social account.");
    if(!await options.ledger.registered(b.account))error(403,"unregistered","Register or update your Open Social account before using messages.");
    const nonce=token(),expires=now()+120000;
    if(challenges.size>20000)error(503,"busy","Please reconnect shortly.");
    challenges.set(nonce,{account:b.account,expires});return {nonce,expires,chainId:options.ledger.chainId};
  });
  app.post(`${base}/session`,async(req)=>{
    limit(`session:${req.ip}`,60);const b=req.body as any, challenge=challenges.get(b?.nonce);
    if(!challenge||challenge.expires<now()||challenge.account!==b?.device?.account)error(401,"invalid_challenge","The sign-in challenge expired. Retry messaging.");
    const device=b.device as ChatDevice;
    if(!id(device.id)||typeof device.label!=="string"||device.label.length>60||!verifyChatDevice(options.ledger.chainId,device)
      ||!verifyChat(options.ledger.chainId,"login",{nonce:b.nonce,device:device.id,expires:challenge!.expires},b.signature,device.account))error(403,"invalid_signature","Messaging authentication failed.");
    const existing=store.get("SELECT * FROM devices WHERE id=?",device.id);
    if(existing&&(!existing.active||existing.account!==device.account||JSON.stringify(JSON.parse(existing.record))!==JSON.stringify(device)))error(403,"device_revoked","This device was removed or changed. Register a new messaging device.");
    if(!existing&&store.get("SELECT COUNT(*) AS n FROM devices WHERE account=? AND active=1",device.account).n>=8)error(409,"device_limit","Remove an unused messaging device before adding another.");
    challenges.delete(b.nonce);
    store.run("INSERT OR IGNORE INTO devices(id,account,record) VALUES(?,?,?)",device.id,device.account,JSON.stringify(device));
    const bearer=token(),expires=now()+12*60*60_000;sessions.set(bearer,{account:device.account,device:device.id,expires});
    for(const g of store.groups())if(g.members.some(m=>m.account===device.account))notify(g.members.map(m=>m.account));
    return {token:bearer,expires};
  });
  app.post(`${base}/prekeys`,async(req)=>{
    const s=auth(req),b=req.body as any,d=JSON.parse(store.get("SELECT record FROM devices WHERE id=?",s.device).record) as ChatDevice;
    if(!Array.isArray(b?.keys)||b.keys.length>64||b.keys.some((p:any)=>!p||typeof p.id!=="string"||p.id.length>100||!verifyChatPrekey(options.ledger.chainId,d,p)))error(400,"invalid_prekeys","Invalid device encryption keys.");
    store.atomic(()=>{for(const p of b.keys)store.run("INSERT OR IGNORE INTO prekeys(device,id,record) VALUES(?,?,?)",s.device,p.id,JSON.stringify(p));});
    return {remaining:Number(store.get("SELECT COUNT(*) AS n FROM prekeys WHERE device=? AND claimant IS NULL",s.device).n)};
  });
  app.get(`${base}/devices`,async(req)=>{const s=auth(req);return {devices:store.all("SELECT record FROM devices WHERE account=? AND active=1",s.account).map(r=>JSON.parse(r.record)),current:s.device};});
  app.delete(`${base}/devices/:id`,async(req)=>{
    const s=auth(req),did=(req.params as any).id;store.run("UPDATE devices SET active=0 WHERE id=? AND account=?",did,s.account);
    for(const [t,x]of sessions)if(x.device===did)sessions.delete(t);
    for(const w of watchers)if(w.device===did){w.reply.raw.end();watchers.delete(w);}
    for(const g of store.groups())if(g.members.some(m=>m.account===s.account))notify(g.members.map(m=>m.account));return {ok:true};
  });
  app.post(`${base}/claim`,async(req)=>{
    const s=auth(req),b=req.body as any;limit(`claims:${s.account}`,500);
    if(!id(b?.device)||!id(b?.claim))error(400,"invalid_claim","Invalid encryption-key request.");
    const {g}=channelFor(b.group,b.channel,s),target=recipients(g,b.channel).devices.find(d=>d.id===b.device);
    if(!target)error(403,"permission_denied","The requested device cannot access this channel.");
    const found=store.atomic(()=>{
      const prior=store.get("SELECT record FROM prekeys WHERE device=? AND claimant=? AND claim=?",b.device,s.device,b.claim);if(prior)return prior;
      const next=store.get("SELECT id,record FROM prekeys WHERE device=? AND claimant IS NULL ORDER BY rowid LIMIT 1",b.device);if(!next)return undefined;
      store.run("UPDATE prekeys SET claimant=?,claim=? WHERE device=? AND id=?",s.device,b.claim,b.device,next.id);return next;
    });
    if(!found)error(409,"keys_unavailable","Waiting for a member's device to refresh its encryption keys.");return {key:JSON.parse(found.record)};
  });
  app.get(`${base}/groups`,async(req)=>{
    const s=auth(req);const groups=store.groups().filter(g=>!g.closed&&g.members.some(m=>m.account===s.account)&&!store.get("SELECT 1 FROM left_groups WHERE account=? AND grp=?",s.account,g.id)&&!(g.kind==="direct"&&g.members.some(m=>m.account!==s.account&&store.blocked(m.account,s.account))));
    return {groups:groups.filter(g=>{const next=store.pending(g.id)?.group as ChatGroup|undefined;return !next||!next.closed&&next.members.some(m=>m.account===s.account);}).map(g=>publicGroup(g,s)),blocked:store.all("SELECT peer FROM blocks WHERE account=?",s.account).map(r=>r.peer)};
  });
  app.post(`${base}/direct`,async(req)=>{
    const s=auth(req),peer=(req.body as any)?.peer;if(!account(peer)||peer===s.account)error(400,"invalid_peer","Choose another Open Social account.");
    if(store.blocked(s.account,peer))error(403,"blocked","You cannot message this account.");
    const g=directChatGroup(s.account,peer);if(!store.group(g.id)){
      limit(`new-chats:${s.account}`,20,86400000);
      if(!await options.ledger.registered(peer))error(404,"unregistered","This account is not registered on Open Social.");
      store.setGroup(g);notify([s.account,peer]);
    }
    return {group:publicGroup(store.group(g.id)!,s)};
  });
  async function propose(s:Session,b:any){
    const g=b?.group as ChatGroup;
    try{validateChatGroup(g);}catch(e){error(400,"invalid_group",(e as Error).message);}
    if(g.kind!=="group")error(400,"invalid_group","Direct conversation settings cannot be changed.");
    if(g.discovery?.approval==="automatic"&&(g.discovery.listed||g.discovery.links)&&((options.ledger.contractVersion??1)<2||g.admissionAuthority!==options.ledger.admissionAuthority))error(400,"invalid_join_authority","Automatic joining needs the updated group service.");
    const previous=store.group(g.id);
    if(previous?(!canChangeChatGroup(previous,g,s.account)||previous.revision!==g.revision):(g.owner!==s.account||g.revision!==0))error(403,"permission_denied","You cannot make this group change.");
    if(store.pending(g.id)){const job=store.pending(g.id);if(job.statement===b.statement)return {pending:true,id:g.id};error(409,"permissions_pending","Another group change is still confirming.");}
    let decoded:any;
    try{
      decoded=await decodeChatCommand(fromBase64url(b.statement));
      const expected=await encodeChatCommand(options.ledger.chainId,options.ledger.contract,s.account,g,Number(decoded.expires_at));
      if(toBase64url(expected)!==b.statement||Signer.recoverAddress(chatCommandDigest(expected),fromBase64url(b.signature))!==s.account)throw Error();
      if(Number(decoded.expires_at)<=now()||Number(decoded.expires_at)>now()+86400000)throw Error();
    }catch{error(403,"invalid_signature","The group change could not be authenticated.");}
    limit(`group-admin:${s.account}`,60,3600000);
    for(const m of g.members)if(!previous?.members.some(old=>old.account===m.account)){
      if(store.blocked(s.account,m.account)||(store.get("SELECT 1 FROM left_groups WHERE account=? AND grp=?",m.account,g.id)&&!store.get("SELECT 1 FROM join_requests WHERE account=? AND grp=? AND status='pending'",m.account,g.id)))error(403,"add_blocked","A selected member does not allow this group addition.");
      if(!await options.ledger.registered(m.account))error(400,"unregistered","All group members must have registered Open Social accounts.");
    }
    const latest=store.group(g.id);
    if(store.pending(g.id)||latest?.revision!==previous?.revision)error(409,"settings_saving","Another group change is saving. Please retry in a moment.");
    for(const m of g.members)if(!previous?.members.some(old=>old.account===m.account)){
      if(store.blocked(s.account,m.account)||(store.get("SELECT 1 FROM left_groups WHERE account=? AND grp=?",m.account,g.id)&&!store.get("SELECT 1 FROM join_requests WHERE account=? AND grp=? AND status='pending'",m.account,g.id)))error(403,"add_blocked","A selected member no longer allows this group addition.");
    }
    const job:AdminJob={actor:s.account,group:g,statement:b.statement,signature:b.signature,createdAt:now()};
    if(!previous)store.run("INSERT INTO groups(id,config,pending) VALUES(?,?,?)",g.id,JSON.stringify({...g,members:[g.members.find(m=>m.account===s.account)!]}),JSON.stringify(job));
    else store.run("UPDATE groups SET pending=?,failure=NULL WHERE id=?",JSON.stringify(job),g.id);
    if(previous&&!g.members.some(m=>m.account===s.account))store.run("INSERT OR IGNORE INTO left_groups(account,grp) VALUES(?,?)",s.account,g.id);
    notify((previous??g).members.map(m=>m.account));void processJob(g.id);return {pending:true,id:g.id};
  }
  app.post(`${base}/groups/propose`,async(req)=>propose(auth(req),req.body));
  app.get(`${base}/groups/:id/admin`,async(req)=>{
    const s=auth(req),g=stable(groupFor((req.params as any).id,s));
    if(g.owner!==s.account)error(403,"permission_denied","Only the owner can manage group membership and tags.");
    return {group:g};
  });
  async function prepare(s:Session,g:ChatGroup,next:ChatGroup){
    try{validateChatGroup(next);}catch(e){error(400,"invalid_group",(e as Error).message);}
    if(!canChangeChatGroup(g,next,s.account))error(403,"permission_denied","You cannot make this change.");
    const statement=toBase64url(await encodeChatCommand(options.ledger.chainId,options.ledger.contract,s.account,next,now()+600000));
    const proposal=token();store.run("INSERT INTO proposals(id,grp,actor,payload,expires) VALUES(?,?,?,?,?)",proposal,g.id,s.account,JSON.stringify({group:next,statement}),now()+600000);
    return {proposal,statement};
  }
  app.post(`${base}/groups/:id/prepare-channel`,async(req)=>{
    const s=auth(req),g=stable(groupFor((req.params as any).id,s)),b=req.body as any,next=structuredClone(g);
    if(b?.revision!==g.revision)error(409,"stale_revision","This group changed. Reopen its settings.");
    const index=next.channels.findIndex(c=>c.id===b?.channel?.id);
    if(index<0)next.channels.push(b.channel);else next.channels[index]=b.channel;
    return prepare(s,g,next);
  });
  app.post(`${base}/groups/:id/prepare-leave`,async(req)=>{
    const s=auth(req),g=stable(groupFor((req.params as any).id,s));
    if(g.kind==="direct"){error(400,"invalid_group","Archive or block a direct conversation instead.");}
    if(g.owner===s.account)error(400,"owner_leave","Transfer ownership or close the group in settings before leaving.");
    return prepare(s,g,{...g,members:g.members.filter(m=>m.account!==s.account)});
  });
  app.post(`${base}/groups/:id/apply-channel`,async(req)=>{
    const s=auth(req),b=req.body as any,p=store.get("SELECT * FROM proposals WHERE id=? AND grp=? AND actor=?",b?.proposal,(req.params as any).id,s.account);
    if(!p||p.expires<now())error(400,"proposal_expired","Reopen the settings and try again.");
    const result=await propose(s,{...JSON.parse(p.payload),signature:b.signature});store.run("DELETE FROM proposals WHERE id=?",p.id);return result;
  });
  app.post(`${base}/groups/:id/retry`,async(req)=>{const s=auth(req),gid=(req.params as any).id;const g=groupFor(gid,s,true);if(g.owner!==s.account)error(403,"permission_denied","Only the owner can retry this group update.");void processJob(gid);return {ok:true};});
  app.get(`${base}/groups/:id/channels/:channel/recipients`,async(req)=>{const s=auth(req),p=req.params as any,{g}=channelFor(p.id,p.channel,s);const result=recipients(g,p.channel,(req.query as any).delivery==="2"?2:1);return {...result,group:{...g,channels:g.channels.filter(c=>allowed(g,c,s.account,"view"))}};});
  app.post(`${base}/events`,async(req)=>{
    const s=auth(req),e=req.body as ChatWireEvent;
    if(!id(e?.id)||e.sender!==s.account||e.device!==s.device||!id(e.group)||!id(e.channel)||!Array.isArray(e.keys)||e.keys.length>1024||!Array.isArray(e.recipients)||e.recipients.length>1024||typeof e.ciphertext!=="string"||e.ciphertext.length>100000||!Number.isSafeInteger(e.createdAt)||Math.abs(now()-e.createdAt)>30*86400000
      ||!verifyChat(options.ledger.chainId,"event",unsignedChatEvent(e),e.signature,s.account))error(400,"invalid_event","This message could not be authenticated.");
    const existing=store.get("SELECT * FROM events WHERE id=?",e.id);
    if(existing){if(existing.sender!==s.account||chatDigest(JSON.parse(existing.payload))!==chatDigest(unsignedStored(e)))error(409,"id_collision","This message ID was already used.");return {event:store.event(existing)};}
    const permission=e.action==="reaction"?"react":e.action==="pin"?"moderate":"send";
    const {g,c}=channelFor(e.group,e.channel,s,e.action==="delete"?"view":permission);
    if(!["message","edit","delete","reaction","pin"].includes(e.action))error(400,"invalid_action","Unknown message action.");
    if(e.action!=="message"){
      const target=store.get("SELECT * FROM events WHERE id=? AND grp=? AND channel=? AND kind='message'",e.target,e.group,e.channel);
      const access=store.get("SELECT start FROM access WHERE grp=? AND channel=? AND account=?",e.group,e.channel,s.account);
      if(!target||target.seq<=(access?.start??0))error(404,"target_missing","That message is unavailable.");
      if(e.action==="edit"&&target.sender!==s.account)error(403,"permission_denied","You can edit only your own messages.");
      if(e.action==="delete"&&target.sender!==s.account&&!allowed(g,c,s.account,"moderate"))error(403,"permission_denied","You cannot remove this message.");
    }
    const current=recipients(g,e.channel);
    if(current.unavailable.length&&g.kind==="direct")error(409,"members_not_ready","Waiting for a member to open the updated app and initialize messaging.");
    if(![current.epoch,chatDeliveryEpoch(g,e.channel,current.devices,2)].includes(e.epoch)||JSON.stringify([...e.recipients].sort())!==JSON.stringify(current.devices.map(d=>d.id).sort()))error(409,"stale_recipients","The channel's members or devices changed. Refresh encryption before retrying.");
    const senderDevice=current.devices.find(d=>d.id===s.device);
    if(senderDevice?.identityKey!==e.identityKey)error(403,"invalid_device","The message uses a different encryption device.");
    const original=store.get("SELECT payload FROM events WHERE grp=? AND channel=? AND session=? ORDER BY seq LIMIT 1",e.group,e.channel,e.groupSession);
    if(!original){
      const expected=current.devices.filter(d=>d.id!==s.device).map(d=>d.id).sort();
      if(JSON.stringify(e.keys.map(k=>k.device).sort())!==JSON.stringify(expected)||e.keys.some(k=>k.identityKey!==e.identityKey||!current.devices.some(d=>d.id===k.device&&d.account===k.account&&chatDigest(d)===chatDigest(k.deviceProof))))error(400,"missing_keys","The message is missing a member's encrypted session key.");
    }else{
      const first=JSON.parse(original.payload);if(first.sender!==s.account||first.device!==s.device||first.epoch!==e.epoch)error(409,"session_collision","The encryption session belongs to another sender or permission version.");
    }
    if(e.attachments?.length){
      if(!allowed(g,c,s.account,"upload")||e.attachments.length>8)error(403,"uploads_denied","You cannot attach files in this channel.");
      for(const fid of e.attachments)if(!store.get("SELECT 1 FROM files WHERE id=? AND grp=? AND channel=? AND owner=?",fid,e.group,e.channel,s.account))error(400,"file_missing","Finish uploading your attachment before sending.");
    }
    limit(`events:${s.account}`,180);
    store.atomic(()=>store.run("INSERT INTO events(id,grp,channel,sender,device,kind,target,session,payload,created) VALUES(?,?,?,?,?,?,?,?,?,?)",e.id,e.group,e.channel,s.account,s.device,e.action,e.target??null,e.groupSession,JSON.stringify(unsignedStored(e)),now()));
    if(e.action==="message"){
      const recipients=[...new Set(current.devices.map(d=>d.account))].filter(who=>who!==s.account&&!JSON.parse(store.get("SELECT value FROM preferences WHERE account=? AND grp=?",who,e.group)?.value??"{}").muted);
      push?.enqueue(recipients,`/chats?group=${encodeURIComponent(e.group)}&channel=${encodeURIComponent(e.channel)}`,"You have a new chat message.");
    }
    notify(current.devices.map(d=>d.account));return {event:store.event(store.get("SELECT * FROM events WHERE id=?",e.id))};
  });
  function unsignedStored(e:ChatWireEvent){const {sequence,receivedAt,...value}=e;return value;}
  app.get(`${base}/groups/:id/channels/:channel/events`,async(req)=>{
    const s=auth(req),p=req.params as any,q=req.query as any;channelFor(p.id,p.channel,s,"view",true);
    const access=store.get("SELECT start FROM access WHERE grp=? AND channel=? AND account=?",p.id,p.channel,s.account),start=Number(access?.start??0);
    const after=q.after===undefined?undefined:Number(q.after),before=q.before===undefined?Number.MAX_SAFE_INTEGER:Number(q.before);
    if((after!==undefined&&(!Number.isSafeInteger(after)||after<0))||!Number.isSafeInteger(before)||before<0)error(400,"invalid_cursor","Invalid message cursor.");
    let rows:any[],hasMore=false,oldest=0;
    if(after!==undefined)rows=store.all("SELECT * FROM events WHERE grp=? AND channel=? AND seq>? ORDER BY seq LIMIT 250",p.id,p.channel,Math.max(start,after));
    else {
      const messages=store.all("SELECT * FROM events WHERE grp=? AND channel=? AND kind='message' AND seq>? AND seq<? ORDER BY seq DESC LIMIT 41",p.id,p.channel,start,before);hasMore=messages.length>40;if(hasMore)messages.pop();
      oldest=Number(messages.at(-1)?.seq??0);rows=[...messages];
      for(const m of messages)rows.push(...store.all("SELECT * FROM events WHERE grp=? AND channel=? AND target=? ORDER BY seq",p.id,p.channel,m.id));
      if(q.before===undefined){const pin=store.get("SELECT * FROM events WHERE grp=? AND channel=? AND kind='pin' AND seq>? ORDER BY seq DESC LIMIT 1",p.id,p.channel,start);if(pin){
        const target=store.get("SELECT * FROM events WHERE id=? AND grp=? AND channel=? AND seq>?",pin.target,p.id,p.channel,start);
        if(target&&!messages.some(m=>m.id===target.id)){rows.push(target,...store.all("SELECT * FROM events WHERE grp=? AND channel=? AND target=? ORDER BY seq",p.id,p.channel,target.id));}
      }}
      rows.sort((a,b)=>a.seq-b.seq);
    }
    const cursor=after!==undefined?(rows.at(-1)?.seq??after):store.get("SELECT COALESCE(MAX(seq),0) AS n FROM events WHERE grp=? AND channel=?",p.id,p.channel).n;
    return {events:rows.map(r=>store.event(r)),cursor:Number(cursor),oldest,hasMore,typing:[...(typing.get(`${p.id}:${p.channel}`)??new Map())].filter(([who,time])=>who!==s.account&&now()-time<6000).map(([who])=>who)};
  });
  app.get(`${base}/groups/:id/channels/:channel/keys/:session`,async(req)=>{
    const s=auth(req),p=req.params as any;channelFor(p.id,p.channel,s,"view",true);
    const row=store.get("SELECT * FROM events WHERE grp=? AND channel=? AND session=? ORDER BY seq LIMIT 1",p.id,p.channel,p.session);
    if(!row||!JSON.parse(row.payload).recipients.includes(s.device))error(404,"key_missing","This device does not have the earlier conversation key.");return {event:store.event(row)};
  });
  app.post(`${base}/groups/:id/channels/:channel/read`,async(req)=>{
    const s=auth(req),p=req.params as any;channelFor(p.id,p.channel,s,"view",true);
    const seq=Number((req.body as any)?.sequence),max=store.get("SELECT COALESCE(MAX(seq),0) AS n FROM events WHERE grp=? AND channel=?",p.id,p.channel).n;
    if(!Number.isSafeInteger(seq)||seq<0||seq>max)error(400,"invalid_cursor","Invalid read position.");
    store.run("UPDATE access SET read_seq=MAX(read_seq,?) WHERE grp=? AND channel=? AND account=?",seq,p.id,p.channel,s.account);return {ok:true};
  });
  app.post(`${base}/groups/:id/channels/:channel/typing`,async(req)=>{
    const s=auth(req),p=req.params as any,{g}=channelFor(p.id,p.channel,s,"send");limit(`typing:${s.account}`,40);
    const key=`${p.id}:${p.channel}`,map=typing.get(key)??new Map();map.set(s.account,now());typing.set(key,map);notify(g.members.map(m=>m.account));return {ok:true};
  });
  app.post(`${base}/blocks`,async(req)=>{
    const s=auth(req),b=req.body as any;if(!account(b?.peer)||b.peer===s.account)error(400,"invalid_peer","Invalid account.");
    if(b.blocked===false)store.run("DELETE FROM blocks WHERE account=? AND peer=?",s.account,b.peer);else store.run("INSERT OR IGNORE INTO blocks(account,peer) VALUES(?,?)",s.account,b.peer);
    notify([s.account,b.peer]);return {ok:true};
  });
  app.post(`${base}/groups/:id/preferences`,async(req)=>{
    const s=auth(req),p=req.params as any,b=req.body as any;groupFor(p.id,s,true);
    const preferences={muted:!!b?.muted,archived:!!b?.archived,pinned:!!b?.pinned};
    store.run("INSERT INTO preferences(account,grp,value) VALUES(?,?,?) ON CONFLICT(account,grp) DO UPDATE SET value=excluded.value",s.account,p.id,JSON.stringify(preferences));return {ok:true};
  });
  app.put(`${base}/groups/:id/channels/:channel/files/:file`,{bodyLimit:maxFile+32},async(req)=>{
    const s=auth(req),p=req.params as any;channelFor(p.id,p.channel,s,"upload");
    const bytes=req.body as Buffer,digest=req.headers["x-chat-digest"];
    if(!id(p.file)||!Buffer.isBuffer(bytes)||bytes.length<17||bytes.length>maxFile+16||typeof digest!=="string"||toBase64url(createHash("sha256").update(bytes).digest())!==digest)error(400,"invalid_file","The encrypted attachment is incomplete or too large.");
    const old=store.get("SELECT * FROM files WHERE id=?",p.file);if(old){if(old.owner!==s.account||old.grp!==p.id||old.channel!==p.channel||old.digest!==digest)error(409,"file_collision","That attachment ID was already used.");return {ok:true};}
    limit(`files:${s.account}`,1024*1024*1024,86400000,bytes.length);
    let location:string;
    if(options.writeObject)location=await options.writeObject(bytes,digest as string);
    else{const destination=join(options.files,p.file.replace(/=/g,""));const temp=destination+"."+token()+".tmp";writeFileSync(temp,bytes,{mode:0o600,flag:"wx",flush:true});renameSync(temp,destination);location=destination;}
    // Recheck after a potentially slow upload; a revoked member must not publish it.
    channelFor(p.id,p.channel,s,"upload");
    store.run("INSERT INTO files(id,grp,channel,owner,size,digest,location,created) VALUES(?,?,?,?,?,?,?,?)",p.file,p.id,p.channel,s.account,bytes.length,digest,location,now());return {ok:true};
  });
  app.get(`${base}/files/:file`,async(req,reply)=>{
    const s=auth(req),fid=(req.params as any).file,r=store.get("SELECT * FROM files WHERE id=?",fid);if(!r)error(404,"not_found","Attachment not found.");
    channelFor(r.grp,r.channel,s,"view",true);
    const bytes=options.readObject&&r.location.startsWith("https:")?await options.readObject(r.location):readFileSync(r.location);
    return reply.header("Cache-Control","private, no-store").type("application/octet-stream").send(Buffer.from(bytes));
  });
  app.get(`${base}/updates`,async(req,reply)=>{
    const s=auth(req);if(watchers.size>=1000)error(503,"busy","Live updates are busy. Messaging will reconnect.");
    reply.hijack();const origin=req.headers.origin;
    reply.raw.writeHead(200,{"Content-Type":"text/event-stream","Cache-Control":"no-cache, no-transform","Connection":"keep-alive","X-Accel-Buffering":"no",...(origin&&options.origins.includes(origin)?{"Access-Control-Allow-Origin":origin,"Vary":"Origin"}:{})});
    reply.raw.write('data: {"type":"connected"}\n\n');const watcher={account:s.account,device:s.device,reply,expires:s.expires};watchers.add(watcher);
    req.raw.on("close",()=>watchers.delete(watcher));
  });
  const housekeeping=setInterval(()=>{
    for(const [key,c]of challenges)if(c.expires<now())challenges.delete(key);
    for(const [key,s]of sessions)if(s.expires<now())sessions.delete(key);
    for(const w of watchers)if(w.expires<=now()||w.reply.raw.destroyed){w.reply.raw.end();watchers.delete(w);}else w.reply.raw.write(": keepalive\n\n");
    for(const [key,map]of typing){for(const [who,time]of map)if(now()-time>6000)map.delete(who);if(!map.size)typing.delete(key);}
    store.run("DELETE FROM rate_buckets WHERE start<?",now()-2*86400000);
    store.run("DELETE FROM proposals WHERE expires<?",now());
    for(const row of store.all("SELECT id FROM groups WHERE pending IS NOT NULL"))void processJob(row.id);
  },20000);housekeeping.unref();
  let checking=false;
  const chainWatch=setInterval(async()=>{
    if(options.checkChain===false||checking||closed)return;checking=true;
    try{for(const g of store.groups().filter(g=>g.kind==="group"&&!g.closed&&!store.pending(g.id))){
      const record=await options.ledger.record(g.id);
      if(closed)return;
      if(!record||!await chatRecordMatches(g,record)){
        // External permission changes cannot be served with stale metadata.
        store.run("UPDATE groups SET pending=?,failure=? WHERE id=?",JSON.stringify({external:true}),"Group permissions changed outside this service. Restore the signed group metadata before continuing.",g.id);notify(g.members.map(m=>m.account));
      }
    }}catch{/* A temporary RPC outage must not erase the durable message service. */}finally{checking=false;}
  },10000);chainWatch.unref();
  app.addHook("preClose",async()=>{closed=true;clearInterval(housekeeping);clearInterval(chainWatch);for(const w of watchers)w.reply.raw.end();watchers.clear();});
  app.addHook("onClose",async()=>{await push?.close();store.close();});
  for(const r of store.all("SELECT id FROM groups WHERE pending IS NOT NULL"))void processJob(r.id);
  return {app,store,notify};
}
