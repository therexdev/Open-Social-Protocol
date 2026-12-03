import { handleError, isAddress, lookupNickname, nicknameMatches, nicknameRegistry, type ProtocolClient } from "@osp/sdk";
import { parseProfileUri } from "../../api/profiles";

type ProfileRedirect = { account: string; handle: string; expires: number };
const redirects = new WeakMap<ProtocolClient, Map<string, ProfileRedirect>>();
const REDIRECT_TTL = 10_000;

/** Carry a just-verified mapping across our address-to-handle redirect only.
 * History state contains an opaque token, never a trusted account supplied by a
 * link. Tokens are scoped to this client, expire quickly and are consumed once.
 */
export function profileRedirectState(client: ProtocolClient, account: string, handle: string, verifiedAt = Date.now()): { profileRedirect: string } | undefined {
  const now = Date.now();
  if (!Number.isFinite(verifiedAt) || verifiedAt > now || verifiedAt + REDIRECT_TTL <= now) return;
  let entries = redirects.get(client);
  if (!entries) { entries = new Map(); redirects.set(client, entries); }
  for (const [key, value] of entries) if (value.expires <= now) entries.delete(key);
  if (entries.size >= 32) entries.delete(entries.keys().next().value!);
  const token = crypto.randomUUID();
  entries.set(token, { account, handle, expires: verifiedAt + REDIRECT_TTL });
  return { profileRedirect: token };
}

export function readProfileRedirect(client: ProtocolClient, handle: string, state: unknown): ProfileRedirect | undefined {
  if (!state || typeof state !== "object" || !("profileRedirect" in state) || typeof state.profileRedirect !== "string") return;
  const entry = redirects.get(client)?.get(state.profileRedirect);
  return entry && entry.handle === handle && entry.expires > Date.now() ? entry : undefined;
}

export function consumeProfileRedirect(client: ProtocolClient, state: unknown): void {
  if (state && typeof state === "object" && "profileRedirect" in state && typeof state.profileRedirect === "string")
    redirects.get(client)?.delete(state.profileRedirect);
}

export function profilePath(account: string, handle?: string): string {
  return handle && !handleError(handle) ? `/@${handle}` : `/u/${encodeURIComponent(account)}`;
}
/** A nickname's owner, destination and signed profile preference must all agree. */
export async function resolveHandleProfile(client: ProtocolClient, handle: string): Promise<string | undefined> {
  if (handleError(handle)) return undefined;
  const record = await lookupNickname(client, handle);
  if (!record || !nicknameMatches(record, record.address)) return undefined;
  const identity = (await client.reads.identity.get_identity({ account: record.address }))?.value;
  return identity?.account === record.address && parseProfileUri(identity.profile_uri)?.handle === handle ? record.address : undefined;
}

/** Resolve the account's current signed preference without relying on an indexer cache.
 * The configured SDK content loader verifies and hydrates hosted profile documents. */
export async function resolveProfileHandle(client: ProtocolClient, account: string): Promise<string | undefined> {
  if (!isAddress(account) || !nicknameRegistry(client.deployment)) return undefined;
  const identity = (await client.reads.identity.get_identity({ account }))?.value;
  const handle = parseProfileUri(identity?.profile_uri)?.handle;
  if (identity?.account !== account || !handle || handleError(handle)) return undefined;
  return nicknameMatches(await lookupNickname(client, handle), account) ? handle : undefined;
}
