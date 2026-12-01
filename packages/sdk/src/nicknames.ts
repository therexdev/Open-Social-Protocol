/** Koinos Nicknames v3 wire format. Only the existing mainnet registry is enabled.
 * Source: joticajulian/koinos-contracts-as, contracts/nicknames (MIT).
 * A profile handle is a signed preference, never an identity or payment authority.
 */
import protobuf from "protobufjs";
import { addressToBytes, addressToString, isAddress } from "./ids.js";
import { bytesEqual, fromBase64url, toBase64url, utf8 } from "./encoding.js";
import type { OperationJson } from "koilib";
import type { Deployment } from "./client/deployments.js";
import type { ProtocolClient } from "./client/protocolClient.js";

export const NICKNAMES_MAINNET = "1KD9Es7LBBjA1FY3ViCgQJ7e6WH1ipKbhz";
export const NICKNAMES_CHAIN_ID = "EiBZK_GGVP0H_fXVAM3j6EAuz3-B-l3ejxRSewi7qIBfSA==";
export const NICKNAME_ENTRIES = { owner: 3982608455, address: 2786780648, available: 1523793306, mint: 3698268091 } as const;

const root = protobuf.Root.fromJSON({ nested: {
  Token: { fields: { token_id: { type: "bytes", id: 1 } } },
  Text: { fields: { value: { type: "string", id: 1 } } },
  Address: { fields: { value: { type: "bytes", id: 1 }, permanent: { type: "bool", id: 2 }, governance: { type: "bool", id: 3 } } },
  Mint: { fields: { to: { type: "bytes", id: 1 }, token_id: { type: "bytes", id: 2 } } },
} });
function wire(type: string, value: Record<string, unknown>): Uint8Array {
  return root.lookupType(type).encode(root.lookupType(type).create(value)).finish();
}
function unpack(type: string, bytes: Uint8Array): Record<string, unknown> {
  return root.lookupType(type).toObject(root.lookupType(type).decode(bytes), { bytes: Uint8Array, defaults: false });
}

export function nicknameRegistry(deployment: Pick<Deployment, "network" | "chainId">): string | undefined {
  return deployment.network === "mainnet" && deployment.chainId === NICKNAMES_CHAIN_ID ? NICKNAMES_MAINNET : undefined;
}
export function normalizeHandle(value: string): string { return value.trim().replace(/^@/, "").toLowerCase(); }
/** Local syntax only; the registry also checks existing and similar names. */
export function handleError(value: string): string | undefined {
  if (value.length < 3 || value.length > 32) return "Use 3–32 characters for your handle.";
  if (value.endsWith(".koin")) return "Handles cannot end with .koin.";
  if (!value.split(".").every(part => /^[a-z][a-z0-9-]*[a-z0-9]$/.test(part) && part.length >= 3 && !part.includes("--")))
    return "Use lowercase letters, numbers, dots or hyphens. Each dotted part needs at least 3 characters and must start with a letter.";
  return undefined;
}
function validHandle(value: string): void { const error = handleError(value); if (error) throw Error(error); }

async function read(client: ProtocolClient, entry: number, args: Uint8Array, type: string): Promise<Record<string, unknown>> {
  const registry = nicknameRegistry(client.deployment);
  if (!registry) throw Error("Custom handles are available on Koinos mainnet.");
  if (client.chainId !== client.deployment.chainId || await client.provider.getChainId() !== client.chainId) throw Error("The handle service is connected to the wrong network.");
  const response = await client.provider.readContract({ contract_id: registry, entry_point: entry, args: toBase64url(args) });
  if (!response || typeof response !== "object" || Array.isArray(response) ||
    (response.result !== undefined && typeof response.result !== "string")) throw Error("The handle service did not respond. Please try again.");
  // Koinos omits default protobuf fields: an unregistered owner is returned as
  // {}, not { result: "" }. Availability still needs its own positive response.
  return unpack(type, fromBase64url(response.result ?? ""));
}
export interface NicknameRecord { handle: string; owner: string; address: string }
export async function lookupNickname(client: ProtocolClient, handle: string): Promise<NicknameRecord | undefined> {
  validHandle(handle);
  const owner = (await read(client, NICKNAME_ENTRIES.owner, wire("Token", { token_id: utf8(handle) }), "Address")).value;
  if (!(owner instanceof Uint8Array) || owner.length === 0) return undefined;
  const target = (await read(client, NICKNAME_ENTRIES.address, wire("Text", { value: handle }), "Address")).value;
  if (!(target instanceof Uint8Array) || target.length !== 25 || owner.length !== 25) throw Error("The handle record is invalid.");
  return { handle, owner: addressToString(owner), address: addressToString(target) };
}
/** Both custody and destination must match; a third party cannot assign a handle to a profile. */
export function nicknameMatches(record: NicknameRecord | undefined, account: string): boolean {
  return !!record && record.owner === account && record.address === account;
}
export async function checkHandle(client: ProtocolClient, account: string, handle: string): Promise<"available" | "owned"> {
  if (!isAddress(account)) throw Error("Invalid account address.");
  validHandle(handle);
  const record = await lookupNickname(client, handle);
  if (record) {
    if (record.owner !== account) throw Error("This handle is already registered to another account.");
    if (record.address !== account) throw Error("You own this handle, but it points to another address. Update its destination in Koinos Nicknames before using it here.");
    return "owned";
  }
  const result = await read(client, NICKNAME_ENTRIES.available, wire("Text", { value: handle }), "Text");
  if (typeof result.value !== "string" || !result.value.includes("is available")) throw Error("Handle availability could not be confirmed.");
  return "available";
}
export function nicknameMintOperation(account: string, handle: string): OperationJson {
  validHandle(handle);
  if (!isAddress(account)) throw Error("Invalid account address.");
  return { call_contract: { contract_id: NICKNAMES_MAINNET, entry_point: NICKNAME_ENTRIES.mint,
    args: toBase64url(wire("Mint", { to: addressToBytes(account), token_id: utf8(handle) })) } };
}
/** Used by the sponsor to reject hidden fields, extra claims and claims for other accounts. */
export function decodeNicknameMint(args: string): { account: string; handle: string } {
  const bytes = fromBase64url(args), decoded = unpack("Mint", bytes);
  const to = decoded.to, token = decoded.token_id;
  if (!(to instanceof Uint8Array) || to.length !== 25 || !(token instanceof Uint8Array)) throw Error("Invalid handle claim.");
  const handle = new TextDecoder("utf-8", { fatal: true }).decode(token);
  validHandle(handle);
  const account = addressToString(to);
  if (!bytesEqual(bytes, wire("Mint", { to, token_id: utf8(handle) }))) throw Error("Non-canonical handle claim.");
  return { account, handle };
}
export async function prepareHandle(client: ProtocolClient, account: string, value: string, signerAddress = account): Promise<OperationJson[]> {
  if (!value) return [];
  const state = await checkHandle(client, account, value);
  if (state === "available" && signerAddress !== account) throw Error("Registering a new handle requires this account’s original wallet key. You can keep using its wallet-address URL.");
  return state === "available" ? [nicknameMintOperation(account, value)] : [];
}
