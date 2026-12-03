import { afterEach, expect, it, vi } from "vitest";
import { contentHash, encryptMedia, toBase64url, utf8 } from "@osp/sdk";
import { cachedMediaBytes, rememberMediaBytes, createMediaCache, MEDIA_MEMORY_TTL, mediaCacheKey } from "./mediaCache";
const cid = "ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqw4j4k2pm";
afterEach(() => vi.useRealTimers());
it("retains only encrypted file bytes for private uploads and isolates returned buffers", () => {
  const plain = utf8("private pixels"), encrypted = encryptMedia(plain), hash = toBase64url(encrypted.contentHash);
  rememberMediaBytes(cid, hash, encrypted.ciphertext);
  const cached = cachedMediaBytes(cid, hash)!;
  expect(cached).toEqual(encrypted.ciphertext); expect(cached).not.toEqual(plain);
  cached.fill(0);
  expect(cachedMediaBytes(cid, hash)).toEqual(encrypted.ciphertext);
  expect(() => rememberMediaBytes(cid, hash, plain)).toThrow(/fingerprint/);
});
it("expires recent images rather than retaining them indefinitely", () => {
  vi.useFakeTimers(); const bytes = utf8("expiring photo"), hash = toBase64url(contentHash(bytes));
  rememberMediaBytes(cid, hash, bytes);
  expect(cachedMediaBytes(cid, hash)).toEqual(bytes);
  vi.advanceTimersByTime(MEDIA_MEMORY_TTL + 1);
  expect(cachedMediaBytes(cid, hash)).toBeUndefined();
});

function disk() {
  const entries = new Map<string, import("./mediaPersistence").StoredMedia>();
  return { entries, get: vi.fn(async (id: string) => entries.get(id)), put: vi.fn(async (entry: import("./mediaPersistence").StoredMedia) => { entries.set(entry.id, entry); }), remove: vi.fn(async (id: string) => { entries.delete(id); }) };
}
it("reuses verified ciphertext across fresh cache instances without persisting plaintext or keys", async () => {
  const storage = disk(), first = createMediaCache(storage), second = createMediaCache(storage);
  const encrypted = encryptMedia(utf8("disk encrypted pixels")), hash = toBase64url(encrypted.contentHash);
  first.remember(cid, hash, encrypted.ciphertext);
  expect(second.cached(cid, hash)).toBeUndefined();
  expect(await second.restored(cid, hash)).toEqual(encrypted.ciphertext);
  expect([...storage.entries.values()][0]!.bytes).toEqual(encrypted.ciphertext);
  expect(Object.keys([...storage.entries.values()][0]!).sort()).toEqual(["bytes", "expires", "id", "used"]);
  expect(storage.get).toHaveBeenCalledOnce();
  expect(await second.restored(cid, hash)).toEqual(encrypted.ciphertext); expect(storage.get).toHaveBeenCalledOnce();
});
it("drops corrupted disk data and falls back when browser storage is denied", async () => {
  const storage = disk(), bytes = utf8("original disk bytes"), hash = toBase64url(contentHash(bytes));
  createMediaCache(storage).remember(cid, hash, bytes);
  const stored = storage.entries.get(mediaCacheKey(cid, hash))!; stored.bytes[0] = stored.bytes[0]! ^ 255;
  expect(await createMediaCache(storage).restored(cid, hash)).toBeUndefined();
  expect(storage.remove).toHaveBeenCalledWith(mediaCacheKey(cid, hash));
  storage.get.mockRejectedValue(new Error("Storage disabled"));
  const cache = createMediaCache(storage);
  expect(await cache.restored(cid, hash)).toBeUndefined();
  cache.remember(cid, hash, bytes); expect(cache.cached(cid, hash)).toEqual(bytes);
});
it("evicts the least recently used memory item at the byte limit", () => {
  const cache = createMediaCache(undefined, 8);
  const values = [utf8("aaaa"), utf8("bbbb"), utf8("cccc")], hashes = values.map(v => toBase64url(contentHash(v)));
  cache.remember(cid, hashes[0]!, values[0]!); cache.remember(cid, hashes[1]!, values[1]!);
  cache.cached(cid, hashes[0]!); cache.remember(cid, hashes[2]!, values[2]!);
  expect(cache.cached(cid, hashes[0]!)).toEqual(values[0]); expect(cache.cached(cid, hashes[1]!)).toBeUndefined(); expect(cache.cached(cid, hashes[2]!)).toEqual(values[2]);
});
