/**
 * The vault: the identity seed encrypted under a passphrase (SDK lockVault, scrypt +
 * XChaCha20-Poly1305) in IndexedDB; unlocked secrets live only in this in-memory store and
 * are dropped on lock / auto-lock. Optional trusted-device access stores an encrypted
 * identity with a non-exportable browser key. Nothing secret touches localStorage.
 */
import { create, type StoreApi, type UseBoundStore } from "zustand";
import {
  VaultError,
  exportIdentity,
  identityFromSeed,
  importIdentity,
  lockVault,
  newIdentitySeed,
  toHex,
  unlockVault,
  type Identity,
  type OperationJson,
  type VaultBlob,
  type VaultKdfParams,
} from "@osp/sdk";
import { KeyStore, type KeyCache } from "../api/keystore";
import { EncryptedStore, deriveAesKey } from "./encryptedStore";
import { type PasskeyAdapter, type PasskeyRecord, unsupportedPasskey, webauthnPasskey } from "./passkey";
import { defaultStorage, type KeyValueStorage } from "./storage";

import { browserRememberPointer, makeRemembered, readRemembered, rememberedKey, REMEMBER_POINTER, type RememberPointer } from "./rememberDevice";

export const UPLOAD_KEEPALIVE_MS = 5 * 60_000;
export interface UnlockLease { renew(): void; release(): void }

export type VaultStatus = "loading" | "empty" | "locked" | "unlocked";
export type LockReason = "manual" | "inactivity" | "expired" | "device-removed" | "reopened";

/** What is persisted (no plaintext secrets). */
export interface VaultRecord {
  version: 1;
  account: string;
  blob: VaultBlob;
  /** Passkey unlock: a second copy of the vault locked under a random secret wrapped by the PRF output. */
  passkey?: PasskeyRecord & { blob: VaultBlob };
  createdAt: number;
}

export interface DraftRecord {
  quote?: { postId: string; version: string };
  replyGuard?: { parentHash: string; friendsEpoch?: number };
  selectedAccounts?: string[];
  collectionId?: string;
  galleryOnly?: boolean;
  poll?: import("@osp/sdk").PollDefinition;
  id: string;
  account: string;
  text: string;
  audience: number;
  mediaUrls: string[];
  /** Attachment metadata is encrypted with the draft, so reload/retry preserves it. */
  media?: Array<{ videoPoster?: import("../features/composer/publish").MediaAttachment["videoPoster"]; archiveBytes?: string; durationMs?: number; gzipOriginalSize?: number; url: string; mime: string; size: number; contentHash: string; altText?: string; encryption?: { key: string; nonce: string } }>;
  scope?: string;
  publication?: { audienceId?: string; postId: string; contentHash: string; epoch: number; epochKey?: string; recipients: string[]; txId?: string; operations?: OperationJson[] };
  replyTo?: string;
  edit?: { postId: string; previousVersion: string; versionNumber: number };
  createdAt: number;
  updatedAt: number;
  /** hex attempt id; the idempotency key derives from it. */
  attemptId: string;
  /** `submitting`: persisted before signing; a reload mid-submit leaves it for reconciliation. */
  state: "draft" | "queued" | "submitting" | "published" | "failed" | "unknown";
  lastError?: string;
  /** Only unsent, explicitly rejected attempts may be retried automatically. */
  retryAt?: number;
}

export interface DraftsFile {
  drafts: DraftRecord[];
}

/** Everything that exists only while unlocked. */
export interface Session {
  identity: Identity;
  keys: KeyStore;
  drafts: EncryptedStore<DraftsFile>;
}

export interface VaultState {
  status: VaultStatus;
  lockReason?: LockReason;
  account?: string;
  session?: Session;
  passkeyEnrolled: boolean;
  passkeyAvailable: boolean;
  lastActivity: number;
  autoLockMs: number;
  rememberedUntil?: number;
  rememberAvailable: boolean;
  rememberDevice(): Promise<void>;
  forgetRememberedDevice(): void;
  /** A bounded hold, renewed by actual upload progress, never by a timer. */
  keepUnlocked(): UnlockLease;
  error?: string;
  init(): Promise<void>;
  create(passphrase: string): Promise<Identity>;
  importFromFile(json: string, passphrase: string): Promise<Identity>;
  unlock(passphrase: string, remember?: boolean): Promise<Identity>;
  unlockWithPasskey(remember?: boolean): Promise<Identity>;
  enrollPasskey(passphrase: string): Promise<void>;
  removePasskey(): Promise<void>;
  changePassphrase(current: string, next: string): Promise<void>;
  lock(reason?: LockReason): void;
  touch(): void;
  /** Locks when idle for longer than `autoLockMs`; returns true when it locked. */
  checkAutoLock(now?: number): boolean;
  setAutoLockMs(ms: number): void;
  exportFile(): string;
  destroy(): Promise<void>;
}

