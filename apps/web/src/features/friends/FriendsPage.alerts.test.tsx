import {act} from "react";
import {createRoot} from "react-dom/client";
import {MemoryRouter} from "react-router-dom";
import {expect,it,vi} from "vitest";
import {FriendsPage} from "./FriendsPage";
vi.mock("../messages/useMessagePeople",()=>({useMessagePeople:()=>({name:()=>"Friend",loading:false,refresh:vi.fn(),graph:{friends:[],pendingIncoming:[{account:"requester",requestedAt:String(Date.now())}],pendingOutgoing:[],following:[],followers:[],blocked:[]}})}));
vi.mock("../../vault/context",()=>({useVault:(pick:(state:object)=>unknown)=>pick({account:"me",status:"unlocked"})}));
vi.mock("../profile/useProfileName",()=>({useProfileName:()=>"Friend"}));
vi.mock("./RelationshipActions",()=>({RelationshipActions:()=> <button>Accept request</button>}));
it("opens a notification's Requests tab and identifies its actual friend request",async()=>{
  const host=document.createElement("div");document.body.append(host);const root=createRoot(host);
  try{
    await act(async()=>root.render(<MemoryRouter initialEntries={["/friends?tab=requests#friend-request-requester"]}><FriendsPage/></MemoryRouter>));
    expect(host.querySelector<HTMLElement>('[role="tabpanel"][aria-label="Requests"]')!.hidden).toBe(false);
    expect(host.querySelector("#friend-request-requester")?.textContent).toContain("Accept request");
    expect(host.querySelector<HTMLElement>('[role="tabpanel"][aria-label="Your friends"]')!.hidden).toBe(true);
  }finally{await act(async()=>root.unmount());host.remove();}
});
