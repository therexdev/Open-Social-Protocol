import {describe,it,expect,afterEach} from "vitest";
import {mkdtempSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {Signer} from "koilib";
import {MEMBERSHIP_PLANS,type MembershipQuote,type MembershipPurchase} from "@osp/sdk";
import {createMemberServer,sessionHash,membershipQuoteHash,type MemberPrices} from "./server.js";
import type {MemberLedger} from "./ledger.js";
const close:Array<()=>Promise<void>|void>=[];afterEach(async()=>{for(const run of close.splice(0).reverse())await run();});
async function fixture(){
 const root=mkdtempSync(join(tmpdir(),"osp-members-"));close.push(()=>rmSync(root,{recursive:true,force:true}));
 const owner=Signer.fromSeed("isolated-member-owner"),issuer=Signer.fromSeed("isolated-opensocial-issuer"),address=(s:string)=>Signer.fromSeed("isolated-"+s).getAddress();
 const chainId="EiBZK_GGVP0H_fXVAM3j6EAuz3-B-l3ejxRSewi7qIBfSA==",contract=address("contract"),identity=address("identity"),clock={now:1800000000000};let currentOwner=owner.getAddress(),stale=false,key=issuer.getAddress();
 const ledger:MemberLedger={chainId,contract,identity,owner:async()=>currentOwner,configuration:async()=>({identity,native_token:address("native"),treasury:address("treasury"),ai_treasury:address("credit-recipient"),quote_signer:key,version:1}),list:async()=>({values:[],timestamp:String(clock.now)}),confirm:async()=>({state:"pending",values:[],pending:[]})};
 const prices:MemberPrices={status:()=>({scope:"open-social",state:stale?"unavailable":"ready",label:"Uniswap v4 vKOIN/USDT"}),read:async()=>{if(stale)throw Error("price unavailable");return {usdPerKoin:"25000000",observedAt:clock.now-1000,expiresAt:clock.now+60000,maxPurchaseKoinAtoms:"400000000000",maxPurchaseUsdAtoms:"100000000000"};}};
 const create=async()=>{const app=await createMemberServer({ledger,prices,signer:issuer,dbFile:join(root,"members.sqlite"),publicUrl:"https://sponsor.example/api/members",origins:["https://social.example"],clock:()=>clock.now});close.push(()=>app.close());return app;};
 const app=await create(),account=address("account");
 const auth=async()=>{const challenge=await app.inject({method:"POST",url:"/auth/challenge",payload:{account,address:owner.getAddress(),deviceId:"a".repeat(64)}});expect(challenge.statusCode).toBe(200);const q=challenge.json();const reply=await app.inject({method:"POST",url:"/auth/verify",payload:{challengeId:q.nonce,signature:Buffer.from(await owner.signHash(sessionHash(q))).toString("base64url")}});expect(reply.statusCode).toBe(200);return {headers:{authorization:"Bearer "+reply.json().token},challenge:q};};
 return {app,auth,account,owner,issuer,clock,ledger,create,setOwner:(v:string)=>currentOwner=v,setStale:(v:boolean)=>stale=v,setSigner:(v:string)=>key=v};
}
describe("independent Open Social membership service",()=>{
 it("issues a contract-compatible membership quote without any AI account, service or ledger",async()=>{
  const f=await fixture(),auth=await f.auth();const response=await f.app.inject({method:"POST",url:"/membership/quote",...auth,payload:{tier:1,months:1,intentId:"new-membership-one"}});expect(response.statusCode).toBe(200);
  const value=response.json(),q:MembershipQuote={...value.quote,chain_id:new Uint8Array(Buffer.from(value.quote.chain_id,"base64url")),nonce:new Uint8Array(Buffer.from(value.quote.nonce,"base64url"))};
  expect(q.amount).toBe("2800000000");expect(q.ai_amount).toBe("400000000");expect(q.usd_cents).toBe(700);expect(q.monthly_credits).toBe(MEMBERSHIP_PLANS[0].monthlyCredits);
  expect(Signer.recoverAddress(membershipQuoteHash(q),Buffer.from(value.signature,"base64url"))).toBe(f.issuer.getAddress());
  expect(Number(q.expires_at)-Number(q.issued_at)).toBe(60000);
  const capability=(await f.app.inject("/capabilities")).json();expect(capability.scope).toBe("open-social");expect(capability.wallet).toBeUndefined();expect(capability.credits).toBeUndefined();
 });
 it("concurrent requests and a restart preserve the same signed intent without another payment",async()=>{
  const f=await fixture(),auth=await f.auth(),request={method:"POST" as const,url:"/membership/quote",headers:auth.headers,payload:{tier:3,months:12,intentId:"durable-membership-one"}};
  const replies=await Promise.all(Array.from({length:8},()=>f.app.inject(request)));expect(new Set(replies.map(r=>r.body)).size).toBe(1);expect(replies[0]!.statusCode).toBe(200);
  await f.app.close();const restarted=await f.create();expect((await restarted.inject(request)).body).toBe(replies[0]!.body);
 });
 it("never issues through a changed owner, wrong signer or stale price; public membership status remains available",async()=>{
  const f=await fixture(),auth=await f.auth(),request={method:"POST" as const,url:"/membership/quote",headers:auth.headers,payload:{tier:1,months:1,intentId:"unavailable-price-one"}};
  f.setStale(true);expect((await f.app.inject(request)).statusCode).toBe(503);expect((await f.app.inject({url:"/overview",headers:auth.headers})).statusCode).toBe(200);
  f.setStale(false);f.setSigner(f.owner.getAddress());expect((await f.app.inject(request)).statusCode).toBe(503);
  f.setOwner(f.issuer.getAddress());expect((await f.app.inject(request)).statusCode).toBe(401);
 });
 it("binds proof to this service and purpose, prevents proof replay and rejects other browser origins",async()=>{
  const f=await fixture(),auth=await f.auth();const signature=Buffer.from(await f.owner.signHash(sessionHash(auth.challenge))).toString("base64url");
  expect((await f.app.inject({method:"POST",url:"/auth/verify",payload:{challengeId:auth.challenge.nonce,signature}})).statusCode).toBe(401);
  expect((await f.app.inject({url:"/capabilities",headers:{origin:"https://other.example"}})).statusCode).toBe(403);
  const changed={...auth.challenge,serviceUrl:"https://other.example"};expect(Buffer.from(sessionHash(changed)).equals(sessionHash(auth.challenge))).toBe(false);
 });
 it("rejects changed terms on an already signed intent",async()=>{
  const f=await fixture(),auth=await f.auth(),request={method:"POST" as const,url:"/membership/quote",headers:auth.headers,payload:{tier:1,months:1,intentId:"same-intent-terms"}};
  expect((await f.app.inject(request)).statusCode).toBe(200);expect((await f.app.inject({...request,payload:{...request.payload,tier:2}})).statusCode).toBe(409);
 });
});
