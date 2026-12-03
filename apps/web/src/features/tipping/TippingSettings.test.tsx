import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { useSettings } from "../../stores/settings";
import { TippingSettings } from "./TippingSettings";
const h = vi.hoisted(() => ({ account: "alice" }));
vi.mock("../session", () => ({ useMe: () => ({ account: h.account }) }));
vi.mock("../../api/services", () => ({ useServices: () => ({ protocol: { deployment: { appreciation: true, contracts: { token: {} } } } }) }));

it("persists the heart amount for this account without offering other reactions", async () => {
  useSettings.setState({ network: "mainnet", tipping: {} });
  const box = document.createElement("div"), root = createRoot(box); document.body.append(box);
  try {
    const render = () => act(async () => root.render(<MemoryRouter><TippingSettings/></MemoryRouter>));
    await render();
    const toggle = box.querySelector<HTMLInputElement>('[aria-label="Automatic appreciation tipping"]')!;
    expect(toggle.checked).toBe(false);
    await act(async () => toggle.click());
    const amount = box.querySelector<HTMLInputElement>('input[value="0.75"]')!;
    await act(async () => amount.click());
    expect(box.querySelectorAll('[role="switch"]')).toHaveLength(1);
    expect(box.textContent).not.toContain("Tip for all reactions");
    expect(useSettings.getState().tipping?.["mainnet:alice"]).toMatchObject({ enabled: true, amount: "0.75", allReactions: false, reactions: [1] });
    h.account = "bob"; await render();
    expect(box.querySelector<HTMLInputElement>('[aria-label="Automatic appreciation tipping"]')!.checked).toBe(false);
  } finally { h.account = "alice"; await act(async () => root.unmount()); box.remove(); }
});
