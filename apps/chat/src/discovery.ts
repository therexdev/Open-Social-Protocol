import type { FastifyInstance, FastifyRequest } from "fastify";
import { randomBytes } from "node:crypto";
import { Signer } from "koilib";
import { encodeChatCommand, toBase64url, fromBase64url, chatCommandDigest, validateChatGroup, verifyChatAdmission, chatLedgerState, type ChatGroup } from "@osp/sdk";
import type { ChatStore } from "./store.js";
import type { ChatLedger, AdminJob } from "./ledger.js";
const fail=(statusCode:number,code:string,message:string):never=>{throw Object.assign(Error(message),{statusCode,code});};
const gid=(v:unknown):v is string=>typeof v==="string"&&/^[A-Za-z0-9_-]{43}=$/.test(v);
const token=(v:unknown):v is string=>typeof v==="string"&&/^[A-Za-z0-9_-]{43}$/.test(v);
type Session={account:string;device:string;expires:number};
export function registerDiscovery(app:FastifyInstance,ctx:{base:string;store:ChatStore;ledger:ChatLedger;now:()=>number;auth:(r:FastifyRequest)=>Session;notify:(accounts:string[])=>void;limit:(key:string,max:number,window?:number)=>void;processJob:(id:string)=>Promise<void>}){
  const {base,store,ledger,now,auth,notify,limit,processJob}=ctx;
  store.db.exec(`CREATE TABLE IF NOT EXISTS group_invites(grp TEXT PRIMARY KEY,token TEXT UNIQUE NOT NULL,created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS join_requests(grp TEXT NOT NULL,account TEXT NOT NULL,status TEXT NOT NULL,created INTEGER NOT NULL,PRIMARY KEY(grp,account));
    CREATE INDEX IF NOT EXISTS join_requests_account ON join_requests(account,status);
    CREATE INDEX IF NOT EXISTS groups_discoverable ON groups(json_extract(config,'$.discovery.listed'),id);`);
  function available(){if((ledger.contractVersion??1)<2||!ledger.signAdmission||!ledger.admissionAuthority)fail(503,"upgrade_needed","Group discovery is being updated. Please try again shortly.");}
  function owner(req:FastifyRequest){const s=auth(req),g=store.group((req.params as any).id);if(!g||g.kind!=="group"||g.closed||g.owner!==s.account)fail(404,"not_found","This group is unavailable.");return {s,g:g!};}
  function eligible(g:ChatGroup|undefined,who:string):g is ChatGroup{return !!g&&g.kind==="group"&&!g.closed&&g.revision>0&&!store.blocked(g.owner,who);}
  function visible(g:ChatGroup,who:string){const next=store.pending(g.id)?.group as ChatGroup|undefined;return eligible(g,who)&&(!next||eligible(next,who));}
  function access(g:ChatGroup,who:string,invite:unknown){
    if(!visible(g,who))fail(404,"not_found","This group is unavailable.");
    const next=store.pending(g.id)?.group as ChatGroup|undefined;
    const listed=g.discovery?.listed&&(!next||next.discovery?.listed);
    const linked=g.discovery?.links&&(!next||next.discovery?.links)&&token(invite)&&!!store.get("SELECT 1 FROM group_invites WHERE grp=? AND token=?",g.id,invite);
    if(!listed&&!linked)fail(404,"not_found","This group or invitation is unavailable.");
  }
  function preview(g:ChatGroup,who:string){
    const member=g.members.some(m=>m.account===who)&&!store.get("SELECT 1 FROM left_groups WHERE grp=? AND account=?",g.id,who);
    const r=store.get("SELECT status FROM join_requests WHERE grp=? AND account=?",g.id,who);
    return {id:g.id,name:g.name,description:g.description,picture:g.picture,members:g.members.length,approval:g.discovery?.approval??"manual",state:member?"joined":r?.status==="joined"?"none":r?.status??"none"};
  }
  app.get(`${base}/discover`,async req=>{
    available();const s=auth(req);limit(`discover:${s.account}`,90);const q=String((req.query as any).q??"").trim().slice(0,100).toLocaleLowerCase();
    const after=String((req.query as any).after??"");if(after&&!gid(after))fail(400,"invalid_cursor","Restart the group search.");
    const groups:ReturnType<typeof preview>[]=[];
    for(const row of store.db.prepare("SELECT id,config FROM groups WHERE json_extract(config,'$.discovery.listed')=1 AND id>? ORDER BY id").iterate(after)){
      const g=JSON.parse(String(row.config)) as ChatGroup,next=store.pending(g.id)?.group as ChatGroup|undefined;
      if(!g.discovery?.listed||next&&!next.discovery?.listed||!visible(g,s.account)||q&&!`${g.name} ${g.description}`.toLocaleLowerCase().includes(q))continue;
      groups.push(preview(g,s.account));if(groups.length===31)break;
    }
    return {groups:groups.slice(0,30),next:groups.length>30?groups[29]!.id:undefined};
  });
  app.get(`${base}/invites/:token`,async req=>{
    available();const s=auth(req),value=(req.params as any).token;limit(`discover:${s.account}`,90);
    if(!token(value))fail(404,"not_found","This invitation is unavailable.");
    const r=store.get("SELECT grp FROM group_invites WHERE token=?",value),g=r&&store.group(r.grp);
    if(!g||!g.discovery?.links)fail(404,"not_found","This invitation has expired or was turned off.");
    access(g,s.account,value);return {group:preview(g,s.account)};
  });
  app.get(`${base}/groups/:id/invite`,async req=>{
    available();const s=auth(req),g=store.group((req.params as any).id);
    if(!g||g.kind!=="group"||g.closed)fail(404,"not_found","This group is unavailable.");
    const group=g!;
    if(group.owner!==s.account&&(!visible(group,s.account)||!group.discovery?.listed||!group.discovery.links
      ||!group.members.some(member=>member.account===s.account)
      ||store.get("SELECT 1 FROM left_groups WHERE grp=? AND account=?",group.id,s.account)))fail(404,"not_found","This group is unavailable.");
    // Members may share an existing public invitation. Link administration stays owner-only.
    if(!group.discovery?.links||store.pending(group.id))return {token:null};
    return {token:store.get("SELECT token FROM group_invites WHERE grp=?",group.id)?.token??null};
  });
  app.post(`${base}/groups/:id/invite`,async req=>{
    available();const {s,g}=owner(req);limit(`invite:${s.account}`,30);
    if(!g.discovery?.links||store.pending(g.id))fail(409,"settings_saving","Save and confirm the group’s join-link setting first.");
    const value=randomBytes(32).toString("base64url");store.run("INSERT INTO group_invites(grp,token,created) VALUES(?,?,?) ON CONFLICT(grp) DO UPDATE SET token=excluded.token,created=excluded.created",g.id,value,now());return {token:value};
  });
  app.delete(`${base}/groups/:id/invite`,async req=>{const {g}=owner(req);store.run("DELETE FROM group_invites WHERE grp=?",g.id);return {ok:true};});
  app.get(`${base}/groups/:id/requests`,async req=>{const {g}=owner(req);return {requests:store.all("SELECT account,status,created FROM join_requests WHERE grp=? AND status IN ('pending','joining') ORDER BY created LIMIT 128",g.id)};});
  app.post(`${base}/groups/:id/requests/decline`,async req=>{
    const {g}=owner(req),who=(req.body as any)?.account;
    if(typeof who!=="string")fail(400,"invalid_account","Choose a request.");
    // An already signed/broadcast membership change cannot be undone by hiding its request.
    if(store.pending(g.id)?.group?.members.some((m:any)=>m.account===who))fail(409,"settings_saving","This membership change is already saving.");
    store.run("UPDATE join_requests SET status='declined',created=? WHERE grp=? AND account=?",now(),g.id,who);notify([g.owner,who]);return {ok:true};
  });
  app.post(`${base}/groups/:id/join`,async req=>{
    available();const s=auth(req),g=store.group((req.params as any).id),b=req.body as any;limit(`join:${s.account}`,45);
    if(!g)fail(404,"not_found","This group is unavailable.");access(g!,s.account,b?.invite);
    if(preview(g!,s.account).state==="joined")return {state:"joined",id:g!.id};
    if(g!.members.length>=128)fail(409,"group_full","This group is full.");
    if(!await ledger.registered(s.account))fail(403,"unregistered","Finish creating your Open Social account first.");
    // Re-read after the asynchronous identity lookup; policy may have changed.
    const current=store.group(g!.id)!;access(current,s.account,b?.invite);
    const old=store.get("SELECT status,created FROM join_requests WHERE grp=? AND account=?",current.id,s.account);
    if(old?.status==="declined"&&now()-old.created<86400000)fail(403,"request_declined","Your request was declined. You can request again tomorrow.");
    if(current.members.some(m=>m.account===s.account))return {state:"waiting",id:current.id};
    if(current.members.length>=128)fail(409,"group_full","This group is full.");
    if(current.discovery?.approval!=="automatic"){
      if(!old||!["pending","joining"].includes(old.status)){
        limit(`join-requests:${s.account}`,20,86400000);
        if(Number(store.get("SELECT COUNT(*) AS n FROM join_requests WHERE grp=? AND status='pending'",current.id).n)>=128)fail(429,"requests_full","This group has too many waiting requests. Please try later.");
        store.run("INSERT INTO join_requests(grp,account,status,created) VALUES(?,?,'pending',?) ON CONFLICT(grp,account) DO UPDATE SET status='pending',created=excluded.created",current.id,s.account,now());notify([current.owner,s.account]);
      }
      return {state:old?.status==="joining"?"joining":"pending",id:current.id};
    }
    if(store.pending(current.id))return {state:"waiting",id:current.id};
    if(current.admissionAuthority!==ledger.admissionAuthority)fail(409,"joining_disabled","Ask the owner to save the group’s joining settings again.");
    const next={...current,members:[...current.members,{account:s.account,tags:[]}]};validateChatGroup(next);
    const bytes=await encodeChatCommand(ledger.chainId,ledger.contract,s.account,next,now()+600000),statement=toBase64url(bytes),admissionSignature=await ledger.signAdmission!(bytes);
    const proposal=randomBytes(32).toString("base64url");
    // Keep at most one unsubmitted join proposal per applicant and group.
    store.run("DELETE FROM proposals WHERE grp=? AND actor=?",current.id,s.account);
    store.run("INSERT INTO proposals(id,grp,actor,payload,expires) VALUES(?,?,?,?,?)",proposal,current.id,s.account,JSON.stringify({group:next,statement,admissionSignature,invite:b?.invite}),now()+600000);
    return {state:"prepared",proposal,statement,admissionSignature,id:current.id};
  });
  app.post(`${base}/groups/:id/apply-join`,async req=>{
    available();const s=auth(req),b=req.body as any,p=store.get("SELECT * FROM proposals WHERE id=? AND grp=? AND actor=?",String(b?.proposal??""),(req.params as any).id,s.account);
    if(!p||p.expires<=now())fail(409,"proposal_expired","Please try joining again.");
    const prepared=JSON.parse(p.payload),g=store.group(p.grp);
    if(!g)fail(404,"not_found","This group is unavailable.");access(g!,s.account,prepared.invite);
    if(g!.discovery?.approval!=="automatic"||g!.admissionAuthority!==ledger.admissionAuthority)fail(409,"policy_changed","The group’s joining settings changed. Please try again.");
    const pending=store.pending(g!.id);if(pending?.statement===prepared.statement)return {state:"joining",id:g!.id};
    if(pending||prepared.group.revision!==g!.revision)fail(409,"settings_saving","Another member is joining. Please try again in a moment.");
    const bytes=fromBase64url(prepared.statement);
    if(!await verifyChatAdmission(bytes,prepared.admissionSignature,chatLedgerState(g!)))fail(403,"invalid_admission","This invitation could not be verified.");
    try{if(Signer.recoverAddress(chatCommandDigest(bytes),fromBase64url(b.signature))!==s.account)throw Error();}catch{fail(403,"invalid_signature","Your join request could not be verified.");}
    // No await between this final revision/policy check and publishing the pending job.
    const latest=store.group(g!.id)!;access(latest,s.account,prepared.invite);
    if(store.pending(latest.id)||latest.revision!==g!.revision)fail(409,"settings_saving","Another member is joining. Please try again in a moment.");
    const job:AdminJob={actor:s.account,group:prepared.group,statement:prepared.statement,signature:b.signature,admissionSignature:prepared.admissionSignature,createdAt:now()};
    store.atomic(()=>{
      store.run("UPDATE groups SET pending=?,failure=NULL WHERE id=?",JSON.stringify(job),g!.id);
      store.run("INSERT INTO join_requests(grp,account,status,created) VALUES(?,?,'joining',?) ON CONFLICT(grp,account) DO UPDATE SET status='joining',created=excluded.created",g!.id,s.account,now());
    });notify([g!.owner,s.account]);void processJob(g!.id);return {state:"joining",id:g!.id};
  });
}
