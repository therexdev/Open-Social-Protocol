// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { encode, identityFromSeed, ProtocolClient, SponsorClient, SponsorError, toBase64url, type TransactionJson } from "@osp/sdk";
import { fakeProvider, fixtureDeployment } from "../../testing/fixtures";
import type { PaymentPreference } from "../../stores/settings";
import { useToasts } from "../../stores/toasts";
import { useUsagePrompt } from "../../stores/usagePrompt";
import { sendAppreciationExchange, sendWalletTransfer, useWalletActivity, type PendingWalletTransfer, type TransferStore, type WalletReview } from "./walletService";

const me = identityFromSeed(new Uint8Array(32).fill(4));
const other = identityFromSeed(new Uint8Array(32).fill(5));
const sponsorOwner = identityFromSeed(new Uint8Array(32).fill(6));
beforeEach(() => { useWalletActivity.setState({ activities: {} }); });
afterEach(() => {
  vi.restoreAllMocks(); useToasts.getState().clear();
  useUsagePrompt.setState({ notice: undefined, dismissed: {} });
});

function setup(payment: PaymentPreference, kind: "buy" | "redeem" | "transfer" | "native", rc = "500000000") {
  const provider = fakeProvider({ rc: { [me.account]: rc } });
  const sponsor = new SponsorClient({ endpoint: "https://sponsor.test" });
  const deployment = { ...fixtureDeployment(), appreciation: true };
  vi.spyOn(sponsor, "discover").mockResolvedValue({ version: 1, sponsor: sponsorOwner.account,
    network: { chainId: deployment.chainId, rpc: [] }, signature: "fixture",
    policy: { version: 1, allowed: [], maxBytesPerOp: 10000, maxRcPerOp: "500000000", perUser: { dailyOps: 100, burstOps: 10, burstWindowSec: 60 } },
  });
  vi.spyOn(sponsor, "sponsor").mockRejectedValue(new SponsorError("quota_exceeded", "Daily sponsored Mana allowance exhausted", { status: 429 }));
  const client = new ProtocolClient({ rpc: provider, deployment, sponsors: [sponsor] });
  provider.invokeGetContractAddress = vi.fn(async () => ({ value: { address: other.account } })) as never;
  provider.readContract = vi.fn(async () => ({ result: toBase64url(encode("token.get_appreciation_balance_result", { value: "10000000000" })), logs: "" }));
  vi.spyOn(client.reads.token, "get_appreciation_config").mockResolvedValue({ value: { version: 1 } } as never);
  vi.spyOn(client.reads.token, "get_appreciation_balance").mockResolvedValue({ value: "10000000000" });
  vi.spyOn(client.reads.identity, "get_identity").mockResolvedValue({ value: { account: other.account } } as never);
  const native = kind === "buy" || kind === "native";
  const review: WalletReview = { account: me.account, to: kind === "transfer" || kind === "native" ? other.account : me.account,
    amount: "100000000", all: false, ...(kind === "buy" || kind === "redeem" ? { exchange: kind } : {}),
    balance: { token: native ? "native" : "osat", address: me.account, contract: native ? other.account : deployment.contracts.token.address,
      symbol: native ? "KOIN" : "OSAT", decimals: 8, balance: "10000000000", available: "10000000000", locked: "0" },
  };
  let pending: PendingWalletTransfer | undefined;
  const saved: TransactionJson[] = [];
  const store: TransferStore = { load: async () => pending, save: async record => { pending = record; saved.push(record.transaction); }, clear: async () => { pending = undefined; } };
  const send = () => (review.exchange ? sendAppreciationExchange : sendWalletTransfer)({ client, signer: me.signer, payment }, review, store);
  return { provider, sponsor, store, saved, send };
}

it.each(["buy", "redeem", "transfer", "native"] as const)("uses own Mana after a definite daily-limit refusal for %s and journals the replacement transaction", async kind => {
  const { provider, sponsor, store, saved, send } = setup("sponsor-then-self", kind);
  const id = await send();
  expect(sponsor.sponsor).toHaveBeenCalledOnce();
  expect(provider.sent).toHaveLength(1);
  expect(provider.sent[0]?.transaction.header?.payer).toBe(me.account);
  expect(saved.map(tx => tx.header?.payer)).toEqual([sponsorOwner.account, me.account]);
  expect(saved[0]?.id).not.toBe(saved[1]?.id);
  expect(saved[1]?.id).toBe(id);
  expect(await store.load()).toBeUndefined();
  expect(useUsagePrompt.getState().notice).toBeUndefined();
});

it.each(["buy", "redeem", "transfer", "native"] as const)("keeps sponsors-only consent for %s when the daily allowance is exhausted", async kind => {
  const { provider, sponsor, store, send } = setup("sponsor-only", kind);
  await expect(send()).rejects.toThrow("free daily usage");
  expect(sponsor.sponsor).toHaveBeenCalledOnce(); expect(provider.sent).toHaveLength(0);
  expect(await store.load()).toBeUndefined(); expect(useUsagePrompt.getState().notice?.kind).toBe("daily");
});

it("honors self-only without contacting the sponsor", async () => {
  const { provider, sponsor, send } = setup("self-only", "buy");
  await send(); expect(sponsor.discover).not.toHaveBeenCalled(); expect(provider.sent).toHaveLength(1);
});
it("reports unavailable account Mana after fallback rather than another free-limit warning", async () => {
  const { provider, store, send } = setup("sponsor-then-self", "redeem", "0");
  await expect(send()).rejects.toThrow("available Mana"); expect(provider.sent).toHaveLength(0);
  expect(await store.load()).toBeUndefined(); expect(useUsagePrompt.getState().notice?.kind).toBe("account");
});
it("retains an uncertain sponsored purchase for reconciliation without making a self-paid duplicate", async () => {
  const { provider, sponsor, store, saved, send } = setup("sponsor-then-self", "buy");
  vi.mocked(sponsor.sponsor).mockRejectedValue(new SponsorError("temporarily_unavailable", "response lost", { status: 503 }));
  await expect(send()).rejects.toThrow("confirmation is still pending");
  expect(provider.sent).toHaveLength(0); expect(saved).toHaveLength(1);
  expect((await store.load())?.transaction.id).toBe(saved[0]?.id);
  expect(useUsagePrompt.getState().notice).toBeUndefined();
});
