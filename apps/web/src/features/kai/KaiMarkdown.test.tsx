import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import { KaiMarkdown, answerMarkdown } from "./KaiMarkdown";
let root:Root,host:HTMLDivElement;
afterEach(async()=>{await act(async()=>root?.unmount());host?.remove();});
it("renders a model's Markdown document as headings, tables, links and code",async()=>{
 host=document.createElement("div");root=createRoot(host);
 const text="```markdown\n## Comparison\n\n**Useful** information.\n\n| Plan | Credits |\n| --- | ---: |\n| Gold | 3,000 |\n\n[Source](https://example.com)\n\n- First\n- Second\n\n```js\nconst x = 1;\n```\n```";
 await act(async()=>root.render(<KaiMarkdown text={text}/>));expect(host.querySelector("h2")?.textContent).toBe("Comparison");expect(host.querySelector("table td")?.textContent).toBe("Gold");expect(host.querySelector("strong")?.textContent).toBe("Useful");expect(host.querySelectorAll("li")).toHaveLength(2);expect(host.querySelector("pre code")?.textContent).toContain("const x");expect(host.querySelector("a")?.rel).toContain("noreferrer");
});
it("keeps ordinary code fences intact and does not execute HTML or fetch remote images",async()=>{
 const code="```js\nconst x = 1;\n```";expect(answerMarkdown(code)).toBe(code);
 host=document.createElement("div");root=createRoot(host);await act(async()=>root.render(<KaiMarkdown text={'<script>alert(1)</script>\n\n[bad](javascript:alert) ![image](https://tracker.test/pixel)'}/>));
 expect(host.querySelector("script,img,iframe")).toBeNull();expect(host.querySelector('a[href^="javascript:"]')).toBeNull();
});
