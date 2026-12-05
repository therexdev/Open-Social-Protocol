import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { NICKNAMES_CHAIN_ID, ProtocolClient } from "@osp/sdk";
import { BROWSER_PLUGIN } from "./features/plugin/pluginRelease";
import { App, type AppProps } from "./App";
import { IndexerClient } from "./api/indexer";
import type { Services } from "./api/services";
import { useAccount } from "./stores/account";
import { fakeIndexerFetch, fakeProvider, fixtureDeployment } from "./testing/fixtures";
import { createVaultStore, VAULT_KEY } from "./vault/store";
import { memoryStorage } from "./vault/storage";
import { unsupportedPasskey } from "./vault/passkey";
import { returnPath } from "./features/onboarding/OnboardingPage";

const kdf = { N: 1024, r: 8, p: 1 };
let root: Root | undefined;
let container: HTMLDivElement | undefined;

/** A deployed network with an empty chain (nobody registered) and a fake indexer recording its requests. */
function deployedServices(calls: string[]): AppProps["services"] {
  const deployment = fixtureDeployment("harbinger");
  return (resolved): Services => ({
    resolved: { ...resolved, deployment, deployed: true, chainId: deployment.chainId, indexerUrl: "https://indexer.test", sponsorUrls: [] },
    indexer: new IndexerClient({ baseUrl: "https://indexer.test", fetch: fakeIndexerFetch({ "/v1/feed": { items: [], nextCursor: null } }, calls) }),
    protocol: new ProtocolClient({ rpc: fakeProvider(), deployment }),
  });
}

// Keep offline tests independent of the repository's live deployment manifest.
const notDeployedServices: NonNullable<AppProps["services"]> = (resolved) => ({
  resolved: {
    ...resolved,
    deployed: false,
    deploymentMessage: "Protocol contracts are not deployed on harbinger yet",
    indexerUrl: "",
    sponsorUrls: [],
  },
  indexer: new IndexerClient({ baseUrl: "" }),
});

function RouteLocation() {
  const location = useLocation();
  return <output hidden data-testid="route-location">{location.pathname + location.search + location.hash}</output>;
}

async function render(path: string, vault = createVaultStore({ storage: memoryStorage(), kdf, passkey: unsupportedPasskey }), services: AppProps["services"] = notDeployedServices) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(
      <MemoryRouter initialEntries={[path]}>
        <App vault={vault} services={services} />
        <RouteLocation/>
      </MemoryRouter>,
    );
  });
  // let the vault init resolve
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
  return { vault, container: container! };
}

async function submitUnlock(container: HTMLElement, passphrase: string) {
  const input = container.querySelector("input[type='password']") as HTMLInputElement;
  expect(input).not.toBeNull();
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, passphrase);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => {
    input.form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  // Wait for the async KDF/UI state, not a machine-speed-dependent 50 ms delay.
  await vi.waitFor(async () => {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
    expect(container.querySelector('button[aria-busy="true"]')).toBeNull();
  }, { timeout: 5000, interval: 20 });
}

afterEach(async () => {
  await act(async () => {
    root?.unmount();
  });
  container?.remove();
  useAccount.getState().reset();
});

