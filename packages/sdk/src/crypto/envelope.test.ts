import { describe, expect, it } from "vitest";
import { Signer } from "koilib";
import { AUDIENCE, LIMITS, SUITE } from "../constants.js";
import {
  buildAad,
  decodeAad,
  decodeEnvelope,
  decryptContent,
  encodeContent,
  encodeEnvelope,
  encryptContent,
  EnvelopeError,
  unwrapContentKey,
  validateContent,
  validateEnvelopeSize,
  type AadInput,
} from "./envelope.js";
import { newEpochKey } from "./audience.js";
import { contentHash } from "../ids.js";
import { deterministicRng, HARBINGER_CHAIN_ID } from "../testing/fixtures.js";

const author = Signer.fromSeed("author").getAddress();
const aad: AadInput = { chainId: HARBINGER_CHAIN_ID, author, audience: AUDIENCE.FRIENDS, epoch: 3, versionNumber: 1 };
const content = { version: 1, text: "hello friends", mime: "text/plain", created_at: 1700000000000 };

describe("envelope", () => {
  it("keeps link cards and explicit dismissals inside the authenticated encrypted content", () => {
    const rng=deterministicRng("link-card"),epochKey=newEpochKey(rng);
    for(const link_preview of [JSON.stringify({url:"https://example.com/",title:"Example"}),"null"]){
      const result=encryptContent({content:{...content,link_preview},aad,epochKey,rng});
      expect(decryptContent({envelope:result.bytes,aad,epochKey}).link_preview).toBe(link_preview);
      expect(new TextDecoder().decode(result.bytes)).not.toContain("https://example.com/");
    }
    expect(()=>encodeContent({...content,link_preview:"x".repeat(6001)})).toThrow(EnvelopeError);
  });
  it("suite 1 round trip", () => {
    const rng = deterministicRng("envelope");
    const epochKey = newEpochKey(rng);
    const result = encryptContent({ content, aad, epochKey, rng });
    expect(result.envelope.suite).toBe(SUITE.XCHACHA20POLY1305_X25519);
    expect(result.envelope.nonce?.length).toBe(LIMITS.nonceBytes);
    expect(result.contentHash).toEqual(contentHash(result.bytes));
    expect(result.bytes.length).toBeLessThan(LIMITS.maxEnvelopeBytes);
    const decoded = decodeEnvelope(result.bytes);
    expect(encodeEnvelope(decoded)).toEqual(result.bytes);
    const plaintext = decryptContent({ envelope: result.bytes, aad, epochKey });
    expect(plaintext.text).toBe(content.text);
    expect(plaintext.created_at).toBe("1700000000000");
    expect(unwrapContentKey(decoded, epochKey, aad)).toEqual(result.contentKey);
  });

  it("wrong epoch key fails", () => {
    const rng = deterministicRng("envelope-2");
    const epochKey = newEpochKey(rng);
    const result = encryptContent({ content, aad, epochKey, rng });
    expect(() => decryptContent({ envelope: result.bytes, aad, epochKey: newEpochKey(rng) })).toThrow(EnvelopeError);
  });

  it("AAD tamper fails (epoch, author, version number)", () => {
    const rng = deterministicRng("envelope-3");
    const epochKey = newEpochKey(rng);
    const result = encryptContent({ content, aad, epochKey, rng });
    expect(() => decryptContent({ envelope: result.bytes, aad: { ...aad, epoch: 4 }, epochKey })).toThrow(EnvelopeError);
    expect(() => decryptContent({ envelope: result.bytes, aad: { ...aad, author: Signer.fromSeed("other").getAddress() }, epochKey })).toThrow(EnvelopeError);
    expect(() => decryptContent({ envelope: result.bytes, aad: { ...aad, versionNumber: 2, postId: new Uint8Array(32) }, epochKey })).toThrow(EnvelopeError);
  });

  it("ciphertext tamper fails", () => {
    const rng = deterministicRng("envelope-4");
    const epochKey = newEpochKey(rng);
    const result = encryptContent({ content, aad, epochKey, rng });
    const env = decodeEnvelope(result.bytes);
    const tamperedPayload = { ...env, payload: env.payload.map((b, i) => (i === 0 ? b ^ 1 : b)) };
    expect(() => decryptContent({ envelope: tamperedPayload, aad, epochKey })).toThrow(/authentication failed/);
    const tamperedWrap = { ...env, wrapped_content_key: env.wrapped_content_key.map((b, i) => (i === 3 ? b ^ 1 : b)) };
    expect(() => decryptContent({ envelope: tamperedWrap, aad, epochKey })).toThrow(/unwrap failed/);
  });

  it("first version AAD carries an empty post_id, later versions the real one", () => {
    const first = decodeAad(buildAad({ ...aad, postId: new Uint8Array(32).fill(7), versionNumber: 1 }));
    expect(first.post_id.length).toBe(0);
    const second = decodeAad(buildAad({ ...aad, postId: new Uint8Array(32).fill(7), versionNumber: 2 }));
    expect(second.post_id).toEqual(new Uint8Array(32).fill(7));
    expect(second.audience).toBe(AUDIENCE.FRIENDS);
    expect(() => buildAad({ ...aad, versionNumber: 2 })).toThrow(/postId/);
  });

  it("suite 0 stores the content in the clear and only for everyone", () => {
    const result = encryptContent({ content, aad: { ...aad, audience: AUDIENCE.EVERYONE } });
    expect(result.envelope.suite).toBe(SUITE.PLAINTEXT);
    expect(result.contentKey).toBeUndefined();
    expect(decryptContent({ envelope: result.bytes }).text).toBe(content.text);
    expect(() => encryptContent({ content, aad, suite: SUITE.PLAINTEXT })).toThrow(/everyone/);
    expect(() => encryptContent({ content, aad })).toThrow(/plaintext|everyone/);
  });

  it("enforces the pilot size limits before anything is published", () => {
    const rng = deterministicRng("envelope-limits");
    const epochKey = newEpochKey(rng);
    const everyone = { ...aad, audience: AUDIENCE.EVERYONE };
    // envelope bytes (both suites)
    const big = { version: 1, text: "x".repeat(LIMITS.maxEnvelopeBytes + 1) };
    expect(() => encryptContent({ content: big, aad: everyone })).toThrow(/above the limit of 4096/);
    expect(() => encryptContent({ content: big, aad, epochKey, rng })).toThrow(EnvelopeError);
    // just under the limit still works (suite 1 adds nonce/wrapped key/tag overhead)
    const ok = encryptContent({ content: { version: 1, text: "x".repeat(3900) }, aad, epochKey, rng });
    expect(ok.bytes.length).toBeLessThanOrEqual(LIMITS.maxEnvelopeBytes);
    expect(() => validateEnvelopeSize(new Uint8Array(LIMITS.maxEnvelopeBytes))).not.toThrow();
    expect(() => validateEnvelopeSize(new Uint8Array(LIMITS.maxEnvelopeBytes + 1))).toThrow(EnvelopeError);
    // media refs
    const media = (n: number) => Array.from({ length: n }, () => ({ mime: "image/png", locations: ["https://m.example/a"] }));
    expect(() => validateContent({ media: media(LIMITS.maxMediaRefs) })).not.toThrow();
    expect(() => validateContent({ media: media(LIMITS.maxMediaRefs + 1) })).toThrow(/media refs/);
    expect(() => encryptContent({ content: { media: media(9) }, aad: everyone })).toThrow(EnvelopeError);
    // locations per ref
    const locations = (n: number) => Array.from({ length: n }, (_, i) => `https://m.example/${i}`);
    expect(() => validateContent({ media: [{ locations: locations(LIMITS.maxLocationsPerRef) }] })).not.toThrow();
    expect(() => validateContent({ media: [{ locations: locations(LIMITS.maxLocationsPerRef + 1) }] })).toThrow(/locations/);
    expect(() => encodeContent({ media: [{ locations: locations(5) }] })).toThrow(EnvelopeError);
    // location length
    expect(() => validateContent({ media: [{ locations: ["h".repeat(LIMITS.maxLocationChars)] }] })).not.toThrow();
    expect(() => validateContent({ media: [{ locations: ["h".repeat(LIMITS.maxLocationChars + 1)] }] })).toThrow(/chars/);
    expect(() => encryptContent({ content: { media: [{ locations: ["h".repeat(257)] }] }, aad, epochKey, rng })).toThrow(EnvelopeError);
  });
});


