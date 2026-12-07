import { registerPushActivity } from "./pushActivity.js";
import { registerLinkPreviews } from "./linkPreview.js";
/**
 * INDEXER API v1 (Fastify 5 + @fastify/cors). See README.md, "API reference".
 *
 * Conventions: JSON everywhere; addresses Base58; bytes base64url; uint64 (heights, timestamps,
 * nonces, sequences) decimal strings; cursors opaque; CORS open to every origin; errors are
 * `{ error: { code, message } }` with 400 / 404 / 503.
 */
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import cors from "@fastify/cors";
import { createContentLoader, hydrateContent, musicEngagementId, searchPeople, toBase64url } from "@osp/sdk";
import { isAddress } from "@osp/sdk";
import type { IndexerConfig } from "./config.js";
import type { IndexerDb } from "./db.js";
import * as q from "./queries.js";
import type { Syncer } from "./sync.js";
import { PrivateUpdates } from "./privateUpdates.js";
import { registerMusicMirror } from "./musicMirror.js";
import { timeline } from "./musicFeed.js";
import { registerSocialPreviews, type PreviewDependencies } from "./socialPreviews.js";

export interface ApiOptions {
  db: IndexerDb;
  config: IndexerConfig;
  syncer?: Syncer;
  /** Fastify logger (default off). */
  logger?: boolean;
  previewDependencies?: PreviewDependencies;
}

