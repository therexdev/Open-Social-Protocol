import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { contentHash, encryptMedia, photoLocation, ProtocolClient, toBase64url, utf8 } from "@osp/sdk";
import { MediaPhoto } from "./MediaPhoto";
import { configureMediaStorage } from "../api/mediaStorage";
import { fakeProvider, fixtureDeployment } from "../testing/fixtures";
import type { Services } from "../api/services";
const state = vi.hoisted(() => ({ session: {} as unknown, services: undefined as Services | undefined }));
vi.mock("../api/services", () => ({ useOptionalServices: () => state.services }));
vi.mock("../vault/context",() => ({ useVault: (selector: (s: typeof state) => unknown) => selector(state) }));
vi.mock("../stores/settings",() => ({ useSettings: (selector: (s: { ipfsGateways: string[] }) => unknown) => selector({ ipfsGateways: ["https://gateway.test"] }) }));
let root: Root, container: HTMLDivElement;
let visibility: Record<string,(entries:{isIntersecting:boolean}[])=>void>;
beforeEach(()=>{
  visibility={};
  vi.stubGlobal("Image", class { src = ""; naturalWidth = 640; naturalHeight = 480; decode = vi.fn().mockResolvedValue(undefined); });
  // Existing on-demand tests model a prefetched image just outside the viewport.
  vi.stubGlobal("IntersectionObserver",class {
    constructor(callback:(entries:{isIntersecting:boolean}[])=>void,private options:IntersectionObserverInit){visibility[options.rootMargin!]=callback;}
    observe(){const margin=this.options.rootMargin!;queueMicrotask(()=>visibility[margin]!([{isIntersecting:margin==="1000px"}]));}
    disconnect(){}
  });
});
afterEach(async () => { state.services = undefined; await act(async () => root?.unmount()); container?.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });
it("decrypts only verified image bytes and revokes the displayed private photo when locked", async () => {
  const encrypted = encryptMedia(utf8("image pixels"));
  const fetchFn = vi.fn().mockResolvedValue(new Response(encrypted.ciphertext));
  vi.stubGlobal("fetch",fetchFn);
  const create = vi.fn().mockReturnValue("blob:private-photo"), revoke = vi.fn();
  Object.defineProperty(URL,"createObjectURL",{ configurable: true,value: create });
  Object.defineProperty(URL,"revokeObjectURL",{ configurable: true,value: revoke });
  state.session = {}; container = document.createElement("div"); root = createRoot(container);
  const photo = <MediaPhoto location="ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqw4j4k2pm" hash={toBase64url(encrypted.contentHash)} mime="image/jpeg" encryption={{ key: toBase64url(encrypted.key),nonce: toBase64url(encrypted.nonce) }}/>
  await act(async () => { root.render(photo); await new Promise(resolve => setTimeout(resolve,20)); });
  expect(container.querySelector("img")?.getAttribute("src")).toBe("blob:private-photo");
  expect(create).toHaveBeenCalledTimes(1);
  state.session = undefined;
  await act(async () => root.render(<MediaPhoto {...photo.props}/>));
  expect(container.querySelector("img")).toBeNull();
  expect(revoke).toHaveBeenCalledWith("blob:private-photo");
  expect(container.textContent).toContain("Unlock");
});
it.each([false, true])("closes a private image viewer on lock, including decorative=%s", async decorative => {
  const encrypted = encryptMedia(utf8(`private viewer ${decorative}`));
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(encrypted.ciphertext)));
  Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn().mockReturnValue("blob:private-viewer") });
  const revoke = vi.fn();
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revoke });
  state.session = {}; container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  const photo = <MediaPhoto decorative={decorative} location="ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqw4j4k2pm" hash={toBase64url(encrypted.contentHash)} mime="image/jpeg" encryption={{ key: toBase64url(encrypted.key), nonce: toBase64url(encrypted.nonce) }}/>;
  await act(async () => { root.render(photo); await new Promise(resolve => setTimeout(resolve, 20)); });
  await act(async () => container.querySelector("button")!.click());
  expect(document.body.querySelector("dialog img")?.getAttribute("src")).toBe("blob:private-viewer");
  state.session = undefined;
  await act(async () => root.render(<MediaPhoto {...photo.props}/>));
  expect(document.body.querySelector("dialog")).toBeNull();
  expect(container.querySelector("img")).toBeNull();
  expect(revoke).toHaveBeenCalledWith("blob:private-viewer");
  expect(document.body.style.overflow).not.toBe("hidden");
});
it("replaces a stalled download with Retry photo and loads successfully after retry", async () => {
  vi.useFakeTimers();
  const encrypted = encryptMedia(utf8("retry image pixels"));
  const fetchFn = vi.fn(() => new Promise<Response>(() => {}));
  vi.stubGlobal("fetch", fetchFn);
  Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn().mockReturnValue("blob:retry-photo") });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
  state.session = {}; container = document.createElement("div"); root = createRoot(container);
  await act(async () => root.render(<MediaPhoto location="ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqw4j4k2pm" hash={toBase64url(encrypted.contentHash)} mime="image/jpeg" encryption={{ key: toBase64url(encrypted.key), nonce: toBase64url(encrypted.nonce) }}/>));
  expect(container.textContent).toContain("Loading photo");
  await act(async () => vi.advanceTimersByTimeAsync(18_000));
  expect(container.textContent).toContain("Retry photo");
  expect(container.textContent).not.toContain("Loading photo");
  fetchFn.mockResolvedValue(new Response(encrypted.ciphertext));
  await act(async () => { container.querySelector("button")!.click(); });
  expect(container.querySelector("img")?.getAttribute("src")).toBe("blob:retry-photo");
});

