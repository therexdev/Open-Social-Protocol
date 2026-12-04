import {timingSafeEqual} from "node:crypto";
import type {FastifyInstance} from "fastify";
import type {IndexerDb} from "./db.js";
/** Private server-to-server cursor feed. No public activity or message bodies. */
export function registerPushActivity(app:FastifyInstance,db:IndexerDb,token:string|undefined){
  if(!token||token.length<32)return;
  app.post('/internal/push/activity',async(req,reply)=>{
    const supplied=Buffer.from(req.headers.authorization??""),expected=Buffer.from(`Bearer ${token}`);
    if(supplied.length!==expected.length||!timingSafeEqual(supplied,expected))return reply.code(401).send({error:"Unauthorized"});
    const accounts=(req.body as any)?.accounts;
    if(!Array.isArray(accounts)||accounts.length>100||accounts.some(a=>typeof a!=="string"||!/^[1-9A-HJ-NP-Za-km-z]{24,40}$/.test(a)))return reply.code(400).send({error:"Invalid accounts"});
    reply.header('Cache-Control','no-store');
    return {cursors:accounts.map(account=>({account,cursor:Number(db.get<{n:number}>("SELECT COALESCE(MAX(id),0) AS n FROM notifications WHERE account=?",account)?.n??0)}))};
  });
}
