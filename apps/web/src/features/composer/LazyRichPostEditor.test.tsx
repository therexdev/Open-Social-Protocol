import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import type { RichPostEditorProps } from "./RichPostEditor";

let root: Root | undefined;
let host: HTMLDivElement | undefined;
afterEach(async () => {
  await act(async () => { root?.unmount(); });
  host?.remove();
  vi.doUnmock("./RichPostEditor");
  vi.resetModules();
});

it("keeps a draft intact while one deferred engine loads for multiple editor fields", async () => {
  let finish!: () => void;
  const loading = new Promise<void>(resolve => { finish = resolve; });
  const importEditor = vi.fn(async () => {
    await loading;
    return { RichPostEditor: ({ id, value, label }: RichPostEditorProps) => <textarea id={id} aria-label={label} value={value} readOnly/> };
  });
  vi.doMock("./RichPostEditor", importEditor);
  const { RichPostEditor, loadRichPostEditor } = await import("./LazyRichPostEditor");
  // Importing the lightweight boundary itself does not fetch the engine.
  expect(importEditor).not.toHaveBeenCalled();
  host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
  const props = { onValueChange: vi.fn(), maxLength: 1000, label: "Post", placeholder: "Write" };
  const render = (text: string) => <><RichPostEditor {...props} id="post" value={text}/><RichPostEditor {...props} id="answer" value="First answer" compact/></>;
  await act(async () => { root!.render(render("Saved draft")); });
  expect(host.querySelectorAll('[aria-busy="true"]')).toHaveLength(2);
  // New props during loading, such as a restored draft, must not be lost.
  await act(async () => { root!.render(render("Restored draft")); });
  await act(async () => { finish(); await loadRichPostEditor(); });
  expect((host.querySelector("#post") as HTMLTextAreaElement).value).toBe("Restored draft");
  expect((host.querySelector("#answer") as HTMLTextAreaElement).value).toBe("First answer");
  expect(importEditor).toHaveBeenCalledOnce();
  expect(host.querySelector('[aria-busy="true"]')).toBeNull();
});

it("shows a recoverable loading error instead of taking down the composer", async () => {
  vi.doMock("./RichPostEditor", () => { throw new Error("network unavailable"); });
  const { RichPostEditor, loadRichPostEditor } = await import("./LazyRichPostEditor");
  host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
  await act(async () => { root!.render(<RichPostEditor id="post" label="Post" placeholder="Write" value="Saved draft" maxLength={1000} onValueChange={vi.fn()}/>); });
  await act(async () => { await loadRichPostEditor().catch(() => {}); });
  expect(host.textContent).toContain("The editor could not load");
  expect(host.querySelector("button")?.textContent).toBe("Retry editor");
  expect(host.querySelector('[aria-busy="true"]')).toBeNull();
});
