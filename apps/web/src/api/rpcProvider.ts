import { Provider } from "@osp/sdk";

export class RpcUnavailableError extends Error {
  override name = "RpcUnavailableError";
  constructor(readonly retryAt: number) {
    super("The network is busy or temporarily unavailable. Please try again shortly.");
  }
}

// All clients in this browser share an endpoint's pacing and circuit breaker.
// Never cache completed reads: authorizations and finality must stay current.
export type RpcReadPriority = (method: string, params: unknown) => number;
type Queued = { read: boolean; priority: number; enqueuedAt: number; start: () => void };
type Gate = {
  pacing: Promise<void>; next: number; retryAt: number; failures: number;
  chainId?: string; chainCheck?: Promise<string>; pending: Map<string, Promise<unknown>>;
  queue: Queued[]; activeReads: number; writing: boolean; drainScheduled: boolean;
  batchDisabled?: boolean;
};
type RpcReply = { id?: number; result?: unknown; error?: { code?: number; message?: string; data?: string } };
type RpcRead = { method: string; params: unknown; resolve: (value: unknown) => void; reject: (error: unknown) => void };
class BatchUnsupported extends Error {}
const MAX_READS = 3;
const START_GAP_MS = 400;
const PRIORITY_AGE_MS = 3000;

function requestDrain(gate: Gate): void {
  if (gate.drainScheduled) return;
  gate.drainScheduled = true;
  // Contract encoding and post verification cross several promise continuations.
  // Gather the whole turn, not just the first microtask, before reserving slots.
  setTimeout(() => { gate.drainScheduled = false; drain(gate); }, 0);
}

function drain(gate: Gate): void {
  if (gate.writing) return;
  // A submitted action should not wait behind a feed's unopened background reads.
  // Writes stay exclusive and in order; their unknown outcome is never replayed.
  const write = gate.queue.findIndex(item => !item.read);
  if (write >= 0) {
    if (!gate.activeReads) gate.queue.splice(write, 1)[0]!.start();
    return;
  }
  const now = Date.now();
  const score = (item: Queued) => item.priority + 2 * Math.floor((now - item.enqueuedAt) / PRIORITY_AGE_MS);
  // After three seconds a background check catches up with a fresh critical read.
  // Stable sorting retains FIFO for equal priorities, including unknown RPCs.
  gate.queue.sort((a, b) => score(b) - score(a));
  while (gate.activeReads < MAX_READS && gate.queue.length) gate.queue.shift()!.start();
}

function schedule<T>(gate: Gate, read: boolean, priority: number, run: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    gate.queue.push({ read, priority: Number.isFinite(priority) ? Math.max(-1, Math.min(2, priority)) : 0, enqueuedAt: Date.now(), start: () => {
      if (read) gate.activeReads++; else gate.writing = true;
      void Promise.resolve().then(run).then(resolve, reject).finally(() => {
        if (read) gate.activeReads--; else gate.writing = false;
        requestDrain(gate);
      });
    } });
    requestDrain(gate);
  });
}
const gates = new Map<string, Gate>();
const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const readOnly = new Set(["chain.read_contract", "chain.get_head_info", "chain.get_chain_id", "chain.get_account_nonce", "chain.get_account_rc", "chain.invoke_system_call", "chain.get_resource_limits", "block_store.get_blocks_by_id", "block_store.get_blocks_by_height", "transaction_store.get_transactions_by_id", "mempool.get_pending_transactions", "account_history.get_account_history"]);

/** koilib's browser transport otherwise starts every concurrent read immediately,
 * and a CORS-hidden 429 becomes an unhelpful, repeatedly retried TypeError. */
export class BrowserRpcProvider extends Provider {
  private contentReads = new Set<string>();
  private batches = new Map<Gate, RpcRead[]>();
  prioritizeContentReads(address: string, entryPoints: readonly number[]) {
    for (const entry of entryPoints) this.contentReads.add(`${address}:${entry}`);
  }
  private priority(method: string, params: unknown) {
    if (method === "chain.read_contract" && params && typeof params === "object") {
      const p = params as Record<string, unknown>;
      if (this.contentReads.has(`${p.contract_id}:${p.entry_point}`)) return 1;
    }
    return this.options.readPriority?.(method, params) ?? 0;
  }
  constructor(nodes: string[], private readonly expectedChainId?: string, private readonly options: { readPriority?: RpcReadPriority; batchReadEndpoints?: readonly string[] } = {}) {
    super([...new Set(nodes)]);
  }

