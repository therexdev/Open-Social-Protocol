import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { expect, it } from "vitest";
import { AnnouncementCarousel } from "./AnnouncementCarousel";

it("swipes between announcements and dismisses each independently", async () => {
  const box = document.createElement("div"), root = createRoot(box); document.body.append(box);
  try {
    await act(async () => root.render(<MemoryRouter><AnnouncementCarousel/></MemoryRouter>));
    expect(box.textContent).toContain("Show your appreciation with OSAT.");
    const touch = (name: string, x: number) => { const event = new Event(name, { bubbles: true }); Object.defineProperty(event, name === "touchstart" ? "touches" : "changedTouches", { value: [{ clientX: x, clientY: 20 }] }); return event; };
    await act(async () => { const card = box.querySelector("section")!; card.dispatchEvent(touch("touchstart", 200)); card.dispatchEvent(touch("touchend", 50)); });
    expect(box.textContent).toContain("Take your network with you.");
    await act(async () => box.querySelector<HTMLButtonElement>('[aria-label="Dismiss browser plugin suggestion"]')!.click());
    expect(box.textContent).toContain("Show your appreciation with OSAT.");
    expect(localStorage.getItem("osp.web.plugin-promo-dismissed")).toBe("1");
    expect(localStorage.getItem("osp.web.osat-promo-dismissed-v1")).toBeNull();
    await act(async () => box.querySelector<HTMLButtonElement>('[aria-label="Dismiss OSAT announcement"]')!.click());
    expect(box.querySelector("section")).toBeNull();
  } finally { await act(async () => root.unmount()); box.remove(); }
});
