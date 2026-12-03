import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, it, vi } from "vitest";
import { toBase64url, TransactionOutcomeUnknownError } from "@osp/sdk";
import { fakeReceipt } from "../../testing/fixtures";
import { ReactionPicker } from "./ReactionPicker";
const h = vi.hoisted(() => ({ react: vi.fn(), send: vi.fn(), check: vi.fn(), chainId: "chain-a" }));
vi.mock("../session", () => ({ useCanAct: () => ({ ok: true }), useSession: () => undefined, useMe: () => ({ account: "alice" }), useSubmitContext: () => ({ signer: { getAddress: () => "alice" }, client: { chainId: h.chainId, ops: { publications: { react: h.react } } } }) }));
vi.mock("../../tx/submit", () => ({ submitAction: h.send, humanizeError: (e: Error) => e.message }));
vi.mock("../../tx/confirmation", async importOriginal => ({ ...await importOriginal<Record<string, unknown>>(), checkActionConfirmation: h.check }));
beforeEach(() => { h.chainId = "chain-a"; h.react.mockReset().mockResolvedValue({ reaction: true }); h.send.mockReset().mockResolvedValue({}); h.check.mockReset().mockResolvedValue("pending"); });
it("adds and removes only a heart directly and preserves legacy reaction counts", async () => {
  const box = document.createElement("div"); document.body.append(box); const root = createRoot(box), key = new Uint8Array(32).fill(1);
  try {
    await act(async () => root.render(<ReactionPicker id={toBase64url(key)} reactions={{ total: 5, byType: { "1": 2, "3": 3 }, viewer: [3] }}/>));
    expect(box.querySelectorAll("button")).toHaveLength(1); expect(box.querySelector("button")!.textContent).toContain("2");
    await act(async () => box.querySelector<HTMLButtonElement>('[aria-label="Appreciate"]')!.click());
    expect(h.react).toHaveBeenLastCalledWith({ actor: "alice", post_id: key, reaction: 1, remove: false });
    expect(box.querySelector("button")!.textContent).toContain("3"); expect(box.querySelector(".appreciation-main-heart")).not.toBeNull();
    await act(async () => box.querySelector<HTMLButtonElement>('[aria-label="Remove appreciation"]')!.click());
    expect(h.react).toHaveBeenLastCalledWith({ actor: "alice", post_id: key, reaction: 1, remove: true });
    expect(box.querySelector("button")!.textContent).toContain("2");
  } finally { await act(async () => root.unmount()); box.remove(); }
});

it("shows preparation and confirmation beside a single pending tap, then reports confirmation", async () => {
  let build!: () => void, finish!: () => void;
  h.react.mockImplementation(() => new Promise(resolve => { build = () => resolve({ reaction: true }); }));
  h.send.mockImplementation((_ctx, _ops, options) => {
    options.onProgress({ stage: "confirming", message: "Sent. Waiting for network confirmation." });
    return new Promise(resolve => { finish = () => resolve({}); });
  });
  const box = document.createElement("div"); document.body.append(box); const root = createRoot(box);
  try {
    await act(async () => root.render(<ReactionPicker id={toBase64url(new Uint8Array(32).fill(2))} reactions={{ total: 0, byType: {}, viewer: [] }}/>));
    const button = box.querySelector("button")!;
    await act(async () => { button.click(); button.click(); });
    expect(h.react).toHaveBeenCalledOnce(); expect(h.send).not.toHaveBeenCalled();
    expect(box.textContent).toContain("Preparing appreciation"); expect(button.disabled).toBe(true);
    await act(async () => build());
    expect(box.textContent).toContain("Waiting for network confirmation");
    expect(box.textContent).not.toContain("Appreciation confirmed");
    await act(async () => { button.click(); finish(); });
    expect(h.send).toHaveBeenCalledOnce(); expect(box.textContent).toContain("Appreciation confirmed");
    expect(button.disabled).toBe(false);
  } finally { await act(async () => root.unmount()); box.remove(); }
});

