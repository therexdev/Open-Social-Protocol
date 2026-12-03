import { fetchStoredMedia, loadHostedPhoto } from "../api/mediaStorage";
import { useOptionalServices } from "../api/services";
import { useCallback, useEffect, useRef, useState } from "react";
import { parsePhotoLocation, verifyPhotoChunks, toBase64url, IMAGE_MIMES, fetchIpfsMedia, openMedia, fromBase64url } from "@osp/sdk";
import { useSettings } from "../stores/settings";
import { useVault } from "../vault/context";
import { Button } from "./ui";
import { ZoomableImage } from "./ZoomableImage";
import { loadVerifiedMedia } from "../api/verifiedMedia";

interface PhotoSource { location: string; hash: string; mime: string; size?: number; encryption?: { key: string; nonce: string } }
export interface MediaPhotoProps extends PhotoSource {
  alt?: string; decorative?: boolean; preview?: boolean;
  /** A bounded preview authenticated by the same post envelope as the original. */
  thumbnail?: { url: string; contentHash: string; mime: string; size?: number; encryption?: PhotoSource["encryption"] };
}
/** Only verified raster bytes become a blob URL. Private URLs are revoked on lock/unmount. */
export function MediaPhoto({ location, hash, mime, size, alt = "Attached photo", encryption, decorative = false, preview = true, thumbnail }: MediaPhotoProps) {
  const services = useOptionalServices();
  const gateways = useSettings(s => s.ipfsGateways);
  const session = useVault(s => s.session);
  const host = useRef<HTMLDivElement & HTMLSpanElement>(null);
  const [visible,setVisible] = useState(false), [retry,setRetry] = useState(0);
  const [failedThumbnail,setFailedThumbnail] = useState<string>();
  const [loaded,setLoaded] = useState<{ id: string; url?: string; error?: string; session?: typeof session }>();
  const id = JSON.stringify([location,hash,mime,size,encryption,thumbnail]);
  const current = useRef(loaded); current.current = loaded;
  const gatewayKey = JSON.stringify(gateways);
  const hasThumbnail = !!thumbnail && !!thumbnail.encryption === !!encryption && failedThumbnail !== id;
  const source: PhotoSource = hasThumbnail ? { location: thumbnail!.url, hash: thumbnail!.contentHash, mime: thumbnail!.mime, size: thumbnail!.size, encryption: thumbnail!.encryption } : { location, hash, mime, size, encryption };
  const sourceKey = JSON.stringify(source);
  useEffect(() => {
    if (!host.current || typeof IntersectionObserver === "undefined") { setVisible(true); return; }
    const observer = new IntersectionObserver(entries => setVisible(entries.some(e => e.isIntersecting)), { rootMargin: "300px" });
    observer.observe(host.current); return () => observer.disconnect();
  },[]);
  // Keep an already-rendered image when it scrolls away; cancel waiting downloads.
  // URLs have a separate lifetime so scrolling cannot revoke a displayed image.
  useEffect(() => () => { if (loaded?.url) URL.revokeObjectURL(loaded.url); }, [loaded?.url]);
  const read = useCallback(async (photo: PhotoSource, signal: AbortSignal, priority: () => number) => {
    if (!(IMAGE_MIMES as readonly string[]).includes(photo.mime)) throw new Error("Unsupported photo format");
    const bytes = await loadVerifiedMedia(photo.location, photo.hash, signal, async sharedSignal => {
      if (photo.location.startsWith("osp-photo://")) {
        if (!services?.protocol) throw new Error("Connect to the photo archive to load this photo.");
        const id = parsePhotoLocation(photo.location,services.protocol.deployment.contracts.publications.address);
        const protocol = services.protocol, digest = fromBase64url(photo.hash);
        // Older envelopes omit size, which protobuf represents as zero.
        const declaredSize = photo.size === 0 ? undefined : photo.size;
        const legacy = async (signal: AbortSignal) => {
          const record = (await protocol.reads.publications.get_photo({id}))?.value;
          if (signal.aborted) throw signal.reason;
          if (!record) throw new Error("This photo is still confirming on the archive.");
          if (declaredSize !== undefined && record.size !== declaredSize) throw new Error("This photo does not match its published size.");
          if (record.external_uri) return fetchStoredMedia(record.external_uri, digest, record.size, signal);
          const response = await services.indexer.photoChunks(toBase64url(id), signal);
          return verifyPhotoChunks(record,response.chunks.map(fromBase64url),digest);
        };
        return declaredSize === undefined ? legacy(sharedSignal) : loadHostedPhoto(protocol, digest, declaredSize, sharedSignal, legacy);
      }
      return fetchIpfsMedia(photo.location,fromBase64url(photo.hash),{ gateways, signal: sharedSignal });
    }, priority);
    if (signal.aborted) throw signal.reason;
    const plain = openMedia(bytes,fromBase64url(photo.hash),photo.encryption ? { key: fromBase64url(photo.encryption.key), nonce: fromBase64url(photo.encryption.nonce) } : undefined);
    return URL.createObjectURL(new Blob([new Uint8Array(plain)],{ type: photo.mime }));
  }, [services, gatewayKey]);
  useEffect(() => {
    if (encryption && !session) { setLoaded(undefined); return; }
    if (current.current?.id !== id || encryption && current.current?.session !== session) setLoaded(undefined);
    if (!visible || current.current?.id === id && current.current.url && (!encryption || current.current.session === session)) return;
    const controller = new AbortController();
    const priority = () => {
      const box = host.current?.getBoundingClientRect();
      return box && box.bottom >= 0 && box.top <= window.innerHeight ? (decorative ? 2 : 3) : 1;
    };
    void read(source, controller.signal, priority).then(url => {
      if (controller.signal.aborted) URL.revokeObjectURL(url);
      else setLoaded({ id,url,session });
    }).catch(error => {
      if (controller.signal.aborted) return;
      // An unavailable preview must never prevent access to the signed original.
      if (hasThumbnail) setFailedThumbnail(id);
      else setLoaded({ id,error: error instanceof Error ? error.message : "Photo unavailable",session });
    });
    return () => controller.abort();
  },[id,sourceKey,visible,retry,read,encryption ? session : undefined]);
  const loadOriginal = useCallback(async (signal: AbortSignal) => {
    const src = await read({ location,hash,mime,size,encryption }, signal, () => 10);
    return { src, release: () => URL.revokeObjectURL(src) };
  }, [read,location,hash,mime,size,encryption?.key,encryption?.nonce]);
  const result = loaded?.id === id && (!encryption || !!session && loaded.session === session) ? loaded : undefined;
  const image = result?.url && (preview ? <ZoomableImage key={result.url} src={result.url} alt={alt} decoding="async" loadOriginal={hasThumbnail ? loadOriginal : undefined} onError={() => {
    if (hasThumbnail) { setLoaded(undefined); setFailedThumbnail(id); }
    else setLoaded({ id,error: "This photo could not be displayed.",session });
  }}/> : <img src={result.url} alt={alt} decoding="async"/>);
  if (decorative) return <span ref={host} className="profile-image">{image}</span>;
  return <div className="ipfs-photo" ref={host}>
    {encryption && !session ? <p>Unlock to view this photo.</p> : image ? image : result?.error ? <div className="photo-placeholder"><p>{result.error}</p><Button variant="ghost" onClick={() => setRetry(n => n + 1)}>Retry photo</Button></div> : <div className="photo-placeholder" role="status">Loading photo…</div>}
  </div>;
}
