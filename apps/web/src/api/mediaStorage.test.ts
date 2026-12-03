import { afterEach, expect, it, vi } from "vitest";
import { contentHash, contentReference, encryptMedia, HOSTED_FILE_MAX_BYTES, MEDIA_UPLOAD_PART_BYTES, identityFromSeed, ProtocolClient, toBase64url, utf8 } from "@osp/sdk";
import { fakeProvider, fixtureDeployment } from "../testing/fixtures";
import { configureMediaStorage, fetchStoredMedia, loadHostedPhoto, uploadStoredMedia, uploadStoredBlob } from "./mediaStorage";
const identity = identityFromSeed(new Uint8Array(32).fill(73));
const endpoint = "https://uploads.example/v1/media", publicUrl = "https://media.example";
function fixture(bytes: Uint8Array) {
  const client = new ProtocolClient({ rpc: fakeProvider(), deployment: fixtureDeployment() });
  const hash = toBase64url(contentHash(bytes)), location = `${publicUrl}/osp/test/${hash}`;
  const fetchFn = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
    if (_url === location) return new Response(new Uint8Array(bytes));
    return new Response(JSON.stringify(init?.method === "POST" ? { url: location, hash, size: bytes.length } : {
      enabled: true, provider: "r2", chainId: client.chainId, contract: client.deployment.contracts.identity.address, maxFileBytes: 10485760, publicUrl,
    }));
  });
  configureMediaStorage(client, endpoint, fetchFn);
  return { client, fetchFn, location, ctx: { client, signer: identity.signer, payment: "self-only" as const } };
}
it("uploads only existing ciphertext, verifies delivery and never sends media keys", async () => {
  const encrypted = encryptMedia(utf8("private photo")), f = fixture(encrypted.ciphertext);
  expect(await uploadStoredMedia(f.ctx, identity.account, encrypted.ciphertext)).toBe(f.location);
  const init = f.fetchFn.mock.calls[1]![1] as RequestInit;
  expect(init.body).toEqual(encrypted.ciphertext);
  expect(JSON.stringify(init.headers)).not.toContain(toBase64url(encrypted.key));
  expect(f.fetchFn).toHaveBeenCalledTimes(3);
});

it("shares discovery and the verified body cache across concurrent feed cards and retries discovery after an outage", async () => {
  const bytes = utf8("shared post body"), f = fixture(bytes), load = f.client.contracts.contentLoader!;
  let offline = true;
  f.fetchFn.mockImplementation(async (url: string) => {
    if (url === endpoint) {
      if (offline) throw Error("offline");
      return new Response(JSON.stringify({ enabled: true, provider: "r2", chainId: f.client.chainId, contract: f.client.deployment.contracts.identity.address, publicUrl }));
    }
    return new Response(new Uint8Array(bytes));
  });
  const ref = contentReference(bytes);
  await expect(load(ref)).rejects.toThrow("offline"); offline = false;
  const opened = await Promise.all([load(ref), load(ref), load(ref)]);
  expect(opened).toEqual([bytes, bytes, bytes]);
  expect(f.fetchFn.mock.calls.filter(([url]) => url === endpoint)).toHaveLength(2);
  expect(f.fetchFn.mock.calls.filter(([url]) => url !== endpoint)).toHaveLength(1);
});
it("refuses unconfigured storage without sending a POST", async () => {
  const f = fixture(utf8("photo"));
  f.fetchFn.mockResolvedValue(new Response(JSON.stringify({ enabled: false, provider: null })));
  await expect(uploadStoredMedia(f.ctx, identity.account, utf8("photo"))).rejects.toThrow("not enabled");
  expect(f.fetchFn).toHaveBeenCalledTimes(1);
});
it("rejects a corrupt stored file, redirects and non-HTTPS locations", async () => {
  const bytes = utf8("ciphertext");
  const fetchFn = vi.fn().mockResolvedValue(new Response(new Uint8Array(utf8("tampered"))));
  await expect(fetchStoredMedia("https://media.example/file", contentHash(bytes), bytes.length, undefined, fetchFn)).rejects.toThrow("fingerprint");
  await expect(fetchStoredMedia("http://localhost/file", contentHash(bytes), bytes.length, undefined, fetchFn)).rejects.toThrow("HTTPS");
  expect(fetchFn.mock.calls[0]![1]).toMatchObject({ credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" });
});
it("stops signing or committing after the account locks", async () => {
  const bytes = utf8("photo"), f = fixture(bytes);
  const active = vi.fn().mockImplementationOnce(() => {}).mockImplementation(() => { throw Error("locked"); });
  await expect(uploadStoredMedia(f.ctx, identity.account, bytes, active)).rejects.toThrow("locked");
  expect(f.fetchFn).toHaveBeenCalledTimes(1);
});

it("sends a long recording as small Blob slices and checks its receipt without a second full download", async () => {
  const bytes = new Uint8Array(MEDIA_UPLOAD_PART_BYTES + 10), f = fixture(bytes), blob = new Blob([bytes]);
  Object.defineProperty(blob, "arrayBuffer", { value: () => { throw Error("Do not copy the whole recording"); } });
  const receipt = { url: f.location, hash: toBase64url(contentHash(bytes)), size: bytes.length };
  const parts: number[] = [], session = { id: "a".repeat(32), token: "b".repeat(64), received: 0, partBytes: MEDIA_UPLOAD_PART_BYTES };
  f.fetchFn.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === endpoint) return new Response(JSON.stringify({ enabled: true, provider: "r2", chainId: f.client.chainId, contract: f.client.deployment.contracts.identity.address, publicUrl,
      multipart: { version: 1, partBytes: MEDIA_UPLOAD_PART_BYTES, maxFileBytes: HOSTED_FILE_MAX_BYTES } }));
    if (url.endsWith("/uploads")) return new Response(JSON.stringify(session));
    if (url.includes("/part?")) { const part = init!.body as Blob; parts.push(part.size); session.received += part.size; return new Response(JSON.stringify({ received: session.received })); }
    if (url.endsWith("/complete")) return new Response(JSON.stringify({ receipt }));
    if (url === receipt.url && init?.method === "HEAD") return new Response(null, { headers: { "content-length": String(bytes.length) } });
    throw Error("Unexpected request");
  });
  expect(await uploadStoredBlob(f.ctx, identity.account, blob, contentHash(bytes))).toBe(f.location);
  expect(parts).toEqual([MEDIA_UPLOAD_PART_BYTES, 10]);
  expect(f.fetchFn.mock.calls.filter(([url]) => url === receipt.url)).toHaveLength(1);
});

