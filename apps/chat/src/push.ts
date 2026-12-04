import {sendNotification,type PushSubscription} from "web-push";
import type {ChatStore} from "./store.js";

export interface PushConfig { publicKey:string; privateKey:string; subject:string; indexerUrl?:string; indexerToken?:string }
export function validSubscription(value:any):value is PushSubscription {
  try {
    const u=new URL(value?.endpoint);
    // Web Push is a server-side request: accept only browser push services.
    const allowed=u.hostname==="fcm.googleapis.com"||u.hostname==="updates.push.services.mozilla.com"||u.hostname.endsWith(".push.services.mozilla.com")||u.hostname.endsWith(".push.apple.com")||u.hostname==="web.push.apple.com"||u.hostname.endsWith(".notify.windows.com");
    const decode=(s:unknown,n:number)=>typeof s==="string"&&/^[A-Za-z0-9_-]+={0,2}$/.test(s)&&Buffer.from(s,"base64url").length===n;
    return allowed&&u.protocol==="https:"&&!u.port&&!u.username&&!u.password&&!u.hash&&u.href.length<=2048&&decode(value.keys?.p256dh,65)&&decode(value.keys?.auth,16);
  }catch{return false;}
}
/** One durable, coalesced notification per device. Never store or send chat plaintext. */
export class PushDelivery {
  private timer?:ReturnType<typeof setInterval>; private busy=false;
  constructor(private store:ChatStore,readonly config:PushConfig,private send=sendNotification,private now=Date.now){
    store.db.exec(`CREATE TABLE IF NOT EXISTS push_devices(device TEXT PRIMARY KEY,account TEXT NOT NULL,subscription TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 0,pending TEXT,attempts INTEGER NOT NULL DEFAULT 0,next_attempt INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS push_cursors(account TEXT PRIMARY KEY,cursor INTEGER NOT NULL);`);

  }
  start(){this.timer=setInterval(()=>void this.flush(),5000);this.timer.unref();}
  async subscribe(account:string,device:string,subscription:PushSubscription){
    if(!validSubscription(subscription))throw Object.assign(Error("Unsupported notification subscription"),{statusCode:400});
    const hasDevices=!!this.store.get("SELECT 1 FROM push_devices WHERE account=?",account);
    const baseline=hasDevices?[]:await this.cursors([account]);
    // An endpoint belongs to only one active account/device on this installation.
    this.store.run("DELETE FROM push_devices WHERE json_extract(subscription,'$.endpoint')=?",subscription.endpoint);
    this.store.run("INSERT OR REPLACE INTO push_devices(device,account,subscription) VALUES(?,?,?)",device,account,JSON.stringify(subscription));
    if(baseline.length)this.store.run("INSERT INTO push_cursors VALUES(?,?) ON CONFLICT(account) DO UPDATE SET cursor=excluded.cursor",account,baseline[0]!.cursor);
  }
  remove(account:string,device:string){this.store.run("DELETE FROM push_devices WHERE device=? AND account=?",device,account);}
  has(account:string,device:string){return !!this.store.get("SELECT 1 FROM push_devices WHERE device=? AND account=?",device,account);}
  enqueue(accounts:string[],url="/notifications",body="You have new activity on OpenSocial."){
    for(const account of new Set(accounts))this.store.run("UPDATE push_devices SET pending=?,revision=revision+1,attempts=0,next_attempt=? WHERE account=?",JSON.stringify({title:"OpenSocial",body,url,tag:"opensocial-activity",account}),this.now()+1500,account);
  }
  async cursors(accounts:string[]):Promise<{account:string;cursor:number}[]>{
    if(!this.config.indexerUrl||!this.config.indexerToken)return [];
    const response=await fetch(`${this.config.indexerUrl.replace(/\/$/, "")}/internal/push/activity`,{method:"POST",headers:{authorization:`Bearer ${this.config.indexerToken}`,"content-type":"application/json"},body:JSON.stringify({accounts}),signal:AbortSignal.timeout(5000),redirect:"error"});
    if(!response.ok)throw Error("Activity notifications are temporarily unavailable");
    const value=await response.json() as any;
    if(!Array.isArray(value.cursors)||value.cursors.length!==accounts.length||value.cursors.some((r:any)=>!accounts.includes(r.account)||!Number.isSafeInteger(r.cursor)||r.cursor<0))throw Error("Invalid activity cursors");
    return value.cursors;
  }
  async poll(){
    const accounts=this.store.all("SELECT DISTINCT account FROM push_devices").map(r=>r.account);
    for(let start=0;start<accounts.length;start+=100){
      const latest=await this.cursors(accounts.slice(start,start+100));
      for(const {account,cursor} of latest){
        const previous=this.store.get("SELECT cursor FROM push_cursors WHERE account=?",account)?.cursor;
        this.store.atomic(()=>{if(previous!==undefined&&cursor>previous)this.enqueue([account]);this.store.run("INSERT INTO push_cursors VALUES(?,?) ON CONFLICT(account) DO UPDATE SET cursor=excluded.cursor",account,cursor);});
      }
    }
  }
  async flush(){
    if(this.busy)return;this.busy=true;
    try{
      try{await this.poll();}catch{/* Indexer maintenance must not interrupt chat notifications. */}
      this.store.run("DELETE FROM push_devices WHERE device NOT IN (SELECT id FROM devices WHERE active=1)");
      const rows=this.store.all("SELECT * FROM push_devices WHERE pending IS NOT NULL AND next_attempt<=? LIMIT 20",this.now());
      await Promise.allSettled(rows.map(async row=>{
        try{
          await this.send(JSON.parse(row.subscription),row.pending,{TTL:86400,urgency:"normal",timeout:10000,vapidDetails:{subject:this.config.subject,publicKey:this.config.publicKey,privateKey:this.config.privateKey}});
          this.store.run("UPDATE push_devices SET pending=NULL,attempts=0 WHERE device=? AND revision=?",row.device,row.revision);
        }catch(e){
          if([404,410].includes(Number((e as any).statusCode)))this.store.run("DELETE FROM push_devices WHERE device=? AND subscription=?",row.device,row.subscription);
          else this.store.run("UPDATE push_devices SET attempts=attempts+1,next_attempt=? WHERE device=? AND revision=?",this.now()+Math.min(3600000,30000*2**Math.min(row.attempts,7)),row.device,row.revision);
        }
      }));
    }finally{this.busy=false;}
  }
  async close(){clearInterval(this.timer);while(this.busy)await new Promise(r=>setTimeout(r,20));}
}
