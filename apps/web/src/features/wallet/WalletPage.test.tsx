import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const h = vi.hoisted(() => {
  const session = { identity: { account: "alice", signer: { getAddress: () => "alice" } } };
  const client = { chainId: "test", deployment: { appreciation: false, contracts: { token: { address: "osat" } } } };
  return { balance: vi.fn(), operation: vi.fn(), send: vi.fn(), exchange: vi.fn(), store: vi.fn(), check: vi.fn(), load: vi.fn(), session, client, ctx: { client, signer: session.identity.signer, payment: "self-only" } };
});
vi.mock("@osp/sdk", async original => ({ ...await original<typeof import("@osp/sdk")>(), walletBalance: h.balance, walletTransferOperation: h.operation }));
vi.mock("../../api/services", () => ({ useServices: () => ({ protocol: h.client, resolved: { network: "harbinger" } }) }));
vi.mock("../session", () => ({ useMe: () => h.session.identity, useSession: () => h.session, useSubmitContext: () => h.ctx }));
vi.mock("./walletService", async original => ({ ...await original<typeof import("./walletService")>(), walletTransferStore: h.store, sendWalletTransfer: h.send, sendAppreciationExchange: h.exchange, checkWalletTransfer: h.check }));
import { WalletPage } from "./WalletPage";
import { useWalletActivity, walletActivityKey } from "./walletService";
let root: Root, container: HTMLDivElement;
const osat = { token: "osat", address: "alice", contract: "osat", symbol: "OSAT", decimals: 0, balance: "100", available: "7", locked: "93" };
const native = { token: "native", address: "alice", contract: "native", symbol: "tKOIN", decimals: 8, balance: "100000001", available: "100000001", locked: "0" };
beforeEach(() => {
  vi.clearAllMocks();
  h.client.deployment.appreciation = false;
  useWalletActivity.setState({ activities: {} });
  h.balance.mockImplementation(async (_client, token) => token === "osat" ? osat : native);
  h.store.mockResolvedValue({ load: h.load }); h.load.mockResolvedValue(undefined);
  h.operation.mockResolvedValue({ call_contract: {} }); h.send.mockResolvedValue("tx-1");
  h.exchange.mockResolvedValue("exchange-1"); h.check.mockResolvedValue("pending");
});
afterEach(async () => { await act(async () => root?.unmount()); container?.remove(); });
async function render() { container = document.createElement("div"); document.body.append(container); root = createRoot(container); await act(async () => root.render(<MemoryRouter><WalletPage/></MemoryRouter>)); }
async function click(text: string) { const button = [...container.querySelectorAll("button")].find(b => b.textContent === text)!; expect(button).toBeTruthy(); await act(async () => button.click()); }
async function fill(label: string, value: string) {
  const id = [...container.querySelectorAll("label")].find(l => l.textContent?.includes(label))!.htmlFor;
  const element = document.getElementById(id) as HTMLInputElement;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(element,value); element.dispatchEvent(new Event("input",{bubbles:true})); });
}
it("shows OSAT locks and reviews Send all before transmitting", async () => {
  await render(); expect(container.textContent).toContain("93 OSAT recharging");
  await fill("Recipient address","bob"); await click("Send all"); await click("Review transfer");
  expect(h.send).not.toHaveBeenCalled(); expect(container.textContent).toContain("no transfer fee");
  await click("Confirm send"); expect(h.send.mock.calls[0]?.[1]).toMatchObject({ amount: "7", to: "bob", all: true });
  expect(container.textContent).toContain("Sent 7 OSAT");
});
it("switches tokens, clears the old amount and sends every native fractional unit", async () => {
  await render(); await click("Send all");
  await act(async () => { const select=container.querySelector("select")!; select.value="native"; select.dispatchEvent(new Event("change",{bubbles:true})); });
  expect(container.textContent).toContain("1.00000001 tKOIN");
  const amount=container.querySelectorAll("input")[1]!; expect(amount.value).toBe("");
  await fill("Recipient address","bob"); await click("Send all"); await click("Review transfer"); await click("Confirm send");
  expect(h.send.mock.calls[0]?.[1]).toMatchObject({ amount: "100000001", balance: { token: "native" } });
});
it("accepts a chosen amount and rejects excessive decimal precision before review", async () => {
  await render(); await fill("Recipient address","bob"); await fill("Amount", "1.5"); await click("Review transfer");
  expect(container.textContent).toContain("whole tokens"); expect(h.send).not.toHaveBeenCalled();
  await fill("Amount", "3"); await click("Review transfer"); await click("Confirm send");
  expect(h.send.mock.calls[0]?.[1]).toMatchObject({ amount: "3", all: false });
});
it("restores a pending transfer after reload and disables new sends", async () => {
  h.load.mockResolvedValue({ balance: native, amount: "100000001", to: "bob", transaction: { id: "pending-id" } });
  await render(); expect(container.textContent).toContain("pending-id");
  expect([...container.querySelectorAll("button")].find(b=>b.textContent==="Review transfer")?.disabled).toBe(true);
  h.check.mockImplementation(async () => { h.load.mockResolvedValue(undefined); return "confirmed"; }); await click("Check transfer status");
  expect(container.textContent).toContain("Transfer confirmed"); expect(h.send).not.toHaveBeenCalled();
});

