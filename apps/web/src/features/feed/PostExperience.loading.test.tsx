import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { expect, it, vi } from "vitest";
import type { PostView } from "../../api/indexer";
import { PostExperienceProvider, usePostExperience } from "./PostExperience";

const chunk = vi.hoisted(() => {
  let ready!: () => void;
  return { promise: new Promise<void>(resolve => { ready = resolve; }), ready: () => ready() };
});
vi.mock("../session", () => ({ useSession: () => undefined }));
vi.mock("../kai/useKai", () => ({ KaiProvider: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("../post/ConversationSheet", async () => {
  await chunk.promise;
  return { default: () => <p>Loaded comments</p> };
});

it("acknowledges a cold comments tap immediately and lets Back/cancel dismiss before its code arrives", async () => {
  function Feed() {
    const experience = usePostExperience()!, location = useLocation();
    return <><input defaultValue="Keep draft"/><button onClick={() => experience.openConversation({ postId: "one" } as PostView)}>Comments</button>
      <output>{location.pathname}{location.search}</output></>;
  }
  const box = document.createElement("div"); document.body.append(box); const root = createRoot(box);
  try {
    await act(async () => root.render(<MemoryRouter initialEntries={["/?feed=public"]}><PostExperienceProvider><Feed/></PostExperienceProvider></MemoryRouter>));
    const input = box.querySelector("input"), trigger = box.querySelector("button")!; trigger.focus();
    await act(async () => trigger.click());
    const loading = document.querySelector<HTMLDialogElement>('dialog[aria-label="Opening conversation"]')!;
    expect(loading.open).toBe(true); expect(loading.textContent).toContain("Opening comments");
    expect(document.documentElement.style.overflow).toBe("hidden");
    expect(box.querySelector("input")).toBe(input);
    await act(async () => loading.querySelector("button")!.click());
    expect(document.querySelector("dialog")).toBeNull(); expect(document.documentElement.style.overflow).toBe("");
    expect(document.activeElement).toBe(trigger); expect(box.querySelector("output")?.textContent).toBe("/?feed=public");
    await act(async () => { chunk.ready(); await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(box.textContent).not.toContain("Loaded comments");
    await act(async () => trigger.click());
    expect(box.textContent).toContain("Loaded comments"); expect(box.querySelector("input")).toBe(input);
  } finally { chunk.ready(); await act(async () => root.unmount()); box.remove(); }
});