export class ApiError extends Error {
  override name = "ApiError";
  constructor(
    readonly status: 400 | 404 | 503,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

type Query = Record<string, string | string[] | undefined>;

function one(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

function param(request: FastifyRequest, name: string): string {
  const params = request.params as Record<string, string | undefined>;
  return params[name] ?? "";
}

function query(request: FastifyRequest, name: string): string | undefined {
  const value = one((request.query as Query)[name]);
  return value === undefined || value === "" ? undefined : value;
}

export function parseAddress(value: string | undefined, name: string, required = true): string | undefined {
  if (value === undefined) {
    if (required) throw new ApiError(400, "invalid_request", `${name} is required`);
    return undefined;
  }
  if (!isAddress(value)) throw new ApiError(400, "invalid_address", `${name} is not a valid Koinos address`);
  return value;
}

const BASE64URL = /^[A-Za-z0-9_-]+={0,2}$/;

export function parseBase64url(value: string | undefined, name: string, required = true): string | undefined {
  if (value === undefined) {
    if (required) throw new ApiError(400, "invalid_request", `${name} is required`);
    return undefined;
  }
  if (value.length > 512 || !BASE64URL.test(value)) throw new ApiError(400, "invalid_request", `${name} must be base64url`);
  return value;
}

export function parseLimit(value: string | undefined, fallback: number, max: number): number {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) throw new ApiError(400, "invalid_request", "limit must be a positive integer");
  return Math.min(n, max);
}

export function parseInteger(value: string | undefined, name: string, min = 0): number | undefined {
  if (value === undefined) return undefined;
  if (!/^\d+$/.test(value)) throw new ApiError(400, "invalid_request", `${name} must be a non-negative integer`);
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < min) throw new ApiError(400, "invalid_request", `${name} must be an integer >= ${min}`);
  return n;
}

export function parseCursor(value: string | undefined): q.PositionCursor | undefined {
  if (value === undefined) return undefined;
  const cursor = q.decodeCursor(value);
  if (!cursor) throw new ApiError(400, "invalid_cursor", "cursor is not valid");
  return cursor;
}

function sendError(reply: FastifyReply, error: ApiError): FastifyReply {
  return reply.status(error.status).send({ error: { code: error.code, message: error.message } });
}

/** Builds the `/v1/status` document. */
export function statusView(options: ApiOptions): Record<string, unknown> {
  const { config, db, syncer } = options;
  const deployment = config.deployment;
  const indexed = db.lastCheckpoint();
  const head = syncer?.state.head;
  const lag = head && indexed ? Math.max(0, head.height - indexed.height) : undefined;
  let healthy = false;
  if (deployment) {
    if (syncer) {
      healthy =
        head !== undefined &&
        indexed !== undefined &&
        syncer.state.chainIdMatch !== false &&
        syncer.state.lastError === undefined &&
        (lag ?? 0) <= 2 * syncer.batchSize;
    } else {
      healthy = indexed !== undefined;
    }
  }
  const contracts: Record<string, string> | null = deployment
    ? Object.fromEntries(Object.entries(deployment.contracts).map(([name, entry]) => [name, entry.address]))
    : null;
  return {
    features: { tokenEconomy: deployment?.economy === "token-free" ? 0 : 1, rewardSettlementQueue: deployment?.economy === "token-free" ? 0 : 1, privateMessaging: 2, privateUpdates: 1, photoLibrary: 1, musicFeed: 1, socialLinkPreviews: 1, deferredContent: 1,
      ...(config.musicCache && deployment && { musicGateway: 1 }) },
    network: config.network,
    chainId: deployment?.chainId ?? null,
    // Chain id the node reports and whether it matches the manifest (null until the first sync step compared them).
    rpcChainId: syncer?.state.rpcChainId ?? null,
    chainIdMatch: syncer?.state.chainIdMatch ?? null,
    contracts,
    head: head ? { height: String(head.height), id: head.id } : null,
    lastIrreversible: head ? String(head.lastIrreversible) : null,
    indexed: indexed ? { height: String(indexed.height), id: indexed.block_id, stateHash: indexed.state_hash } : null,
    startHeight: String(config.startHeight),
    healthy,
    version: config.version,
    postVisibilityVersion: 1,
    mediaCollectionVersion: 1,
    maxCollectionItems: 50,
    deployed: deployment !== undefined,
    ...(config.deploymentError && { message: config.deploymentError }),
    sync: {
      running: syncer?.state.running ?? false,
      lastSyncAt: syncer?.state.lastSyncAt ?? null,
      lastError: syncer?.state.lastError ?? null,
      lag: lag ?? null,
      rollbacks: syncer?.state.rollbacks ?? 0,
      stalled: (syncer?.state.stalledSteps ?? 0) > 0,
    },
    rpc: config.rpc,
  };
}

export function buildApi(options: ApiOptions): FastifyInstance {
  const { db, config } = options;
  const app = Fastify({ logger: options.logger ?? false });
  registerLinkPreviews(app);
  registerPushActivity(app, db, process.env.OSP_PUSH_DELIVERY_TOKEN);
  const timings = new WeakMap<FastifyRequest, { started: number; hydration?: number }>();
  app.addHook("onRequest", async request => { timings.set(request, { started: performance.now() }); });
  app.addHook("onSend", async (request, reply, payload) => {
    // Mutable projections include viewer-specific relationships and encrypted inbox
    // metadata. Only explicitly content-addressed byte routes may opt into caching.
    if (!reply.hasHeader("Cache-Control")) reply.header("Cache-Control", "no-store");
    const timing = timings.get(request);
    if (timing) reply.header("Server-Timing", [
      `app;dur=${(performance.now() - timing.started).toFixed(1)}`,
      ...(timing.hydration === undefined ? [] : [`content;dur=${timing.hydration.toFixed(1)}`]),
    ].join(", "));
    return payload;
  });
  const loadContent = config.contentPublicUrl && config.deployment ? createContentLoader({ publicUrl: config.contentPublicUrl, chainId: config.deployment.chainId, identityContract: config.deployment.contracts.identity.address }) : undefined;
  const hydrateResponse = async <T>(request: FastifyRequest, payload: T): Promise<T> => {
    if (!loadContent) return payload;
    const started = performance.now();
    try { return await hydrateContent(payload, loadContent, true); }
    finally { const timing = timings.get(request); if (timing) timing.hydration = (timing.hydration ?? 0) + performance.now() - started; }
  };
  // Keep the chain log/projections independent of hosting availability. Hydrate
  // API responses on demand; outages must never stop ledger sync or fork replay.
  const deferredRoutes = new Set(["/v1/feed", "/v2/feed", "/v1/accounts/:account/posts", "/v1/posts/:postId/replies", "/v1/collections/:id/posts", "/v1/profiles"]);
  if (loadContent) app.addHook("preSerialization", async (request, _reply, payload) => {
    // Modern feeds open one visible card at a time. Do not delay the entire page
    // behind hosted bodies; preserve hydrated responses for existing clients.
    if (deferredRoutes.has(request.routeOptions.url ?? "") && query(request, "content") === "deferred") return payload;
    return hydrateResponse(request, payload);
  });
  const privateUpdates = new PrivateUpdates(db);
  app.addHook("preClose", async () => privateUpdates.close());

  app.register(cors, { origin: "*", methods: ["GET", "HEAD", "OPTIONS"], exposedHeaders: ["Content-Range", "Accept-Ranges", "ETag", "Server-Timing"] });
  registerMusicMirror(app, config);
  registerSocialPreviews(app, db, config, options.previewDependencies);

  app.setNotFoundHandler((request, reply) => {
    void request;
    sendError(reply, new ApiError(404, "not_found", "route not found"));
  });
  app.setErrorHandler((error: unknown, request, reply) => {
    void request;
    if (error instanceof ApiError) {
      sendError(reply, error);
      return;
    }
    const err = error as Error & { statusCode?: number };
    const status = err.statusCode;
    if (status === 400 || status === 404) {
      sendError(reply, new ApiError(status, status === 400 ? "invalid_request" : "not_found", err.message));
      return;
    }
    app.log.error(err);
    reply.status(500).send({ error: { code: "internal_error", message: "internal error" } });
  });

  app.get("/v1/photos/:id/chunks", async request => {
    const id = parseBase64url(param(request, "id"), "id")!;
    const rows = db.all<{data: Uint8Array}>("SELECT data FROM photo_chunks WHERE id=? ORDER BY position LIMIT 20", id);
    return { chunks: rows.map(row => toBase64url(row.data)) };
  });
  app.get("/v1/collections", async request => {
    const owner = parseAddress(query(request, "owner"), "owner", false), viewer = parseAddress(query(request, "viewer"), "viewer", false);
    const kind = parseInteger(query(request, "kind"), "kind") ?? 1, after = query(request, "after") ?? "";
    const rows = db.all<{id: string; data_json: string}>(`SELECT c.id,c.data_json FROM photo_collections c WHERE c.kind=? AND c.closed=0 AND c.id>? AND (?='' OR c.owner=?) AND (c.audience=0 OR EXISTS(SELECT 1 FROM collection_members m WHERE m.id=c.id AND m.account=?)) ORDER BY c.id LIMIT 51`, kind, after, owner ?? "", owner ?? "", viewer ?? "");
    return { items: rows.slice(0,50).map(r => ({ id: r.id, ...JSON.parse(r.data_json) })), next: rows.length > 50 ? rows[49]!.id : undefined };
  });
  app.get("/v1/collections/:id/items", async request => {
    const id = parseBase64url(param(request,"id"),"id")!, after = query(request,"after") ?? "";
    const rows = db.all<{id: string; data_json: string}>("SELECT id,data_json FROM album_items WHERE collection_id=? AND removed=0 AND id>? ORDER BY id LIMIT 51", id, after);
    return { items: rows.slice(0,50).map(r => ({ id: r.id, ...JSON.parse(r.data_json) })), next: rows.length > 50 ? rows[49]!.id : undefined };
  });
  app.get("/v1/collections/:id/posts", async request => q.collectionPosts(db, parseBase64url(param(request,"id"),"id")!, parseCursor(query(request,"cursor")), parseLimit(query(request,"limit"),20,50), parseAddress(query(request,"viewer"),"viewer",false)));

  app.get("/", async () => ({ name: "@osp/indexer", version: config.version, api: "v1", status: "/v1/status" }));
  app.get("/health", async (request, reply) => {
    void request;
    const status = statusView(options);
    return reply.status(status.healthy ? 200 : 503).send({ healthy: status.healthy });
  });

  app.get("/v1/status", async () => statusView(options));
  // Encrypted bytes and public metadata only. Clients verify commitments through RPC.
  app.get("/v1/conversations/:account", async request => {
    const account=parseAddress(param(request,"account"),"account")!;
    const limit=parseLimit(query(request,"limit"),50,100);
    const before=query(request,"before");
    if(before && !/^\d{1,20}$/.test(before)) throw new ApiError(400,"invalid_request","invalid timestamp");
    const rows=db.all("SELECT data_json FROM conversations WHERE (a=? OR b=?) AND (? IS NULL OR CAST(updated_at AS INTEGER) < CAST(? AS INTEGER)) ORDER BY CAST(updated_at AS INTEGER) DESC, a, b LIMIT ?",account,account,before??null,before??null,limit);
    return {items:rows.map(row=>JSON.parse(String(row.data_json)))};
  });
  app.get("/v1/messages/:account/:peer", async request => {
    const account=parseAddress(param(request,"account"),"account")!,peer=parseAddress(param(request,"peer"),"peer")!;
    const limit=parseLimit(query(request,"limit"),30,100),before=query(request,"before");
    if(before && !/^\d{1,20}$/.test(before)) throw new ApiError(400,"invalid_request","invalid sequence");
    const rows=db.all("SELECT * FROM direct_messages WHERE ((sender=? AND recipient=?) OR (sender=? AND recipient=?)) AND (? IS NULL OR (length(sequence)<length(?) OR (length(sequence)=length(?) AND sequence<?))) ORDER BY length(sequence) DESC, sequence DESC LIMIT ?",account,peer,peer,account,before??null,before??null,before??null,before??null,limit+1);
    const page=rows.slice(0,limit);
    return {items:page.map(row=>({...JSON.parse(String(row.data_json)),envelope:toBase64url(row.envelope as Uint8Array),txId:row.tx_id})),nextBefore:rows.length>limit?String(page[page.length-1]!.sequence):null};
  });
  // A shared wakeup signal, without a profile, device, or conversation subscription.
  app.get("/v2/private/updates", async (request, reply) => {
    const after = query(request, "cursor");
    if (after && !/^[a-f0-9]{64}$/.test(after)) throw new ApiError(400, "invalid_request", "invalid update cursor");
    const controller = new AbortController();
    const disconnected = () => controller.abort();
    reply.raw.once("close", disconnected);
    reply.header("Cache-Control", "no-store");
    try { return await privateUpdates.wait(after, controller.signal); }
    finally { reply.raw.removeListener("close", disconnected); }
  });
  // One shared invitation log, no recipient-specific inbox identifiers in the URL.
  app.get("/v2/private/packets", async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    const actor = parseAddress(query(request,"actor"),"actor",false);
    const peer = parseAddress(query(request,"peer"),"peer",false);
    if (!!actor !== !!peer) throw new ApiError(400,"invalid_request","supply both aliases or neither");
    const after = query(request,"after") ?? "0", limit = parseLimit(query(request,"limit"),50,100);
    if (!/^(0|[1-9][0-9]{0,19})$/.test(after)) throw new ApiError(400,"invalid_request","invalid sequence");
    const filter = actor ? "((actor=? AND peer=?) OR (actor=? AND peer=?))" : "peer=''";
    const binds = actor ? [actor,peer!,peer!,actor] : [];
    const rows = db.all(`SELECT * FROM private_packets WHERE ${filter} AND (length(sequence)>length(?) OR (length(sequence)=length(?) AND sequence>?)) ORDER BY length(sequence), sequence LIMIT ?`, ...binds,after,after,after,limit+1);
    const page = rows.slice(0,limit);
    return { items: page.map(row=>({...JSON.parse(String(row.data_json)),envelope:toBase64url(row.envelope as Uint8Array),txId:row.tx_id})), more: rows.length>limit };
  });

