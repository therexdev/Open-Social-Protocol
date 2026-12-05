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
  alt?: string; decorative?: boolean; preview?: boolean; eager?: boolean;
  /** A bounded preview authenticated by the same post envelope as the original. */
  thumbnail?: { url: string; contentHash: string; mime: string; size?: number; encryption?: PhotoSource["encryption"] };
}
/** Only verified raster bytes become a blob URL. Private URLs are revoked on lock/unmount. */
export function MediaPhoto({ location, hash, mime, size, alt = "Attached photo", encryption, decorative = false, preview = true, eager = false, thumbnail }: MediaPhotoProps) {
  const services = useOptionalServices();
  const gateways = useSettings(s => s.ipfsGateways);
  const session = useVault(s => s.session);
  const host = useRef<HTMLDivElement & HTMLSpanElement>(null);
  const [visible,setVisible] = useState(false), [inViewport,setInViewport] = useState(false), [retry,setRetry] = useState(0);
  const [failedThumbnail,setFailedThumbnail] = useState<string>();
  const [loaded,setLoaded] = useState<{ id: string; url?: string; width?: number; height?: number; error?: string; session?: typeof session }>();
  const [original,setOriginal] = useState<typeof loaded>();
  const id = JSON.stringify([location,hash,mime,size,encryption,thumbnail]);
  const current = useRef(loaded); current.current = loaded;
  const currentOriginal = useRef(original); currentOriginal.current = original;
  const gatewayKey = JSON.stringify(gateways);
  const hasThumbnail = !!thumbnail && !!thumbnail.encryption === !!encryption && failedThumbnail !== id;
  const source: PhotoSource = hasThumbnail ? { location: thumbnail!.url, hash: thumbnail!.contentHash, mime: thumbnail!.mime, size: thumbnail!.size, encryption: thumbnail!.encryption } : { location, hash, mime, size, encryption };
  const sourceKey = JSON.stringify(source);
  const shouldLoad = visible || eager;
  useEffect(() => {
    if (!host.current || typeof IntersectionObserver === "undefined") { setVisible(true); setInViewport(true); return; }
    const observer = new IntersectionObserver(entries => setVisible(entries.some(e => e.isIntersecting)), { rootMargin: "1000px" });
    const viewportObserver = new IntersectionObserver(entries => setInViewport(entries.some(e => e.isIntersecting)), { rootMargin: "0px" });
    observer.observe(host.current); viewportObserver.observe(host.current);
    return () => { observer.disconnect(); viewportObserver.disconnect(); };
  },[]);
  // Keep an already-rendered image when it scrolls away; cancel waiting downloads.
  // URLs have a separate lifetime so scrolling cannot revoke a displayed image.
  useEffect(() => () => { if (loaded?.url) URL.revokeObjectURL(loaded.url); }, [loaded?.url]);
  useEffect(() => () => { if (original?.url) URL.revokeObjectURL(original.url); }, [original?.url]);
  const read = useCallback(async (photo: PhotoSource, signal: AbortSignal, priority: () => number) => {
    // Federated posts (including Aura) may contain GIFs. Display their verified
    // original bytes directly so the animation is preserved; uploads are unchanged.
    if (photo.mime !== "image/gif" && !(IMAGE_MIMES as readonly string[]).includes(photo.mime)) throw new Error("Unsupported photo format");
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
    const url = URL.createObjectURL(new Blob([new Uint8Array(plain)],{ type: photo.mime }));
    try {
      // A new img without decoded dimensions briefly collapses its gallery row.
      // Decode previews as well as originals before replacing the loading slot.
      const image = new Image();
      if (typeof image.decode === "function") { image.src = url; await image.decode(); }
      else await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve(); image.onerror = () => reject(Error("This photo could not be displayed.")); image.src = url;
      });
      if (signal.aborted) throw signal.reason;
      return { url, width: image.naturalWidth || undefined, height: image.naturalHeight || undefined };
    } catch (error) { URL.revokeObjectURL(url); throw error; }
  }, [services, gatewayKey]);
  useEffect(() => {
    if (encryption && !session) { setLoaded(undefined); return; }
    if (current.current?.id !== id || encryption && current.current?.session !== session) setLoaded(undefined);
    if (!shouldLoad || current.current?.id === id && current.current.url && (!encryption || current.current.session === session)) return;
    const controller = new AbortController();
    const priority = () => {
      const box = host.current?.getBoundingClientRect();
      return box && box.bottom >= 0 && box.top <= window.innerHeight ? (decorative ? 2 : 3) : 1;
    };
    void read(source, controller.signal, priority).then(photo => {
      if (controller.signal.aborted) URL.revokeObjectURL(photo.url);
      else setLoaded({ id,...photo,session });
    }).catch(error => {
      if (controller.signal.aborted) return;
      // An unavailable preview must never prevent access to the signed original.
      if (hasThumbnail) setFailedThumbnail(id);
      else setLoaded({ id,error: error instanceof Error ? error.message : "Photo unavailable",session });
    });
    return () => controller.abort();
  },[id,sourceKey,shouldLoad,retry,read,encryption ? session : undefined]);
  // The small preview is only a fast placeholder. Upgrade photos that are on
  // screen through the same bounded, authenticated queue; do not download full
  // originals for every post ahead of the reader or for decorative thumbnails.
  useEffect(() => {
    if (encryption && !session) { setOriginal(undefined); return; }
    const full = currentOriginal.current;
    if (full?.id !== id || encryption && full?.session !== session) setOriginal(undefined);
    if (!hasThumbnail || decorative || !inViewport || loaded?.id !== id || !loaded.url ||
      encryption && loaded.session !== session || full?.id === id && full.url && (!encryption || full.session === session)) return;
    const controller = new AbortController();
    void read({ location,hash,mime,size,encryption }, controller.signal, () => -1).then(photo => {
      if (controller.signal.aborted) URL.revokeObjectURL(photo.url);
      else setOriginal({ id,...photo,session });
    }).catch(error => {
      if (!controller.signal.aborted) setOriginal({ id,error: error instanceof Error ? error.message : "Original unavailable",session });
    });
    return () => controller.abort();
  },[id,hasThumbnail,decorative,inViewport,loaded?.id,loaded?.url,loaded?.session,read,retry,encryption ? session : undefined]);
  const loadOriginal = useCallback(async (signal: AbortSignal) => {
    const photo = await read({ location,hash,mime,size,encryption }, signal, () => 10);
    return { src: photo.url, release: () => URL.revokeObjectURL(photo.url) };
  }, [read,location,hash,mime,size,encryption?.key,encryption?.nonce]);
  const full = original?.id === id && (!encryption || !!session && original.session === session) ? original : undefined;
  const result = full?.url ? full : loaded?.id === id && (!encryption || !!session && loaded.session === session) ? loaded : undefined;
  const imageError = () => {
    if (result === full) setOriginal({ id,error:"This photo could not be displayed.",session });
    else if (hasThumbnail) { setLoaded(undefined); setFailedThumbnail(id); }
    else setLoaded({ id,error: "This photo could not be displayed.",session });
  };
  const image = result?.url && (preview ? <ZoomableImage key={id} identity={id} src={result.url} width={result.width} height={result.height} alt={alt} decoding="async" loadOriginal={hasThumbnail ? loadOriginal : undefined} onError={imageError}/> : <img src={result.url} width={result.width} height={result.height} alt={alt} decoding="async" onError={imageError}/>);
  if (decorative) return <span ref={host} className="profile-image">{image}</span>;
  return <div className="ipfs-photo" ref={host} data-photo-quality={result?.url ? full?.url || !hasThumbnail ? "full" : "preview" : undefined}>
    {encryption && !session ? <p>Unlock to view this photo.</p> : image ? image : result?.error ? <div className="photo-placeholder"><p>{result.error}</p><Button variant="ghost" onClick={() => setRetry(n => n + 1)}>Retry photo</Button></div> : <div className="photo-placeholder" role="status">Loading photo…</div>}
  </div>;
}
