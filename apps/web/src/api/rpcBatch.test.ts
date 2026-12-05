import { afterEach, expect, it, vi } from "vitest";
import { BrowserRpcProvider, RpcUnavailableError } from "./rpcProvider";
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const response = (value: unknown) => new Response(JSON.stringify(value));
it("groups fresh reads, matches reversed reply IDs, and keeps submissions separate", async () => {
  vi.useFakeTimers(); const bodies: any[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url, init) => { const b = JSON.parse(init.body); bodies.push(b); return response(Array.isArray(b) ? b.map(x => ({ id: x.id, result: x.params })).reverse() : { result: b.params }); }));
  const url = "https://batch-order.test", p = new BrowserRpcProvider([url], undefined, { batchReadEndpoints: [url] });
  const reads = [p.call("chain.read_contract", { name: "a" }), p.call("chain.get_head_info", { name: "b" }), p.call("chain.read_contract", { name: "c" })];
  await vi.runAllTimersAsync(); expect(await Promise.all(reads)).toEqual([{ name: "a" }, { name: "b" }, { name: "c" }]);
  expect(bodies).toHaveLength(1); expect(bodies[0]).toHaveLength(3);
  const write = p.call("chain.submit_transaction", { signed: true }); await vi.runAllTimersAsync(); await write;
  expect(Array.isArray(bodies[1])).toBe(false); expect(bodies[1].method).toBe("chain.submit_transaction");
});
it("falls back to paced single reads when the endpoint rejects batches", async () => {
  vi.useFakeTimers(); const starts: number[] = [], bodies: any[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url, init) => { const b = JSON.parse(init.body); starts.push(Date.now()); bodies.push(b); return response(Array.isArray(b) ? { error: { code: -32600, message: "Invalid Request" } } : { result: b.params }); }));
  const url = "https://batch-unsupported.test", p = new BrowserRpcProvider([url], undefined, { batchReadEndpoints: [url] });
  const reads = [p.call("chain.read_contract", { a: 1 }), p.call("chain.read_contract", { b: 2 })];
  await vi.runAllTimersAsync(); expect(await Promise.all(reads)).toEqual([{ a: 1 }, { b: 2 }]);
  expect(bodies.map(Array.isArray)).toEqual([true, false, false]); expect(starts[2]! - starts[1]!).toBeGreaterThanOrEqual(400);
});
it("never assigns a mismatched result ID to a caller", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", vi.fn(async (_url, init) => { const b = JSON.parse(init.body); return response(Array.isArray(b) ? [{ id: 0, result: "wrong" }, { id: 0, result: "wrong" }] : { result: b.params }); }));
  const url = "https://batch-id.test", p = new BrowserRpcProvider([url], undefined, { batchReadEndpoints: [url] });
  const reads = [p.call("chain.read_contract", { a: 1 }), p.call("chain.read_contract", { b: 2 })];
  await vi.runAllTimersAsync(); expect(await Promise.all(reads)).toEqual([{ a: 1 }, { b: 2 }]);
});
it("isolates an authoritative contract rejection from another successful read", async () => {
  vi.useFakeTimers(); const fetch = vi.fn(async (_url, init) => { const b = JSON.parse(init.body); return response([{ id: b[0].id, error: { message: "access denied" } }, { id: b[1].id, result: { ok: true } }]); }); vi.stubGlobal("fetch", fetch);
  const url = "https://batch-rejection.test", p = new BrowserRpcProvider([url], undefined, { batchReadEndpoints: [url] });
  const reads = Promise.allSettled([p.call("chain.read_contract", { a: 1 }), p.call("chain.read_contract", { b: 2 })]);
  await vi.runAllTimersAsync(); const result = await reads; expect(result[0].status).toBe("rejected"); expect(result[1]).toEqual({ status: "fulfilled", value: { ok: true } }); expect(fetch).toHaveBeenCalledOnce();
});
it("honors a batch-wide rate refusal without retrying it as individual reads", async () => {
  vi.useFakeTimers(); const fetch = vi.fn(async () => response({ error: { code: 429, message: "rate limit" } })); vi.stubGlobal("fetch", fetch);
  const url = "https://batch-limit.test", p = new BrowserRpcProvider([url], undefined, { batchReadEndpoints: [url] });
  const result = Promise.allSettled([p.call("chain.read_contract", {}), p.call("chain.get_head_info", {})]); await vi.runAllTimersAsync();
  expect((await result).every(r => r.status === "rejected" && r.reason instanceof RpcUnavailableError)).toBe(true); expect(fetch).toHaveBeenCalledOnce();
});
