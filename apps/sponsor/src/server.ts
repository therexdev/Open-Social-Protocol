import { ManaBudget } from "./manaBudget.js";
import { RewardSettler, type RewardSettlementStatus } from "./rewardSettlement.js";
import { musicAllowance } from "./music.js";
/**
 * Sponsor HTTP service (docs/sponsor-api.md): discovery, prepare, sponsor, utilization.
 *
 * `SponsorService` holds the policy, validation context, quota store and RPC provider;
 * `createServer` wraps it in Fastify. Both are fully injectable so tests run offline with a
 * fake provider and a synthetic deployment.
 */
import Fastify, { type FastifyError, type FastifyInstance, type FastifyServerOptions } from "fastify";
import { createHash } from "node:crypto";
import cors from "@fastify/cors";
import type { PublicationJobDeps } from "./publicationJobs.js";
import { registerMediaRoutes } from "./media.js";
import {
  JsonRpcProvider as Provider,
  NETWORKS,
  NATIVE_TRANSFER_ENTRY,
  resolveNativeToken,
  ProtocolClient,
  isPendingAccountResourcesError,
  musicOperationUnits,
  contractAddresses,
  isAddress,
  fromBase64url,
  toBase64url,
  verifyPrivateStatement,
  signSponsorDiscovery,
  privateConfirmationDepth,
  privateConfirmationHeight,
  type Deployment,
  type OperationJson,
  type ProviderInterface,
  type Signer,
  type SponsorDiscovery,
  type SponsorErrorCategory,
  type TransactionJson,
  type TransactionReceipt,
} from "@osp/sdk";
import { SPONSOR_VERSION, type SponsorConfig } from "./config.js";
import { buildAllowlist, discoveryPolicy, Allowlist, actorField, deviceMaySign, type PolicyLimits } from "./policy.js";
import { QuotaStore, type UtilizationReport } from "./quota.js";
import { SponsorRefusal, validateOperations, validateTransaction, type ValidationContext, type ValidatedTransaction } from "./validate.js";
import { CHAT_GROUPS_ABI } from "@osp/sdk";

export type ServiceState = "serving" | "not_deployed" | "invalid_deployment" | "no_key";

export interface SponsorServiceOptions {
  config: SponsorConfig;
  /** Parsed manifest; undefined when `deployments/<network>.json` does not exist yet. */
  deployment?: Deployment | undefined;
  /** Where the manifest was looked for (reported by /healthz). */
  deploymentPath?: string | undefined;
  /** Manifest parse error, if any. */
  deploymentError?: string | undefined;
  /** Sponsor (payer) key; undefined when `OSP_SPONSOR_WIF` is not set. */
  signer?: Signer | undefined;
  /** RPC provider; defaults to koilib `Provider(deployment.rpc)`. */
  provider?: ProviderInterface | undefined;
  /** Quota store; defaults to the SQLite file from the config. */
  quota?: QuotaStore | undefined;
  now?: (() => number) | undefined;
  /** Bound HTTP waiting, not the serialized chain submission. Default 1500 ms. */
  allocationResponseWaitMs?: number;
}

export interface StatusReport {
  features: { clipUploads: number; walletTransfers: number; musicUploads: number; musicBatching: number; privateMessaging: 2; messagingNonceOrdering: 1; messagingFastConfirmation: 1; messagingResponsiveAllocation: 1; pendingResourceRefusal: 1; paidMembershipMana: 1 };
  rewardSettlement: RewardSettlementStatus;
  ok: boolean;
  state: ServiceState;
  message: string;
  version: string;
  network: string;
  sponsor: string | null;
  chainId: string | null;
  rpc: string[];
  deploymentPath: string | null;
  endpoint: string;
  policy: PolicyLimits;
  allowed: string[];
}

export interface SponsorResponse {
  transaction: TransactionJson;
  receipt: TransactionReceipt;
}

function stateMessage(state: ServiceState, options: SponsorServiceOptions): string {
  switch (state) {
    case "serving":
      return "serving";
    case "not_deployed":
      return `not deployed: no deployment manifest for network "${options.config.network}"${options.deploymentPath ? ` at ${options.deploymentPath}` : ""} (run the deploy-testnet workflow or npm run deploy:testnet)`;
    case "invalid_deployment":
      return `invalid deployment manifest${options.deploymentPath ? ` at ${options.deploymentPath}` : ""}: ${options.deploymentError ?? "unknown error"}`;
    case "no_key":
      return "no sponsor key: set OSP_SPONSOR_WIF to the payer's private key";
  }
}

/** Turns a koilib provider failure into a refusal: chain rejections are 400, transport failures 503. */
export function classifySendError(error: unknown): SponsorRefusal {
  const message = error instanceof Error ? error.message : String(error);
  let parsed: Record<string, unknown> | undefined;
  try {
    const value: unknown = JSON.parse(message);
    if (value && typeof value === "object") parsed = value as Record<string, unknown>;
  } catch {
    parsed = undefined;
  }
  const logs = Array.isArray(parsed?.logs) ? (parsed.logs as unknown[]).map(String) : undefined;
  const text = typeof parsed?.error === "string" ? parsed.error : message;
  const rejected = logs !== undefined || /revert|nonce|authoriz|signature|rc_limit|rc limit|resource|mana|merkle|chain.?id|duplicate|already|invalid|failed to apply/i.test(text);
  if (rejected) {
    return new SponsorRefusal("invalid_transaction", `chain rejected the transaction: ${text}`, logs ? { logs } : undefined);
  }
  return new SponsorRefusal("temporarily_unavailable", `rpc failure: ${text}`);
}