  app.get("/v1/token/:account/activity", async request => {
    const account=parseAddress(param(request,"account"),"account")!;
    const limit=parseLimit(query(request,"limit"),30,100);
    const rows=db.all("SELECT * FROM token_activity WHERE actor=? OR recipient=? ORDER BY height DESC,tx_index DESC,sequence DESC LIMIT ?",account,account,limit);
    return {items:rows.map(row=>({kind:row.kind,...JSON.parse(String(row.data_json)),txId:row.tx_id}))};
  });

  app.get("/v1/promotions", async request => {
    const viewer = parseAddress(query(request,"viewer"),"viewer",false);
    const scope = query(request,"scope") ?? "public";
    if (!["public","friends","all"].includes(scope)) throw new ApiError(400,"invalid_request","invalid scope");
    return { items: q.promotions(db,viewer,scope as q.FeedScope) };
  });
  app.get("/v1/token/:account/rewards", async request => {
    const account = parseAddress(param(request,"account"),"account")!;
    const after = parseBase64url(query(request,"cursor"),"cursor",false) ?? "";
    return q.pendingRewards(db,account,after,parseLimit(query(request,"limit"),20,50));
  });
  app.get("/v1/token/settlements/due", async (request, reply) => {
    const cursor = query(request, "cursor");
    const match = cursor?.match(/^([1-9]\d{0,19})\.([A-Za-z0-9_-]{43,87}={0,2})$/);
    if (cursor && !match) throw new ApiError(400, "invalid_cursor", "invalid settlement cursor");
    reply.header("Cache-Control", "no-store");
    return q.dueSettlements(db, match?.[1] ?? "", match?.[2] ?? "", parseLimit(query(request, "limit"), 25, 100));
  });

