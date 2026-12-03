import {useEffect} from "react";

/** Keep conversation routes inside the visible mobile viewport. Only their
 * lists scroll; sending never scrolls the document or reopens the keyboard. */
export function useConversationViewport(kind:"chat"|"kai") {
  useEffect(()=>{
    const app=document.querySelector<HTMLElement>(`.app-${kind}`),viewport=window.visualViewport;
    if(!app)return;
    document.documentElement.classList.add("conversation-viewport");
    const update=()=>{
      const height=viewport?.height??window.innerHeight,top=viewport?.offsetTop??0;
      app.style.setProperty("--conversation-height",`${height}px`);
      app.style.setProperty("--conversation-top",`${top}px`);
      // Keep the existing KAI selectors working with the same measured frame.
      app.style.setProperty("--kai-viewport-height",`${height}px`);
      app.style.setProperty("--kai-viewport-top",`${top}px`);
      const keyboard=!!viewport&&window.innerHeight-height>120;
      app.classList.toggle(`${kind}-keyboard-open`,keyboard);
    };
    update();viewport?.addEventListener("resize",update);viewport?.addEventListener("scroll",update);window.addEventListener("resize",update);
    return()=>{viewport?.removeEventListener("resize",update);viewport?.removeEventListener("scroll",update);window.removeEventListener("resize",update);document.documentElement.classList.remove("conversation-viewport");app.classList.remove(`${kind}-keyboard-open`);for(const name of ["--conversation-height","--conversation-top","--kai-viewport-height","--kai-viewport-top"])app.style.removeProperty(name);};
  },[kind]);
}
export function keepComposerFocus(event:React.PointerEvent,field:HTMLTextAreaElement|null){
  if(field&&document.activeElement===field)event.preventDefault();
}