it("clears a replaced payment with a truthful notice and re-enables review without resending", async () => {
  h.load.mockResolvedValue({ balance: native, amount: "100000000", to: "bob", transaction: { id: "replaced-id" } });
  await render();
  h.check.mockImplementation(async () => { h.load.mockResolvedValue(undefined); return "superseded"; });
  await click("Check transfer status");
  expect(container.textContent).toContain("The saved payment request was replaced");
  expect(container.textContent).toContain("Nothing was resent");
  expect(container.textContent).not.toContain("The recipient received the tokens");
  expect(container.textContent).not.toContain("replaced-id");
  await fill("Recipient address", "bob"); await fill("Amount", "1");
  expect([...container.querySelectorAll("button")].find(button => button.textContent === "Review transfer")?.disabled).toBe(false);
  expect(h.send).not.toHaveBeenCalled(); expect(h.exchange).not.toHaveBeenCalled();
});

const funded = { ...native, balance: "10000000000", available: "10000000000" };
function appreciation() {
  h.client.deployment.appreciation = true;
  h.balance.mockImplementation(async (_client, token) => token === "osat" ? { ...osat, decimals: 8, balance: "1000000000", available: "1000000000", locked: "0" } : funded);
}
it("changes the OSAT box into purchase confirmation without sending or opening another screen", async () => {
  appreciation(); await render(); await click("Buy OSAT");
  const box = [...container.querySelectorAll("section.card")].find(card => card.querySelector("h2")?.textContent === "Open Social Appreciation Token")!;
  expect(box.textContent).toContain("Confirm purchase of 10 OSAT for 10 tKOIN?");
  expect([...box.querySelectorAll("button")].some(button => button.textContent === "Confirm purchase")).toBe(true);
  expect(container.querySelector("dialog")).toBeNull();
  expect(h.exchange).not.toHaveBeenCalled();
  await click("Cancel"); expect(box.textContent).toContain("Buy OSAT");
  await click("Redeem OSAT"); expect(box.textContent).toContain("Confirm redemption of 10 OSAT for 10 tKOIN?");
});
it("shows progress immediately while the available KOIN check is slow", async () => {
  appreciation();
  let finish!: (value: typeof native) => void;
  h.balance.mockImplementation(async (_client, token) => token === "native" ? new Promise(resolve => { finish = resolve; }) : { ...osat, decimals: 8 });
  await render(); await click("Buy OSAT");
  expect(container.textContent).toContain("Checking your available KOIN");
  expect([...container.querySelectorAll("button")].find(button => button.textContent === "Checking KOIN…")?.getAttribute("aria-busy")).toBe("true");
  await act(async () => finish(funded));
  expect(container.textContent).toContain("Confirm purchase of 10 OSAT");
  expect(h.exchange).not.toHaveBeenCalled();
});
it("keeps purchase progress and completion visible after leaving the wallet and returning", async () => {
  appreciation();
  const key = walletActivityKey(h.client as never, "alice", "alice");
  let finish!: (id: string) => void;
  h.exchange.mockImplementation(async (_ctx, review, _store, onPending) => {
    const pending = { ...review, transaction: { id: "purchase-id" }, createdAt: Date.now() };
    h.load.mockResolvedValue(pending); onPending(pending);
    useWalletActivity.setState({ activities: { [key]: { phase: "confirming", message: "Submitting your purchase and waiting for confirmation…", transactionId: "purchase-id", exchange: "buy" } } });
    return new Promise(resolve => { finish = resolve; });
  });
  await render(); await click("Buy OSAT"); await click("Confirm purchase");
  await act(async () => root.unmount()); container.remove();
  await render();
  expect(container.textContent).toContain("Submitting your purchase and waiting for confirmation");
  expect(container.textContent).toContain("purchase-id");
  expect([...container.querySelectorAll("button")].find(button => button.textContent === "Buy OSAT")?.disabled).toBe(true);
  expect(h.exchange).toHaveBeenCalledTimes(1);
  await act(async () => {
    h.load.mockResolvedValue(undefined);
    useWalletActivity.setState({ activities: { [key]: { phase: "confirmed", message: "Bought 10 OSAT.", transactionId: "purchase-id", exchange: "buy" } } });
    finish("purchase-id");
  });
  expect(container.textContent).toContain("Bought 10 OSAT.");
  expect(container.textContent).not.toContain("OSAT purchase awaiting confirmation");
  expect(h.exchange).toHaveBeenCalledTimes(1);
});
it("automatically reconciles a saved purchase on return without purchasing again", async () => {
  appreciation();
  h.load.mockResolvedValue({ account: "alice", exchange: "buy", balance: funded, amount: "1000000000", to: "alice", transaction: { id: "restored-purchase" }, createdAt: Date.now() });
  h.check.mockImplementation(async () => { h.load.mockResolvedValue(undefined); return "confirmed"; });
  await render();
  expect(h.check).toHaveBeenCalledTimes(1);
  expect(container.textContent).toContain("Purchase confirmed. Your OSAT is available.");
  expect(h.exchange).not.toHaveBeenCalled(); expect(h.send).not.toHaveBeenCalled();
});
