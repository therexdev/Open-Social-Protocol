import { afterEach, expect, it, vi } from "vitest";
import { BrowserRpcProvider, RpcUnavailableError } from "./rpcProvider";

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
const reply = (value: unknown) => new Response(JSON.stringify({ result: value }));

it("paces concurrent reads and coalesces identical in-flight checks across clients without caching completed reads", async () => {
  vi.useFakeTimers();
  const starts: number[] = [];
  const fetch = vi.fn(async () => { starts.push(Date.now()); return reply({ value: 1 }); });
  vi.stubGlobal("fetch", fetch);
  const a = new BrowserRpcProvider(["https://pace.test"]), b = new BrowserRpcProvider(["https://pace.test"]);
  const calls = [a.call("chain.read_contract", { args: "A" }), b.call("chain.read_contract", { args: "A" }), a.call("chain.read_contract", { args: "B" })];
  await vi.runAllTimersAsync();
  expect(await Promise.all(calls)).toEqual([{ value: 1 }, { value: 1 }, { value: 1 }]);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(starts[1]! - starts[0]!).toBeGreaterThanOrEqual(400);
  const fresh = a.call("chain.read_contract", { args: "A" }); await vi.runAllTimersAsync(); await fresh;
  expect(fetch).toHaveBeenCalledTimes(3);
});

it("honors 429 Retry-After across queued checks and resumes after cooldown", async () => {
  vi.useFakeTimers();
  const fetch = vi.fn().mockResolvedValueOnce(new Response("busy", { status: 429, headers: { "retry-after": "30" } })).mockImplementation(async () => reply({ ok: true }));
  vi.stubGlobal("fetch", fetch);
  const a = new BrowserRpcProvider(["https://rate.test"]);
  const result = Promise.allSettled([a.call("chain.read_contract", { args: "A" }), a.call("chain.read_contract", { args: "B" })]);
  await vi.runAllTimersAsync();
  const rejected = await result;
  expect(rejected.every(r => r.status === "rejected" && r.reason instanceof RpcUnavailableError)).toBe(true);
  expect(fetch).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(30_000);
  const recovered = a.call("chain.read_contract", { args: "A" }); await vi.runAllTimersAsync();
  expect(await recovered).toEqual({ ok: true });
});

it("opens the circuit for CORS-hidden failures and never automatically replays a transaction", async () => {
  vi.useFakeTimers();
  const fetch = vi.fn().mockRejectedValue(new TypeError("Failed to fetch")); vi.stubGlobal("fetch", fetch);
  const provider = new BrowserRpcProvider(["https://cors.test"]);
  const result = Promise.allSettled([provider.call("chain.submit_transaction", { transaction: { id: "signed" } }), provider.call("chain.read_contract", {})]);
  await vi.runAllTimersAsync();
  expect((await result).every(r => r.status === "rejected" && r.reason instanceof RpcUnavailableError)).toBe(true);
  expect(fetch).toHaveBeenCalledOnce();
});

it("preserves authoritative contract errors without treating them as rate limits", async () => {
  vi.useFakeTimers();
  const fetch = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "invalid account nonce" } }))).mockImplementation(async () => reply({ ok: true }));
  vi.stubGlobal("fetch", fetch);
  const provider = new BrowserRpcProvider(["https://contract.test"]);
  const first = expect(provider.call("chain.submit_transaction", {})).rejects.toThrow("invalid account nonce"); await vi.runAllTimersAsync(); await first;
  const second = provider.call("chain.read_contract", {}); await vi.runAllTimersAsync(); expect(await second).toEqual({ ok: true });
});

