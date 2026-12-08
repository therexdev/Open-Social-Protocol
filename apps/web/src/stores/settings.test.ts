import { describe, expect, it } from "vitest";
import { createSettingsStore, resolveSettings, SETTINGS_KEY, startSettingsSync } from "./settings";
import { buildDeploymentRegistry } from "../config";
import { memoryStringStorage } from "../util/webStorage";
import { fixtureDeployment } from "../testing/fixtures";

const env = { network: "harbinger", rpcUrls: [], indexerUrl: "", sponsorUrls: [] };

describe("settings store", () => {
  it('persists the collapsed desktop sidebar and ignores malformed saved values',()=>{
    const storage=memoryStringStorage(),store=createSettingsStore({storage,env});
    expect(store.getState().sidebarCollapsed).toBe(false);store.getState().update({sidebarCollapsed:true});
    expect(createSettingsStore({storage,env}).getState().sidebarCollapsed).toBe(true);
    storage.setItem(SETTINGS_KEY,JSON.stringify({sidebarCollapsed:'false'}));expect(createSettingsStore({storage,env}).getState().sidebarCollapsed).toBe(false);
    store.getState().reset();expect(store.getState().sidebarCollapsed).toBe(false);
  });
  it("persists overrides to storage and restores them", () => {
    const storage = memoryStringStorage();
    const store = createSettingsStore({ storage, env });
    expect(store.getState().network).toBe("harbinger");
    store.getState().update({ indexerUrl: "https://indexer.example.org/", sponsorUrls: ["https://sponsor.example.org"], payment: "self-only" });
    const raw = storage.getItem(SETTINGS_KEY);
    expect(raw).toBeTruthy();
    expect(JSON.parse(raw!)).toMatchObject({ indexerUrl: "https://indexer.example.org/", payment: "self-only" });
    const restored = createSettingsStore({ storage, env });
    expect(restored.getState().sponsorUrls).toEqual(["https://sponsor.example.org"]);
    expect(restored.getState().payment).toBe("self-only");
    restored.getState().reset();
    expect(restored.getState().indexerUrl).toBe("");
    expect(JSON.parse(storage.getItem(SETTINGS_KEY)!).indexerUrl).toBe("");
  });

  it("ignores corrupted storage", () => {
    const storage = memoryStringStorage();
    storage.setItem(SETTINGS_KEY, "{not json");
    const store = createSettingsStore({ storage, env });
    expect(store.getState().network).toBe("harbinger");
    storage.setItem(SETTINGS_KEY, JSON.stringify({ network: 5, payment: "bogus", rpcUrls: "x" }));
    const again = createSettingsStore({ storage, env });
    expect(again.getState().network).toBe("harbinger");
    expect(again.getState().payment).toBe("sponsor-then-self");
    expect(again.getState().rpcUrls).toEqual([]);
  });

  it("reports the not-deployed state when no manifest exists for the network", () => {
    const store = createSettingsStore({ storage: memoryStringStorage(), env });
    const resolved = resolveSettings(store.getState(), { deployments: {}, deploymentErrors: {}, env });
    expect(resolved.deployed).toBe(false);
    expect(resolved.deployment).toBeUndefined();
    expect(resolved.deploymentMessage).toContain("not deployed on harbinger");
    expect(resolved.rpcUrls).toEqual(["https://testnet.koinosfoundation.org/jsonrpc"]);
    expect(resolved.indexerUrl).toBe("");
  });

  it("selects the deployment for the network and applies defaults and overrides", () => {
    const deployment = { ...fixtureDeployment("harbinger"), indexers: ["https://indexer.test/"], sponsors: ["https://sponsor.test"] };
    const store = createSettingsStore({ storage: memoryStringStorage(), env });
    const defaults = resolveSettings(store.getState(), { deployments: { harbinger: deployment }, env });
    expect(defaults.deployed).toBe(true);
    expect(defaults.chainId).toBe(deployment.chainId);
    expect(defaults.rpcUrls).toEqual(deployment.rpc);
    expect(defaults.indexerUrl).toBe("https://indexer.test");
    expect(defaults.sponsorUrls).toEqual(["https://sponsor.test"]);
    store.getState().update({ rpcUrls: ["https://my-node.test"], indexerUrl: "https://my-indexer.test", sponsorUrls: [] });
    const withEnv = resolveSettings(store.getState(), { deployments: { harbinger: deployment }, env: { ...env, sponsorUrls: ["https://env-sponsor.test"] } });
    expect(withEnv.rpcUrls).toEqual(["https://my-node.test"]);
    expect(withEnv.indexerUrl).toBe("https://my-indexer.test");
    expect(withEnv.sponsorUrls).toEqual(["https://env-sponsor.test"]);
    store.getState().update({ network: "localnet" });
    const other = resolveSettings(store.getState(), { deployments: { harbinger: deployment }, env });
    expect(other.deployed).toBe(false);
    expect(other.deploymentMessage).toContain("localnet");
  });

  it("builds the registry from glob results and reports invalid manifests", () => {
    const registry = buildDeploymentRegistry({
      "../../../deployments/harbinger.json": fixtureDeployment("harbinger"),
      "../../../deployments/broken.json": { network: "broken" },
    });
    expect(Object.keys(registry.deployments)).toEqual(["harbinger"]);
    expect(registry.errors.broken).toContain("chainId");
    const resolved = resolveSettings({ ...createSettingsStore({ storage: memoryStringStorage(), env }).getState(), network: "broken" }, { deployments: registry.deployments, deploymentErrors: registry.errors, env });
    expect(resolved.deployed).toBe(false);
    expect(resolved.deploymentMessage).toContain("invalid");
  });
});