function stripWait(tx: TransactionJson): TransactionJson {
  return {
    ...(tx.id !== undefined && { id: tx.id }),
    ...(tx.header !== undefined && { header: tx.header }),
    ...(tx.operations !== undefined && { operations: tx.operations }),
    ...(tx.signatures !== undefined && { signatures: tx.signatures }),
  };
}

export class SponsorService {
  readonly config: SponsorConfig;
  readonly state: ServiceState;
  readonly deployment: Deployment | undefined;
  readonly signer: Signer | undefined;
  /** Sponsor (payer) address, when a key is configured. */
  readonly address: string | undefined;
  readonly provider: ProviderInterface | undefined;
  readonly client: ProtocolClient | undefined;
  allowlist: Allowlist | undefined;
  readonly limits: PolicyLimits;
  readonly quota: QuotaStore;
  readonly mana?: ManaBudget;
  private manaTimer?: ReturnType<typeof setInterval>;
  private manaReconciliation: { lastCompletedAt?: string; lastError?: string } = {};
  private readonly options: SponsorServiceOptions;
  private readonly now: () => number;
  private discoveryDoc: Promise<SponsorDiscovery> | undefined;
  private payerQueue: Promise<void> = Promise.resolve();
  readonly rewards: RewardSettler | undefined;
  private allocationJobs = new Map<string, Promise<{ grantId: string; pending: boolean }>>();
  private closing = false;
  private clipUploads = 0;

  constructor(options: SponsorServiceOptions) {
    this.options = options;
    this.config = options.config;
    this.now = options.now ?? Date.now;
    const c = options.config;
    this.limits = {
      version: c.policyVersion,
      maxBytesPerOp: c.maxBytesPerOp,
      maxRcPerOp: c.maxRcPerOp,
      maxOpsPerTx: c.maxOpsPerTx,
      dailyOps: c.dailyOps,
      ...(c.dailyManaRc && { dailyManaRc: c.dailyManaRc }),
      burstOps: c.burstOps,
      burstWindowSec: c.burstWindowSec,
    };
    if (c.network === "mainnet" && (!c.dailyManaRc || options.deployment?.network !== "mainnet" || options.deployment?.chainId !== NETWORKS.mainnet.expectedChainId || options.deployment?.economy !== "token-free" || c.autoSettleRewards)) throw new Error("Mainnet launch requires the pinned mainnet deployment, token-free mode, daily Mana cap and disabled rewards");
    this.quota =
      options.quota ??
      new QuotaStore({ path: c.dbPath, limits: { dailyOps: c.dailyOps, burstOps: c.burstOps, burstWindowSec: c.burstWindowSec }, now: this.now });
    if (c.dailyManaRc && options.deployment && options.signer) this.mana = new ManaBudget(c.dbPath === ":memory:" ? ":memory:" : `${c.dbPath}.mana`, `${options.deployment.chainId}:${options.deployment.contracts.identity.address}:${options.signer.getAddress()}`, c.dailyManaRc);
    this.deployment = options.deployment;
    this.signer = options.signer;
    this.address = options.signer?.getAddress();
    if (!options.deployment) {
      this.state = options.deploymentError ? "invalid_deployment" : "not_deployed";
    } else if (!options.signer) {
      this.state = "no_key";
    } else {
      this.state = "serving";
    }
    if (options.deployment) {
      // The allowlist only needs the deployment; build it even without a key so /healthz can show it.
      this.allowlist = buildAllowlist(options.deployment, c.allowlist);
      if (c.chatGroups) this.allowlist = new Allowlist([...this.allowlist.entries, { contract: "chat_groups", address: c.chatGroups.contract, method: "apply", entryPoint: CHAT_GROUPS_ABI.methods.apply!.entry_point }]);
      this.provider = options.provider ?? new Provider(options.deployment.rpc);
      this.client = new ProtocolClient({ rpc: this.provider, deployment: options.deployment });
      if (c.autoSettleRewards && this.signer) {
        this.rewards = new RewardSettler(this.client, this.signer, c, job => this.withPayerNonce(job));
      }
    }
  }

  /** Resolve native KOIN from the deployed music contract before discovery/registration. */
  async initializeMusic(): Promise<void> {
    if (!this.client || !this.allowlist) return;
    const config = (await this.client.reads.publications.get_music_config())?.value;
    if (!config || ![1, 2, 3].includes(config.version) || !isAddress(config.native_token)) throw new Error("Music contract update is not available");
    if (!this.allowlist.entries.some(e => e.contract === "publications" && e.method === "begin_music")) return;
    this.clipUploads = config.clip_version === 1 && config.enabled && config.recipient === this.address ? 1 : 0;
    if (this.deployment?.economy === "token-free") return;
    this.allowlist = new Allowlist([...this.allowlist.entries.filter(e => e.contract !== "native" || e.method !== "approve"), {contract: "native", address: config.native_token, method: "approve", entryPoint: 0x74e21680}]);
    this.discoveryDoc = undefined;
  }

