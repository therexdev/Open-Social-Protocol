import { expect, it } from "vitest";
import { previewBoundary } from "./postPreview";

it("ends previews at word boundaries and keeps emoji families and modifiers intact", () => {
  const words = "A complete line with another word";
  expect(words.slice(0, previewBoundary(words, 24))).toBe("A complete line with");
  const family = "你好👨‍👩‍👧‍👦👍🏽再见";
  expect(family.slice(0, previewBoundary(family, 5))).toBe("你好");
  expect(family.slice(0, previewBoundary(family, 15))).toBe("你好👨‍👩‍👧‍👦");
});
