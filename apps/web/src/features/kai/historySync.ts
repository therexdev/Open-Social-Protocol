import { decryptJson, deriveAesKey, encryptJson, type EncryptedRecord } from "../../vault/encryptedStore";
import { sha256 } from "../../util/bytes";
import type { KaiClient, KaiSavedChat, KaiMessage } from "./client";

const origin=(import.meta.env.VITE_OSP_KAI_URL || "https://credits.koinosai.com").replace(/\/$/,"");
interface Remote {id:string;revision:number;deleted:boolean;updatedAt:number;payload?:EncryptedRecord|null}
interface Document {id:string;title:string;createdAt:number;updatedAt:number;model:string;messages:KaiMessage[]}
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
function document(chat:KaiSavedChat):Document {
  // Credentials, drafts and unsettled requests are device-local. Only completed
  // conversation content is encrypted for sync; billing is never replayed here.
  return {id:chat.id,title:chat.title,createdAt:chat.createdAt,updatedAt:chat.updatedAt,model:chat.model || "",messages:chat.messages.map(m=>({role:m.role,content:m.content,...(m.finishReason?{finishReason:m.finishReason}:{}),...(m.model?{model:m.model}:{}),...(m.image?{image:m.image}:{})}))};
}
async function hash(value:Document){return Array.from(await sha256(new TextEncoder().encode(JSON.stringify(value))),b=>b.toString(16).padStart(2,"0")).join("");}
function valid(value:unknown,id:string):value is Document {
  const d=value as Document;
  return !!d&&d.id===id&&uuid.test(id)&&typeof d.title==="string"&&d.title.length<=80&&typeof d.model==="string"&&d.model.length<=200&&
    Number.isSafeInteger(d.createdAt)&&d.createdAt>=0&&d.createdAt<8640000000000000&&Number.isSafeInteger(d.updatedAt)&&d.updatedAt>=0&&d.updatedAt<8640000000000000&&
    Array.isArray(d.messages)&&d.messages.length<=2000&&d.messages.every(m=>m&&["user","assistant"].includes(m.role)&&typeof m.content==="string"&&m.content.length<=1048576&&
      (m.finishReason===undefined||typeof m.finishReason==="string"&&m.finishReason.length<=40)&&(m.model===undefined||typeof m.model==="string"&&m.model.length<=200)&&(m.image===undefined||!!m.image&&/^[a-f0-9]{64}$/.test(m.image.id)&&typeof m.image.prompt==="string"&&m.image.prompt.length<=4000));
}
function remote(value:Remote){if(!value||!uuid.test(value.id)||!Number.isSafeInteger(value.revision)||value.revision<1||typeof value.deleted!=="boolean"||!Number.isSafeInteger(value.updatedAt))throw new Error("KAI returned an invalid saved chat record.");return value;}

