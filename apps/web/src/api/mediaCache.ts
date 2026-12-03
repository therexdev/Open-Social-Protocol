import { fromBase64url, ipfsCid, openMedia } from "@osp/sdk";
import { indexedMediaPersistence, type MediaPersistence } from "./mediaPersistence";

export const MEDIA_MEMORY_BYTES = 32 * 1024 * 1024;
export const MEDIA_MAX_ENTRY_BYTES = 16 * 1024 * 1024;
export const MEDIA_MEMORY_TTL = 30 * 60_000;
export const MEDIA_DISK_TTL = 7 * 24 * 60 * 60_000;
export const mediaCacheKey = (location: string, hash: string) => `${location.startsWith("osp-photo://") ? location : ipfsCid(location)}:${hash}`;

/** Content-addressed source bytes only. Private media stays encrypted in both
 * caches; each reader decrypts in its own current session after access checks. */
export function createMediaCache(persistence?: MediaPersistence, memoryLimit = MEDIA_MEMORY_BYTES) {
  const files = new Map<string, { bytes: Uint8Array; expires: number }>();
  let total = 0;
  function remove(id: string) { const entry = files.get(id); if (entry) total -= entry.bytes.length; files.delete(id); }
  function retain(id: string, bytes: Uint8Array) {
    if (!bytes.length || bytes.length > Math.min(MEDIA_MAX_ENTRY_BYTES, memoryLimit)) return;
    remove(id);
    for (const [old, entry] of files) if (entry.expires <= Date.now()) remove(old);
    while (total + bytes.length > memoryLimit) remove(files.keys().next().value!);
    files.set(id, { bytes: new Uint8Array(bytes), expires: Date.now() + MEDIA_MEMORY_TTL }); total += bytes.length;
  }
  function cached(location: string, hash: string): Uint8Array | undefined {
    const id = mediaCacheKey(location, hash), entry = files.get(id);
    if (!entry) return;
    if (entry.expires <= Date.now()) { remove(id); return; }
    files.delete(id); files.set(id, entry);
    return new Uint8Array(entry.bytes);
  }
  function remember(location: string, hash: string, bytes: Uint8Array): void {
    // Always authenticate, including oversized files which are not retained.
    openMedia(bytes, fromBase64url(hash));
    if (!bytes.length || bytes.length > MEDIA_MAX_ENTRY_BYTES) return;
    const id = mediaCacheKey(location, hash);
    retain(id, bytes);
    void persistence?.put({ id, bytes: new Uint8Array(bytes), expires: Date.now() + MEDIA_DISK_TTL, used: Date.now() }).catch(() => { /* Storage denied/full: memory and network still work. */ });
  }
  async function restored(location: string, hash: string): Promise<Uint8Array | undefined> {
    const memory = cached(location, hash);
    if (memory || !persistence) return memory;
    const id = mediaCacheKey(location, hash);
    try {
      // Storage can stall on a busy device. It must not hold up a network load.
      let timer: number | undefined;
      const entry = await Promise.race([
        persistence.get(id),
        new Promise<undefined>(resolve => { timer = window.setTimeout(resolve, 150); }),
      ]).finally(() => window.clearTimeout(timer));
      if (!entry) return;
      if (entry.expires <= Date.now() || entry.bytes.length > MEDIA_MAX_ENTRY_BYTES) { await persistence.remove(id); return; }
      openMedia(entry.bytes, fromBase64url(hash)); // Disk data is never implicitly trusted.
      retain(id, entry.bytes);
      return new Uint8Array(entry.bytes);
    } catch {
      void persistence.remove(id).catch(() => {});
      return;
    }
  }
  return { remember, cached, restored };
}
const cache = createMediaCache(indexedMediaPersistence());
export const rememberMediaBytes = cache.remember;
export const cachedMediaBytes = cache.cached;
export const restoredMediaBytes = cache.restored;