  /** Resolve from this chain's name service; never trust a user-supplied token address. */
  async initializeWallet(): Promise<void> {
    // A custom allowlist remains restrictive. OSAT can be opted in with token:transfer;
    // native wallet sponsorship is enabled only with the default platform policy.
    if (!this.client || !this.allowlist || this.config.allowlist || (this.deployment?.economy === "token-free" && !this.deployment.appreciation)) return;
    const address = await resolveNativeToken(this.client);
    if (this.deployment?.appreciation) {
      const config = (await this.client.reads.token.get_appreciation_config({}))?.value;
      if (config?.version !== 1 || config.native_token !== address || config.identity !== this.deployment.contracts.identity.address || config.publications !== this.deployment.contracts.publications.address) throw new Error("OSAT appreciation configuration mismatch");
      this.allowlist = new Allowlist([...this.allowlist.entries, { contract: "native", address, method: "approve", entryPoint: 0x74e21680 }]);
    }
    this.allowlist = new Allowlist([...this.allowlist.entries.filter(e => e.contract !== "native" || e.method !== "transfer"), { contract: "native", address, method: "transfer", entryPoint: NATIVE_TRANSFER_ENTRY }]);
    this.discoveryDoc = undefined;
  }

  /** Throws `temporarily_unavailable` unless the service has a deployment and a key. */
  private serving(): { deployment: Deployment; signer: Signer; sponsor: string; provider: ProviderInterface; client: ProtocolClient; allowlist: Allowlist } {
    if (this.state !== "serving" || !this.deployment || !this.signer || !this.address || !this.provider || !this.client || !this.allowlist) {
      throw new SponsorRefusal("temporarily_unavailable", stateMessage(this.state, this.options));
    }
    return { deployment: this.deployment, signer: this.signer, sponsor: this.address, provider: this.provider, client: this.client, allowlist: this.allowlist };
  }

  private context(): ValidationContext {
    const { deployment, sponsor, client, allowlist } = this.serving();
    return {
      sponsor,
      chainId: deployment.chainId,
      contracts: client.contracts,
      allowlist,
      limits: { maxBytesPerOp: this.limits.maxBytesPerOp, maxRcPerOp: this.limits.maxRcPerOp, maxOpsPerTx: this.limits.maxOpsPerTx },
      ownerOf: async (account) => (await client.reads.identity.get_identity({ account }))?.value?.owner,
      chatGroups: this.config.chatGroups,
      now: this.now,
    };
  }

  /** A self-paid transaction uses the sponsor nonce through inclusion. Regular user
   * sponsorship has a separate nonce per payee and does not join this queue. */
  withPayerNonce<T>(submit: () => Promise<T>): Promise<T> {
    const job = this.payerQueue.then(() => {
      if (this.closing) throw new SponsorRefusal("temporarily_unavailable", "Sponsor is restarting");
      return submit();
    });
    this.payerQueue = job.then(() => undefined, () => undefined);
    return job;
  }

