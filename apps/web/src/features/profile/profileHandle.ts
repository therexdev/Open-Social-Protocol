import { handleError, lookupNickname, nicknameMatches, type ProtocolClient } from "@osp/sdk";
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
  return parseProfileUri(identity?.profile_uri)?.handle === handle ? record.address : undefined;
}
