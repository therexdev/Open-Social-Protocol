import {Signer,utils} from "koilib";
import {ABIS} from "@osp/proto";
import {encode,decode,fromBase64url,toBase64url,membershipTerms,membershipPurchaseOperations,walletBalance,type ProtocolClient,type MembershipQuote,type MembershipPurchase} from "@osp/sdk";
import {EncryptedStore,deriveAesKey} from "../../vault/encryptedStore";
import {defaultStorage} from "../../vault/storage";
import type {Session} from "../../vault/store";
import {sha256} from "../../util/bytes";
import {submitAction,withAccountSubmission,type SubmitContext} from "../../tx/submit";
import {walletTransferStore,checkWalletTransfer,transferOutcomeUnknown,type PendingWalletTransfer} from "../wallet/walletService";
import type {PaymentReview} from "../../tx/paymentReview";
const base=(import.meta.env.VITE_OSP_MEMBERS_URL||"https://sponsor.opensocial.online/api/members").replace(/\/+$/,"");
const hex=(value:Uint8Array)=>Array.from(value,n=>n.toString(16).padStart(2,"0")).join("");
const concat=(a:Uint8Array,b:Uint8Array)=>{const value=new Uint8Array(a.length+b.length);value.set(a);value.set(b,a.length);return value;};
interface MemberPending {id:string;transfer:PendingWalletTransfer}
interface MemberState {deviceId:string;token?:string;expiresAt?:number;pending?:MemberPending}
export interface MemberOverview {membership:{values:MembershipPurchase[];timestamp?:string};purchasePricing?:{label:string;state:string}|null;pricingError?:string}
export class MemberClient {
 private abort=new AbortController();private authenticating?:Promise<void>;private capabilities?:Record<string,any>;
 constructor(readonly session:Session,readonly protocol:ProtocolClient,readonly store:EncryptedStore<MemberState>,public state:MemberState,readonly payments:EncryptedStore<MemberPending>){}
 static async create(session:Session,protocol:ProtocolClient){
  const url=new URL(base);if(url.protocol!=="https:"&&url.hostname!=="localhost")throw Error("Open Social memberships require a secure service URL");
  const scope=`osp-members-v1:${protocol.chainId}:${session.identity.account}:${session.identity.signer.getAddress()}`,key=await deriveAesKey(session.identity.seed,`${scope}:auth:${base}`),paymentKey=await deriveAesKey(session.identity.seed,`${scope}:payment`);
  const store=new EncryptedStore<MemberState>(defaultStorage(),`osp.web.${scope}.auth:${base}`,key),payments=new EncryptedStore<MemberPending>(defaultStorage(),`osp.web.${scope}.payment`,paymentKey),state:MemberState=await store.load()||{deviceId:hex(crypto.getRandomValues(new Uint8Array(32)))};
  const old=state.pending;state.pending=await payments.load();if(!state.pending&&old){await payments.save(old);state.pending=old;}
  if(!state.pending){
   const saved=await (await walletTransferStore(session,protocol)).load(),call=saved?.transaction.operations?.[1]?.call_contract;
   if(saved&&call?.contract_id===protocol.deployment.contracts.token.address&&call.entry_point===ABIS.token.methods.purchase_membership!.entry_point){
    const args=decode("token.purchase_membership_arguments",fromBase64url(call.args)) as unknown as {quote:MembershipQuote};
    if(args.quote.account===session.identity.account&&args.quote.payer===session.identity.signer.getAddress()){state.pending={id:hex(args.quote.nonce),transfer:saved};await payments.save(state.pending);}
   }
  }
  const client=new MemberClient(session,protocol,store,state,payments);await client.saveAuth();return client;
 }
 close(){this.abort.abort();this.state={deviceId:""};}
 private async saveAuth(){this.abort.signal.throwIfAborted();const {pending,...state}=this.state;await this.store.save(state);}
 private async raw(path:string,body?:unknown,token?:string){
  this.abort.signal.throwIfAborted();
  const response=await fetch(base+path,{method:body===undefined?"GET":"POST",credentials:"omit",cache:"no-store",redirect:"error",signal:AbortSignal.any([this.abort.signal,AbortSignal.timeout(path==="/membership/quote"?120000:30000)]),headers:{...(body===undefined?{}:{"Content-Type":"application/json"}),...(token?{Authorization:`Bearer ${token}`}:{})},body:body===undefined?undefined:JSON.stringify(body)});
  const value=await response.json();if(!response.ok)throw Object.assign(Error(value?.error?.message||"Open Social memberships are temporarily unavailable"),{status:response.status});return value;
 }
 private async authenticate(){
  if(this.state.token&&(this.state.expiresAt||0)>Date.now()+60000)return;if(this.authenticating)return this.authenticating;
  this.authenticating=(async()=>{
   const c=this.capabilities=await this.raw("/capabilities"),identity=this.session.identity,owner=identity.signer.getAddress();
   if(c.membershipServiceVersion!==1||c.scope!=="open-social"||c.serviceUrl!==base||c.chainId!==this.protocol.chainId||c.identity!==this.protocol.deployment.contracts.identity.address||c.membershipContract!==this.protocol.deployment.contracts.token.address)throw Error("Membership service does not match this Open Social network");
   const q=await this.raw("/auth/challenge",{account:identity.account,address:owner,deviceId:this.state.deviceId});
   if(q.version!==1||q.purpose!=="open-social-membership-session"||q.serviceUrl!==base||q.chainId!==c.chainId||q.identity!==c.identity||q.contract!==c.membershipContract||q.account!==identity.account||q.owner!==owner||q.deviceId!==this.state.deviceId||!/^[a-f0-9]{64}$/.test(q.nonce)||Math.abs(q.issuedAt-Date.now())>60000||q.expiresAt!==q.issuedAt+300000||q.sessionExpiresAt!==q.issuedAt+30*86400000)throw Error("Open Social membership account proof failed validation");
   const data=[q.version,q.purpose,q.serviceUrl,q.chainId,q.identity,q.contract,q.account,q.owner,q.deviceId,q.nonce,q.issuedAt,q.expiresAt,q.sessionExpiresAt];
   const digest=await sha256(new TextEncoder().encode("OSP-MEMBERS-SESSION-V1\0"+JSON.stringify(data))),signature=await identity.signer.signHash(digest);
   const value=await this.raw("/auth/verify",{challengeId:q.nonce,signature:toBase64url(signature)});
   if(value.scope!=="open-social-memberships"||typeof value.token!=="string"||value.expiresAt!==q.sessionExpiresAt)throw Error("Unexpected membership account session");
   this.state.token=value.token;this.state.expiresAt=value.expiresAt;await this.saveAuth();
  })();try{await this.authenticating;}finally{this.authenticating=undefined;}
 }
 private async call(path:string,body?:unknown){await this.authenticate();try{return await this.raw(path,body,this.state.token);}catch(e){if((e as {status?:number}).status===401){delete this.state.token;await this.saveAuth();}throw e;}}
 async overview():Promise<MemberOverview>{
  const membership=await this.protocol.reads.token.get_membership({account:this.session.identity.account});
  try{const c=await this.raw("/capabilities");return {membership:{values:membership?.values||[],timestamp:membership?.timestamp===undefined?undefined:String(membership.timestamp)},purchasePricing:c.purchasePricing};}
  catch{return {membership:{values:membership?.values||[],timestamp:membership?.timestamp===undefined?undefined:String(membership.timestamp)},purchasePricing:null,pricingError:"Membership purchasing is temporarily unavailable. Existing memberships remain active."};}
 }
 async membershipQuote(tier:number,months:number):Promise<PaymentReview>{
  const plan=membershipTerms(tier,months),value=await this.call("/membership/quote",{tier,months,intentId:crypto.randomUUID()}),raw=value.quote;
  const quote:MembershipQuote={...raw,chain_id:fromBase64url(raw.chain_id),nonce:fromBase64url(raw.nonce)},now=Date.now(),owner=this.session.identity.signer.getAddress();
  if(raw.chain_id!==this.protocol.chainId||quote.contract_id!==this.protocol.deployment.contracts.token.address||quote.account!==this.session.identity.account||quote.payer!==owner||quote.version!==1||quote.tier!==tier||quote.months!==months||quote.usd_cents!==plan.totalCents||quote.monthly_credits!==plan.monthlyCredits||quote.nonce.length!==32||!/^\d{1,20}$/.test(quote.amount)||BigInt(quote.amount)<=1n||BigInt(quote.amount)>=1n<<64n||!/^\d{1,16}$/.test(quote.issued_at)||!/^\d{1,16}$/.test(quote.expires_at)||!Number.isSafeInteger(Number(quote.issued_at))||!Number.isSafeInteger(Number(quote.expires_at))||Number(quote.expires_at)<=Number(quote.issued_at)||Number(quote.issued_at)>now+30000||Number(quote.expires_at)<=now||Number(quote.expires_at)-Number(quote.issued_at)>300000)throw Error("Membership quote changed or expired");
  const cfg=(await this.protocol.reads.token.get_membership_config({}))?.value;if(!cfg||cfg.identity!==this.protocol.deployment.contracts.identity.address)throw Error("Membership configuration is unavailable");
  const digest=await sha256(concat(new TextEncoder().encode("OSP-MEMBERSHIP-QUOTE-V1"),encode("token.membership_quote",{...quote}))),signature=fromBase64url(value.signature);
  if(signature.length!==65||Signer.recoverAddress(digest,signature)!==cfg.quote_signer)throw Error("Membership quote signer does not match the Open Social contract");
  return {kind:"membership",id:hex(quote.nonce),amount:quote.amount,totalCents:plan.totalCents,expiresAt:Number(quote.expires_at),label:`${plan.name} membership`,operations:await membershipPurchaseOperations(this.protocol,quote,signature)};
 }
 async confirm(id:string){return this.call("/membership/confirm",{id});}
 async pay(review:PaymentReview,ctx:SubmitContext){
  if(review.kind!=="membership")throw Error("Open Social membership purchase required");if(this.state.pending)throw Error("Check your pending membership purchase first");
  const wallet=await walletTransferStore(this.session,this.protocol);let saved:PendingWalletTransfer|undefined;
  try{await submitAction({...ctx,payment:"self-only"},review.operations,{label:`Buying ${review.label}`,success:"Membership payment included; checking confirmation",waitForReceipt:true,
   beforeSubmit:async()=>{if(await wallet.load()||await this.payments.load())throw Error("Check your pending wallet transaction first");if(review.expiresAt<=Date.now())throw Error("Membership quote expired; review a new price");const balance=await walletBalance(this.protocol,"native",this.session.identity.account,ctx.signer.getAddress());if(BigInt(balance.available)<BigInt(review.amount))throw Error("Add enough KOIN to your Open Social wallet first");},
   beforeBroadcast:async transaction=>{saved={account:this.session.identity.account,to:ctx.signer.getAddress(),amount:review.amount,all:false,balance:await walletBalance(this.protocol,"native",this.session.identity.account,ctx.signer.getAddress()),transaction,createdAt:Date.now()};this.state.pending={id:review.id,transfer:saved};await this.payments.save(this.state.pending);await wallet.save(saved);}});
  }catch(error){if(saved&&!transferOutcomeUnknown(error))await withAccountSubmission(ctx,async()=>{if((await wallet.load())?.transaction.id===saved!.transaction.id)await wallet.clear();if((await this.payments.load())?.transfer.transaction.id===saved!.transaction.id){await this.payments.clear();this.state.pending=await this.payments.load();}});throw error;}
  return this.reconcile(ctx);
 }
 async reconcile(ctx:SubmitContext){
  const p=await this.payments.load();this.state.pending=p;if(!p)return "";const wallet=await walletTransferStore(this.session,this.protocol),status=await checkWalletTransfer(ctx,p.transfer,wallet);
  if(status==="pending")return "Your membership payment is awaiting confirmation. It will not be sent again.";
  const clear=()=>withAccountSubmission(ctx,async()=>{if((await this.payments.load())?.transfer.transaction.id===p.transfer.transaction.id){await this.payments.clear();this.state.pending=await this.payments.load();}});
  if(status==="reverted"){await clear();throw Error("The membership payment was rejected. No membership was purchased.");}
  const result=await this.confirm(p.id);if(result.state!=="finalized")return "Membership payment received; final confirmation is pending.";
  await clear();return "Membership purchase confirmed.";
 }
}
