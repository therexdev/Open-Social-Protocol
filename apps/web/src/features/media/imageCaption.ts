import { fromMarkdown } from "mdast-util-from-markdown";
import type { Root, RootContent } from "mdast";
import { markdownSource } from "../../util/markdownSource";

/** A small, noninteractive caption. The post page keeps the complete Markdown. */
export function imageCaption(text: string): string {
  const plain = (node: Root | RootContent): string => {
    if (node.type === "html" || node.type === "definition") return "";
    if (node.type === "image" || node.type === "imageReference") return node.alt || "";
    if ("value" in node) return node.value;
    if ("children" in node) return node.children.map(plain).join(["root", "list", "blockquote"].includes(node.type) ? " " : "");
    return " ";
  };
  const caption = plain(fromMarkdown(markdownSource(text.slice(0, 6000)))).replace(/\s+/g, " ").trim();
  return caption.length > 400 ? `${caption.slice(0, 399).trimEnd()}…` : caption;
}
