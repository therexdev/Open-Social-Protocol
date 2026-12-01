import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { VaultProvider } from "../../../web/src/vault/context";
import { createVaultStore } from "../../../web/src/vault/store";
import { memoryStorage } from "../../../web/src/vault/storage";
import { unsupportedPasskey } from "../../../web/src/vault/passkey";
import { createTestBackground, TEST_KDF } from "../test/support";
import { rpc } from "../shared/rpc";
import { FacebookSettings } from "./FacebookSettings";
import { usePanel } from "./store";

vi.mock("../shared/rpc", () => ({ rpc: vi.fn() }));
vi.mock("../options/App", () => ({ OptionsApp: () => null }));
vi.mock("../../../web/src/features/profile/useProfileName", () => ({ useProfileName: () => "Rex" }));

it("recovers a locked browser connection from the full account with confirmation and preserves the full identity", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const t = createTestBackground();
  vi.mocked(rpc).mockImplementation((type, payload) => t.call(type, payload));
  const vault = createVaultStore({ storage: memoryStorage(), passkey: unsupportedPasskey, kdf: TEST_KDF });
  await vault.getState().init();
  await vault.getState().create("full account passphrase");
  const identity = vault.getState().exportFile();
  await t.call("vault.import", { identity, passphrase: "old connection passphrase" });
  await t.call("vault.lock");
  usePanel.setState({ status: undefined, error: undefined, busy: false });
  const box = document.createElement("div"); document.body.append(box); const root = createRoot(box);
  const fill = async (input: HTMLInputElement, value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  try {
    await act(async () => root.render(<MemoryRouter><VaultProvider store={vault}><FacebookSettings/></VaultProvider></MemoryRouter>));
    expect(box.textContent).toContain("Unlock browser connection");
    const unlock = box.querySelector("form")!;
    await fill(unlock.querySelector("input")!, "full account passphrase");
    await act(async () => { unlock.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    await vi.waitFor(() => expect(box.textContent).toContain("This passphrase did not open the saved browser connection"));
    await act(async () => { box.querySelector("summary")!.click(); });
    // jsdom queues the native toggle event.
    await act(async () => { box.querySelector("details")!.dispatchEvent(new Event("toggle")); });
    const reconnect = box.querySelector("details form")!;
    const inputs = reconnect.querySelectorAll<HTMLInputElement>("input");
    await fill(inputs[0]!, "new connection passphrase");
    await fill(inputs[1]!, "does not match");
    await act(async () => { reconnect.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    expect(box.textContent).toContain("The passphrases do not match.");
    expect((await t.background.vault.status()).status).toBe("locked");
    await fill(inputs[1]!, "new connection passphrase");
    await act(async () => { reconnect.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    await vi.waitFor(() => expect(box.textContent).toContain("Your browser connection is ready"));
    expect(box.textContent).toContain("Authorize this browser");
    expect(box.textContent).not.toContain("This passphrase did not open");
    expect(vault.getState().exportFile()).toBe(identity);
    expect(vault.getState().status).toBe("unlocked");
    await t.call("vault.lock");
    await t.call("vault.unlock", { passphrase: "new connection passphrase" });
  } finally {
    await act(async () => root.unmount()); box.remove();
    usePanel.setState({ status: undefined, error: undefined, busy: false });
  }
});