it("prefetches a signed preview outside the viewport and permits opening its original", async () => {
  const { contentHash } = await import("@osp/sdk");
  const thumb = utf8("small authenticated preview"), original = utf8("large authenticated original");
  const fetchFn = vi.fn().mockResolvedValueOnce(new Response(new Uint8Array(thumb))).mockResolvedValueOnce(new Response(new Uint8Array(original)));
  vi.stubGlobal("fetch", fetchFn);
  const create = vi.fn().mockReturnValueOnce("blob:thumbnail").mockReturnValueOnce("blob:original"), revoke = vi.fn();
  Object.defineProperty(URL, "createObjectURL", { configurable: true, value: create });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revoke });
  const location = "ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqw4j4k2pm";
  state.session = {}; container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  await act(async () => { root.render(<MediaPhoto location={location} hash={toBase64url(contentHash(original))} mime="image/jpeg" thumbnail={{ url: location, contentHash: toBase64url(contentHash(thumb)), mime: "image/jpeg" }}/>); });
  expect(fetchFn).toHaveBeenCalledTimes(1); expect(container.querySelector("img")?.src).toBe("blob:thumbnail");
  await act(async () => container.querySelector("button")!.click());
  expect(fetchFn).toHaveBeenCalledTimes(2); expect(document.body.querySelector("dialog img")?.getAttribute("src")).toBe("blob:original");
  await act(async () => document.body.querySelector<HTMLButtonElement>("dialog button")!.click());
  expect(revoke).toHaveBeenCalledWith("blob:original"); expect(revoke).not.toHaveBeenCalledWith("blob:thumbnail");
});

it("falls back to the signed original if the preview fails fingerprint verification", async () => {
  const { contentHash } = await import("@osp/sdk");
  const thumb = utf8("missing preview"), original = utf8("fallback original");
  const fetchFn = vi.fn().mockResolvedValueOnce(new Response(new Uint8Array(utf8("tampered preview")))).mockResolvedValueOnce(new Response(new Uint8Array(original)));
  vi.stubGlobal("fetch", fetchFn);
  Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn().mockReturnValue("blob:fallback") });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
  const location = "ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqw4j4k2pm";
  state.session = {}; container = document.createElement("div"); root = createRoot(container);
  await act(async () => { root.render(<MediaPhoto location={location} hash={toBase64url(contentHash(original))} mime="image/jpeg" thumbnail={{ url: location, contentHash: toBase64url(contentHash(thumb)), mime: "image/jpeg" }}/>); });
  expect(fetchFn).toHaveBeenCalledTimes(2); expect(container.querySelector("img")?.src).toBe("blob:fallback");
});

