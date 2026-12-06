import {timingSafeEqual} from "node:crypto";
import type {FastifyInstance} from "fastify";
import type {IndexerDb} from "./db.js";
import {decodeProfileUri, notificationPreview} from "@osp/sdk";
import {notifications} from "./queries.js";
/** Authenticated event summaries. Never include post bodies, key packages or chat text. */
export function registerPushActivity(app:FastifyInstance,db:IndexerDb,token:string|undefined){
  if(!token||token.length<32)return;
  app.post('/internal/push/activity',async(req,reply)=>{
    const supplied=Buffer.from(req.headers.authorization??""),expected=Buffer.from(`Bearer ${token}`);
    if(supplied.length!==expected.length||!timingSafeEqual(supplied,expected))return reply.code(401).send({error:"Unauthorized"});
    const accounts=(req.body as any)?.accounts,after=(req.body as any)?.after;
    if(!Array.isArray(accounts)||accounts.length>100||accounts.some(a=>typeof a!=="string"||!/^[1-9A-HJ-NP-Za-km-z]{24,40}$/.test(a)))return reply.code(400).send({error:"Invalid accounts"});
    if(after!==undefined&&(!after||typeof after!=="object"||Array.isArray(after)||Object.entries(after).some(([account,cursor])=>!accounts.includes(account)||!Number.isSafeInteger(cursor)||Number(cursor)<0)))return reply.code(400).send({error:"Invalid activity cursors"});
    reply.header('Cache-Control','no-store');
    return {notificationDetailsVersion:1,cursors:accounts.map(account=>{
      const latest=Number(db.get<{n:number}>("SELECT COALESCE(MAX(id),0) AS n FROM notifications WHERE account=?",account)?.n??0);
      // No cursor means a new subscription: establish a baseline without replaying old alerts.
      if(after?.[account]===undefined)return {account,cursor:latest};
      const items=notifications(db,account,Number(after[account]),50).items;
      return {account,cursor:items.length?Number(items.at(-1)!.id):latest,notifications:items.map(n=>{
        const identity=db.get<{profile_uri:string}>("SELECT profile_uri FROM identities WHERE account=?",n.actor);
        return {id:Number(n.id),...notificationPreview(n,decodeProfileUri(identity?.profile_uri)?.display_name)};
      })};
    })};
  });
}
