/**
 * The message contract between the service worker and its clients (side panel, options page,
 * content scripts). Every message is `{ type, payload? }`; every response is a `Reply`.
 * Content scripts may send audience-selected `crosspost.publish`, legacy draft proposals and `feed.request`.
 */
import { POST_TEXT_MAX_CHARACTERS, type CrossPostRecord, type IndexedPostEconomy } from "@osp/sdk";

export interface Message<T extends string = string, P = unknown> {
  type: T;
  payload?: P;
}

export type Reply<T = unknown> = { ok: true; result: T } | { ok: false; error: { code: string; message: string } };

export const CONTENT_SCRIPT_TYPES = ["crosspost.propose", "crosspost.publish", "crosspost.facebookComplete", "crosspost.xPrepare", "crosspost.xComplete", "feed.request", "adapter.preferences"] as const;
export type ContentScriptType = (typeof CONTENT_SCRIPT_TYPES)[number];

/** Bounded JSON requests, including a 100,000-character text with JSON escaping. */
export const MAX_MESSAGE_BYTES = 768 * 1024;
/**
 * Composer text ceiling. Hosted posts carry long text through an authenticated
 * R2 reference; chain-only networks retain the 4096-byte envelope checks.
 */
export const MAX_POST_CHARS = POST_TEXT_MAX_CHARACTERS;

// ---------------------------------------------------------------------------
// Vault / identity
// ---------------------------------------------------------------------------

export type VaultStatus = "empty" | "locked" | "unlocked";
export type VaultMode = "owner" | "device";

export interface DeviceInfo {
  address: string;
  capabilities: number;
  /** ms timestamp (decimal string) */
  expiresAt: string;
  authorizedAt: number;
  txId?: string;
  label: string;
}

export interface VaultStatusView {
  status: VaultStatus;
  account?: string;
  /** owner: the vault still holds the identity seed; device: only the device key + encryption secret. */
  mode?: VaultMode;
  device?: DeviceInfo;
  /** The device was authorized on chain (locally recorded; `device.status` re-checks the chain). */
  deviceAuthorized: boolean;
  /** Whether the unlocked session can sign as the owner (needed to authorize a device). */
  ownerAvailable: boolean;
  encryptionPublicKey?: string;
  network: { name: string; deployed: boolean; message?: string; indexerUrl: string };
  pending: number;
  lastActivity?: number;
  autoLockMinutes: number;
}

export interface DeviceStatusView {
  device?: string;
  registered: boolean;
  authorized: boolean;
  revoked?: boolean;
  expired?: boolean;
  epochMismatch?: boolean;
  expiresAt?: string;
  capabilities?: number;
  checkedAt: number;
  message: string;
}

// ---------------------------------------------------------------------------
// Feed
// ---------------------------------------------------------------------------

export type FeedScope = "public" | "friends";

export type PostContentStatus = "plain" | "decrypted" | "tombstone" | "hidden" | "unavailable" | "no-key" | "locked" | "error";

export interface FeedItem {
  quotePostId?: string;
  quoteVersion?: string;
  replyTo?: string;
  collectionId?: string;
  shareWith?: string[];
  pollView?: import("@osp/sdk").PollView;
  viewerReaction?: number;
  poll?: import("@osp/sdk").PollRecord;
  contentHash?: string;
  economy?: IndexedPostEconomy;
  promoted?: { nonce: string; opportunity: string };
  postId: string;
  author: string;
  authorName?: string;
  authorAvatarHash?: string;
  viewer?: string;
  audience: number;
  epoch: number;
  createdAt: string;
  versionNumber: number;
  status: PostContentStatus;
  text?: string;
  media?: FeedMedia[];
  liked?: boolean;
  externalRef?: string;
  message?: string;
  reactions: number;
  hearts?: number;
  appreciationEarned?: string;
  replyCount: number;
  labels: Array<{ communityId: string; label: string; reason: string }>;
}

