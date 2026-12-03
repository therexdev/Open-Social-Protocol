import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { toBase64url } from "@osp/sdk";
import { ReactionPicker } from "./ReactionPicker";
const h = vi.hoisted(() => ({ react: vi.fn(), send: vi.fn() }));
vi.mock("../session", () => ({ useCanAct: () => ({ ok: true }), useSession: () => undefined, useMe: () => ({ account: "alice" }), useSubmitContext: () => ({ signer: { getAddress: () => "alice" }, client: { ops: { publications: { react: h.react } } } }) }));
vi.mock("../../tx/submit", () => ({ submitAction: h.send, humanizeError: (e: Error) => e.message }));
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
