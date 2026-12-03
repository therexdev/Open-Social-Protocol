import {act} from "react";
import {createRoot,type Root} from "react-dom/client";
import {MemoryRouter,useLocation} from "react-router-dom";
import {afterEach,expect,it,vi} from "vitest";
import {ImagesPanel} from "./ImagesPanel";
import {getStagedUploads,clearStagedUploads} from "../composer/uploadSelection";

const h=vi.hoisted(()=>({value:{} as any}));
vi.mock("./useKai",()=>({useKai:()=>h.value}));
let root:Root|undefined,host:HTMLDivElement|undefined,upload:string|null=null;
afterEach(async()=>{if(root)await act(async()=>root!.unmount());host?.remove();clearStagedUploads(upload);vi.unstubAllGlobals();vi.restoreAllMocks();});
function Destination(){const route=useLocation();upload=new URLSearchParams(route.search).get("upload");return <output>{route.pathname}</output>;}
it("shares a saved gallery image as an attachment in the regular post composer without generating or publishing",async()=>{
  const id="a".repeat(64),metadata={id,prompt:"A green robot",model:"akash-flux2-klein-4b",createdAt:1800000000000};
  const image={...metadata,dataUri:"data:image/png;base64,iVBORw0KGgo="};
  const client={state:{},capabilities:{imageGalleryVersion:1},listImages:vi.fn().mockResolvedValue({images:[metadata],nextCursor:null}),readImage:vi.fn().mockResolvedValue(image),importLastImage:vi.fn().mockResolvedValue(undefined),generateImage:vi.fn()};
  h.value={client,overview:{imageModels:[]},refresh:vi.fn(),redraw:vi.fn()};
  vi.stubGlobal("IntersectionObserver",class{constructor(private cb:IntersectionObserverCallback){}observe(target:Element){this.cb([{isIntersecting:true,target}] as IntersectionObserverEntry[],this as unknown as IntersectionObserver);}disconnect(){}unobserve(){}});
  host=document.createElement("div");document.body.append(host);root=createRoot(host);
  await act(async()=>root!.render(<MemoryRouter initialEntries={["/kai"]}><ImagesPanel linked={false}/><Destination/></MemoryRouter>));
  const button=(label:string)=>[...host!.querySelectorAll<HTMLButtonElement>("button")].find(b=>b.textContent===label)!;
  await act(async()=>button("Saved images").click());
  await act(async()=>host!.querySelector<HTMLButtonElement>(".kai-gallery-tile")!.click());
  expect(host.querySelector("dialog")!.open).toBe(true);
  await act(async()=>button("Share to post").click());
  expect(host.querySelector("output")!.textContent).toBe("/compose");
  const files=getStagedUploads(upload)!;expect(files).toHaveLength(1);expect(files[0]!.type).toBe("image/png");expect(files[0]!.size).toBe(8);
  expect(files[0]!.name).toBe(`KAI-${id.slice(0,12)}.png`);
  expect(upload).not.toContain(metadata.prompt);expect(client.generateImage).not.toHaveBeenCalled();
});
