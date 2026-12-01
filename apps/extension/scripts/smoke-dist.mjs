// Boots the built service worker (dist/) under Node the way Chrome's MV3 CSP would run it:
// `Function()` and `eval` are disabled, the global scope looks like a worker (self, no window)
// and `chrome` is a small in-memory stub. Verifies module evaluation order (the no-eval protobuf
// runtime must install before any bundled dependency generates code), the bootstrap side effects
// (side panel bound to the action, alarms, badge) and the message router through the real bundle.
// Runs as the last step of `npm run build`; it needs dist/manifest.json.
import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
if (!existsSync(path.join(dist, "manifest.json"))) {
  console.error("dist/manifest.json not found: run `vite build` first");
  process.exit(1);
}
const manifest = JSON.parse(readFileSync(path.join(dist, "manifest.json"), "utf8"));
const release = JSON.parse(readFileSync(path.join(dist, "release.json"), "utf8"));
const deployment = JSON.parse(readFileSync(path.join(root, "../../deployments", `${release.network}.json`), "utf8"));
const failures = [];
const check = (condition, message) => {
  if (!condition) failures.push(message);
};

// ---- manifest gates (docs/client-ux-principles.md, extension journey)
check(manifest.manifest_version === 3, "manifest_version must be 3");
check(manifest.background?.type === "module" && typeof manifest.background?.service_worker === "string", "background must be a module service worker");
check(existsSync(path.join(dist, manifest.background.service_worker)), "service worker file missing from dist");
check(typeof manifest.side_panel?.default_path === "string" && existsSync(path.join(dist, manifest.side_panel.default_path)), "side panel page missing");
check(typeof manifest.options_page === "string" && existsSync(path.join(dist, manifest.options_page)), "options page missing");
check(manifest.content_scripts === undefined, "no static content_scripts allowed");
check(JSON.stringify(manifest.permissions) === JSON.stringify(["storage", "sidePanel", "scripting", "alarms", "activeTab"]), "unexpected permissions");
check(JSON.stringify(manifest.optional_host_permissions) === JSON.stringify(["https://www.facebook.com/*", "https://web.facebook.com/*", "https://x.com/*", "https://www.x.com/*"]), "unexpected optional_host_permissions");
check(manifest.host_permissions === undefined, "no host_permissions allowed (optional only)");
check(/script-src 'self'/.test(manifest.content_security_policy?.extension_pages ?? "") && !/\x27unsafe-eval\x27/.test(manifest.content_security_policy?.extension_pages ?? ""), "CSP must be script-src 'self' without unsafe-eval");
check(!existsSync(path.join(dist, "social")), "The embedded website must not be packaged");
check(existsSync(path.join(dist, "src/permissions/index.html")), "recording permission page missing");
check(existsSync(path.join(dist, "content/facebook.js")), "dist/content/facebook.js missing");
check(existsSync(path.join(dist, "content/x.js")), "dist/content/x.js missing");
const xScript = readFileSync(path.join(dist, "content/x.js"), "utf8");
check(!/^\s*(import|export)\s/m.test(xScript), "X content script must be a classic script");
const facebookScript = existsSync(path.join(dist, "content/facebook.js")) ? readFileSync(path.join(dist, "content/facebook.js"), "utf8") : "";
check(!/^\s*(import|export)\s/m.test(facebookScript), "content script must be a classic script (no import/export)");
check(facebookScript.includes("Also publish to Open Social Protocol"), "content script lost its label");
for (const file of Object.values(manifest.icons ?? {})) check(existsSync(path.join(dist, file)), `icon missing: ${file}`);

check(release.extensionVersion === manifest.version && release.bundledSocialClient === 0 && release.standaloneProtocolClient === 1, "extension release metadata mismatch");
const exposed = manifest.web_accessible_resources.flatMap(item => item.resources);
check(exposed.length === 1 && exposed[0] === "src/embed/index.html", "Only read-only embedded cards may be web-accessible");
check(manifest.content_security_policy.extension_pages.includes("'wasm-unsafe-eval'"), "Bundled encrypted messaging requires WASM");