  // Every data route requires a deployment.
  app.addHook("onRequest", async (request, reply) => {
    if (config.deployment) return;
    if ((!request.url.startsWith("/v1/") && !request.url.startsWith("/v2/")) || request.url.startsWith("/v1/status")) return;
    sendError(reply, new ApiError(503, "not_deployed", config.deploymentError ?? `no deployment manifest for network ${config.network}`));
  });

  app.get("/v1/people", async (request) => {
    const search = (query(request, "query") ?? "").trim();
    if (search.length > 64) throw new ApiError(400, "invalid_request", "query must be at most 64 characters");
    const limit = parseLimit(query(request, "limit"), 20, 100);
    // With no nickname to match, choose the page before fetching profile bodies.
    // Opening People must not download every hosted profile in the network.
    if (!loadContent || !search) return { items: q.searchPeople(db, search, limit) };
    const directory = await hydrateResponse(request, q.profileDirectory(db));
    return { items: searchPeople(directory, search, limit) };
  });

  app.get("/v1/profiles", async (request) => {
    const search = query(request, "query") ?? "";
    if (search.length > 64 || !/^[1-9A-HJ-NP-Za-km-z]*$/.test(search)) {
      throw new ApiError(400, "invalid_request", "query must be a Base58 address prefix");
    }
    const limit = parseLimit(query(request, "limit"), 20, 100);
    return { items: q.searchProfiles(db, search, limit) };
  });

