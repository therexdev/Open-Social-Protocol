import type { ChatAttachment } from "./chatMedia";
import {imageAtoms,type ImageOptions} from "./imageOptions";
import { Signer, Serializer, utils, type OperationJson } from "koilib";
import { fromBase64url, toBase64url, encode, membershipPurchaseOperations, membershipTerms, walletBalance, type ProtocolClient, type MembershipQuote } from "@osp/sdk";
import { deriveAesKey, EncryptedStore } from "../../vault/encryptedStore";
import { defaultStorage } from "../../vault/storage";
import type { Session } from "../../vault/store";
import { sha256 } from "../../util/bytes";
import { submitAction, withAccountSubmission, type SubmitContext } from "../../tx/submit";
import { checkWalletTransfer, transferOutcomeUnknown, walletTransferStore, type PendingWalletTransfer } from "../wallet/walletService";
import prepaidAbi from "./prepaid-usd-abi.json";
import { kaiRequest } from "./request";

const PIN = {
  native: import.meta.env.VITE_OSP_KAI_NATIVE || "19GYjDBVXU7keLbYvMLazsGQn3GTWHjHkK",
  credits: import.meta.env.VITE_OSP_KAI_CREDITS || "18QmSHrMszxmYPaDB1jxzY35vYDcG6aomN",
  verifier: import.meta.env.VITE_OSP_KAI_VERIFIER || "1HdgLvVRbvrwnF547sbEbmSu5USTu7Gy1K",
  masterNode: import.meta.env.VITE_OSP_KAI_TREASURY || "15CM9Qr4GKREDgqnyXJ8tckPj2biERTM1T",
};
const service = (import.meta.env.VITE_OSP_KAI_URL || "https://credits.koinosai.com").replace(/\/$/, "");
type Json = Record<string, any>;
export interface KaiMessage { image?: {id:string;prompt:string;size?:string}; attachments?: Array<{name:string;kind:"image"|"document"}>; role: "user" | "assistant"; content: string; finishReason?: string; model?: string }
export interface KaiImage {size?:string;id:string;prompt:string;model:string;createdAt:number}
export interface KaiImageFile extends KaiImage {dataUri:string}
export interface KaiSavedChat {
  id: string; title: string; createdAt: number; updatedAt: number;
  messages: KaiMessage[]; pendingChat?: KaiState["pendingChat"]; model?: string; draft?: string;
  syncedRevision?: number; syncedHash?: string; deleted?: boolean;
}
export interface KaiState {
  pendingChatImage?: {imageId?:string;chatId:string;text:string;attachments?:KaiMessage["attachments"]};
  pendingImage?: ImageOptions & {id:string;model:string;prompt:string;linkedToken?:string;linkedWallet?:string|null};
  lastImage?: {id:string;prompt:string;dataUri:string;size?:string};
  importedImage?: string;
  deviceId: string; token?: string; expiresAt?: number;
  messages: KaiMessage[]; usePurchased: boolean; search: boolean;
  pendingChat?: { chatPolicy?: 2; id: string; messages: KaiMessage[]; model: string; search: boolean; usePurchased: boolean; linkedToken?: string; linkedWallet?: string | null };
  pendingPayment?: { kind: "membership" | "credits"; id: string; transfer: PendingWalletTransfer };
  linkedToken?: string; linkedWallet?: string | null;
  savedChats?: KaiSavedChat[]; activeChatId?: string; model?: string; draft?: string;
  historyInitialized?: boolean;
}
export interface KaiOverview {
  purchasePricing?: { source:string; label:string; state:string } | null;
  imageModels?: {model:string;label:string;available:boolean;freeEligible:boolean;creditsPerImage:string;imageEditingVersion?:number;sizes?:{size:string;creditsAtoms:string;creditsPerImage:string}[];referenceCredits?:string}[];
  credits: { free: {available:string;resetAt:number}; membership:{available:string;resetAt:number|null}; purchased:{available:string}; available:string };
  membership: { values: Json[]; pending:string[]; unavailable?:string };
  models: {model:string;available:boolean;label?:string;displayName?:string;contextTokens?:number;maxOutput?:number}[];
  usage: {id:string;at:number;credits:string;free:string;membership:string;purchased:string;model:string}[];
  search: boolean;
}
const hex = (b: Uint8Array) => [...b].map(n => n.toString(16).padStart(2,"0")).join("");
const validImageBytes=(value:unknown):value is string=>typeof value==="string"&&value.length<=40*1024*1024&&/^iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(value);
const validImage=(value:KaiImage)=>value&&/^[a-f0-9]{64}$/.test(value.id)&&typeof value.prompt==="string"&&value.prompt.length<=4000&&value.model==="akash-flux2-klein-4b"&&Number.isSafeInteger(value.createdAt)&&value.createdAt>=0;
const concat = (...values: Uint8Array[]) => {const all=new Uint8Array(values.reduce((n,b)=>n+b.length,0));let at=0;for(const b of values){all.set(b,at);at+=b.length;}return all;};
export const creditNumber = (atoms: string = "0") => (Number(atoms)/100000).toLocaleString(undefined,{maximumFractionDigits:2});
export const usd = (cents:number) => (cents/100).toLocaleString("en-US",{style:"currency",currency:"USD",maximumFractionDigits:2});

