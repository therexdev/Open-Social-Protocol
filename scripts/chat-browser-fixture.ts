/** Local-only test relay. Uses synthetic identities and an in-memory chain adapter. */
import {createChatServer} from "../apps/chat/src/server.ts";
import {chatLedgerState,chatCommandDigest,fromBase64url,toBase64url} from "@osp/sdk";
import {Signer} from "koilib";
import {mkdtempSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
const directory=mkdtempSync(join(tmpdir(),"osp-chat-browser-")),records=new Map<string,any>();
const ledger={chainId:toBase64url(new Uint8Array(34).fill(7)),contract:Signer.fromSeed("chat-browser-contract").getAddress(),registered:async()=>true,record:async(id:string)=>records.get(id),apply:async(job:any)=>{records.set(job.group.id,{revision:job.group.revision+1,state:chatLedgerState(job.group),command_hash:toBase64url(chatCommandDigest(fromBase64url(job.statement)))});}};
const {app}=await createChatServer({db:join(directory,"chat.sqlite"),files:join(directory,"files"),ledger,origins:["http://127.0.0.1:3840"],checkChain:false});
app.get("/__record/:id",async(req)=>records.get((req.params as any).id)??{});
await app.listen({host:"127.0.0.1",port:3841});console.log("Local chat fixture at 127.0.0.1:3841");