export async function syncHistory(client:KaiClient) {
  client.savedChats();
  const identity=client.session.identity,scope=JSON.stringify([origin,client.protocol.chainId,client.protocol.deployment.contracts.identity.address,identity.account,identity.signer.getAddress()]);
  const key=(id:string)=>deriveAesKey(identity.seed,`kai-history-v1:${scope}:${id}`);
  const protectedChat=(chat:KaiSavedChat)=>!!chat.pendingChat||(chat.id===client.state.activeChatId&&client.chatBusy);
  const local=(id:string)=>client.state.savedChats!.find(c=>c.id===id);
  const firstEmpty=!client.state.historyInitialized&&!client.savedChats().length;
  const list=await client.call<{chats:Remote[]}>("/chats");
  if(!Array.isArray(list.chats)||list.chats.length>1000)throw new Error("KAI returned an invalid saved chat list.");
  const seen=new Set<string>();for(const item of list.chats){remote(item);if(seen.has(item.id))throw new Error("KAI returned duplicate saved chats.");seen.add(item.id);}
  let conflicts=0,changedDuringSave=false;
  function preserveCopy(chat:KaiSavedChat){
    const copy:KaiSavedChat={...chat,id:crypto.randomUUID(),title:(client.chatTitle(chat).slice(0,64)+" (device copy)"),syncedRevision:undefined,syncedHash:undefined,deleted:false,updatedAt:Date.now()};
    client.state.savedChats!.push(copy);if(client.state.activeChatId===chat.id)client.state.activeChatId=copy.id;conflicts++;
  }
  for(const item of list.chats) {
    let here=local(item.id);if(here&&(protectedChat(here)||here.syncedRevision===item.revision))continue;
    if(here?.syncedRevision && item.revision<here.syncedRevision)throw new Error("Saved chat sync returned an older revision. Your device copy is kept.");
    let data:Document|undefined,serverHash:string|undefined;
    if(!item.deleted){
      const value=remote(await client.call<Remote>("/chats/read",{id:item.id}));
      // A second device can change the record between list and read. Retry the
      // next sync instead of acknowledging a different version as this one.
      if(value.revision!==item.revision||value.deleted!==item.deleted)continue;
      if(!value.payload||value.payload.ciphertext.length>3*1024*1024)throw new Error("Invalid encrypted saved chat.");
      let opened:{scope:string;chat:Document};try{opened=await decryptJson(await key(item.id),value.payload);}catch{throw new Error("A saved chat could not be decrypted with this Open Social account. Your device copy is kept.");}
      if(opened.scope!==scope||!valid(opened.chat,item.id))throw new Error("A saved chat does not match this Open Social account.");
      data=document(opened.chat);serverHash=await hash(data);
    }
    here=local(item.id);if(here&&protectedChat(here))continue;
    const hereHash=here&&!here.deleted?await hash(document(here)):undefined;
    if(here&&!here.deleted&&hereHash!==here.syncedHash&&hereHash!==serverHash)preserveCopy(here);
    const next:KaiSavedChat=item.deleted?{id:item.id,title:"",createdAt:here?.createdAt || item.updatedAt,updatedAt:item.updatedAt,messages:[],deleted:true,syncedRevision:item.revision}
      :{...data!,syncedRevision:item.revision,syncedHash:serverHash,draft:here?.draft};
    if(here)client.state.savedChats![client.state.savedChats!.indexOf(here)]=next;else client.state.savedChats!.push(next);
    client.restoreChatView();await client.save();
  }
  // A lost write response is recovered by the hash comparison above. A stale
  // update never overwrites another device: the server uses revision checks.
  for(const chat of [...client.state.savedChats || []]) {
    if(protectedChat(chat)||(!chat.messages.length&&!chat.deleted))continue;
    if(chat.deleted&&!chat.syncedRevision)continue;
    const deleted=!!chat.deleted,revision=chat.syncedRevision || 0,data=document(chat),digest=deleted?undefined:await hash(data);
    if(!chat.deleted&&digest===chat.syncedHash)continue;
    // Acknowledged tombstones have no syncedHash; pending deletions retain it.
    if(chat.deleted&&!chat.syncedHash)continue;
    const payload=deleted?null:await encryptJson(await key(chat.id),{scope,chat:data});
    let result:Remote;
    try{result=remote(await client.call<Remote>("/chats/save",{id:chat.id,revision,payload}));}
    catch(e){if((e as {status?:number}).status===409){changedDuringSave=true;continue;}throw e;}
    if(result.id!==chat.id||result.revision!==revision+1||result.deleted!==deleted)throw new Error("Saved chat acknowledgement did not match the update.");
    const current=local(chat.id);if(!current)continue;
    current.syncedRevision=result.revision;current.syncedHash=digest;await client.save();
  }
  if(firstEmpty&&!client.chatBusy&&!client.state.pendingChat&&!client.state.draft){
    const latest=client.savedChats().find(c=>c.messages.length);if(latest){client.state.activeChatId=latest.id;client.restoreChatView();}
  }
  client.state.historyInitialized=true;await client.save();
  if(conflicts)client.syncError="Another device changed a chat. Both versions were kept; yours is marked “device copy”.";
  if(changedDuringSave)throw new Error("Another device updated a chat during sync. Sync again to keep both versions.");
}