describe("App", () => {
  it.each(["/groups", "/groups/"])("opens Spaces from the old %s link without losing query or fragment", async path => {
    const vault = createVaultStore({ storage: memoryStorage(), kdf, passkey: unsupportedPasskey });
    await vault.getState().init();
    await vault.getState().create("correct horse battery");
    const context = "?from=bookmark#members";
    const { container } = await render(path + context, vault);
    expect(container.querySelector('[data-testid="route-location"]')?.textContent).toBe("/spaces" + context);
    expect(container.querySelector("h1")?.textContent).toBe("Your spaces");
    expect(container.querySelector('#desktop-nav a[href="/spaces"]')?.textContent).toBe("Spaces");
    expect(container.querySelector('#desktop-nav a[href="/groups"]')).toBeNull();
  });

  it.each(["/messages", "/messages/legacy", "/messages/legacy/", "/chats/legacy", "/chats/legacy/history"])("opens current Chats from retired URL %s and preserves link context", async path => {
    const vault = createVaultStore({ storage: memoryStorage(), kdf, passkey: unsupportedPasskey });
    await vault.getState().init();
    await vault.getState().create("correct horse battery");
    const context = "?group=example&channel=general#latest";
    const { container } = await render(path + context, vault);
    expect(container.querySelector('[data-testid="route-location"]')?.textContent).toBe("/chats" + context);
    expect(container.querySelector(".chat-workspace")).not.toBeNull();
    expect(container.querySelector(".chat-inbox-footer")).toBeNull();
    expect(container.querySelector('a[href*="/legacy"]')).toBeNull();
    expect(container.textContent).not.toContain("Earlier chats");
  });

  it("unlocks an account saved before a failed registration and resumes that same account", async () => {
    const storage = memoryStorage();
    const original = createVaultStore({ storage, kdf, passkey: unsupportedPasskey });
    await original.getState().init();
    const identity = await original.getState().create("correct horse battery");
    const saved = structuredClone(storage.map.get(VAULT_KEY));
    // A new store models reloading after creating the vault but before registration.
    const reloaded = createVaultStore({ storage, kdf, passkey: unsupportedPasskey });
    const { container } = await render("/welcome", reloaded, deployedServices([]));
    expect(container.textContent).toContain("Unlock your account");
    expect(container.textContent).not.toContain("Create an account");
    await submitUnlock(container, "incorrect passphrase");
    expect(reloaded.getState().status).toBe("locked");
    expect(container.querySelector(".notice-error")).not.toBeNull();
    expect(storage.map.get(VAULT_KEY)).toEqual(saved);
    await submitUnlock(container, "correct horse battery");
    expect(reloaded.getState().status).toBe("unlocked");
    expect(reloaded.getState().account).toBe(identity.account);
    expect(container.textContent).toContain("Join the network");
    expect(container.textContent).toContain("Register on the network");
    expect(container.textContent).not.toContain("Create an account");
    expect(storage.map.get(VAULT_KEY)).toEqual(saved);
  });

  it("refreshes the confirmed OSAT balance and its USD total, keeping exact cents", async () => {
    const vault = createVaultStore({ storage: memoryStorage(), kdf, passkey: unsupportedPasskey });
    await vault.getState().init();
    const identity = await vault.getState().create("correct horse battery");
    const protocol = new ProtocolClient({ rpc: fakeProvider(), deployment: fixtureDeployment("harbinger") });
    const balance = vi.spyOn(protocol.reads.token, "get_account");
    const account = { free_credits: "0", token_credits: "0", updated_at: "0" };
    balance.mockResolvedValue({ capacity: "0", value: { ...account, balance: "250", resource_version: 2, transferable: "1" } });
    const { container } = await render("/about", vault, resolved => ({ ...deployedServices([])!(resolved), protocol }));
    const badge = container.querySelector<HTMLAnchorElement>("header .header-osat")!;
    expect(balance).toHaveBeenCalledWith({ account: identity.account });
    expect(badge.href).toMatch(/\/tokens$/);
    expect(badge.textContent).toContain("250 OSAT");
    expect(badge.querySelector("small")?.textContent).toBe("Total: $42.50");
    expect(container.querySelector("header .mobile-search")).toBeNull();

    balance.mockResolvedValue({ capacity: "0", value: { ...account, balance: "18446744073709551615", transferable: "1", resource_version: 2 } });
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    expect(badge.textContent).toContain("18,446,744,073,709,551,615 OSAT");
    expect(badge.querySelector("small")?.textContent).toBe("Total: $3,135,946,492,530,623,774.55");

    balance.mockResolvedValue({ capacity: "0", value: { ...account, balance: "0" } });
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    expect(badge.querySelector("strong")?.textContent).toBe("0 OSAT");
    expect(badge.querySelector("small")?.textContent).toBe("Total: $0.00");
    balance.mockRejectedValue(new Error("Offline"));
    await act(async () => { window.dispatchEvent(new Event("online")); });
    expect(badge.querySelector("strong")?.textContent).toBe("— OSAT");
    expect(badge.textContent).not.toContain("$");
    await act(async () => { vault.getState().lock(); });
    expect(badge.querySelector("strong span")).toBeNull();
    expect(badge.textContent).not.toContain("$");
    expect(badge.getAttribute("aria-label")).not.toContain("$");
  });

  it("hides the USD total when the visitor has no wallet", async () => {
    const { container } = await render("/about", undefined, deployedServices([]));
    const badge = container.querySelector("header .header-osat")!;
    expect(badge.textContent?.trim()).toBe("OSAT");
    expect(badge.getAttribute("aria-label")).not.toContain("$");
  });

  it("only values OSAT holdings at the test rate on Harbinger", async () => {
    const vault = createVaultStore({ storage: memoryStorage(), kdf, passkey: unsupportedPasskey });
    await vault.getState().init();
    await vault.getState().create("correct horse battery");
    const protocol = new ProtocolClient({ rpc: fakeProvider(), deployment: fixtureDeployment("mainnet") });
    vi.spyOn(protocol.reads.token, "get_account").mockResolvedValue({
      capacity: "0", value: { balance: "250", free_credits: "0", token_credits: "0", updated_at: "0" },
    });
    const { container } = await render("/about", vault, resolved => ({ ...deployedServices([])!({ ...resolved, network: "mainnet" }), protocol }));
    const badge = container.querySelector("header .header-osat")!;
    expect(badge.textContent?.trim()).toBe("250 OSAT");
    expect(badge.getAttribute("aria-label")).not.toContain("$");
  });

  it("provides a working Unlock action from the public feed", async () => {
    const vault = createVaultStore({ storage: memoryStorage(), kdf, passkey: unsupportedPasskey });
    await vault.getState().init();
    await vault.getState().create("correct horse battery");
    vault.getState().lock();
    const { container } = await render("/", vault, deployedServices([]));
    const link = container.querySelector(".topbar-actions a") as HTMLAnchorElement;
    expect(link.textContent).toBe("Unlock");
    await act(async () => { link.click(); });
    expect(container.textContent).toContain("Unlock your account");
    expect(container.querySelector("input[type='password']")).not.toBeNull();
  });

  it("opens the passphrase form from Settings and returns a registered account there", async () => {
    const vault = createVaultStore({ storage: memoryStorage(), kdf, passkey: unsupportedPasskey });
    await vault.getState().init();
    await vault.getState().create("correct horse battery");
    vault.getState().lock();
    const { container } = await render("/settings", vault, deployedServices([]));
    const link = [...container.querySelectorAll("a")].find((a) => a.textContent === "Go to unlock")!;
    await act(async () => { link.click(); });
    expect(container.textContent).toContain("Unlock your account");
    await submitUnlock(container, "correct horse battery");
    await act(async () => { useAccount.getState().markRegistered(vault.getState().account!); });
    expect(container.textContent).toContain("Network and endpoints");
    expect(container.textContent).toContain("Export identity file");
    expect(container.textContent).not.toContain("Register on the network");
  });

  it("returns to the unlock form if unfinished registration is locked again", async () => {
    const vault = createVaultStore({ storage: memoryStorage(), kdf, passkey: unsupportedPasskey });
    await vault.getState().init();
    const identity = await vault.getState().create("correct horse battery");
    const { container } = await render("/welcome", vault, deployedServices([]));
    expect(container.textContent).toContain("Register on the network");
    await act(async () => { vault.getState().lock(); });
    expect(container.textContent).toContain("Unlock your account");
    await submitUnlock(container, "correct horse battery");
    expect(container.textContent).toContain("Register on the network");
    expect(vault.getState().account).toBe(identity.account);
  });

  it("keeps typed display name and handle mounted while background registration checks retry", async () => {
    const vault = createVaultStore({ storage: memoryStorage(), kdf, passkey: unsupportedPasskey });
    await vault.getState().init();
    await vault.getState().create("correct horse battery");
    const protocol = new ProtocolClient({ rpc: fakeProvider(), deployment: { ...fixtureDeployment("mainnet"), chainId: NICKNAMES_CHAIN_ID } });
    const read = vi.spyOn(protocol.reads.identity, "get_identity").mockResolvedValue(undefined);
    const { container } = await render("/welcome", vault, resolved => ({ ...deployedServices([])!(resolved), protocol }));
    // Avoid selector escaping dependencies in jsdom's synthetic React field IDs.
    const fields = [...container.querySelectorAll<HTMLInputElement>("form input")];
    const name = fields[0]!, handle = fields[1]!;
    expect(name.disabled).toBe(false); expect(handle.disabled).toBe(false);
    await act(async () => {
      for (const [input, value] of [[name, "A name still being edited"], [handle, "unhurried-handle"]] as const) {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }
    });
    let fail!: (reason: Error) => void;
    read.mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject; }));
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    expect(useAccount.getState()).toMatchObject({ registration: "unregistered", checking: true });
    expect(container.querySelector("form input")).toBe(name);
    expect(name.value).toBe("A name still being edited"); expect(handle.value).toBe("unhurried-handle");
    await act(async () => { fail(Error("Temporary RPC timeout")); });
    expect(container.querySelector("form input")).toBe(name);
    expect(name.value).toBe("A name still being edited"); expect(handle.value).toBe("unhurried-handle");
    expect(container.textContent).not.toContain("Checking account registration");
  });

  it("does not loop back to onboarding after unlocking", () => {
    expect(returnPath({ from: "/welcome?resume=1#account" })).toBe("/");
    expect(returnPath({ from: "/post/example?view=full#replies" })).toBe("/post/example?view=full#replies");
  });

  it("lets a fresh visitor browse and shows the not-deployed banner", async () => {
    const { container } = await render("/");
    expect(container.querySelector('[aria-label="Feed presentation"]')).not.toBeNull();
    expect(container.querySelector('h1')?.textContent).toBe("Your feed");
    expect(container.textContent).not.toContain("Welcome to Open Social");
    expect(container.textContent).toContain("Protocol contracts are not deployed on harbinger yet");
    expect(container.querySelector("nav[aria-label='Primary']")).not.toBeNull();
    expect(container.querySelector(".mobile-brand")?.textContent).toBe("OpenSocial");
    expect(container.querySelector(".mobile-brand .brand-light")?.textContent).toBe("Social");
    expect(container.querySelectorAll(".topbar .feed-switch")).toHaveLength(1);
    expect(container.querySelector(".mobile-more")?.closest(".topbar")).not.toBeNull();
  });

  it("renders settings without an account and the unlock screen when locked", async () => {
    const { container } = await render("/settings");
    expect(container.textContent).toContain("Network and endpoints");
    expect(container.textContent).toContain("About and decentralization");
    const vault = createVaultStore({ storage: memoryStorage(), kdf, passkey: unsupportedPasskey });
    await vault.getState().init();
    await vault.getState().create("correct horse battery");
    vault.getState().lock();
    await act(async () => {
      root?.unmount();
    });
    container.remove();
    const locked = await render("/compose", vault);
    expect(locked.container.textContent).toContain("Unlock your account");
  });

  it("shows the composer for an unlocked account with actions disabled while not deployed", async () => {
    const vault = createVaultStore({ storage: memoryStorage(), kdf, passkey: unsupportedPasskey });
    await vault.getState().init();
    await vault.getState().create("correct horse battery");
    const { container } = await render("/compose", vault);
    expect(container.textContent).toContain("Who can read it");
    expect(container.textContent).toContain("not deployed");
    const submit = container.querySelector("main button[type='submit']") as HTMLButtonElement | null;
    expect(submit?.disabled).toBe(true);
  });

  it("opens a public deep link directly for a first-time visitor without creating an account", async () => {
    const { container, vault } = await render("/post/abc123", undefined, deployedServices([]));
    expect(container.textContent).toContain("Back to feed");
    expect(container.textContent).not.toContain("Welcome to Open Social");
    expect(container.querySelector(".guest-join")?.textContent).toBe("Join Open Social");
    expect(vault.getState().status).toBe("empty");
    expect(vault.getState().account).toBeUndefined();
  });

  it("tells an unlocked but unregistered account to register and disables actions until then", async () => {
    const vault = createVaultStore({ storage: memoryStorage(), kdf, passkey: unsupportedPasskey });
    await vault.getState().init();
    await vault.getState().create("correct horse battery");
    const { container } = await render("/compose", vault, deployedServices([]));
    expect(container.textContent).toContain("not registered on the network yet");
    expect(container.querySelector("a[href='/welcome']")).not.toBeNull();
    expect(container.textContent).toContain("Register your account on the network first.");
    const submit = container.querySelector("main button[type='submit']") as HTMLButtonElement | null;
    expect(submit?.disabled).toBe(true);
  });

  it("does not ask the indexer for the friends feed while the account is locked", async () => {
    const vault = createVaultStore({ storage: memoryStorage(), kdf, passkey: unsupportedPasskey });
    await vault.getState().init();
    await vault.getState().create("correct horse battery");
    vault.getState().lock();
    const calls: string[] = [];
    const { container } = await render("/", vault, deployedServices(calls));
    expect(calls.some((c) => c.includes("scope=public"))).toBe(true);
    const friendsTab = container.querySelector<HTMLButtonElement>("button[role='switch']")!;
    await act(async () => {
      friendsTab.click();
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(container.textContent).toContain("Unlock your account to see posts from your friends");
    expect(calls.some((c) => c.includes("scope=friends"))).toBe(false);
    expect(container.querySelector(".notice-error")).toBeNull();
  });
});

