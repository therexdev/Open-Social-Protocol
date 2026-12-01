import { PostMarkdown } from "../../components/PostMarkdown";

// Some models wrap a whole formatted answer in a Markdown code fence. Unwrap
// only an explicit md/markdown document; ordinary code examples stay code.
export function answerMarkdown(text: string): string {
  const wrapped = /^\s*(`{3,}|~{3,})(?:markdown|md)[ \t]*\r?\n([\s\S]*?)\r?\n\1\s*$/i.exec(text);
  return wrapped ? wrapped[2]! : text;
}
export function KaiMarkdown({ text }: { text: string }) {
  return <PostMarkdown text={answerMarkdown(text)}/>;
}