it("reuses the rendered image when scrolling away and back", async () => {
  const { contentHash } = await import("@osp/sdk");
  const bytes = utf8("viewport reuse original"), fetchFn = vi.fn().mockResolvedValue(new Response(new Uint8Array(bytes)));
  vi.stubGlobal("fetch", fetchFn);
  let intersect!: (entries: { isIntersecting: boolean }[]) => void;
  vi.stubGlobal("IntersectionObserver", class { constructor(callback: typeof intersect,options:IntersectionObserverInit) { if(options.rootMargin==="1000px")intersect = callback; } observe() {} disconnect() {} });
  Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn().mockReturnValue("blob:viewport") });
  const revoke = vi.fn(); Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revoke });
  state.session = {}; container = document.createElement("div"); root = createRoot(container);
  await act(async () => root.render(<MediaPhoto location="ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqw4j4k2pm" hash={toBase64url(contentHash(bytes))} mime="image/jpeg"/>));
  expect(fetchFn).not.toHaveBeenCalled();
  await act(async () => intersect([{ isIntersecting: true }]));
  expect(fetchFn).toHaveBeenCalledTimes(1);
  await act(async () => intersect([{ isIntersecting: false }]));
  expect(revoke).not.toHaveBeenCalled(); expect(container.querySelector("img")?.src).toBe("blob:viewport");
  await act(async () => intersect([{ isIntersecting: true }]));
  expect(fetchFn).toHaveBeenCalledTimes(1); expect(revoke).not.toHaveBeenCalled();
});

it("revokes both private preview and full-image URLs when the account locks", async () => {
  const thumb = encryptMedia(utf8("private thumbnail lock")), original = encryptMedia(utf8("private original lock"));
  const fetchFn = vi.fn().mockResolvedValueOnce(new Response(thumb.ciphertext)).mockResolvedValueOnce(new Response(original.ciphertext));
  vi.stubGlobal("fetch", fetchFn);
  Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn().mockReturnValueOnce("blob:private-thumb").mockReturnValueOnce("blob:private-full") });
  const revoke = vi.fn(); Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revoke });
  const location = "ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqw4j4k2pm";
  const photo = <MediaPhoto location={location} hash={toBase64url(original.contentHash)} mime="image/jpeg" encryption={{ key: toBase64url(original.key), nonce: toBase64url(original.nonce) }} thumbnail={{ url: location, contentHash: toBase64url(thumb.contentHash), mime: "image/jpeg", encryption: { key: toBase64url(thumb.key), nonce: toBase64url(thumb.nonce) } }}/>;
  state.session = {}; container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  await act(async () => root.render(photo));
  await act(async () => container.querySelector("button")!.click());
  expect(document.body.querySelector("dialog img")?.getAttribute("src")).toBe("blob:private-full");
  state.session = undefined; await act(async () => root.render(<MediaPhoto {...photo.props}/>));
  expect(document.body.querySelector("dialog")).toBeNull(); expect(container.querySelector("img")).toBeNull();
  expect(revoke).toHaveBeenCalledWith("blob:private-thumb"); expect(revoke).toHaveBeenCalledWith("blob:private-full");
});