/** Descriptors only: private attachment keys never leave the worker. */
export interface FeedMedia {
  mime?: string; locations?: string[]; alt_text?: string; size?: string;
  contentHash?: string; encrypted?: boolean; poster?: FeedMedia;
}
export interface EmbeddedMedia { data: string; mime: string; url?: string }

export interface FeedPage {
  items: FeedItem[];
  nextCursor: string | null;
  notice?: string;
}

// ---------------------------------------------------------------------------
// Cross-posting
// ---------------------------------------------------------------------------

export type Adapter = "facebook" | "x" | "generic" | "sidepanel";

export interface StoredCrossPost extends CrossPostRecord {
  /** Which adapter created the attempt. `sidepanel` posts have no host side. */
  adapter: Adapter;
  author?: string;
  /** Plaintext draft; dropped once the Koinos side succeeded. */
  text?: string;
  /** Page the attempt came from (Facebook composer URL or the shared page). */
  url?: string;
  /**
   * The user activated the host's submit control before proposing. Informational only: the host
   * side stays `pending` until the user marks it posted (with the post link) or failed.
   */
  hostSubmitted?: boolean;
  awaitingX?: boolean;
  awaitingFacebook?: boolean;
  facebookTabId?: number;
  facebookPostUrl?: string;
  xTabId?: number;
  xPostUrl?: string;
  title?: string;
  createdAt: number;
  /** hex sha256 of the envelope of the latest Koinos attempt (known before the node answers). */
  contentHash?: string;
  versionNumber?: number;
  sequence?: string;
  epoch?: number;
  /**
   * hex post id the latest Koinos attempt would create (computed before submission). Becomes
   * `postId` only once the chain or the indexer confirms it; a retry recomputes it.
   */
  expectedPostId?: string;
  /** Transaction id of a Koinos attempt whose outcome is unknown; adopted as `koinosTxId` when the lookup confirms `expectedPostId`. */
  pendingTxId?: string;
  blockHeight?: string;
  proof?: { manifestHash: string; txId: string; recordedAt: number; outcome: number };
  proofError?: string;
}

export type QueueAction = "confirm" | "retry" | "reconcile" | "markHostPosted" | "markHostFailed" | "recordProof" | "discard";

export interface ProposePayload {
  hostSite: "facebook";
  text: string;
  attemptId: string;
  url: string;
  /** The user activated the host's submit control (the host publication was initiated by the user). */
  submitted: boolean;
  /** navigator.userActivation.isActive at send time. */
  userGesture: boolean;
}

export interface HostPublishPayload extends ProposePayload {
  audience: number;
}

export interface PublishReply {
  attemptId: string;
  status: "published" | "pending" | "failed";
  message: string;
  awaitingX?: boolean;
  awaitingFacebook?: boolean;
  profileUrl?: string;
}

export interface CreatePayload {
  text: string;
  audience: number;
  adapter: "sidepanel" | "generic";
  url?: string;
  title?: string;
}

export interface FeedRequestReply {
  enabled: boolean;
  /** Only public identifiers cross into the host page. Content stays inside extension frames. */
  items: Array<{ postId: string }>;
  nextCursor: string | null;
  notice?: string;
}

// ---------------------------------------------------------------------------
// Settings / adapters
// ---------------------------------------------------------------------------

export interface AdapterStatusView {
  x: { wanted: boolean; granted: boolean; registered: boolean; attachmentWarning?: string };
  facebook: { wanted: boolean; granted: boolean; registered: boolean; attachmentWarning?: string };
  feedInsertion: boolean;
}

export interface SettingsView {
  settings: import("./settings").Settings;
  resolved: { network: string; deployed: boolean; deploymentMessage?: string; chainId?: string; rpcUrls: string[]; indexerUrl: string; sponsorUrls: string[] };
  networks: string[];
}

export interface PageInfo {
  url?: string;
  title?: string;
  message?: string;
}
