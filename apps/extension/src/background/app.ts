/**
 * Composition root of the service worker: services (vault, clients, key stores, feed,
 * cross-post orchestrator, adapters) and the message handlers exposed through the router.
 * Everything privileged lives here; pages and content scripts only send messages.
 */
import { CAPABILITY, AUDIENCE, type PostRef, type ProviderInterface, type ValueResult } from "@osp/sdk";
import { bytesOf, fromHex, toBase64url, toHex } from "../shared/bytes";
import { feedHost } from "../shared/hosts";
import { knownNetworks } from "../shared/config";
import { draftSizeError } from "../shared/draft";
import { usesExternalMedia } from "../../../web/src/api/mediaStorage";
import { X_LINK_BYTES } from "../shared/xUrl";
import { FACEBOOK_LINK_BYTES } from "../shared/facebookUrl";
import type { FetchLike } from "../shared/indexer";
import {
  MAX_POST_CHARS,
  type AdapterStatusView,
  type DeviceStatusView,
  type FeedPage,
  type FeedRequestReply,
  type PageInfo,
  type ProposePayload,
  type PublishReply,
  type SettingsView,
  type StoredCrossPost,
  type VaultStatusView,
} from "../shared/protocol";
import { explain, needsAttention, type QueueExplanation } from "../shared/queue";
import { SETTINGS_KEY, defaultSettings, resolveSettings, sanitizeSettings, type ResolveOptions, type Settings } from "../shared/settings";
import type { KeyValueArea } from "../shared/storage";
import { bool, empty, hex, httpUrl, num, obj, oneOf, optional, str, type Validator } from "../shared/validate";
import { adapterApi } from "./adapters";
import { updateBadge } from "./badge";
import { ClientRegistry, requireProtocol } from "./clients";
import { CrossPostOrchestrator } from "./crosspost";
import { FeedService } from "./feed";
import { EmbeddedActions } from "./embedActions";
import { embeddedMedia } from "./embedMedia";
import { ProfilePhotos } from "./profilePhotos";
import { EncryptedStore, KeyStore, deriveAesKey, type KeyCache } from "./keystore";
import { createRouter, defineHandler, type Handlers, type Router } from "./messages";
import { authorizeDevice, lookupDeviceStatus, publishPost, recordCrossPostProof, submitOperations } from "./publish";
import type { EconomyInspection } from "../sidepanel/Economy";
import { VaultManager, type UnlockedSession, type VaultManagerOptions } from "./vault";

export interface BackgroundOptions extends ResolveOptions {
  local: KeyValueArea;
  session: KeyValueArea;
  runtimeId: string;
  /** chrome APIs (a mock in tests). */
  api?: typeof chrome;
  provider?: ProviderInterface;
  fetch?: FetchLike;
  kdf?: VaultManagerOptions["kdf"];
  now?: () => number;
  attemptId?: () => string;
}

export interface QueueItem {
  record: StoredCrossPost;
  explanation: QueueExplanation;
}

export interface Background {
  router: Router;
  vault: VaultManager;
  crossposts: CrossPostOrchestrator;
  feed: FeedService;
  loadSettings(): Promise<Settings>;
  updateSettings(patch: Partial<Settings>): Promise<Settings>;
  syncAdapters(): Promise<AdapterStatusView>;
  refreshBadge(): Promise<number>;
  autoLock(): Promise<boolean>;
  sweep(): Promise<void>;
}

const AUDIENCE_VALUES = [AUDIENCE.EVERYONE, AUDIENCE.FRIENDS] as const;

/** Shared-page URL or the actual published Facebook permalink, displayed below the post. */
function externalRefOf(record: StoredCrossPost): string | undefined {
  return record.adapter === "generic" ? record.url : record.adapter === "facebook" ? record.facebookPostUrl : record.adapter === "x" ? record.xPostUrl : undefined;
}

