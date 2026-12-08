"use strict";
const crypto = require("node:crypto"), { MARKET } = require("./market.cjs"), V = require("./validation.cjs");
// Ethereum mainnet addresses from the official v4 deployment registry.
const CONTRACTS = Object.freeze({ manager: "0x000000000004444c5dc75cb358380d2e3de08a90", view: "0x7ffe42c4a5deea5b0fec41c94c136cf115597227", quoter: "0x52f0e24d1c21c8a0cb1e5a5dd6198556bd9e1203" });
const SELECTOR = Object.freeze({ slot: "0xc815641c", liquidity: "0xfa6793d5", manager: "0xdc4c90d3", decimals: "0x313ce567", round: "0xfeaf968c", quote: "0xaa9d21cb" });
const HASH = /^0x[0-9a-f]{64}$/, ADDRESS = /^0x[0-9a-f]{40}$/;
function word(n) { n = BigInt(n); if (n < 0n || n >= 1n << 256n) throw Error("ABI word outside uint256"); return n.toString(16).padStart(64, "0"); }
function words(value, count) {
  if (typeof value !== "string" || !new RegExp("^0x[0-9a-fA-F]{" + count * 64 + "}$").test(value)) throw Error("Unexpected Ethereum ABI response");
  return Array.from({ length: count }, (_, i) => BigInt("0x" + value.slice(2 + i * 64, 66 + i * 64)));
}
function quantity(value) {
  if (typeof value !== "string" || !/^0x(0|[1-9a-f][0-9a-f]*)$/.test(value)) throw Error("Canonical Ethereum quantity required");
  const n = Number(BigInt(value)); if (!Number.isSafeInteger(n) || n < 0) throw Error("Ethereum quantity outside safe range"); return n;
}
function block(raw) {
  if (!raw || !HASH.test(raw.hash) || !HASH.test(raw.parentHash)) throw Error("Ethereum block hash required");
  return { number: quantity(raw.number), timestamp: quantity(raw.timestamp), hash: raw.hash, parentHash: raw.parentHash };
}
function quoteData(zeroForOne, amount) {
  amount = BigInt(amount); if (amount <= 0n || amount >= 1n << 128n) throw Error("v4 depth probe outside uint128");
  // One dynamic tuple: PoolKey (five words), direction, input, bytes offset,
  // followed by empty hookData. This is v4 quoteExactInputSingle, not v3 ABI.
  return SELECTOR.quote + [32n, BigInt(MARKET.wrappedToken), BigInt(MARKET.quoteToken), 10000n, 200n, 0n, zeroForOne ? 1n : 0n, amount, 256n, 0n].map(word).join("");
}
const evidenceHash = value => "0x" + crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");
function usdtObservation(observation, { feed, source, policy, anchor }) {
  if (!observation || Object.keys(observation).sort().join() !== "anchorHash,decimals,feed,round" || observation.feed !== feed || observation.anchorHash !== anchor.hash ||
      !ADDRESS.test(feed) || source !== "ethereum:chainlink:" + feed) throw Error("Pinned complete USDT/USD observation required");
  const p = V.config(policy), d = words(observation.decimals, 1)[0], r = words(observation.round, 5);
  if (d > 18n || r[0] === 0n || r[1] === 0n || r[1] >= 1n << 255n || r[2] === 0n || r[3] < r[2] || r[3] > BigInt(anchor.timestamp) || r[4] < r[0]) throw Error("Invalid USDT/USD oracle round");
  const observedAt = Number(r[3]) * 1000;
  if (!Number.isSafeInteger(observedAt)) throw Error("Invalid USDT/USD round timestamp");
  const usdAtoms = d <= 8n ? r[1] * 10n ** (8n - d) : r[1] / 10n ** (d - 8n);
  return { source, evidenceHash: evidenceHash({ kind: "OSP-MEMBERS-USDT-OBSERVATION-V1", feed, anchorHash: anchor.hash, decimals: observation.decimals, round: observation.round }), usdAtoms: String(usdAtoms), observedAt,
    validUntil: observedAt + p.maxUsdtAgeMs, observation: structuredClone(observation) };
}
class V4HistoryReader {
  constructor({ rpcUrl, mode, fetchImpl = fetch, clock = Date.now, timeoutMs = 8000, intervalMs = 0 }) {
    const url = new URL(rpcUrl), local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.username || url.password || url.hash || (url.protocol !== "https:" && !(mode === "isolated-rehearsal" && local && url.protocol === "http:"))) throw Error("HTTPS Ethereum RPC required");
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000) throw Error("Bounded RPC timeout required");
    Object.assign(this, { url: url.href, fetch: fetchImpl, clock, timeoutMs, intervalMs }); this.nextId = 0; this.tail=Promise.resolve(); this.nextStart=0;
  }
  rpc(method, params, signal) {
    const run=this.tail.then(async()=>{
      signal?.throwIfAborted();const wait=Math.max(0,this.nextStart-Date.now());
      if(wait)await new Promise((resolve,reject)=>{const stop=()=>{clearTimeout(timer);signal?.removeEventListener("abort",stop);reject(signal.reason);};const timer=setTimeout(()=>{signal?.removeEventListener("abort",stop);resolve();},wait);signal?.addEventListener("abort",stop,{once:true});});
      signal?.throwIfAborted();this.nextStart=Date.now()+this.intervalMs;return this.request(method,params,signal);
    });this.tail=run.catch(()=>{});return run;
  }
  async request(method, params, signal) {
    if (!["eth_chainId", "eth_getBlockByNumber", "eth_getBlockByHash", "eth_call", "eth_getCode"].includes(method)) throw Error("Read-only Ethereum method required");
    const deadline = signal ? AbortSignal.any([signal, AbortSignal.timeout(this.timeoutMs)]) : AbortSignal.timeout(this.timeoutMs);
    deadline.throwIfAborted(); const id = ++this.nextId;
    let response;
    try { response = await this.fetch(this.url, { method: "POST", redirect: "error", signal: deadline, headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id, method, params }) }); }
    catch (cause) { throw Object.assign(Error("Ethereum RPC unavailable"), { code: "PRICE_RPC_UNAVAILABLE", cause }); }
    if (!response.ok) throw Object.assign(Error("Ethereum RPC unavailable"), { code: "PRICE_RPC_UNAVAILABLE" });
    const chunks = []; let bytes = 0;
    for await (const part of response.body) { deadline.throwIfAborted(); bytes += part.length; if (bytes > 2097152) throw Error("Ethereum RPC response too large"); chunks.push(part); }
    const data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (data.jsonrpc !== "2.0" || data.id !== id || data.error || !Object.hasOwn(data, "result")) throw Error("Ethereum RPC rejected canonical history request");
    return data.result;
  }
  call(to, data, anchor, signal) {
    const hash = typeof anchor === "string" ? anchor : anchor?.hash;
    if (!HASH.test(hash)) throw Error("Canonical block hash required");
    if (typeof anchor !== "string" && (!Number.isSafeInteger(anchor.number) || anchor.number < 1)) throw Error("Canonical block height required");
    // Recent finalized heights work on public providers whose EIP-1898 quoter
    // simulations revert. The complete ancestry and final anchor are verified
    // before/after the window, and independent providers must match exactly.
    const block = typeof anchor === "string" ? { blockHash: hash, requireCanonical: true } : "0x" + anchor.number.toString(16);
    return this.rpc("eth_call", [{ to, data, gas: "0x989680" }, block], signal);
  }
  async market(anchor, signal) {
    const values = await Promise.all([this.call(CONTRACTS.view, SELECTOR.manager, anchor, signal), this.call(CONTRACTS.quoter, SELECTOR.manager, anchor, signal),
      this.call(MARKET.wrappedToken, SELECTOR.decimals, anchor, signal), this.call(MARKET.quoteToken, SELECTOR.decimals, anchor, signal)]);
    if (words(values[0], 1)[0] !== BigInt(CONTRACTS.manager) || words(values[1], 1)[0] !== BigInt(CONTRACTS.manager) || words(values[2], 1)[0] !== 8n || words(values[3], 1)[0] !== 6n) throw Error("v4 deployment or token decimals mismatch");
  }
  async observation(b, probeUsdtAtoms, signal, depthDirection) {
    const pool = MARKET.poolId.slice(2), [slot, liquidity] = await Promise.all([this.call(CONTRACTS.view, SELECTOR.slot + pool, b, signal), this.call(CONTRACTS.view, SELECTOR.liquidity + pool, b, signal)]);
    const state = words(slot, 4), active = words(liquidity, 1)[0];
    if (state[0] <= 0n || state[0] >= 1n << 160n || state[3] !== 10000n || active <= 0n || active >= 1n << 128n) throw Error("Unexpected v4 pool state");
    const spot = V.price(String(state[0])), sellInput = (BigInt(probeUsdtAtoms) * 100n * V.SCALE + spot - 1n) / spot;
    const [buy, sell] = await Promise.all([this.call(CONTRACTS.quoter, quoteData(false, probeUsdtAtoms), b, signal),
      depthDirection === "usdt-to-vkoin" ? null : this.call(CONTRACTS.quoter, quoteData(true, sellInput), b, signal)]);
    return { ...b, canonical: true, stateBlockHash: b.hash, depthBlockHash: b.hash, sqrtPriceX96: String(state[0]), liquidity: String(active),
      probeUsdtAtoms, buyVkoinAtoms: String(words(buy, 2)[0]),
      ...(sell === null ? {} : {sellVkoinAtoms: String(sellInput), sellUsdtAtoms: String(words(sell, 2)[0])}) };
  }
  async finalized(policy, signal) {
    const p = V.config(policy);
    if (await this.rpc("eth_chainId", [], signal) !== "0x1") throw Error("Ethereum mainnet history required");
    const end = block(await this.rpc("eth_getBlockByNumber", ["finalized", false], signal));
    if (end.timestamp * 1000 > this.clock() || this.clock() - end.timestamp * 1000 > p.maxPriceAgeMs) throw Error("Finalized Ethereum anchor is stale");
    return end;
  }
  async canonical(anchor, signal) {
    const current = block(await this.rpc("eth_getBlockByNumber", ["0x" + anchor.number.toString(16), false], signal));
    if (current.hash !== anchor.hash || current.timestamp !== anchor.timestamp) throw Error("Ethereum anchor reorganized");
  }
  async usdt({ feed, source, policy, anchor, signal }) {
    if (typeof feed !== "string" || !ADDRESS.test(feed) || source !== "ethereum:chainlink:" + feed) throw Error("Explicit reviewed USDT/USD feed required");
    const p = V.config(policy), [decimals, round] = await Promise.all([this.call(feed, SELECTOR.decimals, anchor, signal), this.call(feed, SELECTOR.round, anchor, signal)]);
    return usdtObservation({ feed, anchorHash: anchor.hash, decimals, round }, { feed, source, policy: p, anchor });
  }
}
module.exports = { V4HistoryReader, CONTRACTS, SELECTOR, quoteData, words, evidenceHash, usdtObservation };