it("moves subsequent requests to a configured alternate without replaying an uncertain write", async () => {
  vi.useFakeTimers();
  const fetch = vi.fn().mockRejectedValueOnce(new TypeError("Failed to fetch")).mockImplementation(async () => reply({ ok: true }));
  vi.stubGlobal("fetch", fetch);
  const provider = new BrowserRpcProvider(["https://failover-one.test", "https://failover-two.test"]);
  const write = expect(provider.call("chain.submit_transaction", { signed: true })).rejects.toBeInstanceOf(RpcUnavailableError);
  await vi.runAllTimersAsync(); await write; expect(fetch).toHaveBeenCalledOnce();
  const read = provider.call("chain.read_contract", {}); await vi.runAllTimersAsync(); expect(await read).toEqual({ ok: true });
  expect(fetch.mock.calls[1]![0]).toBe("https://failover-two.test");
});

it("fails a throttled read over immediately, skips cooldowns and returns to the primary after recovery", async () => {
  vi.useFakeTimers();
  const fetch = vi.fn().mockImplementation(async (url: string) => url.includes('primary') && Date.now() < 30_000 ? new Response('busy', {status:429,headers:{'retry-after':'30'}}) : reply({node:url}));
  vi.setSystemTime(0); vi.stubGlobal('fetch', fetch);
  const provider = new BrowserRpcProvider(['https://primary-read.test','https://backup-read.test']);
  const first=provider.call('chain.read_contract',{args:'one'}); await vi.runAllTimersAsync(); expect(await first).toEqual({node:'https://backup-read.test'});
  const second=provider.call('chain.read_contract',{args:'two'}); await vi.runAllTimersAsync(); expect(await second).toEqual({node:'https://backup-read.test'});
  expect(fetch.mock.calls.filter(c=>c[0]==='https://primary-read.test')).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(30_000);
  const recovered=provider.call('chain.read_contract',{args:'three'}); await vi.runAllTimersAsync(); expect(await recovered).toEqual({node:'https://primary-read.test'});
});

it("rejects the wrong network before using a backup's data", async () => {
  vi.useFakeTimers();
  const fetch=vi.fn(async (url:string,init:RequestInit)=>{
    const {method}=JSON.parse(init.body as string);
    return reply(method==='chain.get_chain_id'?{chain_id:url.includes('wrong')?'testnet':'mainnet'}:{value:'verified'});
  }); vi.stubGlobal('fetch',fetch);
  const provider=new BrowserRpcProvider(['https://wrong-chain.test','https://right-chain.test'],'mainnet');
  const result=provider.call('chain.read_contract',{args:'private keys'}); await vi.runAllTimersAsync(); expect(await result).toEqual({value:'verified'});
  expect(fetch.mock.calls.filter(([url,init])=>url.includes('wrong')&&JSON.parse(init.body as string).method==='chain.read_contract')).toHaveLength(0);
});

it("never retries a read with an authoritative contract rejection on another node", async () => {
  vi.useFakeTimers(); const fetch=vi.fn(async()=>new Response(JSON.stringify({error:{message:'access denied',data:JSON.stringify({logs:['private group']})}})));
  vi.stubGlobal('fetch',fetch); const provider=new BrowserRpcProvider(['https://authoritative-one.test','https://authoritative-two.test']);
  const check=expect(provider.call('chain.read_contract',{})).rejects.toThrow('access denied'); await vi.runAllTimersAsync(); await check; expect(fetch).toHaveBeenCalledOnce();
});

it("fails native-token name resolution over as a read without broadcasting a transaction", async () => {
  vi.useFakeTimers();
  const fetch = vi.fn().mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValue(reply({ value: "native-address" }));
  vi.stubGlobal("fetch", fetch);
  const provider = new BrowserRpcProvider(["https://native-primary.test", "https://native-backup.test"]);
  const resolved = provider.call("chain.invoke_system_call", { name: "get_contract_address" });
  await vi.runAllTimersAsync();
  expect(await resolved).toEqual({ value: "native-address" });
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch.mock.calls[1]![0]).toBe("https://native-backup.test");
});