it("explains the protocol on a public About page without requiring an account", async () => {
  const { container } = await render("/about");
  const main = container.querySelector("main")!;
  expect(main.textContent).toContain("The website and plugin are your tools");
  expect(main.textContent).toContain("Removing a friend stops sharing access to future");
  expect(main.textContent).not.toContain("Welcome to Open Social");
  expect(container.querySelector("nav[aria-label='Primary'] a[href='/compose']")).toBeNull();
  expect(container.querySelector("nav[aria-label='Primary'] a[href='/me']")).not.toBeNull();
});
it("takes an unlocked account to its own profile from /me", async () => {
  const vault = createVaultStore({ storage: memoryStorage(), kdf, passkey: unsupportedPasskey });
  await vault.getState().init();
  const identity = await vault.getState().create("correct horse battery");
  const { container } = await render("/me", vault, deployedServices([]));
  expect(container.querySelector("main")!.textContent).toContain("Edit profile");
  expect(container.querySelector("main")!.textContent).toContain(identity.account);
  expect(container.querySelector("main a[href^='/compose']")).not.toBeNull();
  expect(container.querySelector(".sidebar-profile")).toBeNull();
  const avatar = container.querySelector<HTMLAnchorElement>('.topbar a[aria-label="View your profile"]')!;
  expect(avatar.getAttribute("href")).toBe(`/u/${identity.account}`);
  expect(avatar.querySelector("button")).toBeNull();
  await act(async () => container.querySelector<HTMLAnchorElement>("nav[aria-label='Primary'] a[href='/']")!.click());
  await act(async () => avatar.click());
  expect(container.querySelector("main")!.textContent).toContain("Edit profile");
});
it("offers nickname search without making visitors create an account first", async () => {
  const { container } = await render("/people");
  expect(container.querySelector("main input[type='search']")).not.toBeNull();
  expect(container.querySelector("main")!.textContent).toContain("Names aren’t unique");
});
it("keeps loaded feed panels mounted during repeated scope changes", async () => {
  const vault = createVaultStore({ storage: memoryStorage(), kdf, passkey: unsupportedPasskey });
  await vault.getState().init();
  await vault.getState().create("correct horse battery");
  const calls: string[] = [];
  const { container } = await render("/", vault, deployedServices(calls));
  // Panels load on first visit, then stay mounted when changing scopes.
  await act(async () => container.querySelector<HTMLButtonElement>("button[role='switch']")!.click());
  const publicPanel = container.querySelector("#feed-public");
  const friendsPanel = container.querySelector("#feed-friends");
  for (let i = 0; i < 12; i++) await act(async () => container.querySelector<HTMLButtonElement>("button[role='switch']")!.click());
  expect(container.querySelector("#feed-all")).toBeNull();
  expect(calls.some(call => call.includes("scope=all"))).toBe(false);
  expect(container.querySelector("#feed-public")).toBe(publicPanel);
  expect(container.querySelector("#feed-friends")).toBe(friendsPanel);
  expect(calls.filter(call => call.includes("/v1/feed") && call.includes("scope=public") && call.includes("limit=5") && call.includes("content=deferred"))).toHaveLength(1);
  expect(calls.filter(call => call.includes("/v1/feed") && call.includes("scope=friends"))).toHaveLength(1);
  await act(async () => vault.getState().lock());
  expect(container.querySelector("#feed-friends")).not.toBe(friendsPanel);
  expect(calls.filter(call => call.includes("/v1/feed") && call.includes("scope=friends"))).toHaveLength(1);
});

