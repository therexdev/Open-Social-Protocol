import { useEffect, useState } from "react";
import { Button, Notice } from "../../components/ui";
import { Icon } from "../../components/Icon";
import { useKai } from "./useKai";

export function ImagesPanel({linked,hidden=false}:{linked:boolean;hidden?:boolean}) {
  const {client,overview,loading,refreshing,refresh,redraw}=useKai();
  const [prompt,setPrompt]=useState(client?.state.pendingImage?.prompt||""),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const model=overview?.imageModels?.find(m=>m.model==="akash-flux2-klein-4b"),pending=client?.state.pendingImage,image=client?.state.lastImage;
  useEffect(()=>{setPrompt(client?.state.pendingImage?.prompt||"");setError("");},[client]);
  async function generate(){
    if(!client||busy)return;setBusy(true);setError("");
    try{const task=client.generateImage(prompt,linked);redraw();await task;redraw();void refresh();}catch(e){setError((e as Error).message);}finally{setBusy(false);redraw();}
  }
  return <section hidden={hidden} className="kai-image-panel" aria-labelledby="kai-image-title">
    <header><span className="kai-orb" aria-hidden="true"><Icon name="photo" size={28}/></span><div><h2 id="kai-image-title">Create an image</h2><p>Turn an idea into something you can share.</p></div></header>
    <label className="kai-image-model" htmlFor="kai-image-model">Image model
      <select id="kai-image-model" value="akash-flux2-klein-4b" disabled={busy||!!pending} onChange={()=>{}}><option value="akash-flux2-klein-4b">FLUX.2 klein 4B</option></select>
    </label>
    <p className="kai-image-price">1024 × 1024 · {model?.creditsPerImage||"17.5"} credits per image. Free credits first, then membership and purchased credits.</p>
    {error&&<Notice kind="error">{error}</Notice>}
    {image&&<figure><img src={image.dataUri} alt={image.prompt}/><figcaption>{image.prompt}</figcaption><a className="btn" href={image.dataUri} download={`kai-${image.id}.png`}>Save image</a></figure>}
    <form onSubmit={e=>{e.preventDefault();void generate();}}><label htmlFor="kai-image-prompt">Describe your image</label>
      <textarea id="kai-image-prompt" rows={4} maxLength={4000} value={prompt} onChange={e=>setPrompt(e.target.value)} disabled={busy||!!pending}/>
      {!model?.available&&!pending&&<div className="kai-image-status" role="status"><span>{loading||refreshing?"Checking image availability…":!overview?"Connect to KAI to check image availability.":"FLUX.2 is temporarily unavailable. We’ll keep checking for you."}</span><Button type="button" variant="ghost" busy={refreshing} disabled={loading||!client} onClick={()=>void refresh()}><Icon name="refresh" size={16}/>Check again</Button></div>}
      <Button type="submit" variant="primary" busy={busy} disabled={!client||(!busy&&client.chatBusy)||(!pending&&(!model?.available||!prompt.trim()))}>{pending?"Recover saved image":"Generate image"}</Button>
      {pending&&!busy&&<Button type="button" variant="ghost" onClick={()=>{if(confirm("Clear this saved request? Recover it first if the connection was interrupted. Starting another request can generate another billable image."))void client!.clearImageRequest().then(()=>{setPrompt("");redraw();}).catch(e=>setError(e.message));}}>New image request</Button>}
    </form>
  </section>;
}
