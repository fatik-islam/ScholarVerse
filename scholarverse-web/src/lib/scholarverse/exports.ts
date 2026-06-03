import type {
  CitationRecord,
  CitationStyle,
  ConversationTurn,
  ExportFormat,
  ResearchNote,
} from "@/lib/scholarverse/types";

function slugify(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
}

function makeBibtexKey(citation: CitationRecord) {
  const author = citation.author.split(/\s+/)[0] ?? "source";
  const year = citation.year || "nd";
  const title = slugify(citation.sourceTitle).split("-")[0] ?? "text";

  return `${slugify(author)}${year}${title}`;
}

function dedupeCitations(citations: CitationRecord[]) {
  return [...new Map(citations.map((citation) => [citation.id, citation])).values()];
}

export function buildBibliographyText(
  citations: CitationRecord[],
  style: CitationStyle,
) {
  return dedupeCitations(citations)
    .map((citation) => citation.styleMap[style] ?? citation.styleMap.MLA)
    .join("\n\n");
}

export function buildBibtexText(citations: CitationRecord[]) {
  return dedupeCitations(citations)
    .map((citation) => {
      const key = makeBibtexKey(citation);
      const year = citation.year || "n.d.";

      return [
        `@book{${key},`,
        `  author = {${citation.author}},`,
        `  title = {${citation.sourceTitle}},`,
        `  year = {${year}},`,
        `  note = {${citation.locator}}`,
        "}",
      ].join("\n");
    })
    .join("\n\n");
}

export function buildResearchBriefText(options: {
  citations: CitationRecord[];
  notes: ResearchNote[];
  style: CitationStyle;
  turns: ConversationTurn[];
}) {
  const latestAssistant = [...options.turns]
    .reverse()
    .find((turn) => turn.role === "assistant");
  const bibliography = buildBibliographyText(options.citations, options.style);
  const noteSection = options.notes.length
    ? options.notes
        .map((note) => [`## ${note.title}`, note.body].join("\n\n"))
        .join("\n\n")
    : "No saved notes yet.";

  return [
    "# ScholarVerse Research Brief",
    "",
    "## Latest Answer",
    latestAssistant?.content ?? "No assistant response available.",
    "",
    "## Research Notes",
    noteSection,
    "",
    "## Bibliography",
    bibliography || "No citations available in this conversation yet.",
  ].join("\n");
}

export function buildExportPayload(options: {
  citations: CitationRecord[];
  format: ExportFormat;
  notes: ResearchNote[];
  style: CitationStyle;
  turns: ConversationTurn[];
}) {
  switch (options.format) {
    case "bibtex":
      return {
        content: buildBibtexText(options.citations),
        contentType: "application/x-bibtex",
        extension: "bib",
      };
    case "research-brief":
      return {
        content: buildResearchBriefText(options),
        contentType: "text/markdown; charset=utf-8",
        extension: "md",
      };
    case "bibliography":
    default:
      return {
        content: buildBibliographyText(options.citations, options.style),
        contentType: "text/plain; charset=utf-8",
        extension: "txt",
      };
  }
}
