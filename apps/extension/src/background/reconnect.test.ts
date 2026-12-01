import { describe, expect, it, vi } from "vitest";
import { exportIdentity, identityFromSeed } from "@osp/sdk";
import { createTestBackground } from "../test/support";
import { VAULT_KEY, type VaultRecord } from "./vault";

const OLD = "previous connection passphrase";
const NEXT = "new connection passphrase";

async function connected() {
  const t = createTestBackground({ origins: ["https://www.facebook.com/*"] });
  await t.call("vault.create", { passphrase: OLD });
  const { identity } = await t.call<{ identity: string }>("vault.export", { passphrase: OLD });
  await t.call("device.authorize", { passphrase: OLD, keepOwnerSeed: false });
  const previous = (await t.background.vault.current())!;
  await t.call("crosspost.create", { text: "Keep my unfinished post", audience: 0, adapter: "sidepanel" });
  await t.call("vault.lock");
  return { ...t, identity, previous };
}

describe("browser connection recovery", () => {
  it("recovers a corrupted device vault with the same identity, preserves drafts/settings and authorizes only on request", async () => {
    const t = await connected();
    const record = (await t.local.get<VaultRecord>(VAULT_KEY))!;
    await t.local.set(VAULT_KEY, { ...record, blob: { ...record.blob, ciphertext: "AA" } });
    const queue = await t.call("crosspost.list");
    const settings = await t.call("settings.get");
    const broadcasts = t.state.broadcasts.length;
    await expect(t.call("vault.unlock", { passphrase: OLD })).rejects.toThrow(/cannot unlock vault/);
    await t.call("vault.reconnect", { identity: t.identity, passphrase: NEXT });
    expect(t.state.broadcasts).toHaveLength(broadcasts);
    expect(await t.call("crosspost.list")).toEqual(queue);
    expect(await t.call("settings.get")).toEqual(settings);
    const next = (await t.background.vault.current())!;
    expect(next.account).toBe(t.previous.account);
    expect(next.encryptionSecret).toBe(t.previous.encryptionSecret);
    expect(next.deviceAddress).not.toBe(t.previous.deviceAddress);
    expect(await t.call("vault.status")).toMatchObject({ status: "unlocked", deviceAuthorized: false });
    await t.call("vault.lock");
    await expect(t.call("vault.unlock", { passphrase: OLD })).rejects.toThrow(/passphrase/);
    await t.call("vault.unlock", { passphrase: NEXT });
    await t.call("device.authorize", { passphrase: NEXT, keepOwnerSeed: false });
    expect(await t.call("device.status")).toMatchObject({ authorized: true });
    expect((await t.background.vault.current())!.ownerSeed).toBeUndefined();
    await t.call("vault.lock");
    await t.call("vault.unlock", { passphrase: NEXT });
    expect((await t.background.vault.current())!.deviceAddress).toBe(next.deviceAddress);
  });

  it("rejects wrong identities, old key versions, invalid input and storage failure without deleting the existing connection", async () => {
    const t = await connected();
    const record = (await t.local.get<VaultRecord>(VAULT_KEY))!;
    for (const input of [
      { identity: "invalid JSON", passphrase: NEXT },
      { identity: exportIdentity(identityFromSeed(new Uint8Array(32).fill(23))), passphrase: NEXT },
      { identity: t.identity, passphrase: "short" },
    ]) {
      await expect(t.call("vault.reconnect", input)).rejects.toThrow();
      expect(await t.local.get(VAULT_KEY)).toEqual(record);
      expect(await t.background.vault.current()).toBeUndefined();
    }
    await t.local.set(VAULT_KEY, { ...record, keyVersion: 2 });
    await expect(t.call("vault.reconnect", { identity: t.identity, passphrase: NEXT })).rejects.toThrow(/older/);
    expect(await t.local.get(VAULT_KEY)).toEqual({ ...record, keyVersion: 2 });
    await t.local.set(VAULT_KEY, record);
    const failWrite = vi.spyOn(t.local, "set").mockRejectedValueOnce(new Error("Storage unavailable"));
    await expect(t.call("vault.reconnect", { identity: t.identity, passphrase: NEXT })).rejects.toThrow(/Storage unavailable/);
    failWrite.mockRestore();
    expect(await t.local.get(VAULT_KEY)).toEqual(record);
    await t.call("vault.unlock", { passphrase: OLD });
    expect((await t.background.vault.current())!.deviceAddress).toBe(t.previous.deviceAddress);
  });

  it("does not expose recovery to host pages or embedded cards", async () => {
    const t = await connected();
    const record = await t.local.get(VAULT_KEY);
    const page = t.chrome._extensionSender();
    const senders = [
      { ...page, origin: "https://www.facebook.com", url: "https://www.facebook.com/", frameId: 0, tab: { id: 3 } },
      { ...page, url: `chrome-extension://${t.chrome.runtime.id}/src/embed/index.html`, frameId: 2, tab: { id: 3, url: "https://www.facebook.com/" } },
    ];
    for (const sender of senders) {
      const reply = await t.chrome._dispatch({ type: "vault.reconnect", payload: { identity: t.identity, passphrase: NEXT } }, sender as chrome.runtime.MessageSender);
      expect(reply).toMatchObject({ ok: false, error: { code: "forbidden" } });
    }
    expect(await t.local.get(VAULT_KEY)).toEqual(record);
  });
});
