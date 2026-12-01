import { afterEach, expect, it, vi } from "vitest";
import { Signer } from "koilib";
import { deriveAesKey, EncryptedStore } from "../../vault/encryptedStore";
import { memoryStorage } from "../../vault/storage";
import { KaiClient, type KaiState } from "./client";
import { syncHistory } from "./historySync";
type Row={id:string;revision:number;deleted:boolean;updatedAt:number;payload:unknown};
const clients:KaiClient[]=[];
afterEach(()=>{for(const c of clients.splice(0))c.close();vi.restoreAllMocks();});
function server(){
 const rows=new Map<string,Row>();let writes=0,loseNext=false,available=true;
 const call=async(path:string,b?:any)=>{
  if(!available)throw new Error("Offline");
  if(path==="/chats")return {chats:[...rows.values()].map(({payload,...r})=>r)};
  if(path==="/chats/read")return structuredClone(rows.get(b.id));
  if(path!=="/chats/save")throw new Error("History must never invoke inference or billing");
  const old=rows.get(b.id);if((old?.revision || 0)!==b.revision)throw Object.assign(new Error("Conflict"),{status:409});
  const row:Row={id:b.id,revision:b.revision+1,deleted:b.payload===null,updatedAt:Date.now(),payload:structuredClone(b.payload)};rows.set(b.id,row);writes++;
  if(loseNext){loseNext=false;throw new Error("Reply lost after saving");}const {payload,...meta}=row;return meta;
 };
 return {rows,call,writes:()=>writes,lose:()=>{loseNext=true;},online:(v:boolean)=>{available=v;}};
}
async function device(s:ReturnType<typeof server>,state?:KaiState,otherAccount=false){
 const seed=new Uint8Array(32).fill(otherAccount?9:7),signer=Signer.fromSeed(otherAccount?"other":"same-owner"),account=signer.getAddress();
 const storage=memoryStorage(),store=new EncryptedStore<KaiState>(storage,"state",await deriveAesKey(seed,"local-test"));
 const c=new KaiClient({identity:{seed,account,signer}} as never,{chainId:"mainnet-fixture",deployment:{contracts:{identity:{address:"identity-fixture"}}}} as never,store,state || {deviceId:crypto.randomUUID(),messages:[],search:false,usePurchased:true});
 vi.spyOn(c,"call").mockImplementation(s.call as never);clients.push(c);return {c,storage,store};
}
function completed(c:KaiClient,question="Private question",answer="Private answer"){
 c.state.messages=[{role:"user",content:question},{role:"assistant",content:answer,model:"test-model",finishReason:"length"}];c.state.model="test-model";
}
it("migrates old chats and exact pending requests; New chat and restart retain both histories",async()=>{
 const s=server(),pending={id:"unchanged-request",model:"test",messages:[{role:"user" as const,content:"Pending private question"}],search:true,usePurchased:false,linkedToken:"device-only-session"};
 const {c,store}=await device(s,{deviceId:"same-device",messages:[{role:"user",content:"Existing history"}],pendingChat:pending,search:false,usePurchased:true});
 const first=c.state.activeChatId!;await c.newChat();expect(c.state.messages).toEqual([]);expect(c.savedChats()[0]!.pendingChat).toEqual(pending);
 completed(c,"Second conversation");await c.save();const saved=await store.load();expect(saved!.savedChats).toHaveLength(2);
 const restored=await device(s,saved);await restored.c.selectChat(first);expect(restored.c.state.pendingChat).toEqual(pending);expect(restored.c.state.messages[0]!.content).toBe("Existing history");
 await expect(restored.c.deleteChat(first)).rejects.toThrow("Recover or cancel");
});
it("syncs encrypted history to another device without sending tokens, drafts or pending credentials",async()=>{
 const s=server(),a=await device(s),b=await device(s);completed(a.c);a.c.state.token="never-upload-token";a.c.state.linkedToken="never-upload-linked";a.c.state.draft="device-only-draft";
 await syncHistory(a.c);const wire=JSON.stringify([...s.rows.values()]);expect(wire).not.toMatch(/Private question|Private answer|never-upload|device-only/);expect(s.writes()).toBe(1);
 await syncHistory(b.c);expect(b.c.state.messages).toEqual(a.c.state.messages);expect(b.c.state.draft).toBeUndefined();expect(b.c.savedChats()).toHaveLength(1);
 expect(JSON.stringify([...a.storage.map.values()])).not.toContain("Private answer");
 await syncHistory(a.c);await syncHistory(b.c);expect(s.writes()).toBe(1);
});
it("preserves two divergent edits as separate chats instead of overwriting a device",async()=>{
 const s=server(),a=await device(s),b=await device(s);completed(a.c);await syncHistory(a.c);await syncHistory(b.c);
 a.c.state.messages=[...a.c.state.messages,{role:"user",content:"Edit on laptop"}];await syncHistory(a.c);
 b.c.state.messages=[...b.c.state.messages,{role:"user",content:"Edit on phone"}];await syncHistory(b.c);
 expect(b.c.savedChats()).toHaveLength(2);expect(b.c.state.messages.at(-1)?.content).toBe("Edit on phone");expect(b.c.savedChats().some(c=>c.title.includes("device copy"))).toBe(true);
 await syncHistory(a.c);expect(a.c.savedChats()).toHaveLength(2);expect(s.rows.size).toBe(2);
});
it("recovers an interrupted write without duplicating the chat and keeps offline edits",async()=>{
 const s=server(),a=await device(s);completed(a.c);s.lose();await expect(syncHistory(a.c)).rejects.toThrow("Reply lost");expect(s.rows.size).toBe(1);
 await syncHistory(a.c);expect(s.rows.size).toBe(1);expect(s.writes()).toBe(1);expect(a.c.savedChats()).toHaveLength(1);
 s.online(false);a.c.state.messages=[...a.c.state.messages,{role:"user",content:"Offline change"}];await a.c.save();await expect(syncHistory(a.c)).rejects.toThrow("Offline");expect(a.c.state.messages.at(-1)?.content).toBe("Offline change");
 s.online(true);await syncHistory(a.c);expect(s.writes()).toBe(2);
});
it("deletions sync without resurrecting the active chat, and New chat stays empty after syncing",async()=>{
 const s=server(),a=await device(s),b=await device(s);completed(a.c);await syncHistory(a.c);await syncHistory(b.c);const id=a.c.state.activeChatId!;
 await a.c.deleteChat(id);await syncHistory(a.c);await syncHistory(b.c);expect(b.c.state.messages).toEqual([]);expect(b.c.savedChats()).toHaveLength(0);expect([...s.rows.values()][0]!.deleted).toBe(true);
 completed(a.c,"Another conversation");await syncHistory(a.c);await a.c.newChat();await syncHistory(a.c);expect(a.c.state.messages).toEqual([]);expect(a.c.savedChats()).toHaveLength(1);
});
it("rejects swapped or tampered ciphertext and another account's key without replacing device data",async()=>{
 const s=server(),a=await device(s),b=await device(s,undefined,true);completed(a.c);await syncHistory(a.c);await expect(syncHistory(b.c)).rejects.toThrow("could not be decrypted");expect(b.c.savedChats()).toHaveLength(0);
 const c=await device(s),row=[...s.rows.values()][0]!;s.rows.set(row.id,{...row,payload:{...(row.payload as any),ciphertext:"bad-ciphertext"}});
 await expect(syncHistory(c.c)).rejects.toThrow("could not be decrypted");expect(c.c.savedChats()).toHaveLength(0);
});
it("never uploads or replays an unsettled request during background sync",async()=>{
 const s=server(),a=await device(s);completed(a.c);a.c.state.pendingChat={id:"pending",messages:[{role:"user",content:"Question still running"}],model:"model",search:false,usePurchased:true,linkedToken:"secret"};
 await syncHistory(a.c);expect(s.rows.size).toBe(0);expect(a.c.state.pendingChat.id).toBe("pending");
});
