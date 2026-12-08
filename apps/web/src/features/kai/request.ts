const READS = new Set(["/capabilities", "/auth/challenge", "/overview"]);
const LEGACY_RPC_ERROR = "KOIN RPC is temporarily unavailable. Check confirmation again shortly.";

function pause(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const abort = () => { clearTimeout(timer); signal.removeEventListener("abort", abort); reject(signal.reason); };
    const timer = setTimeout(() => { signal.removeEventListener("abort", abort); resolve(); }, ms);
    signal.addEventListener("abort", abort, { once: true });
  });
}

/** Retry only account discovery reads. Payments, quotes and chat keep their
 * explicit confirmation/idempotency flow and are never replayed here. */
export async function kaiRequest(service: string, path: string, init: RequestInit, closed: AbortSignal): Promise<any> {
  // One account overview can contain several bounded RPC reads. Its browser
  // deadline must outlast the backend's 45-second primary/fallback window.
  const signal = AbortSignal.any([closed, AbortSignal.timeout(path === "/chat" || path === "/images/generations" ? 400_000 : 120_000)]);
  const retryRead = READS.has(path);
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    let retryAfter = 0;
    try {
      const response = await fetch(`${service}/open-social${path}`, { ...init, cache: "no-store", signal });
      const value = await response.json().catch(() => undefined);
      if (response.ok) {
        if (value === undefined) throw new Error("KAI returned an unreadable response. Please refresh.");
        signal.throwIfAborted();
        return value;
      }
      const message = value?.error?.message || value?.error || "KAI is temporarily unavailable.";
      const pricing = value?.error?.code === "PURCHASE_PRICE_UNAVAILABLE" || /Validated purchase pricing is unavailable/i.test(String(message));
      const rpc = value?.error?.code === "koin_rpc_unavailable" || message === LEGACY_RPC_ERROR;
      const retryHeader = response.headers.get("Retry-After");
      if (retryHeader && /^\d+$/.test(retryHeader)) retryAfter = Number(retryHeader) * 1000;
      throw Object.assign(new Error(pricing ? "The KOIN purchase price is temporarily unavailable. No payment was started. Your wallet funds and existing credits are still available. Try again shortly." : rpc ? "KAI is taking longer than usual to connect to Koinos. Please try again shortly." : String(message)), {
        status: response.status, code: value?.error?.code,
        retryable: rpc || [429, 502, 503, 504].includes(response.status),
      });
    } catch (error) {
      signal.throwIfAborted();
      const transient = (error as { retryable?: boolean }).retryable || error instanceof TypeError;
      if (!retryRead || !transient || attempt >= 2 || retryAfter > 30_000) throw error;
      await pause(Math.max(attempt === 0 ? 1_000 : 3_000, retryAfter), signal);
    }
  }
}
