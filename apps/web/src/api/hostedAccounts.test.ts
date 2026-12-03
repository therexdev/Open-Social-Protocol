import { afterEach, describe, expect, it, vi } from "vitest";
import { identityFromSeed } from "@osp/sdk";
import { accountsBase, accountsRequest, hostedAccounts, identityExport, signedAccountRequest, validateHostedSession } from "./hostedAccounts";

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
describe("hosted account API", () => {
  it("uses the existing account service when a mainnet release omits its URL", async () => {
    vi.stubEnv("VITE_OSP_NETWORK", "mainnet");
    vi.stubEnv("VITE_OSP_ACCOUNTS_URL", undefined);
    expect(accountsBase()).toBe("https://accounts.opensocial.online/api/accounts");
    expect(accountsBase("  ")).toBe("https://accounts.opensocial.online/api/accounts");
    const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ enabled: true }) });
    vi.stubGlobal("fetch", fetcher);
    await hostedAccounts.config();
    expect(fetcher.mock.calls[0]?.[0]).toBe("https://accounts.opensocial.online/api/accounts/config");
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({ credentials: "include", cache: "no-store" });
  });
  it("keeps explicit custom endpoints and same-origin deployments available on mainnet", () => {
    vi.stubEnv("VITE_OSP_NETWORK", "mainnet");
    expect(accountsBase("https://accounts.example.com")).toBe("https://accounts.example.com/api/accounts");
    expect(accountsBase("/api/accounts")).toBe("/api/accounts");
    vi.stubEnv("VITE_OSP_NETWORK", "harbinger");
    expect(accountsBase("")).toBe("/api/accounts");
  });
  it("accepts a fixed HTTPS subdomain and retains the API prefix", () => {
    expect(accountsBase("https://accounts.example.com/")).toBe("https://accounts.example.com/api/accounts");
    expect(accountsBase("https://accounts.example.com/api/accounts")).toBe("https://accounts.example.com/api/accounts");
    expect(accountsBase("")).toBe("/api/accounts");
    expect(() => accountsBase("http://accounts.example.com")).toThrow(/HTTPS/);
  });
  it("uses credentialed noncached requests and handles undeployed static fallback", async () => {
    const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => { throw new Error("html"); } });
    vi.stubGlobal("fetch", fetcher);
    await expect(accountsRequest("/config")).rejects.toThrow(/not enabled/);
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({ credentials: "include", cache: "no-store", method: "GET" });
  });
  it("binds a wallet signature to the exact operation payload", async () => {
    const identity = identityFromSeed(new Uint8Array(32).fill(30));
    const fetcher = vi.fn().mockResolvedValueOnce({ ok: true, json: async () => ({ id: "challenge", message: "approve bound payload", expiresAt: Date.now() + 10000 }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ ok: true }) });
    vi.stubGlobal("fetch", fetcher);
    const payload = { account: identity.account, identityId: "all", backupConfirmed: true };
    await signedAccountRequest("/unlink", "unlink", payload, identity);
    expect(JSON.parse(fetcher.mock.calls[0]?.[1].body)).toEqual({ account: identity.account, action: "unlink", payload });
    expect(JSON.parse(fetcher.mock.calls[1]?.[1].body)).toMatchObject({ ...payload, proof: { id: "challenge", signature: expect.any(String) } });
  });
  it("does not send a signed operation after the current session is lost", async () => {
    const identity = identityFromSeed(new Uint8Array(32).fill(30));
    const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ id: "challenge", message: "message", expiresAt: Date.now() + 10000 }) });
    vi.stubGlobal("fetch", fetcher);
    let calls = 0;
    await expect(signedAccountRequest("/unlink", "unlink", {}, identity, () => { if (++calls > 1) throw new Error("locked"); })).rejects.toThrow("locked");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("refuses session/account mismatches before vault import", () => {
    const identity = identityExport(identityFromSeed(new Uint8Array(32).fill(30)));
    expect(() => validateHostedSession({ identity, account: "another-account", links: [] })).toThrow(/mismatched/);
  });
  it("starts, polls, finishes and cancels X using only its browser-bound flow ID", async () => {
    const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true }) });
    vi.stubGlobal("fetch", fetcher);
    await hostedAccounts.xStart("link", "existing-wallet");
    await hostedAccounts.xStatus("opaque-flow");
    await hostedAccounts.x("opaque-flow", false);
    await hostedAccounts.xCancel("opaque-flow");
    expect(fetcher.mock.calls.map(([url, request]) => [url, JSON.parse(request.body)])).toEqual([
      ["/api/accounts/x/start", { mode: "link", account: "existing-wallet" }],
      ["/api/accounts/x/status", { flowId: "opaque-flow" }],
      ["/api/accounts/x", { flowId: "opaque-flow", create: false }],
      ["/api/accounts/x/cancel", { flowId: "opaque-flow" }],
    ]);
    for (const [, request] of fetcher.mock.calls) expect(request).toMatchObject({ method: "POST", credentials: "include", cache: "no-store" });
  });
  it("starts, polls, finishes and cancels Facebook without exposing provider credentials", async () => {
    const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true }) });
    vi.stubGlobal("fetch", fetcher);
    await hostedAccounts.facebookStart("link", "existing-wallet");
    await hostedAccounts.facebookStatus("opaque-flow");
    await hostedAccounts.facebook("opaque-flow", false);
    await hostedAccounts.facebookCancel("opaque-flow");
    expect(fetcher.mock.calls.map(([url, request]) => [url, JSON.parse(request.body)])).toEqual([
      ["/api/accounts/facebook/start", { mode: "link", account: "existing-wallet" }],
      ["/api/accounts/facebook/status", { flowId: "opaque-flow" }],
      ["/api/accounts/facebook", { flowId: "opaque-flow", create: false }],
      ["/api/accounts/facebook/cancel", { flowId: "opaque-flow" }],
    ]);
    for (const [, request] of fetcher.mock.calls) expect(request).toMatchObject({ method: "POST", credentials: "include", cache: "no-store" });
  });
  it("starts, finishes and cancels MetaMask with a browser-bound challenge and signature", async () => {
    const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true }) });
    vi.stubGlobal("fetch", fetcher);
    await hostedAccounts.metamaskStart("link", "0x1234", "0x1", "existing-wallet");
    await hostedAccounts.metamask("opaque-flow", "signed-message", false);
    await hostedAccounts.metamaskCancel("opaque-flow");
    expect(fetcher.mock.calls.map(([url, request]) => [url, JSON.parse(request.body)])).toEqual([
      ["/api/accounts/metamask/start", { mode: "link", address: "0x1234", chainId: "0x1", account: "existing-wallet" }],
      ["/api/accounts/metamask", { flowId: "opaque-flow", signature: "signed-message", create: false }],
      ["/api/accounts/metamask/cancel", { flowId: "opaque-flow" }],
    ]);
    for (const [, request] of fetcher.mock.calls) expect(request).toMatchObject({ method: "POST", credentials: "include", cache: "no-store" });
  });
});
