import {act} from "react";
import {createRoot,type Root} from "react-dom/client";
import {it,expect,vi,afterEach} from "vitest";
import {firstLink,linkMetadata,StoredLinkPreview,useLinkPreview,LinkPreview} from "./LinkPreview";
vi.mock("../../api/services",()=>({useServices:()=>({resolved:{indexerUrl:"https://indexer.example"}})}));
let root:Root|undefined,host:HTMLDivElement|undefined;
afterEach(async()=>{if(root)await act(async()=>root!.unmount());host?.remove();vi.useRealTimers();vi.unstubAllGlobals();});
const value={url:"https://example.com/article",title:"A title",description:"Some information",siteName:"Example",image:"https://example.com/card.jpg"};
it("binds metadata to the first actual link and rejects unsafe URLs",()=>{
 expect(firstLink("Read [this](https://example.com/article). More.")).toBe(value.url);
 expect(linkMetadata({...value,url:"javascript:alert(1)"},value.url)).toBeUndefined();
 expect(linkMetadata({...value,url:"https://other.example"},value.url)).toBeUndefined();
 expect(linkMetadata({...value,image:"javascript:alert(1)"},value.url)?.image).toBeUndefined();
});
it("hides attached-media previews and closes a visible card",async()=>{
 host=document.createElement("div");document.body.append(host);root=createRoot(host);
 await act(async()=>root!.render(<StoredLinkPreview raw={value} text={value.url} hasMedia/>));expect(host.querySelector("a")).toBeNull();
 await act(async()=>root!.render(<StoredLinkPreview raw={value} text={value.url}/>));expect(host.querySelector("a")!.href).toBe(value.url);
 expect(host.querySelector("img")!.src).toContain("https://indexer.example/v1/link-preview/image?");
 await act(async()=>host!.querySelector<HTMLButtonElement>("button")!.click());expect(host.querySelector("a")).toBeNull();
});
it("fetches only while composing and drops stale previews on URL or media changes",async()=>{
 vi.useFakeTimers();const fetcher=vi.fn().mockResolvedValue(Response.json(value));vi.stubGlobal("fetch",fetcher);
 let stored:any;function Composer({text,media=false}:{text:string;media?:boolean}){const link=useLinkPreview(text,media);stored=link.preview;return link.preview?<LinkPreview value={link.preview} onClose={link.dismiss}/>:null;}
 host=document.createElement("div");root=createRoot(host);
 await act(async()=>root!.render(<Composer text={value.url}/>));await act(async()=>{vi.advanceTimersByTime(500);});expect(fetcher).toHaveBeenCalledTimes(1);expect(stored).toEqual(value);
 await act(async()=>root!.render(<Composer text={value.url} media/>));expect(stored).toBeUndefined();
 await act(async()=>root!.render(<Composer text="https://different.example/"/>));expect(stored).toBeUndefined();
});
it("retains a dismissed preview when reopening a draft",async()=>{
 vi.useFakeTimers();const fetcher=vi.fn();vi.stubGlobal("fetch",fetcher);let stored:any;
 function Composer(){const link=useLinkPreview(value.url,false,null);stored=link.stored;return null;}
 host=document.createElement("div");root=createRoot(host);await act(async()=>root!.render(<Composer/>));await act(async()=>{vi.advanceTimersByTime(600);});expect(stored).toBeNull();expect(fetcher).not.toHaveBeenCalled();
});
