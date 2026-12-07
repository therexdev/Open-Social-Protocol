import {IMAGE_SIZES,imageAtoms,prepareImageReference} from "./imageOptions";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button, Notice } from "../../components/ui";
import { Icon } from "../../components/Icon";
import { stageUploads } from "../composer/uploadSelection";
import { useKai } from "./useKai";
import type { KaiClient, KaiImage, KaiImageFile } from "./client";
import "./images.css";

export function imagePostFile(image:{id:string;dataUri:string}):File {
  const prefix="data:image/png;base64,";
  if(!image.dataUri.startsWith(prefix))throw Error("This image could not be prepared for sharing.");
  const bytes=Uint8Array.from(atob(image.dataUri.slice(prefix.length)),c=>c.charCodeAt(0));
  return new File([bytes],`KAI-${image.id.slice(0,12)}.png`,{type:"image/png"});
}
function ImageTile({image,client,onOpen}:{image:KaiImage;client:KaiClient;onOpen:(image:KaiImageFile)=>void}) {
  const ref=useRef<HTMLButtonElement>(null),[loaded,setLoaded]=useState<KaiImageFile>(),[error,setError]=useState(false),[retry,setRetry]=useState(0);
  useEffect(()=>{let alive=true;const observer=new IntersectionObserver(entries=>{
    if(entries.some(e=>e.isIntersecting)){observer.disconnect();void client.readImage(image.id).then(value=>{if(alive)setLoaded(value);}).catch(()=>{if(alive)setError(true);});}
  },{rootMargin:"120px"});if(ref.current)observer.observe(ref.current);return()=>{alive=false;observer.disconnect();};},[image.id,client,retry]);
  return <button ref={ref} className="kai-gallery-tile" aria-label={`Open image: ${image.prompt}`} onClick={()=>{if(loaded)onOpen(loaded);else if(error){setError(false);setRetry(v=>v+1);}}}>
    {loaded?<img src={loaded.dataUri} alt={image.prompt}/>:<span className="kai-gallery-placeholder"><Icon name={error?"refresh":"photo"} size={30}/>{error?"Tap to retry":"Loading image…"}</span>}
    <span className="kai-gallery-caption">{image.prompt}</span><time>{new Date(image.createdAt).toLocaleDateString(undefined,{month:"short",day:"numeric"})}</time>
  </button>;
}
export function ImagesPanel({linked,hidden=false,savedOnly=false,onEdit}:{linked:boolean;hidden?:boolean;savedOnly?:boolean;onEdit?:(image:KaiImageFile)=>void}) {
  const {client,overview,loading,refreshing,refresh,redraw}=useKai(),navigate=useNavigate();
  const [prompt,setPrompt]=useState(client?.state.pendingImage?.prompt||""),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const [view,setView]=useState<"create"|"saved">(savedOnly?"saved":"create"),[items,setItems]=useState<KaiImage[]>([]),[cursor,setCursor]=useState<string|null>(null),[galleryBusy,setGalleryBusy]=useState(false),[galleryError,setGalleryError]=useState("");
  const [selected,setSelected]=useState<KaiImageFile>(),[deleting,setDeleting]=useState(false),[deleteBusy,setDeleteBusy]=useState(false),[detailError,setDetailError]=useState("");
  const [size,setSize]=useState("1024x1024"),[reference,setReference]=useState<string>(),[referenceName,setReferenceName]=useState(""),[preparing,setPreparing]=useState(false);
  const uploadId=useRef(0),referenceInput=useRef<HTMLInputElement>(null);
  const dialog=useRef<HTMLDialogElement>(null),active=useRef(client),loadId=useRef(0);active.current=client;
  const model=overview?.imageModels?.find(m=>m.model==="akash-flux2-klein-4b"),pending=client?.state.pendingImage,image=client?.state.lastImage;
  useEffect(()=>{setPrompt(client?.state.pendingImage?.prompt||"");setSize(client?.state.pendingImage?.size??"1024x1024");setReference(client?.state.pendingImage?.reference);setReferenceName("");uploadId.current++;setPreparing(false);setBusy(false);setError("");setItems([]);setSelected(undefined);setCursor(null);setGalleryError("");},[client]);
  const load=useCallback(async(next?:string)=>{
    if(!client)return;const id=++loadId.current;setGalleryBusy(true);setGalleryError("");
    try{const result=await client.listImages(next);if(active.current!==client||id!==loadId.current)return;
      setItems(old=>next?[...old,...result.images.filter(i=>!old.some(v=>v.id===i.id))]:result.images);setCursor(result.nextCursor);
    }catch(e){if(active.current===client&&id===loadId.current)setGalleryError((e as Error).message);}
    finally{if(active.current===client&&id===loadId.current)setGalleryBusy(false);}
  },[client]);
  useEffect(()=>{if(hidden||!client)return;let alive=true;
    const update=async()=>{if(document.visibilityState==="hidden")return;
      try{if(client.capabilities?.imageGalleryVersion===1)await client.importLastImage(linked);}catch{/* Keep the local result available if an older cache has expired. */}
      if(alive)await load();
    };void update();window.addEventListener("focus",update);window.addEventListener("online",update);
    return()=>{alive=false;window.removeEventListener("focus",update);window.removeEventListener("online",update);};
  },[hidden,client,linked,load]);
  useEffect(()=>{if(hidden)setSelected(undefined);},[hidden]);
  useEffect(()=>{const el=dialog.current;if(!el)return;if(selected&&!el.open){if(el.showModal)el.showModal();else el.setAttribute("open","");}else if(!selected&&el.open){if(el.close)el.close();else el.removeAttribute("open");}},[selected]);
  const editingAvailable=model?.imageEditingVersion===1;
  const sizes=IMAGE_SIZES.filter(option=>!model?.sizes?.length||model.sizes.some(s=>s.size===option.size));
  const currentSize=pending?.size??size,currentReference=pending?.reference??reference;
  const cost=Number(imageAtoms(currentSize,!!currentReference))/100000;
  async function attach(file:File,name=file.name){
    const id=++uploadId.current,owner=client;setPreparing(true);setError("");
    try{const value=await prepareImageReference(file);if(id!==uploadId.current||active.current!==owner)return;setReference(value);setReferenceName(name);}
    catch(e){if(id===uploadId.current&&active.current===owner)setError((e as Error).message);}
    finally{if(id===uploadId.current&&active.current===owner)setPreparing(false);}
  }
  function editImage(value:{id:string;prompt:string;dataUri:string;size?:string}){
    if(onEdit){onEdit({...value,model:"akash-flux2-klein-4b",createdAt:Date.now()});setSelected(undefined);return;}
    setPrompt("");setSize(value.size??"1024x1024");setView("create");setSelected(undefined);void attach(imagePostFile(value),"Image to edit");
  }
  async function generate(){
    if(!client||busy||preparing)return;setBusy(true);setError("");
    try{const task=client.generateImage(prompt,linked,{size,reference});redraw();await task;if(active.current!==client)return;setReference(undefined);setReferenceName("");redraw();await load();void refresh();}catch(e){if(active.current===client)setError((e as Error).message);}finally{if(active.current===client){setBusy(false);redraw();}}
  }
  function share(value:{id:string;dataUri:string}){try{const upload=stageUploads([imagePostFile(value)]);setSelected(undefined);navigate(`/compose?upload=${encodeURIComponent(upload)}`);}catch(e){setError((e as Error).message);setDetailError((e as Error).message);}}
  const open=(value:KaiImageFile)=>{setSelected(value);setDeleting(false);setDetailError("");};
  async function remove(){if(!client||!selected)return;setDeleteBusy(true);setDetailError("");try{await client.deleteImage(selected.id);setItems(v=>v.filter(i=>i.id!==selected.id));setSelected(undefined);setDeleting(false);redraw();}catch(e){setDetailError((e as Error).message);}finally{setDeleteBusy(false);}}
  return <section hidden={hidden} className="kai-image-panel" aria-labelledby="kai-image-title">
    {!savedOnly&&<header><span className="kai-orb" aria-hidden="true"><Icon name="photo" size={28}/></span><div><h2 id="kai-image-title">{view==="saved"?"Your images":"Create an image"}</h2><p>{view==="saved"?"Saved automatically. Ready whenever inspiration strikes.":"Turn an idea into something you can share."}</p></div></header>}
    {!savedOnly&&<div className="kai-image-tabs"><button aria-pressed={view==="create"} onClick={()=>setView("create")}><Icon name="plus" size={17}/>Create image</button><button aria-pressed={view==="saved"} onClick={()=>{setView("saved");void load();}}><Icon name="photo" size={17}/>Saved images</button></div>}
    {view==="create"?<>
      <label className="kai-image-model" htmlFor="kai-image-model">Image model<select id="kai-image-model" value="akash-flux2-klein-4b" disabled={busy||!!pending} onChange={()=>{}}><option value="akash-flux2-klein-4b">FLUX.2 klein 4B</option></select></label>
      <label className="kai-image-model" htmlFor="kai-image-size">Image size<select id="kai-image-size" value={currentSize} disabled={busy||!!pending||!editingAvailable} onChange={e=>setSize(e.target.value)}>{sizes.map(option=><option key={option.size} value={option.size}>{option.label}</option>)}</select></label>
      <div className="kai-reference-controls"><input ref={referenceInput} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)void attach(file);}}/>
        {currentReference?<div className="kai-reference"><img src={`data:image/png;base64,${currentReference}`} alt="Reference for the next image"/><span>{referenceName||"Reference image"}</span><Button disabled={busy||!!pending||preparing} variant="ghost" onClick={()=>{setReference(undefined);setReferenceName("");}}>Remove reference</Button></div>:<Button disabled={!editingAvailable||busy||!!pending||preparing} busy={preparing} onClick={()=>referenceInput.current?.click()}><Icon name="upload"/>Upload reference</Button>}
        {currentReference&&<p className="hint">Describe what to change and what to keep. The original stays saved; each edit creates a new image.</p>}
        {!editingAvailable&&<p className="hint">More sizes and image editing become available after the KAI server update.</p>}
      </div>
      <p className="kai-image-price">{currentSize.replace("x"," × ")} · {cost.toLocaleString(undefined,{maximumFractionDigits:5})} credits{currentReference?" including reference":" per image"}. Free credits first, then membership and purchased credits.</p>
      {error&&<Notice kind="error">{error}</Notice>}
      {image&&!currentReference&&<figure className="kai-latest-image"><button type="button" className="kai-open-image" aria-label="Open generated image" onClick={()=>open({...image,model:"akash-flux2-klein-4b",createdAt:Date.now()})}><img src={image.dataUri} alt={image.prompt}/></button><figcaption>{image.prompt}</figcaption><div className="kai-image-actions"><Button disabled={!editingAvailable||busy||!!pending||preparing} onClick={()=>editImage(image)}><Icon name="edit"/>Edit with AI</Button><Button onClick={()=>share(image)}><Icon name="share"/>Share to post</Button><a className="btn" href={image.dataUri} download={`kai-${image.id}.png`}><Icon name="download"/>Download</a></div></figure>}
      <form onSubmit={e=>{e.preventDefault();void generate();}}><label htmlFor="kai-image-prompt">{currentReference?"Describe your edits":"Describe your image"}</label><textarea id="kai-image-prompt" rows={4} maxLength={4000} value={prompt} onChange={e=>setPrompt(e.target.value)} disabled={busy||!!pending}/>
        {!model?.available&&!pending&&<div className="kai-image-status" role="status"><span>{loading||refreshing?"Checking image availability…":!overview?"Connect to KAI to check image availability.":"FLUX.2 is temporarily unavailable. We’ll keep checking for you."}</span><Button type="button" variant="ghost" busy={refreshing} disabled={loading||!client} onClick={()=>void refresh()}><Icon name="refresh" size={16}/>Check again</Button></div>}
        <Button type="submit" variant="primary" busy={busy} disabled={preparing||!client||(!busy&&client.chatBusy)||(!pending&&(!model?.available||!prompt.trim()))}>{pending?"Recover saved image":currentReference?"Generate edited image":"Generate image"}</Button>
        <small className="kai-image-save-note">{client?.capabilities?.imageGalleryVersion===1?"Images are saved to this Open Social account until you delete them.":"Saved images become available after the image service update."}</small>
        {pending&&!busy&&<Button type="button" variant="ghost" onClick={()=>{if(confirm("Clear this saved request? Recover it first if the connection was interrupted. Starting another request can generate another billable image."))void client!.clearImageRequest().then(()=>{setPrompt("");redraw();}).catch(e=>setError(e.message));}}>New image request</Button>}
      </form>
    </>:<>
      <div className="kai-gallery-toolbar"><span>Private to your account · Available across devices</span><Button variant="ghost" busy={galleryBusy} onClick={()=>void load()}><Icon name="refresh" size={16}/>Refresh</Button></div>
      {galleryError&&<Notice kind="error">{galleryError}</Notice>}
      <div className="kai-image-gallery">{client&&items.map(value=><ImageTile key={value.id} image={value} client={client} onOpen={open}/>)}</div>
      {!items.length&&!galleryBusy&&!galleryError&&<div className="kai-gallery-empty"><Icon name="photo" size={38}/><h3>A place for your ideas</h3><p>Every image you create will appear here.</p>{!savedOnly&&<Button onClick={()=>setView("create")}>Create your first image</Button>}</div>}
      {galleryBusy&&<p role="status">Opening your images…</p>}{cursor&&<Button disabled={galleryBusy} onClick={()=>void load(cursor)}>Load more images</Button>}
    </>}
    <dialog ref={dialog} className="dialog kai-image-detail" aria-label="Saved image" onCancel={e=>{e.preventDefault();if(!deleteBusy)setSelected(undefined);}} onClose={()=>setSelected(undefined)}>
      {selected&&<><header><h2>Saved image</h2><Button variant="ghost" aria-label="Close saved image" disabled={deleteBusy} onClick={()=>setSelected(undefined)}><Icon name="close"/></Button></header><img src={selected.dataUri} alt={selected.prompt}/><p className="kai-image-detail-prompt">{selected.prompt}</p><small>{new Date(selected.createdAt).toLocaleString()}</small><div className="kai-image-actions"><Button variant="primary" onClick={()=>share(selected)}><Icon name="share"/>Share to post</Button><Button disabled={!editingAvailable||busy||!!pending||preparing} onClick={()=>editImage(selected)}><Icon name="edit"/>Edit with AI</Button>{!savedOnly&&<Button variant="ghost" onClick={()=>{setPrompt(selected.prompt);setView("create");setSelected(undefined);}}>Use prompt</Button>}<a className="btn" href={selected.dataUri} download={`kai-${selected.id}.png`}><Icon name="download"/>Download</a><Button variant="ghost" onClick={()=>setDeleting(true)}>Delete</Button></div>{deleting&&<div className="kai-image-delete"><p>Delete this image from your saved images on all devices? Any posts you’ve shared remain published.</p><Button variant="danger" busy={deleteBusy} onClick={()=>void remove()}>Delete image</Button><Button variant="ghost" disabled={deleteBusy} onClick={()=>setDeleting(false)}>Keep image</Button></div>}{detailError&&<Notice kind="error">{detailError}</Notice>}</>}
    </dialog>
  </section>;
}