export function createBackground(options: BackgroundOptions): Background {
  const api = options.api ?? chrome;
  const now = options.now ?? (() => Date.now());
  const attemptId = options.attemptId ?? (() => toHex(crypto.getRandomValues(new Uint8Array(16))));
  const { local, session: sessionArea } = options;

  // ---------------------------------------------------------------- settings
  async function loadSettings(): Promise<Settings> {
    return sanitizeSettings(await local.get<unknown>(SETTINGS_KEY), defaultSettings(options.env));
  }
  async function saveSettings(settings: Settings): Promise<void> {
    await local.set(SETTINGS_KEY, settings);
    registry.invalidate();
    feed.invalidate();
  }

  // ---------------------------------------------------------------- services
  const vault = new VaultManager({ local, session: sessionArea, kdf: options.kdf, now });
  const registry = new ClientRegistry({ loadSettings, provider: options.provider, fetch: options.fetch, deployments: options.deployments, deploymentErrors: options.deploymentErrors, env: options.env });
  const adapters = adapterApi(api);
  const postSizeError = async (text: string, externalRef?: string) => {
    const { protocol } = await registry.get();
    return draftSizeError(text, externalRef, !!protocol && usesExternalMedia(protocol));
  };
  const keyStores = new Map<string, KeyStore>();

  async function keysFor(session: UnlockedSession): Promise<KeyStore> {
    let store = keyStores.get(session.account);
    if (!store) {
      const key = await deriveAesKey(fromHex(session.encryptionSecret), "keystore");
      store = new KeyStore(new EncryptedStore<KeyCache>(local, `osp.keys.${session.account}`, key));
      await store.init();
      keyStores.set(session.account, store);
    }
    return store;
  }

  async function requireSession(): Promise<UnlockedSession> {
    const session = await vault.current();
    if (!session) throw new Error("Unlock your account first.");
    return session;
  }

  async function requireDevice(session: UnlockedSession): Promise<void> {
    const status = await vault.status();
    if (!status.deviceAuthorized) throw new Error("Authorize this browser first (side panel).");
    if (status.device && BigInt(status.device.expiresAt || "0") <= BigInt(now())) throw new Error("The device authorization expired; import the identity file to renew it.");
    void session;
  }

  const feed = new FeedService({ clients: () => registry.get(), session: () => vault.current(), keys: keysFor, vault, now, promotionStorage: sessionArea });

  const crossposts = new CrossPostOrchestrator({
    storage: local,
    now,
    account: async () => (await vault.current())?.account,
    publishKoinos: async (record) => {
      const session = await requireSession();
      await requireDevice(session);
      const clients = await registry.get();
      const client = requireProtocol(clients);
      if (!record.text) throw new Error("The draft has no text.");
      // Facebook uses its observed post permalink; the composer page URL is never published.
      // Also include it in visible text for clients that do not render external_ref yet.
      const hostLink = record.adapter === "facebook" ? record.facebookPostUrl : record.adapter === "x" ? record.xPostUrl : undefined;
      const text = hostLink ? `${record.text}\n\n${hostLink}` : record.text;
      const outcome = await publishPost(
        { text, audience: record.audience, attemptId: record.attemptId, ...(externalRefOf(record) && { externalRef: externalRefOf(record) }) },
        { client, indexer: clients.indexer, session, vault, keys: await keysFor(session), payment: clients.resolved.payment, sponsorUrls: clients.resolved.sponsorUrls, now },
      );
      feed.invalidate();
      return outcome;
    },
    lookupChain: async (author, key): Promise<ValueResult<PostRef> | undefined> => {
      const client = requireProtocol(await registry.get());
      return client.reads.publications.get_post_by_idempotency_key({ author, idempotency_key: key });
    },
    lookupIndexer: async (author, record) => {
      // The indexer API has no idempotency-key lookup; match the post id / content hash of the attempt we built.
      const wantedId = record.expectedPostId ? toBase64url(fromHex(record.expectedPostId)) : undefined;
      const wantedHash = record.contentHash ? toBase64url(fromHex(record.contentHash)) : undefined;
      if (!wantedId && !wantedHash) return null;
      const clients = await registry.get();
      if (!clients.indexer.configured) return null;
      try {
        const page = await clients.indexer.accountPosts(author, { limit: 50 });
        for (const post of page.items ?? []) {
          const byId = wantedId !== undefined && post.postId === wantedId;
          const byHash = wantedHash !== undefined && (post.contentHash === wantedHash || (post.versions ?? []).some((v) => v.contentHash === wantedHash));
          if (byId || byHash) return { postId: toHex(bytesOf(post.postId)), txId: post.txId, blockHeight: post.blockHeight };
        }
      } catch {
        return null;
      }
      return null;
    },
    recordProof: async (record) => {
      const session = await requireSession();
      await requireDevice(session);
      const clients = await registry.get();
      const client = requireProtocol(clients);
      return recordCrossPostProof(record, { client, indexer: clients.indexer, session, vault, payment: clients.resolved.payment, sponsorUrls: clients.resolved.sponsorUrls, now });
    },
    onChange: (records) => updateBadge(records, api, now()),
  });

  async function updateSettings(patch: Partial<Settings>): Promise<Settings> {
    const current = await loadSettings();
    const next = sanitizeSettings({ ...current, ...patch }, defaultSettings(options.env));
    await saveSettings(next);
    // Re-read inside the adapter chain: a permissions.onAdded sync queued earlier must not win with stale settings.
    await adapters.sync(loadSettings);
    return next;
  }

  /** Re-syncs the adapter registration with the stored settings (serialized with every other sync). */
  function syncAdapters(): Promise<AdapterStatusView> {
    return adapters.sync(loadSettings);
  }

  async function refreshBadge(): Promise<number> {
    return updateBadge(await crossposts.list(), api, now());
  }

  async function autoLock(): Promise<boolean> {
    const settings = await loadSettings();
    const locked = await vault.checkAutoLock(settings.autoLockMinutes * 60_000, now());
    if (locked) keyStores.clear();
    return locked;
  }

  async function lock(): Promise<void> {
    await vault.lock();
    keyStores.clear();
    feed.invalidate();
  }

  async function vaultStatus(): Promise<VaultStatusView> {
    const [status, settings, records] = await Promise.all([vault.status(), loadSettings(), crossposts.list()]);
    const resolved = resolveSettings(settings, options);
    return {
      ...status,
      network: { name: resolved.network, deployed: resolved.deployed, ...(resolved.deploymentMessage && { message: resolved.deploymentMessage }), indexerUrl: resolved.indexerUrl },
      pending: records.filter((r) => r.koinosStatus !== "ok" && needsAttention(r, now())).length,
      autoLockMinutes: settings.autoLockMinutes,
    };
  }

  async function settingsView(): Promise<SettingsView> {
    const settings = await loadSettings();
    const resolved = resolveSettings(settings, options);
    return {
      settings,
      resolved: {
        network: resolved.network,
        deployed: resolved.deployed,
        ...(resolved.deploymentMessage && { deploymentMessage: resolved.deploymentMessage }),
        ...(resolved.chainId && { chainId: resolved.chainId }),
        rpcUrls: resolved.rpcUrls,
        indexerUrl: resolved.indexerUrl,
        sponsorUrls: resolved.sponsorUrls,
      },
      networks: knownNetworks(options.deployments),
    };
  }

  function queueItem(record: StoredCrossPost): QueueItem {
    return { record, explanation: explain(record, now()) };
  }

  // ---------------------------------------------------------------- handlers
  const passphrase = str({ min: 1, max: 1024 });
  const attemptIdSchema = hex(16);
  const settingsPatch: Validator<Partial<Settings>> = obj({
    network: optional(str({ max: 32, pattern: /^[a-z0-9-]+$/i })),
    rpcUrls: optional((value, path) => (Array.isArray(value) ? value.map((v, i) => httpUrl()(v, `${path}[${i}]`)) : [])),
    indexerUrl: optional(str({ max: 2048 })),
    sponsorUrls: optional((value, path) => (Array.isArray(value) ? value.map((v, i) => httpUrl()(v, `${path}[${i}]`)) : [])),
    payment: optional(oneOf(["sponsor-then-self", "self-only", "sponsor-only"] as const)),
    autoLockMinutes: optional(num({ min: 0, max: 24 * 60 })),
    facebookAdapter: optional(bool()),
    facebookAttribution: optional(bool()),
    facebookAutoCheck: optional(bool()),
    feedInsertion: optional(bool()),
    xAdapter: optional(bool()),
    xAutoCheck: optional(bool()),
    xAttribution: optional(bool()),
    xFeedInsertion: optional(bool()),
    xFeedScope: optional(oneOf(["public", "friends", "all"] as const)),
    feedScope: optional(oneOf(["public", "friends", "all"] as const)),
  });

  const postIdSchema = str({ min: 43, max: 44, pattern: /^[A-Za-z0-9_-]{43}=?$/ });
  const wholeAmount = str({ min: 1, max: 7, pattern: /^[1-9]\d*$/ });
  let economyBusy = false;
  const economySubmit = async (kind: "vote" | "promote" | "cancel", p: { postId: string; version?: string; direction?: number; weight?: string; nonce?: string; slot?: number; opportunities?: number; burnAmount?: string }) => {
    if (economyBusy) throw new Error("Wait for the current token action to finish.");
    economyBusy = true;
    try {
      const session = await requireSession(), clients = await registry.get(), client = requireProtocol(clients);
      const actor = session.account, post_id = bytesOf(p.postId);
      const ownerAction = kind === "promote" || kind === "cancel";
      const signer = vault.signers(session).owner;
      if (ownerAction && !signer) throw new Error("Open the website to approve a promotion with your account's owner key.");
      if (!ownerAction) {
        await requireDevice(session);
        const device = await lookupDeviceStatus(client, actor, session.deviceAddress, now());
        if (!device.authorized || ((device.capabilities ?? 0) & CAPABILITY.SUPPORT) === 0) throw new Error("Authorize this browser for reward voting first. Existing publishing permissions do not include voting.");
      }
      const op = kind === "vote" ? await client.ops.token.vote({ actor, post_id, version: bytesOf(p.version), direction: p.direction!, weight: p.weight!, device: session.deviceAddress })
        : kind === "cancel" ? await client.ops.token.cancel_promotion({ actor, post_id, nonce: p.nonce! })
        : await client.ops.token.promote({ actor, post_id, version: bytesOf(p.version), nonce: p.nonce!, slot: p.slot!, opportunities: p.opportunities!, burn_amount: p.burnAmount! });
      // Recheck the unlocked account after reads, before invoking any signer.
      if ((await vault.current())?.account !== actor) throw new Error("Unlock the same account again before confirming.");
      if (ownerAction && clients.resolved.payment === "sponsor-only" && !clients.resolved.sponsorUrls.length) throw new Error("Add a sponsor in Settings before purchasing promotion.");
      const result = ownerAction ? await client.submit({ operations: [op], signer: signer!, ...(clients.resolved.payment === "self-only" ? { sponsor: null } : { selfPayFallback: clients.resolved.payment !== "sponsor-only" }), waitForReceipt: true })
        : await submitOperations([op], { client, session, vault, payment: clients.resolved.payment, sponsorUrls: clients.resolved.sponsorUrls });
      if (!ownerAction && result.transaction.id) await client.provider.wait(result.transaction.id, "byTransactionId", 120000);
      feed.invalidate();
      return { txId: result.transaction.id };
    } finally { economyBusy = false; }
  };

  async function inspectEconomy(postId: string): Promise<EconomyInspection> {
      const session = await requireSession(), clients = await registry.get(), client = requireProtocol(clients);
      if (client.deployment.economy === "token-free") return { version: "0", own: false, active: false, canVote: false, ownerAvailable: false };
      const [config, view, account, post, board, device, preview] = await Promise.all([
        client.reads.token.get_economy({}), client.reads.token.get_post_economy({ post_id: bytesOf(postId), viewer: session.account }),
        client.reads.token.get_account({ account: session.account }), client.reads.publications.get_post({ post_id: bytesOf(postId) }),
        client.reads.token.get_promotions({}), lookupDeviceStatus(client,session.account,session.deviceAddress,now()), feed.card(postId),
      ]);
      const mapped = view ? { ...view, reward: view.reward ? { ...view.reward, post_id: toBase64url(view.reward.post_id), version: toBase64url(view.reward.version) } : undefined,
        promotion: view.promotion ? { ...view.promotion, post_id: toBase64url(view.promotion.post_id), version: toBase64url(view.promotion.version) } : undefined } : undefined;
      const verified = preview?.status === "plain" && preview.contentHash === (post?.value?.latest_version ? toBase64url(post.value.latest_version) : "");
      return { preview: verified ? preview?.text ?? "" : undefined, policy: config?.value, automaticSettlement: config?.self_paid_settlement === true, view: mapped, account: account?.value, version: post?.value?.latest_version ? toBase64url(post.value.latest_version) : "",
        own: post?.value?.author === session.account, active: verified && post?.value?.state === 0 && post.value.audience === 0,
        canVote: device.authorized && ((device.capabilities ?? 0) & CAPABILITY.SUPPORT) !== 0, ownerAvailable: !!vault.signers(session).owner,
        slot: config?.value ? Array.from({length:config.value.promotion_slots},(_,i)=>i).find(i => !board?.values.some(p=>p.slot===i && !p.cancelled && BigInt(p.end_block)>BigInt(board.block))) : undefined };
  }
  const hostFeedEnabled = async (origin?: string) => {
    const settings = await loadSettings();
    if (origin) return feedHost(origin) === "x" ? settings.xAdapter && settings.xFeedInsertion : feedHost(origin) === "facebook" && settings.facebookAdapter && settings.feedInsertion;
    return settings.xAdapter && settings.xFeedInsertion || settings.facebookAdapter && settings.feedInsertion;
  };
  const embedDeps = { clients: () => registry.get(), session: () => vault.current(), keys: keysFor, vault, now, feed, local,
    enabled: hostFeedEnabled };
  const embedded = new EmbeddedActions(embedDeps);
  const profilePhotos = new ProfilePhotos(embedDeps);
  const targetFields = { postId: postIdSchema, targetId: optional(postIdSchema) };
  const actionFields = { ...targetFields, version: postIdSchema, userGesture: bool() };
  let mediaActive = 0;
  const mediaQueue: Array<() => void> = [];
  async function mediaSlot<T>(read: () => Promise<T>): Promise<T> {
    if (mediaActive >= 3) await new Promise<void>(resolve => mediaQueue.push(resolve));
    else mediaActive++;
    try { return await read(); }
    finally { const next = mediaQueue.shift(); if (next) next(); else mediaActive--; }
  }
  const handlers: Handlers = {
    "embed.share": defineHandler({ source: "embed", requireGesture: true, validate: obj(actionFields), handle: async (p, ctx) => {
      const source = await embedded.target({ ...p, host: ctx.origin });
      if (!source || source.status !== "plain" || source.audience !== 0 || source.collectionId || source.contentHash !== p.version) throw Error("This public post changed or is unavailable. Refresh before sharing.");
      await api.tabs.create({ url: api.runtime.getURL(`src/sidepanel/index.html#/compose?quote=${encodeURIComponent(source.postId)}&version=${encodeURIComponent(p.version)}`) });
      return {};
    }}),
    "economy.open": defineHandler({ source: "embed", validate: obj({ postId: postIdSchema, direction: oneOf([1,2] as const) }), handle: async p => {
      await api.tabs.create({ url: api.runtime.getURL(`src/sidepanel/index.html#post=${encodeURIComponent(p.postId)}&direction=${p.direction}`) });
      return {};
    }}),
    "economy.inspect": defineHandler({ source: "extension", validate: obj({ postId: postIdSchema }), handle: p => inspectEconomy(p.postId) }),
    "economy.vote": defineHandler({ source: "extension", validate: obj({ postId: postIdSchema, version: postIdSchema, direction: oneOf([1,2] as const), weight: wholeAmount }), handle: p => economySubmit("vote",p) }),
    "economy.promote": defineHandler({ source: "extension", validate: obj({ postId: postIdSchema, version: postIdSchema, nonce: wholeAmount, slot: num({min:0,max:31,int:true}), opportunities: num({min:1,max:5,int:true}), burnAmount: wholeAmount }), handle: p => economySubmit("promote",p) }),
    "economy.cancel": defineHandler({ source: "extension", validate: obj({ postId: postIdSchema, nonce: wholeAmount }), handle: p => economySubmit("cancel",p) }),

    "vault.status": defineHandler({ source: "extension", validate: empty, handle: () => vaultStatus() }),
    "vault.touch": defineHandler({ source: "extension", validate: empty, handle: async () => vault.touch() }),
    "vault.create": defineHandler({
      source: "extension",
      validate: obj({ passphrase }),
      handle: async (p) => ({ account: (await vault.create(p.passphrase)).account }),
    }),
    "vault.import": defineHandler({
      source: "extension",
      validate: obj({ identity: str({ max: 4096 }), passphrase }),
      handle: async (p) => ({ account: (await vault.import(p.identity, p.passphrase)).account }),
    }),
    "vault.reconnect": defineHandler({
      source: "extension",
      validate: obj({ identity: str({ max: 4096 }), passphrase }),
      handle: async (p) => {
        const session = await vault.reconnect(p.identity, p.passphrase);
        keyStores.clear();
        feed.invalidate();
        return { account: session.account };
      },
    }),
    "vault.unlock": defineHandler({
      source: "extension",
      validate: obj({ passphrase }),
      handle: async (p) => ({ account: (await vault.unlock(p.passphrase)).account }),
    }),
    "vault.lock": defineHandler({ source: "extension", validate: empty, handle: async () => lock() }),
    "vault.export": defineHandler({
      source: "extension",
      validate: obj({ passphrase }),
      handle: async (p) => ({ identity: await vault.export(p.passphrase) }),
    }),
    "vault.destroy": defineHandler({
      source: "extension",
      validate: obj({ passphrase }),
      handle: async (p) => {
        await vault.verifyPassphrase(p.passphrase);
        const record = await vault.record();
        await lock();
        await vault.destroy();
        if (record) await local.remove(`osp.keys.${record.account}`);
        keyStores.clear();
      },
    }),
    "device.authorize": defineHandler({
      source: "extension",
      validate: obj({ passphrase, keepOwnerSeed: bool(), identity: optional(str({ max: 4096 })) }),
      handle: async (p) => {
        const current = await requireSession();
        await vault.verifyPassphrase(p.passphrase);
        const session = p.identity ? vault.withOwnerIdentity(current, p.identity) : current;
        const clients = await registry.get();
        const client = requireProtocol(clients);
        const info = await authorizeDevice({ client, session, vault, payment: clients.resolved.payment, now });
        const { registered, ...device } = info;
        const next = await vault.completeDeviceAuthorization({ passphrase: p.passphrase, keepOwnerSeed: p.keepOwnerSeed, device, identity: p.identity });
        keyStores.clear();
        return { device, registered, mode: next.mode };
      },
    }),
    "device.status": defineHandler({
      source: "extension",
      validate: empty,
      handle: async (): Promise<DeviceStatusView> => {
        const status = await vault.status();
        if (!status.account) throw new Error("There is no account in this browser yet.");
        const clients = await registry.get();
        const client = requireProtocol(clients);
        const session = await vault.current();
        return lookupDeviceStatus(client, status.account, session?.deviceAddress ?? status.device?.address, now());
      },
    }),
    "settings.get": defineHandler({ source: "extension", validate: empty, handle: () => settingsView() }),
    "settings.update": defineHandler({
      source: "extension",
      validate: obj({ patch: settingsPatch }),
      handle: async (p) => {
        await updateSettings(p.patch);
        return settingsView();
      },
    }),
    "adapter.status": defineHandler({ source: "extension", validate: empty, handle: async () => adapters.status(await loadSettings()) }),
    "adapter.preferences": defineHandler({ source: "content", validate: empty, handle: async (_p, ctx) => {
      const settings = await loadSettings();
      if (feedHost(ctx.origin || "") === "x") return { xEnabled: settings.xAdapter, xAttribution: settings.xAttribution, xAutoCheck: settings.xAutoCheck };
      return { facebookAttribution: settings.facebookAdapter && settings.facebookAttribution, facebookAutoCheck: settings.facebookAutoCheck };
    } }),
    "adapter.enable": defineHandler({
      source: "extension",
      validate: obj({ adapter: oneOf(["facebook", "x"] as const) }),
      handle: async p => {
        if (p.adapter === "x") {
          if (!await adapters.xGranted()) throw Error("Grant the X host permission first.");
          await updateSettings({ xAdapter: true, xFeedInsertion: true });
        } else {
          if (!await adapters.facebookGranted()) throw Error("Grant the Facebook host permission first.");
          await updateSettings({ facebookAdapter: true });
        }
        return adapters.status(await loadSettings());
      },
    }),
    "adapter.disable": defineHandler({
      source: "extension",
      validate: obj({ adapter: oneOf(["facebook", "x"] as const) }),
      handle: async p => {
        await updateSettings(p.adapter === "x" ? { xAdapter: false, xFeedInsertion: false } : { facebookAdapter: false, feedInsertion: false });
        await adapters.disable(p.adapter);
        return adapters.status(await loadSettings());
      },
    }),
    "feed.get": defineHandler({
      source: "extension",
      validate: obj({ scope: oneOf(["public", "friends"] as const), cursor: optional(str({ max: 512 })), limit: optional(num({ min: 1, max: 50, int: true })), refresh: optional(bool()) }),
      handle: async (p): Promise<FeedPage> => feed.page(p.scope, p.cursor, { limit: p.limit, refresh: p.refresh }),
    }),
    "embed.post": defineHandler({
      source: "embed",
      validate: obj({ postId: str({ min: 43, max: 44, pattern: /^[A-Za-z0-9_-]{43}=?$/ }) }),
      handle: async (p, ctx) => {
        if (!await hostFeedEnabled(ctx.origin)) return { enabled: false };
        return { enabled: true, item: await feed.card(p.postId) };
      },
    }),
    "embed.avatar": defineHandler({ source: "embed", validate: obj({ ...targetFields, hash: postIdSchema }), handle: p => mediaSlot(async () => {
      const item = await embedded.target(p);
      const image = await profilePhotos.load(item.author, p.hash);
      await embedded.target(p); return image;
    }) }),
    "embed.inspect": defineHandler({ source: "embed", validate: obj(targetFields), handle: async p => {
      const item = await embedded.target(p); return inspectEconomy(item.postId);
    } }),
    "embed.vote": defineHandler({ source: "embed", requireGesture: true,
      validate: obj({ ...actionFields, direction: oneOf([1,2] as const), weight: wholeAmount }),
      handle: p => embedded.run(p, CAPABILITY.SUPPORT, async (_session, item) => {
        await economySubmit("vote", { ...p, postId: item.postId });
        return inspectEconomy(item.postId);
      }),
    }),
    "embed.poll": defineHandler({ source: "embed", requireGesture: true,
      validate: obj({ ...actionFields, option: num({ min: 0, max: 7, int: true }) }), handle: p => embedded.poll(p) }),
    "embed.react": defineHandler({ source: "embed", requireGesture: true,
      validate: obj({ ...actionFields, reaction: oneOf([1,2,3,4,5] as const), remove: bool() }), handle: p => embedded.react(p) }),
    "embed.comment": defineHandler({ source: "embed", requireGesture: true,
      validate: obj({ ...actionFields, text: str({ min: 1, max: MAX_POST_CHARS }), attemptId: attemptIdSchema }), handle: p => embedded.comment(p) }),
    "embed.replies": defineHandler({ source: "embed", validate: obj({ ...targetFields, cursor: optional(str({ max: 512 })) }), handle: p => embedded.replies(p) }),
    "embed.media": defineHandler({ source: "embed", validate: obj({ ...targetFields, index: num({ min: 0, max: 7, int: true }), poster: bool() }), handle: p => mediaSlot(async () => {
      const item = await embedded.target(p);
      const media = await embeddedMedia(embedDeps, item.postId, p.index, p.poster);
      await embedded.target({ ...p, version: item.contentHash }); return media;
    }) }),
    "crosspost.list": defineHandler({
      source: "extension",
      validate: empty,
      handle: async () => ({ items: (await crossposts.list()).map(queueItem) }),
    }),
    "crosspost.create": defineHandler({
      source: "extension",
      validate: obj({
        text: str({ min: 1, max: MAX_POST_CHARS }),
        audience: oneOf(AUDIENCE_VALUES),
        adapter: oneOf(["sidepanel", "generic"] as const),
        url: optional(httpUrl()),
        title: optional(str({ max: 512 })),
      }),
      handle: async (p) => {
        const oversize = await postSizeError(p.text, p.adapter === "generic" ? p.url : undefined);
        if (oversize) throw new Error(oversize);
        return queueItem(await crossposts.create(p, attemptId()));
      },
    }),
    "post.publish": defineHandler({
      source: "extension",
      validate: obj({ attemptId: attemptIdSchema, text: str({ min: 1, max: MAX_POST_CHARS }), audience: oneOf(AUDIENCE_VALUES), adapter: oneOf(["sidepanel", "generic"] as const), url: optional(httpUrl()), title: optional(str({ max: 512 })) }),
      handle: async (p) => {
        await requireDevice(await requireSession());
        const oversize = await postSizeError(p.text, p.adapter === "generic" ? p.url : undefined);
        if (oversize) throw new Error(oversize);
        return queueItem(await crossposts.publishDirect(p, p.attemptId));
      },
    }),
    "crosspost.confirm": defineHandler({
      source: "extension",
      validate: obj({ attemptId: attemptIdSchema, audience: optional(oneOf(AUDIENCE_VALUES)) }),
      handle: async (p) => queueItem(await crossposts.confirm(p.attemptId, { audience: p.audience })),
    }),
    "crosspost.retry": defineHandler({ source: "extension", validate: obj({ attemptId: attemptIdSchema }), handle: async (p) => queueItem(await crossposts.retry(p.attemptId)) }),
    "crosspost.reconcile": defineHandler({ source: "extension", validate: obj({ attemptId: attemptIdSchema }), handle: async (p) => queueItem(await crossposts.reconcile(p.attemptId)) }),
    "crosspost.markHost": defineHandler({
      source: "extension",
      validate: obj({ attemptId: attemptIdSchema, outcome: oneOf(["posted", "failed"] as const), detail: optional(str({ max: 2048 })) }),
      handle: async (p) => queueItem(await crossposts.markHost(p.attemptId, p.outcome, p.detail)),
    }),
    "crosspost.recordProof": defineHandler({ source: "extension", validate: obj({ attemptId: attemptIdSchema }), handle: async (p) => queueItem(await crossposts.recordProof(p.attemptId)) }),
    "crosspost.discard": defineHandler({ source: "extension", validate: obj({ attemptId: attemptIdSchema }), handle: async (p) => crossposts.discard(p.attemptId) }),
    "page.current": defineHandler({
      source: "extension",
      validate: empty,
      handle: async (): Promise<PageInfo> => {
        try {
          const [tab] = await api.tabs.query({ active: true, lastFocusedWindow: true });
          if (!tab) return { message: "No active tab." };
          if (!tab.url) return { ...(tab.title && { title: tab.title }), message: "The page address is not available. Click the extension icon on the page first (activeTab)." };
          if (!/^https?:/.test(tab.url)) return { message: "Only web pages can be shared." };
          return { url: tab.url, ...(tab.title && { title: tab.title }) };
        } catch (error) {
          return { message: error instanceof Error ? error.message : String(error) };
        }
      },
    }),

    // ------------------------------------------------------------ content scripts
    "crosspost.publish": defineHandler({
      source: "content",
      requireGesture: true,
      validate: obj({ hostSite: oneOf(["facebook"] as const), text: str({ min: 1, max: MAX_POST_CHARS }), audience: oneOf(AUDIENCE_VALUES), attemptId: attemptIdSchema, url: httpUrl(), submitted: bool(), userGesture: bool(), waitForFacebook: optional(bool()) }),
      handle: async (p, ctx): Promise<PublishReply> => {
        if (!ctx.origin || new URL(p.url).origin !== ctx.origin || !p.submitted) throw new Error("Publishing requires the Facebook Post action.");
        if (!(await loadSettings()).facebookAdapter) throw new Error("The Facebook adapter is disabled.");
        await requireDevice(await requireSession());
        // Reserve room before Facebook publishes; the permalink is known only afterward.
        const reservedLink = "https://www.facebook.com/".padEnd(FACEBOOK_LINK_BYTES, "x");
        const oversize = p.waitForFacebook ? await postSizeError(`${p.text}\n\n${reservedLink}`, reservedLink) : await postSizeError(p.text);
        if (oversize) throw new Error(p.waitForFacebook ? "This post is too long to cross-post with its Facebook link. Shorten the text and click Post again." : oversize);
        await vault.touch();
        if (p.waitForFacebook) {
          const prepared = await crossposts.prepareFacebook({ text: p.text, audience: p.audience, adapter: "facebook", url: p.url }, p.attemptId, ctx.tabId!);
          return { attemptId: p.attemptId, status: "pending", awaitingFacebook: true, profileUrl: `https://opensocial.online/u/${encodeURIComponent(prepared.author!)}`, message: "Waiting for the published Facebook post link." };
        }
        const record = await crossposts.publishDirect({ text: p.text, audience: p.audience, adapter: "facebook", url: p.url, hostSubmitted: true }, p.attemptId);
        const status = record.koinosStatus === "ok" ? "published" : ["pending", "unknown"].includes(record.koinosStatus) || record.state === "reconcile_required" ? "pending" : "failed";
        return { attemptId: record.attemptId, status, message: status === "published" ? `Published to Open Social · ${record.audience === AUDIENCE.FRIENDS ? "Friends" : "Public"}` : status === "pending" ? "Open Social is confirming your post. Check its status in Post." : `Open Social could not publish: ${record.lastError || "Try again."}` };
      },
    }),
    "crosspost.facebookComplete": defineHandler({ source: "content", validate: obj({ attemptId: attemptIdSchema, url: httpUrl() }), handle: async (p, ctx) => {
      if (!(await loadSettings()).facebookAdapter) throw Error("The Facebook adapter is disabled.");
      const record = await crossposts.finishFacebook(p.attemptId, p.url, ctx.tabId);
      return { attemptId: record.attemptId, status: record.koinosStatus === "ok" ? "published" : record.koinosStatus === "failed" ? "failed" : "pending", message: record.koinosStatus === "ok" ? "Published to Open Social with the Facebook post link." : record.lastError || "Open Social is confirming your post. Check More → Unfinished browser posts." };
    } }),
    "crosspost.xPrepare": defineHandler({ source: "content", requireGesture: true,
      validate: obj({ text: str({ min: 1, max: MAX_POST_CHARS }), audience: oneOf(AUDIENCE_VALUES), attemptId: attemptIdSchema, url: httpUrl(), submitted: bool(), userGesture: bool() }),
      handle: async (p, ctx) => {
        if (feedHost(ctx.origin || "") !== "x" || new URL(p.url).origin !== ctx.origin || !p.submitted) throw Error("Cross-posting requires the X Post action.");
        if (!(await loadSettings()).xAdapter) throw Error("The X integration is disabled.");
        await requireDevice(await requireSession());
        const reserved = "https://x.com/".padEnd(X_LINK_BYTES, "x");
        const oversize = await postSizeError(`${p.text}\n\n${reserved}`, reserved);
        if (oversize) throw Error("This post is too long to cross-post with its X link. Shorten it before posting.");
        await vault.touch();
        const prepared = await crossposts.prepareX({ text: p.text, audience: p.audience, adapter: "x", url: p.url }, p.attemptId, ctx.tabId!);
        return { attemptId: p.attemptId, status: "pending", awaitingX: true, profileUrl: `https://opensocial.online/u/${encodeURIComponent(prepared.author!)}`, message: "Waiting for the published X post link." };
      },
    }),
    "crosspost.xComplete": defineHandler({ source: "content", validate: obj({ attemptId: attemptIdSchema, url: httpUrl() }), handle: async (p, ctx) => {
      if (!(await loadSettings()).xAdapter) throw Error("The X integration is disabled.");
      const record = await crossposts.finishX(p.attemptId, p.url, ctx.tabId);
      return { attemptId: record.attemptId, status: record.koinosStatus === "ok" ? "published" : "pending", message: record.koinosStatus === "ok" ? "Published to Open Social with the X post link." : record.lastError || "Open Post to check this saved post." };
    } }),
    "crosspost.finishX": defineHandler({ source: "extension", validate: obj({ attemptId: attemptIdSchema, url: httpUrl() }), handle: async p => queueItem(await crossposts.finishX(p.attemptId, p.url)) }),
    "crosspost.finishFacebook": defineHandler({ source: "extension", validate: obj({ attemptId: attemptIdSchema, url: httpUrl() }), handle: async p => queueItem(await crossposts.finishFacebook(p.attemptId, p.url)) }),
    "crosspost.propose": defineHandler({
      source: "content",
      requireGesture: true,
      validate: obj({
        hostSite: oneOf(["facebook"] as const),
        text: str({ min: 1, max: MAX_POST_CHARS }),
        attemptId: attemptIdSchema,
        url: httpUrl(),
        submitted: bool(),
        userGesture: bool(),
      }),
      handle: async (p: ProposePayload, ctx) => {
        if (!ctx.origin || !p.url.toLowerCase().startsWith(ctx.origin)) throw new Error("The page URL does not match the sender origin.");
        const settings = await loadSettings();
        if (!settings.facebookAdapter) throw new Error("The Facebook adapter is disabled.");
        const oversize = await postSizeError(p.text);
        if (oversize) throw new Error(oversize);
        const record = await crossposts.propose(p);
        return { attemptId: record.attemptId, queued: true, state: record.state };
      },
    }),
    "feed.request": defineHandler({
      source: "content",
      validate: obj({ limit: optional(num({ min: 1, max: 20, int: true })), cursor: optional(str({ max: 512 })) }),
      handle: async (p, ctx): Promise<FeedRequestReply> => {
        const settings = await loadSettings();
        if (!await hostFeedEnabled(ctx.origin)) return { enabled: false, items: [], nextCursor: null };
        const scope = feedHost(ctx.origin || "") === "x" ? settings.xFeedScope : settings.feedScope;
        return { enabled: true, ...await feed.references(scope, p.cursor, p.limit ?? 5) };
      },
    }),
  };

  // The router derives the host from the real tab, never from frame hash/payload.
  for (const handler of Object.values(handlers)) if (handler.source === "embed") {
    const handle = handler.handle;
    handler.handle = (payload, ctx) => handle({ ...payload, host: ctx.origin }, ctx);
  }
  const router = createRouter({
    runtimeId: options.runtimeId,
    handlers,
    grantedOrigins: async () => {
      try {
        return (await api.permissions.getAll()).origins ?? [];
      } catch {
        return [];
      }
    },
    now,
  });

  // Extension-page traffic counts as activity for the auto-lock timer.
  const baseHandle = router.handle;
  const touchingRouter: Router = {
    handle: async (message, sender) => {
      const reply = await baseHandle(message, sender);
      const type = (message as { type?: string } | null)?.type;
      if (reply.ok && typeof type === "string" && !type.startsWith("vault.") && !type.startsWith("embed.") && sender.origin === `chrome-extension://${options.runtimeId}`) void vault.touch();
      return reply;
    },
    listener(message, sender, sendResponse) {
      touchingRouter
        .handle(message, sender)
        .catch((error: unknown) => ({ ok: false as const, error: { code: "internal", message: error instanceof Error ? error.message : String(error) } }))
        .then(sendResponse);
      return true;
    },
  };

  return {
    router: touchingRouter,
    vault,
    crossposts,
    feed,
    loadSettings,
    updateSettings,
    syncAdapters,
    refreshBadge,
    autoLock,
    sweep: () => crossposts.sweep(),
  };
}
