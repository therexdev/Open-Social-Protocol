// @vitest-environment node
import { expect, it, vi } from "vitest";
import { fromBase64url, hostedFileLocation, openHostedBlob, openMedia, prepareHostedBlob, ProtocolClient, toBase64url } from "@osp/sdk";
import { fakeProvider, fixtureDeployment } from "../../testing/fixtures";
import { mediaForVisibility } from "./mediaVisibility";
import { prepareArchivedPhoto } from "./archivePhoto";
import type { SubmitContext } from "../../tx/submit";
import * as storage from "../../api/mediaStorage";

const original = Uint8Array.of(255, 216, 1, 2, 3, 255, 217);
function context() { return { client: new ProtocolClient({ rpc: fakeProvider(), deployment: fixtureDeployment() }) } as SubmitContext; }
it("copies public attachments and thumbnails into fresh encrypted storage before a private revision", async () => {
  const ctx = context(), source = prepareArchivedPhoto(original, ctx.client, false);
  source.videoPoster = { ...source, contentHash: Buffer.from(source.contentHash).toString("base64url") };
  const [result] = await mediaForVisibility([source], true, ctx, {}, "owner");
  expect(result!.url).not.toBe(source.url); expect(result!.encryption).toBeDefined(); expect(result!.videoPoster?.encryption).toBeDefined();
  const opened = openMedia(fromBase64url(result!.archiveBytes!), result!.contentHash, { key: fromBase64url(result!.encryption!.key), nonce: fromBase64url(result!.encryption!.nonce) });
  expect(opened).toEqual(original); expect(source.encryption).toBeUndefined();
  expect(fromBase64url(result!.archiveBytes!)).not.toEqual(original);
});
it("makes a public copy of a private attachment without publishing its reading key or changing its original", async () => {
  const ctx = context(), source = prepareArchivedPhoto(original, ctx.client, true);
  const [result] = await mediaForVisibility([source], false, ctx, {}, "owner");
  expect(result!.encryption).toBeUndefined(); expect(result!.url).not.toBe(source.url);
  expect(fromBase64url(result!.archiveBytes!)).toEqual(original); expect(source.encryption).toBeDefined();
});
it("reuses media within the same privacy level and rejects a corrupted original before converting it", async () => {
  const ctx = context(), source = prepareArchivedPhoto(original, ctx.client, true);
  expect((await mediaForVisibility([source], true, ctx, {}, "owner"))[0]).toBe(source);
  await expect(mediaForVisibility([{ ...source, archiveBytes: "AQID" }], false, ctx, {}, "owner")).rejects.toThrow(/fingerprint/);
});
it("stops when the publishing account is no longer active", async () => {
  const ctx = context(), source = prepareArchivedPhoto(original, ctx.client, false);
  await expect(mediaForVisibility([source], true, ctx, {}, "owner", () => { throw Error("Account locked"); })).rejects.toThrow("Account locked");
});
it.each(["video/mp4", "audio/ogg"])("copies %s originals into authenticated private storage and back to public without changing the encoded bytes", async mime => {
  const ctx = context();
  storage.configureMediaStorage(ctx.client, "https://hosting.test/config");
  const bytes = Uint8Array.from({ length: 1025 }, (_, i) => i % 251);
  const source = await prepareHostedBlob(new Blob([bytes], { type: mime }), false);
  const location = (digest: Uint8Array) => `https://media.test/osp/fixture/owner/${toBase64url(digest)}`;
  const fetched = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(source.blob));
  const uploads: Blob[] = [];
  const uploaded = vi.spyOn(storage, "uploadStoredBlob").mockImplementation(async (_ctx, owner, blob, digest) => {
    expect(owner).toBe("owner"); uploads.push(blob); return location(digest);
  });
  try {
    const attachment = { url: hostedFileLocation(location(source.digest), source.digest), mime, size: source.blob.size, contentHash: source.digest, durationMs: 15000, altText: "Original recording" };
    const [privateCopy] = await mediaForVisibility([attachment], true, ctx, {}, "owner");
    expect(privateCopy).toMatchObject({ mime, durationMs: 15000, altText: "Original recording" });
    expect(privateCopy!.encryption).toBeDefined(); expect(privateCopy!.url).not.toBe(attachment.url);
    const opened = await openHostedBlob(new Response(uploads[0]), privateCopy!.contentHash, privateCopy!.size, mime,
      { key: fromBase64url(privateCopy!.encryption!.key), nonce: fromBase64url(privateCopy!.encryption!.nonce) });
    expect(new Uint8Array(await opened.arrayBuffer())).toEqual(bytes);
    fetched.mockImplementation(async () => new Response(uploads[0]));
    const [publicCopy] = await mediaForVisibility([privateCopy!], false, ctx, {}, "owner");
    expect(publicCopy).toMatchObject({ mime, durationMs: 15000, altText: "Original recording", size: bytes.length });
    expect(publicCopy!.encryption).toBeUndefined();
    expect(new Uint8Array(await uploads[1]!.arrayBuffer())).toEqual(bytes);
    expect(privateCopy!.encryption).toBeDefined(); expect(attachment).not.toHaveProperty("encryption");
  } finally { fetched.mockRestore(); uploaded.mockRestore(); }
});

it("changes an uncommitted staged photo audience from the local original without waiting for R2 or an archive record",async()=>{
 const ctx=context(),source=prepareArchivedPhoto(original,ctx.client,false),local=new Map([[source.url,new Blob([new Uint8Array(original)])]]);
 const pending={...source,archiveBytes:undefined,hostedUri:"https://media.test/staging"};
 const [privateCopy]=await mediaForVisibility([pending],true,ctx,{},"owner",()=>{},local);
 expect(privateCopy!.encryption).toBeDefined();expect(privateCopy!.hostedUri).toBeUndefined();expect(privateCopy!.contentHash).not.toEqual(source.contentHash);
});
