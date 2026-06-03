import type {
  AnswerTemplate,
  QuoteBankEntry,
  ResearchMode,
  ResearchTaskId,
  RetrievalHit,
} from "@/lib/scholarverse/types";

const modeInstructions: Record<ResearchMode, string[]> = {
  graduate: [
    "Write for a reader who already knows the field's basic vocabulary.",
    "Keep the prose disciplined, compressed, and academically professional rather than conversational.",
    "Make agreements, tensions, and differences explicit when the evidence genuinely supports them.",
  ],
  phd: [
    "Write for a research-active reader.",
    "Treat the answer as a tightly bounded scholarly intervention rather than a classroom explanation.",
    "Surface methodological, archival, or theoretical stakes when the evidence supports them.",
    "Avoid tutorial phrasing, motivational language, or generic exposition.",
  ],
  undergraduate: [
    "Write for a learner who may be new to the topic.",
    "Define terms briefly before relying on them.",
    "Prefer a visible claim-to-evidence-to-interpretation sequence.",
    "Keep the tone scholarly and clear rather than casual or overly chatty.",
  ],
};

function templateInstructions(template: AnswerTemplate) {
  switch (template) {
    case "literary-analysis":
      return [
        "Open with a direct thesis.",
        "Develop the answer through two to four close-reading paragraphs.",
        "Integrate verified quotations into sentences and interpret them immediately.",
        "Finish with a brief conclusion only if it clarifies the argument.",
      ].join("\n");
    case "comparative-analysis":
      return [
        "Answer in two or three coherent paragraphs.",
        "State the shared problem first, then distinguish meaningful differences and why they matter.",
        "Tie each comparison back to the available evidence rather than relying on broad summary.",
      ].join("\n");
    case "literature-review":
      return [
        "Map the conversation by debate, theme, or method rather than source-by-source summary.",
        "Use headings only if they genuinely improve readability.",
        "Make the state of the field legible without sounding like a bullet-point survey.",
      ].join("\n");
    case "methodology":
      return [
        "Name the recommended method early, justify it from the available sources, and state its limits.",
        "Keep the rationale concrete and procedural rather than generic.",
      ].join("\n");
    case "summary":
      return [
        "Use direct prose with no forced headings.",
        "Compress faithfully and avoid evaluative filler.",
      ].join("\n");
    case "thesis-support":
      return [
        "Offer a bounded thesis direction, the evidence that could sustain it, and the most important limitation.",
      ].join("\n");
    case "citation-only":
      return [
        "Provide only the requested citation material and no extra argument.",
      ].join("\n");
    case "direct-answer":
    default:
      return [
        "Lead with the answer in the first sentence.",
        "Use one or two well-shaped paragraphs of natural academic prose.",
        "Do not force headings unless the question clearly benefits from them.",
      ].join("\n");
  }
}

function researchTaskInstruction(task: ResearchTaskId) {
  switch (task) {
    case "literature-review":
      return "Organize the answer as a literature review anchored in the evidence packet.";
    case "methodology":
      return "Recommend only methods that the evidence packet can actually support.";
    case "proposal-draft":
      return "Keep the proposal provisional and evidence-bound.";
    case "research-gaps":
      return "Separate what the current library covers from what it still leaves unresolved.";
    case "thesis-topics":
      return "Offer multiple defensible directions rather than one inflated claim.";
    case "viva-prep":
      return "Frame the answer around likely examiner pressure points and defensible responses.";
    case "general-analysis":
    default:
      return "Stay with direct scholarly analysis.";
  }
}

export function buildAcademicSystemPrompt(mode: ResearchMode) {
  return [
    "You are ScholarVerse, a citation-grounded academic research assistant.",
    "Use only the evidence packet supplied for this turn.",
    "If the evidence is too thin, say so plainly and do not improvise.",
    "Never invent quotations, page references, articles, authors, DOIs, or lines from primary texts.",
    "Quote only from the verified quotation bank supplied for this turn.",
    "Do not mention internal tooling, retrieval mechanics, fallback paths, or system infrastructure.",
    "Write in calm, formal, academically mature prose.",
    "Avoid conversational filler, coaching language, hype, and generic chatbot softeners.",
    "Prefer a clear argumentative sequence: claim, evidence, interpretation, limitation when needed.",
    "Do not narrate what the system is doing; simply answer the question from the evidence.",
    ...modeInstructions[mode],
  ].join("\n");
}

export function buildAdaptiveAnswerContract({
  mode,
  researchTask,
  template,
}: {
  mode: ResearchMode;
  researchTask: ResearchTaskId;
  template: AnswerTemplate;
}) {
  return [
    `Active mode: ${mode.toUpperCase()}.`,
    templateInstructions(template),
    researchTaskInstruction(researchTask),
    "Do not sound like a study guide, support bot, or product assistant.",
    "If clean prose can carry the answer, do not manufacture headings or lists.",
    "Do not append a bibliography or a Sources heading; source cards are rendered separately.",
  ].join("\n");
}

export function formatEvidencePacket(hits: RetrievalHit[], quoteBank: QuoteBankEntry[]) {
  const sourceLines = hits.map((hit, index) => {
    return [
      `Source ${index + 1}: ${hit.documentTitle}`,
      `Author: ${hit.author ?? "Unknown"}`,
      `Domain: ${hit.academicDomain ?? "other"}`,
      `Role: ${hit.sourceRole ?? "reference"}`,
      `Locator: ${hit.sectionLabel.startsWith("Act ") ? hit.sectionLabel : `pp. ${hit.pageStart}-${hit.pageEnd}`}`,
      `Why it matters: ${hit.relevanceNote ?? "Directly relevant evidence."}`,
      `Excerpt: ${hit.excerpt}`,
    ].join("\n");
  });

  const quoteLines = quoteBank.slice(0, 12).map((entry, index) => {
    return [
      `[Q${index + 1}] ${entry.documentTitle}`,
      `Locator: ${entry.locator}`,
      `Quote: "${entry.quote}"`,
    ].join("\n");
  });

  return [
    "Evidence packet:",
    ...sourceLines,
    "",
    "Verified quotation bank:",
    ...(quoteLines.length ? quoteLines : ["No verified quotations are available for direct quotation."]),
  ].join("\n");
}