  /** Never copy the request's profile proof or reservation id into the grant transaction. */
  async allocatePrivateUsage(input: unknown): Promise<{ grantId: string; pending: boolean }> {
    if (this.closing) throw new SponsorRefusal("temporarily_unavailable", "Sponsor is restarting; retry this same reservation");
    const { client, sponsor, signer, deployment, provider } = this.serving();
    const body = input as { reservationId?: unknown; actor?: unknown; signature?: unknown };
    if (!body || typeof body.reservationId !== "string" || !/^[A-Za-z0-9_-]{43}=$/.test(body.reservationId) ||
      typeof body.actor !== "string" || !isAddress(body.actor) || typeof body.signature !== "string" || body.signature.length > 100) {
      throw new SponsorRefusal("invalid_transaction", "Invalid private allocation request");
    }
    const reservationId = body.reservationId, actor = body.actor;
    if (toBase64url(fromBase64url(reservationId)) !== reservationId) throw new SponsorRefusal("invalid_transaction", "Noncanonical reservation id");
    const reservation = (await client.reads.messaging.get_private_reservation({ reservation_id: fromBase64url(reservationId) }))?.value;
    if (!reservation || reservation.sponsor !== sponsor || reservation.units < 1 || reservation.units > 20) throw new SponsorRefusal("invalid_transaction", "No matching usage reservation");
    const owner = (await client.reads.identity.get_identity({ account: reservation.account }))?.value?.owner;
    const scope = { chainId: deployment.chainId, contract: deployment.contracts.messaging.address };
    // Authenticate every HTTP request, including retries joining an existing job.
    if (!owner || !verifyPrivateStatement(scope, "allocate", { reservationId, actor }, body.signature, owner)) throw new SponsorRefusal("invalid_signature", "Private allocation must be authorized by the reservation owner");
    const head = await provider.getHeadInfo();
    if (!reservation.block || BigInt(reservation.block) > privateConfirmationHeight(head, privateConfirmationDepth(deployment.network)))
      throw new SponsorRefusal("temporarily_unavailable", "Usage reservation is confirming; retry this same reservation");
    let grantId: string;
    try { grantId = this.quota.assignPrivateUsage(`${scope.chainId}:${scope.contract}:${sponsor}`, reservationId, actor); }
    catch { throw new SponsorRefusal("invalid_transaction", "This reservation was already assigned to another wallet"); }
    this.mana?.bindAlias(actor, reservation.account, owner);
    const existing = (await client.reads.messaging.get_private_grant({ grant_id: fromBase64url(grantId) }))?.value;
    if (existing) {
      if (existing.actor !== actor || existing.sponsor !== sponsor || existing.units !== reservation.units) throw new SponsorRefusal("invalid_transaction", "Private grant mismatch");
      return { grantId, pending: false };
    }
    let task = this.allocationJobs.get(grantId);
    if (!task) {
      // Bound queued work. Retries of an existing job never consume another slot
      // or quota reservation, and the assignment survives process restarts.
      if (this.allocationJobs.size >= 32) throw new SponsorRefusal("temporarily_unavailable", "Message allowance queue is busy; retry this same reservation");
      task = this.withPayerNonce(async () => {
        if (this.mana) {
          const op = await client.ops.messaging.allocate_private_usage({ sponsor, actor, grant_id: fromBase64url(grantId), units: reservation.units });
          const tx = await client.prepare([op], { payer: sponsor, payee: sponsor, rcLimit: this.limits.maxRcPerOp });
          const block = Number((await provider.getHeadInfo()).head_topology.height);
          const membership = await this.paidMembership(reservation.account);
          this.mana.reserve(tx.id!, reservation.account, String(tx.header!.rc_limit), block, this.now(), await provider.getAccountRc(sponsor), !!membership);
          let signed;
          try { signed = await signer.signTransaction(tx); } catch (e) { this.mana.releaseUnsent(tx.id!); throw e; }
          // An uncertain grant remains held; retries keep its durable grant id.
          try { await provider.sendTransaction(signed, true); await provider.wait(tx.id!, "byTransactionId", 20000); } catch { return { grantId, pending: true }; }
          return { grantId, pending: true };
        }
        const membership = await this.paidMembership(reservation.account);
        const held = this.quota.reserve(reservation.account, 1, this.now(), membership ? Number.MAX_SAFE_INTEGER : this.limits.dailyOps);
        if (!held.ok) throw new SponsorRefusal("quota_exceeded", held.message);
        try {
          const op = await client.ops.messaging.allocate_private_usage({ sponsor, actor, grant_id: fromBase64url(grantId), units: reservation.units });
          // Keep the payer nonce serialized through inclusion. Only the HTTP
          // wait is shortened; another grant never races an unmined predecessor.
          const result = await client.submit({ operations: [op], signer, sponsor: null, rcLimit: this.limits.maxRcPerOp, waitForReceipt: true, waitTimeoutMs: 20_000 });
          held.commit({ rcUsed: result.rcUsed });
          return { grantId, pending: true };
        } catch (error) {
          held.commit();
          throw classifySendError(error);
        }
      });
      this.allocationJobs.set(grantId, task);
      void task.then(() => this.allocationJobs.delete(grantId), () => this.allocationJobs.delete(grantId));
    }
    // A pending response acknowledges the saved assignment, NOT on-chain credit.
    // Clients verify the grant/allowance and retry the same reservation after a
    // timeout, restart, or reorg. The in-flight job outlives this HTTP request.
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([task, new Promise<{ grantId: string; pending: boolean }>(resolve => {
        timer = setTimeout(() => resolve({ grantId, pending: true }), this.options.allocationResponseWaitMs ?? 1500);
      })]);
    } finally { if (timer) clearTimeout(timer); }
  }

  private refuse(error: unknown): never {
    if (error instanceof SponsorRefusal) {
      this.quota.recordRefusal(error.category, this.now());
      throw error;
    }
    throw error;
  }

  status(): StatusReport {
    return {
      features: { clipUploads: this.clipUploads, walletTransfers: this.allowlist?.entries.some(e => e.contract === "native" && e.method === "transfer") && this.allowlist.entries.some(e => e.contract === "token" && e.method === "transfer") ? 1 : 0, musicBatching: 2, musicUploads: this.allowlist?.entries.some(e => e.contract === "native" && e.method === "approve") ? 1 : 0, privateMessaging: 2, messagingNonceOrdering: 1, messagingFastConfirmation: 1, messagingResponsiveAllocation: 1, pendingResourceRefusal: 1, paidMembershipMana: 1 },
      rewardSettlement: this.rewards?.status ?? {
        state: this.config.autoSettleRewards ? "degraded" : "disabled",
        lastCheckedAt: null, lastSettledAt: null, lastError: this.config.autoSettleRewards ? stateMessage(this.state, this.options) : null,
      },
      ok: this.state === "serving",
      state: this.state,
      message: stateMessage(this.state, this.options),
      version: SPONSOR_VERSION,
      network: this.config.network,
      sponsor: this.address ?? null,
      chainId: this.deployment?.chainId ?? null,
      rpc: this.deployment?.rpc ?? this.config.rpc ?? [],
      deploymentPath: this.options.deploymentPath ?? null,
      endpoint: this.config.publicUrl,
      policy: this.limits,
      allowed: this.allowlist?.describe() ?? [],
    };
  }

  /** Signed discovery document (cached for the life of the process). */
  discovery(): Promise<SponsorDiscovery> {
    const { deployment, signer, sponsor, allowlist } = this.serving();
    if (!this.discoveryDoc) {
      this.discoveryDoc = signSponsorDiscovery(
        {
          version: 1,
          sponsor,
          network: { name: deployment.network, chainId: deployment.chainId, rpc: deployment.rpc },
          policy: { ...discoveryPolicy(allowlist, this.limits), privateUsageConfirmations: privateConfirmationDepth(deployment.network) },
          endpoint: this.config.publicUrl,
          protocolVersion: deployment.protocolVersion,
          contracts: contractAddresses(deployment),
          service: { name: "@osp/sponsor", version: SPONSOR_VERSION },
        },
        signer,
      );
    }
    return this.discoveryDoc;
  }

  /** `POST /v1/prepare`: an unsigned transaction with payer = sponsor and the payee's next nonce. */
  async prepare(payee: unknown, operations: unknown): Promise<TransactionJson> {
    const { sponsor, provider, client } = this.serving();
    try {
      if (!isAddress(payee)) throw new SponsorRefusal("invalid_transaction", "payee must be a Base58 address");
      if (payee === sponsor) throw new SponsorRefusal("invalid_transaction", "payee must not be the sponsor");
      const validated = await validateOperations(operations, payee, this.context());
      const ops: OperationJson[] = validated.map((op) => ({ call_contract: { ...op.operation } }));
      let rcLimit = BigInt(this.limits.maxRcPerOp) * BigInt(musicOperationUnits(client.contracts, ops));
      let available: bigint;
      try {
        available = BigInt(await provider.getAccountRc(sponsor));
        if (this.mana) available = available > BigInt(this.mana.outstanding().reservedRc) ? available - BigInt(this.mana.outstanding().reservedRc) : 0n;
      } catch (error) {
        throw new SponsorRefusal("temporarily_unavailable", `rpc failure while reading sponsor RC: ${(error as Error).message}`);
      }
      if (this.mana && available <= 0n) throw new SponsorRefusal("temporarily_unavailable", "Sponsor Mana pool is busy or depleted; your daily allowance has not been charged");
      if (available < rcLimit) rcLimit = available;
      try {
        return stripWait(await client.prepare(ops, { payee, payer: sponsor, rcLimit: rcLimit.toString() }));
      } catch (error) {
        throw new SponsorRefusal("temporarily_unavailable", `rpc failure while preparing the transaction: ${(error as Error).message}`);
      }
    } catch (error) {
      this.refuse(error);
    }
  }

  /**
   * `POST /v1/sponsor`: validate, reserve quota, co-sign, broadcast, record.
   *
   * The quota is reserved synchronously before the broadcast (concurrent requests see it) and
   * released only when nothing was broadcast. The response is, by construction, the user's
   * transaction (id, header, operations, signatures) with the sponsor signature appended and
   * nothing else, which is what the SDK's `verifySponsorResult` demands.
   */
  publicationJobs(): PublicationJobDeps {
    return {
      validate: async input => {
        const tx = input as TransactionJson;
        const context = this.context();
        const payer = tx?.header?.payer;
        if (payer !== this.address && payer !== tx?.header?.payee) throw new SponsorRefusal("invalid_transaction", "Publication payer must be its signing account or this sponsor");
        const checked = await validateTransaction(input, { ...context, sponsor: payer! });
        if (!checked.operations.some(op => op.contract === "publications" && op.method === "publish") || checked.operations.some(op => op.contract !== "publications" || !["publish", "distribute_keys", "begin_photo"].includes(op.method)))
          throw new SponsorRefusal("method_not_allowed", "Publication jobs accept only exact publication, reading-key and photo-reference operations");
        const actors = [...new Set(checked.operations.map(op => op.actor).filter((v): v is string => !!v))];
        if (actors.length !== 1) throw new SponsorRefusal("invalid_transaction", "One publication author is required");
        return { account: actors[0]! };
      },
      broadcast: async tx => tx.header?.payer === this.address ? this.sponsor(tx) : this.provider!.sendTransaction(tx, true),
      confirmed: async tx => {
        const publish = tx.operations?.map(op => this.client!.contracts.decodeOperation(op)).find(op => op?.contract === "publications" && op.method === "publish");
        if (!publish) return false;
        const args = publish.args as { author: string; idempotency_key: Uint8Array; post_id: Uint8Array; content_hash: Uint8Array };
        const record = await this.client!.reads.publications.get_post_by_idempotency_key({ author: args.author, idempotency_key: args.idempotency_key });
        if (record?.value?.post_id?.length) return toBase64url(record.value.post_id) === toBase64url(args.post_id);
        return undefined;
      },
    };
  }

  async sponsor(input: unknown): Promise<SponsorResponse> {
    const { signer, provider, client, sponsor } = this.serving();
    const at = this.now();
    let validated;
    try {
      validated = await validateTransaction(input, this.context());
    } catch (error) {
      this.refuse(error);
    }
    const { payee, operations, transaction } = validated;
    let budgetAccount: string | undefined;
    if (this.mana) { try { budgetAccount = await this.manaAccount(validated); } catch (error) { this.refuse(error); } }
    // Only verified account ownership and this deployment's on-chain schedule
    // can grant membership sponsorship. Wallet balances and HTTP flags cannot.
    let membership;
    try { membership = budgetAccount ? await this.paidMembership(budgetAccount) : undefined; }
    catch (error) { this.refuse(error); }
    let paidMusic;
    try { paidMusic = await musicAllowance(client, sponsor, payee, transaction.operations ?? []); }
    catch (error) { this.refuse(error); }
    const reservation = this.quota.reserve(budgetAccount ?? paidMusic?.key ?? payee, paidMusic?.units ?? operations.length, at, membership ? Number.MAX_SAFE_INTEGER : paidMusic?.limit ?? this.limits.dailyOps);
    if (!reservation.ok) {
      this.refuse(new SponsorRefusal("quota_exceeded", reservation.message, { retryAfterSec: reservation.retryAfterSec }));
    }
    if (this.mana) {
      try {
        const head = await provider.getHeadInfo();
        if (!Number.isSafeInteger(Number(head.head_block_time)) || Number(head.head_block_time) > this.now() + 60000 || this.now() - Number(head.head_block_time) > 180000) throw new SponsorRefusal("temporarily_unavailable", "Chain RPC is stale");
        this.mana.reserve(transaction.id!, budgetAccount!, String(transaction.header!.rc_limit), Number(head.head_topology.height), at, await provider.getAccountRc(sponsor), !!membership);
      } catch (error) { reservation.release(); this.refuse(error); }
    }
    // Never touch the user's transaction after it was signed: only append the sponsor signature.
    let signed: TransactionJson;
    try {
      signed = await signer.signTransaction({ ...transaction, signatures: [...(transaction.signatures ?? [])] });
    } catch (error) {
      reservation.release();
      this.mana?.releaseUnsent(transaction.id!);
      this.refuse(new SponsorRefusal("temporarily_unavailable", `cannot co-sign the transaction: ${(error as Error).message}`));
    }
    const response: TransactionJson = {
      id: transaction.id,
      header: transaction.header,
      operations: transaction.operations,
      signatures: [...(signed.signatures ?? [])],
    };
    let sent: { transaction: TransactionJson; receipt: TransactionReceipt };
    try {
      sent = await provider.sendTransaction(signed, true);
    } catch (error) {
      // Code 104 explicitly refuses the transaction before mempool acceptance.
      // Retaining its holds forever would consume free allowance for an action
      // that cannot appear in any block, and prevent the client's own-Mana fallback.
      if (isPendingAccountResourcesError(error)) {
        reservation.release();
        this.mana?.releaseUnsent(transaction.id!);
        this.refuse(classifySendError(error));
      }
      if (this.mana) {
        reservation.commit();
        return { transaction: response, receipt: { id: response.id!, rpc_error: "Submission outcome is unknown; check the original transaction before retrying" } as TransactionReceipt };
      }
      // Legacy operation policy.
      reservation.release();
      this.refuse(classifySendError(error));
    }
    const receipt = sent.receipt;
    const reverted = Boolean(receipt.reverted);
    // Broadcast (or possibly broadcast): the sponsor paid, or may have; the reservation stands.
    reservation.commit({ rcUsed: receipt.rc_used, reverted });
    const rpcError = (receipt as { rpc_error?: unknown }).rpc_error;
    if (rpcError !== undefined && rpcError !== null) {
      // koilib's synthetic timeout receipt: the transaction may already be in the mempool or a
      // block. Per docs/sponsor-api.md this is a 200 whose receipt carries `rpc_error`; the SDK
      // maps it to TransactionOutcomeUnknownError and never re-submits through another sponsor
      // or self-pay. A 503 here would make clients double-publish.
      return { transaction: response, receipt: receipt.id ? receipt : { ...receipt, id: response.id ?? "" } };
    }
    if (reverted) {
      const logs = (receipt.logs ?? []).map(String);
      throw new SponsorRefusal("invalid_transaction", `transaction reverted${logs.length ? `: ${logs.join("; ")}` : ""}`, { logs, receipt });
    }
    return { transaction: response, receipt };
  }

  /** Read entitlement from this deployment's schedule using the chain timestamp. */
  private async paidMembership(account: string): Promise<{ tier: number; expiresAt: string } | undefined> {
    if (!this.deployment?.memberships) return;
    try {
      const result = await this.client!.reads.token.get_membership({ account });
      const at = Number(result?.timestamp);
      // The schedule uses chain time. Never reuse a positive entitlement after
      // expiry, or turn a failed/stale chain read into a misleading free limit.
      if (!Number.isSafeInteger(at) || at <= 0 || Math.abs(at - this.now()) > 180000) throw new Error("Stale membership response");
      const active = result?.values.find(value => value.quote.account === account &&
        value.quote.contract_id === this.deployment!.contracts.token.address && value.quote.version === 1 &&
        [1, 2, 3].includes(value.quote.tier) && value.periods.length >= 2 &&
        Number(value.periods[0]) <= at && Number(value.periods.at(-1)) > at);
      return active ? { tier: active.quote.tier, expiresAt: active.periods.at(-1)! } : undefined;
    } catch {
      throw new SponsorRefusal("temporarily_unavailable", "Membership status is temporarily unavailable; retry shortly");
    }
  }

  /** Resolve from verified operation arguments, never from an arbitrary HTTP account. */
  private async manaAccount(validated: ValidatedTransaction): Promise<string> {
    const { client } = this.serving();
    const roots = new Set<string>();
    for (const op of validated.operations) {
      // Both the relay transaction signature and the current owner's signed
      // command were verified before this account is used for quota accounting.
      if (op.contract === "chat_groups" && op.actor) { roots.add(op.actor); continue; }
      // Native approvals were already validated as part of an exact purchase /
      // music-payment bundle. Charge its account-bound operation below, rather
      // than trying to decode the native token with the protocol ABI or charging
      // a recovered owner's separate wallet as another social identity.
      if (op.contract === "native" && op.method === "approve") continue;
      // Validated as one claim plus this account's profile write; charge that
      // identity operation below so signup and later claims share its Mana budget.
      if (op.contract === "nicknames" && op.method === "mint") continue;
      const decoded = client.contracts.decodeOperation({ call_contract: op.operation });
      if (!decoded) throw new SponsorRefusal("method_not_allowed", "An account-bound social operation is required");
      const args = decoded.args as Record<string, unknown>;
      const field = actorField(decoded.contract, decoded.method, args);
      const account = field ? String(args[field] ?? "") : validated.payee;
      const aliasRoot = this.mana!.aliasAccount(account);
      if (aliasRoot || (decoded.contract === "messaging" && ["open_private_channel", "close_private_channel", "post_private_packet"].includes(decoded.method))) {
        const root = aliasRoot;
        if (!root) throw new SponsorRefusal("invalid_transaction", "Private wallet needs an authenticated allowance allocation");
        const owner = (await client.reads.identity.get_identity({ account: root }))?.value?.owner;
        if (!owner || owner !== this.mana!.aliasOwner(account)) throw new SponsorRefusal("invalid_signature", "Private wallet needs a new allocation after account recovery");
        roots.add(root); continue;
      }
      if (decoded.contract === "identity" && decoded.method === "register") {
        const existing = (await client.reads.identity.get_identity({ account }))?.value;
        if (existing && existing.owner !== validated.payee) throw new SponsorRefusal("invalid_signature", "Registration cannot bypass a recovered account owner");
        if (account !== validated.payee) throw new SponsorRefusal("invalid_signature", "Registration must use the account wallet");
        roots.add(account); continue;
      }
      const identity = (await client.reads.identity.get_identity({ account }))?.value;
      const device = deviceMaySign(decoded.contract, decoded.method) ? args.device : undefined;
      if (device === validated.payee) {
        const resolved = await client.reads.identity.resolve_actor({ account, device: validated.payee, capability: 0 });
        if (!resolved?.ok || resolved.signer !== validated.payee) throw new SponsorRefusal("invalid_signature", "Device is not authorized for this account");
      } else if (!identity || identity.owner !== validated.payee) {
        throw new SponsorRefusal("invalid_signature", "Sponsorship requires the current account owner");
      }
      roots.add(account);
    }
    if (roots.size !== 1) throw new SponsorRefusal("method_not_allowed", "One protocol account per sponsored transaction is required");
    return [...roots][0]!;
  }
  async startManaAccounting(): Promise<void> {
    if (!this.mana || !this.provider || !this.address) return;
    if (await this.provider.getChainId() !== this.deployment!.chainId) throw new Error("Sponsor RPC is on the wrong chain");
    for (const name of ["publications", "relationships"] as const) {
      const mode = await this.client!.reads[name].get_token_contract({});
      if (this.deployment!.economy === "token-free" && !mode?.token_free) throw new Error(`${name} is not configured for token-free launch`);
    }
    const messaging = await this.client!.reads.messaging.get_dependencies({});
    if (this.deployment!.economy === "token-free" && !messaging?.token_free) throw new Error("Messaging is not configured for token-free launch");
    const reconcile = () => { void this.mana!.reconcile(this.provider!, this.address!).then(
      () => { this.manaReconciliation = { lastCompletedAt:new Date(this.now()).toISOString() }; },
      error => { this.manaReconciliation = { ...this.manaReconciliation, lastError:error instanceof Error ? error.message : "Mana reconciliation unavailable" }; }); };
    reconcile(); this.manaTimer = setInterval(reconcile, 10000); this.manaTimer.unref();
  }
  async manaAllowance(input: unknown) {
    const { client, deployment } = this.serving();
    if (!this.mana) throw new SponsorRefusal("method_not_allowed", "This sponsor uses a different allowance policy");
    const body = input as { account?: unknown; signer?: unknown; endpoint?: unknown; expiresAt?: unknown; signature?: unknown };
    if (!body || !isAddress(body.account) || !isAddress(body.signer) || body.endpoint !== this.config.publicUrl ||
      typeof body.expiresAt !== "number" || !Number.isSafeInteger(body.expiresAt) || body.expiresAt <= this.now() || body.expiresAt > this.now()+120000 ||
      typeof body.signature !== "string" || body.signature.length > 100) throw new SponsorRefusal("invalid_signature", "Invalid allowance proof");
    const payload = { account: body.account, signer: body.signer, endpoint: body.endpoint, expiresAt: body.expiresAt };
    if (!verifyPrivateStatement({ chainId: deployment.chainId, contract: deployment.contracts.identity.address }, "mana-allowance", payload, body.signature, body.signer))
      throw new SponsorRefusal("invalid_signature", "Invalid allowance signature");
    const identity = (await client.reads.identity.get_identity({ account: body.account }))?.value;
    if (identity?.owner !== body.signer) {
      const resolved = identity && await client.reads.identity.resolve_actor({ account: body.account, device: body.signer, capability: 0 });
      if (!resolved?.ok || resolved.signer !== body.signer) throw new SponsorRefusal("invalid_signature", "Allowance requires the current owner or authorized device");
    }
    const allowance = this.mana.allowance(body.account, this.now());
    const membership = await this.paidMembership(body.account);
    return membership ? { ...allowance, unlimited: true, dailyRc: null, remainingRc: null, resetsAt: null, membership } : { ...allowance, unlimited: false };
  }
  async manaUtilization() {
    const { client, provider, sponsor } = this.serving();
    const { walletBalance } = await import("@osp/sdk");
    const balance = await walletBalance(client, "native", sponsor, sponsor);
    return { policy: { dailyRc: this.mana?.dailyRc, reset: "utc-calendar-day" }, today: this.mana?.aggregate(this.now()),
      outstanding:this.mana?.outstanding(), reconciliation:this.manaReconciliation,
      pool: { balanceRc: balance.balance, availableRc: await provider.getAccountRc(sponsor), regenerationRcPerDay: (BigInt(balance.balance) / 5n).toString() } };
  }

  utilization(): UtilizationReport {
    return this.quota.utilization(this.now());
  }

  async close(): Promise<void> {
    this.closing = true;
    await this.rewards?.stop();
    await this.payerQueue;
    if (this.manaTimer) clearInterval(this.manaTimer);
    await this.mana?.reconcile(this.provider!, this.address!).catch(() => undefined);
    this.mana?.close();
    this.quota.close();
  }
}

