import workerSource from "../../scripts/service-worker.js?raw";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
const source = (base = "/") => workerSource.replace("__BASE__", JSON.stringify(base)).replace("__VERSION__", '"test"').replace("__FILES__", JSON.stringify(["index.html", "assets/app.js", "assets/editor.js", "manifest.webmanifest"].map(path => base + path))).replace("__PRECACHE__", JSON.stringify(["index.html", "assets/app.js", "manifest.webmanifest"].map(path => base + path)));
function worker(online = true, tabs = 1, base = "/") {
  const handlers: Record<string, (event: any) => void> = {};
  const shell = { html: "offline app shell" };
  const saved = new Map<string, unknown>([[`${base}index.html`, shell]]);
  const cache = { delete: vi.fn(async (url:string)=>saved.delete(url)), addAll: vi.fn(async (_requests: Request[]) => {}), match: vi.fn(async (url: string) => (saved.get(url) instanceof Response?(saved.get(url) as Response).clone():saved.get(url))), put: vi.fn(async (url: string, response: unknown) => { saved.set(url, response); }) };
  const caches = { open: vi.fn(async () => cache), keys: vi.fn(async () => ["osp-shell-old", "osp-shell-test", "osp-preview-shell-/dev/temp/DB568/-old", "unrelated"]), delete: vi.fn(async () => true) };
  const makeClient = (url: string) => { const client: any = {url,postMessage:vi.fn(),focus:vi.fn(async()=>client),navigate:vi.fn(async()=>client)};return client; };
  const self = { registration:{showNotification:vi.fn(async()=>{})}, location: { origin: "https://opensocial.online" }, addEventListener: (name: string, fn: any) => { handlers[name] = fn; }, skipWaiting: vi.fn(), clients: { matchAll: vi.fn(async () => Array.from({ length: tabs }, () => makeClient(`https://opensocial.online${base}`))), openWindow:vi.fn(async(url:string)=>makeClient(url)), claim: vi.fn(async () => {}) } };
  const fetch = vi.fn(async () => { if (!online) throw new Error("offline"); return { ok: true, redirected: false, clone() { return this; } }; });
  runInNewContext(source(base), { self, caches, fetch, URL, Request, Response });
  return { handlers, self, caches, cache, fetch, shell };
}
describe("PWA privacy and update lifecycle", () => {
  it("installs only the initial shell and reuses HTTP-cached fingerprinted scripts", async () => {
    const w = worker();
    let done: Promise<unknown> | undefined;
    w.handlers.install!({ waitUntil: (p: Promise<unknown>) => { done = p; } });
    await done;
    const requests = w.cache.addAll.mock.calls[0]![0];
    expect(requests.map(request => new URL(request.url).pathname)).toEqual(["/index.html", "/assets/app.js", "/manifest.webmanifest"]);
    expect(requests.find(request => request.url.endsWith("app.js"))!.cache).toBe("default");
    expect(requests.find(request => request.url.endsWith("index.html"))!.cache).toBe("no-cache");
    expect(requests.every(request => request.credentials === "omit")).toBe(true);
  });
  it("downloads a deferred static chunk only when used, then reuses it offline", async () => {
    const w = worker();
    let result: Promise<unknown> | undefined;
    const fetchEditor = () => w.handlers.fetch!({ request: { url: "https://opensocial.online/assets/editor.js", method: "GET", mode: "cors" }, respondWith: (p: Promise<unknown>) => { result = p; } });
    expect(w.fetch).not.toHaveBeenCalled();
    fetchEditor();
    const response = await result;
    expect(w.cache.put).toHaveBeenCalledWith("/assets/editor.js", response);
    w.fetch.mockRejectedValue(new Error("offline"));
    fetchEditor();
    expect(await result).toBe(response);
    expect(w.fetch).toHaveBeenCalledOnce();
  });
  it("keeps successful static loading usable when browser storage fails", async () => {
    const w = worker();
    w.caches.open.mockRejectedValue(new Error("storage disabled"));
    let result: Promise<unknown> | undefined;
    w.handlers.fetch!({ request: { url: "https://opensocial.online/assets/editor.js", method: "GET", mode: "cors" }, respondWith: (p: Promise<unknown>) => { result = p; } });
    expect(await result).toMatchObject({ ok: true });
    expect(w.cache.put).not.toHaveBeenCalled();
  });
  it.each([{ ok: false, redirected: false }, { ok: true, redirected: true }])("does not save failed or redirected asset responses: %o", async flags => {
    const w = worker();
    w.fetch.mockResolvedValue({ ...flags, clone() { return this; } });
    let result: Promise<unknown> | undefined;
    w.handlers.fetch!({ request: { url: "https://opensocial.online/assets/editor.js", method: "GET", mode: "cors" }, respondWith: (p: Promise<unknown>) => { result = p; } });
    await result;
    expect(w.cache.put).not.toHaveBeenCalled();
  });
  it("never intercepts private APIs, writes, external content or unlisted assets", () => {
    const w = worker();
    for (const [path, method, mode] of [["/v1/feed", "GET", "cors"], ["/api/content", "GET", "navigate"], ["/rpc/read", "GET", "cors"], ["/assets/app.js", "POST", "cors"], ["https://storage.test/private", "GET", "cors"], ["/private-post.json", "GET", "cors"], ["/assets/app.js?key=secret", "GET", "cors"]]) {
      const respondWith = vi.fn();
      w.handlers.fetch!({ request: { url: new URL(path!, "https://opensocial.online").href, method, mode }, respondWith });
      expect(respondWith).not.toHaveBeenCalled();
    }
  });
  it("opens a deep link with the offline app shell when disconnected", async () => {
    const w = worker(false);
    let result: Promise<unknown> | undefined;
    w.handlers.fetch!({ request: { url: "https://opensocial.online/u/1abc", method: "GET", mode: "navigate" }, respondWith: (p: Promise<unknown>) => { result = p; } });
    expect(await result).toBe(w.shell);
  });
  it("waits for an explicit update request and preserves other open tabs' assets", async () => {
    const w = worker(true, 2);
    let done: Promise<unknown> | undefined;
    w.handlers.install!({ waitUntil: (p: Promise<unknown>) => { done = p; } });
    await done;
    expect(w.self.skipWaiting).not.toHaveBeenCalled();
    w.handlers.message!({ data: { type: "ACTIVATE_UPDATE" } });
    expect(w.self.skipWaiting).toHaveBeenCalledOnce();
    w.handlers.activate!({ waitUntil: (p: Promise<unknown>) => { done = p; } });
    await done;
    expect(w.caches.delete).not.toHaveBeenCalled();
    expect(w.self.clients.claim).toHaveBeenCalledOnce();
  });
  it("cleans up only this app's old caches when no other tabs need them", async () => {
    const w = worker();
    let done: Promise<unknown> | undefined;
    w.handlers.activate!({ waitUntil: (p: Promise<unknown>) => { done = p; } });
    await done;
    expect(w.caches.delete.mock.calls).toEqual([["osp-shell-old"]]);
  });
});