it("overlaps slow reads within three slots without increasing the existing start rate", async () => {
  vi.useFakeTimers(); vi.setSystemTime(0);
  const starts: number[] = [];
  let active = 0, peak = 0;
  vi.stubGlobal("fetch", vi.fn(async () => {
    starts.push(Date.now()); peak = Math.max(peak, ++active);
    await new Promise(resolve => setTimeout(resolve, 1200));
    active--; return reply({ ok: true });
  }));
  const provider = new BrowserRpcProvider(["https://slow-reads.test"]);
  const calls = Array.from({ length: 6 }, (_, index) => provider.call("chain.read_contract", { args: index }));
  await vi.runAllTimersAsync(); await Promise.all(calls);
  expect(peak).toBe(3);
  expect(starts).toEqual([0, 400, 800, 1200, 1600, 2000]);
  // The former one-at-a-time transport takes 7,200ms for the same six reads.
  expect(Date.now()).toBe(3200);
});

it("shares the chain handshake before any concurrent read may use an endpoint", async () => {
  vi.useFakeTimers(); vi.setSystemTime(0);
  let handshaken = false;
  const fetch = vi.fn(async (_url: string, init: RequestInit) => {
    const { method } = JSON.parse(init.body as string);
    if (method === "chain.get_chain_id") {
      await new Promise(resolve => setTimeout(resolve, 1200));
      handshaken = true; return reply({ chain_id: "mainnet" });
    }
    expect(handshaken).toBe(true);
    return reply({ verified: true });
  });
  vi.stubGlobal("fetch", fetch);
  const a = new BrowserRpcProvider(["https://shared-handshake.test"], "mainnet");
  const b = new BrowserRpcProvider(["https://shared-handshake.test"], "mainnet");
  const calls = [a.call("chain.read_contract", { args: 1 }), b.call("chain.read_contract", { args: 2 }), a.call("chain.read_contract", { args: 3 })];
  await vi.runAllTimersAsync();
  expect(await Promise.all(calls)).toEqual([{ verified: true }, { verified: true }, { verified: true }]);
  expect(fetch.mock.calls.filter(([, init]) => JSON.parse(init.body as string).method === "chain.get_chain_id")).toHaveLength(1);
});

it("keeps writes exclusive and ordered ahead of queued background reads", async () => {
  vi.useFakeTimers(); vi.setSystemTime(0);
  let active = 0;
  const starts: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    const { method, params } = JSON.parse(init.body as string);
    if (method === "chain.submit_transaction") expect(active).toBe(0);
    active++; starts.push(params.id);
    await new Promise(resolve => setTimeout(resolve, 1200));
    active--; return reply({ id: params.id });
  }));
  const provider = new BrowserRpcProvider(["https://write-priority.test"]);
  const calls = Array.from({ length: 5 }, (_, index) => provider.call("chain.read_contract", { id: `read-${index}` }));
  await vi.advanceTimersByTimeAsync(0); // The first three reads have claimed their slots.
  calls.push(provider.call("chain.submit_transaction", { id: "write-1" }), provider.call("chain.submit_transaction", { id: "write-2" }));
  await vi.runAllTimersAsync(); await Promise.all(calls);
  expect(starts).toEqual(["read-0", "read-1", "read-2", "write-1", "write-2", "read-3", "read-4"]);
});

it("stops queued reads when an overlapping request opens the rate-limit circuit", async () => {
  vi.useFakeTimers(); vi.setSystemTime(0);
  const fetch = vi.fn(async (_url: string, init: RequestInit) => {
    const { params } = JSON.parse(init.body as string);
    await new Promise(resolve => setTimeout(resolve, params.id === 0 ? 900 : 1200));
    return params.id === 0 ? new Response("busy", { status: 429, headers: { "retry-after": "30" } }) : reply({ id: params.id });
  });
  vi.stubGlobal("fetch", fetch);
  const provider = new BrowserRpcProvider(["https://overlap-rate.test"]);
  const calls = Promise.allSettled(Array.from({ length: 7 }, (_, id) => provider.call("chain.read_contract", { id })));
  await vi.runAllTimersAsync();
  const results = await calls;
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(results.filter(result => result.status === "fulfilled")).toHaveLength(2);
  expect(results.filter(result => result.status === "rejected").every(result => result.status === "rejected" && result.reason instanceof RpcUnavailableError)).toBe(true);
  await expect(provider.call("chain.read_contract", { id: 10 })).rejects.toBeInstanceOf(RpcUnavailableError);
});

