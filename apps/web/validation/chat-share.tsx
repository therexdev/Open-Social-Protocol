// Isolated fixture accounts and transports, with the actual chat menu and post composer.
import {StrictMode} from "react";
import {createRoot} from "react-dom/client";
import {MemoryRouter, Route, Routes} from "react-router-dom";
import {chatId, chatRule, newChatGroup, type ChatMessage} from "@osp/sdk";
import {useSession} from "../src/features/session";
import {MessageBubble} from "../src/features/chat/ChatPage";
import {ComposerPage} from "../src/features/composer/ComposerPage";
import {roomKey} from "../src/features/chat/store";
import type {ChatService} from "../src/features/chat/service";
import {applyAppearance} from "../src/theme/appearance";
import {GlassBackdrop} from "../src/theme/GlassBackdrop";
import "../src/theme/appearance.css";
import "../src/styles.css";
import "../src/glass.css";
import "../src/theme/refractive.css";
import "../src/theme/glassReflections.css";
import "../src/alive.css";
import "../src/theme/classic.css";

const params=new URLSearchParams(location.search),variant=params.get("variant")??"public";
applyAppearance(params.get("theme")??"green");
function Fixture(){
  const account=useSession()!.identity.account,group=newChatGroup(account,"Open Social Builders",[]),channel=group.channels[0]!;
  group.revision=1;group.discovery={listed:variant!=="private",links:true,approval:"automatic"};
  if(variant==="restricted")channel.permissions.view={...chatRule(),people:[account]};
  const message:ChatMessage={id:chatId(),sender:account,device:chatId(),createdAt:Date.now(),sequence:1,text:"A good idea can start in a chat. Let’s bring it to the community!",reactions:{},state:"sent"};
  if(variant==="media")message.attachments=[{id:chatId(),name:"shared-artwork.png",mime:"image/png",size:100,key:"private",nonce:"private",digest:"private"}];
  const state={reads:[] as string[],downloads:0};(window as any).shareFixture=state;
  const service={me:{account},snapshot:{groups:[group],rooms:{[roomKey(group.id,channel.id)]:{messages:[message]}}},
    api:async(path:string)=>{state.reads.push(path);return {token:variant==="no-link"?null:"a".repeat(43)};},
    attachment:async()=>{state.downloads++;const canvas=document.createElement("canvas");canvas.width=400;canvas.height=240;const context=canvas.getContext("2d")!;context.fillStyle="#278e83";context.fillRect(0,0,400,240);context.fillStyle="#fff";context.font="30px sans-serif";context.fillText("Shared from Chats",65,125);return new Promise<Blob>(resolve=>canvas.toBlob(blob=>resolve(blob!),"image/png"));},
  } as unknown as ChatService;
  return <div className="chat-workspace has-group has-conversation" style={{height:480,maxWidth:800,margin:"24px auto"}}><section className="chat-conversation"><header className="chat-room-header"><strong>Open Social Builders</strong></header><div className="chat-message-scroll"><MessageBubble message={message} group={group} channel={channel} people={{name:()=>"Maya",graph:undefined,friends:[],blocked:[],loading:false,error:undefined,refresh:async()=>{}}} service={service} onReply={()=>{}} onEdit={()=>{}} pinned={false}/></div></section></div>;
}
createRoot(document.getElementById("root")!).render(<StrictMode><MemoryRouter initialEntries={["/chats"]}><GlassBackdrop/><main className="main"><Routes><Route path="/chats" element={<Fixture/>}/><Route path="/compose" element={<ComposerPage/>}/><Route path="/" element={<p>Post queued</p>}/></Routes></main></MemoryRouter></StrictMode>);
