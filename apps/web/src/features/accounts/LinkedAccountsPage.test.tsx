import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { exportIdentity, identityFromSeed } from "@osp/sdk";
const h = vi.hoisted(() => ({ config: vi.fn(), request: vi.fn(), email: vi.fn(), xStart: vi.fn(), xError: vi.fn(), facebookStart: vi.fn(), facebookError: vi.fn(), metamaskStart: vi.fn(), metamaskError: vi.fn() }));
vi.mock("../../api/hostedAccounts", async original => ({ ...await original<typeof import("../../api/hostedAccounts")>(), hostedAccounts: { config: h.config, xStart: h.xStart, facebookStart: h.facebookStart }, signedAccountRequest: h.request }));
vi.mock("./GoogleSignIn", () => ({ GoogleSignIn: ({ onCredential, disabled }: { onCredential: (credential: string) => Promise<void>; disabled: boolean }) => <button disabled={disabled} onClick={() => void onCredential("google-credential")}>Test Google link</button> }));
vi.mock("./XSignIn", () => ({ XSignIn: ({ startFlow, onReady, onBusyChange, disabled }: { startFlow: () => Promise<unknown>; onReady: (id: string, assert: () => void) => Promise<void>; onBusyChange: (busy: boolean) => void; disabled: boolean }) => <button disabled={disabled} onClick={() => {
  onBusyChange(true); void startFlow().then(() => onReady("x-flow", () => {})).catch(h.xError).finally(() => onBusyChange(false));
}}>Test X link</button> }));
vi.mock("./FacebookSignIn", () => ({ FacebookSignIn: ({ startFlow, onReady, onBusyChange, disabled }: { startFlow: () => Promise<unknown>; onReady: (id: string, assert: () => void) => Promise<void>; onBusyChange: (busy: boolean) => void; disabled: boolean }) => <button disabled={disabled} onClick={() => {
  onBusyChange(true); void startFlow().then(() => onReady("facebook-flow", () => {})).catch(h.facebookError).finally(() => onBusyChange(false));
}}>Test Facebook link</button> }));
vi.mock("./MetaMaskSignIn", () => ({ MetaMaskSignIn: ({ mode, account, onReady, onBusyChange, disabled }: { mode: string; account: string; onReady: (id: string, signature: string, assert: () => void) => Promise<void>; onBusyChange: (busy: boolean) => void; disabled: boolean }) => <button disabled={disabled} onClick={() => {
  onBusyChange(true); void h.metamaskStart(mode, account).then(() => onReady("metamask-flow", "metamask-signature", () => {})).catch(h.metamaskError).finally(() => onBusyChange(false));
}}>Test MetaMask link</button> }));
import { AccountsError } from "../../api/hostedAccounts";
import { VaultProvider } from "../../vault/context";
import { createVaultStore, type VaultStore } from "../../vault/store";
import { memoryStorage } from "../../vault/storage";
import { unsupportedPasskey } from "../../vault/passkey";
import { LinkedAccountsPage } from "./LinkedAccountsPage";

let container: HTMLDivElement, root: Root, vault: VaultStore;
const identity = identityFromSeed(new Uint8Array(32).fill(49));
const password = "chosen-online-password";
beforeEach(async () => {
  vi.clearAllMocks();
  h.config.mockResolvedValue({ enabled: true, emailEnabled: true, googleClientId: "google-client", xEnabled: true, facebookEnabled: true, metamaskEnabled: true });
  h.facebookStart.mockResolvedValue({ flowId: "facebook-flow" });
  h.xStart.mockResolvedValue({ flowId: "x-flow" });
  h.metamaskStart.mockResolvedValue({ flowId: "metamask-flow" });
  h.email.mockResolvedValue({ ok: true });
  h.request.mockImplementation((path: string) => {
    if (path === "/links") return Promise.resolve({ account: identity.account, links: [{ id: "existing-google", provider: "google", email: "existing@example.com" }], discoverable: false });
    if (path === "/email/link") return h.email();
    return Promise.resolve({ ok: true });
  });
  vault = createVaultStore({ storage: memoryStorage(), kdf: { N: 1024, r: 8, p: 1 }, passkey: unsupportedPasskey });
  await vault.getState().init(); await vault.getState().importFromFile(exportIdentity(identity), "local passphrase");
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  await act(async () => root.render(<VaultProvider store={vault}><MemoryRouter><LinkedAccountsPage /></MemoryRouter></VaultProvider>));
  await act(async () => { const label = [...container.querySelectorAll("label")].find(item => item.textContent?.includes("I understand and want to link"))!; (label.querySelector("input") as HTMLInputElement).click(); });
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });
const form = () => container.querySelector<HTMLFormElement>('form[aria-label="Link email account"]')!;
const submitButton = () => form().querySelector<HTMLButtonElement>('button[type="submit"]')!;
function input(label: string) {
  const id = [...form().querySelectorAll("label")].find(item => item.textContent === label)!.htmlFor;
  return document.getElementById(id) as HTMLInputElement;
}
async function fill(label: string, value: string) {
  await act(async () => { const element = input(label); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(element, value); element.dispatchEvent(new Event("input", { bubbles: true })); });
}
async function enter(email = "same-wallet@example.com", chosen = password, repeated = chosen) {
  await fill("Email address to link", email); await fill("Online password", chosen); await fill("Repeat online password", repeated);
}
async function submit() { await act(async () => form().dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))); }

