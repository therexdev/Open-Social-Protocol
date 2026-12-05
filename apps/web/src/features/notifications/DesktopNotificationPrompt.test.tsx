import {act} from "react";
import {createRoot} from "react-dom/client";
import {MemoryRouter} from "react-router-dom";
import {afterEach,beforeEach,expect,it,vi} from "vitest";
import {DesktopNotificationPrompt} from "./DesktopNotificationPrompt";
const fixture=vi.hoisted(()=>({account:"alice",service:{me:{account:"alice"},api:vi.fn()},snapshot:{ready:true,connected:true}}));
vi.mock("../chat/ChatProvider",()=>({useChat:()=>fixture}));
vi.mock("../../vault/context",()=>({useVault:(pick:(state:object)=>unknown)=>pick({status:"unlocked",account:fixture.account})}));
let host:HTMLDivElement,root:ReturnType<typeof createRoot>,original:PropertyDescriptor|undefined;
let request:ReturnType<typeof vi.fn>,subscribe:ReturnType<typeof vi.fn>,unsubscribe:ReturnType<typeof vi.fn>,postMessage:ReturnType<typeof vi.fn>;
const status={available:true,enabled:false,publicKey:"AQID"};
beforeEach(()=>{
  vi.useFakeTimers();localStorage.clear();vi.spyOn(navigator,"userAgent","get").mockReturnValue("Desktop browser");
  original=Object.getOwnPropertyDescriptor(navigator,"serviceWorker");
  request=vi.fn().mockImplementation(async()=>{Object.assign(Notification,{permission:"granted"});return "granted";});
  vi.stubGlobal("Notification",{permission:"default",requestPermission:request});vi.stubGlobal("PushManager",class {});
  unsubscribe=vi.fn().mockResolvedValue(true);subscribe=vi.fn().mockResolvedValue({toJSON:()=>({endpoint:"fixture"}),unsubscribe});postMessage=vi.fn();
  const registration={active:{postMessage},pushManager:{getSubscription:vi.fn().mockResolvedValue(null),subscribe}};
  Object.defineProperty(navigator,"serviceWorker",{configurable:true,value:{getRegistration:async()=>registration,ready:Promise.resolve(registration)}});
  fixture.service.api.mockReset();fixture.service.api.mockResolvedValue(status);
  host=document.createElement("div");document.body.append(host);root=createRoot(host);
});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();if(original)Object.defineProperty(navigator,"serviceWorker",original);else delete (navigator as any).serviceWorker;vi.useRealTimers();vi.unstubAllGlobals();vi.restoreAllMocks();});
async function render(path="/"){await act(async()=>root.render(<MemoryRouter initialEntries={[path]}><DesktopNotificationPrompt/></MemoryRouter>));await act(async()=>vi.advanceTimersByTimeAsync(4000));}
it("invites desktop users, requests permission in their click, and connects this browser to their account",async()=>{
  await render();expect(host.textContent).toContain("Stay in the loop");expect(request).not.toHaveBeenCalled();
  const before=fixture.service.api.mock.calls.length;
  request.mockImplementation(()=>{expect(fixture.service.api).toHaveBeenCalledTimes(before);Object.assign(Notification,{permission:"granted"});return Promise.resolve("granted");});
  await act(async()=>[...host.querySelectorAll("button")].find(button=>button.textContent==="Enable notifications")!.click());
  expect(request).toHaveBeenCalledOnce();expect(subscribe).toHaveBeenCalledOnce();
  expect(fixture.service.api).toHaveBeenCalledWith("/push",{endpoint:"fixture"});expect(postMessage).toHaveBeenCalledWith({type:"PUSH_ACCOUNT",account:"alice"});
  expect(host.querySelector("aside")).toBeNull();
});
it("keeps a dismissed invitation dismissed and does not request permission",async()=>{
  await render();await act(async()=>[...host.querySelectorAll("button")].find(button=>button.textContent==="Not now")!.click());
  expect(host.querySelector("aside")).toBeNull();expect(Number(localStorage.getItem("osp:desktop-notification-suggestion:alice"))).toBeGreaterThan(Date.now());expect(request).not.toHaveBeenCalled();
});
it("respects blocked browser permissions and keeps the invitation out of phones and settings",async()=>{
  Object.assign(Notification,{permission:"denied"});await render();expect(host.querySelector("aside")).toBeNull();expect(request).not.toHaveBeenCalled();
  await act(async()=>root.render(null));Object.assign(Notification,{permission:"default"});vi.spyOn(navigator,"userAgent","get").mockReturnValue("iPhone");await render();expect(host.querySelector("aside")).toBeNull();
  await act(async()=>root.render(null));vi.spyOn(navigator,"userAgent","get").mockReturnValue("Desktop browser");await render("/settings");expect(host.querySelector("aside")).toBeNull();
});
it("removes a newly created subscription if account registration fails and leaves a retryable message",async()=>{
  fixture.service.api.mockImplementation(async(_path,body)=>{if(body)throw Error("Temporary connection error");return status;});
  await render();await act(async()=>[...host.querySelectorAll("button")].find(button=>button.textContent==="Enable notifications")!.click());
  expect(unsubscribe).toHaveBeenCalledOnce();expect(host.textContent).toContain("Temporary connection error");expect(postMessage).not.toHaveBeenCalled();
});
it("allows a dismissed permission request to be retried without creating a subscription",async()=>{
  request.mockResolvedValue("default");await render();
  await act(async()=>[...host.querySelectorAll("button")].find(button=>button.textContent==="Enable notifications")!.click());
  expect(host.textContent).toContain("Notifications were not enabled");expect(subscribe).not.toHaveBeenCalled();expect(postMessage).not.toHaveBeenCalled();
});
it("does not register an old account after its invitation unmounts during the permission request",async()=>{
  let finish!:(permission:string)=>void;request.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));await render();
  await act(async()=>[...host.querySelectorAll("button")].find(button=>button.textContent==="Enable notifications")!.click());
  await act(async()=>root.render(null));await act(async()=>finish("granted"));
  expect(subscribe).not.toHaveBeenCalled();expect(postMessage).not.toHaveBeenCalled();expect(fixture.service.api.mock.calls.every(call=>call.length===1)).toBe(true);
});
