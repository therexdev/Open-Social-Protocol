import {act} from "react";
import {createRoot} from "react-dom/client";
import {MemoryRouter, Route, Routes, useLocation} from "react-router-dom";
import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {chatId, newChatGroup, Signer, type ChatMessage} from "@osp/sdk";
import {MessageBubble} from "./ChatPage";
import {getStagedChatPost} from "./shareMessage";
import {roomKey} from "./store";
import type {ChatService} from "./service";
import type {People} from "./ChatSettings";

const account=Signer.fromSeed("message bubble share fixture").getAddress();
let host: HTMLDivElement, root: ReturnType<typeof createRoot>;
beforeEach(()=>{vi.stubGlobal("IntersectionObserver",class {observe(){} unobserve(){} disconnect(){}});host=document.createElement("div");document.body.append(host);root=createRoot(host);});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();});
function Review(){
  const location=useLocation(),post=getStagedChatPost(new URLSearchParams(location.search).get("chatShare"),account);
  return <><output data-route>{location.pathname+location.search}</output><p data-review>{post?.text}</p><p data-files>{post?.files.map(file=>file.name).join(", ")}</p></>;
}
async function render(state:ChatMessage["state"]="sent",media=false){
  const group=newChatGroup(account,"Builders",[]),channel=group.channels[0]!;
  const message:ChatMessage={id:chatId(),sender:account,device:chatId(),createdAt:1,sequence:1,text:"Share this specific message",state,reactions:{}};
  if(media)message.attachments=[{id:chatId(),name:"sketch.png",mime:"image/png",size:1,key:"private",nonce:"private",digest:"private"}];
  const attachment=vi.fn().mockResolvedValue(new Blob(["x"],{type:"image/png"})),send=vi.fn();
  const service={me:{account},snapshot:{groups:[group],rooms:{[roomKey(group.id,channel.id)]:{messages:[message]}}},attachment,send} as unknown as ChatService;
  await act(async()=>root.render(<MemoryRouter initialEntries={["/chats"]}><Routes><Route path="/chats" element={<MessageBubble message={message} group={group} channel={channel} people={{name:()=>"Maya",graph:undefined,friends:[],blocked:[],loading:false,error:undefined,refresh:async()=>{}} satisfies People} service={service} onReply={()=>{}} onEdit={()=>{}} pinned={false}/>}/><Route path="/compose" element={<Review/>}/></Routes></MemoryRouter>));
  await act(async()=>host.querySelector<HTMLButtonElement>(".chat-bubble-menu")!.click());
  return {attachment,send};
}

it("opens the editable composer handoff from the real message menu with text and media",async()=>{
  const f=await render("sent",true),share=document.querySelector<HTMLButtonElement>('[role=menuitem][aria-label="Post to Open Social"]');
  expect(share).not.toBeNull();expect(share?.textContent).toBe("Post");
  await act(async()=>share!.click());
  expect(host.querySelector("[data-review]")?.textContent).toBe("Share this specific message\n\nPosted in Builders Chat.");
  expect(host.querySelector("[data-files]")?.textContent).toBe("sketch.png");
  expect(host.querySelector("[data-route]")?.textContent).toMatch(/^\/compose\?chatShare=/);
  expect(host.querySelector("[data-route]")?.textContent).not.toContain("Share this");
  expect(f.attachment).toHaveBeenCalledOnce();expect(f.send).not.toHaveBeenCalled();
});

it("keeps the conversation open and shows retryable download errors",async()=>{
  const f=await render("sent",true);f.attachment.mockRejectedValue(Error("The image could not be downloaded."));
  await act(async()=>document.querySelector<HTMLButtonElement>('[aria-label="Post to Open Social"]')!.click());
  expect(host.querySelector("[role=alert]")?.textContent).toBe("The image could not be downloaded.");
  expect(host.querySelector(".chat-message-text")?.textContent).toContain("Share this specific message");expect(host.querySelector("[data-review]")).toBeNull();
});

it("does not offer to post a message that is still queued",async()=>{
  await render("queued");expect(document.querySelector('[aria-label="Post to Open Social"]')).toBeNull();
});