it("shows pending and success next to submit when a Google login is already linked", async () => {
  let resolve!: (value: object) => void;
  h.email.mockReturnValue(new Promise(done => { resolve = done; }));
  expect(container.textContent).toContain("existing@example.com");
  await enter(); await submit();
  expect(submitButton().disabled).toBe(true);
  expect(submitButton().getAttribute("aria-busy")).toBe("true");
  expect(form().querySelector('[role="status"]')?.textContent).toBe("Sending confirmation email…");
  await submit(); expect(h.email).toHaveBeenCalledTimes(1);
  await act(async () => resolve({ ok: true }));
  expect(form().querySelector('[role="status"]')?.textContent).toContain("Check your inbox at same-wallet@example.com, including spam");
  expect(form().querySelector('[role="status"]')?.textContent).toContain("online password you just chose");
  expect(container.querySelectorAll('[role="status"]')).toHaveLength(1);
  expect(submitButton().disabled).toBe(false);
  expect(input("Online password").value).toBe("");
  expect(h.request.mock.calls.find(call => call[0] === "/email/link")?.slice(0, 3)).toEqual(["/email/link", "link-email", { email: "same-wallet@example.com", password, identity: JSON.parse(exportIdentity(identity)) }]);
  expect(vault.getState().account).toBe(identity.account);
});

it.each([
  ["", password, password, "Enter the email address you want to link.", "Email address to link"],
  ["not-an-email", password, password, "Enter a valid email address.", "Email address to link"],
  ["me@example.com", "short", "short", "Choose an online password of at least 12 characters.", "Online password"],
  ["me@example.com", password, "", "Repeat your online password to confirm it.", "Repeat online password"],
  ["me@example.com", password, "different-online-password", "The passwords do not match.", "Repeat online password"],
])("keeps validation visible without sending email (%s)", async (email, chosen, repeated, message, invalidField) => {
  await enter(email, chosen, repeated); await submit();
  expect(form().noValidate).toBe(true);
  expect(form().querySelector('[role="alert"]')?.textContent).toContain(message);
  expect(container.querySelectorAll('[role="alert"]')).toHaveLength(1);
  expect(input(invalidField).getAttribute("aria-invalid")).toBe("true");
  expect(h.email).not.toHaveBeenCalled();
  expect(submitButton().disabled).toBe(false);
});

it.each([
  [new AccountsError("Confirmation email could not be sent. Please try again.", 503, "mail_failed"), "Confirmation email could not be sent. Please try again."],
  [new AccountsError("Too many attempts. Please try again later.", 429, "rate_limited"), "Too many attempts. Wait before trying again, and check your inbox or spam folder for an earlier confirmation."],
])("shows service errors by the email button and preserves the entered fields (%s)", async (error, message) => {
  h.email.mockRejectedValue(error); await enter(); await submit();
  expect(form().querySelector('[role="alert"]')?.textContent).toBe(message);
  expect(container.querySelectorAll('[role="alert"]')).toHaveLength(1);
  expect(input("Online password").value).toBe(password);
  expect(submitButton().disabled).toBe(false);
});