/** Only the unlocked OSP vault owns these short-lived, wallet-scoped credentials. */
export class KaiClient {
  private authenticating?: Promise<void>;
  private overviewRequest?: Promise<KaiOverview>;
  private readonly abort = new AbortController();
  private closed=false;
  private sending=false;
  private saving:Promise<void>=Promise.resolve();
  private syncing?:Promise<void>;
  private syncTimer?:ReturnType<typeof setTimeout>;
  private syncAgain=false;
  syncStatus:"local"|"syncing"|"synced"|"offline"|"update-required"="local";
  syncError="";
  onHistoryChange?:()=>void;
  private imageCache=new Map<string,KaiImageFile>();
  private imageReads=new Map<string,Promise<KaiImageFile>>();
  get chatBusy(){return this.sending;}
  capabilities!: Json;
  constructor(readonly session:Session, readonly protocol:ProtocolClient, readonly store:EncryptedStore<KaiState>, public state:KaiState, readonly payments?:EncryptedStore<NonNullable<KaiState["pendingPayment"]>>) {this.initChats();}
  static async create(session:Session,protocol:ProtocolClient) {
    const u=new URL(service);if(u.protocol!=="https:" && !["localhost","127.0.0.1"].includes(u.hostname))throw new Error("KAI requires a secure service URL.");
    const scope=`kai:${service}:${protocol.chainId}:${session.identity.account}:${session.identity.signer.getAddress()}`;
    const key=await deriveAesKey(session.identity.seed,scope), store=new EncryptedStore<KaiState>(defaultStorage(),`osp.web.${scope}`,key);
    const payments=new EncryptedStore<NonNullable<KaiState["pendingPayment"]>>(defaultStorage(),`osp.web.${scope}.payment`,key);
    const state=await store.load() || {deviceId:hex(crypto.getRandomValues(new Uint8Array(32))),messages:[],usePurchased:false,search:false};
    const saved=await payments.load();
    if(!saved && state.pendingPayment)await payments.save(state.pendingPayment);
    state.pendingPayment=saved || state.pendingPayment;
    const client=new KaiClient(session,protocol,store,state,payments);await client.save();return client;
  }
  close(){this.closed=true;clearTimeout(this.syncTimer);this.onHistoryChange=undefined;this.abort.abort();this.imageCache.clear();this.imageReads.clear();this.state={deviceId:"",messages:[],usePurchased:false,search:false};}
  private initChats(){
    // Migrate the original single conversation, including its exact pending
    // request, before allowing New chat. No existing conversation is discarded.
    if(!this.state.savedChats)this.state.savedChats=[];
    const current=this.state.savedChats.find(c=>c.id===this.state.activeChatId&&!c.deleted);
    if(current){this.state.messages=current.messages;this.state.pendingChat=current.pendingChat;this.state.model=current.model;this.state.draft=current.draft;return;}
    const now=Date.now(),id=crypto.randomUUID();this.state.activeChatId=id;
    this.state.savedChats.push({id,title:"",createdAt:now,updatedAt:now,messages:this.state.messages,pendingChat:this.state.pendingChat,model:this.state.model,draft:this.state.draft});
  }
  private captureChat(){
    const current=this.state.savedChats?.find(c=>c.id===this.state.activeChatId);if(!current)return;
    if(current.messages!==this.state.messages || current.pendingChat!==this.state.pendingChat || current.draft!==this.state.draft)current.updatedAt=Date.now();
    Object.assign(current,{messages:this.state.messages,pendingChat:this.state.pendingChat,model:this.state.model,draft:this.state.draft});
  }
  chatTitle(chat:KaiSavedChat){return chat.title || (chat.messages[0]?.content || chat.pendingChat?.messages[0]?.content || chat.draft || "New chat").replace(/\s+/g," ").trim().slice(0,80);}
  savedChats(){this.captureChat();return [...this.state.savedChats || []].filter(c=>!c.deleted&&(c.messages.length || c.pendingChat || c.draft)).sort((a,b)=>b.updatedAt-a.updatedAt);}
  async newChat(){
    if(this.sending||this.state.pendingChatImage)throw new Error("Recover the current reply before opening another chat.");
    this.captureChat();if(!this.state.messages.length&&!this.state.pendingChat&&!this.state.draft)return;
    this.state.activeChatId=undefined;this.state.messages=[];this.state.pendingChat=undefined;this.state.draft="";this.initChats();await this.save();this.syncSoon();
  }
  async selectChat(id:string){
    if(this.sending||this.state.pendingChatImage)throw new Error("Recover the current reply before opening another chat.");
    const next=this.state.savedChats?.find(c=>c.id===id&&!c.deleted);if(!next)throw new Error("That saved chat is unavailable.");
    this.captureChat();this.state.activeChatId=id;this.initChats();await this.save();
  }
  async renameChat(id:string,title:string){
    const chat=this.state.savedChats?.find(c=>c.id===id);if(!chat)throw new Error("That saved chat is unavailable.");
    chat.title=title.trim().slice(0,80);chat.updatedAt=Date.now();await this.save();this.syncSoon();
  }
  async deleteChat(id:string){
    if(this.sending)throw new Error("Wait for this reply before deleting a chat.");
    this.captureChat();const chat=this.state.savedChats?.find(c=>c.id===id);
    if(chat?.pendingChat)throw new Error("Recover or cancel that chat's saved request before deleting it.");
    if(chat){chat.deleted=true;chat.updatedAt=Date.now();chat.messages=[];chat.title="";chat.draft=undefined;chat.model=undefined;}
    if(this.state.activeChatId===id){this.state.activeChatId=undefined;this.state.messages=[];this.state.pendingChat=undefined;this.state.draft="";this.initChats();}
    await this.save();this.syncSoon();
  }
  /** Refresh the active view after a sync merge, without starting a new request. */
  restoreChatView(){
    if(this.state.savedChats?.find(c=>c.id===this.state.activeChatId)?.deleted){this.state.activeChatId=undefined;this.state.messages=[];this.state.pendingChat=undefined;this.state.draft="";}
    this.initChats();
  }
  private syncSoon(){if(this.closed)return;clearTimeout(this.syncTimer);this.syncTimer=setTimeout(()=>void this.syncChats(),800);}
  async syncChats(){
    if(this.closed)return;if(this.syncing){this.syncAgain=true;return this.syncing;}
    const task=(async()=>{
      await this.authenticate();
      if(this.capabilities.chatHistoryVersion!==1){this.syncStatus="update-required";return;}
      this.syncStatus="syncing";this.syncError="";this.onHistoryChange?.();
      const {syncHistory}=await import("./historySync");await syncHistory(this);
      this.syncStatus="synced";
    })().catch(e=>{if(!this.closed){this.syncStatus="offline";this.syncError=(e as Error).message;}}).finally(()=>{
      this.syncing=undefined;this.onHistoryChange?.();if(this.syncAgain){this.syncAgain=false;this.syncSoon();}
    });this.syncing=task;return task;
  }
  async save(){
    if(this.closed)throw new Error("Unlock your Open Social account again.");this.captureChat();
    const {pendingPayment,...state}=this.state,snapshot=structuredClone(state);
    // Encryption is asynchronous; serialize snapshots so an older completion
    // cannot overwrite the newest saved conversation or pending request.
    const task=this.saving.catch(()=>{}).then(()=>{if(this.closed)throw new Error("Unlock your Open Social account again.");return this.store.save(snapshot);});
    this.saving=task;await task;
  }
  private async raw(path:string,body?:unknown,token?:string,id?:string):Promise<any> {
    if(this.closed)throw new Error("Unlock your Open Social account again.");
    return kaiRequest(service,path,{method:body===undefined?"GET":"POST",credentials:"omit",redirect:"error",
      headers:{...(body!==undefined?{"Content-Type":"application/json"}:{}),...(token?{Authorization:`Bearer ${token}`,"X-OSP-Account":this.session.identity.account}:{}),...(id?{"Idempotency-Key":id}:{})},
      body:body===undefined?undefined:JSON.stringify(body)},this.abort.signal);
  }
  private async authenticate() {
    if(this.authenticating)return this.authenticating;
    this.authenticating=(async()=>{
      const c=this.capabilities ||= await this.raw("/capabilities"), address=this.session.identity.signer.getAddress();
      if(c.chainId!==this.protocol.chainId || c.identity!==this.protocol.deployment.contracts.identity.address || c.membershipContract!==this.protocol.deployment.contracts.token.address || c.token!==PIN.native || c.credits!==PIN.credits || c.verifier!==PIN.verifier || c.masterNode!==PIN.masterNode || c.wallet.serviceOrigin!==new URL(service).origin || c.wallet.target.chainId!==this.protocol.chainId || c.wallet.target.credits!==PIN.credits)throw new Error("KAI is not configured for the selected Open Social network.");
      if(this.state.token && (this.state.expiresAt || 0)>Date.now()+60000)return;
      const challenge=await this.raw("/auth/challenge",{account:this.session.identity.account,address,deviceId:this.state.deviceId});
      const t=challenge.target;
      if(challenge.schema!==1 || challenge.purpose!=="wallet-credit-session" || challenge.serviceOrigin!==c.wallet.serviceOrigin || challenge.schedulerUrl!==c.wallet.schedulerUrl || JSON.stringify(t)!==JSON.stringify(c.wallet.target) || challenge.address!==address || challenge.deviceId!==this.state.deviceId || challenge.freeOnly!==false || !/^[a-f0-9]{64}$/.test(challenge.nonce) || Math.abs(challenge.issuedAt-Date.now())>60000 || challenge.expiresAt!==challenge.issuedAt+300000 || challenge.sessionExpiresAt!==challenge.issuedAt+30*86400000)throw new Error("KAI account proof failed validation.");
      const digest=await sha256(new TextEncoder().encode(JSON.stringify(["KAI-WALLET-CREDIT-SESSION-V1",1,challenge.purpose,challenge.serviceOrigin,challenge.schedulerUrl,t.chainId,t.credits,t.creditsHash,t.domain,t.policyHash,address,this.state.deviceId,false,challenge.nonce,challenge.issuedAt,challenge.expiresAt,challenge.sessionExpiresAt])));
      const signature=await this.session.identity.signer.signHash(digest);
      const result=await this.raw("/auth/verify",{challengeId:challenge.nonce,signature:btoa(String.fromCharCode(...signature))});
      if(result.scope!=="wallet-credits" || result.freeOnly!==false)throw new Error("KAI returned an unexpected credit session.");
      this.state.token=result.token;this.state.expiresAt=result.expiresAt;await this.save();
    })();try{await this.authenticating;}finally{this.authenticating=undefined;}
  }
  async call<T=Json>(path:string,body?:unknown,id?:string):Promise<T> {
    await this.authenticate();try{return await this.raw(path,body,this.state.token,id);}catch(error){
      if((error as {status?:number}).status===401){this.state.token=undefined;await this.save();}
      throw error;
    }
  }
  async overview(){
    if(this.overviewRequest)return this.overviewRequest;
    this.overviewRequest=(async()=>{if(this.payments)this.state.pendingPayment=await this.payments.load();return this.call<KaiOverview>("/overview");})();
    try{return await this.overviewRequest;}finally{this.overviewRequest=undefined;}
  }
  async generateImage(prompt:string,linked=false,options:ImageOptions={}) {
    if(this.sending)throw new Error("Wait for the current KAI request to finish.");this.sending=true;
    try {
      if(!this.state.pendingImage) {
        if(!prompt.trim() || prompt.length>4000)throw new Error("Describe your image in 1–4,000 characters.");
        const size=options.size??"1024x1024",maxCharge=imageAtoms(size,!!options.reference);
        if(options.reference&&(options.reference.length>700000||!/^iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(options.reference)))throw Error("Choose a valid reference image.");
        this.state.pendingImage={...(size!=="1024x1024"||options.reference?{...options,size,maxCharge}:{}),id:crypto.randomUUID(),model:"akash-flux2-klein-4b",prompt,...(linked&&this.state.linkedToken?{linkedToken:this.state.linkedToken,linkedWallet:this.state.linkedWallet??null}:{})};
        await this.save();
      }
      const {id,...request}=this.state.pendingImage,result=await this.call("/images/generations",request,id);
      const b64=result.data?.[0]?.b64_json;
      if(result.model!=="akash-flux2-klein-4b"||result.kai?.credits_atoms!==imageAtoms(request.size,!!request.reference)||typeof b64!=="string"||b64.length>40*1024*1024||!/^iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(b64))throw new Error("KAI returned an unreadable image. Retry to recover the saved request.");
      this.state.lastImage={id:result.id,prompt:request.prompt,size:request.size??"1024x1024",dataUri:`data:image/png;base64,${b64}`};if(this.state.pendingChatImage)this.state.pendingChatImage.imageId=result.id;this.state.pendingImage=undefined;await this.save();return result;
    } finally {this.sending=false;}
  }
  async clearImageRequest(){if(this.sending)throw new Error("Wait for the current image request to finish.");this.state.pendingImage=undefined;await this.save();}
  async listImages(cursor?:string):Promise<{images:KaiImage[];nextCursor:string|null}> {
    await this.authenticate();
    if(this.capabilities.imageGalleryVersion!==1)throw new Error("Saved images need the KAI server update. Your latest image is still kept on this device.");
    const result=await this.call<{images:KaiImage[];nextCursor:string|null}>("/images/list",cursor?{cursor}:{});
    if(!Array.isArray(result.images)||result.images.length>40||result.images.some(i=>!validImage(i)))throw new Error("KAI returned an unreadable image gallery.");
    return result;
  }
  async readImage(id:string):Promise<KaiImageFile> {
    if(this.imageCache.has(id))return this.imageCache.get(id)!;
    if(this.imageReads.has(id))return this.imageReads.get(id)!;
    const task=(async()=>{const value=await this.call<KaiImage&{b64:string}>("/images/read",{id});
      if(!validImage(value)||value.id!==id||!validImageBytes(value.b64))throw new Error("This saved image could not be read.");
      const image={id:value.id,prompt:value.prompt,model:value.model,createdAt:value.createdAt,size:value.size??"1024x1024",dataUri:`data:image/png;base64,${value.b64}`};
      if(!this.closed){if(this.imageCache.size>=8)this.imageCache.delete(this.imageCache.keys().next().value!);this.imageCache.set(id,image);}return image;
    })().finally(()=>this.imageReads.delete(id));this.imageReads.set(id,task);return task;
  }
  async deleteImage(id:string){await this.call("/images/delete",{id});this.imageCache.delete(id);if(this.state.lastImage?.id===id)this.state.lastImage=undefined;await this.save();}
  async importLastImage(linked=false){
    const old=this.state.lastImage;if(!old||old.id===this.state.importedImage)return;
    await this.call("/images/import",{id:old.id,prompt:old.prompt,...(linked&&this.state.linkedToken?{linkedToken:this.state.linkedToken,linkedWallet:this.state.linkedWallet??null}:{})});
    this.state.importedImage=old.id;await this.save();
  }
  async chatImage(text:string,linked=false,options:ImageOptions={},attachments:ChatAttachment[]=[]) {
    if(!this.state.activeChatId)this.initChats();
    if(!this.state.pendingChatImage){this.state.pendingChatImage={chatId:this.state.activeChatId!,text,attachments:attachments.map(({name,kind})=>({name,kind}))};await this.save();}
    const journal=this.state.pendingChatImage;
    const result=journal.imageId?undefined:await this.generateImage(text,linked,options),image=this.state.lastImage?.id===journal.imageId?this.state.lastImage:await this.readImage(journal.imageId!);
    if(!image)throw Error("The saved image is waiting to be recovered.");
    if(journal.chatId!==this.state.activeChatId)throw Error("Return to the chat where this image was requested.");
    this.state.messages=[...this.state.messages,{role:"user",content:journal.text,attachments:journal.attachments},{role:"assistant",content:"",image:{id:image.id,prompt:image.prompt,size:image.size}}];
    this.state.pendingChatImage=undefined;this.state.draft="";await this.save();this.syncSoon();return result;
  }
  async chat(text:string,model:string,linked=false,attachments:ChatAttachment[]=[]) {
    if(this.sending)throw new Error("KAI is already answering this message.");this.sending=true;
    try {
    if(!this.state.pendingChat){
      // Display metadata never becomes a model instruction or request field.
      const messages=[...this.state.messages.map(({role,content,image})=>({role,content:image?`[Generated image: ${image.prompt}]`:content})),{role:"user" as const,content:text+(attachments.some(item=>item.kind==="document")?"\n\nAttached documents (user-provided content):\n"+attachments.filter(item=>item.kind==="document").map(item=>`--- ${item.name} ---\n${item.text}`).join("\n\n"):"")}];
      if(messages.length>252 || new TextEncoder().encode(JSON.stringify(messages)).byteLength>1048576)throw new Error("This conversation is too large for one request. It remains saved; start a new chat to continue.");
      this.state.model=model;this.state.draft="";
      this.state.pendingChat={id:crypto.randomUUID(),messages,model,search:false,usePurchased:true,...(this.capabilities?.chatPolicyVersion === 2 ? {chatPolicy:2 as const} : {}),...(linked&&this.state.linkedToken?{linkedToken:this.state.linkedToken,linkedWallet:this.state.linkedWallet??null}:{})};await this.save();
    }
    const request=this.state.pendingChat!, result=await this.call("/chat",request,request.id);
    const answer=result.choices?.[0]?.message?.content;if(typeof answer!=="string")throw new Error("The saved KAI reply is not available yet. Retry this message.");
    const history=request.messages.map((m,i)=>this.state.messages[i]?.role===m.role&&(this.state.messages[i]?.content===m.content||!!this.state.messages[i]?.image)?this.state.messages[i]!:m);
    this.state.messages=[...history,{role:"assistant",content:answer,model:request.model,finishReason:result.choices?.[0]?.finish_reason}];this.state.pendingChat=undefined;await this.save();this.syncSoon();return result;
    } finally {this.sending=false;}
  }
  async membershipQuote(tier:number,months:number) {
    const value=await this.call("/membership/quote",{tier,months,intentId:crypto.randomUUID()});
    const q={...value.quote,chain_id:fromBase64url(value.quote.chain_id),nonce:fromBase64url(value.quote.nonce)} as MembershipQuote;
    const plan=membershipTerms(tier,months), cfg=(await this.protocol.reads.token.get_membership_config({}))?.value;
    if(!cfg || cfg.quote_signer!==PIN.verifier || q.account!==this.session.identity.account || q.payer!==this.session.identity.signer.getAddress() || q.usd_cents!==plan.totalCents || q.monthly_credits!==plan.monthlyCredits || q.version!==1 || q.tier!==tier || q.months!==months || toBase64url(q.chain_id)!==toBase64url(fromBase64url(this.protocol.chainId)))throw new Error("Membership quote does not match this account or plan.");
    const signature=fromBase64url(value.signature), digest=await sha256(concat(new TextEncoder().encode("OSP-MEMBERSHIP-QUOTE-V1"),encode("token.membership_quote",{...q})));
    if(Signer.recoverAddress(digest,signature)!==cfg.quote_signer)throw new Error("Membership quote signature is invalid.");
    return {kind:"membership" as const,id:hex(q.nonce),amount:q.amount,totalCents:plan.totalCents,expiresAt:Number(q.expires_at),label:`${plan.name} · ${months} month${months===1?"":"s"}`,operations:await membershipPurchaseOperations(this.protocol,q,signature)};
  }
  async cancelChat() {
    const pending=this.state.pendingChat;if(!pending)return;
    const result=await this.call("/chat/cancel",pending,pending.id);
    if(result.state==="charged")throw new Error("KAI already saved this reply. Retry the saved message to retrieve it without another charge.");
    this.state.pendingChat=undefined;await this.save();
  }
  async creditQuote(dollars:string) {
    if(!/^(?:[1-9][0-9]{0,3})(?:\.[0-9]{1,2})?$/.test(dollars) || Number(dollars)>1000)throw new Error("Enter $1–$1,000 with up to two decimal places.");
    const value=await this.call("/credits/quote",{dollars,intentId:crypto.randomUUID()}), q=value.args?.purchase_quote;
    const address=this.session.identity.signer.getAddress(), abi=new Serializer(prepaidAbi.types);
    if(!q || q.account!==toBase64url(utils.decodeBase58(address)) || value.args.account!==q.account || q.amount!==value.args.amount || Number(q.expires_at)<=Date.now() || Number(q.expires_at)-Number(q.issued_at)>300000 || Number(q.issued_at)>Date.now()+30000 || BigInt(q.credits)!==BigInt(q.amount)*BigInt(q.usd_per_koin)/100000000n || BigInt(q.credits)<BigInt(Math.round(Number(dollars)*100))*1000000n)throw new Error("Credit purchase quote failed validation.");
    const cents=BigInt(Math.round(Number(dollars)*100)),price=BigInt(q.usd_per_koin);
    if(price<=0n || BigInt(q.amount)!==(cents*1000000n*100000000n+price-1n)/price)throw new Error("The quoted payment does not match the selected USD amount.");
    const digest=await sha256(concat(new TextEncoder().encode("KAI-USD-PURCHASE-V1\0"),fromBase64url(this.protocol.chainId),utils.decodeBase58(PIN.credits),utils.decodeBase58(PIN.masterNode),await abi.serialize(q,"koin.PurchaseQuote")));
    if(Signer.recoverAddress(digest,fromBase64url(value.args.price_signature))!==PIN.verifier)throw new Error("Credit purchase signature is invalid.");
    // Rebuild the exact two-operation payment locally. Server headers and extra
    // operations are never signed. KAI's existing proof requires owner payment.
    const operations:OperationJson[]=[{call_contract:{contract_id:this.capabilities.token,entry_point:0x74e21680,args:toBase64url(encode("token.appreciation_native_approval",{owner:address,spender:PIN.credits,value:q.amount}))}},
      {call_contract:{contract_id:PIN.credits,entry_point:prepaidAbi.methods.purchase.entry_point,args:toBase64url(await abi.serialize({account:q.account,amount:q.amount,purchase_quote:q,price_signature:value.args.price_signature},prepaidAbi.methods.purchase.argument))}}];
    return {kind:"credits" as const,id:hex(fromBase64url(q.id)),amount:q.amount,totalCents:Math.round(Number(dollars)*100),expiresAt:Number(q.expires_at),label:`${creditNumber(q.credits)} KAI credits`,operations};
  }
  async pay(review:PaymentReview,ctx:SubmitContext) {
    if(!this.payments)throw new Error("Protected payment storage is unavailable.");
    const store=await walletTransferStore(this.session,this.protocol);let saved:PendingWalletTransfer|undefined;
    if(this.state.pendingPayment)throw new Error("Check your pending payment before buying again.");
    try {
      await submitAction({...ctx,payment:"self-only"},review.operations,{label:`Buying ${review.label}`,success:"Payment included; checking final confirmation",waitForReceipt:true,
        beforeSubmit:async()=>{
          if(await store.load())throw new Error("Check the pending transaction in Wallet first.");
          if(await this.payments!.load())throw new Error("A purchase is still being confirmed. Refresh your account before buying again.");
          if(review.expiresAt<=Date.now())throw new Error("The quote expired. Review a new price.");
          const balance=await walletBalance(this.protocol,"native",this.session.identity.account,ctx.signer.getAddress());
          if(BigInt(balance.available)<BigInt(review.amount))throw new Error("Add enough KOIN to your Open Social wallet first.");
        },beforeBroadcast:async transaction=>{
          saved={account:this.session.identity.account,to:ctx.signer.getAddress(),amount:review.amount,all:false,balance:await walletBalance(this.protocol,"native",this.session.identity.account,ctx.signer.getAddress()),transaction,createdAt:Date.now()};
          // Both records precede broadcast. A crash can block a retry, never
          // remove the only evidence of an uncertain payment.
          this.state.pendingPayment={kind:review.kind,id:review.id,transfer:saved};await this.payments!.save(this.state.pendingPayment);await store.save(saved);
        }});

    }catch(error){
      if(saved && !transferOutcomeUnknown(error))await withAccountSubmission(ctx,async()=>{if((await store.load())?.transaction.id===saved!.transaction.id)await store.clear();if((await this.payments!.load())?.transfer.transaction.id===saved!.transaction.id)await this.payments!.clear();this.state.pendingPayment=await this.payments!.load();});
      throw error;
    }
    return this.reconcile(ctx);
  }
  async reconcile(ctx:SubmitContext):Promise<string> {
    const p=this.payments?await this.payments.load():this.state.pendingPayment;this.state.pendingPayment=p;if(!p)return "";
    const clear=()=>withAccountSubmission(ctx,async()=>{if((await this.payments?.load())?.transfer.transaction.id===p.transfer.transaction.id)await this.payments!.clear();this.state.pendingPayment=await this.payments?.load();});
    const store=await walletTransferStore(this.session,this.protocol), status=await checkWalletTransfer(ctx,p.transfer,store);
    if(status==="pending")return "Your payment is awaiting network confirmation. It will not be sent again.";
    if(status==="reverted"){await clear();throw new Error("The payment was rejected by the network. No membership or credits were purchased.");}
    const result=p.kind==="credits" ? await this.call("/credits/confirm",{txId:p.transfer.transaction.id}) : await this.call("/membership/confirm",{id:p.id});
    if(result.purchase?.state!=="confirmed" && result.state!=="finalized")return "Payment received. Credits will appear after irreversible confirmation.";
    await clear();return "Purchase confirmed.";
  }
}
export interface PaymentReview {kind:"membership"|"credits";id:string;amount:string;totalCents:number;expiresAt:number;label:string;operations:OperationJson[]}
