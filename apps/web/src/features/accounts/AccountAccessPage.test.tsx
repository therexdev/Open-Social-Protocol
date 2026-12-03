import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { identityFromSeed } from "@osp/sdk";
const h = vi.hoisted(() => ({ config: vi.fn(), login: vi.fn(), signup: vi.fn(), verify: vi.fn(), reset: vi.fn(), forgot: vi.fn() }));
vi.mock("../../api/hostedAccounts", async original => ({ ...await original<typeof import("../../api/hostedAccounts")>(), hostedAccounts: h }));
import { identityExport } from "../../api/hostedAccounts";
import { VaultProvider } from "../../vault/context";
import { createVaultStore, type VaultStore } from "../../vault/store";
import { memoryStorage } from "../../vault/storage";
import { unsupportedPasskey } from "../../vault/passkey";
import { AccountAccessPage } from "./AccountAccessPage";

let container: HTMLDivElement, root: Root, vault: VaultStore;
const identity = identityExport(identityFromSeed(new Uint8Array(32).fill(46)));
const response = { identity, account: identity.account, links: [{ id: "email", provider: "email", email: "me@example.com" }] };
beforeEach(async () => {
  vi.clearAllMocks(); h.config.mockResolvedValue({ enabled: true, emailEnabled: true });
  h.login.mockResolvedValue(response); h.verify.mockResolvedValue(response); h.reset.mockResolvedValue(response);
  vault = createVaultStore({ storage: memoryStorage(), kdf: { N: 1024, r: 8, p: 1 }, passkey: unsupportedPasskey });
  await vault.getState().init();
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });
function Destination() { const location = useLocation(); return <p>Welcome registration {location.state?.from}</p>; }
async function render(url = "/account-access") {
  await act(async () => root.render(<VaultProvider store={vault}><MemoryRouter initialEntries={[url]}><Routes><Route path="/account-access" element={<AccountAccessPage />} /><Route path="/welcome" element={<Destination />} /></Routes></MemoryRouter></VaultProvider>));
}
async function fill(label: string, value: string) {
  const id = [...container.querySelectorAll("label")].find(item => item.textContent?.includes(label))?.htmlFor;
  const input = document.getElementById(id!) as HTMLInputElement;
  expect(input).toBeTruthy();
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });
}
async function submit() { await act(async () => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))); }
async function settled() { await act(async () => { await new Promise(resolve => setTimeout(resolve, 100)); }); }

it("opens the same portable wallet on email login and then goes through registration", async () => {
  await render(); await fill("Email address", "me@example.com"); await fill("Password", "correct online password"); await submit(); await settled();
  expect(h.login).toHaveBeenCalledWith("me@example.com", "correct online password");
  expect(vault.getState().account).toBe(identity.account);
  expect(vault.getState().exportFile()).toBe(JSON.stringify(identity));
  expect(container.textContent).toContain("Welcome registration");
});
it("requires the chosen password to confirm email and preserves registration for new identities", async () => {
  await render("/account-access?action=verify-email&token=one-time-token");
  expect(h.verify).not.toHaveBeenCalled();
  await fill("Password chosen for this confirmation", "only the real owner knows"); await submit(); await settled();
  expect(h.verify).toHaveBeenCalledWith("one-time-token", "only the real owner knows");
  expect(container.textContent).toContain("Welcome registration /linked-accounts");
});
it("ignores a login that completes after the user leaves", async () => {
  let complete!: (value: typeof response) => void;
  h.login.mockReturnValue(new Promise(resolve => { complete = resolve; }));
  await render(); await fill("Email address", "me@example.com"); await fill("Password", "correct online password"); await submit();
  await act(async () => root.render(<p>Another page</p>));
  await act(async () => complete(response)); await settled();
  expect(vault.getState().status).toBe("empty");
  expect(vault.getState().account).toBeUndefined();
  expect(container.textContent).toBe("Another page");
});
it("does not replace a different recovery-file wallet after online authentication", async () => {
  const original = await vault.getState().create("existing local passphrase");
  await render(); await fill("Email address", "me@example.com"); await fill("Password", "correct online password"); await submit(); await settled();
  expect(vault.getState().account).toBe(original.account);
  expect(container.textContent).toContain("different account");
});
it("keeps local account and recovery links available when the backend is absent", async () => {
  h.config.mockRejectedValue(new Error("not deployed")); await render();
  expect(container.textContent).toContain("Online sign-in is not available right now");
  expect(container.querySelector('a[href="/recover"]')).toBeTruthy();
  expect(container.querySelector('a[href="/welcome"]')).toBeTruthy();
  expect(container.querySelector('input[type="password"]')).toBeNull();
});
