import { describe, expect, it } from "vitest";
import { exportIdentity, identityFromSeed, importIdentity, toHex } from "@osp/sdk";
import { createVaultStore, VAULT_KEY, type VaultRecord } from "./store";
import { memoryStorage } from "./storage";
import { unsupportedPasskey } from "./passkey";

const kdf = { N: 1024, r: 8, p: 1 };
const identity = identityFromSeed(new Uint8Array(32).fill(51), 3);
const portable = exportIdentity(identity);
function fixture() {
  const storage = memoryStorage();
  const make = () => createVaultStore({ storage, kdf, passkey: unsupportedPasskey });
  return { storage, make, vault: make() };
}

describe("hosted account vault", () => {
  it("opens the exact recovery identity and persists only encrypted keys", async () => {
    const { vault, storage, make } = fixture();
    await vault.getState().init();
    const opened = await vault.getState().openHosted(portable);
    expect(opened.account).toBe(identity.account);
    expect(opened.encryption.secretKey).toEqual(identity.encryption.secretKey);
    expect(vault.getState().hostedUnlock).toBe(true);
    expect(JSON.stringify([...storage.map])).not.toContain(toHex(identity.seed));
    expect(importIdentity(vault.getState().exportFile())).toMatchObject({ account: identity.account, keyVersion: 3 });
    const reloaded = make(); await reloaded.getState().init();
    expect(reloaded.getState().status).toBe("locked");
    expect(reloaded.getState().hostedUnlock).toBe(true);
    expect(reloaded.getState().session).toBeUndefined();
  });

  it("preserves an existing recovery account's local password and encrypted drafts", async () => {
    const { vault, storage } = fixture();
    await vault.getState().init();
    await vault.getState().importFromFile(portable, "local passphrase");
    const before = await storage.get<VaultRecord>(VAULT_KEY);
    await vault.getState().session!.drafts.save({ drafts: [] });
    vault.getState().lock();
    await vault.getState().openHosted(portable);
    expect(vault.getState().hostedUnlock).toBe(false);
    expect((await storage.get<VaultRecord>(VAULT_KEY))?.blob).toEqual(before?.blob);
    expect(await vault.getState().session!.drafts.load()).toEqual({ drafts: [] });
    vault.getState().lock();
    expect((await vault.getState().unlock("local passphrase")).account).toBe(identity.account);
  });

  it("rejects a different Google/email wallet without changing the saved account", async () => {
    const { vault, storage } = fixture();
    await vault.getState().init();
    const local = await vault.getState().create("local passphrase");
    const before = await storage.get<VaultRecord>(VAULT_KEY);
    await expect(vault.getState().openHosted(portable)).rejects.toThrow(/different account/);
    expect(vault.getState().session?.identity.account).toBe(local.account);
    expect(await storage.get(VAULT_KEY)).toEqual(before);
  });

  it("keeps newer known encryption keys when an older hosted backup returns", async () => {
    const { vault } = fixture();
    await vault.getState().init();
    await vault.getState().importFromFile(portable, "local passphrase");
    vault.getState().lock();
    const older = exportIdentity(identityFromSeed(identity.seed, 1));
    const opened = await vault.getState().openHosted(older);
    expect(opened.keyVersion).toBe(3);
    expect(opened.encryption.secretKey).toEqual(identity.encryption.secretKey);
    expect(importIdentity(vault.getState().exportFile()).keyVersion).toBe(3);
  });

  it("can keep unlocking locally after the last hosted method is removed", async () => {
    const { vault, make } = fixture();
    await vault.getState().init(); await vault.getState().openHosted(portable);
    await vault.getState().setLocalPassphrase("independent local passphrase");
    expect(vault.getState().hostedUnlock).toBe(false);
    vault.getState().lock();
    const again = make(); await again.getState().init();
    expect(again.getState().hostedUnlock).toBe(false);
    const opened = await again.getState().unlock("independent local passphrase");
    expect(opened.seed).toEqual(identity.seed);
    expect(opened.encryption.secretKey).toEqual(identity.encryption.secretKey);
  });
});
