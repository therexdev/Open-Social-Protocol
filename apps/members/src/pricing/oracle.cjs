"use strict";
// Open Social's independent market reader. No AI service, token, account,
// signature, database, runtime configuration or credit contract is involved.
const V=require("./validation.cjs"),{V4HistoryReader,usdtObservation}=require("./reader.cjs"),{PurchasePriceCache,hash}=require("./cache.cjs");
const PIN=require("./policy.json"),{MARKET}=require("./market.cjs");
class MembershipPriceOracle {
 constructor({cacheFile="",clock=Date.now,fetchImpl=fetch,config=PIN}={}){
  this.config=structuredClone(config);this.config.policy=V.config(this.config.policy);
  this.clock=clock;this.abort=new AbortController();this.readers=this.config.rpcUrls.map(rpcUrl=>new V4HistoryReader({rpcUrl,clock,fetchImpl,intervalMs:500}));
  if(this.readers.length!==2||new Set(this.readers.map(r=>new URL(r.url).hostname)).size!==2)throw Error("Two independent public RPC hosts required");
  this.store=new PurchasePriceCache(cacheFile,hash(["OSP-MEMBERS-PRICE-CACHE-V1",this.config,MARKET]));this.cache=null;this.nextRefresh=0;this.pending=null;this.saved=false;
  const cached=this.store.load();try{this.validate(cached);this.cache=cached;this.saved=true;}catch{}
 }
 validate(saved){
  const now=this.clock(),c=this.config;
  if(!saved||!Number.isSafeInteger(saved.savedAt)||saved.savedAt>now)throw Error("No current saved price");
  const stable=usdtObservation(saved.usdt.observation,{feed:c.usdtFeed,source:c.policy.usdtSource,policy:c.policy,anchor:saved.snapshot});
  if(JSON.stringify(stable)!==JSON.stringify(saved.usdt))throw Error("Saved price evidence changed");
  return V.validate({policy:c.policy,snapshot:saved.snapshot,usdt:stable,now});
 }
 discard(){this.cache=null;this.store.invalidate();}
 async refresh(){
  this.abort.signal.throwIfAborted();if(this.pending)return this.pending;
  if(this.clock()<this.nextRefresh){try{this.validate(this.cache);return;}catch{}}
  const c=this.config,signal=this.abort.signal;
  this.pending=(async()=>{
   const heads=await Promise.all(this.readers.map(r=>r.finalized(c.policy,signal))),anchor=heads.reduce((a,b)=>a.number<b.number?a:b);
   await Promise.all(this.readers.map(r=>r.canonical(anchor,signal)));
   if(this.cache?.snapshot.hash===anchor.hash){this.validate(this.cache);this.saved=false;this.nextRefresh=this.clock()+60000;return;}
   await Promise.all(this.readers.map(r=>r.market(anchor,signal)));
   const snapshots=await Promise.all(this.readers.map(r=>r.observation(anchor,c.policy.minProbeUsdtAtoms,signal,"usdt-to-vkoin")));
   if(JSON.stringify(snapshots[0])!==JSON.stringify(snapshots[1]))throw Error("Price providers disagree");
   const stable=await Promise.all(this.readers.map(r=>r.usdt({feed:c.usdtFeed,source:c.policy.usdtSource,policy:c.policy,anchor,signal})));
   if(JSON.stringify(stable[0])!==JSON.stringify(stable[1]))throw Error("USD feed providers disagree");
   await Promise.all(this.readers.map(r=>r.canonical(anchor,signal)));
   const next={snapshot:snapshots[0],usdt:stable[0],savedAt:this.clock()};this.validate(next);signal.throwIfAborted();
   this.store.save(next);this.cache=next;this.saved=false;this.nextRefresh=this.clock()+60000;
  })().catch(error=>{
   if(signal.aborted)throw error;
   if(error.code==="PRICE_RPC_UNAVAILABLE"||["TimeoutError","AbortError"].includes(error.name)){
    try{this.validate(this.cache);this.saved=true;this.nextRefresh=this.clock()+30000;return;}catch{}
   }
   this.discard();throw error;
  }).finally(()=>{this.pending=null;});return this.pending;
 }
 async read(){
  this.abort.signal.throwIfAborted();try{return this.validate(this.cache);}catch{}
  await this.refresh();return this.validate(this.cache);
 }
 status(){
  let value;try{value=this.validate(this.cache);}catch{}
  return {scope:"open-social",source:"uniswap-v4-vkoin-usdt",label:"Uniswap v4 vKOIN/USDT",poolId:MARKET.poolId,state:value?"ready":this.pending?"loading":"unavailable",
   windowSeconds:this.config.policy.windowSeconds,observedAt:value?.observedAt??null,expiresAt:value?.expiresAt??null,restartCacheVersion:1,usingSavedPrice:this.saved};
 }
 async close(){this.abort.abort(Error("Membership price reader stopped"));await this.pending?.catch(()=>{});}
}
module.exports={MembershipPriceOracle};
