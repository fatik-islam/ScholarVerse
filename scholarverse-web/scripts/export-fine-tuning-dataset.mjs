import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";

import { createClient } from "@insforge/sdk";

const DEFAULT_WORKSPACE_SLUG = "scholarverse-global-corpus";
const DEFAULT_OUTPUT = path.resolve(
  process.cwd(),
  "training/datasets/scholarverse-sft.jsonl",
);

function parseEnvFile(filePath) {
  if (!existsSync(filePath)) {
    return {};
  }

  const entries = {};
  const lines = readFileSync(filePath, "utf-8").split(/\r?\n/);

  for (const line of lines) {
    const trimmed = line.trim();

    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }

    const separator = trimmed.indexOf("=");

    if (separator === -1) {
      continue;
    }

    const key = trimmed.slice(0, separator).trim();
    const rawValue = trimmed.slice(separator + 1).trim();
    const value = rawValue.replace(/^['"]|['"]$/g, "");

    if (key && !(key in entries)) {
      entries[key] = value;
    }
  }

  return entries;
}

function loadLocalEnv() {
  const candidatePaths = [
    path.resolve(process.cwd(), ".env.local"),
    path.resolve(process.cwd(), ".env"),
    path.resolve(process.cwd(), "../.env.local"),
    path.resolve(process.cwd(), "../.env"),
  ];

  return candidatePaths.reduce((accumulator, candidate) => {
    return {
      ...accumulator,
      ...parseEnvFile(candidate),
    };
  }, {});
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

function parseArgs(argv) {
  const parsed = {
    includeInsufficient: false,
    maxExamples: null,
    minAssistantChars: 240,
    minCitations: 1,
    output: DEFAULT_OUTPUT,
    workspaceSlug: DEFAULT_WORKSPACE_SLUG,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];

    if (value === "--output") {
      parsed.output = path.resolve(argv[index + 1] ?? "");
      index += 1;
      continue;
    }

    if (value === "--workspace-slug") {
      parsed.workspaceSlug = String(argv[index + 1] ?? "").trim() || DEFAULT_WORKSPACE_SLUG;
      index += 1;
      continue;
    }

    if (value === "--min-citations") {
      parsed.minCitations = Number(argv[index + 1] ?? parsed.minCitations);
      index += 1;
      continue;
    }

    if (value === "--min-assistant-chars") {
      parsed.minAssistantChars = Number(argv[index + 1] ?? parsed.minAssistantChars);
      index += 1;
      continue;
    }

    if (value === "--max-examples") {
      parsed.maxExamples = Number(argv[index + 1] ?? 0) || null;
      index += 1;
      continue;
    }

    if (value === "--include-insufficient") {
      parsed.includeInsufficient = true;
      continue;
    }

    if (value === "--help" || value === "-h") {
      console.log(
        [
          "Usage: node scripts/export-fine-tuning-dataset.mjs [options]",
          "",
          "Options:",
          "  --output <path>                Output JSONL path",
          "  --workspace-slug <slug>        Workspace slug to export",
          "  --min-citations <count>        Minimum citations per assistant turn",
          "  --min-assistant-chars <count>  Minimum assistant answer length",
          "  --max-examples <count>         Stop after exporting this many examples",
          "  --include-insufficient         Keep abstention examples in the dataset",
        ].join("\n"),
      );
      process.exit(0);
    }
  }

  if (!parsed.output) {
    fail("An output path is required.");
  }

  if (!Number.isFinite(parsed.minCitations) || parsed.minCitations < 0) {
    fail("--min-citations must be a non-negative number.");
  }

  if (!Number.isFinite(parsed.minAssistantChars) || parsed.minAssistantChars < 1) {
    fail("--min-assistant-chars must be a positive number.");
  }

  return parsed;
}

function loadProjectConfig() {
  const configPath = path.resolve(process.cwd(), "../.insforge/project.json");

  if (!existsSync(configPath)) {
    fail(`Missing InsForge project config at ${configPath}`);
  }

  return JSON.parse(readFileSync(configPath, "utf-8"));
}

function createAdminClient(projectConfig) {
  const env = loadLocalEnv();
  const anonKey =
    process.env.NEXT_PUBLIC_INSFORGE_ANON_KEY ||
    process.env.INSFORGE_ANON_KEY ||
    env.NEXT_PUBLIC_INSFORGE_ANON_KEY ||
    env.INSFORGE_ANON_KEY ||
    "";
  const baseUrl =
    process.env.NEXT_PUBLIC_INSFORGE_URL ||
    process.env.INSFORGE_URL ||
    env.NEXT_PUBLIC_INSFORGE_URL ||
    env.INSFORGE_URL ||
    projectConfig.oss_host;
  const apiKey =
    process.env.INSFORGE_API_KEY ||
    env.INSFORGE_API_KEY ||
    projectConfig.api_key;

  if (!anonKey) {
    fail(
      "Missing NEXT_PUBLIC_INSFORGE_ANON_KEY for local fine-tuning export. Add it to .env.local or .env in the repo root or scholarverse-web.",
    );
  }

  return createClient({
    anonKey,
    baseUrl,
    headers: {
      "x-api-key": apiKey,
    },
    isServerMode: true,
  });
}

function chunkArray(values, size) {
  const output = [];

  for (let index = 0; index < values.length; index += size) {
    output.push(values.slice(index, index + size));
  }

  return output;
}

function uniqueStrings(values) {
  return [...new Set(values.filter(Boolean))];
}

function normalizeText(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function cleanRelevanceNote(value) {
  const normalized = normalizeText(value);

  if (!normalized) {
    return null;
  }

  return normalized
    .replace(/^relevant because\s*/i, "")
    .replace(/^relevant to the answer because\s*/i, "")
    .replace(/\.$/, "");
}

function locatorLabel(hit) {
  return String(hit.sectionLabel || "").startsWith("Act ")
    ? String(hit.sectionLabel)
    : `pp. ${hit.pageStart}-${hit.pageEnd}`;
}

function tightenQuote(quote, maxWords = 24) {
  const words = normalizeText(quote).split(/\s+/).filter(Boolean);

  if (words.length <= maxWords) {
    return normalizeText(quote);
  }

  return `${words.slice(0, maxWords).join(" ")}...`;
}

function inferResearchTask(question) {
  const lowered = question.toLowerCase();

  if (/(^|\b)(method|methodology|research design|research method)(\b|$)/.test(lowered)) {
    return "methodology";
  }

  if (/(^|\b)(literature review|state of the field|survey the scholarship)(\b|$)/.test(lowered)) {
    return "literature-review";
  }

  if (/(^|\b)(research gap|gap in the literature|unresolved question)(\b|$)/.test(lowered)) {
    return "research-gaps";
  }

  if (/(^|\b)(viva|defense|examiner)(\b|$)/.test(lowered)) {
    return "viva-prep";
  }

  if (/(^|\b)(proposal|proposed study|research proposal)(\b|$)/.test(lowered)) {
    return "proposal-draft";
  }

  if (/(^|\b)(thesis topic|possible thesis|research topic)(\b|$)/.test(lowered)) {
    return "thesis-topics";
  }

  return "general-analysis";
}

function inferAnswerTemplate(question, retrievalHits, queryDomain) {
  const lowered = question.toLowerCase();
  const documentTitles = uniqueStrings(retrievalHits.map((hit) => normalizeText(hit.documentTitle)));

  if (/(^|\b)(compare|difference|similarit|in contrast|both texts|both books)(\b|$)/.test(lowered) && documentTitles.length >= 2) {
    return "comparative-analysis";
  }

  if (
    queryDomain === "literature" &&
    /(^|\b)(analy[sz]e|theme|heroism|ambiguity|close reading|textual reference|quotation)(\b|$)/.test(lowered)
  ) {
    return "literary-analysis";
  }

  if (/(^|\b)(literature review|survey|scholarship|debate|critical conversation)(\b|$)/.test(lowered)) {
    return "literature-review";
  }

  if (/(^|\b)(method|methodology|research design|data collection)(\b|$)/.test(lowered)) {
    return "methodology";
  }

  if (/(^|\b)(summary|summarize|overview|what is)(\b|$)/.test(lowered)) {
    return "summary";
  }

  if (/(^|\b)(thesis|argument|claim|position)(\b|$)/.test(lowered)) {
    return "thesis-support";
  }

  return "direct-answer";
}

function buildAcademicSystemPrompt(mode) {
  const byMode = {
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
    ...(byMode[mode] ?? byMode.graduate),
  ].join("\n");
}

function buildAdaptiveAnswerContract({ mode, researchTask, template }) {
  const templateRules = {
    "citation-only": "Provide only the requested citation material and no extra argument.",
    "comparative-analysis":
      "Answer in two or three coherent paragraphs. State the shared problem first, then distinguish meaningful differences and why they matter.",
    "direct-answer":
      "Lead with the answer in the first sentence. Use one or two well-shaped paragraphs of natural academic prose.",
    "literary-analysis":
      "Open with a direct thesis. Develop the answer through two to four close-reading paragraphs and interpret quotations immediately.",
    "literature-review":
      "Map the conversation by debate, theme, or method rather than source-by-source summary.",
    methodology:
      "Name the recommended method early, justify it from the available sources, and state its limits.",
    summary: "Use direct prose with no forced headings. Compress faithfully and avoid evaluative filler.",
    "thesis-support":
      "Offer a bounded thesis direction, the evidence that could sustain it, and the most important limitation.",
  };

  const taskRules = {
    "general-analysis": "Stay with direct scholarly analysis.",
    "literature-review": "Organize the answer as a literature review anchored in the evidence packet.",
    methodology: "Recommend only methods that the evidence packet can actually support.",
    "proposal-draft": "Keep the proposal provisional and evidence-bound.",
    "research-gaps": "Separate what the current library covers from what it still leaves unresolved.",
    "thesis-topics": "Offer multiple defensible directions rather than one inflated claim.",
    "viva-prep": "Frame the answer around likely examiner pressure points and defensible responses.",
  };

  return [
    `Active mode: ${String(mode).toUpperCase()}.`,
    templateRules[template] ?? templateRules["direct-answer"],
    taskRules[researchTask] ?? taskRules["general-analysis"],
    "Do not sound like a study guide, support bot, or product assistant.",
    "If clean prose can carry the answer, do not manufacture headings or lists.",
    "Do not append a bibliography or a Sources heading; source cards are rendered separately.",
  ].join("\n");
}

function formatEvidencePacket(hits, citations) {
  const sourceLines = hits.slice(0, 6).map((hit, index) => {
    const author = normalizeText(hit.author) || "Unknown";
    const reason = cleanRelevanceNote(hit.relevanceNote) ?? "directly relevant evidence";

    return [
      `Source ${index + 1}: ${normalizeText(hit.documentTitle)}`,
      `Author: ${author}`,
      `Domain: ${normalizeText(hit.academicDomain) || "other"}`,
      `Role: ${normalizeText(hit.sourceRole) || "reference"}`,
      `Locator: ${locatorLabel(hit)}`,
      `Why it matters: ${reason}.`,
      `Excerpt: ${normalizeText(hit.excerpt)}`,
    ].join("\n");
  });

  const quoteLines = citations.slice(0, 12).map((citation, index) => {
    return [
      `[Q${index + 1}] ${citation.documentTitle}`,
      `Locator: ${citation.locator}`,
      `Quote: "${tightenQuote(citation.quote, 32)}"`,
    ].join("\n");
  });

  return [
    "Evidence packet:",
    ...(sourceLines.length ? sourceLines : ["No retrieval evidence stored for this example."]),
    "",
    "Verified quotation bank:",
    ...(quoteLines.length ? quoteLines : ["No verified quotations are available for direct quotation."]),
  ].join("\n");
}

function renderUserTrainingPrompt({
  mode,
  question,
  researchTask,
  retrievalHits,
  template,
  citations,
}) {
  return [
    `Question: ${question}`,
    "",
    buildAdaptiveAnswerContract({
      mode,
      researchTask,
      template,
    }),
    "",
    formatEvidencePacket(retrievalHits, citations),
    "",
    "Rules:",
    "- Stay inside the evidence packet.",
    "- If a point is not supported, leave it out or mark it as uncertain.",
    "- Use direct quotation only from the verified quotation bank.",
    "- Keep the answer natural and scholarly.",
  ].join("\n");
}

function isInsufficientAnswer(content) {
  const lowered = content.toLowerCase();

  return (
    lowered.includes("does not yet provide enough directly relevant evidence") ||
    lowered.includes("cannot offer a reliable") ||
    lowered.includes("cannot answer reliably from the current library")
  );
}

function normalizeMode(value) {
  return value === "undergraduate" || value === "phd" ? value : "graduate";
}

function makeChunkedLookup(records, field) {
  const map = new Map();

  for (const row of records ?? []) {
    map.set(String(row[field]), row);
  }

  return map;
}

async function resolveWorkspace(admin, slug) {
  const workspace = await admin.database
    .from("workspaces")
    .select("id, slug, name")
    .eq("slug", slug)
    .maybeSingle();

  if (!workspace.error && workspace.data?.id) {
    return workspace.data;
  }

  const fallback = await admin.database
    .from("workspaces")
    .select("id, slug, name")
    .eq("name", "ScholarVerse Core Corpus")
    .maybeSingle();

  if (fallback.error || !fallback.data?.id) {
    throw new Error(`Workspace "${slug}" was not found.`);
  }

  return fallback.data;
}

async function selectChunked(admin, table, columns, values, field, chunkSize = 200) {
  const output = [];

  for (const chunk of chunkArray(values, chunkSize)) {
    if (!chunk.length) {
      continue;
    }

    const response = await admin.database
      .from(table)
      .select(columns)
      .in(field, chunk);

    if (response.error) {
      throw new Error(`ScholarVerse could not load ${table}: ${response.error.message}`);
    }

    output.push(...(response.data ?? []));
  }

  return output;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const projectConfig = loadProjectConfig();
  const admin = createAdminClient(projectConfig);
  const workspace = await resolveWorkspace(admin, args.workspaceSlug);

  const conversationsResponse = await admin.database
    .from("conversations")
    .select("citation_style, id, mode")
    .eq("workspace_id", workspace.id)
    .order("updated_at", { ascending: false });

  if (conversationsResponse.error) {
    fail(`ScholarVerse could not load conversations: ${conversationsResponse.error.message}`);
  }

  const conversations = conversationsResponse.data ?? [];
  const conversationIds = conversations.map((row) => String(row.id));

  if (!conversationIds.length) {
    fail(`No conversations found in workspace "${args.workspaceSlug}".`);
  }

  const conversationById = makeChunkedLookup(conversations, "id");
  const messageRows = await selectChunked(
    admin,
    "messages",
    "content, conversation_id, created_at, id, model_name, retrieval_context, role",
    conversationIds,
    "conversation_id",
  );
  const orderedMessages = messageRows
    .map((row) => ({
      content: String(row.content ?? ""),
      conversationId: String(row.conversation_id),
      createdAt: String(row.created_at),
      id: String(row.id),
      modelName: row.model_name ? String(row.model_name) : null,
      retrievalContext: Array.isArray(row.retrieval_context) ? row.retrieval_context : [],
      role: String(row.role),
    }))
    .sort((a, b) =>
      a.conversationId === b.conversationId
        ? a.createdAt.localeCompare(b.createdAt)
        : a.conversationId.localeCompare(b.conversationId),
    );

  const assistantMessageIds = orderedMessages
    .filter((message) => message.role === "assistant")
    .map((message) => message.id);
  const citationRows = await selectChunked(
    admin,
    "message_citations",
    "chunk_id, confidence, locator, message_id, page_end, page_start, quote, style_map",
    assistantMessageIds,
    "message_id",
  );
  const chunkIds = uniqueStrings(citationRows.map((row) => String(row.chunk_id)));
  const chunkRows = await selectChunked(
    admin,
    "document_chunks",
    "document_id, id",
    chunkIds,
    "id",
  );
  const chunkById = makeChunkedLookup(chunkRows, "id");
  const documentIds = uniqueStrings(chunkRows.map((row) => String(row.document_id)));
  const documentRows = await selectChunked(
    admin,
    "documents",
    "academic_domain, author, id, publication_year, source_role, title",
    documentIds,
    "id",
  );
  const documentById = makeChunkedLookup(documentRows, "id");
  const retrievalEventRows = await selectChunked(
    admin,
    "retrieval_events",
    "abstained, alignment_score, answerability_status, entity_overlap, message_id, query_domain",
    assistantMessageIds,
    "message_id",
  );
  const retrievalByMessageId = makeChunkedLookup(retrievalEventRows, "message_id");
  const citationsByMessage = new Map();

  for (const row of citationRows) {
    const messageId = String(row.message_id);
    const chunk = chunkById.get(String(row.chunk_id));
    const document = chunk ? documentById.get(String(chunk.document_id)) : null;

    if (!chunk || !document) {
      continue;
    }

    const citations = citationsByMessage.get(messageId) ?? [];
    citations.push({
      confidence: Number(row.confidence ?? 1),
      documentId: String(document.id),
      documentTitle: normalizeText(document.title),
      locator: normalizeText(row.locator),
      pageEnd: Number(row.page_end ?? 0),
      pageStart: Number(row.page_start ?? 0),
      quote: normalizeText(row.quote),
      sourceRole: normalizeText(document.source_role) || "reference",
      styleMap:
        row.style_map && typeof row.style_map === "object" && !Array.isArray(row.style_map)
          ? row.style_map
          : {},
      year: Number(document.publication_year ?? 0),
    });
    citationsByMessage.set(messageId, citations);
  }

  const lines = [];
  const stats = {
    exported: 0,
    skippedNoCitations: 0,
    skippedNoPromptPair: 0,
    skippedShortAnswer: 0,
    skippedInsufficient: 0,
    skippedNoRetrievalContext: 0,
  };

  for (let index = 0; index < orderedMessages.length; index += 1) {
    const message = orderedMessages[index];

    if (message.role !== "assistant") {
      continue;
    }

    const previous = orderedMessages[index - 1];

    if (!previous || previous.conversationId !== message.conversationId || previous.role !== "user") {
      stats.skippedNoPromptPair += 1;
      continue;
    }

    const citations = citationsByMessage.get(message.id) ?? [];

    if (citations.length < args.minCitations) {
      stats.skippedNoCitations += 1;
      continue;
    }

    const answer = normalizeText(message.content);

    if (answer.length < args.minAssistantChars) {
      stats.skippedShortAnswer += 1;
      continue;
    }

    const retrievalEvent = retrievalByMessageId.get(message.id) ?? null;

    if (!args.includeInsufficient && (retrievalEvent?.abstained || isInsufficientAnswer(answer))) {
      stats.skippedInsufficient += 1;
      continue;
    }

    const retrievalHits = Array.isArray(message.retrievalContext)
      ? message.retrievalContext
          .filter((hit) => hit && typeof hit === "object")
          .slice(0, 8)
          .map((hit) => ({
            academicDomain: normalizeText(hit.academicDomain) || normalizeText(retrievalEvent?.query_domain) || "other",
            author: normalizeText(hit.author),
            documentId: normalizeText(hit.documentId),
            documentTitle: normalizeText(hit.documentTitle),
            excerpt: normalizeText(hit.excerpt),
            pageEnd: Number(hit.pageEnd ?? 0),
            pageStart: Number(hit.pageStart ?? 0),
            relevanceNote: cleanRelevanceNote(hit.relevanceNote),
            score: Number(hit.score ?? 0),
            sectionLabel: normalizeText(hit.sectionLabel),
            sourceRole: normalizeText(hit.sourceRole) || "reference",
          }))
      : [];

    if (!retrievalHits.length) {
      stats.skippedNoRetrievalContext += 1;
      continue;
    }

    const conversation = conversationById.get(message.conversationId);
    const mode = normalizeMode(conversation?.mode);
    const question = normalizeText(previous.content);
    const queryDomain =
      normalizeText(retrievalEvent?.query_domain) ||
      normalizeText(retrievalHits[0]?.academicDomain) ||
      "other";
    const researchTask = inferResearchTask(question);
    const template = inferAnswerTemplate(question, retrievalHits, queryDomain);
    const userPrompt = renderUserTrainingPrompt({
      citations,
      mode,
      question,
      researchTask,
      retrievalHits,
      template,
    });

    lines.push(
      JSON.stringify({
        messages: [
          {
            content: buildAcademicSystemPrompt(mode),
            role: "system",
          },
          {
            content: userPrompt,
            role: "user",
          },
          {
            content: answer,
            role: "assistant",
          },
        ],
        metadata: {
          answerabilityStatus: normalizeText(retrievalEvent?.answerability_status) || "unknown",
          assistantMessageId: message.id,
          citationCount: citations.length,
          citationStyle: normalizeText(conversation?.citation_style) || "MLA",
          conversationId: message.conversationId,
          createdAt: message.createdAt,
          entityOverlap: Number(retrievalEvent?.entity_overlap ?? 0),
          modelName: message.modelName,
          mode,
          queryDomain,
          researchTask,
          sourceTitles: uniqueStrings(citations.map((citation) => citation.documentTitle)),
          template,
          topAlignmentScore: Number(retrievalEvent?.alignment_score ?? 0),
          workspaceId: String(workspace.id),
          workspaceSlug: String(workspace.slug),
        },
      }),
    );
    stats.exported += 1;

    if (args.maxExamples && stats.exported >= args.maxExamples) {
      break;
    }
  }

  if (!lines.length) {
    fail(
      `No fine-tuning examples were exported. Stats: ${JSON.stringify(stats, null, 2)}`,
    );
  }

  mkdirSync(path.dirname(args.output), { recursive: true });
  writeFileSync(`${args.output}`, `${lines.join("\n")}\n`, "utf-8");
  writeFileSync(
    `${args.output}.stats.json`,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        output: args.output,
        stats,
        workspace: {
          id: workspace.id,
          name: workspace.name,
          slug: workspace.slug,
        },
      },
      null,
      2,
    ),
    "utf-8",
  );

  console.log(
    JSON.stringify(
      {
        output: args.output,
        stats,
        workspace: workspace.slug,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  fail(error instanceof Error ? error.message : "Dataset export failed.");
});