  override async call<T = unknown>(method: string, params: unknown): Promise<T> {
    const candidates = this.rpcNodes.map((endpoint, index) => {
      let gate = gates.get(endpoint);
      if (!gate) { gate = { pacing: Promise.resolve(), next: 0, retryAt: 0, failures: 0, pending: new Map(), queue: [], activeReads: 0, writing: false, drainScheduled: false }; gates.set(endpoint, gate); }
      return { endpoint, gate, index };
    });
    // Prefer the primary again when its cooldown ends; skip unhealthy nodes.
    const available = candidates.filter(({ gate }) => Date.now() >= gate.retryAt);
    if (!available.length) throw new RpcUnavailableError(Math.min(...candidates.map(c => c.gate.retryAt)));
    let lastError: unknown;
    for (const { endpoint, gate, index } of available) {
      this.currentNodeId = index;
      const key = readOnly.has(method) ? JSON.stringify([this.expectedChainId, method, params]) : undefined;
      let task = key ? gate.pending.get(key) : undefined;
      if (!task) {
        task = schedule(gate, readOnly.has(method), readOnly.has(method) ? this.priority(method, params) : 0, async () => {
          // Each endpoint must identify the intended network before it supplies data.
          if (this.expectedChainId && gate.chainId !== this.expectedChainId) {
            // Concurrent readers share one handshake, but each checks its own network.
            if (!gate.chainCheck) {
              const check = this.request<{ chain_id: string }>(endpoint, gate, "chain.get_chain_id", {}).then(chain => {
                gate.chainId = chain.chain_id;
                return chain.chain_id;
              });
              gate.chainCheck = check;
              void check.finally(() => { if (gate.chainCheck === check) gate.chainCheck = undefined; }).catch(() => {});
            }
            const chainId = await gate.chainCheck;
            if (chainId !== this.expectedChainId) {
              gate.retryAt = Date.now() + 300_000;
              throw new RpcUnavailableError(gate.retryAt);
            }
            if (method === "chain.get_chain_id") return { chain_id: chainId };
          }
          return this.request<T>(endpoint, gate, method, params);
        });
        if (key) gate.pending.set(key, task);
      }
      try { return structuredClone(await task) as T; }
      catch (error) {
        lastError = error;
        // Retry only explicit reads on transport failure. A write may already
        // have reached a node and must use transaction reconciliation instead.
        if (!(error instanceof RpcUnavailableError) || !readOnly.has(method)) throw error;
      } finally { if (key && gate.pending.get(key) === task) gate.pending.delete(key); }
    }
    throw lastError;
  }

  private async request<T>(endpoint: string, gate: Gate, method: string, params: unknown): Promise<T> {
    // Only verified-capability endpoints and these explicit reads are batched.
    // Writes, nonce checks, and unknown RPC methods always use the original path.
    if (!gate.batchDisabled && ["chain.read_contract", "chain.get_head_info"].includes(method) &&
        this.options.batchReadEndpoints?.some(url => url.replace(/\/+$/, "") === endpoint.replace(/\/+$/, ""))) {
      return new Promise<T>((resolve, reject) => {
        let batch = this.batches.get(gate);
        if (!batch) {
          batch = []; this.batches.set(gate, batch);
          setTimeout(() => { this.batches.delete(gate); void this.flushBatch(endpoint, gate, batch!); }, 0);
        }
        batch.push({ method, params, resolve: value => resolve(value as T), reject });
      });
    }
    return this.decode<T>(await this.wire(endpoint, gate, { jsonrpc: "2.0", id: 1, method, params }) as RpcReply, gate);
  }