it.each(["confirmed", "reverted"])("keeps an uncertain appreciation pending until Check status finds it %s without sending it again", async outcome => {
  const transaction = { id: `pending-${outcome}` };
  h.send.mockRejectedValue(new Error("Confirmation pending", { cause: new TransactionOutcomeUnknownError(transaction, fakeReceipt(transaction, { rpc_error: "timeout" })) }));
  h.check.mockResolvedValueOnce("pending").mockResolvedValueOnce(outcome);
  const changed = vi.fn(), box = document.createElement("div"); document.body.append(box); const root = createRoot(box);
  try {
    await act(async () => root.render(<ReactionPicker id={toBase64url(new Uint8Array(32).fill(3))} reactions={{ total: 0, byType: {}, viewer: [] }} onChanged={changed}/>));
    const heart = box.querySelector("button")!;
    await act(async () => heart.click());
    expect(heart.getAttribute("aria-pressed")).toBe("true"); expect(heart.disabled).toBe(true);
    expect(box.textContent).toContain("Confirmation is still pending");
    const check = () => [...box.querySelectorAll("button")].find(button => button.textContent === "Check status")!;
    await act(async () => { heart.click(); check().click(); });
    expect(box.textContent).toContain("Still awaiting confirmation"); expect(heart.disabled).toBe(true);
    await act(async () => check().click());
    expect(heart.disabled).toBe(false); expect(h.check).toHaveBeenLastCalledWith(expect.anything(), transaction);
    expect(h.react).toHaveBeenCalledOnce(); expect(h.send).toHaveBeenCalledOnce();
    if (outcome === "confirmed") expect(box.textContent).toContain("Appreciation confirmed");
    else { expect(box.textContent).toContain("network rejected"); expect(heart.getAttribute("aria-pressed")).toBe("false"); }
    expect(changed).toHaveBeenCalledTimes(2);
  } finally { await act(async () => root.unmount()); box.remove(); }
});

it.each([false, true])("preserves confirmation when a refresh callback throws (checked: %s)", async checked => {
  const transaction = { id: "refresh-failure" };
  if (checked) h.send.mockRejectedValue(new TransactionOutcomeUnknownError(transaction, fakeReceipt(transaction, { rpc_error: "timeout" })));
  h.check.mockResolvedValue("confirmed");
  const changed = vi.fn(() => { if (checked) return Promise.reject(new Error("Refresh unavailable")); throw new Error("Refresh unavailable"); });
  const box = document.createElement("div"); document.body.append(box); const root = createRoot(box);
  try {
    await act(async () => root.render(<ReactionPicker id={toBase64url(new Uint8Array(32).fill(4))} reactions={{ total: 0, byType: {}, viewer: [] }} onChanged={changed}/>));
    await act(async () => box.querySelector("button")!.click());
    if (checked) await act(async () => [...box.querySelectorAll("button")].find(button => button.textContent === "Check status")!.click());
    expect(box.querySelector("button")!.getAttribute("aria-pressed")).toBe("true");
    expect(box.textContent).toContain("Appreciation confirmed"); expect(box.querySelector('[role="alert"]')).toBeNull();
    expect(changed).toHaveBeenCalledTimes(checked ? 2 : 1); expect(h.send).toHaveBeenCalledOnce();
  } finally { await act(async () => root.unmount()); box.remove(); }
});

it.each(["prepare", "confirm", "unknown", "check"])("ignores the previous network's late %s result", async phase => {
  let finish!: () => void;
  const transaction = { id: "old-network" }, unknown = new TransactionOutcomeUnknownError(transaction, fakeReceipt(transaction, { rpc_error: "timeout" }));
  if (phase === "prepare") h.react.mockImplementation(() => new Promise(resolve => { finish = () => resolve({ reaction: true }); }));
  else if (phase === "check") {
    h.send.mockRejectedValue(unknown);
    h.check.mockImplementation(() => new Promise(resolve => { finish = () => resolve("confirmed"); }));
  } else h.send.mockImplementation(() => new Promise((resolve, reject) => { finish = () => phase === "unknown" ? reject(unknown) : resolve({}); }));
  const changed = vi.fn(), box = document.createElement("div"); document.body.append(box); const root = createRoot(box);
  const view = () => <ReactionPicker id={toBase64url(new Uint8Array(32).fill(5))} reactions={{ total: 0, byType: {}, viewer: [] }} onChanged={changed}/>;
  try {
    await act(async () => root.render(view()));
    await act(async () => box.querySelector("button")!.click());
    if (phase === "check") await act(async () => [...box.querySelectorAll("button")].find(button => button.textContent === "Check status")!.click());
    changed.mockClear(); h.chainId = "chain-b";
    await act(async () => root.render(view()));
    await act(async () => finish());
    const heart = box.querySelector("button")!;
    expect(heart.getAttribute("aria-pressed")).toBe("false"); expect(heart.disabled).toBe(false);
    expect(box.querySelector('[role="status"]')).toBeNull(); expect(box.querySelector('[role="alert"]')).toBeNull();
    expect(box.textContent).not.toContain("Check status"); expect(changed).not.toHaveBeenCalled();
    expect(h.send).toHaveBeenCalledTimes(phase === "prepare" ? 0 : 1);
  } finally { await act(async () => root.unmount()); box.remove(); }
});
