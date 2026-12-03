import { beforeEach, expect, it, vi } from "vitest";
import { identityFromSeed, type ProtocolClient } from "@osp/sdk";
const mocks = vi.hoisted(() => ({ email: vi.fn(), handle: vi.fn() }));
vi.mock("../../api/hostedAccounts", () => ({ lookupEmailRecipient: mocks.email }));
vi.mock("../profile/profileHandle", () => ({ resolveHandleProfile: mocks.handle }));
import { resolveWalletRecipient } from "./resolveRecipient";
const identity = identityFromSeed(new Uint8Array(32).fill(11)), client = {} as ProtocolClient;
beforeEach(() => vi.clearAllMocks());
it("keeps a direct address independent of the account service", async () => {
  expect(await resolveWalletRecipient(` ${identity.account} `, identity, client)).toBe(identity.account);
  expect(mocks.email).not.toHaveBeenCalled(); expect(mocks.handle).not.toHaveBeenCalled();
});
it("resolves a verified exact email only through the signed service lookup", async () => {
  mocks.email.mockResolvedValue(identity.account);
  expect(await resolveWalletRecipient("friend@example.com", identity, client)).toBe(identity.account);
  expect(mocks.email).toHaveBeenCalledWith("friend@example.com", identity);
});
it("distinguishes @nicknames and never falls back to sending to an unresolved email", async () => {
  mocks.handle.mockResolvedValue(identity.account);
  expect(await resolveWalletRecipient("@friend", identity, client)).toBe(identity.account);
  expect(mocks.email).not.toHaveBeenCalled();
  mocks.email.mockRejectedValue(new Error("Not discoverable"));
  await expect(resolveWalletRecipient("missing@example.com", identity, client)).rejects.toThrow("Not discoverable");
});