  private async flushBatch(endpoint: string, gate: Gate, batch: RpcRead[]) {
    if (batch.length === 1) {
      const item = batch[0]!;
      try { item.resolve(this.decode(await this.wire(endpoint, gate, { jsonrpc: "2.0", id: 1, method: item.method, params: item.params }) as RpcReply, gate)); }
      catch (error) { item.reject(error); }
      return;
    }
    try {
      const response = await this.wire(endpoint, gate, batch.map((item, id) => ({ jsonrpc: "2.0", id, method: item.method, params: item.params })));
      if (!Array.isArray(response) && response?.error && ![-32600, -32601].includes(response.error.code ?? 0)) this.decode(response, gate);
      if (!Array.isArray(response) || response.length !== batch.length ||
          new Set(response.map(item => item?.id)).size !== batch.length ||
          response.some(item => typeof item?.id !== "number" || !Number.isInteger(item.id) || item.id < 0 || item.id >= batch.length)) throw new BatchUnsupported();
      for (const reply of response) {
        const item = batch[reply.id!]!;
        try { item.resolve(this.decode(reply, gate)); } catch (error) { item.reject(error); }
      }
    } catch (error) {
      if (error instanceof BatchUnsupported) {
        // Idempotent reads only. Never replay a write or trust a mismatched reply.
        gate.batchDisabled = true;
        await Promise.all(batch.map(async item => {
          try { item.resolve(await this.request(endpoint, gate, item.method, item.params)); }
          catch (error) { item.reject(error); }
        }));
      } else for (const item of batch) item.reject(error);
    }
  }

  private async wire(endpoint: string, gate: Gate, payload: unknown): Promise<RpcReply | RpcReply[]> {
    // Serialize just the start reservation, not the entire network round trip.
    // Retain the existing request-rate ceiling while allowing slow reads to overlap.
    const start = gate.pacing.then(async () => {
      if (Date.now() < gate.retryAt) throw new RpcUnavailableError(gate.retryAt);
      const wait = gate.next - Date.now();
      if (wait > 0) await pause(wait);
      if (Date.now() < gate.retryAt) throw new RpcUnavailableError(gate.retryAt);
      gate.next = Date.now() + START_GAP_MS;
    });
    gate.pacing = start.then(() => {}, () => {});
    await start;
    const unavailable = (retryMs = 0) => {
      const delay = Math.max(retryMs, Math.min(60_000, 5000 * 2 ** Math.min(gate.failures++, 4)));
      gate.retryAt = Math.max(gate.retryAt, Date.now() + delay);
      return new RpcUnavailableError(gate.retryAt);
    };
    let response: Response;
    try {
      response = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify(payload), signal: AbortSignal.timeout(20_000) });
    } catch { throw unavailable(); }
    if (!response.ok) {
      if (Array.isArray(payload) && [400, 415, 422].includes(response.status)) throw new BatchUnsupported();
      const retry = response.headers.get("retry-after"), seconds = Number(retry);
      const retryMs = retry ? (Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retry) - Date.now()) : 0;
      throw unavailable(Number.isFinite(retryMs) ? Math.min(300_000, Math.max(0, retryMs)) : 0);
    }
    let json: RpcReply | RpcReply[];
    try { json = await response.json(); } catch { throw unavailable(); }
    return json;
  }

  private decode<T>(json: RpcReply, gate: Gate): T {
    if (!json || typeof json !== "object" || Array.isArray(json)) throw new RpcUnavailableError(Date.now() + 5000);
    if (json.error && (json.error.code === 429 || /too many requests|rate.?limit/i.test(json.error.message ?? ""))) {
      gate.retryAt = Math.max(gate.retryAt, Date.now() + Math.min(60_000, 5000 * 2 ** Math.min(gate.failures++, 4)));
      throw new RpcUnavailableError(gate.retryAt);
    }
    gate.failures = 0;
    if (json.result !== undefined) return json.result as T;
    // Contract rejections are authoritative, not transport failures. Never retry
    // a submission here; koilib retains its unknown-transaction recovery rules.
    if (!json.error?.data) throw Error(json.error?.message ?? "The RPC returned an invalid response.");
    let data: unknown;
    try { data = JSON.parse(json.error.data); } catch { data = { data: json.error.data }; }
    throw Error(JSON.stringify({ ...(json.error.message && { error: json.error.message }), ...Object(data) }));
  }
}

export function rpcRetryAt(error: unknown): number | undefined {
  if (error instanceof RpcUnavailableError) return error.retryAt;
  if (error instanceof Error && error.cause && error.cause !== error) return rpcRetryAt(error.cause);
  if (error instanceof Error && /failed to fetch|networkerror|too many requests|\b429\b/i.test(error.message)) return Date.now() + 5000;
}
