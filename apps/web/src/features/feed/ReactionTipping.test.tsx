import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { toBase64url } from "@osp/sdk";
import { useSettings } from "../../stores/settings";
import { ReactionPicker } from "./ReactionPicker";
import { OsatEarned } from "../tipping/OsatEarned";
const h = vi.hoisted(() => ({ react: vi.fn(), tip: vi.fn(), balance: vi.fn(), earnings: vi.fn(), paid: vi.fn(), free: vi.fn(), store: vi.fn() }));
vi.mock("../session", () => ({
  useMe: () => ({ account: "alice" }), useCanAct: () => ({ ok: true }), useSession: () => ({ identity: { account: "alice" } }),
  useSubmitContext: () => ({ signer: { getAddress: () => "alice" }, client: { deployment: { appreciation: true, contracts: { token: { address: "osat" } } }, reads: { token: { get_appreciation_balance: h.balance, get_appreciation_earnings: h.earnings } }, ops: { publications: { react: h.react }, token: { tip_reaction: h.tip } } } }),
}));
vi.mock("../wallet/walletService", () => ({ walletTransferStore: h.store, sendReactionAppreciation: h.paid }));
vi.mock("../../tx/submit", () => ({ submitAction: h.free, humanizeError: (error: Error) => error.message }));
let root: Root, box: HTMLDivElement;
const id = toBase64url(new Uint8Array(32).fill(11));
beforeEach(() => {
  vi.clearAllMocks();
  useSettings.setState({ network: "mainnet", tipping: { "mainnet:alice": { enabled: true, amount: "0.25", allReactions: false, reactions: [1] } } });
  h.balance.mockResolvedValue({ value: "100000000" }); h.react.mockResolvedValue({ reaction: true }); h.tip.mockResolvedValue({ tip: true });
  h.earnings.mockResolvedValue({ value: "25000000" });
  h.store.mockResolvedValue({}); h.paid.mockResolvedValue({ events: [{ name: "osp.token.appreciation_tipped", data: { total: "25000000" } }] });
  box = document.createElement("div"); document.body.append(box); root = createRoot(box);
});
afterEach(async () => { await act(async () => root.unmount()); box.remove(); });
async function render(author = "bob") { await act(async () => root.render(<ReactionPicker author={author} id={id} reactions={{ total: 0, byType: {}, viewer: [] }}/>)); }
async function click(label: string) { await act(async () => document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!.click()); }
it("sends the opted-in heart and quarter OSAT in one transaction, and never tips its removal", async () => {
  await render(); await click("React"); await click("Love");
  expect(h.paid).toHaveBeenCalledWith(expect.anything(), [{ reaction: true }, { tip: true }], expect.objectContaining({ amount: "25000000", to: "bob" }), expect.anything(), expect.any(Function));
  expect(h.free).not.toHaveBeenCalled();
  expect(h.balance).not.toHaveBeenCalled();
  await click("Change reaction, Love"); await click("Remove Love reaction");
  expect(h.paid).toHaveBeenCalledTimes(1);
  expect(h.free.mock.calls[0]?.[1]).toEqual([{ reaction: true }]);
});
it("keeps unselected reactions free", async () => {
  await render(); await click("React"); await click("Happy");
  expect(h.paid).not.toHaveBeenCalled(); expect(h.balance).not.toHaveBeenCalled(); expect(h.free).toHaveBeenCalledTimes(1);
});
it("saves the reaction with an explanation when the balance cannot fund a tip", async () => {
  h.paid.mockResolvedValue({ events: [], tipSkipped: "Reaction saved without a tip. Add OSAT in your wallet to continue automatic tipping." });
  await render(); await click("React"); await click("Love");
  expect(h.paid).toHaveBeenCalledTimes(1); expect(h.balance).not.toHaveBeenCalled();
  expect(box.textContent).toContain("Reaction saved without a tip");
  expect(box.querySelector('button[aria-label="Change reaction, Love"]')).not.toBeNull();
});
it("never sends appreciation to the reacting account's own content", async () => {
  await render("alice"); await click("React"); await click("Love");
  expect(h.paid).not.toHaveBeenCalled(); expect(h.free).toHaveBeenCalledTimes(1);
  expect(box.textContent).toContain("your own content is not tipped");
});
it("refreshes the earned total after confirmation even when the recovered receipt has no tip event", async () => {
  h.paid.mockResolvedValue({ events: [] });
  await act(async () => root.render(<><ReactionPicker author="bob" id={id} reactions={{ total: 0, byType: {}, viewer: [] }}/><OsatEarned postId={id}/></>));
  await click("React"); await click("Love");
  expect(box.textContent).toContain("Sent 0.25 OSAT");
  expect(box.querySelector('[aria-label="Earned 0.25 OSAT"]')).not.toBeNull();
});
it("shows an earlier payment wait with the approved tip amount", async () => {
  let finish!: () => void;
  h.paid.mockImplementation((_ctx, _ops, _review, _store, progress) => {
    progress("waiting"); return new Promise(resolve => { finish = () => resolve({ events: [] }); });
  });
  await render(); await click("React"); await click("Love");
  expect(box.textContent).toContain("Waiting for earlier payment · 0.25 OSAT");
  await act(async () => finish());
});
it("selects queued reactions immediately and allows reacting to another post before confirmation", async () => {
  const finish: Array<() => void> = [];
  h.paid.mockImplementation((_ctx, _ops, _review, _store, progress) => {
    progress("queued");
    return new Promise(resolve => finish.push(() => resolve({ events: [] })));
  });
  const second = toBase64url(new Uint8Array(32).fill(12));
  await act(async () => root.render(<><ReactionPicker author="bob" id={id} reactions={{ total: 0, byType: {}, viewer: [] }}/><ReactionPicker author="bob" id={second} reactions={{ total: 0, byType: {}, viewer: [] }}/></>));
  await click("React"); await click("Love");
  expect(box.querySelector('button[aria-label="Change reaction, Love"]')).not.toBeNull();
  expect(box.textContent).toContain("tip queued");
  await click("React"); await click("Love");
  expect(h.paid).toHaveBeenCalledTimes(2);
  expect(box.querySelectorAll('button[aria-label="Change reaction, Love"]')).toHaveLength(2);
  await act(async () => { finish.forEach(resolve => resolve()); });
  expect(box.textContent).not.toContain("tip queued");
});
it("rolls back the optimistic reaction if the network definitely rejects it", async () => {
  h.paid.mockRejectedValue(new Error("Content unavailable"));
  await render(); await click("React"); await click("Love");
  expect(box.querySelector('button[aria-label="React"]')).not.toBeNull();
  expect(box.textContent).toContain("Content unavailable");
});

it("leaves earnings unchanged while appreciation is queued and updates only from a confirmed receipt", async () => {
  let confirm!: () => void;
  h.paid.mockImplementation((_ctx, _ops, _review, _store, progress) => {
    progress("queued");
    return new Promise(resolve => { confirm = () => resolve({ events: [{ name: "osp.token.appreciation_tipped", data: { total: "75000000" } }] }); });
  });
  await act(async () => root.render(<><ReactionPicker author="bob" id={id} reactions={{ total: 0, byType: {}, viewer: [] }}/><OsatEarned postId={id} amount="50000000"/></>));
  await click("React"); await click("Love");
  expect(box.textContent).toContain("tip queued");
  expect(box.querySelector('[aria-label="Earned 0.5 OSAT"]')).not.toBeNull();
  expect(box.textContent).not.toContain("Sent 0.25 OSAT");
  await act(async () => confirm());
  expect(box.querySelector('[aria-label="Earned 0.75 OSAT"]')).not.toBeNull();
  expect(box.textContent).toContain("Sent 0.25 OSAT");
});