// ---- a worker-like global scope with eval disabled
const calls = [];
const evt = () => ({ listeners: [], addListener(fn) { this.listeners.push(fn); }, removeListener() {}, hasListener: () => false });
const area = () => {
  const m = new Map();
  return {
    async get(k) {
      const out = {};
      for (const key of typeof k === "string" ? [k] : (k ?? [...m.keys()])) if (m.has(key)) out[key] = structuredClone(m.get(key));
      return out;
    },
    async set(items) {
      for (const [k, v] of Object.entries(items)) m.set(k, structuredClone(v));
    },
    async remove(k) {
      for (const key of typeof k === "string" ? [k] : k) m.delete(key);
    },
    async setAccessLevel(o) {
      calls.push(["setAccessLevel", o.accessLevel]);
    },
  };
};
const chrome = {
  runtime: { id: "smokeextensionid", onMessage: evt(), onInstalled: evt(), onStartup: evt(), getURL: (p) => `chrome-extension://smokeextensionid/${p}` },
  storage: { local: area(), session: area(), onChanged: evt() },
  alarms: { create: async (name, info) => calls.push(["alarm", name, info.periodInMinutes]), clear: async () => true, get: async () => undefined, onAlarm: evt() },
  sidePanel: { setPanelBehavior: async (b) => calls.push(["setPanelBehavior", b.openPanelOnActionClick === true]) },
  permissions: { getAll: async () => ({ origins: [], permissions: [] }), contains: async () => false, remove: async () => true, onAdded: evt(), onRemoved: evt() },
  scripting: { getRegisteredContentScripts: async () => [], registerContentScripts: async () => undefined, unregisterContentScripts: async () => undefined },
  action: { setBadgeText: async (d) => calls.push(["badge", d.text]), setBadgeBackgroundColor: async () => undefined },
  tabs: { query: async () => [] },
};
// Exercise the shipped provider too: unit-test providers replace getNextNonce,
// which would hide a broken packaged Koinos protobuf module during authorization.
// Every request is answered locally; this smoke check cannot reach a live chain.
const rpcCalls = [], transactions = [];
globalThis.fetch = async (_url, options) => {
  const request = JSON.parse(options?.body ?? "{}");
  const { method, params } = request;
  rpcCalls.push(method);
  let result;
  switch (method) {
    case "chain.get_chain_id": result = { chain_id: deployment.chainId }; break;
    case "chain.read_contract": result = { result: "", logs: [] }; break;
    case "chain.get_account_nonce": result = { nonce: "KAA=" }; break;
    case "chain.get_account_rc": result = { rc: "500000000" }; break;
    case "chain.submit_transaction":
      transactions.push(params.transaction);
      result = { receipt: { id: params.transaction.id, payer: params.transaction.header.payer, rc_limit: params.transaction.header.rc_limit, rc_used: "1", reverted: false, events: [], logs: [] } };
      break;
    default: throw Error(`Unexpected network request in packaged smoke check: ${method}`);
  }
  return { ok: true, status: 200, json: async () => ({ jsonrpc: "2.0", id: request.id, result }) };
};
globalThis.chrome = chrome;
globalThis.self = globalThis;
if ("window" in globalThis) delete globalThis.window;
const RealFunction = Function;
const forbidden = (what) =>
  function () {
    throw new EvalError(`${what} is not allowed under the MV3 CSP (script-src 'self')`);
  };
globalThis.Function = forbidden("Function()");
globalThis.Function.prototype = RealFunction.prototype;
globalThis.eval = forbidden("eval()");
process.on("unhandledRejection", (error) => {
  failures.push(`unhandled rejection in the service worker: ${error instanceof Error ? error.stack : String(error)}`);
});

try {
  await import(pathToFileURL(path.join(dist, manifest.background.service_worker)).href);
} catch (error) {
  failures.push(`service worker failed to load: ${error instanceof Error ? error.stack : String(error)}`);
}
await new Promise((resolve) => setTimeout(resolve, 250));

const listeners = chrome.runtime.onMessage.listeners;
check(listeners.length === 1, `expected one onMessage listener, got ${listeners.length}`);
check(calls.some((c) => c[0] === "setPanelBehavior" && c[1] === true), "action click must open the side panel (setPanelBehavior)");
check(calls.some((c) => c[0] === "alarm" && c[1] === "osp.autolock"), "auto-lock alarm not created");
check(calls.some((c) => c[0] === "alarm" && c[1] === "osp.sweep"), "sweep alarm not created");
check(calls.some((c) => c[0] === "setAccessLevel" && c[1] === "TRUSTED_CONTEXTS"), "session storage must be trusted-contexts only");