export interface ServerOptions extends SponsorServiceOptions {
  logger?: FastifyServerOptions["logger"];
  /** Request body limit in bytes (default 256 KiB). */
  bodyLimit?: number;
}

function categoryFor(status: number): SponsorErrorCategory {
  if (status === 413) return "too_large";
  if (status === 429) return "quota_exceeded";
  if (status >= 500) return "temporarily_unavailable";
  return "invalid_transaction";
}

declare module "fastify" {
  interface FastifyInstance {
    /** The sponsor service behind the routes (tests, main). */
    sponsorService: SponsorService;
  }
}

/** Builds the Fastify app; `app.sponsorService` exposes the service for tests and main. */
export async function createServer(options: ServerOptions): Promise<FastifyInstance> {
  const service = new SponsorService(options);
  const app = Fastify({ logger: options.logger ?? false, bodyLimit: options.bodyLimit ?? 512 * 1024 });
  app.decorate("sponsorService", service);
  app.addHook("onSend", async (_request, reply, payload) => {
    if (!reply.hasHeader("Cache-Control")) reply.header("Cache-Control", "no-store");
    reply.header("Server-Timing", `app;dur=${reply.elapsedTime.toFixed(1)}`);
    return payload;
  });
  await app.register(cors, { origin: "*", methods: ["GET", "HEAD", "POST", "OPTIONS"], exposedHeaders: ["ETag", "Server-Timing"] });

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof SponsorRefusal) {
      const { logs, retryAfterSec, receipt, ...rest } = error.details ?? {};
      if (typeof retryAfterSec === "number") void reply.header("retry-after", String(retryAfterSec));
      void reply.status(error.status).send({
        error: { category: error.category, message: error.message, ...(logs !== undefined && { logs }), ...(retryAfterSec !== undefined && { retryAfterSec }), ...rest },
        ...(receipt !== undefined && { receipt }),
      });
      return;
    }
    const err = error as Partial<FastifyError>;
    const status = typeof err.statusCode === "number" && err.statusCode >= 400 ? err.statusCode : 500;
    if (status >= 500) app.log.error(error);
    void reply.status(status).send({ error: { category: categoryFor(status), message: status >= 500 ? "internal error" : String(err.message ?? "bad request") } });
  });
  app.setNotFoundHandler((request, reply) => {
    void reply.status(404).send({ error: { category: "invalid_transaction", message: `no route for ${request.method} ${request.url}` } });
  });

  app.post<{ Body: unknown }>("/v1/mana-allowance", async request => service.manaAllowance(request.body));
  app.get("/v1/mana-utilization", async () => service.manaUtilization());

  app.get("/healthz", async (_request, reply) => {
    const status = service.status();
    return reply.status(status.ok ? 200 : 503).send(status);
  });

  let discoveryResponse: { document: SponsorDiscovery; body: string; etag: string } | undefined;
  app.get("/.well-known/osp-sponsor.json", async (request, reply) => {
    const doc = await service.discovery();
    if (discoveryResponse?.document !== doc) {
      const body = JSON.stringify(doc);
      discoveryResponse = { document: doc, body, etag: `"${createHash("sha256").update(body).digest("base64url")}"` };
    }
    const { etag, body } = discoveryResponse;
    reply.header("Cache-Control", "public, max-age=300").header("ETag", etag);
    if (request.headers["if-none-match"]?.split(",").some(value => value.trim() === "*" || value.trim().replace(/^W\//, "") === etag)) return reply.code(304).send();
    return reply.type("application/json").send(body);
  });

  app.post("/v1/prepare", {bodyLimit:2*1024*1024}, async (request) => {
    const body = (request.body ?? {}) as { payee?: unknown; operations?: unknown };
    const transaction = await service.prepare(body.payee, body.operations);
    return { transaction };
  });

  app.post("/v1/sponsor", {bodyLimit:2*1024*1024}, async (request) => {
    const body = (request.body ?? {}) as { transaction?: unknown };
    return service.sponsor(body.transaction);
  });

  app.post("/v2/private/allocate", { bodyLimit: 2048 }, async request => service.allocatePrivateUsage(request.body));

  app.get("/v1/utilization", async () => service.utilization());

  await registerMediaRoutes(app, {
    publicationJobs: service.state === "serving" ? service.publicationJobs() : undefined,
    config: options.config.media,
    dbPath: options.config.dbPath === ":memory:" ? ":memory:" : `${options.config.dbPath}.media`,
    endpoint: `${options.config.publicUrl}/v1/media`,
    chainId: options.deployment?.chainId ?? "",
    contract: options.deployment?.contracts.identity.address ?? "",
    ownerOf: async account => (await service.client?.reads.identity.get_identity({ account }))?.value?.owner,
    authorizedDevice: async (account, signer) => {
      const resolved = await service.client?.reads.identity.resolve_actor({ account, device: signer, capability: 1 });
      return resolved?.ok === true && resolved.signer === signer;
    },
  });

  app.addHook("onClose", async () => service.close());
  return app;
}
