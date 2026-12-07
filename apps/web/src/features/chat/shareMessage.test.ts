import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {chatId, chatRule, directChatGroup, newChatGroup, Signer, type ChatAttachment, type ChatMessage} from "@osp/sdk";
import {canShareChatMessage, chatPostText, clearStagedChatPost, getStagedChatPost, prepareChatPost, stageChatPost} from "./shareMessage";
import type {ChatService} from "./service";
import {roomKey} from "./store";

const account=Signer.fromSeed("share message fixture").getAddress(), peer=Signer.fromSeed("share message peer").getAddress();
const name=(who:string)=>who===peer?"Jordan":"Maya";
function fixture(){
  const group=newChatGroup(account,"Open Social Builders",[peer]),channel=group.channels[0]!;
  group.revision=1;group.discovery={listed:true,links:true,approval:"automatic"};
  const message:ChatMessage={id:chatId(),sender:peer,device:chatId(),text:"A chat message\nwith a second line",createdAt:1,sequence:1,state:"sent",reactions:{}};
  const api=vi.fn().mockResolvedValue({token:"a".repeat(43)}),attachment=vi.fn().mockResolvedValue(new Blob(["image contents"],{type:"image/png"}));
  const service={me:{account},snapshot:{groups:[group],rooms:{[roomKey(group.id,channel.id)]:{messages:[message]}}},api,attachment} as unknown as ChatService;
  return {group,channel,message,service,api,attachment,share:()=>prepareChatPost(service,group,channel,message,name,"https://opensocial.online")};
}
beforeEach(()=>vi.useRealTimers());
afterEach(()=>vi.useRealTimers());

it("appends the public chat attribution and its existing invitation to the bottom of the message",async()=>{
  const f=fixture(),post=await f.share();
  expect(post.text).toBe(`${f.message.text}\n\nPosted in Open Social Builders Chat. Join the Conversation: https://opensocial.online/chats?join=${"a".repeat(43)}&channel=${encodeURIComponent(f.channel.id)}`);
  expect(f.api).toHaveBeenCalledExactlyOnceWith(`/groups/${encodeURIComponent(f.group.id)}/invite`);
  expect(post.files).toEqual([]);
});

it.each(["unlisted","links disabled","restricted channel","direct chat"])("shares %s with attribution only and never requests an invitation",async kind=>{
  const f=fixture();
  if(kind==="unlisted")f.group.discovery!.listed=false;
  if(kind==="links disabled")f.group.discovery!.links=false;
  if(kind==="restricted channel")f.channel.permissions.view={...chatRule(),people:[account]};
  if(kind==="direct chat")Object.assign(f.group,directChatGroup(account,peer),{id:f.group.id,channels:[f.channel]});
  const post=await f.share();
  expect(post.text).toContain(`Posted in ${kind==="direct chat"?"Jordan":"Open Social Builders"} Chat.`);
  expect(post.text).not.toContain("Join the Conversation");expect(f.api).not.toHaveBeenCalled();
});

it.each([null,"not-an-invitation"])("omits absent or invalid join links",async token=>{
  const f=fixture();f.api.mockResolvedValue({token});
  expect((await f.share()).text).toBe(`${f.message.text}\n\nPosted in Open Social Builders Chat.`);
});

it("still prepares the message when an older or unavailable service cannot return a join link",async()=>{
  const f=fixture();f.api.mockRejectedValue(Error("unavailable"));
  expect((await f.share()).text).toBe(`${f.message.text}\n\nPosted in Open Social Builders Chat.`);
});

it("includes the channel name and decrypts selected media into new files without carrying private metadata",async()=>{
  const f=fixture();f.channel.name="Design";
  f.message.attachments=[{id:chatId(),name:"sketch.png",mime:"image/png",size:14,key:"private-key",nonce:"private-nonce",digest:"private-digest"}];
  const post=await f.share();
  expect(post.text).toContain("Posted in Open Social Builders / Design Chat.");
  expect(f.attachment).toHaveBeenCalledExactlyOnceWith(f.message.attachments[0]);
  expect(post.files).toHaveLength(1);expect(post.files[0]!.name).toBe("sketch.png");expect(post.files[0]!.size).toBe(14);
  expect(JSON.stringify(post)).not.toContain("private-");
});

it("does not silently drop unsupported files or navigate away after a failed media download",async()=>{
  const f=fixture();f.message.attachments=[{id:chatId(),name:"notes.pdf",mime:"application/pdf",size:5} as ChatAttachment];
  await expect(f.share()).rejects.toThrow("Posts support photos, videos and audio");expect(f.attachment).not.toHaveBeenCalled();
  f.message.attachments[0]!.name="sketch.png";f.message.attachments[0]!.mime="image/png";f.attachment.mockRejectedValue(Error("Download failed"));
  await expect(f.share()).rejects.toThrow("Download failed");
});

it("rechecks deletion and permissions after asynchronous preparation",async()=>{
  const f=fixture();f.api.mockImplementation(async()=>{f.message.deleted=true;return {token:"a".repeat(43)};});
  await expect(f.share()).rejects.toThrow("no longer available");
  f.message.deleted=false;f.api.mockImplementation(async()=>{f.group.members=[];return {token:"a".repeat(43)};});
  await expect(f.share()).rejects.toThrow("no longer available");
});

it("does not include a join link when a public chat becomes private during the request",async()=>{
  const f=fixture();f.api.mockImplementation(async()=>{f.group.discovery!.listed=false;return {token:"a".repeat(43)};});
  expect((await f.share()).text).not.toContain("Join the Conversation");
});

it("offers sharing to readers and excludes removed, empty and unsent messages",()=>{
  const f=fixture();f.channel.permissions.send=chatRule(false);
  expect(canShareChatMessage(f.group,f.channel,f.message,account)).toBe(true);
  for(const change of [{deleted:true},{state:"queued"},{state:"failed"},{text:"  "}] as const)
    expect(canShareChatMessage(f.group,f.channel,{...f.message,...change},account)).toBe(false);
});

it("keeps labels literal, handles media-only messages and avoids duplicating Chat",()=>{
  expect(chatPostText("","Builders Chat")).toBe("Posted in Builders Chat.");
  expect(chatPostText("hello","[Fake](https://example.com)\nTeam")).toBe("hello\n\nPosted in \\[Fake\\](https://example.com) Team Chat.");
});

it("keeps the composer handoff in memory, scoped to the sharing account, and expires it",()=>{
  vi.useFakeTimers();const post={text:"private message contents",files:[new File(["media"],"image.png")]};
  const id=stageChatPost(account,post);
  expect(id).not.toContain("private");expect(getStagedChatPost(id,peer)).toBeUndefined();expect(getStagedChatPost("invalid",account)).toBeUndefined();
  expect(getStagedChatPost(id,account)).toMatchObject(post);
  clearStagedChatPost(id);expect(getStagedChatPost(id,account)).toBeUndefined();
  const expired=stageChatPost(account,post);vi.advanceTimersByTime(10*60_000);
  expect(getStagedChatPost(expired,account)).toBeUndefined();
});