it("explains an older hosting service's limit before sending a large body", async () => {
  const f = fixture(utf8("small"));
  const blob = { size: 100 * 1024 * 1024, arrayBuffer: vi.fn() } as unknown as Blob;
  await expect(uploadStoredBlob(f.ctx, identity.account, blob, new Uint8Array(32))).rejects.toThrow("large-upload update");
  expect(blob.arrayBuffer).not.toHaveBeenCalled(); expect(f.fetchFn).toHaveBeenCalledTimes(1);
});


afterEach(() => vi.useRealTimers());
function hostedPhotoFixture(bytes: Uint8Array) {
  const f = fixture(bytes);
  const location = `${publicUrl}/osp/${toBase64url(utf8(f.client.chainId)).replace(/=+$/, "")}/${f.client.deployment.contracts.identity.address}/${toBase64url(contentHash(bytes))}`;
  f.fetchFn.mockImplementation(async (url: string) => url === endpoint
    ? new Response(JSON.stringify({ enabled: true, provider: "r2", chainId: f.client.chainId, contract: f.client.deployment.contracts.identity.address, publicUrl }))
    : new Response(new Uint8Array(bytes)));
  return { ...f, location };
}
it("loads signed photo ciphertext directly without an archive RPC and shares discovery with post bodies", async () => {
  const encrypted = encryptMedia(utf8("direct private photo")), f = hostedPhotoFixture(encrypted.ciphertext), fallback = vi.fn();
  const bytes = await loadHostedPhoto(f.client, encrypted.contentHash, encrypted.ciphertext.length, new AbortController().signal, fallback);
  expect(bytes).toEqual(encrypted.ciphertext); expect(bytes).not.toEqual(utf8("direct private photo"));
  expect(fallback).not.toHaveBeenCalled();
  expect(f.fetchFn.mock.calls.map(([url]) => url)).toEqual([endpoint, f.location]);
  await f.client.contracts.contentLoader!(contentReference(encrypted.ciphertext));
  expect(f.fetchFn.mock.calls.filter(([url]) => url === endpoint)).toHaveLength(1);
  expect(f.fetchFn.mock.calls[1]![1]).toMatchObject({ credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" });
});
it("uses the archive immediately when hosted bytes are absent or fail authentication", async () => {
  for (const response of [new Response(null, { status: 404 }), new Response(new Uint8Array(utf8("corrupt")))]) {
    const bytes = utf8("legacy archived photo"), f = hostedPhotoFixture(bytes), fallback = vi.fn().mockResolvedValue(bytes);
    f.fetchFn.mockImplementation(async (url: string) => url === endpoint
      ? new Response(JSON.stringify({ enabled: true, provider: "r2", chainId: f.client.chainId, contract: f.client.deployment.contracts.identity.address, publicUrl }))
      : response);
    expect(await loadHostedPhoto(f.client, contentHash(bytes), bytes.length, new AbortController().signal, fallback)).toEqual(bytes);
    expect(fallback).toHaveBeenCalledTimes(1);
  }
});
it("starts the legacy path after a short hedge instead of waiting for stalled hosting", async () => {
  vi.useFakeTimers();
  const bytes = utf8("slow hosted photo"), f = hostedPhotoFixture(bytes), fallback = vi.fn().mockResolvedValue(bytes);
  let directSignal: AbortSignal | undefined;
  f.fetchFn.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === endpoint) return new Response(JSON.stringify({ enabled: true, provider: "r2", chainId: f.client.chainId, contract: f.client.deployment.contracts.identity.address, publicUrl }));
    directSignal = init?.signal as AbortSignal;
    return new Promise<Response>((_resolve, reject) => directSignal!.addEventListener("abort", () => reject(directSignal!.reason), { once: true }));
  });
  const loading = loadHostedPhoto(f.client, contentHash(bytes), bytes.length, new AbortController().signal, fallback);
  await vi.advanceTimersByTimeAsync(349); expect(fallback).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(await loading).toEqual(bytes); expect(fallback).toHaveBeenCalledTimes(1); expect(directSignal?.aborted).toBe(true);
});
it("cancels immediately while shared discovery is pending and never starts an archive read", async () => {
  const bytes = utf8("cancel direct photo"), f = hostedPhotoFixture(bytes), fallback = vi.fn(), abort = new AbortController();
  f.fetchFn.mockImplementation(() => new Promise<Response>(() => {}));
  const loading = loadHostedPhoto(f.client, contentHash(bytes), bytes.length, abort.signal, fallback);
  const rejected = expect(loading).rejects.toMatchObject({ name: "AbortError" });
  abort.abort(); await rejected; expect(fallback).not.toHaveBeenCalled();
});
it("does not fetch a hosted object from a discovery response for another network", async () => {
  const bytes = utf8("wrong chain"), f = hostedPhotoFixture(bytes), fallback = vi.fn().mockResolvedValue(bytes);
  f.fetchFn.mockResolvedValue(new Response(JSON.stringify({ enabled: true, provider: "r2", chainId: "wrong", contract: f.client.deployment.contracts.identity.address, publicUrl })));
  expect(await loadHostedPhoto(f.client, contentHash(bytes), bytes.length, new AbortController().signal, fallback)).toEqual(bytes);
  expect(f.fetchFn).toHaveBeenCalledTimes(1); expect(fallback).toHaveBeenCalledTimes(1);
});
it("preserves the archive error when both hosted and legacy loads fail", async () => {
  const bytes = utf8("unavailable photo"), f = hostedPhotoFixture(bytes);
  f.fetchFn.mockRejectedValue(Error("hosting unavailable"));
  await expect(loadHostedPhoto(f.client, contentHash(bytes), bytes.length, new AbortController().signal,
    async () => { throw Error("archive unavailable"); })).rejects.toThrow("archive unavailable");
});