it('shows event details for the opted-in account only and clears it on account changes',async()=>{
 const w=worker();let done:Promise<unknown>|undefined;const event=(data:any)=>({data,waitUntil:(p:Promise<unknown>)=>{done=p;}});
 w.handlers.message!(event({type:'PUSH_ACCOUNT',account:'alice'}));await done;
 w.handlers.push!(event({json:()=>({account:'alice',body:'Rex replied to your post.',url:'https://evil.example/steal'})}));await done;
 expect(w.self.registration.showNotification).toHaveBeenCalledWith('OpenSocial',expect.objectContaining({body:'Rex replied to your post.',data:{url:'https://opensocial.online/notifications',account:'alice'}}));
 w.handlers.message!(event({type:'PUSH_CURRENT_ACCOUNT',account:'bob'}));await done;
 w.handlers.push!(event({json:()=>({account:'alice',body:'You have a new chat message.',url:'/chats'})}));await done;expect(w.self.registration.showNotification).toHaveBeenCalledTimes(1);
});
it('wakes the matching account tab counter when push arrives and ignores another account',async()=>{
 const w=worker(),postMessage=vi.fn();w.self.clients.matchAll.mockResolvedValue([{postMessage,url:"https://opensocial.online/"}]);
 let done:Promise<unknown>|undefined;const event=(data:any)=>({data,waitUntil:(p:Promise<unknown>)=>{done=p;}});
 w.handlers.message!(event({type:'PUSH_ACCOUNT',account:'alice'}));await done;
 w.handlers.push!(event({json:()=>({account:'bob'})}));await done;expect(postMessage).not.toHaveBeenCalled();
 w.handlers.push!(event({json:()=>({account:'alice'})}));await done;
 expect(postMessage).toHaveBeenCalledExactlyOnceWith({type:'PUSH_ACTIVITY',account:'alice'});
});

