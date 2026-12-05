import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { App } from "./App";
import { createVaultStore } from "../../../web/src/vault/store";
import { memoryStorage } from "../../../web/src/vault/storage";
import { unsupportedPasskey } from "../../../web/src/vault/passkey";
import { IndexerClient } from "../../../web/src/api/indexer";
import { useAccount } from "../../../web/src/stores/account";
import { usePanel } from "./store";

vi.mock("../shared/rpc",()=>({rpc:async(type:string)=>type==="vault.status"?{status:"empty",deviceAuthorized:false,network:{deployed:false}}:type==="crosspost.list"?{items:[]}:undefined}));
it("runs the unified composer, groups and messages in one panel, with account gates and no website frame",async()=>{
  Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});window.scrollTo=()=>{};
  const vault=createVaultStore({storage:memoryStorage(),passkey:unsupportedPasskey,kdf:{N:1024,r:8,p:1}});
  await vault.getState().init();await vault.getState().create("correct horse battery");
  const box=document.createElement("div");document.body.append(box);const root=createRoot(box);
  const navigate=async(label:string)=>{
    let link=Array.from(box.querySelectorAll<HTMLAnchorElement>(".client-nav a,.client-menu a")).find(a=>a.textContent===label);
    if(!link){await act(async()=>box.querySelector<HTMLButtonElement>('[aria-label="More menu"]')!.click());link=Array.from(box.querySelectorAll<HTMLAnchorElement>(".client-menu a")).find(a=>a.textContent===label);}
    await act(async()=>link!.click());
  };
  try {
    await act(async()=>{root.render(<MemoryRouter initialEntries={["/compose"]}><App vault={vault} services={resolved=>({resolved:{...resolved,deployed:false,indexerUrl:"",sponsorUrls:[]},indexer:new IndexerClient({baseUrl:""})})}/></MemoryRouter>);});
    await act(async()=>{await vi.dynamicImportSettled();});
    expect(box.querySelector("iframe")).toBeNull();
    expect(Array.from(box.querySelectorAll(".client-nav a")).map(a=>a.textContent)).toEqual(["Feed","Friends","KAI","Messages","Profile"]);
    expect(box.textContent).not.toContain("Open in tab");
    expect(box.querySelector("[contenteditable=true][aria-label='Write a post']")||box.querySelector("textarea")).toBeTruthy();
    expect(Array.from(box.querySelectorAll("button")).map(b=>b.textContent)).toEqual(expect.arrayContaining(["Post","Upload","Poll"]));
    const attachments=box.querySelector<HTMLInputElement>('input[aria-label="Choose post attachments"]');
    expect(attachments?.accept.split(",")).toEqual(["image/*","video/*","audio/*"]);
    expect(attachments?.multiple).toBe(true);
    expect(box.querySelector('summary[aria-label="Record audio or video"]')).toBeTruthy();
    expect(Array.from(box.querySelectorAll('[aria-label="Recording options"] button')).map(b=>b.textContent)).toEqual(["Audio","Video"]);
    await navigate("Groups");expect(box.textContent).toContain("Your groups");
    await navigate("Messages");expect(box.textContent).toContain("Messages");
    await navigate("Create a post");expect(box.querySelector('[aria-label="Close composer"]')).toBeTruthy();expect(box.textContent).not.toContain("Create a post");
    await navigate("Groups");await act(async()=>vault.getState().lock());
    expect(box.textContent).toContain("Unlock your account");expect(box.textContent).not.toContain("Your groups");
  } finally {await act(async()=>root.unmount());box.remove();useAccount.getState().reset();usePanel.setState({status:undefined,loading:true});}
});
