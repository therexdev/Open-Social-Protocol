import Fastify from "fastify";
import cors from "@fastify/cors";
import {createHash,randomBytes} from "node:crypto";
import {Signer,utils} from "koilib";
import {encode,membershipTerms,MEMBERSHIP_PLANS,MEMBERSHIP_TERMS,type MembershipQuote} from "@osp/sdk";
import {MemberStore} from "./store.js";
import type {MemberLedger,MemberConfig} from "./ledger.js";
export interface MemberPrice {usdPerKoin:string;expiresAt:number;observedAt:number;maxPurchaseKoinAtoms:string;maxPurchaseUsdAtoms:string}
export interface MemberPrices {read():Promise<MemberPrice>;status():unknown;refresh?():Promise<void>;close?():Promise<void>|void}
const hash=(value:string)=>createHash("sha256").update(value).digest("hex");
const failure=(message:string,statusCode=400)=>Object.assign(Error(message),{statusCode});
export function membershipQuoteHash(quote:MembershipQuote){return createHash("sha256").update("OSP-MEMBERSHIP-QUOTE-V1").update(encode("token.membership_quote",{...quote})).digest();}
export function sessionHash(value:Record<string,unknown>){return createHash("sha256").update("OSP-MEMBERS-SESSION-V1\0").update(JSON.stringify([value.version,value.purpose,value.serviceUrl,value.chainId,value.identity,value.contract,value.account,value.owner,value.deviceId,value.nonce,value.issuedAt,value.expiresAt,value.sessionExpiresAt])).digest();}
export async function createMemberServer({ledger,prices,signer,dbFile,publicUrl,origins,clock=Date.now}:{ledger:MemberLedger;prices:MemberPrices;signer?:Signer;dbFile:string;publicUrl:string;origins:string[];clock?:()=>number}){
 const url=new URL(publicUrl);if(url.protocol!=="https:"&&url.hostname!=="localhost")throw Error("Secure membership URL required");
 if(!origins.length||origins.some(v=>new URL(v).origin!==v))throw Error("Pin Open Social browser origins");
 const app=Fastify({logger:false,bodyLimit:16384,trustProxy:["127.0.0.1","::1"]}),store=new MemberStore(dbFile),tasks=new Map<string,Promise<unknown>>(),rates=new Map<string,{start:number;count:number}>();
 await app.register(cors,{origin:origins,allowedHeaders:["Content-Type","Authorization"],methods:["GET","POST","OPTIONS"]});
 app.setErrorHandler((error,_req,res)=>{const e=error as {statusCode?:number;message?:string};res.status(e.statusCode||503).send({error:{message:e.statusCode?e.message:"Open Social membership service is temporarily unavailable",code:e.statusCode===401?"membership_auth_required":"membership_unavailable"}});});
 app.addHook("onRequest",async(req,res)=>{
  res.header("Cache-Control","no-store");
  if(req.headers.origin&&!origins.includes(req.headers.origin))throw failure("Open Social origin is not allowed",403);
  const now=clock(),key=req.ip,entry=rates.get(key);if(!entry||now-entry.start>60000){if(rates.size>10000)rates.clear();rates.set(key,{start:now,count:1});}else if(++entry.count>120)throw failure("Membership requests are busy; retry shortly",429);
 });
 const prune=()=>store.write(()=>{store.db.prepare("DELETE FROM challenges WHERE expires<?").run(clock());store.db.prepare("DELETE FROM sessions WHERE expires<?").run(clock());});
 prune();const timer=setInterval(prune,900000);timer.unref();
 const refresh=()=>prices.refresh?.().catch(()=>{});void refresh();const priceTimer=setInterval(refresh,10000);priceTimer.unref();
 app.addHook("onClose",async()=>{clearInterval(timer);clearInterval(priceTimer);await prices.close?.();store.close();});
 function address(value:unknown):asserts value is string{if(typeof value!=="string"||!utils.isChecksumAddress(value))throw failure("Open Social address required");}
 async function access(auth:unknown){
  const token=typeof auth==="string"?/^Bearer (\S+)$/.exec(auth)?.[1]:undefined;if(!token||token.length>256)throw failure("Unlock your Open Social account again",401);
  const row=store.db.prepare("SELECT * FROM sessions WHERE id=? AND expires>?").get(hash(token),clock()) as {account:string;owner:string}|undefined;
  if(!row||await ledger.owner(row.account)!==row.owner)throw failure("Open Social account owner changed; unlock again",401);return row;
 }
 async function configuration():Promise<MemberConfig>{const c=await ledger.configuration();for(const value of [c.identity,c.native_token,c.treasury,c.ai_treasury,c.quote_signer])address(value);if(c.identity!==ledger.identity||c.version!==1)throw failure("Membership contract configuration mismatch",503);return c;}
 app.get("/healthz",async()=>({ok:true,product:"Open Social memberships",scope:"open-social",chainId:ledger.chainId,contract:ledger.contract,quoteSigner:signer?.getAddress()??null,purchasePricing:prices.status()}));
 app.get("/readiness",async(_req,res)=>{
  const pricing=prices.status() as {state?:string};let configuredQuoteSigner:string|null=null,quoteSigningReady=false;
  try{configuredQuoteSigner=(await configuration()).quote_signer;quoteSigningReady=!!signer&&configuredQuoteSigner===signer.getAddress();}catch{}
  const ready=quoteSigningReady&&pricing.state==="ready";return res.status(ready?200:503).send({ready,scope:"open-social",chainId:ledger.chainId,membershipContract:ledger.contract,serviceQuoteSigner:signer?.getAddress()??null,configuredQuoteSigner,quoteSigningReady,purchasePricing:pricing});
 });
 app.get("/capabilities",async()=>({membershipServiceVersion:1,scope:"open-social",chainId:ledger.chainId,identity:ledger.identity,membershipContract:ledger.contract,serviceUrl:publicUrl,quoteSigner:signer?.getAddress()??null,plans:MEMBERSHIP_PLANS,terms:MEMBERSHIP_TERMS,purchasePricing:prices.status()}));
 app.post("/auth/challenge",async(req)=>{
  const b=req.body as {account?:unknown;address?:unknown;deviceId?:unknown};address(b.account);address(b.address);
  if(typeof b.deviceId!=="string"||!/^[a-f0-9]{64}$/.test(b.deviceId))throw failure("Open Social device id required");
  if(await ledger.owner(b.account)!==b.address)throw failure("Open Social owner does not match",403);
  const now=clock(),nonce=randomBytes(32).toString("hex"),value={version:1,purpose:"open-social-membership-session",serviceUrl:publicUrl,chainId:ledger.chainId,identity:ledger.identity,contract:ledger.contract,account:b.account,owner:b.address,deviceId:b.deviceId,nonce,issuedAt:now,expiresAt:now+300000,sessionExpiresAt:now+30*86400000};
  store.db.prepare("INSERT INTO challenges VALUES(?,?,?,?,?)").run(nonce,b.account,b.address,JSON.stringify(value),value.expiresAt);return value;
 });
 app.post("/auth/verify",async(req)=>{
  const b=req.body as {challengeId?:unknown;signature?:unknown};if(typeof b.challengeId!=="string"||typeof b.signature!=="string"||!/^[A-Za-z0-9_-]{86,88}={0,2}$/.test(b.signature))throw failure("Membership account proof required");
  const row=store.db.prepare("SELECT * FROM challenges WHERE id=? AND expires>?").get(b.challengeId,clock()) as {account:string;owner:string;body:string}|undefined;
  if(!row)throw failure("Membership account proof expired",401);const signature=Buffer.from(b.signature,"base64url");
  if(signature.length!==65||Signer.recoverAddress(sessionHash(JSON.parse(row.body)),signature)!==row.owner||await ledger.owner(row.account)!==row.owner)throw failure("Membership account proof does not match",403);
  const token=randomBytes(32).toString("base64url"),expiresAt=JSON.parse(row.body).sessionExpiresAt as number;
  store.write(()=>{if(!store.db.prepare("DELETE FROM challenges WHERE id=?").run(b.challengeId as string).changes)throw failure("Membership account proof already used",409);store.db.prepare("INSERT INTO sessions VALUES(?,?,?,?)").run(hash(token),row.account,row.owner,expiresAt);});
  return {scope:"open-social-memberships",token,expiresAt};
 });
 app.get("/overview",async(req)=>{const who=await access(req.headers.authorization);return {membership:await ledger.list(who.account),purchasePricing:prices.status()};});
 app.post("/membership/quote",async(req)=>{
  const who=await access(req.headers.authorization),b=req.body as {tier:number;months:number;intentId:string};
  if(!/^[A-Za-z0-9._:-]{8,128}$/.test(b.intentId||""))throw failure("Membership purchase intent required");
  const id=hash(JSON.stringify([ledger.chainId,ledger.contract,who.account,who.owner,b.intentId])),request=JSON.stringify([b.tier,b.months]);
  const existing=()=>{const row=store.db.prepare("SELECT * FROM quotes WHERE id=?").get(id) as {request:string;reply:string}|undefined;if(row&&row.request!==request)throw failure("Membership purchase intent already used",409);return row?JSON.parse(row.reply):undefined;};
  const old=existing();if(old)return old;
  if(tasks.has(id)){await tasks.get(id);return existing();}
  const task=(async()=>{
   const c=await configuration();if(!signer||signer.getAddress()!==c.quote_signer)throw failure("The Open Social membership signer is awaiting activation",503);
   const plan=membershipTerms(b.tier,b.months),price=await prices.read(),now=clock(),p=BigInt(price.usdPerKoin);
   if(p<=0n||price.observedAt>now||price.expiresAt<=now)throw failure("Current membership price is unavailable",503);
   const amount=(BigInt(plan.totalCents)*1000000n*100000000n+p-1n)/p;
   if(amount<=1n||amount>=1n<<64n||amount>BigInt(price.maxPurchaseKoinAtoms)||BigInt(plan.totalCents)*1000000n>BigInt(price.maxPurchaseUsdAtoms))throw failure("Membership amount exceeds the verified price limit",503);
   const expires=Math.min(now+60000,price.expiresAt),aiCents=BigInt(plan.monthlyCredits*b.months/10),aiAmount=(amount*aiCents+BigInt(plan.totalCents)-1n)/BigInt(plan.totalCents);
   const quote:MembershipQuote={chain_id:new Uint8Array(Buffer.from(ledger.chainId,"base64url")),contract_id:ledger.contract,account:who.account,payer:who.owner,version:1,tier:b.tier,months:b.months,usd_cents:plan.totalCents,monthly_credits:plan.monthlyCredits,amount:String(amount),ai_amount:String(aiAmount),nonce:randomBytes(32),issued_at:String(now),expires_at:String(expires)};
   const reply={quote:{...quote,chain_id:ledger.chainId,nonce:Buffer.from(quote.nonce).toString("base64url")},signature:Buffer.from(await signer.signHash(membershipQuoteHash(quote))).toString("base64url")};
   store.db.prepare("INSERT OR IGNORE INTO quotes VALUES(?,?,?,?)").run(id,request,JSON.stringify(reply),now);return existing();
  })();tasks.set(id,task);try{return await task;}finally{tasks.delete(id);}
 });
 app.post("/membership/confirm",async(req)=>{const who=await access(req.headers.authorization),b=req.body as {id?:unknown};if(typeof b.id!=="string"||!/^[a-f0-9]{64}$/.test(b.id))throw failure("Membership purchase id required");return ledger.confirm(who.account,b.id);});
 return app;
}