it("offers remembered sign-in explicitly and enables it through the unlock checkbox", async () => {
  const storage = memoryStorage();
  let id: string | undefined;
  const pointer = { get: () => id, set: (next: string) => { id = next; }, clear: () => { id = undefined; } };
  const vault = createVaultStore({ storage, kdf, passkey: unsupportedPasskey, rememberPointer: pointer });
  await vault.getState().create("correct horse battery");
  vault.getState().lock();
  const { container } = await render("/settings", vault, deployedServices([]));
  const go = [...container.querySelectorAll("a")].find((a) => a.textContent === "Go to unlock")!;
  await act(async () => go.click());
  const checkbox = [...container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].find((el) => el.parentElement?.textContent?.includes("Remember this device"))!;
  expect(checkbox).toBeDefined();
  expect(checkbox.checked).toBe(false);
  expect(container.textContent).toContain("private content and wallet without your passphrase");
  await act(async () => checkbox.click());
  await submitUnlock(container, "correct horse battery");
  expect(vault.getState().status).toBe("unlocked");
  expect(vault.getState().rememberedUntil).toBeGreaterThan(Date.now());
  expect(id).toBeTruthy();
  await act(async () => { useAccount.getState().markRegistered(vault.getState().account!); });
  expect(container.textContent).toContain("Remembered until");
});

it("opens the Browser Plugin guide without an account and exposes the real beta download", async () => {
  const { container } = await render("/browser-plugin");
  const main = container.querySelector("main")!;
  expect(main.querySelector("h1")?.textContent).toContain("Beyond one website");
  expect(main.textContent).toContain("Developer mode");
  expect(main.textContent).toContain("Load unpacked");
  expect(main.querySelector(`a[href="${BROWSER_PLUGIN.download}"]`)).toBeTruthy();
  expect(container.querySelector('.more-menu a[href="/browser-plugin"]')?.textContent).toContain("Browser Plugin");
});