it("retains feedback for Google linking outside the email form", async () => {
  await act(async () => [...container.querySelectorAll("button")].find(button => button.textContent === "Test Google link")!.click());
  expect(container.textContent).toContain("Google linked. Sign in with this Google account");
  expect(form().querySelector('[role="status"]')).toBeNull();
  expect(h.request.mock.calls.find(call => call[0] === "/google/link")?.slice(0, 2)).toEqual(["/google/link", "link-google"]);
});
it("links X to the existing recovery-file wallet with a fresh wallet approval", async () => {
  const before = vault.getState().exportFile();
  await act(async () => [...container.querySelectorAll("button")].find(button => button.textContent === "Test X link")!.click());
  expect(h.xStart).toHaveBeenCalledWith("link", identity.account);
  const linked = h.request.mock.calls.find(call => call[0] === "/x/link");
  expect(linked?.slice(0, 3)).toEqual(["/x/link", "link-x", { flowId: "x-flow", identity: JSON.parse(exportIdentity(identity)) }]);
  expect(linked?.[3].account).toBe(identity.account);
  expect(typeof linked?.[4]).toBe("function");
  expect(container.textContent).toContain("X linked. Sign in with this X account to open the same wallet");
  expect(vault.getState().exportFile()).toBe(before);
  expect(h.xError).not.toHaveBeenCalled();
});
it("links MetaMask to the existing recovery-file wallet with a fresh Koinos approval", async () => {
  const before = vault.getState().exportFile();
  await act(async () => [...container.querySelectorAll("button")].find(button => button.textContent === "Test MetaMask link")!.click());
  expect(h.metamaskStart).toHaveBeenCalledWith("link", identity.account);
  const linked = h.request.mock.calls.find(call => call[0] === "/metamask/link");
  expect(linked?.slice(0, 3)).toEqual(["/metamask/link", "link-metamask", { flowId: "metamask-flow", signature: "metamask-signature", identity: JSON.parse(exportIdentity(identity)) }]);
  expect(linked?.[3].account).toBe(identity.account); expect(typeof linked?.[4]).toBe("function");
  expect(container.textContent).toContain("MetaMask linked. Sign in with this Ethereum account");
  expect(vault.getState().exportFile()).toBe(before); expect(h.metamaskError).not.toHaveBeenCalled();
});
it("rejects a MetaMask link completed after the current OS wallet is locked", async () => {
  let ready!: (value: object) => void; h.metamaskStart.mockReturnValue(new Promise(resolve => { ready = resolve; }));
  await act(async () => [...container.querySelectorAll("button")].find(button => button.textContent === "Test MetaMask link")!.click());
  await act(async () => vault.getState().lock()); await act(async () => ready({ flowId: "metamask-flow" }));
  expect(h.request.mock.calls.some(call => call[0] === "/metamask/link")).toBe(false); expect(h.metamaskError.mock.calls[0]?.[0].message).toContain("locked or changed");
});
it("preserves confirmed MetaMask linking when the following list refresh fails", async () => {
  h.request.mockImplementation((path: string) => path === "/links" ? Promise.reject(new Error("temporary outage")) : Promise.resolve({ ok: true }));
  await act(async () => [...container.querySelectorAll("button")].find(button => button.textContent === "Test MetaMask link")!.click());
  expect(container.textContent).toContain("MetaMask linked to this wallet"); expect(container.textContent).toContain("use Refresh"); expect(h.metamaskError).not.toHaveBeenCalled();
});
it("shows a linked Ethereum address and does not offer email discovery for MetaMask alone", async () => {
  const address = "0x1234567890123456789012345678901234567890";
  h.request.mockImplementation((path: string) => Promise.resolve(path === "/links" ? { account: identity.account, links: [{ id: "wallet", provider: "metamask", email: "", address }], discoverable: false } : { ok: true }));
  await act(async () => [...container.querySelectorAll("button")].find(button => button.textContent === "Refresh")!.click());
  expect(container.textContent).toContain(address); expect(container.textContent).not.toContain("Receive tokens by email");
});
it("rejects an X link approved after the wallet is locked", async () => {
  let ready!: (value: object) => void;
  h.xStart.mockReturnValue(new Promise(resolve => { ready = resolve; }));
  await act(async () => [...container.querySelectorAll("button")].find(button => button.textContent === "Test X link")!.click());
  await act(async () => vault.getState().lock());
  await act(async () => ready({ flowId: "x-flow" }));
  expect(h.request.mock.calls.some(call => call[0] === "/x/link")).toBe(false);
  expect(h.xError.mock.calls[0]?.[0].message).toContain("locked or changed");
  expect(container.textContent).toContain("Unlock your account");
});
it("keeps a successful X link confirmed when the following list refresh fails", async () => {
  h.request.mockImplementation((path: string) => path === "/links" ? Promise.reject(new Error("temporary outage")) : Promise.resolve({ ok: true }));
  await act(async () => [...container.querySelectorAll("button")].find(button => button.textContent === "Test X link")!.click());
  expect(container.textContent).toContain("X linked to this wallet");
  expect(container.textContent).toContain("You do not need to link X again");
  expect(h.xError).not.toHaveBeenCalled();
});
it("labels X with its username and does not offer email discovery for an X-only account", async () => {
  h.request.mockImplementation((path: string) => Promise.resolve(path === "/links"
    ? { account: identity.account, links: [{ id: "x-login", provider: "x", email: "", username: "same_wallet" }], discoverable: false }
    : { ok: true }));
  await act(async () => [...container.querySelectorAll("button")].find(button => button.textContent === "Refresh")!.click());
  expect(container.textContent).toContain("@same_wallet");
  expect(container.textContent).not.toContain("Receive tokens by email");
  expect(container.querySelector('button[disabled]')?.textContent).toBeTruthy();
});