it("opens a signed hosted image preview without waiting for get_photo and keeps the original on demand", async () => {
  const original = utf8("full signed R2 photo"), thumb = utf8("small signed R2 preview");
  const client = new ProtocolClient({ rpc: fakeProvider(), deployment: fixtureDeployment() });
  const getPhoto = vi.spyOn(client.reads.publications, "get_photo");
  const endpoint = "https://uploads.example/v1/media", publicUrl = "https://media.example";
  const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url === endpoint) return new Response(JSON.stringify({ enabled: true, provider: "r2", chainId: client.chainId, contract: client.deployment.contracts.identity.address, publicUrl }));
    return new Response(new Uint8Array(url.endsWith(toBase64url(contentHash(thumb))) ? thumb : original));
  });
  configureMediaStorage(client, endpoint, fetchFn);
  state.services = { protocol: client } as Services;
  const location = photoLocation(client.deployment.contracts.publications.address, new Uint8Array(32).fill(98));
  const preview = photoLocation(client.deployment.contracts.publications.address, new Uint8Array(32).fill(99));
  Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn().mockReturnValueOnce("blob:hosted-thumb").mockReturnValueOnce("blob:hosted-full") });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
  state.session = {}; container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  await act(async () => root.render(<MediaPhoto location={location} hash={toBase64url(contentHash(original))} size={original.length} mime="image/jpeg"
    thumbnail={{ url: preview, contentHash: toBase64url(contentHash(thumb)), size: thumb.length, mime: "image/jpeg" }}/>));
  expect(container.querySelector("img")?.src).toBe("blob:hosted-thumb");
  expect(getPhoto).not.toHaveBeenCalled(); expect(fetchFn).toHaveBeenCalledTimes(2);
  await act(async () => container.querySelector("button")!.click());
  expect(document.body.querySelector("dialog img")?.getAttribute("src")).toBe("blob:hosted-full");
  expect(getPhoto).not.toHaveBeenCalled(); expect(fetchFn).toHaveBeenCalledTimes(3);
});

it.each([undefined, 0])("keeps older photos with absent or zero size on the archive path (%s)", async size => {
  const bytes = utf8(`legacy photo size ${size}`), client = new ProtocolClient({ rpc: fakeProvider(), deployment: fixtureDeployment() });
  const getPhoto = vi.spyOn(client.reads.publications, "get_photo").mockResolvedValue({ value: {
    external_uri: "https://media.example/legacy-photo", size: bytes.length,
  } } as Awaited<ReturnType<typeof client.reads.publications.get_photo>>);
  const discovery = vi.fn(); configureMediaStorage(client, "https://uploads.example/v1/media", discovery);
  const fetchFn = vi.fn().mockResolvedValue(new Response(new Uint8Array(bytes))); vi.stubGlobal("fetch", fetchFn);
  state.services = { protocol: client } as Services; state.session = {};
  const location = photoLocation(client.deployment.contracts.publications.address, new Uint8Array(32).fill(size === 0 ? 124 : 125));
  Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn().mockReturnValue("blob:legacy-size") });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
  container = document.createElement("div"); root = createRoot(container);
  await act(async () => root.render(<MediaPhoto location={location} hash={toBase64url(contentHash(bytes))} size={size} mime="image/jpeg"/>));
  expect(container.querySelector("img")?.src).toBe("blob:legacy-size");
  expect(getPhoto).toHaveBeenCalledTimes(1); expect(fetchFn).toHaveBeenCalledTimes(1); expect(discovery).not.toHaveBeenCalled();
});

