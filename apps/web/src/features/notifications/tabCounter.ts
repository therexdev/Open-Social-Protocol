import {useEffect} from "react";

/** Follow route and social-preview titles without overwriting them or losing the unread count. */
export function useTabNotificationCounter(count:number){
  useEffect(()=>{
    const title=document.querySelector("title");
    if(!title)return;
    let base=document.title,lastRendered=base;
    const update=()=>{
      if(document.title!==lastRendered)base=document.title;
      const next=count>0?`(${count>99?"99+":count}) ${base}`:base;
      lastRendered=next;
      if(document.title!==next)document.title=next;
    };
    const observer=new MutationObserver(update);
    observer.observe(title,{childList:true,characterData:true,subtree:true});
    update();
    return()=>{observer.disconnect();if(document.title===lastRendered&&count>0)document.title=base;};
  },[count]);
}