it("opens post checks ahead of optional reads even after asynchronous contract encoding", async () => {
  vi.useFakeTimers();
  const starts: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    const { params } = JSON.parse(init.body as string); starts.push(params.id);
    return reply({ ok: true });
  }));
  const provider = new BrowserRpcProvider(["https://priority-batch.test"], undefined, {
    readPriority: (_method, params) => (params as { priority?: number }).priority ?? 0,
  });
  const calls = [
    { id: "badge-one", priority: -1 }, { id: "badge-two", priority: -1 },
    { id: "poll" }, { id: "post-one", priority: 1 }, { id: "post-two", priority: 1 },
    { id: "unknown" }, { id: "photo", priority: 1 },
  ].map(params => params.priority === 1
    ? Promise.resolve().then(() => Promise.resolve()).then(() => provider.call("chain.read_contract", params))
    : provider.call("chain.read_contract", params));
  await vi.runAllTimersAsync(); await Promise.all(calls);
  expect(starts).toEqual(["post-one", "post-two", "photo", "poll", "unknown", "badge-one", "badge-two"]);
});

it("ages a waiting background read ahead of new critical work after three seconds", async () => {
  vi.useFakeTimers(); vi.setSystemTime(0);
  const starts: string[] = [], releases: Array<() => void> = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    const { params } = JSON.parse(init.body as string); starts.push(params.id);
    if (params.id.startsWith("blocked")) await new Promise<void>(resolve => { releases.push(resolve); });
    return reply({ ok: true });
  }));
  const provider = new BrowserRpcProvider(["https://priority-aging.test"], undefined, {
    readPriority: (_method, params) => (params as { priority: number }).priority,
  });
  const calls = [
    ...Array.from({ length: 3 }, (_, index) => ({ id: `blocked-${index}`, priority: 1 })),
    { id: "waiting-badge", priority: -1 },
  ].map(params => provider.call("chain.read_contract", params));
  await vi.advanceTimersByTimeAsync(3000);
  calls.push(provider.call("chain.read_contract", { id: "fresh-post", priority: 1 }));
  releases[0]!();
  await vi.advanceTimersByTimeAsync(400);
  expect(starts.slice(3)).toEqual(["waiting-badge", "fresh-post"]);
  releases.slice(1).forEach(release => release());
  await vi.runAllTimersAsync(); await Promise.all(calls);
});

it("starts transaction preparation ahead of queued feed reads without bypassing active reads or pacing", async () => {
  vi.useFakeTimers(); vi.setSystemTime(0);
  const starts: Array<{ method: string; at: number }> = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    const { method } = JSON.parse(init.body as string);
    starts.push({ method, at: Date.now() });
    await new Promise(resolve => setTimeout(resolve, 1200));
    return reply({ ok: true });
  }));
  const provider = new BrowserRpcProvider(["https://action-before-feed.test"], undefined, {
    readPriority: method => method === "chain.get_account_nonce" ? 2 : 1,
  });
  const calls = Array.from({ length: 8 }, (_, id) => provider.call("chain.read_contract", { id }));
  await vi.advanceTimersByTimeAsync(850);
  calls.push(provider.call("chain.get_account_nonce", { account: "actor" }));
  await vi.runAllTimersAsync(); await Promise.all(calls);
  expect(starts.slice(0, 4).map(start => start.method)).toEqual([
    "chain.read_contract", "chain.read_contract", "chain.read_contract", "chain.get_account_nonce",
  ]);
  expect(starts[3]!.at).toBe(1200);
  starts.slice(1).forEach((start, i) => expect(start.at - starts[i]!.at).toBeGreaterThanOrEqual(400));
});
