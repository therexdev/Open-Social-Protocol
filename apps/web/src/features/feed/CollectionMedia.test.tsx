import {act} from "react";
import {createRoot,type Root} from "react-dom/client";
import {MemoryRouter} from "react-router-dom";
import {afterEach,beforeEach,expect,it,vi} from "vitest";
import type {PostView} from "../../api/indexer";
import {toBase64url} from "@osp/sdk";
import {CollectionMedia} from "./CollectionMedia";
const harness=vi.hoisted(()=>({post:vi.fn(),content:new Map<string,unknown>()}));
vi.mock("../../api/services",()=>{const indexer={post:harness.post};return {useServices:()=>({indexer})};});
vi.mock("../../vault/context",()=>({useVault:(select:any)=>select({session:{identity:{account:"author"}}})}));
vi.mock("./usePostContent",()=>({usePostContent:(post:PostView)=>harness.content.get(post.postId)}));
vi.mock("./PostCard",()=>({PostCard:({post}:{post:PostView})=><article data-post-id={post.postId}>Canonical item</article>}));
vi.mock("./FeedPage",()=>({usePagedPosts:()=>({items:[],hasMore:false,refresh:vi.fn()})}));
vi.mock("../session",()=>({useCanAct:()=>({ok:true})}));
vi.mock("../post/PrivateReply",()=>({PrivateReply:({post}:{post:PostView})=><form data-reply-to={post.postId}/> }));
vi.mock("../../components/MediaPhoto",()=>({MediaPhoto:({alt}:{alt:string})=><img alt={alt}/> }));
let host:HTMLDivElement,root:Root;
beforeEach(()=>{host=document.createElement("div");document.body.append(host);root=createRoot(host);harness.content.clear();harness.post.mockReset();Object.defineProperties(HTMLDialogElement.prototype,{showModal:{configurable:true,value:function(this:HTMLDialogElement){this.setAttribute("open","");}},close:{configurable:true,value:function(this:HTMLDialogElement){this.removeAttribute("open");}}});});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();Reflect.deleteProperty(HTMLDialogElement.prototype,"showModal");Reflect.deleteProperty(HTMLDialogElement.prototype,"close");});
function fixture(count=10){
 const ids=Array.from({length:count},(_,i)=>toBase64url(new Uint8Array(32).fill(i+1))),parent={postId:"collection",contentHash:"v1",author:"author",mediaItems:ids} as PostView;
 const posts=new Map(ids.map(id=>[id,{postId:id,mediaParent:parent.postId,author:"author"} as PostView]));
 for(const id of ids)harness.content.set(id,{status:"plain",content:{text:`Caption ${id}`,media:[{mime:"image/jpeg",content_hash:new Uint8Array(32),locations:["osp-photo://image"],size:"10"}]}});
 harness.post.mockImplementation(async(id:string)=>posts.get(id));return {parent,ids};
}
it("previews three items plus a remaining count, then moves and comments on canonical media ids",async()=>{
 const {parent,ids}=fixture(50),parentClicked=vi.fn();await act(async()=>root.render(<MemoryRouter><div onClick={parentClicked}><CollectionMedia post={parent} content={{text:"Collection text",media:[]} as never}/></div></MemoryRouter>));
 expect(host.querySelectorAll(".collection-tile")).toHaveLength(4);expect(host.querySelector(".collection-count")?.textContent).toBe("+47");expect(harness.post).toHaveBeenCalledTimes(4);
 await act(async()=>host.querySelector<HTMLElement>('.collection-tile-open')!.click());
 expect(document.body.querySelector(".collection-viewer [data-post-id]")?.getAttribute("data-post-id")).toBe(ids[0]);
 await act(async()=>document.body.querySelector<HTMLButtonElement>('[aria-label="Next media"]')!.click());
 expect(document.body.querySelector(".collection-viewer [data-post-id]")?.getAttribute("data-post-id")).toBe(ids[1]);
 await act(async()=>[...document.body.querySelectorAll("button")].find(button=>button.textContent==="Comment on this media")!.click());
 expect(document.body.querySelector("[data-reply-to]")?.getAttribute("data-reply-to")).toBe(ids[1]);
 await act(async()=>document.body.querySelector<HTMLElement>(".collection-viewer [data-post-id]")!.click());expect(parentClicked).not.toHaveBeenCalled();
});
it("leaves private items without previews or captions and honors inline media placement",async()=>{
 const {parent,ids}=fixture(4);harness.content.set(ids[1]!,{status:"locked"});
 const hex=Array.from(new Uint8Array(32).fill(1),byte=>byte.toString(16).padStart(2,"0")).join("");
 await act(async()=>root.render(<MemoryRouter><CollectionMedia post={parent} expanded content={{text:`Before\n\n[[osp-media:${hex}]]\n\nAfter`,media:[]} as never}/></MemoryRouter>));
 expect(host.querySelectorAll(".collection-inline-item")).toHaveLength(4);expect(host.textContent).not.toContain(`Caption ${ids[1]}`);expect(host.textContent).toContain("Private media");
 expect(host.textContent!.indexOf("Before")).toBeLessThan(host.textContent!.indexOf(`Caption ${ids[0]}`));
 expect(host.textContent!.indexOf("After")).toBeGreaterThan(host.textContent!.indexOf(`Caption ${ids[0]}`));
});
