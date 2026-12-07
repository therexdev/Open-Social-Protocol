import type {TransactionJson,TransactionReceipt} from "@osp/sdk";
import { afterEach, expect, it, vi } from "vitest";
import Fastify, { type FastifyInstance } from "fastify";
import { DatabaseSync } from "node:sqlite";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registerPublicationJobs, type PublicationJobDeps } from "./publicationJobs.js";
import { SponsorRefusal } from "./validate.js";
const clean: Array<()=>Promise<void>>=[];
afterEach(async()=>{for(const fn of clean.splice(0).reverse())await fn();});
async function setup(db:DatabaseSync,deps:PublicationJobDeps){
 const app=Fastify();app.setErrorHandler((error,_request,reply)=>reply.status(error instanceof SponsorRefusal?error.status:500).send({error:(error as Error).message}));
 const close=await registerPublicationJobs(app,db,deps);await app.ready();clean.push(async()=>{await close();await app.close();});return app;
}
function schema(db:DatabaseSync){db.exec("CREATE TABLE IF NOT EXISTS media_files(hash TEXT PRIMARY KEY,cid TEXT,size INTEGER); CREATE TABLE IF NOT EXISTS media_uploads(id TEXT PRIMARY KEY,token TEXT,account TEXT,hash TEXT,size INTEGER,received INTEGER,completed INTEGER,expires INTEGER)");}
const ref={id:"receipt",token:"a".repeat(64),hash:"digest",size:33};
const tx={id:"exact-signed-transaction",header:{payer:"payer",payee:"owner"},operations:[],signatures:["original-signature"]};
const deps=()=>({validate:vi.fn(async()=>({account:"owner"})),broadcast:vi.fn(async(transaction:TransactionJson)=>({transaction,receipt:{id:transaction.id!} as TransactionReceipt})),confirmed:vi.fn(async()=>undefined as boolean|undefined)});
const send=(app:FastifyInstance,uploads:unknown[]=[ref])=>app.inject({method:"POST",url:"/v1/publication-jobs",payload:{transaction:tx,uploads}});
async function wait(check:()=>boolean){for(let n=0;n<100;n++){if(check())return;await new Promise(resolve=>setTimeout(resolve,10));}throw Error("worker did not run");}
it("acknowledges a durable job only after all original bytes are received, and binds upload ownership",async()=>{
 const db=new DatabaseSync(":memory:");schema(db);clean.push(async()=>db.close());const app=await setup(db,deps());
 db.prepare("INSERT INTO media_uploads VALUES(?,?,?,?,?,?,?,?)").run(ref.id,ref.token,"owner",ref.hash,33,32,0,0);
 expect((await send(app)).statusCode).toBe(400);
 db.prepare("UPDATE media_uploads SET received=33,completed=2,account='someone-else'").run();expect((await send(app)).statusCode).toBe(400);
 db.prepare("UPDATE media_uploads SET account='owner'").run();const accepted=(await send(app)).json();expect(accepted.safeToClose).toBe(true);expect(accepted.state).toBe("waiting");
 expect((await app.inject({method:"GET",url:`/v1/publication-jobs/${tx.id}`,headers:{"x-osp-job-token":"wrong"}})).statusCode).toBe(400);
 expect((await send(app)).json().token).toBe(accepted.token);expect((db.prepare("SELECT COUNT(*) AS n FROM publication_jobs").get() as {n:number}).n).toBe(1);
});
it("survives a service restart and relays only the original signed bytes after storage confirms",async()=>{
 const folder=await mkdtemp(join(tmpdir(),"osp-job-restart-"));clean.push(()=>rm(folder,{recursive:true,force:true}));const file=join(folder,"jobs.sqlite");
 const db=new DatabaseSync(file);schema(db);db.prepare("INSERT INTO media_uploads VALUES(?,?,?,?,?,?,?,?)").run(ref.id,ref.token,"owner",ref.hash,33,33,2,0);
 const first=deps(),app=await setup(db,first);await send(app);expect(first.broadcast).not.toHaveBeenCalled();await clean.pop()!();db.close();
 const restored=new DatabaseSync(file);clean.push(async()=>restored.close());restored.prepare("INSERT INTO media_files VALUES(?,?,?)").run(ref.hash,"https://stored.example/osp/digest",ref.size);
 const second={...deps(),now:()=>Date.now()+6000};await setup(restored,second);await wait(()=>second.broadcast.mock.calls.length===1);
 expect(second.broadcast).toHaveBeenCalledWith(tx);
 expect((restored.prepare("SELECT transaction_json FROM publication_jobs").get() as {transaction_json:string}).transaction_json).toBe(JSON.stringify(tx));
});
it("never broadcasts when signed publication validation fails",async()=>{
 const db=new DatabaseSync(":memory:");schema(db);clean.push(async()=>db.close());const dependencies=deps();dependencies.validate.mockRejectedValueOnce(new SponsorRefusal("invalid_signature","invalid signer"));
 const app=await setup(db,dependencies);expect((await send(app,[])).statusCode).toBe(400);expect(dependencies.broadcast).not.toHaveBeenCalled();
});
