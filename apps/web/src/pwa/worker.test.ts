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
  const self = { registration:{showNotification:vi.fn(async()=>{})}, location: { origin: "https://opensocial.online" }, addEventListener: (name: string, fn: any) => { handlers[name] = fn; }, skipWaiting: vi.fn(), clients: { matchAll: vi.fn(async () => Array.from({ length: tabs }, () => ({ url: `https://opensocial.online${base}`, postMessage: vi.fn() }))), claim: vi.fn(async () => {}) } };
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

it('shows generic push content for the opted-in account only and clears it on account changes',async()=>{
 const w=worker();let done:Promise<unknown>|undefined;const event=(data:any)=>({data,waitUntil:(p:Promise<unknown>)=>{done=p;}});
 w.handlers.message!(event({type:'PUSH_ACCOUNT',account:'alice'}));await done;
 w.handlers.push!(event({json:()=>({account:'alice',body:'secret message text',url:'https://evil.example/steal'})}));await done;
 expect(w.self.registration.showNotification).toHaveBeenCalledWith('OpenSocial',expect.objectContaining({body:'You have new activity on OpenSocial.',data:{url:'https://opensocial.online/notifications'}}));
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
    icon: `${base}icons/icon-192.png`, data: { url: `https://opensocial.online${base}chats?group=abc` },
  }));
});
