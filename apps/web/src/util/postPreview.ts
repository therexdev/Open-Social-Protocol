import type { Root, RootContent, PhrasingContent } from "mdast";

/** Prefer a word boundary, keeping Unicode characters intact for unbroken text. */
export function previewBoundary(text: string, limit: number): number {
  if (limit >= text.length) return text.length;
  let end = Math.max(0, limit);
  if (/\S/u.test(text[end] ?? "")) {
    const space = text.slice(0, end).search(/\s+\S*$/u);
    if (space > 0) end = space;
  }
  const segments = new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text);
  let boundary = 0;
  for (const segment of segments) {
    if (segment.index + segment.segment.length > end) break;
    boundary = segment.index + segment.segment.length;
  }
  return text.slice(0, boundary).trimEnd().length;
}

/** Trim the parsed tree, so a preview never exposes unfinished Markdown syntax. */
export function trimPostPreview(tree: Root, limit: number) {
  let remaining = limit, cut = false;
  const keep = (node: RootContent): boolean => {
    if (node.type === "definition") return true;
    if (node.type === "html") return false;
    if (remaining <= 0) { cut = true; return false; }
    if ("children" in node) {
      node.children = (node.children as RootContent[]).filter(keep) as typeof node.children;
      return node.children.length > 0;
    }
    if (node.type === "break") { remaining--; return true; }
    if ("value" in node || node.type === "image" || node.type === "imageReference") {
      const value = node.type === "image" || node.type === "imageReference" ? node.alt || "View image" : String(node.value);
      if (value.length <= remaining) { remaining -= value.length; return true; }
      cut = true;
      const end = previewBoundary(value, remaining);
      remaining = 0;
      if (!end) return false;
      if (node.type === "image" || node.type === "imageReference") node.alt = value.slice(0, end);
      else if ("value" in node) node.value = value.slice(0, end);
      return true;
    }
    return remaining > 0;
  };
  tree.children = tree.children.filter(keep);
  if (!cut) return;
  const tail: PhrasingContent = { type: "text", value: "", data: { hName: "span", hProperties: { className: ["post-preview-tail"] } } };
  let last: Root | RootContent = tree;
  while ("children" in last && !["paragraph", "heading", "tableCell"].includes(last.type)) {
    const child: RootContent | undefined = [...last.children].reverse().find(node => node.type !== "definition");
    if (!child) break;
    last = child;
  }
  if (last.type === "paragraph" || last.type === "heading" || last.type === "tableCell") last.children.push(tail);
  else tree.children.push({ type: "paragraph", children: [tail] });
}

function textNodes(node: HTMLElement): Text[] {
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT), nodes: Text[] = [];
  while (walker.nextNode()) {
    const text = walker.currentNode as Text;
    // The Markdown renderer inserts layout whitespace between block elements.
    if (text.data.trim() || text.parentElement?.closest("p,h2,h3,h4,h5,h6,li,td,th,pre")) nodes.push(text);
  }
  return nodes;
}

function tailSharesLine(node: HTMLElement): boolean {
  const tail = node.querySelector<HTMLElement>(".post-preview-tail");
  if (!tail) return true;
  const previous = textNodes(node).filter(text => text.data.trim() && !tail.contains(text)).at(-1);
  if (!previous) return true;
  const end = previous.data.trimEnd().length, range = document.createRange();
  range.setStart(previous, end - 1); range.setEnd(previous, end);
  return tail.getBoundingClientRect().top < range.getBoundingClientRect().bottom;
}

/** Fit a bounded rendered preview, including its inline button, in the line budget.
 * Clones are measured synchronously; React only renders the final result. */
export function fitPostPreview(source: HTMLElement, host: HTMLElement): number {
  const width = host.getBoundingClientRect().width;
  if (!width) return 600;
  const style = getComputedStyle(host), height = parseFloat(style.lineHeight) * (Number(style.getPropertyValue("--post-preview-lines")) || 7);
  const probe = host.cloneNode(false) as HTMLElement;
  Object.assign(probe.style, { position: "absolute", visibility: "hidden", pointerEvents: "none", width: `${width}px`, margin: "0" });
  probe.setAttribute("aria-hidden", "true"); probe.inert = true;
  host.parentElement!.append(probe);
  try {
    probe.append(source.cloneNode(true));
    if (probe.getBoundingClientRect().height <= height + 1 && tailSharesLine(probe)) return 600;
    const original = source.cloneNode(true) as HTMLElement;
    original.querySelector(".post-preview-tail")?.remove();
    const plain = textNodes(original).map(node => node.data).join("");
    let low = 0, high = Math.max(0, plain.length - 1);
    const fits = (limit: number) => {
      const content = original.cloneNode(true) as HTMLElement;
      let remaining = previewBoundary(plain, limit);
      const range = document.createRange(); range.selectNodeContents(content);
      for (const node of textNodes(content)) {
        if (remaining <= node.length) { range.setStart(node, remaining); break; }
        remaining -= node.length;
      }
      range.deleteContents();
      const tail = document.createElement("span"); tail.className = "post-preview-tail";
      const button = document.createElement("button"); button.className = "post-read-more"; button.textContent = "read more";
      tail.append("… ", button);
      const last = textNodes(content).at(-1)?.parentElement?.closest("p,h2,h3,h4,h5,h6,td,th");
      if (last) last.append(tail);
      else { const p = document.createElement("p"); p.append(tail); content.append(p); }
      probe.replaceChildren(content);
      return probe.getBoundingClientRect().height <= height + 1 && tailSharesLine(probe);
    };
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (fits(middle)) low = middle; else high = middle - 1;
    }
    return previewBoundary(plain, low);
  } finally { probe.remove(); }
}