it.each([true,false])("upgrades visible feed photos without a click and keeps the preview until ready (viewer=%s)",async preview=>{
  const thumb=utf8(`progressive thumb ${preview}`),original=utf8(`progressive full ${preview}`);
  let finish!:(response:Response)=>void;
  let finishDecode!:()=>void;
  const decode=vi.fn().mockResolvedValueOnce(undefined).mockImplementation(()=>new Promise<void>(resolve=>{finishDecode=resolve;}));
  vi.stubGlobal('Image',class {src='';decode=decode;});
  const fetchFn=vi.fn().mockResolvedValueOnce(new Response(new Uint8Array(thumb))).mockImplementationOnce(()=>new Promise<Response>(resolve=>{finish=resolve;}));
  vi.stubGlobal('fetch',fetchFn);
  const create=vi.fn().mockReturnValueOnce('blob:progressive-thumb').mockReturnValueOnce('blob:progressive-full'),revoke=vi.fn();
  Object.defineProperty(URL,'createObjectURL',{configurable:true,value:create});Object.defineProperty(URL,'revokeObjectURL',{configurable:true,value:revoke});
  state.session={};container=document.createElement('div');root=createRoot(container);
  const location='ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqw4j4k2pm';
  await act(async()=>root.render(<MediaPhoto preview={preview} location={location} hash={toBase64url(contentHash(original))} mime="image/jpeg" thumbnail={{url:location,contentHash:toBase64url(contentHash(thumb)),mime:'image/jpeg'}}/>));
  expect(fetchFn).toHaveBeenCalledTimes(1);expect(container.querySelector('img')?.src).toBe('blob:progressive-thumb');
  await act(async()=>visibility['0px']!([{isIntersecting:true}]));
  expect(fetchFn).toHaveBeenCalledTimes(2);expect(container.querySelector('img')?.src).toBe('blob:progressive-thumb');
  await act(async()=>finish(new Response(new Uint8Array(original))));
  expect(decode).toHaveBeenCalledTimes(2);expect(container.querySelector('img')?.src).toBe('blob:progressive-thumb');
  await act(async()=>finishDecode());
  expect(container.querySelector('img')?.src).toBe('blob:progressive-full');expect(container.querySelector('.ipfs-photo')?.getAttribute('data-photo-quality')).toBe('full');
  await act(async()=>{visibility['0px']!([{isIntersecting:false}]);visibility['1000px']!([{isIntersecting:false}]);});
  await act(async()=>{visibility['0px']!([{isIntersecting:true}]);visibility['1000px']!([{isIntersecting:true}]);});
  expect(fetchFn).toHaveBeenCalledTimes(2);expect(revoke).not.toHaveBeenCalled();
});

it('discards a private original that finishes decoding after the account locks',async()=>{
  const thumb=encryptMedia(utf8('decoding private thumb')),original=encryptMedia(utf8('decoding private full'));
  let finishDecode!:()=>void;const decode=vi.fn().mockResolvedValueOnce(undefined).mockImplementation(()=>new Promise<void>(resolve=>{finishDecode=resolve;}));
  vi.stubGlobal('Image',class {src='';decode=decode;});
  vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce(new Response(thumb.ciphertext)).mockResolvedValueOnce(new Response(original.ciphertext)));
  Object.defineProperty(URL,'createObjectURL',{configurable:true,value:vi.fn().mockReturnValueOnce('blob:decoding-thumb').mockReturnValueOnce('blob:decoding-full')});const revoke=vi.fn();Object.defineProperty(URL,'revokeObjectURL',{configurable:true,value:revoke});
  const location='ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqw4j4k2pm';state.session={};container=document.createElement('div');root=createRoot(container);
  const photo=<MediaPhoto location={location} hash={toBase64url(original.contentHash)} mime="image/jpeg" encryption={{key:toBase64url(original.key),nonce:toBase64url(original.nonce)}} thumbnail={{url:location,contentHash:toBase64url(thumb.contentHash),mime:'image/jpeg',encryption:{key:toBase64url(thumb.key),nonce:toBase64url(thumb.nonce)}}}/>;
  await act(async()=>root.render(photo));await act(async()=>visibility['0px']!([{isIntersecting:true}]));expect(decode).toHaveBeenCalledTimes(2);expect(container.querySelector('img')?.src).toBe('blob:decoding-thumb');
  state.session=undefined;await act(async()=>root.render(<MediaPhoto {...photo.props}/>));await act(async()=>finishDecode());
  expect(container.querySelector('img')).toBeNull();expect(container.textContent).toContain('Unlock');expect(revoke).toHaveBeenCalledWith('blob:decoding-thumb');expect(revoke).toHaveBeenCalledWith('blob:decoding-full');
});

