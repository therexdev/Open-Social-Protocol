import { handleError, isAddress, lookupNickname, nicknameMatches, nicknameRegistry, type ProtocolClient } from "@osp/sdk";
import { parseProfileUri } from "../../api/profiles";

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
