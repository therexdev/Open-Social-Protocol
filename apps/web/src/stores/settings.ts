/**
 * Settings: network, endpoints (RPC / indexer / sponsors), payment preference and auto-lock.
 * Persisted in localStorage (no secrets). Empty overrides mean "use the build defaults".
 */
import { create, type StoreApi, type UseBoundStore } from "zustand";
import type { Deployment } from "@osp/sdk";
import { DEPLOYMENTS, DEPLOYMENT_REGISTRY, ENV, parseList, presetRpc, type EnvDefaults } from "../config";
import { safeLocalStorage, type StringStorage } from "../util/webStorage";

import {appearanceColor,type AppearanceColor} from "../theme/palettes";
import {SETTINGS_KEY} from "./settingsKey";
export {SETTINGS_KEY} from "./settingsKey";

export type PostActionHand = "right" | "left";

export type PaymentPreference = "sponsor-then-self" | "self-only" | "sponsor-only";

/** Device preferences are independent of accounts and shared group settings. */
export interface Settings {
  appearanceColor?: AppearanceColor;
  /** Desktop navigation width, saved on this device. */
  sidebarCollapsed?: boolean;
  network: string;
  /** Empty: use the deployment / preset RPC list. */
  rpcUrls: string[];
  /** Empty: use VITE_OSP_INDEXER_URL, then the deployment's first indexer. */
  indexerUrl: string;
  /** Empty: use VITE_OSP_SPONSOR_URL, then the deployment's sponsors. */
  sponsorUrls: string[];
  /** Replaceable IPFS adapter; empty uses the first sponsor's /v1/media endpoint. */
  mediaUploadUrl?: string;
  ipfsGateways?: string[];
  payment: PaymentPreference;
  autoLockMinutes: number;
  /** Hand used for post gestures on this device. */
  postActionHand?: PostActionHand;
  /** Vibration duration on this device: 0 disables app feedback, 1–3 increases it. */
  hapticStrength?: number;
  /** Everyone-audience posts from accounts you muted (client only). */
  muted: string[];
  /** Preferences scoped to network + account; importing an identity never enables spending. */
  tipping?: Record<string, import("@osp/sdk").TippingPreferences>;
}

export interface SettingsState extends Settings {
  update(patch: Partial<Settings>): void;
  reset(): void;
  syncFromStorage(): void;
}

export function defaultSettings(env: EnvDefaults = ENV): Settings {
  return {
    appearanceColor: "green",
    sidebarCollapsed: false,
    network: env.network,
    rpcUrls: [],
    indexerUrl: "",
    sponsorUrls: [],
    mediaUploadUrl: "",
    ipfsGateways: [],
    payment: "sponsor-then-self",
    autoLockMinutes: 15,
    postActionHand: "right",
    hapticStrength: 3,
    muted: [],
  };
}

function sanitize(raw: unknown, defaults: Settings): Settings {
  if (!raw || typeof raw !== "object") return defaults;
  const r = raw as Record<string, unknown>;
  const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.length > 0) : []);
  const payment = r.payment;
  const validPayment = payment === "sponsor-then-self" || payment === "self-only" || payment === "sponsor-only" ? payment : defaults.payment;
  const autoLock = typeof r.autoLockMinutes === "number" && Number.isFinite(r.autoLockMinutes) && r.autoLockMinutes >= 0 ? r.autoLockMinutes : defaults.autoLockMinutes;
  return {
    appearanceColor: appearanceColor(r.appearanceColor),
    sidebarCollapsed: r.sidebarCollapsed === true,
    network: typeof r.network === "string" && r.network.length > 0 ? r.network : defaults.network,
    rpcUrls: strings(r.rpcUrls),
    indexerUrl: typeof r.indexerUrl === "string" ? r.indexerUrl : "",
    sponsorUrls: strings(r.sponsorUrls),
    mediaUploadUrl: typeof r.mediaUploadUrl === "string" ? r.mediaUploadUrl : "",
    ipfsGateways: strings(r.ipfsGateways),
    payment: validPayment,
    autoLockMinutes: autoLock,
    postActionHand: r.postActionHand === "left" ? "left" : "right",
    hapticStrength: Number.isInteger(r.hapticStrength) && Number(r.hapticStrength) >= 0 && Number(r.hapticStrength) <= 3 ? Number(r.hapticStrength) : 3,
    muted: strings(r.muted),
    tipping: r.tipping && typeof r.tipping === "object" && !Array.isArray(r.tipping) ? r.tipping as Record<string, import("@osp/sdk").TippingPreferences> : {},
  };
}

export interface SettingsStoreOptions {
  storage?: StringStorage;
  env?: EnvDefaults;
}

export type SettingsStore = UseBoundStore<StoreApi<SettingsState>>;