it("keeps preview installation, offline navigation and cleanup inside its folder", async () => {
  const base = "/dev/temp/DB568/", w = worker(false, 1, base);
  let done: Promise<unknown> | undefined;
  w.handlers.install!({ waitUntil: (p: Promise<unknown>) => { done = p; } });
  await done;
  const requests = w.cache.addAll.mock.calls[0]![0];
  expect(requests.every(request => new URL(request.url).pathname.startsWith(base))).toBe(true);
  expect(requests.find(request => request.url.endsWith("app.js"))!.cache).toBe("default");
  const respondWith = vi.fn();
  for (const path of ["/", "/games", "/assets/app.js", `${base}api/private`])
    w.handlers.fetch!({ request: { url: `https://opensocial.online${path}`, method: "GET", mode: "navigate" }, respondWith });
  expect(respondWith).not.toHaveBeenCalled();
  w.handlers.fetch!({ request: { url: `https://opensocial.online${base}games/claims`, method: "GET", mode: "navigate" }, respondWith: (p: Promise<unknown>) => { done = p; } });
  expect(await done).toBe(w.shell);
  w.handlers.activate!({ waitUntil: (p: Promise<unknown>) => { done = p; } });
  await done;
  expect(w.caches.delete.mock.calls).toEqual([["osp-preview-shell-/dev/temp/DB568/-old"]]);
});
it("opens preview push links inside the preview instead of the main app", async () => {
  const base = "/dev/temp/DB568/", w = worker(true, 1, base);
  let done: Promise<unknown> | undefined;
  const event = (data: unknown) => ({ data, waitUntil: (p: Promise<unknown>) => { done = p; } });
  w.handlers.message!(event({ type: "PUSH_ACCOUNT", account: "alice" })); await done;
  w.handlers.push!(event({ json: () => ({ account: "alice", url: "/chats?group=abc" }) })); await done;
  expect(w.self.registration.showNotification).toHaveBeenCalledWith("OpenSocial", expect.objectContaining({
    icon: `${base}icons/icon-192.png`, data: { url: `https://opensocial.online${base}chats?group=abc`, account: "alice" },
  }));
});

async function dispatch(w: ReturnType<typeof worker>, type: string, values: Record<string, unknown>) {
  let done: Promise<unknown> | undefined;
  w.handlers[type]!({...values,waitUntil:(p:Promise<unknown>)=>{done=p;}});
  await done;
}

it.each(["/post/actual-comment%3D", "/post/parent#post-comments", "/music/track#track-comments", "/u/rex", "/friends?tab=requests#friend-request-rex", "/settings?section=devices", "/spaces", "/chats?group=g%3D&channel=c%3D"])("preserves the direct notification destination %s",async url=>{
  const w=worker();
  await dispatch(w,"message",{data:{type:"PUSH_ACCOUNT",account:"alice"}});
  await dispatch(w,"push",{data:{json:()=>({account:"alice",title:"Open Social · New reply",body:"Rex replied to your post.",url,tag:"reply-7"})}});
  expect(w.self.registration.showNotification).toHaveBeenCalledWith("Open Social · New reply",expect.objectContaining({body:"Rex replied to your post.",tag:"alice:reply-7",data:{url:`https://opensocial.online${url}`,account:"alice"}}));
});

it("opens a closed app at the notification target and focuses it",async()=>{
  const w=worker(true,0),close=vi.fn();
  await dispatch(w,"message",{data:{type:"PUSH_ACCOUNT",account:"alice"}});
  await dispatch(w,"notificationclick",{notification:{close,data:{account:"alice",url:"/post/reply#post-comments"}}});
  expect(close).toHaveBeenCalledOnce();
  expect(w.self.clients.openWindow).toHaveBeenCalledExactlyOnceWith("https://opensocial.online/post/reply#post-comments");
  expect((await w.self.clients.openWindow.mock.results[0]!.value).focus).toHaveBeenCalledOnce();
});