  app.get("/v1/profiles/:account", async (request, reply) => {
    const account = parseAddress(param(request, "account"), "account")!;
    const profile = q.getProfile(db, account);
    if (!profile) return sendError(reply, new ApiError(404, "not_found", "identity not registered"));
    return profile;
  });

  app.get("/v1/accounts/:account/devices", async (request) => {
    const account = parseAddress(param(request, "account"), "account")!;
    return { items: q.devicesFor(db, account) };
  });

  app.get("/v1/graph/:account", async (request) => {
    const account = parseAddress(param(request, "account"), "account")!;
    return q.getGraph(db, account);
  });

  app.get("/v1/feed", async (request) => {
    const viewer = parseAddress(query(request, "viewer"), "viewer", false);
    const scopeRaw = query(request, "scope") ?? "public";
    if (scopeRaw !== "public" && scopeRaw !== "friends" && scopeRaw !== "all") {
      throw new ApiError(400, "invalid_request", "scope must be public, friends or all");
    }
    if (scopeRaw === "friends" && !viewer) throw new ApiError(400, "invalid_request", "viewer is required for scope=friends");
    const media = query(request, "media");
    if (media !== undefined && media !== "image" && media !== "video") throw new ApiError(400, "invalid_request", "invalid media filter");
    return q.feed(db, {
      ...(media && { media }),
      ...(viewer && { viewer }),
      scope: scopeRaw,
      ...(query(request, "cursor") !== undefined && { cursor: parseCursor(query(request, "cursor")) }),
      limit: parseLimit(query(request, "limit"), 20, 100),
    });
  });

  app.get("/v2/feed", async (request) => {
    const viewer = parseAddress(query(request, "viewer"), "viewer", false);
    const scope = query(request, "scope") ?? "public";
    if (scope !== "all" && scope !== "friends" && scope !== "public") throw new ApiError(400, "invalid_request", "invalid feed scope");
    if (scope === "friends" && !viewer) throw new ApiError(400, "invalid_request", "viewer is required for scope=friends");
    return timeline(db, { viewer, scope, cursor: parseCursor(query(request, "cursor")), limit: parseLimit(query(request, "limit"), 20, 100) });
  });

  app.get("/v1/accounts/:account/posts", async (request) => {
    const account = parseAddress(param(request, "account"), "account")!;
    const viewer = parseAddress(query(request, "viewer"), "viewer", false);
    const media = query(request, "media");
    if (media !== undefined && media !== "video" && media !== "image") throw new ApiError(400, "invalid_request", "invalid media filter");
    return q.accountPosts(db, account, parseCursor(query(request, "cursor")), parseLimit(query(request, "limit"), 20, 100), viewer, media);
  });