if (listeners.length === 1) {
  const send = (message, sender) =>
    new Promise((resolve) => {
      const r = listeners[0](message, sender, resolve);
      if (r !== true) resolve(r);
    });
  const page = { id: chrome.runtime.id, origin: `chrome-extension://${chrome.runtime.id}`, url: `chrome-extension://${chrome.runtime.id}/src/sidepanel/index.html` };
  const status = await send({ type: "vault.status" }, page);
  check(status?.ok === true && status.result?.status === "empty", `vault.status: ${JSON.stringify(status)}`);
  check(status?.ok === true && typeof status.result?.network?.deployed === "boolean", "vault.status must report the deployment state");
  const settings = await send({ type: "settings.get" }, page);
  check(settings?.ok === true && Boolean(settings.result?.resolved?.indexerUrl), "release has no default indexer");
  check(settings?.ok === true && settings.result?.resolved?.sponsorUrls?.length > 0, "release has no default sponsor for browser authorization");
  // Upgrades preserve empty saved overrides; these must also inherit the release defaults.
  await chrome.storage.local.set({ "osp.settings": { ...settings.result?.settings, indexerUrl: "", sponsorUrls: [] } });
  const restored = await send({ type: "settings.get" }, page);
  check(restored?.result?.resolved?.indexerUrl === settings.result?.resolved?.indexerUrl, "saved empty indexer override lost its default");
  check(JSON.stringify(restored?.result?.resolved?.sponsorUrls) === JSON.stringify(settings.result?.resolved?.sponsorUrls), "saved empty sponsor override lost its defaults");
  const wrongSender = await send({ type: "vault.status" }, { ...page, id: "someone-else" });
  check(wrongSender?.ok === false && wrongSender.error?.code === "forbidden", `wrong sender must be refused: ${JSON.stringify(wrongSender)}`);
  const unknown = await send({ type: "nope" }, page);
  check(unknown?.ok === false && unknown.error?.code === "unknown_type", `unknown type must be refused: ${JSON.stringify(unknown)}`);
  const content = { id: chrome.runtime.id, origin: "https://www.facebook.com", url: "https://www.facebook.com/", frameId: 0, tab: { id: 3 } };
  const notGranted = await send({ type: "feed.request", payload: {} }, content);
  check(notGranted?.ok === false && notGranted.error?.code === "forbidden", `content script from a non-granted origin must be refused: ${JSON.stringify(notGranted)}`);
  const privileged = await send({ type: "vault.status" }, content);
  check(privileged?.ok === false && privileged.error?.code === "forbidden", "content scripts must not reach privileged types");
  const oversize = await send({ type: "vault.status", payload: { blob: "x".repeat(1024 * 1024) } }, page);
  check(oversize?.ok === false && oversize.error?.code === "too_large", "oversize messages must be refused");
  // vault + orchestrator through the bundle (scrypt, XChaCha20-Poly1305, idempotency keys): no code generation anywhere
  const created = await send({ type: "vault.create", payload: { passphrase: "correct horse battery" } }, page);
  check(created?.ok === true && typeof created.result?.account === "string", `vault.create: ${JSON.stringify(created)}`);
  const exported = await send({ type: "vault.export", payload: { passphrase: "correct horse battery" } }, page);
  check(exported?.ok === true && typeof exported.result?.identity === "string", "vault.export before reconnect");
  const draft = await send({ type: "crosspost.create", payload: { text: "smoke", audience: 0, adapter: "sidepanel" } }, page);
  check(draft?.ok === true && draft.result?.record?.state === "draft", `crosspost.create: ${JSON.stringify(draft)}`);
  const locked = await send({ type: "vault.lock" }, page);
  check(locked?.ok === true, "vault.lock");
  const after = await send({ type: "vault.status" }, page);
  check(after?.ok === true && after.result?.status === "locked", `vault should be locked: ${JSON.stringify(after)}`);
  const reconnected = await send({ type: "vault.reconnect", payload: { identity: exported?.result?.identity, passphrase: "new connection passphrase" } }, page);
  check(reconnected?.ok === true && reconnected.result?.account === created.result?.account, "reconnect preserves the account");
  check(transactions.length === 0, "reconnect must not broadcast an authorization");
  await send({ type: "settings.update", payload: { patch: { payment: "self-only" } } }, page);
  const authorized = await send({ type: "device.authorize", payload: { passphrase: "new connection passphrase", keepOwnerSeed: false } }, page);
  check(authorized?.ok === true && authorized.result?.mode === "device", `packaged device authorization: ${JSON.stringify(authorized)}`);
  check(rpcCalls.includes("chain.get_account_nonce"), "authorization must decode and encode a nonce through the shipped provider");
  check(transactions.length === 1 && transactions[0]?.signatures?.length === 1, "authorization must sign exactly one fixture transaction");
  await send({ type: "vault.lock" }, page);
  const reopened = await send({ type: "vault.unlock", payload: { passphrase: "new connection passphrase" } }, page);
  check(reopened?.ok === true && reopened.result?.account === created.result?.account, "new connection passphrase unlocks the device vault after authorization");
}

if (failures.length > 0) {
  console.error("dist smoke test FAILED:");
  for (const failure of failures) console.error(` - ${failure}`);
  process.exit(1);
}
console.log(`dist smoke test passed (${manifest.name} ${manifest.version}: worker booted with eval disabled, side panel bound to the action, router enforces sender/origin/type/size)`);
// A separate process prevents the worker's initialized protobuf runtime from masking page bugs.
const pages = spawnSync(process.execPath, ["--experimental-vm-modules", path.join(root, "scripts/smoke-pages.mjs")], { stdio: "inherit" });
if (pages.status !== 0) process.exit(pages.status ?? 1);
const facebook = spawnSync(process.execPath, [path.join(root, "scripts/smoke-facebook.mjs")], { stdio: "inherit" });
if (facebook.status !== 0) process.exit(facebook.status ?? 1);
const social = spawnSync(process.execPath, ["--experimental-vm-modules", path.join(root, "scripts/smoke-client.mjs")], { stdio: "inherit" });
if (social.status !== 0) process.exit(social.status ?? 1);
process.exit(0);
