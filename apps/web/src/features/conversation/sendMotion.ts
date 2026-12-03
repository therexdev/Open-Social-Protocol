import "./sendMotion.css";
export interface SendOrigin {left:number;top:number;width:number;height:number}
export function captureSendOrigin(field:HTMLElement|null):SendOrigin|undefined {
  if(!field)return;const r=field.getBoundingClientRect();return {left:r.left,top:r.top,width:r.width,height:r.height};
}
/** A decorative overlay never replaces the queued message or takes focus. */
export function animateSentBubble(origin:SendOrigin|undefined,target:HTMLElement|null):()=>void {
  if(!origin||!target||!target.animate||window.matchMedia("(prefers-reduced-motion: reduce)").matches)return ()=>{};
  const rect=target.getBoundingClientRect(),viewport=window.visualViewport;
  if(!rect.width||!rect.height||rect.height>(viewport?.height??window.innerHeight)*.65)return ()=>{};
  const ghost=target.cloneNode(true) as HTMLElement;
  ghost.removeAttribute("id");ghost.querySelectorAll("[id]").forEach(el=>el.removeAttribute("id"));ghost.setAttribute("aria-hidden","true");ghost.inert=true;ghost.className+=" send-flight";
  const style=getComputedStyle(target);
  Object.assign(ghost.style,{position:"fixed",left:`${rect.left}px`,top:`${rect.top}px`,width:`${rect.width}px`,height:`${rect.height}px`,margin:"0",boxSizing:"border-box",font:style.font,color:style.color,background:style.background,border:style.border,padding:style.padding,transformOrigin:"50% 70%",pointerEvents:"none"});
  document.body.append(ghost);const prior=target.style.visibility;target.style.visibility="hidden";
  const dx=origin.left+origin.width/2-(rect.left+rect.width/2),dy=origin.top+origin.height/2-(rect.top+rect.height/2);
  const sx=Math.max(.45,Math.min(1.15,origin.width/rect.width)),sy=Math.max(.28,Math.min(.8,origin.height/rect.height));
  const at=(x:number,y:number,a:number,b:number)=>`translate3d(${x}px,${y}px,0) scale(${a},${b})`;
  const motion=ghost.animate([
    {offset:0,transform:at(dx,dy,sx*.8,sy*.8),opacity:0,borderRadius:"50% 46% 48% 52%",filter:"blur(1px)"},
    {offset:.17,transform:at(dx,dy-8,sx,sy*1.15),opacity:1,borderRadius:"46% 54% 42% 58%",filter:"blur(0px)"},
    {offset:.52,transform:at(dx*.45,dy*.45-14,1.04,.94),opacity:1,borderRadius:"34px 28px 36px 26px"},
    {offset:.84,transform:at(0,-3,.985,1.025),opacity:1,borderRadius:style.borderRadius},
    {offset:1,transform:at(0,0,1,1),opacity:1,borderRadius:style.borderRadius}
  ],{duration:460,easing:"cubic-bezier(.2,.7,.22,1)",fill:"both"});
  let done=false;
  const cleanup=()=>{if(done)return;done=true;target.style.visibility=prior;ghost.remove();motion.cancel();viewport?.removeEventListener("resize",settle);window.removeEventListener("resize",settle);document.removeEventListener("pointerdown",settle,true);};
  // If the user closes the keyboard or starts interacting, settle in the actual
  // layout instead of chasing an obsolete screen coordinate.
  const settle=()=>{cleanup();if(target.isConnected)target.animate([{opacity:.45},{opacity:1}],{duration:120});};
  motion.finished.then(cleanup,cleanup);viewport?.addEventListener("resize",settle);window.addEventListener("resize",settle);document.addEventListener("pointerdown",settle,true);
  return cleanup;
}
export function revealSentMessage(scroll:HTMLElement|null,id:string,origin?:SendOrigin):()=>void {
  let stop=()=>{};const frame=requestAnimationFrame(()=>{
    if(scroll)scroll.scrollTop=scroll.scrollHeight;
    stop=animateSentBubble(origin,document.getElementById(`chat-message-${id}`)?.querySelector<HTMLElement>(".chat-bubble")??null);
  });return()=>{cancelAnimationFrame(frame);stop();};
}
