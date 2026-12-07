import { fetchIpfsMedia, fromBase64url, openMedia, parsePhotoLocation, toBase64url, verifyPhotoChunks, type ProtocolClient } from "@osp/sdk";
import type { IndexerClient } from "../../api/indexer";
import { fetchStoredMedia, loadHostedPhoto, usesExternalMedia } from "../../api/mediaStorage";
import { useSettings } from "../../stores/settings";
import type { SubmitContext } from "../../tx/submit";
import { loadClipBlob, prepareClip, prepareVideoClip } from "../media/clipArchive";
import { readRecording } from "../media/MediaCapture";
import { uploadHostedRecording } from "../media/hostedRecording";
import { prepareArchivedPhoto } from "./archivePhoto";
import type { MediaAttachment } from "./publish";

type PhotoSource = Pick<MediaAttachment, "url" | "mime" | "size" | "contentHash" | "archiveBytes" | "encryption">;
async function readPhoto(media: PhotoSource, protocol: ProtocolClient, indexer: Partial<Pick<IndexerClient, "photoChunks">>, signal: AbortSignal) {
  let bytes: Uint8Array;
  if (media.archiveBytes) bytes = fromBase64url(media.archiveBytes);
  else if (media.url.startsWith("osp-photo://")) {
    const id = parsePhotoLocation(media.url, protocol.deployment.contracts.publications.address);
    bytes = await loadHostedPhoto(protocol, media.contentHash, media.size, signal, async signal => {
      const record = (await protocol.reads.publications.get_photo({ id }))?.value;
      if (!record || record.size !== media.size) throw Error("The original attachment is unavailable.");
      if (record.external_uri) return fetchStoredMedia(record.external_uri, media.contentHash, record.size, signal);
      if (!indexer.photoChunks) throw Error("Connect to the archive to update this attachment.");
      const response = await indexer.photoChunks(toBase64url(id), signal);
      return verifyPhotoChunks(record, response.chunks.map(fromBase64url), media.contentHash);
    });
  } else if (media.url.startsWith("ipfs://")) bytes = await fetchIpfsMedia(media.url, media.contentHash, { gateways: useSettings.getState().ipfsGateways, signal });
  else throw Error("This linked image cannot be made private. Upload the original file instead.");
  return openMedia(bytes, media.contentHash, media.encryption ? { key: fromBase64url(media.encryption.key), nonce: fromBase64url(media.encryption.nonce) } : undefined);
}

/** Copy authenticated original bytes into new storage with the requested encryption.
 * Never publish private keys or reuse a public thumbnail in a private version. */
export async function mediaForVisibility(media: MediaAttachment[], privateVersion: boolean, ctx: SubmitContext,
  indexer: Partial<Pick<IndexerClient, "photoChunks">>, owner: string, assertActive: () => void = () => {}, localSources?: Map<string,Blob>): Promise<MediaAttachment[]> {
  const signal = new AbortController().signal;
  const photo = async (source: PhotoSource): Promise<MediaAttachment> => {
    assertActive();
    const local=localSources?.get(source.url);
    const bytes = local ? new Uint8Array(await local.arrayBuffer()) : await readPhoto(source, ctx.client, indexer, signal); assertActive();
    return { ...prepareArchivedPhoto(bytes, ctx.client, privateVersion), mime: source.mime };
  };
  const converted: MediaAttachment[] = [];
  for (const item of media) {
    assertActive(); let next = item;
    if (!!item.encryption !== privateVersion) {
      if (item.mime.startsWith("image/")) next = { ...await photo(item), altText: item.altText };
      else if (item.mime.startsWith("video/") || item.mime.startsWith("audio/")) {
        const blob = localSources?.get(item.url) ?? await loadClipBlob(item, ctx.client, signal); assertActive();
        const hosted = usesExternalMedia(ctx.client), kind = item.mime.startsWith("video/") ? "video" : "voice";
        const file = new File([blob], `attachment.${item.mime.split("/")[1]}`, { type: item.mime });
        const recording = item.durationMs ? { file, mime: item.mime, durationMs: item.durationMs }
          : await readRecording(file, signal, kind, Math.max(1, file.size), hosted);
        assertActive();
        if (hosted) next = await uploadHostedRecording(recording, ctx, owner, privateVersion, assertActive, undefined, signal);
        else {
          const source = { bytes: new Uint8Array(await file.arrayBuffer()), mime: item.mime, durationMs: recording.durationMs };
          next = kind === "video" ? await prepareVideoClip(source, ctx.client, privateVersion) : prepareClip(source, kind, ctx.client, privateVersion);
        }
        next = { ...next, altText: item.altText };
      } else throw Error("Remove this unsupported attachment before changing visibility.");
    }
    if (item.videoPoster) {
      const source = { ...item.videoPoster, contentHash: fromBase64url(item.videoPoster.contentHash) };
      const poster = !!source.encryption === privateVersion ? source : await photo(source);
      next = { ...next, videoPoster: { ...poster, contentHash: toBase64url(poster.contentHash) } };
    }
    assertActive(); converted.push(next === item ? item : {child:item.child,id:item.id,caption:item.caption,audience:item.audience,selectedAccounts:item.selectedAccounts,followParent:item.followParent,...next,
      encryption:next.encryption,hostedUri:next.hostedUri,stagedUpload:next.stagedUpload});
  }
  return converted;
}