it("ships usable Harbinger services without build-time variables, including saved empty overrides", () => {
  const storage = memoryStringStorage();
  storage.setItem(SETTINGS_KEY, JSON.stringify({ network: "harbinger", indexerUrl: "", sponsorUrls: [], rpcUrls: [] }));
  const store = createSettingsStore({ storage, env });
  const resolved = resolveSettings(store.getState(), { env });
  expect(resolved.deployed).toBe(true);
  expect(resolved.indexerUrl).toBe("https://social-api.usekoinos.com");
  expect(resolved.sponsorUrls).toEqual(["https://social-sponsor.usekoinos.com"]);
  store.getState().update({ network: "mainnet" });
  const mainnet = resolveSettings(store.getState(), { env });
  expect(mainnet.indexerUrl).not.toBe("https://social-api.usekoinos.com");
  expect(mainnet.sponsorUrls).not.toContain("https://social-sponsor.usekoinos.com");
});

it("syncs auto-lock 0 from another tab and preserves it on reload", () => {
  const storage = memoryStringStorage();
  const first = createSettingsStore({ storage, env });
  const second = createSettingsStore({ storage, env });
  const stop = startSettingsSync(second);
  try {
    first.getState().update({ autoLockMinutes: 0 });
    window.dispatchEvent(new StorageEvent("storage", { key: SETTINGS_KEY }));
    expect(second.getState().autoLockMinutes).toBe(0);
    expect(createSettingsStore({ storage, env }).getState().autoLockMinutes).toBe(0);
  } finally { stop(); }
});

it('upgrades old mainnet defaults to independent public RPCs and preserves custom lists',()=>{
  const store=createSettingsStore({storage:memoryStringStorage(),env});store.getState().update({network:'mainnet',rpcUrls:['https://api.koinos.io/']});
  const result=resolveSettings(store.getState(),{env});expect(result.rpcUrls).toEqual(['https://api.koinos.io','https://api.koinosblocks.com']);
  store.getState().update({rpcUrls:['https://custom-node.test','https://backup.test']});
  expect(resolveSettings(store.getState(),{env}).rpcUrls).toEqual(['https://custom-node.test','https://backup.test']);
});

it("defaults older devices to the right hand and preserves a left-hand choice across reloads and endpoint edits", () => {
  const storage = memoryStringStorage();
  storage.setItem(SETTINGS_KEY, JSON.stringify({ network: "mainnet" }));
  const store = createSettingsStore({ storage, env });
  expect(store.getState().postActionHand).toBe("right");
  store.getState().update({ postActionHand: "left" });
  const restored = createSettingsStore({ storage, env });
  expect(restored.getState().postActionHand).toBe("left");
  restored.getState().update({ indexerUrl: "https://indexer.example.org" });
  expect(createSettingsStore({ storage, env }).getState().postActionHand).toBe("left");
  restored.getState().reset();
  expect(createSettingsStore({ storage, env }).getState().postActionHand).toBe("right");
});

it('migrates the previously shipped KAI RPC preset without changing a custom node list',()=>{
 const store=createSettingsStore({storage:memoryStringStorage(),env});
 for(const rpcUrls of [['https://api.koinosai.com/'],['https://api.koinosai.com/','https://api.koinos.io','https://api.koinosblocks.com']]){
  store.getState().update({network:'mainnet',rpcUrls});expect(resolveSettings(store.getState(),{env}).rpcUrls).toEqual(['https://api.koinos.io','https://api.koinosblocks.com']);
 }
 store.getState().update({rpcUrls:['https://my-node.example']});expect(resolveSettings(store.getState(),{env}).rpcUrls).toEqual(['https://my-node.example']);
});
