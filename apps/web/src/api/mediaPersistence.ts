/** The disk cache contains authenticated source bytes only: public media or
 * ciphertext. Never pass decrypted private media, access keys, or blob URLs here. */
export interface StoredMedia { id: string; bytes: Uint8Array; expires: number; used: number }
export interface MediaPersistence {
  get(id: string): Promise<StoredMedia | undefined>;
  put(value: StoredMedia): Promise<void>;
  remove(id: string): Promise<void>;
}
export const MEDIA_DISK_BYTES = 96 * 1024 * 1024;
export const MEDIA_DISK_ENTRIES = 256;

/** Metadata lives separately so eviction never reads every cached image into RAM.
 * A single transaction enforces both limits, including writes from other tabs. */
export function indexedMediaPersistence(): MediaPersistence {
  let database: Promise<IDBDatabase> | undefined;
  function open() {
    return database ??= new Promise<IDBDatabase>((resolve, reject) => {
      if (typeof indexedDB === "undefined") { reject(new Error("Media storage unavailable")); return; }
      const request = indexedDB.open("osp.verified-media.v1", 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore("bytes");
        request.result.createObjectStore("metadata", { keyPath: "id" });
      };
      request.onsuccess = () => { request.result.onversionchange = () => request.result.close(); resolve(request.result); };
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error("Media storage is busy"));
    });
  }
  type Metadata = Omit<StoredMedia, "bytes"> & { size: number };
  async function transaction<T>(run: (tx: IDBTransaction, result: (value: T) => void) => void): Promise<T> {
    const db = await open();
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction(["bytes", "metadata"], "readwrite");
      let value: T;
      tx.oncomplete = () => resolve(value);
      tx.onabort = tx.onerror = () => reject(tx.error ?? new Error("Media storage unavailable"));
      run(tx, result => { value = result; });
    });
  }
  return {
    get: id => transaction<StoredMedia | undefined>((tx, result) => {
      const metadata = tx.objectStore("metadata"), bytes = tx.objectStore("bytes");
      const request = metadata.get(id);
      request.onsuccess = () => {
        const entry = request.result as Metadata | undefined;
        if (!entry) { result(undefined); return; }
        if (entry.expires <= Date.now()) { metadata.delete(id); bytes.delete(id); result(undefined); return; }
        const body = bytes.get(id);
        body.onsuccess = () => {
          if (!(body.result instanceof Uint8Array)) { metadata.delete(id); bytes.delete(id); result(undefined); return; }
          metadata.put({ ...entry, used: Date.now() });
          result({ ...entry, bytes: body.result });
        };
      };
    }),
    put: value => transaction<void>((tx, result) => {
      const metadata = tx.objectStore("metadata"), bytes = tx.objectStore("bytes");
      const request = metadata.getAll();
      request.onsuccess = () => {
        const live: Metadata[] = [];
        for (const entry of request.result as Metadata[]) {
          if (entry.id === value.id || entry.expires <= Date.now()) { metadata.delete(entry.id); bytes.delete(entry.id); }
          else live.push(entry);
        }
        live.sort((a, b) => a.used - b.used);
        let size = live.reduce((sum, entry) => sum + entry.size, value.bytes.byteLength);
        while (live.length && (size > MEDIA_DISK_BYTES || live.length >= MEDIA_DISK_ENTRIES)) {
          const oldest = live.shift()!;
          size -= oldest.size; metadata.delete(oldest.id); bytes.delete(oldest.id);
        }
        if (size <= MEDIA_DISK_BYTES) {
          bytes.put(value.bytes, value.id);
          metadata.put({ id: value.id, expires: value.expires, used: value.used, size: value.bytes.byteLength });
        }
        result(undefined);
      };
    }),
    remove: id => transaction<void>((tx, result) => {
      tx.objectStore("bytes").delete(id); tx.objectStore("metadata").delete(id); result(undefined);
    }),
  };
}
