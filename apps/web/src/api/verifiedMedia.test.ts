import { expect, it, vi } from "vitest";
import { contentHash, toBase64url, utf8 } from "@osp/sdk";
import { loadVerifiedMedia } from "./verifiedMedia";
const cid = "ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqw4j4k2pm";

it("uses one verified download for simultaneous readers and no download for a repeat read", async () => {
  const bytes = utf8("shared media read"), hash = toBase64url(contentHash(bytes));
  const load = vi.fn(async () => bytes), signal = new AbortController().signal;
  const [a, b] = await Promise.all([loadVerifiedMedia(cid, hash, signal, load), loadVerifiedMedia(cid, hash, signal, load)]);
  expect(load).toHaveBeenCalledTimes(1); expect(a).toEqual(bytes); expect(b).toEqual(bytes);
  a.fill(0); expect(b).toEqual(bytes);
  expect(await loadVerifiedMedia(cid, hash, signal, load)).toEqual(bytes); expect(load).toHaveBeenCalledTimes(1);
});

it("keeps a shared request alive for remaining readers and aborts it when the last leaves", async () => {
  const bytes = utf8("cancel shared media read"), hash = toBase64url(contentHash(bytes));
  let sourceSignal: AbortSignal | undefined, started!: () => void;
  const didStart = new Promise<void>(resolve => { started = resolve; });
  const load = vi.fn((signal: AbortSignal) => new Promise<Uint8Array>((_resolve, reject) => {
    sourceSignal = signal; signal.addEventListener("abort", () => reject(signal.reason)); started();
  }));
  const one = new AbortController(), two = new AbortController();
  const first = loadVerifiedMedia(cid, hash, one.signal, load).catch(() => "cancelled");
  const second = loadVerifiedMedia(cid, hash, two.signal, load).catch(() => "cancelled");
  await didStart;
  one.abort(); expect(await first).toBe("cancelled"); expect(sourceSignal?.aborted).toBe(false);
  two.abort(); expect(await second).toBe("cancelled"); expect(sourceSignal?.aborted).toBe(true);
  expect(load).toHaveBeenCalledTimes(1);
  const retry = vi.fn(async () => bytes);
  expect(await loadVerifiedMedia(cid, hash, new AbortController().signal, retry)).toEqual(bytes);
  expect(retry).toHaveBeenCalledOnce();
});

it("rejects unauthenticated bytes for every reader and permits a clean retry", async () => {
  const bytes = utf8("authentic shared media"), hash = toBase64url(contentHash(bytes));
  const load = vi.fn(async () => utf8("tampered")), signal = new AbortController().signal;
  const results = await Promise.allSettled([loadVerifiedMedia(cid, hash, signal, load), loadVerifiedMedia(cid, hash, signal, load)]);
  expect(results.map(r => r.status)).toEqual(["rejected", "rejected"]); expect(load).toHaveBeenCalledOnce();
  expect(await loadVerifiedMedia(cid, hash, signal, async () => bytes)).toEqual(bytes);
});