  app.get("/v1/music/:id/engagement", async (request) => {
    const id = parseBase64url(param(request, "id"), "id")!;
    const bytes = Buffer.from(id, "base64url");
    if (bytes.length !== 32 || toBase64url(bytes) !== id) throw new ApiError(400, "invalid_request", "invalid song id");
    const viewer = parseAddress(query(request, "viewer"), "viewer", false);
    const commentId = parseBase64url(query(request, "comment"), "comment", false);
    const comment = commentId ? Buffer.from(commentId, "base64url") : undefined;
    if (comment && (comment.length !== 32 || toBase64url(comment) !== commentId)) throw new ApiError(400, "invalid_request", "invalid comment id");
    const target = toBase64url(musicEngagementId(bytes, comment));
    return { appreciationEarned: db.get<{amount: string}>("SELECT amount FROM appreciation_earnings WHERE post_id=?", target)?.amount ?? "0", reactions: q.reactionSummary(db, target, viewer), economy: q.postEconomy(db, target, viewer) };
  });

  app.get("/v1/posts/:postId", async (request, reply) => {
    const postId = parseBase64url(param(request, "postId"), "postId")!;
    const viewer = parseAddress(query(request, "viewer"), "viewer", false);
    const post = q.getPost(db, postId, viewer);
    if (!post) return sendError(reply, new ApiError(404, "not_found", "post not found"));
    return post;
  });

  app.get("/v1/posts/:postId/replies", async (request, reply) => {
    const postId = parseBase64url(param(request, "postId"), "postId")!;
    if (!q.postExists(db, postId)) return sendError(reply, new ApiError(404, "not_found", "post not found"));
    const viewer = parseAddress(query(request, "viewer"), "viewer", false);
    return q.replies(db, postId, parseCursor(query(request, "cursor")), parseLimit(query(request, "limit"), 20, 100), viewer);
  });

  app.get("/v1/notifications/:account", async (request) => {
    const account = parseAddress(param(request, "account"), "account")!;
    const since = parseInteger(query(request, "since"), "since");
    return q.notifications(db, account, since, parseLimit(query(request, "limit"), 50, 200));
  });

  app.get("/v1/keys/:account", async (request) => {
    const account = parseAddress(param(request, "account"), "account")!;
    const author = parseAddress(query(request, "author"), "author", false);
    const audienceId = parseBase64url(query(request, "audienceId"), "audienceId", false);
    const epoch = parseInteger(query(request, "epoch"), "epoch");
    const limit = parseLimit(query(request, "limit"), 500, 2000);
    return {
      items: q.keysFor(db, account, {
        ...(author && { author }),
        ...(audienceId !== undefined && { audienceId }),
        ...(epoch !== undefined && { epoch }),
        limit,
      }),
    };
  });

  app.get("/v1/audiences/:author", async (request) => {
    const author = parseAddress(param(request, "author"), "author")!;
    const audienceId = parseBase64url(query(request, "audienceId"), "audienceId", false) ?? "";
    return q.audienceView(db, author, audienceId);
  });

  app.get("/v1/communities/:id", async (request, reply) => {
    const id = parseBase64url(param(request, "id"), "id")!;
    const community = q.getCommunity(db, id);
    if (!community) return sendError(reply, new ApiError(404, "not_found", "community not found"));
    return community;
  });

  app.get("/v1/labels", async (request) => {
    const postId = parseBase64url(query(request, "postId"), "postId", false);
    const communityId = parseBase64url(query(request, "communityId"), "communityId", false);
    if (postId === undefined && communityId === undefined) throw new ApiError(400, "invalid_request", "postId or communityId is required");
    const limit = parseLimit(query(request, "limit"), 100, 500);
    return { items: q.labelsQuery(db, { ...(postId !== undefined && { postId }), ...(communityId !== undefined && { communityId }) }, limit) };
  });

  app.get("/v1/sponsors", async () => ({ items: q.sponsors(db) }));

  app.get("/v1/registry", async () => ({ items: q.registryEntries(db) }));

  app.get("/v1/events", async (request) => {
    const fromHeight = parseInteger(query(request, "fromHeight"), "fromHeight") ?? config.startHeight;
    const limit = parseLimit(query(request, "limit"), 100, 1000);
    return q.eventsFrom(db, fromHeight, limit);
  });

  app.get("/v1/conformance/state-hash", async (request, reply) => {
    const height = parseInteger(query(request, "height"), "height");
    const view = q.stateHashAt(db, height);
    if (!view) return sendError(reply, new ApiError(404, "not_found", height === undefined ? "nothing indexed yet" : `height ${height} is not indexed`));
    return view;
  });

  return app;
}
