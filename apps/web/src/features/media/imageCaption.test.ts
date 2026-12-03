import { expect, it } from "vitest";
import { imageCaption } from "./imageCaption";

it("previews the visible text of formatting, links and paragraphs without HTML or destinations", () => {
  expect(imageCaption("# A **sunset**\n\nSee [the story](https://example.com) and `details`.\n\n<script>hidden()</script>"))
    .toBe("A sunset See the story and details.");
});
it("keeps a long caption bounded while leaving its source intact for the full post", () => {
  const source = "A beautiful landscape. ".repeat(5000) + "Final words.";
  const caption = imageCaption(source);
  expect(caption.length).toBeLessThanOrEqual(400);
  expect(caption.endsWith("…")).toBe(true);
  expect(source.endsWith("Final words.")).toBe(true);
});
