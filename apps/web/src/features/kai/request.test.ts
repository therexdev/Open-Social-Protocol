import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { kaiRequest } from "./request";

beforeEach(() => vi.useFakeTimers());
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const request = (path = "/overview", signal = new AbortController().signal) => kaiRequest("https://kai.example", path, { method: path === "/overview" ? "GET" : "POST" }, signal);

it("recovers account loading from a temporary RPC failure and respects Retry-After", async () => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ error: { code: "koin_rpc_unavailable", message: "Retry" } }, { status: 503, headers: { "Retry-After": "3" } }))
    .mockResolvedValueOnce(Response.json({ credits: { available: "100" } }));
  vi.stubGlobal("fetch", fetch);
  const loaded = request();
  await vi.advanceTimersByTimeAsync(2999); expect(fetch).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1); await expect(loaded).resolves.toEqual({ credits: { available: "100" } });
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("handles the installed backend's legacy HTTP 400 RPC error during account discovery", async () => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ error: { message: "KOIN RPC is temporarily unavailable. Check confirmation again shortly." } }, { status: 400 }))
    .mockResolvedValueOnce(Response.json({ nonce: "challenge" }));
  vi.stubGlobal("fetch", fetch);
  const loaded = request("/auth/challenge"); await vi.advanceTimersByTimeAsync(1000);
  await expect(loaded).resolves.toEqual({ nonce: "challenge" });
});

it("allows a backend fallback to finish after the previous 30-second browser deadline", async () => {
  vi.spyOn(AbortSignal, "timeout").mockImplementation(ms => {
    const c = new AbortController(); setTimeout(() => c.abort(new DOMException("Timed out", "TimeoutError")), ms); return c.signal;
  });
  vi.stubGlobal("fetch", vi.fn((_url, init) => new Promise((resolve, reject) => {
    init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true });
    setTimeout(() => resolve(Response.json({ ready: true })), 45_000);
  })));
  const loaded = request(); await vi.advanceTimersByTimeAsync(45_000);
  await expect(loaded).resolves.toEqual({ ready: true });
});

it.each(["/membership/quote", "/membership/confirm", "/credits/quote", "/credits/confirm", "/chat", "/auth/verify"])("does not replay %s after an uncertain response", async path => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ error: { code: "koin_rpc_unavailable" } }, { status: 503 }));
  vi.stubGlobal("fetch", fetch);
  await expect(request(path)).rejects.toMatchObject({ status: 503 }); expect(fetch).toHaveBeenCalledTimes(1);
});

it("stops retries when the account is locked or the KAI area is closed", async () => {
  const c = new AbortController(), fetch = vi.fn().mockRejectedValue(new TypeError("Network unavailable"));
  vi.stubGlobal("fetch", fetch);
  const loaded = request("/overview", c.signal), rejected = expect(loaded).rejects.toMatchObject({ name: "AbortError" });
  await vi.advanceTimersByTimeAsync(100); c.abort(); await rejected;
  await vi.advanceTimersByTimeAsync(5000); expect(fetch).toHaveBeenCalledTimes(1);
});

it("bounds recovery and never retries an ownership rejection", async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ error: { message: "Register your account" } }, { status: 403 }));
  vi.stubGlobal("fetch", fetch); await expect(request()).rejects.toMatchObject({ status: 403 }); expect(fetch).toHaveBeenCalledTimes(1);
  fetch.mockClear().mockResolvedValue(Response.json({ error: { code: "koin_rpc_unavailable" } }, { status: 503 }));
  const rejected = expect(request()).rejects.toMatchObject({ status: 503 });
  await vi.advanceTimersByTimeAsync(4000); await rejected; expect(fetch).toHaveBeenCalledTimes(3);
});
