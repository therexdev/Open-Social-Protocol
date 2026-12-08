import {DatabaseSync} from "node:sqlite";
import {mkdirSync,chmodSync,lstatSync} from "node:fs";
import {dirname} from "node:path";
export class MemberStore {
 readonly db:DatabaseSync;
 constructor(file:string){
  mkdirSync(dirname(file),{recursive:true,mode:0o700});
  const dir=lstatSync(dirname(file));if(!dir.isDirectory()||dir.isSymbolicLink()||(dir.mode&0o022))throw Error("Protected membership state directory required");
  this.db=new DatabaseSync(file);chmodSync(file,0o600);
  this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;
   CREATE TABLE IF NOT EXISTS challenges(id TEXT PRIMARY KEY,account TEXT NOT NULL,owner TEXT NOT NULL,body TEXT NOT NULL,expires INTEGER NOT NULL);
   CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,account TEXT NOT NULL,owner TEXT NOT NULL,expires INTEGER NOT NULL);
   CREATE TABLE IF NOT EXISTS quotes(id TEXT PRIMARY KEY,request TEXT NOT NULL,reply TEXT NOT NULL,created INTEGER NOT NULL);`);
 }
 write<T>(run:()=>T):T{this.db.exec("BEGIN IMMEDIATE");try{const result=run();this.db.exec("COMMIT");return result;}catch(error){this.db.exec("ROLLBACK");throw error;}}
 close(){this.db.close();}
}
