import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, expect, it } from "vitest";
import { FeedSwitch } from "./FeedSwitch";
import { QuickComposer } from "./QuickComposer";
import { clearStagedUploads, getStagedUploads, uploadKind } from "../features/composer/uploadSelection";
let root: Root, box: HTMLDivElement;
function Location() { const location = useLocation(); return <output>{location.pathname}{location.search}</output>; }
beforeEach(() => { box = document.createElement("div"); document.body.append(box); root = createRoot(box); });
afterEach(async () => { await act(async () => root.unmount()); box.remove(); });
it("defaults to Public, toggles Private friends, and returns to Public", async () => {
  await act(async () => root.render(<MemoryRouter><FeedSwitch/><Location/></MemoryRouter>));
  const control = box.querySelector<HTMLButtonElement>('[role="switch"]')!;
  expect(control.textContent).toBe("Public"); expect(control.getAttribute("aria-checked")).toBe("false");
  await act(async () => control.click());
  expect(control.textContent).toBe("Private"); expect(control.getAttribute("aria-checked")).toBe("true");
  expect(box.querySelector("output")!.textContent).toBe("/?feed=friends");
  await act(async () => control.click());
  expect(control.textContent).toBe("Public"); expect(box.querySelector("output")!.textContent).toBe("/");
});
it("opens the editor with friends privacy and selected file handles kept out of history", async () => {
  await act(async () => root.render(<MemoryRouter><Routes><Route path="/" element={<QuickComposer account="test" audience="friends"/>}/><Route path="/compose" element={<Location/>}/></Routes></MemoryRouter>));
  expect(box.querySelector("select")).toBeNull();
  expect(box.querySelector<HTMLAnchorElement>(".compose-prompt")!.getAttribute("href")).toBe("/compose?audience=friends");
  const input = box.querySelector<HTMLInputElement>('input[type="file"]')!;
  const selected = new File(["test"], "photo.jpg", { type: "image/jpeg" });
  await act(async () => { Object.defineProperty(input, "files", { value: [selected] }); input.dispatchEvent(new Event("change", { bubbles: true })); });
  const location = box.querySelector("output")!.textContent!;
  const params = new URLSearchParams(location.split("?")[1]);
  expect(params.get("audience")).toBe("friends"); expect(location).not.toContain("photo.jpg");
  const id = params.get("upload"); expect(getStagedUploads(id)).toEqual([selected]);
  clearStagedUploads(id); expect(getStagedUploads(id)).toBeUndefined();
});
it("detects missing MIME types while honoring explicit audio WebM types", () => {
  expect(uploadKind(new File([], "photo.HEIC"))).toBe("image");
  expect(uploadKind(new File([], "song.MP3"))).toBe("voice");
  expect(uploadKind(new File([], "movie.mp4"))).toBe("video");
  expect(uploadKind(new File([], "note.webm", { type: "audio/webm" }))).toBe("voice");
});
