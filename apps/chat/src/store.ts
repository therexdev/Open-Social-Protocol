import { DatabaseSync } from "node:sqlite";
import { dirname } from "node:path";
import { mkdirSync } from "node:fs";
import { channelCan, type ChatGroup, type ChatDevice, type ChatWireEvent } from "@osp/sdk";

export class ChatStore {
  readonly db: DatabaseSync;
  constructor(path: string) {
    if(path!==":memory:") mkdirSync(dirname(path),{recursive:true,mode:0o700});
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS join_requests(grp TEXT NOT NULL,account TEXT NOT NULL,status TEXT NOT NULL,created INTEGER NOT NULL,PRIMARY KEY(grp,account));
      CREATE TABLE IF NOT EXISTS groups(id TEXT PRIMARY KEY, config TEXT NOT NULL, pending TEXT, failure TEXT);
      CREATE TABLE IF NOT EXISTS devices(id TEXT PRIMARY KEY, account TEXT NOT NULL, record TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
      CREATE INDEX IF NOT EXISTS devices_account ON devices(account,active);
      CREATE TABLE IF NOT EXISTS prekeys(device TEXT NOT NULL,id TEXT NOT NULL,record TEXT NOT NULL,claimant TEXT,claim TEXT,PRIMARY KEY(device,id));
      CREATE INDEX IF NOT EXISTS prekeys_claim ON prekeys(device,claimant,claim);
      CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT UNIQUE NOT NULL,grp TEXT NOT NULL,channel TEXT NOT NULL,sender TEXT NOT NULL,device TEXT NOT NULL,kind TEXT NOT NULL,target TEXT,session TEXT NOT NULL,payload TEXT NOT NULL,created INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS events_room ON events(grp,channel,seq);
      CREATE INDEX IF NOT EXISTS events_target ON events(grp,channel,target,seq);
      CREATE INDEX IF NOT EXISTS events_session ON events(grp,channel,session,seq);
      CREATE TABLE IF NOT EXISTS access(grp TEXT NOT NULL,channel TEXT NOT NULL,account TEXT NOT NULL,active INTEGER NOT NULL,start INTEGER NOT NULL,read_seq INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(grp,channel,account));
      CREATE TABLE IF NOT EXISTS blocks(account TEXT NOT NULL,peer TEXT NOT NULL,PRIMARY KEY(account,peer));
      CREATE TABLE IF NOT EXISTS left_groups(account TEXT NOT NULL,grp TEXT NOT NULL,PRIMARY KEY(account,grp));
      CREATE TABLE IF NOT EXISTS preferences(account TEXT NOT NULL,grp TEXT NOT NULL,value TEXT NOT NULL,PRIMARY KEY(account,grp));
      CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY,grp TEXT NOT NULL,channel TEXT NOT NULL,owner TEXT NOT NULL,size INTEGER NOT NULL,digest TEXT NOT NULL,location TEXT NOT NULL,created INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS links(id TEXT PRIMARY KEY,account TEXT NOT NULL,source TEXT,target TEXT NOT NULL,status TEXT NOT NULL,created INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS history_copies(id TEXT PRIMARY KEY,link TEXT NOT NULL,target TEXT NOT NULL,payload TEXT NOT NULL,created INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS rate_buckets(key TEXT PRIMARY KEY,start INTEGER NOT NULL,count INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS proposals(id TEXT PRIMARY KEY,grp TEXT NOT NULL,actor TEXT NOT NULL,payload TEXT NOT NULL,expires INTEGER NOT NULL);
    `);
  }
  all(sql:string,...args:any[]):any[]{ return this.db.prepare(sql).all(...args); }
  get(sql:string,...args:any[]):any { return this.db.prepare(sql).get(...args); }
  run(sql:string,...args:any[]) { return this.db.prepare(sql).run(...args); }
  atomic<T>(f:()=>T):T { this.db.exec("BEGIN IMMEDIATE");try { const v=f();this.db.exec("COMMIT");return v; }catch(e){this.db.exec("ROLLBACK");throw e;} }
  lastSequence():number { return Number(this.get("SELECT COALESCE(MAX(seq),0) AS n FROM events").n); }
  group(id:string):ChatGroup|undefined { const row=this.get("SELECT config FROM groups WHERE id=?",id);return row?JSON.parse(row.config):undefined; }
  groups():ChatGroup[] { return this.all("SELECT config FROM groups").map(r=>JSON.parse(r.config)); }
  pending(id:string):any { const r=this.get("SELECT pending FROM groups WHERE id=?",id);return r?.pending?JSON.parse(r.pending):undefined; }
  setGroup(g:ChatGroup):void {
    this.atomic(()=>{
      const after=this.lastSequence();
      this.run("INSERT INTO groups(id,config) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET config=excluded.config,pending=NULL,failure=NULL",g.id,JSON.stringify(g));
      for(const m of g.members) {
        const r=this.get("SELECT status FROM join_requests WHERE grp=? AND account=?",g.id,m.account);
        if(r&&["pending","joining"].includes(r.status)){this.run("DELETE FROM left_groups WHERE grp=? AND account=?",g.id,m.account);this.run("UPDATE join_requests SET status='joined' WHERE grp=? AND account=?",g.id,m.account);}
      }
      const active=new Set<string>();
      for(const c of g.channels) for(const m of g.members) if(channelCan(g,c,m.account,"view")) {
        active.add(`${c.id}:${m.account}`);
        const old=this.get("SELECT active FROM access WHERE grp=? AND channel=? AND account=?",g.id,c.id,m.account);
        if(!old) this.run("INSERT INTO access(grp,channel,account,active,start,read_seq) VALUES(?,?,?,1,?,?)",g.id,c.id,m.account,after,after);
        else if(!old.active) this.run("UPDATE access SET active=1,start=?,read_seq=? WHERE grp=? AND channel=? AND account=?",after,after,g.id,c.id,m.account);
      }
      for(const old of this.all("SELECT channel,account FROM access WHERE grp=? AND active=1",g.id)) if(!active.has(`${old.channel}:${old.account}`)) this.run("UPDATE access SET active=0 WHERE grp=? AND channel=? AND account=?",g.id,old.channel,old.account);
    });
  }
  blocked(a:string,b:string):boolean { return !!this.get("SELECT 1 FROM blocks WHERE (account=? AND peer=?) OR (account=? AND peer=?)",a,b,b,a); }
  devices(accounts:string[]):ChatDevice[] { return accounts.flatMap(a=>this.all("SELECT record FROM devices WHERE account=? AND active=1 ORDER BY id",a).map(r=>JSON.parse(r.record))); }
  event(row:any):ChatWireEvent { return {...JSON.parse(row.payload),sequence:Number(row.seq),receivedAt:Number(row.created)}; }
  close(){this.db.close();}
}