it("links Facebook to the same wallet with fresh Koinos proof and no email alias", async () => {
  const before = vault.getState().exportFile();
  await act(async () => [...container.querySelectorAll("button")].find(button => button.textContent === "Test Facebook link")!.click());
  expect(h.facebookStart).toHaveBeenCalledWith("link", identity.account);
  const linked = h.request.mock.calls.find(call => call[0] === "/facebook/link");
  expect(linked?.slice(0, 3)).toEqual(["/facebook/link", "link-facebook", { flowId: "facebook-flow", identity: JSON.parse(exportIdentity(identity)) }]);
  expect(linked?.[3].account).toBe(identity.account); expect(typeof linked?.[4]).toBe("function");
  expect(container.textContent).toContain("Facebook linked. Sign in with this Facebook account");
  expect(vault.getState().exportFile()).toBe(before); expect(h.facebookError).not.toHaveBeenCalled();
});
it("rejects a Facebook link completed after the local wallet is locked", async () => {
  let ready!: (value: object) => void; h.facebookStart.mockReturnValue(new Promise(resolve => { ready = resolve; }));
  await act(async () => [...container.querySelectorAll("button")].find(button => button.textContent === "Test Facebook link")!.click());
  await act(async () => vault.getState().lock()); await act(async () => ready({ flowId: "facebook-flow" }));
  expect(h.request.mock.calls.some(call => call[0] === "/facebook/link")).toBe(false); expect(h.facebookError.mock.calls[0]?.[0].message).toContain("locked or changed");
});
it("preserves confirmed Facebook linking after a list refresh failure", async () => {
  h.request.mockImplementation((path: string) => path === "/links" ? Promise.reject(new Error("temporary outage")) : Promise.resolve({ ok: true }));
  await act(async () => [...container.querySelectorAll("button")].find(button => button.textContent === "Test Facebook link")!.click());
  expect(container.textContent).toContain("Facebook linked to this wallet"); expect(container.textContent).toContain("use Refresh"); expect(h.facebookError).not.toHaveBeenCalled();
});
it("labels Facebook and hides email discovery when it is the only sign-in method", async () => {
  h.request.mockImplementation((path: string) => Promise.resolve(path === "/links" ? { account: identity.account, links: [{ id: "facebook", provider: "facebook", email: "" }], discoverable: false } : { ok: true }));
  await act(async () => [...container.querySelectorAll("button")].find(button => button.textContent === "Refresh")!.click());
  expect(container.textContent).toContain("Linked Facebook account"); expect(container.textContent).not.toContain("Receive tokens by email");
});

it("renders Facebook display names as text without treating them as email aliases", async () => {
  const displayName = "<img src=x onerror=alert(1)>";
  h.request.mockImplementation((path: string) => Promise.resolve(path === "/links" ? { account: identity.account, links: [{ id: "facebook", provider: "facebook", email: "", displayName }], discoverable: false } : { ok: true }));
  await act(async () => [...container.querySelectorAll("button")].find(button => button.textContent === "Refresh")!.click());
  expect(container.textContent).toContain(displayName); expect(container.querySelector("img[src=x]")).toBeNull();
  expect(container.textContent).not.toContain("Receive tokens by email");
});
