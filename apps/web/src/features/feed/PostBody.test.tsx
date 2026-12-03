import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { expect, it } from "vitest";
import { PostBody } from "./PostCard";
import type { PostContent } from "../../api/decrypt";

it("keeps long stories compact in the feed and opens their complete text without another post", async () => {
  const text = "A complete chapter. ".repeat(1000) + "The final sentence.";
  const content = { status: "plain", content: { text, media: [] } } as unknown as PostContent;
  const host = document.createElement("div"), root = createRoot(host); document.body.append(host);
  try {
    await act(async () => root.render(<MemoryRouter><PostBody content={content}/></MemoryRouter>));
    expect(host.textContent).not.toContain("The final sentence.");
    expect(host.querySelector(".post-text")!.textContent!.length).toBeLessThanOrEqual(620);
    expect(host.querySelector(".post-text p > .post-preview-tail > button")?.textContent).toBe("read more");
    await act(async () => host.querySelector<HTMLButtonElement>(".post-read-more")!.click());
    expect(host.querySelector(".post-text")!.textContent).toBe(text);
    await act(async () => root.render(<MemoryRouter><PostBody content={content} expanded/></MemoryRouter>));
    expect(host.querySelector(".post-text")!.textContent).toBe(text);
  } finally { await act(async () => root.unmount()); host.remove(); }
});

it("keeps formatting intact at a preview boundary and restores the full link on expansion", async () => {
  const text = `**${"A formatted sentence. ".repeat(60).trimEnd()}** [The complete link](https://example.com/story)`;
  const content = { status: "plain", content: { text, media: [] } } as unknown as PostContent;
  const host = document.createElement("div"), root = createRoot(host); document.body.append(host);
  try {
    await act(async () => root.render(<MemoryRouter><PostBody content={content}/></MemoryRouter>));
    expect(host.querySelector(".post-text strong")).not.toBeNull();
    expect(host.querySelector(".post-text")?.textContent).not.toContain("**");
    const button = host.querySelector<HTMLButtonElement>(".post-read-more")!;
    expect(button.closest("a,strong")).toBeNull();
    await act(async () => button.click());
    expect(host.querySelector('.post-text a[href="https://example.com/story"]')?.textContent).toBe("The complete link");
  } finally { await act(async () => root.unmount()); host.remove(); }
});