describe("signed media previews", () => {
  const poster = { content_hash: new Uint8Array(32).fill(1), mime: "image/jpeg", size: "32768", locations: ["osp-photo://archive/preview"] };
  it.each(["image/jpeg", "video/mp4"])("carries a verified %s preview through the envelope", mime => {
    const content = { version: 1, media: [{ mime, locations: ["osp-photo://archive/original"], poster }] };
    const result = encryptContent({ content, aad: { ...aad, audience: AUDIENCE.EVERYONE } });
    const opened = decryptContent({ envelope: result.bytes });
    expect(opened.media?.[0]?.poster?.content_hash).toEqual(poster.content_hash);
  });
  it("rejects oversized, active-content and mismatched-privacy previews", () => {
    const check = (preview: object, wrapped_key?: Uint8Array) => () => validateContent({ media: [{ mime: "image/jpeg", wrapped_key, poster: { ...poster, ...preview } }] });
    expect(check({ size: "32769" })).toThrow(/preview/);
    expect(check({ mime: "image/svg+xml" })).toThrow(/preview/);
    expect(check({ locations: ["https://untrusted.example/preview"] })).toThrow(/preview/);
    expect(check({}, new Uint8Array(73))).toThrow(/preview/);
    expect(check({ wrapped_key: new Uint8Array(73) })).toThrow(/preview/);
  });
});
