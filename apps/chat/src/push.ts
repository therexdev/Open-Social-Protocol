import {sendNotification,type PushSubscription} from "web-push";
import type {ChatStore} from "./store.js";
import {notificationText, type ChatGroup} from "@osp/sdk";

export interface PushConfig { publicKey:string; privateKey:string; subject:string; indexerUrl?:string; indexerToken?:string }
interface PushNotice {title:string;body:string;url:string;tag:string}
interface ActivityCursor {account:string;cursor:number;notifications?:(PushNotice&{id:number})[]}
function validActivityCursor(row:any,accounts:string[],after?:Record<string,number>):row is ActivityCursor {
  if(!row||!accounts.includes(row.account)||!Number.isSafeInteger(row.cursor)||row.cursor<0)return false;
  if(row.notifications===undefined)return true;
  if(!Array.isArray(row.notifications)||row.notifications.length>50)return false;
  let previous=after?.[row.account]??-1;
  for(const notice of row.notifications){
    if(!notice||!Number.isSafeInteger(notice.id)||notice.id<=previous||notice.id>row.cursor)return false;
    if(["title","body","url","tag"].some(key=>typeof notice[key]!=="string"||notice[key].length>1000))return false;
    previous=notice.id;
  }
  return !row.notifications.length||previous===row.cursor;
}
export function chatPushNotice(group:ChatGroup,channel:ChatGroup["channels"][number]):PushNotice {
  const room=notificationText(channel.name,"General",80),name=notificationText(group.name,"your group",100);
  return {title:"Open Social · New message",body:group.kind==="direct"?"You have a new private message.":`New message in ${name} · #${room}.`,url:`/chats?group=${encodeURIComponent(group.id)}&channel=${encodeURIComponent(channel.id)}`,tag:`opensocial-chat-${group.id}-${channel.id}`};
}
export function validSubscription(value:any):value is PushSubscription {
  try {
    const u=new URL(value?.endpoint);
    // Web Push is a server-side request: accept only browser push services.
    const allowed=u.hostname==="fcm.googleapis.com"||u.hostname==="updates.push.services.mozilla.com"||u.hostname.endsWith(".push.services.mozilla.com")||u.hostname.endsWith(".push.apple.com")||u.hostname==="web.push.apple.com"||u.hostname.endsWith(".notify.windows.com");
    const decode=(s:unknown,n:number)=>typeof s==="string"&&/^[A-Za-z0-9_-]+={0,2}$/.test(s)&&Buffer.from(s,"base64url").length===n;
    return allowed&&u.protocol==="https:"&&!u.port&&!u.username&&!u.password&&!u.hash&&u.href.length<=2048&&decode(value.keys?.p256dh,65)&&decode(value.keys?.auth,16);
  }catch{return false;}
}
/** Durable event alerts; chat bursts coalesce within their own room. No chat plaintext. */
export class PushDelivery {
  private timer?:ReturnType<typeof setInterval>; private busy=false;
  constructor(private store:ChatStore,readonly config:PushConfig,private send=sendNotification,private now=Date.now){
    store.db.exec(`CREATE TABLE IF NOT EXISTS push_devices(device TEXT PRIMARY KEY,account TEXT NOT NULL,subscription TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 0,pending TEXT,attempts INTEGER NOT NULL DEFAULT 0,next_attempt INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS push_cursors(account TEXT PRIMARY KEY,cursor INTEGER NOT NULL);`);
    store.db.exec(`CREATE TABLE IF NOT EXISTS push_pending(device TEXT NOT NULL,tag TEXT NOT NULL,payload TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 1,attempts INTEGER NOT NULL DEFAULT 0,next_attempt INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(device,tag));
      CREATE INDEX IF NOT EXISTS push_pending_ready ON push_pending(next_attempt);
      INSERT OR IGNORE INTO push_pending(device,tag,payload,revision,attempts,next_attempt) SELECT device,'opensocial-activity',pending,revision,attempts,next_attempt FROM push_devices WHERE pending IS NOT NULL;
      UPDATE push_devices SET pending=NULL WHERE pending IS NOT NULL;`);
  }
  start(){this.timer=setInterval(()=>void this.flush(),5000);this.timer.unref();}
  async subscribe(account:string,device:string,subscription:PushSubscription){
    if(!validSubscription(subscription))throw Object.assign(Error("Unsupported notification subscription"),{statusCode:400});
    const hasDevices=!!this.store.get("SELECT 1 FROM push_devices WHERE account=?",account);
    const baseline=hasDevices?[]:await this.cursors([account]);
    // An endpoint belongs to only one active account/device on this installation.
    this.store.atomic(()=>{
      this.store.run("DELETE FROM push_pending WHERE device=? OR device IN (SELECT device FROM push_devices WHERE json_extract(subscription,'$.endpoint')=?)",device,subscription.endpoint);
      this.store.run("DELETE FROM push_devices WHERE json_extract(subscription,'$.endpoint')=?",subscription.endpoint);
      this.store.run("INSERT OR REPLACE INTO push_devices(device,account,subscription) VALUES(?,?,?)",device,account,JSON.stringify(subscription));
    });
    if(baseline.length)this.store.run("INSERT INTO push_cursors VALUES(?,?) ON CONFLICT(account) DO UPDATE SET cursor=excluded.cursor",account,baseline[0]!.cursor);
  }
  remove(account:string,device:string){this.store.atomic(()=>{if(!this.has(account,device))return;this.store.run("DELETE FROM push_pending WHERE device=?",device);this.store.run("DELETE FROM push_devices WHERE device=? AND account=?",device,account);});}
  has(account:string,device:string){return !!this.store.get("SELECT 1 FROM push_devices WHERE device=? AND account=?",device,account);}
  enqueue(accounts:string[],url="/notifications",body="You have new activity on OpenSocial.",details:Partial<Pick<PushNotice,"title"|"tag">>={}){
    const title=notificationText(details.title,"OpenSocial",120),tag=notificationText(details.tag,"opensocial-activity",250);
    for(const account of new Set(accounts))this.store.run(`INSERT INTO push_pending(device,tag,payload,next_attempt) SELECT device,?,?,? FROM push_devices WHERE account=?
      ON CONFLICT(device,tag) DO UPDATE SET payload=excluded.payload,revision=push_pending.revision+1,attempts=0,next_attempt=excluded.next_attempt`,tag,JSON.stringify({title,body:notificationText(body,"You have new activity on OpenSocial.",240),url,tag,account}),this.now()+1500,account);
  }
  async cursors(accounts:string[],after?:Record<string,number>):Promise<ActivityCursor[]>{
    if(!this.config.indexerUrl||!this.config.indexerToken)return [];
    const response=await fetch(`${this.config.indexerUrl.replace(/\/$/, "")}/internal/push/activity`,{method:"POST",headers:{authorization:`Bearer ${this.config.indexerToken}`,"content-type":"application/json"},body:JSON.stringify({accounts,...(after&&{after})}),signal:AbortSignal.timeout(5000),redirect:"error"});
    if(!response.ok)throw Error("Activity notifications are temporarily unavailable");
    const value=await response.json() as any;
    if(!Array.isArray(value.cursors)||value.cursors.length!==accounts.length||value.cursors.some((r:any)=>!validActivityCursor(r,accounts,after))||new Set(value.cursors.map((r:any)=>r.account)).size!==accounts.length)throw Error("Invalid activity cursors");
    return value.cursors;
  }
  async poll(){
    const accounts=this.store.all("SELECT DISTINCT account FROM push_devices").map(r=>r.account);
    for(let start=0;start<accounts.length;start+=100){
      const batch=accounts.slice(start,start+100),after:Record<string,number>={};
      for(const account of batch){const previous=this.store.get("SELECT cursor FROM push_cursors WHERE account=?",account);if(previous)after[account]=previous.cursor;}
      const latest=await this.cursors(batch,after);
      for(const activity of latest){
        const {account,cursor}=activity;
        const previous=this.store.get("SELECT cursor FROM push_cursors WHERE account=?",account)?.cursor;
        this.store.atomic(()=>{
          if(previous!==undefined&&cursor>previous){
            if(activity.notifications)for(const n of activity.notifications)this.enqueue([account],n.url,n.body,n);
            else this.enqueue([account]); // Compatible with indexers awaiting the detail update.
          }
          this.store.run("INSERT INTO push_cursors VALUES(?,?) ON CONFLICT(account) DO UPDATE SET cursor=excluded.cursor",account,cursor);
        });
      }
    }
  }
  async flush(){
    if(this.busy)return;this.busy=true;
    try{
      try{await this.poll();}catch{/* Indexer maintenance must not interrupt chat notifications. */}
      this.store.run("DELETE FROM push_devices WHERE device NOT IN (SELECT id FROM devices WHERE active=1)");
      this.store.run("DELETE FROM push_pending WHERE device NOT IN (SELECT device FROM push_devices)");
      const rows=this.store.all("SELECT q.*,d.subscription FROM push_pending q JOIN push_devices d ON d.device=q.device WHERE q.next_attempt<=? ORDER BY q.next_attempt LIMIT 20",this.now());
      await Promise.allSettled(rows.map(async row=>{
        try{
          await this.send(JSON.parse(row.subscription),row.payload,{TTL:86400,urgency:"normal",timeout:10000,vapidDetails:{subject:this.config.subject,publicKey:this.config.publicKey,privateKey:this.config.privateKey}});
          this.store.run("DELETE FROM push_pending WHERE device=? AND tag=? AND revision=? AND payload=?",row.device,row.tag,row.revision,row.payload);
        }catch(e){
          if([404,410].includes(Number((e as any).statusCode)))this.store.atomic(()=>{if(this.store.get("SELECT subscription FROM push_devices WHERE device=?",row.device)?.subscription===row.subscription){this.store.run("DELETE FROM push_pending WHERE device=?",row.device);this.store.run("DELETE FROM push_devices WHERE device=?",row.device);}});
          else this.store.run("UPDATE push_pending SET attempts=attempts+1,next_attempt=? WHERE device=? AND tag=? AND revision=? AND payload=?",this.now()+Math.min(3600000,30000*2**Math.min(row.attempts,7)),row.device,row.tag,row.revision,row.payload);
        }
      }));
    }finally{this.busy=false;}
  }
  async close(){clearInterval(this.timer);while(this.busy)await new Promise(r=>setTimeout(r,20));}
}