it("navigates and focuses an existing app window",async()=>{
  const w=worker(),client=(await w.self.clients.matchAll())[0];
  w.self.clients.matchAll.mockResolvedValue([client]);
  await dispatch(w,"notificationclick",{notification:{close:vi.fn(),data:{url:"/friends?tab=requests#friend-request-rex"}}});
  expect(client.navigate).toHaveBeenCalledExactlyOnceWith("https://opensocial.online/friends?tab=requests#friend-request-rex");
  expect(client.focus).toHaveBeenCalledOnce();expect(w.self.clients.openWindow).not.toHaveBeenCalled();
});

it("focuses a window already showing the destination without reloading it",async()=>{
  const w=worker(),clients=await w.self.clients.matchAll(),client=clients[0];client.url="https://opensocial.online/post/reply";
  w.self.clients.matchAll.mockResolvedValue([{...client,url:"https://opensocial.online/",navigate:vi.fn()},client]);
  await dispatch(w,"notificationclick",{notification:{close:vi.fn(),data:{url:"/post/reply"}}});
  expect(client.focus).toHaveBeenCalledOnce();expect(client.navigate).not.toHaveBeenCalled();
});

it.each(["closed", "null"])("opens a new app if an existing window is %s",async mode=>{
  const w=worker(),client=(await w.self.clients.matchAll())[0];
  if(mode==="closed")client.navigate.mockRejectedValue(Error("window closed"));else client.navigate.mockResolvedValue(null);
  w.self.clients.matchAll.mockResolvedValue([client]);
  await dispatch(w,"notificationclick",{notification:{close:vi.fn(),data:{url:"/chats?group=group&channel=room"}}});
  expect(w.self.clients.openWindow).toHaveBeenCalledExactlyOnceWith("https://opensocial.online/chats?group=group&channel=room");
});

it.each(["https://evil.test/post/abc","javascript:alert(1)","http://[", "/api/chat/v1", "/dev/temp/DB568/chats"])("handles an unsafe or malformed click destination %s",async url=>{
  const w=worker(true,0);
  await dispatch(w,"notificationclick",{notification:{close:vi.fn(),data:{url}}});
  expect(w.self.clients.openWindow).toHaveBeenCalledExactlyOnceWith("https://opensocial.online/notifications");
});

it("opens the activity list instead of an old account's target after switching accounts",async()=>{
  const w=worker(true,0);
  await dispatch(w,"message",{data:{type:"PUSH_ACCOUNT",account:"bob"}});
  await dispatch(w,"notificationclick",{notification:{close:vi.fn(),data:{url:"/chats?group=alice-room",account:"alice"}}});
  expect(w.self.clients.openWindow).toHaveBeenCalledExactlyOnceWith("https://opensocial.online/notifications");
});

it("keeps preview notification clicks and windows isolated from the main app",async()=>{
  const base="/dev/temp/DB568/",w=worker(true,0,base),main={url:"https://opensocial.online/",navigate:vi.fn(),focus:vi.fn()};
  w.self.clients.matchAll.mockResolvedValue([main]);
  await dispatch(w,"notificationclick",{notification:{close:vi.fn(),data:{url:"/friends?tab=requests#friend-request-rex"}}});
  expect(main.navigate).not.toHaveBeenCalled();
  expect(w.self.clients.openWindow).toHaveBeenCalledExactlyOnceWith(`https://opensocial.online${base}friends?tab=requests#friend-request-rex`);
});

it("does not commandeer a preview window for a mainnet notification",async()=>{
  const w=worker(true,0),preview={url:"https://opensocial.online/dev/temp/DB568/",navigate:vi.fn()};
  w.self.clients.matchAll.mockResolvedValue([preview]);
  await dispatch(w,"notificationclick",{notification:{close:vi.fn(),data:{url:"/post/reply"}}});
  expect(preview.navigate).not.toHaveBeenCalled();expect(w.self.clients.openWindow).toHaveBeenCalledOnce();
});
