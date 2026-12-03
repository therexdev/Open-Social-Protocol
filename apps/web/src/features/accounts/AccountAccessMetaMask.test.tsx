import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { exportIdentity, identityFromSeed } from "@osp/sdk";
const h = vi.hoisted(() => ({ config: vi.fn(), metamaskStart: vi.fn(), metamaskCancel: vi.fn(), metamask: vi.fn(), connect: vi.fn() }));
vi.mock("../../api/hostedAccounts", async original => ({ ...await original<typeof import("../../api/hostedAccounts")>(), hostedAccounts: h }));
vi.mock("./metamaskProvider", () => ({ connectMetaMask: h.connect }));
import { VaultProvider } from "../../vault/context";
import { createVaultStore, type VaultStore } from "../../vault/store";
import { memoryStorage } from "../../vault/storage";
import { unsupportedPasskey } from "../../vault/passkey";
import { AccountAccessPage } from "./AccountAccessPage";

let container: HTMLDivElement, root: Root, vault: VaultStore, request: ReturnType<typeof vi.fn>;
const portable = identityFromSeed(new Uint8Array(32).fill(50)), identity = JSON.parse(exportIdentity(portable));
const address = "0x1234567890123456789012345678901234567890", signature = `0x${"ab".repeat(65)}`;
beforeEach(async () => {
  vi.clearAllMocks(); h.config.mockResolvedValue({ enabled: true, metamaskEnabled: true, emailEnabled: false });
  h.metamaskStart.mockImplementation(async (mode: string) => {
    const now = Date.now(), origin = window.location.origin;
    const statement = mode === "login" ? "Sign in to the Open Social account and wallet already linked to this Ethereum account." : "Sign in to Open Social, or create an Open Social account and wallet if none is linked.";
    return { flowId: "browser-flow", address, chainId: "1", expiresAt: now + 300_000,
      message: `${origin} wants you to sign in with your Ethereum account:\n${address}\n\n${statement} This signature does not authorize a transaction, payment, or token approval.\n\nURI: ${origin}/account-access\nVersion: 1\nChain ID: 1\nNonce: 0123456789abcdef\nIssued At: ${new Date(now).toISOString()}\nExpiration Time: ${new Date(now + 300_000).toISOString()}` };
  });
  h.metamaskCancel.mockResolvedValue({ ok: true });
  h.metamask.mockResolvedValue({ account: identity.account, identity, links: [{ id: "wallet", provider: "metamask", email: "", address }] });
  request = vi.fn(async ({ method }: { method: string }) => method === "eth_accounts" ? [address] : method === "eth_chainId" ? "0x1" : signature);
  h.connect.mockResolvedValue({ address, chainId: "0x1", provider: { request, on: vi.fn(), removeListener: vi.fn() }, dispose: vi.fn() });
  vault = createVaultStore({ storage: memoryStorage(), kdf: { N: 1024, r: 8, p: 1 }, passkey: unsupportedPasskey });
  await vault.getState().init();
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });
async function renderAndStart() {
  await act(async () => root.render(<VaultProvider store={vault}><MemoryRouter initialEntries={["/account-access"]}><Routes>
    <Route path="/account-access" element={<AccountAccessPage />} /><Route path="/welcome" element={<p>Wallet ready</p>} />
  </Routes></MemoryRouter></VaultProvider>));
  expect(h.connect).not.toHaveBeenCalled();
  await act(async () => container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
  await act(async () => [...container.querySelectorAll("button")].find(button => button.textContent === "Continue with MetaMask")!.click());
}
it.each([false, true])("opens the same real hosted vault without self-cancelling (saved wallet=%s)", async existing => {
  if (existing) { await vault.getState().importFromFile(exportIdentity(portable), "saved local passphrase"); vault.getState().lock(); }
  await renderAndStart();
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 100)); });
  expect(h.metamaskStart).toHaveBeenCalledWith(existing ? "login" : "create", address, "0x1", undefined);
  expect(h.metamask).toHaveBeenCalledWith("browser-flow", signature, !existing);
  expect(vault.getState().status).toBe("unlocked"); expect(vault.getState().exportFile()).toBe(JSON.stringify(identity)); expect(container.textContent).toBe("Wallet ready");
});
it("does not replace a different wallet already saved on this device", async () => {
  const local = identityFromSeed(new Uint8Array(32).fill(51));
  await vault.getState().importFromFile(exportIdentity(local), "saved local passphrase"); vault.getState().lock();
  await renderAndStart();
  expect(vault.getState().account).toBe(local.account); expect(vault.getState().status).toBe("locked"); expect(container.textContent).not.toBe("Wallet ready");
});
it("cancels pending MetaMask sign-in when an unlocked local wallet is locked", async () => {
  let resolve!: (value: string) => void;
  const pending = new Promise<string>(done => { resolve = done; });
  request.mockImplementation(async ({ method }: { method: string }) => method === "personal_sign" ? pending : method === "eth_accounts" ? [address] : "0x1");
  await vault.getState().importFromFile(exportIdentity(portable), "saved local passphrase");
  await renderAndStart(); await act(async () => vault.getState().lock()); await act(async () => resolve(signature));
  expect(h.metamaskCancel).toHaveBeenCalledWith("browser-flow"); expect(h.metamask).not.toHaveBeenCalled(); expect(vault.getState().status).toBe("locked");
});
