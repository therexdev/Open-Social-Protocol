import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { expect, it, vi } from "vitest";
import type { PostView } from "../../api/indexer";
import { PostExperienceProvider, usePostExperience } from "./PostExperience";

vi.mock("../session", () => ({ useSession: () => undefined }));
vi.mock("../kai/useKai", () => ({ KaiProvider: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("../post/ConversationSheet", () => ({ default: ({ onClose }: { onClose: () => void }) => <button id="dismiss" onClick={onClose}>Dismiss sheet</button> }));
const post = { postId: "one", author: "alice" } as PostView;

it("uses Back to close comments, preserves the feed and query, and allows Forward to reopen", async () => {
  function Feed() {
    const experience = usePostExperience()!, navigate = useNavigate(), location = useLocation();
    return <><input defaultValue="Feed draft"/><button id="comments" onClick={() => experience.openConversation(post)}>Comments</button>
      <button id="back" onClick={() => navigate(-1)}>Back</button><button id="forward" onClick={() => navigate(1)}>Forward</button>
      <output>{location.pathname}{location.search}{location.hash}</output></>;
  }
  const box = document.createElement("div"); document.body.append(box); const root = createRoot(box);
  const click = async (id: string) => act(async () => { box.querySelector<HTMLButtonElement>(id)!.click(); });
  try {
    await act(async () => root.render(<MemoryRouter initialEntries={["/friends", "/?tab=public#position"]}><PostExperienceProvider><Feed/></PostExperienceProvider></MemoryRouter>));
    const draft = box.querySelector("input");
    await click("#comments");
    expect(box.querySelector("#dismiss")).not.toBeNull();
    expect(box.querySelector("output")?.textContent).toBe("/?tab=public#position");
    await click("#back");
    expect(box.querySelector("#dismiss")).toBeNull();
    expect(box.querySelector("input")).toBe(draft);
    expect(box.querySelector("output")?.textContent).toBe("/?tab=public#position");
    await click("#forward");
    expect(box.querySelector("#dismiss")).not.toBeNull();
    await click("#dismiss");
    expect(box.querySelector("#dismiss")).toBeNull();
    await click("#comments");
    await click("#dismiss");
    await click("#back");
    expect(box.querySelector("output")?.textContent).toBe("/friends");
  } finally { await act(async () => root.unmount()); box.remove(); }
});

it("flips KAI back with the same control or Back, without remounting the feed or losing a post chat", async () => {
  function Feed() {
    const experience=usePostExperience()!,navigate=useNavigate(),location=useLocation();
    return <><input defaultValue="Keep this draft"/>
      <button id="kai" onClick={()=>{
        if(experience.assistantId)experience.closeAssistant();
        else {experience.chats.set("post:version","saved-post-chat");experience.openAssistant("post-card");}
      }}>KAI</button><button id="back" onClick={()=>navigate(-1)}>Back</button><button id="forward" onClick={()=>navigate(1)}>Forward</button>
      <button id="comments" onClick={()=>experience.openConversation(post)}>Comments</button>
      <output data-face={experience.assistantId?"kai":"post"}>{location.pathname}{location.search}:{experience.chats.get("post:version")}</output></>;
  }
  const box=document.createElement("div"),root=createRoot(box);document.body.append(box);
  const click=async(selector:string)=>act(async()=>box.querySelector<HTMLButtonElement>(selector)!.click());
  const face=()=>box.querySelector("output")!.getAttribute("data-face");
  try {
    await act(async()=>root.render(<MemoryRouter initialEntries={["/friends","/?feed=public"]}><PostExperienceProvider><Feed/></PostExperienceProvider></MemoryRouter>));
    const draft=box.querySelector("input");
    await click("#kai");expect(face()).toBe("kai");
    await click("#kai");expect(face()).toBe("post");
    expect(box.querySelector("input")).toBe(draft);expect(box.textContent).toContain("saved-post-chat");
    await click("#kai");await click("#comments");expect(box.querySelector("#dismiss")).not.toBeNull();
    await click("#back");expect(box.querySelector("#dismiss")).toBeNull();expect(face()).toBe("kai");
    await click("#back");expect(face()).toBe("post");expect(box.querySelector("output")?.textContent).toContain("/?feed=public");
    await click("#forward");expect(face()).toBe("kai");
    await click("#kai");await click("#back");expect(box.querySelector("output")?.textContent).toContain("/friends");
  } finally {await act(async()=>root.unmount());box.remove();}
});
