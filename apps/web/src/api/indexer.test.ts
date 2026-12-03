import { afterEach, describe, expect, it, vi } from "vitest";
import { IndexerClient } from "./indexer";
import { contentReference, encodeContentReference, toBase64url, utf8 } from "@osp/sdk";

afterEach(() => { vi.unstubAllGlobals(); });

describe("IndexerClient browser transport", () => {
  it.each([false, true])("calls fetch with its browser receiver (injected=%s)", async (injected) => {
    const urls: string[] = [];
    const browserFetch = function (this: unknown, url: string): Promise<Response> {
      if (this !== globalThis) throw new TypeError("Failed to execute 'fetch' on 'Window': Illegal invocation");
      urls.push(url);
      return Promise.resolve(new Response(JSON.stringify({ healthy: true }), { status: 200 }));
    };
    vi.stubGlobal("fetch", browserFetch);
    const client = new IndexerClient({ baseUrl: "https://indexer.test/", ...(injected && { fetch: browserFetch }) });
    await expect(client.status()).resolves.toMatchObject({ healthy: true });
    expect(urls).toEqual(["https://indexer.test/v1/status"]);
  });
});

it.each(["feed", "timeline"] as const)("returns deferred %s references without waiting on hosted bodies, including the v1 fallback", async method => {
  const bytes = utf8("post body"), envelope = toBase64url(encodeContentReference(contentReference(bytes)));
  const contentLoader = vi.fn().mockResolvedValue(bytes);
  const fetch = vi.fn().mockImplementation(async (url: string) => new Response(JSON.stringify(url.includes("/v2/feed") ? { error: { code: "not_found" } } : { items: [{ postId: "post", envelope }], nextCursor: "older" }), { status: url.includes("/v2/feed") ? 404 : 200 }));
  const client = new IndexerClient({ baseUrl: "https://indexer.test", fetch, contentLoader });
  const result = await client[method]({ scope: "public", limit: 5, deferContent: true });
  expect(result.items[0]).toMatchObject({ envelope }); expect(contentLoader).not.toHaveBeenCalled();
  for (const [url] of fetch.mock.calls) expect(url).toContain("limit=5&content=deferred");
  await client.feed({ scope: "public", limit: 5 }); expect(contentLoader).toHaveBeenCalledOnce();
});

it("cancels a legacy photo-chunk request when its last visible reader leaves", async () => {
  let requestSignal: AbortSignal | undefined;
  const fetch = vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
    requestSignal = init!.signal!;
    requestSignal.addEventListener("abort", () => reject(requestSignal!.reason), { once: true });
  }));
  const client = new IndexerClient({ baseUrl: "https://indexer.test", fetch });
  const controller = new AbortController(), waiting = client.photoChunks("photo", controller.signal);
  controller.abort();
  await expect(waiting).rejects.toThrow(); expect(requestSignal?.aborted).toBe(true); expect(fetch).toHaveBeenCalledOnce();
});
