import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { exportIdentity, identityFromSeed } from "@osp/sdk";
const h = vi.hoisted(() => ({ config: vi.fn(), facebookStart: vi.fn(), facebookStatus: vi.fn(), facebookCancel: vi.fn(), facebook: vi.fn() }));
vi.mock("../../api/hostedAccounts", async original => ({ ...await original<typeof import("../../api/hostedAccounts")>(), hostedAccounts: h }));
import { VaultProvider } from "../../vault/context";
import { createVaultStore, type VaultStore } from "../../vault/store";
import { memoryStorage } from "../../vault/storage";
import { unsupportedPasskey } from "../../vault/passkey";
import { AccountAccessPage } from "./AccountAccessPage";

let container: HTMLDivElement, root: Root, vault: VaultStore;
const portable = identityFromSeed(new Uint8Array(32).fill(47)), identity = JSON.parse(exportIdentity(portable));
beforeEach(async () => {
  vi.clearAllMocks();
  h.config.mockResolvedValue({ enabled: true, facebookEnabled: true, emailEnabled: false });
  h.facebookStart.mockImplementation(async () => ({ authorizationUrl: "https://www.facebook.com/v27.0/dialog/oauth?state=test", flowId: "browser-flow", expiresAt: Date.now() + 600_000 }));
  h.facebookStatus.mockResolvedValue({ status: "ready" }); h.facebookCancel.mockResolvedValue({ ok: true });
  h.facebook.mockResolvedValue({ account: identity.account, identity, links: [{ id: "facebook", provider: "facebook", email: "" }] });
  vi.spyOn(window, "open").mockReturnValue({ location: { href: "about:blank" }, opener: window, close: vi.fn(), closed: false } as unknown as Window);
  vault = createVaultStore({ storage: memoryStorage(), kdf: { N: 1024, r: 8, p: 1 }, passkey: unsupportedPasskey });
  await vault.getState().init();
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.restoreAllMocks(); });
async function renderAndStart() {
  await act(async () => root.render(<VaultProvider store={vault}><MemoryRouter initialEntries={["/account-access"]}><Routes>
    <Route path="/account-access" element={<AccountAccessPage />} /><Route path="/welcome" element={<p>Wallet ready</p>} />
  </Routes></MemoryRouter></VaultProvider>));
  await act(async () => container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
  await act(async () => [...container.querySelectorAll("button")].find(button => button.textContent === "Continue with Facebook")!.click());
}

it.each([false, true])("completes real Facebook widget login and navigation with an initially locked wallet=%s", async existing => {
  if (existing) { await vault.getState().importFromFile(exportIdentity(portable), "saved local passphrase"); vault.getState().lock(); }
  await renderAndStart();
  expect(container.textContent).toContain("Finish signing in on Facebook");
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 2_300)); });
  expect(h.facebookStart).toHaveBeenCalledWith(existing ? "login" : "create");
  expect(h.facebook).toHaveBeenCalledWith("browser-flow", !existing);
  expect(vault.getState().status).toBe("unlocked");
  expect(vault.getState().exportFile()).toBe(JSON.stringify(identity));
  expect(container.textContent).toBe("Wallet ready");
});

it("cancels the actual popup flow when the previously unlocked wallet is locked", async () => {
  await vault.getState().importFromFile(exportIdentity(portable), "saved local passphrase");
  await renderAndStart();
  await act(async () => vault.getState().lock());
  expect(h.facebookCancel).toHaveBeenCalledWith("browser-flow");
  expect(container.textContent).not.toContain("Finish signing in on Facebook");
  expect(h.facebook).not.toHaveBeenCalled();
  expect(vault.getState().status).toBe("locked");
});
