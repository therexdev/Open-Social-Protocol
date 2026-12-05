import { expect, it, vi } from "vitest";
import { contentHash, toBase64url, utf8 } from "@osp/sdk";
import { loadVerifiedMedia } from "./verifiedMedia";
const cid = "ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqw4j4k2pm";

it("keeps background original reads below new previews through the shared cache", async () => {
  const bytes = ["original-one", "original-two", "visible-preview"].map(utf8);
  const order: number[] = []; let finish!: () => void;
  const signal = new AbortController().signal;
  const load = (i: number, priority: number) => loadVerifiedMedia(cid, toBase64url(contentHash(bytes[i]!)), signal, async () => {
    order.push(i); if (i === 0) await new Promise<void>(resolve => { finish = resolve; }); return bytes[i]!;
  }, () => priority);
  const first = load(0, -1); await vi.waitFor(() => expect(order).toEqual([0]));
  const second = load(1, -1), preview = load(2, 3);
  await preview; expect(order).toEqual([0, 1, 2]); finish(); await Promise.all([first, second]);
  expect(order).toEqual([0, 1, 2]);
});

it("promotes a queued original immediately when the viewer opens it", async () => {
  const bytes = ["busy-original", "zoomed-original"].map(utf8), signal = new AbortController().signal;
  let finish!: () => void;
  const first = loadVerifiedMedia(cid, toBase64url(contentHash(bytes[0]!)), signal, () => new Promise<Uint8Array>(resolve => { finish = () => resolve(bytes[0]!); }), () => -1);
  await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
  const load = vi.fn(async () => bytes[1]!);
  let releaseOther!: () => void;
  const otherBytes = utf8("second-busy-original"), other = loadVerifiedMedia(cid, toBase64url(contentHash(otherBytes)), signal, () => new Promise<Uint8Array>(resolve => { releaseOther = () => resolve(otherBytes); }), () => -1);
  await vi.waitFor(() => expect(releaseOther).toBeTypeOf("function"));
  const queued = loadVerifiedMedia(cid, toBase64url(contentHash(bytes[1]!)), signal, load, () => -1);
  await new Promise(resolve => setTimeout(resolve, 10)); expect(load).not.toHaveBeenCalled();
  const zoom = loadVerifiedMedia(cid, toBase64url(contentHash(bytes[1]!)), signal, load, () => 10);
  expect(await zoom).toEqual(bytes[1]); expect(load).toHaveBeenCalledOnce();
  finish(); releaseOther(); await Promise.all([first, other, queued]);
});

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
