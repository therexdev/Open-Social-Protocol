import { normalizeHandle, type Identity, type ProtocolClient } from "@osp/sdk";
import { lookupEmailRecipient } from "../../api/hostedAccounts";
import { resolveHandleProfile } from "../profile/profileHandle";

/** Resolve once before review. The reviewed wallet address is what the transfer signs. */
export async function resolveWalletRecipient(value: string, identity: Identity, protocol: ProtocolClient): Promise<string> {
  const input = value.trim();
  if (input.startsWith("@")) {
    const address = await resolveHandleProfile(protocol, normalizeHandle(input));
    if (!address) throw new Error("This nickname is not linked to an Open Social account. Check it or use the wallet address.");
    return address;
  }
  if (input.includes("@")) return lookupEmailRecipient(input, identity);
  return input;
}
