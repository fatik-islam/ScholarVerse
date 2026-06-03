import { Fragment, type ReactNode } from "react";

import { cn } from "@/lib/utils";

type ResearchRichTextProps = {
  className?: string;
  content: string;
  muted?: boolean;
};

function renderInlineContent(text: string, keyPrefix: string) {
  return text
    .split(/(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g)
    .filter(Boolean)
    .map((segment, index) => {
      const key = `${keyPrefix}-${index}`;

      if (segment.startsWith("`") && segment.endsWith("`")) {
        return (
          <code
            key={key}
            className="rounded bg-foreground/6 px-1.5 py-0.5 font-mono text-[0.9em]"
          >
            {segment.slice(1, -1)}
          </code>
        );
      }

      if (segment.startsWith("**") && segment.endsWith("**")) {
        return <strong key={key}>{segment.slice(2, -2)}</strong>;
      }

      if (segment.startsWith("*") && segment.endsWith("*")) {
        return <em key={key}>{segment.slice(1, -1)}</em>;
      }

      return <Fragment key={key}>{segment}</Fragment>;
    });
}

export function ResearchRichText({
  className,
  content,
  muted = false,
}: ResearchRichTextProps) {
  const lines = content.split(/\r?\n/);
  const blocks: ReactNode[] = [];
  let index = 0;

  while (index < lines.length) {
    const rawLine = lines[index] ?? "";
    const line = rawLine.trim();

    if (!line) {
      index += 1;
      continue;
    }

    if (/^#{1,3}\s+/.test(line)) {
      const level = Math.min(3, line.match(/^#+/)?.[0].length ?? 1);
      const title = line.replace(/^#{1,3}\s+/, "");
      const headingClassName =
        level === 1
          ? "font-[family:var(--font-heading)] text-[1.28rem] leading-tight tracking-[-0.03em] text-foreground"
          : level === 2
            ? "font-[family:var(--font-heading)] text-[1.05rem] leading-tight tracking-[-0.02em] text-foreground"
            : "label-muted text-[0.68rem]";

      blocks.push(
        <h4 key={`heading-${index}`} className={headingClassName}>
          {renderInlineContent(title, `heading-${index}`)}
        </h4>,
      );
      index += 1;
      continue;
    }

    if (/^>\s?/.test(line)) {
      const quoteLines: string[] = [];

      while (index < lines.length && /^>\s?/.test(lines[index]?.trim() ?? "")) {
        quoteLines.push((lines[index] ?? "").trim().replace(/^>\s?/, ""));
        index += 1;
      }

      blocks.push(
        <blockquote
          key={`quote-${index}`}
          className="section-card rounded-[1.25rem] px-4 py-3 text-[0.98rem] leading-8 italic"
        >
          {renderInlineContent(quoteLines.join(" "), `quote-${index}`)}
        </blockquote>,
      );
      continue;
    }

    if (/^[-*]\s+/.test(line)) {
      const items: string[] = [];

      while (index < lines.length && /^[-*]\s+/.test(lines[index]?.trim() ?? "")) {
        items.push((lines[index] ?? "").trim().replace(/^[-*]\s+/, ""));
        index += 1;
      }

      blocks.push(
        <ul
          key={`list-${index}`}
          className="list-disc space-y-2.5 pl-5 text-[0.98rem] leading-8 marker:text-muted-foreground"
        >
          {items.map((item, itemIndex) => (
            <li key={`list-${index}-${itemIndex}`}>
              {renderInlineContent(item, `list-${index}-${itemIndex}`)}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    if (/^\d+\.\s+/.test(line)) {
      const items: string[] = [];

      while (index < lines.length && /^\d+\.\s+/.test(lines[index]?.trim() ?? "")) {
        items.push((lines[index] ?? "").trim().replace(/^\d+\.\s+/, ""));
        index += 1;
      }

      blocks.push(
        <ol
          key={`ordered-${index}`}
          className="list-decimal space-y-2.5 pl-5 text-[0.98rem] leading-8 marker:text-muted-foreground"
        >
          {items.map((item, itemIndex) => (
            <li key={`ordered-${index}-${itemIndex}`}>
              {renderInlineContent(item, `ordered-${index}-${itemIndex}`)}
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    const paragraphLines = [line];
    index += 1;

    while (index < lines.length) {
      const nextLine = (lines[index] ?? "").trim();

      if (
        !nextLine ||
        /^#{1,3}\s+/.test(nextLine) ||
        /^>\s?/.test(nextLine) ||
        /^[-*]\s+/.test(nextLine) ||
        /^\d+\.\s+/.test(nextLine)
      ) {
        break;
      }

      paragraphLines.push(nextLine);
      index += 1;
    }

    blocks.push(
      <p key={`paragraph-${index}`} className="text-[0.99rem] leading-8 text-pretty">
        {renderInlineContent(paragraphLines.join(" "), `paragraph-${index}`)}
      </p>,
    );
  }

  return (
    <div
      className={cn(
        "space-y-4 text-pretty",
        muted ? "text-muted-foreground" : "text-foreground",
        className,
      )}
    >
      {blocks}
    </div>
  );
}
