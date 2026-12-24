import { Fragment } from "react";

type Block = { kind: "heading" | "paragraph"; text: string } | { kind: "list"; items: string[] };

/**
 * 把后台填写的正文拆成段落。只认三种写法：“## ”开头是小标题，“- ”开头是列表，空行分段。
 * 不解析 HTML，内容里出现标签也只当文字显示。
 */
export function parseRichText(text: string): Block[] {
  const blocks: Block[] = [];
  for (const part of text.replace(/\r\n?/g, "\n").split(/\n\s*\n/)) {
    const lines = part.split("\n").map((line) => line.trim()).filter(Boolean);
    let paragraph: string[] = [];
    const flush = () => {
      if (paragraph.length > 0) blocks.push({ kind: "paragraph", text: paragraph.join("\n") });
      paragraph = [];
    };
    let list: string[] | undefined;
    for (const line of lines) {
      if (line.startsWith("- ")) {
        flush();
        if (!list) blocks.push({ kind: "list", items: (list = []) });
        list.push(line.slice(2).trim());
        continue;
      }
      list = undefined;
      if (line.startsWith("## ")) {
        flush();
        blocks.push({ kind: "heading", text: line.slice(3).trim() });
      } else {
        paragraph.push(line);
      }
    }
    flush();
  }
  return blocks;
}

export function RichText({ children }: { children: string }) {
  return (
    <div className="max-w-prose">
      {parseRichText(children).map((block, index) => (
        <Fragment key={index}>
          {block.kind === "heading" ? (
            <h2 className="mt-10 text-h3 first:mt-0">{block.text}</h2>
          ) : block.kind === "list" ? (
            <ul className="mt-4 grid list-disc gap-2 pl-5 marker:text-muted">
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex}>{item}</li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 whitespace-pre-line first:mt-0">{block.text}</p>
          )}
        </Fragment>
      ))}
    </div>
  );
}
