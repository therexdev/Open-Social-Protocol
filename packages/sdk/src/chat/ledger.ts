import { Serializer, Signer, type SignerInterface } from "koilib";
import { chat_groupsAbi } from "@osp/proto";
import { sha256 } from "@noble/hashes/sha2.js";
import { concat, fromBase64url, toBase64url, utf8 } from "../encoding.js";
import { chatDigest, channelCan, canChangeChatGroup, validateChatGroup, CHAT_PERMISSIONS, type ChatGroup, type ChatChannel, type ChatRecipients } from "./model.js";
export { chat_groupsAbi as CHAT_GROUPS_ABI };

export function chatLedgerState(group: ChatGroup) {
  return {
    owner: group.owner,
    metadata_hash: chatDigest({ name: group.name, description: group.description, ...(group.avatar && { avatar: group.avatar }),...(group.picture&&{picture:group.picture}),...(group.discovery&&{discovery:group.discovery}) }),
    members: group.members.map(m => ({ account: m.account, tags: m.tags })),
    tags: group.tags.map(t => ({ id: t.id, metadata_hash: chatDigest({ name: t.name, color: t.color }) })),
    channels: group.channels.map(c => ({ id: c.id, metadata_hash: chatDigest({ name: c.name }), ...c.permissions })),
    create_channels: group.createChannels,
    closed: !!group.closed,
    ...(group.admissionAuthority && { admission_authority: group.admissionAuthority }),
  };
}
const serializer = () => new Serializer(chat_groupsAbi.koilib_types as never);
export async function encodeChatCommand(chainId: string, contractId: string, actor: string, group: ChatGroup, expiresAt: number): Promise<Uint8Array> {
  return serializer().serialize({ chain_id: chainId, contract_id: contractId, actor, group_id: group.id,
    previous_revision: group.revision, expires_at: String(expiresAt), state: chatLedgerState(group) }, "chat_groups.command");
}
export async function decodeChatCommand(bytes: Uint8Array): Promise<Record<string, any>> { return serializer().deserialize(bytes, "chat_groups.command"); }
export const chatCommandDigest = (bytes: Uint8Array) => sha256(concat(utf8("osp/chat-admin/v1"), bytes));
export async function signChatCommand(bytes: Uint8Array, signer: SignerInterface) { return toBase64url(await signer.signHash(chatCommandDigest(bytes))); }
export async function chatStateBytes(group: ChatGroup): Promise<Uint8Array> { return serializer().serialize(chatLedgerState(group), "chat_groups.group_state"); }
export async function chatRecordMatches(group: ChatGroup, record: { revision?: number; state?: unknown }): Promise<boolean> {
  if (Number(record.revision) !== group.revision || !record.state) return false;
  const expected = await chatStateBytes(group);
  const actual = await serializer().serialize(record.state as Record<string, unknown>, "chat_groups.group_state");
  return toBase64url(expected) === toBase64url(actual);
}
const stateEncoding = async (state:Record<string,unknown>) => toBase64url(await serializer().serialize(state,"chat_groups.group_state"));
/** Verify only the requested change against an independently read chain record. */
export async function verifyPreparedChatCommand(bytes:Uint8Array,domain:{chainId:string;contract:string;actor:string;group:string},record:any,change:{channel?:ChatChannel;leave?:boolean;join?:boolean}):Promise<void>{
  const command=await decodeChatCommand(bytes);
  if(command.chain_id!==domain.chainId||command.contract_id!==domain.contract||command.actor!==domain.actor||command.group_id!==domain.group||Number(command.previous_revision)!==Number(record?.revision)||Number(command.expires_at)<=Date.now()||Number(command.expires_at)>Date.now()+86400000||!record?.state)throw Error("The prepared group change does not match this account or group.");
  const expected=structuredClone(record.state);
  if(change.join){if(expected.closed||!expected.admission_authority||expected.members.some((m:any)=>m.account===domain.actor))throw Error("Joining is not available.");expected.members.push({account:domain.actor,tags:[]});}
  else if(change.leave)expected.members=expected.members.filter((m:any)=>m.account!==domain.actor);
  else if(change.channel){const c=change.channel,next={id:c.id,metadata_hash:chatDigest({name:c.name}),...c.permissions};const index=expected.channels.findIndex((v:any)=>v.id===c.id);if(index<0)expected.channels.push(next);else expected.channels[index]=next;}
  else throw Error("Missing group-change intent");
  if(await stateEncoding(expected)!==await stateEncoding(command.state))throw Error("The prepared settings include an unexpected change. Nothing was signed.");
}
// Hashes stand in for private names when checking the contract's authority rules.
// Delivery proofs need no plaintext metadata for channels the viewer cannot access.
function permissionGroup(id:string,revision:number,state:any):ChatGroup{
  const rule=(r:any)=>({everyone:!!r?.everyone,people:r?.people??[],tags:r?.tags??[]});
  const group:ChatGroup={id,revision,kind:"group",owner:state.owner,name:state.metadata_hash,description:"",closed:!!state.closed,admissionAuthority:state.admission_authority||undefined,
    members:state.members.map((m:any)=>({account:m.account,tags:m.tags??[]})),
    tags:(state.tags??[]).map((t:any)=>({id:t.id,name:"Tag",color:"#000000",metadataHash:t.metadata_hash})),
    channels:state.channels.map((c:any)=>({id:c.id,name:c.metadata_hash,permissions:Object.fromEntries(CHAT_PERMISSIONS.map(p=>[p,rule(c[p])]))})),
    createChannels:rule(state.create_channels)};
  validateChatGroup(group);return group;
}
/** A relay countersignature cannot authorize anything except an untagged self-join. */
export async function verifyChatAdmission(bytes:Uint8Array,signature:string|undefined,old:any):Promise<boolean>{
  try{
    const command=await decodeChatCommand(bytes);
    if(!signature||old?.closed||!old?.admission_authority||old.members.some((m:any)=>m.account===command.actor))return false;
    if(Signer.recoverAddress(chatCommandDigest(bytes),fromBase64url(signature))!==old.admission_authority)return false;
    const next=structuredClone(old);next.members.push({account:command.actor,tags:[]});
    return await stateEncoding(next)===await stateEncoding(command.state);
  }catch{return false;}
}
export async function verifyChatRecipients(recipients:ChatRecipients,record:any,domain?:{chainId:string;contract:string}):Promise<void>{
  const g=recipients.group,c=recipients.channel;
  if(chatDigest(g.channels.find(channel=>channel.id===c.id)??null)!==chatDigest(c))throw Error("The delivery channel does not match the group's channel settings.");
  if(!record?.state)throw Error("Group permissions are being refreshed.");
  const sameRevision=Number(record.revision)===g.revision;
  if(sameRevision){
    const expected=chatLedgerState(g),actual=record.state,room=actual.channels?.find((v:any)=>v.id===c.id);
    if(await stateEncoding({...expected,channels:expected.channels.filter(v=>v.id===c.id)})!==await stateEncoding({...actual,channels:room?[room]:[]}))throw Error("The channel permissions do not match the group's chain record.");
  }
  if(recipients.transition){
    const {statement,signature,admissionSignature}=recipients.transition,bytes=fromBase64url(statement),command=await decodeChatCommand(bytes);
    if(!domain||bytes.length>60*1024||command.chain_id!==domain.chainId||command.contract_id!==domain.contract||command.group_id!==g.id||Number(command.previous_revision)!==g.revision||!command.state||Signer.recoverAddress(chatCommandDigest(bytes),fromBase64url(signature))!==command.actor)throw Error("The pending group change could not be verified.");
    const next=permissionGroup(g.id,g.revision,command.state);
    if(sameRevision){
      if(!canChangeChatGroup(permissionGroup(g.id,g.revision,record.state),next,command.actor)&&!await verifyChatAdmission(bytes,admissionSignature,record.state))throw Error("The pending change was not authorized by this group.");
    }else if(Number(record.revision)!==g.revision+1||record.command_hash!==toBase64url(chatCommandDigest(bytes))||await stateEncoding(record.state)!==await stateEncoding(command.state))throw Error("Group permissions are being refreshed.");
    // A pending intent may only restrict delivery. New recipients still need the
    // service's confirmed revision; expiry must not undo an immediate revocation.
    const room=next.channels.find(v=>v.id===c.id);
    if(!room||recipients.devices.some(d=>!channelCan(next,room,d.account,"view")))throw Error("A delivery device was removed by the pending group change.");
  }else if(!sameRevision)throw Error("Group permissions are being refreshed.");
  if(recipients.devices.some(d=>!channelCan(g,c,d.account,"view")))throw Error("A delivery device is outside this channel's audience.");
}
/** Bind cached verification to the actual permissions and signed devices, not a relay-provided epoch alone. */
export function chatAudienceKey(recipients:ChatRecipients):string{
  return chatDigest({group:recipients.group.id,revision:recipients.group.revision,state:chatLedgerState(recipients.group),channel:recipients.channel,devices:recipients.devices,epoch:recipients.epoch,...(recipients.transition&&{transition:recipients.transition})});
}