export const VAULT_KEY = "osp.web.vault";

export interface VaultStoreOptions {
  storage?: KeyValueStorage;
  /** Weaker scrypt parameters for tests. */
  kdf?: Partial<Omit<VaultKdfParams, "name">>;
  passkey?: PasskeyAdapter;
  now?: () => number;
  autoLockMs?: number;
  rememberPointer?: RememberPointer;
}

export type VaultStore = UseBoundStore<StoreApi<VaultState>>;

export function createVaultStore(options: VaultStoreOptions = {}): VaultStore {
  const storage = options.storage ?? defaultStorage();
  const passkey = options.passkey ?? (typeof navigator !== "undefined" && "credentials" in navigator ? webauthnPasskey : unsupportedPasskey);
  const now = options.now ?? (() => Date.now());
  const lockOptions = options.kdf ? { kdf: options.kdf } : {};

  const pointer = options.rememberPointer ?? browserRememberPointer();
  let generation = 0;
  let rememberedId: string | undefined;
  const holds = new Map<symbol, number>();
  const readRecord = () => storage.get<VaultRecord>(VAULT_KEY);

  async function openSession(identity: Identity): Promise<Session> {
    const keyCrypto = await deriveAesKey(identity.seed, "keystore");
    const draftCrypto = await deriveAesKey(identity.seed, "drafts");
    const keys = new KeyStore(new EncryptedStore<KeyCache>(storage, `osp.web.keys.${identity.account}`, keyCrypto));
    await keys.init();
    const drafts = new EncryptedStore<DraftsFile>(storage, `osp.web.drafts.${identity.account}`, draftCrypto);
    return { identity, keys, drafts };
  }

  return create<VaultState>()((set, get) => {
    const saveRemembered = async (identity: Identity, ticket: number) => {
      const session = get().session;
      if (!pointer) throw new VaultError("Unlock your account in a browser that supports remembered sign-in.");
      const prior = pointer.get();
      const record = await readRecord();
      if (!record || record.account !== identity.account) throw new VaultError("The saved account changed. Unlock again.");
      const saved = await makeRemembered(identity, record.blob, now());
      await storage.set(rememberedKey(saved.id), saved.record);
      try {
        // Check the stored key can really decrypt after its IndexedDB round-trip.
        const verified = await readRemembered(storage, saved.id, record.account, record.blob, now());
        const current = await readRecord();
        if (!verified || ticket !== generation || get().session !== session || pointer.get() !== prior ||
            JSON.stringify(current?.blob) !== JSON.stringify(record.blob)) throw new VaultError("Remembered sign-in was cancelled. Please try again.");
        pointer.set(saved.id);
        rememberedId = saved.id;
      } catch (error) {
        await storage.del(rememberedKey(saved.id)).catch(() => {});
        throw error;
      }
      if (prior) void storage.del(rememberedKey(prior)).catch(() => {});
      return saved.expiresAt;
    };

    // Every asynchronous unlock is invalidated by an explicit lock/removal.
    const enter = async (identity: Identity, ticket = generation, remember = false): Promise<Identity> => {
      const session = await openSession(identity);
      if (ticket !== generation) throw new VaultError("Unlock was cancelled. Please unlock again.");
      const rememberedUntil = remember ? await saveRemembered(identity, ticket) : undefined;
      if (ticket !== generation) throw new VaultError("Unlock was cancelled. Please unlock again.");
      set({ rememberedUntil, lockReason: undefined, status: "unlocked", account: identity.account, session, lastActivity: now(), error: undefined });
      return identity;
    };

    return {
      status: "loading",
      passkeyEnrolled: false,
      passkeyAvailable: false,
      rememberAvailable: !!pointer,
      lastActivity: now(),
      autoLockMs: options.autoLockMs ?? 15 * 60_000,

      async init() {
        const ticket = generation;
        try {
          const record = await readRecord();
          const passkeyAvailable = await passkey.supported();
          if (ticket !== generation) return;
          if (record && record.version === 1) {
            set({ status: "locked", lockReason: "reopened", account: record.account, passkeyEnrolled: record.passkey !== undefined, passkeyAvailable, session: undefined });
            let id: string | undefined;
            try {
              id = pointer?.get();
              if (id) {
                const saved = await readRemembered(storage, id, record.account, record.blob, now());
                if (ticket !== generation) return;
                if (saved && pointer?.get() === id) {
                  const session = await openSession(identityFromSeed(saved.identity.seed, saved.identity.keyVersion));
                  if (ticket !== generation || pointer?.get() !== id || now() >= saved.expiresAt) return;
                  rememberedId = id;
                  set({ status: "unlocked", lockReason: undefined, session, rememberedUntil: saved.expiresAt, lastActivity: now(), error: undefined });
                  return;
                }
              }
            } catch { /* Corrupt or unsupported saved sessions fall back to the passphrase. */ }
            if (id && ticket === generation) {
              try { if (pointer?.get() === id) pointer.clear(); } catch { /* inaccessible storage */ }
              void storage.del(rememberedKey(id)).catch(() => {});
            }
          } else {
            set({ status: "empty", account: undefined, passkeyEnrolled: false, passkeyAvailable, session: undefined });
          }
        } catch (error) {
          set({ status: "empty", error: error instanceof Error ? error.message : String(error) });
        }
      },

      async create(passphrase) {
        get().forgetRememberedDevice();
        const ticket = ++generation;
        holds.clear();
        if (passphrase.length < 8) throw new VaultError("Choose a passphrase of at least 8 characters.");
        const seed = newIdentitySeed();
        const identity = identityFromSeed(seed, 1);
        const blob = await lockVault({ seed, keyVersion: 1, account: identity.account }, passphrase, lockOptions);
        const record: VaultRecord = { version: 1, account: identity.account, blob, createdAt: now() };
        await storage.set(VAULT_KEY, record);
        set({ passkeyEnrolled: false });
        return enter(identity, ticket);
      },

      async importFromFile(json, passphrase) {
        get().forgetRememberedDevice();
        const ticket = ++generation;
        holds.clear();
        if (passphrase.length < 8) throw new VaultError("Choose a passphrase of at least 8 characters.");
        const imported = importIdentity(json);
        const identity = identityFromSeed(imported.seed, imported.keyVersion);
        const blob = await lockVault({ seed: imported.seed, keyVersion: imported.keyVersion, account: identity.account }, passphrase, lockOptions);
        const record: VaultRecord = { version: 1, account: identity.account, blob, createdAt: now() };
        await storage.set(VAULT_KEY, record);
        set({ passkeyEnrolled: false });
        return enter(identity, ticket);
      },

      async unlock(passphrase, remember = false) {
        const ticket = generation;
        const record = await readRecord();
        if (!record) throw new VaultError("There is no account on this device yet.");
        const secrets = await unlockVault(record.blob, passphrase);
        return enter(identityFromSeed(secrets.seed, secrets.keyVersion), ticket, remember);
      },

      async unlockWithPasskey(remember = false) {
        const ticket = generation;
        const record = await readRecord();
        if (!record?.passkey) throw new VaultError("No passkey is set up for this account.");
        const secret = await passkey.open(record.passkey);
        const secrets = await unlockVault(record.passkey.blob, toHex(secret));
        return enter(identityFromSeed(secrets.seed, secrets.keyVersion), ticket, remember);
      },

      async enrollPasskey(passphrase) {
        const record = await readRecord();
        if (!record) throw new VaultError("There is no account on this device yet.");
        const secrets = await unlockVault(record.blob, passphrase);
        const secret = crypto.getRandomValues(new Uint8Array(32));
        const enrolled = await passkey.enroll(record.account, secret);
        const blob = await lockVault(secrets, toHex(secret), lockOptions);
        await storage.set(VAULT_KEY, { ...record, passkey: { ...enrolled, blob } });
        set({ passkeyEnrolled: true });
      },

      async removePasskey() {
        const record = await readRecord();
        if (!record) return;
        const { passkey: _removed, ...rest } = record;
        await storage.set(VAULT_KEY, rest);
        set({ passkeyEnrolled: false });
      },

      async changePassphrase(current, next) {
        if (next.length < 8) throw new VaultError("Choose a passphrase of at least 8 characters.");
        const record = await readRecord();
        if (!record) throw new VaultError("There is no account on this device yet.");
        const secrets = await unlockVault(record.blob, current);
        const blob = await lockVault(secrets, next, lockOptions);
        get().forgetRememberedDevice();
        await storage.set(VAULT_KEY, { ...record, blob });
      },

      async rememberDevice() {
        const session = get().session;
        if (!session) throw new VaultError("Unlock your account first.");
        const expiresAt = await saveRemembered(session.identity, generation);
        if (get().session === session && rememberedId === pointer?.get()) set({ rememberedUntil: expiresAt });
      },

      forgetRememberedDevice() {
        generation++;
        let id = rememberedId;
        try {
          const current = pointer?.get();
          // A stale tab must not revoke a newer explicit remember choice.
          if (!id || id === current) { id = current ?? id; pointer?.clear(); }
        } catch { /* IDB deletion is the fallback. */ }
        rememberedId = undefined;
        set({ rememberedUntil: undefined, lastActivity: now() });
        if (id) void storage.del(rememberedKey(id)).catch(() => {});
      },

      keepUnlocked() {
        const session = get().session;
        if (!session) throw new VaultError("Unlock your account before uploading.");
        const id = Symbol("upload");
        let released = false;
        const renew = () => {
          if (!released && get().session === session) holds.set(id, now() + UPLOAD_KEEPALIVE_MS);
        };
        renew();
        return { renew, release() {
          if (released) return;
          released = true;
          holds.delete(id);
          if (get().session === session) set({ lastActivity: now() });
        } };
      },

      lock(reason = "manual") {
        get().forgetRememberedDevice();
        holds.clear();
        const { status, account } = get();
        if (status === "empty") return;
        set({ status: "locked", lockReason: reason, session: undefined, account });
      },

      touch() {
        const state = get();
        if (state.status === "unlocked") set({ lastActivity: now() });
      },

      checkAutoLock(at = now()) {
        const state = get();
        if (state.status !== "unlocked") return false;
        if (state.rememberedUntil !== undefined) {
          let valid = false;
          try { valid = !!rememberedId && pointer?.get() === rememberedId && at < state.rememberedUntil; } catch { /* Fail closed. */ }
          if (valid) return false;
          state.lock(at >= state.rememberedUntil ? "expired" : "device-removed");
          return true;
        }
        for (const [id, deadline] of holds) if (deadline <= at) holds.delete(id);
        if (holds.size || state.autoLockMs <= 0) return false;
        if (at - state.lastActivity >= state.autoLockMs) {
          state.lock("inactivity");
          return true;
        }
        return false;
      },

      setAutoLockMs(ms) {
        set({ autoLockMs: Math.max(0, ms) });
      },

      exportFile() {
        const session = get().session;
        if (!session) throw new VaultError("Unlock your account to export it.");
        const { seed, keyVersion, account } = session.identity;
        return exportIdentity({ seed, keyVersion, account });
      },

      async destroy() {
        const account = get().account;
        get().lock();
        // Stop background publishers/readers before deleting their persisted state.
        set({ status: "locked", session: undefined });
        await storage.del(VAULT_KEY);
        if (account) {
          await storage.del(`osp.web.keys.${account}`);
          await storage.del(`osp.web.drafts.${account}`);
          const registry = `osp.private.registry:${account}`;
          const stores = await storage.get<string[]>(registry) ?? [];
          for (const name of stores) {
            await storage.del(name);
            await storage.del(`${name}:key`);
            await storage.del(`${name}:drafts`);
          }
          await storage.del(registry);
        }
        set({ status: "empty", session: undefined, account: undefined, passkeyEnrolled: false });
      },
    };
  });
}

export const useVault: VaultStore = createVaultStore();

/** Wires activity tracking and the auto-lock timer; returns a cleanup function. */
export function startAutoLock(store: VaultStore, intervalMs = 15_000): () => void {
  const touch = () => {
    // Expiry must be checked before focus/activity can refresh inactivity.
    store.getState().checkAutoLock();
    store.getState().touch();
  };
  const onStorage = (event: StorageEvent) => {
    if ((event.key === REMEMBER_POINTER || event.key === null) && store.getState().rememberedUntil !== undefined) {
      store.getState().checkAutoLock();
    }
  };
  window.addEventListener("storage", onStorage);
  const events: Array<keyof WindowEventMap> = ["pointerdown", "keydown", "focus", "scroll"];
  for (const name of events) window.addEventListener(name, touch, { passive: true });
  const onVisibility = () => {
    if (document.visibilityState === "visible") store.getState().checkAutoLock();
    else touch();
  };
  document.addEventListener("visibilitychange", onVisibility);
  const timer = window.setInterval(() => store.getState().checkAutoLock(), intervalMs);
  return () => {
    for (const name of events) window.removeEventListener(name, touch);
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("storage", onStorage);
    window.clearInterval(timer);
  };
}