export function createSettingsStore(options: SettingsStoreOptions = {}): SettingsStore {
  const storage = options.storage ?? safeLocalStorage();
  const defaults = defaultSettings(options.env ?? ENV);
  const load = (): Settings => {
    try {
      const text = storage.getItem(SETTINGS_KEY);
      return text ? sanitize(JSON.parse(text), defaults) : defaults;
    } catch {
      return defaults;
    }
  };
  const persist = (settings: Settings) => {
    try {
      storage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // storage unavailable: settings live for the session only
    }
  };
  const pick = (state: SettingsState): Settings => ({
    appearanceColor: state.appearanceColor ?? "green",
    sidebarCollapsed: state.sidebarCollapsed ?? false,
    network: state.network,
    rpcUrls: state.rpcUrls,
    indexerUrl: state.indexerUrl,
    sponsorUrls: state.sponsorUrls,
    mediaUploadUrl: state.mediaUploadUrl,
    ipfsGateways: state.ipfsGateways,
    payment: state.payment,
    autoLockMinutes: state.autoLockMinutes,
    postActionHand: state.postActionHand ?? "right",
    hapticStrength: state.hapticStrength ?? 3,
    muted: state.muted,
    tipping: state.tipping,
  });
  return create<SettingsState>()((set, get) => ({
    ...load(),
    syncFromStorage() { set(load()); },
    update(patch) {
      set(patch);
      persist(pick(get()));
    },
    reset() {
      set(defaults);
      persist(defaults);
    },
  }));
}

export const useSettings: SettingsStore = createSettingsStore();

/** A setting changed in another tab must also reach the tab doing the upload. */
export function startSettingsSync(store: SettingsStore): () => void {
  const sync = (event: StorageEvent) => {
    if (event.key === SETTINGS_KEY || event.key === null) store.getState().syncFromStorage();
  };
  window.addEventListener("storage", sync);
  return () => window.removeEventListener("storage", sync);
}

/** Everything the data layer needs, after applying overrides and defaults. */
export interface ResolvedSettings {
  network: string;
  deployment?: Deployment;
  deployed: boolean;
  /** Why the network is not deployed (manifest missing or invalid). */
  deploymentMessage?: string;
  chainId?: string;
  rpcUrls: string[];
  indexerUrl: string;
  sponsorUrls: string[];
  payment: PaymentPreference;
  mediaUploadUrl?: string;
}

export interface ResolveOptions {
  deployments?: Record<string, Deployment>;
  deploymentErrors?: Record<string, string>;
  env?: EnvDefaults;
}

export function resolveSettings(settings: Settings, options: ResolveOptions = {}): ResolvedSettings {
  const deployments = options.deployments ?? DEPLOYMENTS;
  const errors = options.deploymentErrors ?? DEPLOYMENT_REGISTRY.errors;
  const env = options.env ?? ENV;
  const deployment = deployments[settings.network];
  // Upgrade the former single mainnet default; retain custom endpoint lists.
  const storedRpc=settings.rpcUrls.map(value=>value.replace(/\/+$/,""));
  // Migrate only previously shipped defaults; preserve operator/user overrides.
  const legacyMainnet = settings.network === "mainnet" && ((storedRpc.length === 1 && ["https://api.koinos.io","https://api.koinosai.com"].includes(storedRpc[0]!)) || JSON.stringify(storedRpc)===JSON.stringify(["https://api.koinosai.com","https://api.koinos.io","https://api.koinosblocks.com"]));
  const rpcUrls = legacyMainnet ? presetRpc(settings.network, deployments) : settings.rpcUrls.length > 0 ? settings.rpcUrls : env.rpcUrls.length > 0 ? env.rpcUrls : presetRpc(settings.network, deployments);
  const indexerUrl = (settings.indexerUrl || env.indexerUrl || deployment?.indexers?.[0] || "").replace(/\/+$/, "");
  const sponsorUrls = settings.sponsorUrls.length > 0 ? settings.sponsorUrls : env.sponsorUrls.length > 0 ? env.sponsorUrls : (deployment?.sponsors ?? []);
  const deploymentMessage = deployment
    ? undefined
    : errors[settings.network]
      ? `deployments/${settings.network}.json is invalid: ${errors[settings.network]}`
      : `Protocol contracts are not deployed on ${settings.network} yet`;
  return {
    network: settings.network,
    ...(deployment && { deployment, chainId: deployment.chainId }),
    deployed: deployment !== undefined,
    ...(deploymentMessage && { deploymentMessage }),
    rpcUrls,
    indexerUrl,
    sponsorUrls,
    ...(settings.mediaUploadUrl && { mediaUploadUrl: settings.mediaUploadUrl }),
    payment: settings.payment,
  };
}

export { parseList };
