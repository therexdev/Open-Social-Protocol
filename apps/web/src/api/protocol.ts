/**
 * ProtocolClient construction from the resolved settings (RPC failover list, deployment,
 * sponsor pool). Chain writes and reads never bypass @osp/sdk.
 */
import { ProtocolClient, SponsorPool, type Deployment, type ProviderInterface } from "@osp/sdk";
import { ABIS } from "@osp/proto";
import type { ResolvedSettings } from "../stores/settings";
import { configureMediaStorage } from "./mediaStorage";
import { configureMusicGateway } from "../features/music/musicGateway";
import { BrowserRpcProvider, type RpcReadPriority } from "./rpcProvider";

export interface CreateProtocolOptions {
  /** A koilib provider (fakes in tests). */
  provider?: ProviderInterface;
  fetch?: typeof fetch;
}

/** Prioritize opening verified post bodies over optional badge/promotion reads.
 * Match both the deployed address and generated ABI entry point; other contracts
 * and unknown requests keep normal FIFO priority.
 */
export function protocolReadPriority(deployment: Deployment): RpcReadPriority {
  // Preparing and confirming an explicit action must not sit behind feed reads.
  // These methods remain read-only and use the same pacing/cooldown safeguards.
  const actionReads = new Set([
    "chain.get_account_nonce", "chain.get_account_rc", "chain.get_head_info",
    "transaction_store.get_transactions_by_id", "block_store.get_blocks_by_id", "block_store.get_blocks_by_height",
  ]);
  const priorities = new Map<string, number>();
  for (const [contract, methods, priority] of [
    ["publications", ["get_post", "get_photo", "get_music", "get_collection", "get_claims_contract"], 1],
    ["token", ["get_membership", "get_promotions"], -1],
  ] as const) {
    const definitions = ABIS[contract].methods as Record<string, { entry_point: number; read_only: boolean } | undefined>;
    for (const method of methods) {
      const definition = definitions[method];
      if (definition?.read_only) priorities.set(`${deployment.contracts[contract].address}:${definition.entry_point}`, priority);
    }
  }
  return (method, params) => {
    if (actionReads.has(method)) return 2;
    if (method !== "chain.read_contract" || !params || typeof params !== "object") return 0;
    const { contract_id, entry_point } = params as Record<string, unknown>;
    if (typeof contract_id !== "string" || typeof entry_point !== "number") return 0;
    return priorities.get(`${contract_id}:${entry_point}`) ?? 0;
  };
}

export function createProtocolClient(resolved: ResolvedSettings, options: CreateProtocolOptions = {}): ProtocolClient | undefined {
  if (!resolved.deployment) return undefined;
  const rpc = options.provider ?? new BrowserRpcProvider(resolved.rpcUrls.length > 0 ? resolved.rpcUrls : resolved.deployment.rpc, resolved.deployment.chainId, { readPriority: protocolReadPriority(resolved.deployment), batchReadEndpoints: ["https://api.koinosai.com"] });
  const sponsors = new SponsorPool(resolved.sponsorUrls, {
    expectedChainId: resolved.deployment.chainId,
    ...(options.fetch && { fetch: options.fetch as (input: string, init?: RequestInit) => Promise<Response> }),
  });
  const client = new ProtocolClient({ rpc, deployment: resolved.deployment, sponsors });
  configureMusicGateway(client, resolved.indexerUrl, options.fetch);
  if ((resolved.network === "harbinger" || resolved.deployment.economy === "token-free"))
    configureMediaStorage(client, resolved.mediaUploadUrl || `${(resolved.deployment.sponsors?.[0] ?? resolved.sponsorUrls[0])?.replace(/\/+$/, "") ?? ""}/v1/media`, options.fetch);
  return client;
}