it('retains the verified preview when an original is tampered with and retries after returning to view',async()=>{
  const thumb=utf8('integrity thumb'),original=utf8('integrity original');
  const fetchFn=vi.fn().mockResolvedValueOnce(new Response(new Uint8Array(thumb))).mockResolvedValueOnce(new Response(new Uint8Array(utf8('tampered original')))).mockResolvedValueOnce(new Response(new Uint8Array(original)));vi.stubGlobal('fetch',fetchFn);
  const create=vi.fn().mockReturnValueOnce('blob:verified-thumb').mockReturnValueOnce('blob:verified-original');Object.defineProperty(URL,'createObjectURL',{configurable:true,value:create});Object.defineProperty(URL,'revokeObjectURL',{configurable:true,value:vi.fn()});
  const location='ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqw4j4k2pm';state.session={};container=document.createElement('div');root=createRoot(container);
  await act(async()=>root.render(<MediaPhoto location={location} hash={toBase64url(contentHash(original))} mime="image/jpeg" thumbnail={{url:location,contentHash:toBase64url(contentHash(thumb)),mime:'image/jpeg'}}/>));
  await act(async()=>visibility['0px']!([{isIntersecting:true}]));
  expect(create).toHaveBeenCalledTimes(1);expect(container.querySelector('img')?.src).toBe('blob:verified-thumb');
  await act(async()=>visibility['0px']!([{isIntersecting:false}]));await act(async()=>visibility['0px']!([{isIntersecting:true}]));
  expect(container.querySelector('img')?.src).toBe('blob:verified-original');
});

it('revokes an upgraded private feed photo immediately on lock',async()=>{
  const thumb=encryptMedia(utf8('upgraded private thumb')),original=encryptMedia(utf8('upgraded private full'));
  vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce(new Response(thumb.ciphertext)).mockResolvedValueOnce(new Response(original.ciphertext)));
  Object.defineProperty(URL,'createObjectURL',{configurable:true,value:vi.fn().mockReturnValueOnce('blob:upgrade-private-thumb').mockReturnValueOnce('blob:upgrade-private-full')});const revoke=vi.fn();Object.defineProperty(URL,'revokeObjectURL',{configurable:true,value:revoke});
  const location='ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqw4j4k2pm';state.session={};container=document.createElement('div');root=createRoot(container);
  const photo=<MediaPhoto location={location} hash={toBase64url(original.contentHash)} mime="image/jpeg" encryption={{key:toBase64url(original.key),nonce:toBase64url(original.nonce)}} thumbnail={{url:location,contentHash:toBase64url(thumb.contentHash),mime:'image/jpeg',encryption:{key:toBase64url(thumb.key),nonce:toBase64url(thumb.nonce)}}}/>;
  await act(async()=>root.render(photo));await act(async()=>visibility['0px']!([{isIntersecting:true}]));expect(container.querySelector('img')?.src).toBe('blob:upgrade-private-full');
  state.session=undefined;await act(async()=>root.render(<MediaPhoto {...photo.props}/>));expect(container.querySelector('img')).toBeNull();expect(revoke).toHaveBeenCalledWith('blob:upgrade-private-thumb');expect(revoke).toHaveBeenCalledWith('blob:upgrade-private-full');
});

it('keeps the loading slot until the first preview decodes, then supplies its dimensions', async () => {
  const bytes = utf8('first-preview-decode-boundary');
  let finish!: () => void;
  vi.stubGlobal('Image', class { src = ''; naturalWidth = 800; naturalHeight = 600; decode = () => new Promise<void>(resolve => { finish = resolve; }); });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(new Uint8Array(bytes))));
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn().mockReturnValue('blob:first-decoded-preview') });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
  container = document.createElement('div'); root = createRoot(container);
  await act(async () => root.render(<MediaPhoto preview={false} location='ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqw4j4k2pm' hash={toBase64url(contentHash(bytes))} mime='image/jpeg'/>));
  expect(container.querySelector('img')).toBeNull(); expect(container.textContent).toContain('Loading photo');
  await act(async () => finish());
  const image = container.querySelector('img')!;
  expect(image.getAttribute('src')).toBe('blob:first-decoded-preview');
  expect(image.getAttribute('width')).toBe('800'); expect(image.getAttribute('height')).toBe('600');
});