it("limits the entire optional lookup when discovery stalls and the legacy path fails", async () => {
  vi.useFakeTimers();
  const bytes = utf8("bounded discovery"), f = hostedPhotoFixture(bytes), fallback = vi.fn().mockRejectedValue(Error("archive failed"));
  f.fetchFn.mockImplementation(() => new Promise<Response>(() => {}));
  const loading = loadHostedPhoto(f.client, contentHash(bytes), bytes.length, new AbortController().signal, fallback);
  const rejected = expect(loading).rejects.toThrow("archive failed");
  await vi.advanceTimersByTimeAsync(2000); await rejected;
  expect(fallback).toHaveBeenCalledTimes(1);
});

it("keeps a valid slow body downloading instead of starting or restarting the archive path", async () => {
  vi.useFakeTimers();
  const bytes = utf8("large photo received over a slow mobile connection"), f = hostedPhotoFixture(bytes), fallback = vi.fn();
  let body!: ReadableStreamDefaultController<Uint8Array>, directSignal: AbortSignal | undefined;
  f.fetchFn.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === endpoint) return new Response(JSON.stringify({ enabled: true, provider: "r2", chainId: f.client.chainId, contract: f.client.deployment.contracts.identity.address, publicUrl }));
    directSignal = init?.signal as AbortSignal;
    return new Response(new ReadableStream<Uint8Array>({ start(controller) { body = controller; } }), { headers: { "content-length": String(bytes.length) } });
  });
  const loading = loadHostedPhoto(f.client, contentHash(bytes), bytes.length, new AbortController().signal, fallback);
  await vi.advanceTimersByTimeAsync(5000);
  expect(fallback).not.toHaveBeenCalled(); expect(directSignal?.aborted).toBe(false);
  body.enqueue(new Uint8Array(bytes)); body.close();
  expect(await loading).toEqual(bytes); expect(fallback).not.toHaveBeenCalled();
  expect(f.fetchFn).toHaveBeenCalledTimes(2);
});
it("falls back if an accepted hosted response fails while reading its body", async () => {
  const bytes = utf8("broken body photo"), f = hostedPhotoFixture(bytes), fallback = vi.fn().mockResolvedValue(bytes);
  f.fetchFn.mockImplementation(async (url: string) => {
    if (url === endpoint) return new Response(JSON.stringify({ enabled: true, provider: "r2", chainId: f.client.chainId, contract: f.client.deployment.contracts.identity.address, publicUrl }));
    return new Response(new ReadableStream<Uint8Array>({ start(controller) { controller.error(Error("connection lost")); } }));
  });
  expect(await loadHostedPhoto(f.client, contentHash(bytes), bytes.length, new AbortController().signal, fallback)).toEqual(bytes);
  expect(fallback).toHaveBeenCalledTimes(1);
});
