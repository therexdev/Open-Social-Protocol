import type { ChatCryptoFile, ChatGroup, ChatMessage, ChatWireEvent, ChatPlainEvent, ChatEventHeader } from "@osp/sdk";
import { decryptJson,deriveAesKey,encryptJson,type EncryptedRecord } from "../../vault/encryptedStore";
import { defaultStorage,type KeyValueStorage } from "../../vault/storage";

export interface ChatRoomCache { messages:ChatMessage[];cursor:number;oldest:number;hasMore:boolean;events:Record<string,boolean>;versions?:Record<string,number>;pin?:string;typing?:string[] }
export interface ChatPending { header:ChatEventHeader;body:ChatPlainEvent;wire?:ChatWireEvent;error?:string;attempts:number;nextAttempt?:number }
export interface ChatFile { version:1;crypto?:ChatCryptoFile;groups:ChatGroup[];rooms:Record<string,ChatRoomCache>;outbox:ChatPending[];composers?:Record<string,{text:string;linkPreview?:import("@osp/sdk").ChatContent["linkPreview"];attachments:import("@osp/sdk").ChatAttachment[]}> }
export const roomKey=(group:string,channel:string)=>`${group}:${channel}`;
export class ChatLocalStore {
  readonly name:string;
  constructor(readonly account:string,private readonly seed:Uint8Array,chain:string,private readonly active:()=>boolean,readonly storage:KeyValueStorage=defaultStorage()) {this.name=`osp.chat.v1:${chain}:${account}`;}
  check(){if(!this.active())throw Error("Unlock your account to use messages");}
  async edit<T>(fn:(data:ChatFile,save:()=>Promise<void>)=>Promise<T>):Promise<T>{
    if(!navigator.locks)throw Error("Update your browser to use secure messaging storage.");
    return navigator.locks.request(this.name,async()=>{
      this.check();const raw=await this.storage.get<EncryptedRecord>(this.name);
      let key=await this.storage.get<CryptoKey>(`${this.name}:key`);
      if(!key&&raw)throw Error("This browser's messaging key is missing. Link another device to recover history.");
      if(!key){key=await crypto.subtle.generateKey({name:"AES-GCM",length:256},false,["encrypt","decrypt"]);await this.storage.set(`${this.name}:key`,key);}
      const accountKey=await deriveAesKey(this.seed,this.name);
      const data:ChatFile=raw?await decryptJson<ChatFile>(accountKey,await decryptJson<EncryptedRecord>(key,raw)):{version:1,groups:[],rooms:{},outbox:[]};
      if(data.version!==1)throw Error("Unsupported message storage version");
      let before=raw?JSON.stringify(data):"";
      const save=async()=>{this.check();const next=JSON.stringify(data);if(next===before)return;const encrypted=await encryptJson(key!,await encryptJson(accountKey,data));this.check();await this.storage.set(this.name,encrypted);before=next;};
      const registry=`osp.private.registry:${this.account}`;
      await navigator.locks.request(registry,async()=>{const names=await this.storage.get<string[]>(registry)??[];if(!names.includes(this.name))await this.storage.set(registry,[...names,this.name]);});
      const result=await fn(data,save);await save();this.check();return result;
    });
  }
  /** Drafts use a separate lock, so a slow key exchange cannot block the composer. */
  async queue<T>(fn:(drafts:ChatPending[])=>T):Promise<T>{
    return navigator.locks.request(`${this.name}:drafts`,async()=>{
      this.check();const key=await this.storage.get<CryptoKey>(`${this.name}:key`);if(!key)throw Error("Messaging is still initializing. Keep your draft and try again.");
      const accountKey=await deriveAesKey(this.seed,this.name),raw=await this.storage.get<EncryptedRecord>(`${this.name}:drafts`);
      const drafts:ChatPending[]=raw?await decryptJson(accountKey,await decryptJson(key,raw)):[];const before=JSON.stringify(drafts),value=fn(drafts);
      if(before!==JSON.stringify(drafts)){const encrypted=await encryptJson(key,await encryptJson(accountKey,drafts));this.check();await this.storage.set(`${this.name}:drafts`,encrypted);}return value;
    });
  }
}
