import { mediaCacheKey, rememberMediaBytes, restoredMediaBytes } from "./mediaCache";
import { queueMediaLoad, refreshMediaLoadPriorities } from "./mediaLoading";

type Reader = { priority: () => number };
type Pending = { controller: AbortController; readers: Set<Reader>; promise: Promise<Uint8Array> };
const pending = new Map<string, Pending>();
const cancelled = (signal: AbortSignal) => signal.reason ?? new DOMException("Media loading cancelled", "AbortError");

/** Coalesce authenticated source reads, never decryption or private blob URLs.
 * An unmount cancels only that reader; the shared request stops when all leave. */
export function loadVerifiedMedia(location: string, hash: string, signal: AbortSignal, load: (signal: AbortSignal) => Promise<Uint8Array>, priority: () => number = () => 0): Promise<Uint8Array> {
  if (signal.aborted) return Promise.reject(cancelled(signal));
  const key = mediaCacheKey(location, hash);
  let work = pending.get(key);
  if (!work) {
    const controller = new AbortController(), readers = new Set<Reader>();
    work = { controller, readers, promise: Promise.resolve(new Uint8Array()) };
    const current = work;
    work.promise = (async () => {
      const bytes = await restoredMediaBytes(location, hash);
      if (controller.signal.aborted) throw cancelled(controller.signal);
      if (bytes) return bytes;
      return queueMediaLoad(controller.signal, async () => {
        const bytes = await load(controller.signal);
        if (controller.signal.aborted) throw cancelled(controller.signal);
        rememberMediaBytes(location, hash, bytes);
        return bytes;
      }, () => readers.size ? Math.max(...Array.from(readers, reader => reader.priority())) : 0);
    })().finally(() => { if (pending.get(key) === current) pending.delete(key); });
    pending.set(key, work);
  }
  const current = work, reader = { priority };
  current.readers.add(reader);
  refreshMediaLoadPriorities();
  return new Promise<Uint8Array>((resolve, reject) => {
    const release = () => {
      signal.removeEventListener("abort", abort);
      current.readers.delete(reader);
      if (!current.readers.size) {
        current.controller.abort();
        if (pending.get(key) === current) pending.delete(key);
      }
    };
    const abort = () => { release(); reject(cancelled(signal)); };
    signal.addEventListener("abort", abort, { once: true });
    current.promise.then(bytes => { if (!signal.aborted) resolve(new Uint8Array(bytes)); }, reject).finally(release);
  });
}
