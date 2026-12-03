import {afterEach,expect,it,vi} from "vitest";
import {animateSentBubble} from "./sendMotion";
import {keepComposerFocus} from "./viewport";
afterEach(()=>{document.body.innerHTML="";vi.restoreAllMocks();vi.unstubAllGlobals();delete (HTMLElement.prototype as any).animate;});
it("sending retains the active textarea without reopening a manually dismissed keyboard",()=>{
 const field=document.createElement("textarea");document.body.append(field);field.focus();const preventDefault=vi.fn();
 keepComposerFocus({preventDefault} as never,field);expect(preventDefault).toHaveBeenCalledOnce();expect(document.activeElement).toBe(field);
 field.blur();preventDefault.mockClear();const focus=vi.spyOn(field,"focus");keepComposerFocus({preventDefault} as never,field);expect(preventDefault).not.toHaveBeenCalled();expect(focus).not.toHaveBeenCalled();
});
it("a keyboard resize settles the decorative bubble without moving or duplicating the real message",()=>{
 vi.stubGlobal("matchMedia",()=>({matches:false}));const viewport=new EventTarget();Object.assign(viewport,{height:600});vi.stubGlobal("visualViewport",viewport);
 const target=document.createElement("div");target.textContent="Hello";target.id="real-message";document.body.append(target);
 target.getBoundingClientRect=()=>({left:200,top:300,width:120,height:50} as DOMRect);
 const cancel=vi.fn(),animate=vi.fn(()=>({cancel,finished:new Promise(()=>{})}));Object.defineProperty(HTMLElement.prototype,"animate",{value:animate,writable:true,configurable:true});
 const original=target.parentNode;const cleanup=animateSentBubble({left:20,top:500,width:300,height:45},target);
 expect(target.parentNode).toBe(original);expect(target.style.visibility).toBe("hidden");const ghost=document.querySelector(".send-flight")!;expect(ghost.getAttribute("aria-hidden")).toBe("true");expect(ghost.id).toBe("");
 viewport.dispatchEvent(new Event("resize"));expect(target.style.visibility).toBe("");expect(document.querySelector(".send-flight")).toBeNull();expect(target.textContent).toBe("Hello");cleanup();expect(cancel).toHaveBeenCalledOnce();
});
it("reduced motion sends without an overlay or a hidden message",()=>{
 vi.stubGlobal("matchMedia",()=>({matches:true}));const target=document.createElement("div");document.body.append(target);target.animate=vi.fn();
 animateSentBubble({left:0,top:0,width:200,height:50},target);expect(target.animate).not.toHaveBeenCalled();expect(target.style.visibility).toBe("");expect(document.querySelector(".send-flight")).toBeNull();
});