it('uses the image load event when the browser has no decode API', async () => {
  const bytes = utf8('preview-without-decode-api');
  vi.stubGlobal('Image', class { naturalWidth = 300; naturalHeight = 200; onload?: () => void; set src(_url: string) { queueMicrotask(() => this.onload?.()); } });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(new Uint8Array(bytes))));
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn().mockReturnValue('blob:load-event-preview') });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
  container = document.createElement('div'); root = createRoot(container);
  await act(async () => root.render(<MediaPhoto preview={false} location='ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqw4j4k2pm' hash={toBase64url(contentHash(bytes))} mime='image/jpeg'/>));
  expect(container.querySelector('img')?.getAttribute('src')).toBe('blob:load-event-preview');
});

it("renders verified Aura GIF bytes unchanged and starts an eager gallery preview before intersection", async () => {
  vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} });
  const bytes = Uint8Array.from(atob("R0lGODlhAQABAIAAAAAAAP///yH5BAAAAAAALAAAAAABAAEAAAIBRAA7"), c => c.charCodeAt(0));
  const fetchFn = vi.fn().mockResolvedValue(new Response(bytes)); vi.stubGlobal("fetch", fetchFn);
  let rendered: Blob | undefined;
  Object.defineProperty(URL,"createObjectURL",{configurable:true,value:vi.fn((blob: Blob)=>{rendered=blob;return "blob:aura-gif";})});
  Object.defineProperty(URL,"revokeObjectURL",{configurable:true,value:vi.fn()});
  state.session = undefined; container = document.createElement("div"); root = createRoot(container);
  await act(async()=>root.render(<MediaPhoto eager location="ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqw4j4k2pm" hash={toBase64url(contentHash(bytes))} mime="image/gif"/>));
  expect(fetchFn).toHaveBeenCalledOnce(); expect(rendered?.type).toBe("image/gif"); expect(rendered?.size).toBe(bytes.length);
  expect(container.querySelector("img")?.src).toBe("blob:aura-gif"); expect(container.textContent).not.toContain("Unsupported");
});

it("keeps an eager download in progress when its intersection observation arrives", async () => {
  let observe!: (entries: {isIntersecting: boolean}[]) => void;
  vi.stubGlobal("IntersectionObserver", class { constructor(callback: typeof observe, options: IntersectionObserverInit) { if(options.rootMargin === "1000px") observe=callback; } observe() {} disconnect() {} });
  const bytes = utf8('eager-not-restarted'); let finish!: (response: Response) => void;
  const fetchFn=vi.fn(()=>new Promise<Response>(resolve=>{finish=resolve;})); vi.stubGlobal('fetch',fetchFn);
  Object.defineProperty(URL,'createObjectURL',{configurable:true,value:vi.fn(()=> 'blob:eager-once')});
  Object.defineProperty(URL,'revokeObjectURL',{configurable:true,value:vi.fn()});
  state.session=undefined; container=document.createElement('div');root=createRoot(container);
  await act(async()=>root.render(<MediaPhoto eager location="ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqw4j4k2pm" hash={toBase64url(contentHash(bytes))} mime="image/jpeg"/>));
  await act(async()=>observe([{isIntersecting:true}])); expect(fetchFn).toHaveBeenCalledOnce();
  await act(async()=>finish(new Response(new Uint8Array(bytes))));expect(container.querySelector('img')?.src).toBe('blob:eager-once');
});
