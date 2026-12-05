import { useCallback, useEffect, useRef, useState } from "react";
import { useServices } from "../../api/services";
import { Icon } from "../../components/Icon";
import { Button, Notice } from "../../components/ui";
import { MediaPhoto } from "../../components/MediaPhoto";
import { toArrayBuffer, toBase64url } from "../../util/bytes";
import { useVault } from "../../vault/context";
import type { MediaAttachment } from "../composer/publish";
import { clipStreamUrl, loadClip, loadClipBlob } from "./clipArchive";
import { queueVideoPreview } from "./videoPoster";

type ClipPlayerProps = { media: MediaAttachment; verifyAccess?: () => Promise<void>; playbackActive?: boolean; preloadNearby?: boolean };

export function ClipPlayer({ media, verifyAccess, playbackActive, preloadNearby }: ClipPlayerProps) {
  const session = useVault(s => s.session);
  const { protocol } = useServices();
  const scope = [protocol?.chainId, session?.identity.account, media.url, toBase64url(media.contentHash), media.encryption?.nonce, media.videoPoster?.contentHash].join("/");
  return <VerifiedClipPlayer key={scope} media={media} verifyAccess={verifyAccess} playbackActive={playbackActive} preloadNearby={preloadNearby}/>;
}

function VerifiedClipPlayer({ media, verifyAccess, playbackActive, preloadNearby }: ClipPlayerProps) {
  const { protocol } = useServices(), session = useVault(s => s.session);
  const [url, setUrl] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [visible, setVisible] = useState(false);
  const host = useRef<HTMLDivElement>(null), controller = useRef<AbortController | undefined>(undefined);
  const previewController = useRef<AbortController | undefined>(undefined);
  const blob = useRef(""), playRequested = useRef(false), alive = useRef(true);
  const input = useRef({ media, verifyAccess }); input.current = { media, verifyAccess };
  const isVideo = media.mime.startsWith("video/"), permitted = !media.encryption || !!session;
  const poster = media.videoPoster;
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    alive.current = true;
    setUrl(""); setBusy(false); setError(""); playRequested.current = false;
    return () => {
      alive.current = false; controller.current?.abort(); controller.current = undefined; previewController.current?.abort();
      if (blob.current) URL.revokeObjectURL(blob.current); blob.current = "";
    };
  }, [protocol, session]);
  useEffect(() => {
    if (!isVideo || !host.current) return;
    if (typeof IntersectionObserver === "undefined") { setVisible(true); return; }
    const observer = new IntersectionObserver(entries => setVisible(entries.some(e => e.isIntersecting)), { rootMargin: "150px" });
    observer.observe(host.current); return () => observer.disconnect();
  }, [isVideo]);
  const load = useCallback(async (play = true, streamOnly = false) => {
    if (!protocol || !alive.current || (input.current.media.encryption && !session)) return;
    previewController.current?.abort();
    if (play) playRequested.current = true;
    if (controller.current || blob.current) return;
    const request = new AbortController(); controller.current = request;
    setBusy(true); setError("");
    try {
      await input.current.verifyAccess?.();
      if (request.signal.aborted) return;
      const stream = await clipStreamUrl(input.current.media, protocol, request.signal);
      if (request.signal.aborted) return;
      if (stream) { setUrl(stream); return; }
      // Reels may autoplay public streams, but never download an entire private
      // or legacy recording until the reader explicitly presses Play.
      if (streamOnly) return;
      const recording = input.current.media.url.startsWith("osp-file:")
        ? await loadClipBlob(input.current.media, protocol, request.signal)
        : new Blob([toArrayBuffer(await loadClip(input.current.media, protocol, request.signal))], { type: input.current.media.mime });
      if (request.signal.aborted) return;
      blob.current = URL.createObjectURL(recording);
      setUrl(blob.current);
    } catch (e) {
      if (!request.signal.aborted) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (controller.current === request) controller.current = undefined;
      if (alive.current) setBusy(false);
    }
  }, [protocol, session]);
  useEffect(() => {
    if (playbackActive && permitted && !url && !error) void load(false, true);
  }, [playbackActive, permitted, url, error, load]);
  useEffect(() => {
    if (playbackActive === undefined || !video.current) return;
    const element = video.current;
    const update = () => {
      if (!playbackActive || document.visibilityState === "hidden") element.pause();
      else if (!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) void element.play()?.catch(() => { /* Native Play remains available. */ });
    };
    update();
    document.addEventListener("visibilitychange", update);
    return () => { element.pause(); document.removeEventListener("visibilitychange", update); };
  }, [playbackActive, url]);
  useEffect(() => {
    // Public hosted clips can request a small metadata range. Private or legacy
    // clips without a stream wait for Play instead of downloading a whole video.
    const prepareReel = playbackActive === false && preloadNearby;
    const prepareFeed = playbackActive === undefined && visible && !poster;
    if (!(prepareReel || prepareFeed) || !isVideo || !permitted || url || error) return;
    let cancelled = false;
    void queueVideoPreview(async () => {
      if (cancelled || !protocol) return;
      const request = new AbortController(); previewController.current = request;
      try {
        await input.current.verifyAccess?.();
        if (cancelled || request.signal.aborted) return;
        const stream = await clipStreamUrl(input.current.media, protocol, request.signal);
        if (!cancelled && !request.signal.aborted && stream) setUrl(stream);
      } catch { /* Playback offers an explicit retry without blocking the feed. */ }
      finally { if (previewController.current === request) previewController.current = undefined; }
    });
    return () => {
      cancelled = true;
      previewController.current?.abort();
    };
  }, [isVideo, visible, !!poster, permitted, url, error, protocol, playbackActive, preloadNearby]);
  const title = media.altText || (isVideo ? "Video" : "Audio recording");
  return <div className={`clip-player${isVideo ? " clip-video" : ""}`} ref={host}>
    {url && permitted ? (
      isVideo ? <video ref={video} src={url} controls muted={playbackActive !== undefined} loop={playbackActive !== undefined} autoPlay={playRequested.current && playbackActive !== false} playsInline preload={playbackActive ? "auto" : "metadata"} crossOrigin="anonymous" aria-label={title}
        onLoadedData={event => { if (!playRequested.current && event.currentTarget.currentTime === 0) event.currentTarget.currentTime = 0.01; }}/>
        : <audio src={url} controls autoPlay preload="metadata" crossOrigin="anonymous" aria-label={title}/>
    ) : isVideo ? <div className="video-preview">
      {visible && poster && permitted && <MediaPhoto preview={false} location={poster.url} hash={poster.contentHash} mime={poster.mime} size={poster.size} encryption={poster.encryption} alt={media.altText || "Video preview"}/>}
      <button type="button" className="video-preview-play" disabled={!protocol || !permitted} onClick={() => void load()} aria-label={busy ? "Loading video" : "Play video"}>
        <span className="video-play-icon">{busy ? <span className="spinner"/> : <Icon name="play" size={32}/>}</span>
        <span>{!permitted ? "Unlock to view video" : busy ? "Loading video…" : "Play video"}</span>
      </button>
    </div> : <Button variant="ghost" busy={busy} disabled={!protocol || !permitted} onClick={() => void load()}>
      <Icon name="play"/>{busy ? "Loading…" : "Play voice message"}
    </Button>}
    {error && <Notice kind="error">{error}</Notice>}
  </div>;
}
