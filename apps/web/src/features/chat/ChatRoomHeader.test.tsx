import {act} from "react";
import {createRoot} from "react-dom/client";
import {MemoryRouter} from "react-router-dom";
import {afterEach,beforeEach,expect,it,vi} from "vitest";
import {directChatGroup,Signer} from "@osp/sdk";
import {ChatRoomHeader} from "./ChatPage";
import {shortAddress} from "../../util/format";
const fixture=vi.hoisted(()=>({protocol:{},handle:vi.fn()}));
vi.mock("../../api/services",()=>({useServices:()=>({protocol:fixture.protocol})}));
vi.mock("../profile/profileHandle",()=>({resolveProfileHandle:fixture.handle}));
const me=Signer.fromSeed("header-me").getAddress(),peer=Signer.fromSeed("header-peer").getAddress(),other=Signer.fromSeed("header-other").getAddress();
let host:HTMLDivElement,root:ReturnType<typeof createRoot>;
const info=vi.fn(),search=vi.fn();
beforeEach(()=>{fixture.handle.mockReset().mockResolvedValue("ogrex");info.mockReset();search.mockReset();host=document.createElement("div");document.body.append(host);root=createRoot(host);});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();});
async function render(account=peer){const group=directChatGroup(me,account);await act(async()=>root.render(<MemoryRouter><ChatRoomHeader group={group} channel={group.channels[0]!} me={me} people={{name:()=>"Rex"}} onBack={()=>{}} onInfo={info} onSearch={search}/></MemoryRouter>));}
it("shows a verified Koinos nickname in place of the address and keeps actions together on the right",async()=>{
  await render();expect(host.querySelector(".chat-heading-button strong")?.textContent).toBe("Rex");expect(host.querySelector(".chat-heading-button small")?.textContent).toBe("@ogrex");
  expect(host.querySelector(".chat-room-actions [aria-label='Search loaded messages']")).not.toBeNull();expect(host.querySelector(".chat-room-actions summary")).not.toBeNull();
  await act(async()=>host.querySelector<HTMLButtonElement>("[aria-label='Search loaded messages']")!.click());expect(search).toHaveBeenCalledOnce();
  await act(async()=>host.querySelector("summary")!.click());expect(host.querySelector("details")!.open).toBe(true);
  expect(host.querySelector("a")?.getAttribute("href")).toBe(`/u/${peer}`);
  await act(async()=>[...host.querySelectorAll("button")].find(button=>button.textContent==="Conversation info")!.click());expect(info).toHaveBeenCalledOnce();expect(host.querySelector("details")!.open).toBe(false);
});
it("falls back to an address if no verified nickname is available",async()=>{
  fixture.handle.mockResolvedValue(undefined);await render();expect(host.querySelector(".chat-heading-button small")?.textContent).toBe(shortAddress(peer));
});
it("ignores a late nickname lookup for a different conversation",async()=>{
  let finish!:(handle:string)=>void;fixture.handle.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;})).mockResolvedValue("another-person");
  await render();await render(other);await act(async()=>finish("old-person"));expect(host.querySelector(".chat-heading-button small")?.textContent).toBe("@another-person");
});
