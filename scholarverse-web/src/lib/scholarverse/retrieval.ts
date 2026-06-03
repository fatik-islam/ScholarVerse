import { createOpenAICompatibleEmbeddings } from "@/lib/ai/openai-compatible";
import { createAdminInsforgeClient } from "@/lib/insforge/server";
import { classifyAcademicQuery } from "@/lib/scholarverse/query-routing";
import type {
  AcademicDomain,
  CitationRecord,
  CitationStyle,
  GroundingReport,
  QueryRoute,
  QuoteBankEntry,
  ResearchMode,
  ResearchTaskId,
  RetrievalHit,
  StructuredSection,
  TrustState,
  SourceRole,
} from "@/lib/scholarverse/types";

type DocumentLookup = {
  academicDomain: AcademicDomain;
  academicSubdomain: string | null;
  author: string;
  canonicalAuthor: string | null;
  canonicalWork: string | null;
  citationMap: Record<CitationStyle, string>;
  discipline: string;
  entities: string[];
  focus: string[];
  id: string;
  keywords: string[];
  sourceRole: SourceRole;
  title: string;
  trustState: TrustState;
  year: number;
};

type CitationSeed = Omit<CitationRecord, "id"> & {
  chunkId: string;
};

type ChunkRow = {
  chapter_title: string | null;
  content: string;
  document_id: string;
  id: string;
  metadata: Record<string, unknown> | null;
  page_end: number;
  page_start: number;
  section_path: string[] | null;
  source_locator: string;
};

type EmbeddingRow = {
  chunk_id: string;
  embedding: number[] | string;
};

type Candidate = {
  alignmentScore: number;
  bm25Score: number;
  chunk: ChunkRow;
  coverageInjected?: boolean;
  document: DocumentLookup;
  domainMatchScore: number;
  entityConsistencyScore: number;
  hit: RetrievalHit;
  matchedEntities: string[];
  preRerankScore: number;
  rerankScore: number | null;
  sourceRoleScore: number;
  titleAuthorWorkScore: number;
  trustScore: number;
  vectorScore: number;
};

type RetrievalOptions = {
  maxHits?: number;
  question: string;
  researchTask?: ResearchTaskId;
  selectedDocumentIds: string[];
  workspaceId: string;
};

type RetrievalResult = {
  assessment: GroundingReport;
  citations: CitationSeed[];
  hits: RetrievalHit[];
  quoteBank: QuoteBankEntry[];
  route: QueryRoute;
};

const MAX_DOCUMENT_LOOKUP = 512;
const MAX_ROUTED_CHUNKS = 5000;
const ROUTED_CHUNK_PAGE_SIZE = 1000;
const LEXICAL_CANDIDATE_LIMIT = 40;
const VECTOR_CANDIDATE_LIMIT = 40;
const FINAL_CANDIDATE_LIMIT = 60;
const FINAL_HIT_LIMIT = 8;

const stopWords = new Set([
  "a",
  "about",
  "all",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "between",
  "by",
  "do",
  "does",
  "explain",
  "find",
  "for",
  "from",
  "give",
  "how",
  "include",
  "in",
  "into",
  "is",
  "it",
  "of",
  "on",
  "or",
  "the",
  "their",
  "them",
  "this",
  "to",
  "using",
  "what",
  "which",
  "with",
]);

function normalizeText(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}

function tokenize(input: string) {
  return normalizeText(input)
    .split(" ")
    .filter((token) => token.length > 2 && !stopWords.has(token));
}

function uniqueStrings(values: string[]) {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function clampScore(value: number) {
  return Math.max(0, Math.min(1, value));
}

function truncate(value: string, maxLength: number) {
  if (value.length <= maxLength) {
    return value;
  }

  return `${value.slice(0, maxLength - 1).trimEnd()}…`;
}

function parseVector(value: number[] | string) {
  if (Array.isArray(value)) {
    return value;
  }

  return value
    .replace(/^\[/, "")
    .replace(/\]$/, "")
    .split(",")
    .map((item) => Number(item.trim()))
    .filter((item) => Number.isFinite(item));
}

function cosineSimilarity(left: number[], right: number[]) {
  if (!left.length || left.length !== right.length) {
    return 0;
  }

  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;

  for (let index = 0; index < left.length; index += 1) {
    dot += left[index] * right[index];
    leftNorm += left[index] * left[index];
    rightNorm += right[index] * right[index];
  }

  if (!leftNorm || !rightNorm) {
    return 0;
  }

  return dot / (Math.sqrt(leftNorm) * Math.sqrt(rightNorm));
}

function asStringArray(value: unknown) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.filter((item): item is string => typeof item === "string");
}

function asObject(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }

  return value as Record<string, unknown>;
}

function normalizeDomain(value: unknown, fallback: AcademicDomain): AcademicDomain {
  const normalized = typeof value === "string" ? value.trim().toLowerCase() : "";

  switch (normalized) {
    case "legal":
    case "linguistics":
    case "literature":
    case "methodology":
    case "other":
    case "philosophy":
    case "scientific":
    case "social-science":
      return normalized;
    default:
      return fallback;
  }
}

function normalizeSourceRole(value: unknown, fallback: SourceRole): SourceRole {
  const normalized = typeof value === "string" ? value.trim().toLowerCase() : "";

  switch (normalized) {
    case "criticism":
    case "methodology":
    case "primary_text":
    case "reference":
      return normalized;
    default:
      return fallback;
  }
}

function inferDomainFromLegacyDocument(title: string, discipline: string, metadata: Record<string, unknown>) {
  const normalized = `${title} ${discipline} ${asStringArray(metadata.focus).join(" ")}`.toLowerCase();

  if (
    normalized.includes("linguistics") ||
    normalized.includes("grammar") ||
    normalized.includes("sociolinguistics") ||
    normalized.includes("language")
  ) {
    return "linguistics" as const;
  }

  if (
    normalized.includes("research design") ||
    normalized.includes("method") ||
    normalized.includes("qualitative") ||
    normalized.includes("quantitative")
  ) {
    return "methodology" as const;
  }

  if (
    normalized.includes("gender") ||
    normalized.includes("power") ||
    normalized.includes("society")
  ) {
    return "social-science" as const;
  }

  if (
    normalized.includes("macbeth") ||
    normalized.includes("shakespeare") ||
    normalized.includes("literature")
  ) {
    return "literature" as const;
  }

  return "other" as const;
}

function inferSourceRoleFromDocument(title: string, metadata: Record<string, unknown>) {
  const normalized = `${title} ${asStringArray(metadata.keywords).join(" ")}`.toLowerCase();

  if (normalized.includes("macbeth") || normalized.includes("play") || normalized.includes("shakespeare")) {
    return "primary_text" as const;
  }

  if (
    normalized.includes("criticism") ||
    normalized.includes("analysis") ||
    normalized.includes("review")
  ) {
    return "criticism" as const;
  }

  if (normalized.includes("method") || normalized.includes("research design")) {
    return "methodology" as const;
  }

  return "reference" as const;
}

function buildChunkCorpus(chunk: ChunkRow, document: DocumentLookup) {
  const chunkMetadata = asObject(chunk.metadata);

  return [
    document.title,
    document.author,
    document.canonicalAuthor ?? "",
    document.canonicalWork ?? "",
    document.academicDomain,
    document.academicSubdomain ?? "",
    document.focus.join(" "),
    document.entities.join(" "),
    document.keywords.join(" "),
    chunk.chapter_title ?? "",
    chunk.section_path?.join(" ") ?? "",
    asStringArray(chunkMetadata.entities).join(" "),
    asStringArray(chunkMetadata.keywords).join(" "),
    chunk.content,
  ]
    .join(" ")
    .toLowerCase();
}

function scoreLexicalMatch(question: string, chunk: ChunkRow, document: DocumentLookup) {
  const questionTokens = tokenize(question);
  const corpus = buildChunkCorpus(chunk, document);
  const chunkTokens = tokenize(corpus);
  const documentFrequency = new Map<string, number>();

  for (const token of chunkTokens) {
    documentFrequency.set(token, (documentFrequency.get(token) ?? 0) + 1);
  }

  let score = 0;

  for (const token of questionTokens) {
    const frequency = documentFrequency.get(token) ?? 0;

    if (!frequency) {
      continue;
    }

    const titleBoost = normalizeText(document.title).includes(token) ? 1.5 : 1;
    score += Math.log(1 + frequency) * titleBoost;
  }

  const normalizedQuestion = normalizeText(question);

  if (
    document.canonicalWork &&
    normalizedQuestion.includes(normalizeText(document.canonicalWork))
  ) {
    score += 2.2;
  }

  if (
    document.canonicalAuthor &&
    normalizedQuestion.includes(normalizeText(document.canonicalAuthor))
  ) {
    score += 1.5;
  }

  return clampScore(score / Math.max(4, questionTokens.length * 1.8));
}

function collectCandidateEntities(route: QueryRoute, document: DocumentLookup, chunk: ChunkRow) {
  const metadata = asObject(chunk.metadata);
  const chunkEntities = asStringArray(metadata.entities);

  return uniqueStrings([
    ...route.entities,
    ...route.workEntities,
    document.title,
    document.author,
    document.canonicalAuthor ?? "",
    document.canonicalWork ?? "",
    ...document.entities,
    ...chunkEntities,
  ]);
}

function computeMatchedEntities(route: QueryRoute, document: DocumentLookup, chunk: ChunkRow) {
  const normalizedCorpus = buildChunkCorpus(chunk, document);

  return collectCandidateEntities(route, document, chunk).filter((entity) => {
    const normalizedEntity = normalizeText(entity);
    return normalizedEntity.length > 2 && normalizedCorpus.includes(normalizedEntity);
  });
}

function normalizeWorkKey(value?: string | null) {
  return normalizeText(value ?? "").replace(/\b\d+(st|nd|rd|th)\b/g, "").trim();
}

function documentMatchesNamedWork(document: Pick<DocumentLookup, "canonicalWork" | "title">, work: string) {
  const left = normalizeWorkKey(document.canonicalWork ?? document.title);
  const right = normalizeWorkKey(work);

  return Boolean(left && right && (left.includes(right) || right.includes(left)));
}

function hitMatchesNamedWork(hit: Pick<RetrievalHit, "canonicalWork" | "documentTitle">, work: string) {
  return documentMatchesNamedWork(
    { canonicalWork: hit.canonicalWork ?? null, title: hit.documentTitle },
    work,
  );
}

function scoreEntityConsistency(route: QueryRoute, document: DocumentLookup, chunk: ChunkRow) {
  const matchedEntities = computeMatchedEntities(route, document, chunk);
  const normalizedCorpus = buildChunkCorpus(chunk, document);
  const primaryWork = route.workEntities[0];
  const canonicalAuthor = normalizeText(document.canonicalAuthor ?? document.author);
  const matchesNamedWork = route.workEntities.some((work) =>
    documentMatchesNamedWork(document, work),
  );
  const authorMatched = route.entities.some((entity) => {
    const normalizedEntity = normalizeText(entity);

    return Boolean(
      normalizedEntity.length > 3 &&
        canonicalAuthor &&
        (canonicalAuthor.includes(normalizedEntity) ||
          normalizedEntity.includes(canonicalAuthor)),
    );
  });
  const combinedEntityPool = uniqueStrings([...route.entities, ...route.workEntities]);

  if (
    primaryWork &&
    normalizedCorpus.includes(normalizeText(primaryWork)) &&
    document.canonicalAuthor &&
    normalizedCorpus.includes(normalizeText(document.canonicalAuthor))
  ) {
    return {
      matchedEntities,
      score: clampScore(0.82 + matchedEntities.length * 0.03),
    };
  }

  if (matchesNamedWork && authorMatched) {
    return {
      matchedEntities,
      score: clampScore(0.7 + matchedEntities.length * 0.025),
    };
  }

  if (
    route.workEntities.some((work) => normalizedCorpus.includes(normalizeText(work))) ||
    route.entities.some((entity) => normalizedCorpus.includes(normalizeText(entity)))
  ) {
    const denominator = Math.max(2, combinedEntityPool.length);
    return {
      matchedEntities,
      score: clampScore(matchedEntities.length / denominator),
    };
  }

  if (!combinedEntityPool.length) {
    const tokenCoverage = tokenize(route.entities.join(" ")).filter((token) =>
      normalizedCorpus.includes(token),
    ).length;
    return {
      matchedEntities,
      score: clampScore(tokenCoverage / 3),
    };
  }

  return {
    matchedEntities,
    score: clampScore(matchedEntities.length / Math.max(2, combinedEntityPool.length * 1.25)),
  };
}

function scoreDomainMatch(route: QueryRoute, document: DocumentLookup) {
  if (document.academicDomain === route.primaryDomain) {
    return 1;
  }

  if (route.candidateDomains.includes(document.academicDomain)) {
    return 0.66;
  }

  return 0;
}

function scoreTitleAuthorWorkMatch(question: string, route: QueryRoute, document: DocumentLookup) {
  const normalizedQuestion = normalizeText(question);
  const work = normalizeText(document.canonicalWork ?? document.title);
  const author = normalizeText(document.canonicalAuthor ?? document.author);

  let score = 0;

  if (work && normalizedQuestion.includes(work)) {
    score += 0.65;
  }

  if (author && normalizedQuestion.includes(author)) {
    score += 0.35;
  }

  if (
    route.primaryDomain === "literature" &&
    document.sourceRole === "primary_text" &&
    route.workEntities.length &&
    route.workEntities.some((entity) => normalizeText(work).includes(normalizeText(entity)))
  ) {
    score += 0.2;
  }

  return clampScore(score);
}

function scoreSourceRole(route: QueryRoute, document: DocumentLookup) {
  if (route.answerTemplate === "methodology") {
    if (document.sourceRole === "methodology") {
      return 1;
    }

    return document.sourceRole === "reference" ? 0.7 : 0.45;
  }

  if (route.primaryDomain === "literature") {
    if (document.sourceRole === "primary_text") {
      return 1;
    }

    if (document.sourceRole === "criticism") {
      return 0.88;
    }

    if (document.sourceRole === "reference") {
      return 0.45;
    }

    return 0.2;
  }

  if (document.sourceRole === "criticism" || document.sourceRole === "reference") {
    return 0.8;
  }

  return document.sourceRole === "methodology" ? 0.75 : 0.65;
}

function scoreTrust(document: DocumentLookup) {
  switch (document.trustState) {
    case "verified":
      return 1;
    case "reviewing":
      return 0.72;
    case "draft":
    default:
      return 0.45;
  }
}

function buildSectionLabel(chunk: ChunkRow) {
  const metadata = asObject(chunk.metadata);
  const actScene =
    typeof metadata.act_scene === "string" ? metadata.act_scene : null;

  return (
    actScene ??
    chunk.chapter_title ??
    chunk.section_path?.join(" / ") ??
    chunk.source_locator
  );
}

const frontMatterPhrases = [
  "acknowledg",
  "all rights reserved",
  "contents",
  "copyright",
  "fourth edition",
  "isbn",
  "oxford university press",
  "praise for the",
  "preface",
  "published by",
  "table of contents",
  "third edition",
];

const referenceListPhrases = [
  "bibliography",
  "further reading",
  "references",
  "selected readings",
  "works cited",
];

const noisyMatchedEntityTokens = new Set([
  "edition",
  "first",
  "fourth",
  "language",
  "learned",
  "learning",
  "second",
  "source",
  "study",
  "text",
  "theory",
  "third",
]);

export function candidateSupportsNamedWorkRoute(
  route: QueryRoute,
  document: Pick<DocumentLookup, "author" | "canonicalAuthor" | "canonicalWork" | "title">,
) {
  if (!route.workEntities.length) {
    return true;
  }

  if (
    route.primaryDomain === "literature" &&
    (route.answerTemplate === "literary-analysis" ||
      route.answerTemplate === "literature-review")
  ) {
    return true;
  }

  const matchesWork = route.workEntities.some((work) =>
    documentMatchesNamedWork(document, work),
  );

  if (matchesWork) {
    return true;
  }

  if (
    route.answerTemplate !== "comparative-analysis" &&
    route.answerTemplate !== "direct-answer" &&
    route.answerTemplate !== "summary" &&
    route.answerTemplate !== "citation-only"
  ) {
    return true;
  }

  const normalizedAuthor = normalizeText(document.canonicalAuthor ?? document.author);

  return route.entities.some((entity) => {
    const normalizedEntity = normalizeText(entity);

    return Boolean(
      normalizedEntity.length > 3 &&
        normalizedAuthor &&
        (normalizedAuthor.includes(normalizedEntity) ||
          normalizedEntity.includes(normalizedAuthor)),
    );
  });
}

function isLikelyFrontMatterChunk(chunk: ChunkRow, document: DocumentLookup) {
  const normalized = normalizeText(chunk.content);
  const chapterTitle = normalizeText(chunk.chapter_title ?? "");
  const sectionLabel = normalizeText(chunk.section_path?.join(" ") ?? "");
  const earlyPages = chunk.page_start <= 12;
  const phraseHits = frontMatterPhrases.filter((phrase) => normalized.includes(phrase)).length;
  const unlabeled = !chapterTitle && !sectionLabel;
  const titleHeavy =
    Boolean(document.title) &&
    normalized.startsWith(normalizeText(document.title).slice(0, 24));
  const looksLikeContents =
    normalized.includes("contents") ||
    normalized.includes("table of contents") ||
    /chapter\s+\d+/.test(normalized);
  const looksLikePublicationInfo =
    normalized.includes("published by") ||
    normalized.includes("copyright") ||
    normalized.includes("isbn");

  if (!earlyPages) {
    return false;
  }

  if (phraseHits >= 2) {
    return true;
  }

  if (looksLikeContents || looksLikePublicationInfo) {
    return true;
  }

  if (document.sourceRole === "reference" && unlabeled && titleHeavy) {
    return true;
  }

  return false;
}

function scoreFrontMatterPenalty(chunk: ChunkRow, document: DocumentLookup) {
  if (!isLikelyFrontMatterChunk(chunk, document)) {
    return 0;
  }

  return document.sourceRole === "reference" ? 0.28 : 0.18;
}

function isLikelyReferenceListText(
  text: string,
  metadata?: Record<string, unknown> | null,
) {
  const normalized = normalizeText(text);

  if (!normalized) {
    return false;
  }

  const sectionKind =
    metadata && typeof metadata.section_kind === "string" ? metadata.section_kind : null;

  if (sectionKind === "reference") {
    return true;
  }

  if (referenceListPhrases.some((phrase) => normalized.includes(phrase))) {
    return true;
  }

  const yearCount = (text.match(/\((?:19|20)\d{2}[a-z]?\)/g) ?? []).length;
  const authorLeadCount = (
    text.match(/\b[A-Z][A-Za-z'`.-]+,\s(?:[A-Z]\.\s*){1,4}/g) ?? []
  ).length;
  const bibliographyLineCount = text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line) =>
      /^(?:[A-Z][A-Za-z'`.-]+,\s(?:[A-Z]\.\s*){1,4}|\(?\d{4}[a-z]?\)?)/.test(line),
    ).length;

  return (
    bibliographyLineCount >= 2 ||
    (yearCount >= 2 && authorLeadCount >= 2) ||
    (yearCount >= 4 && normalized.includes("press"))
  );
}

function scoreReferenceListPenalty(chunk: ChunkRow, document: DocumentLookup) {
  if (!isLikelyReferenceListText(chunk.content, chunk.metadata)) {
    return 0;
  }

  return document.sourceRole === "reference" ? 0.42 : 0.24;
}

function cleanMatchedEntityLabels(values: string[]) {
  return uniqueStrings(values)
    .filter((value) => {
      const trimmed = value.trim();
      const normalized = normalizeText(trimmed);

      if (!trimmed || normalized.length < 4) {
        return false;
      }

      if (noisyMatchedEntityTokens.has(normalized)) {
        return false;
      }

      if (trimmed.includes(" ")) {
        return true;
      }

      return /[A-Z]/.test(trimmed);
    })
    .slice(0, 2);
}

function generateSourceRelevanceNote(route: QueryRoute, hit: RetrievalHit) {
  const matchedEntityText = cleanMatchedEntityLabels(hit.matchedEntities ?? []).join(", ");

  if (route.answerTemplate === "comparative-analysis") {
    const workLabel = hit.canonicalWork ?? hit.documentTitle;
    return `Relevant because it directly addresses ${workLabel} within the comparison.`;
  }

  if (route.primaryDomain === "literature" && route.workEntities.length) {
    return `Relevant because it provides direct textual evidence from ${route.workEntities[0]}${matchedEntityText ? ` and stays close to ${matchedEntityText}` : ""}.`;
  }

  if (
    route.workEntities.length === 1 &&
    hitMatchesNamedWork(hit, route.workEntities[0])
  ) {
    return `Relevant because it directly addresses ${route.workEntities[0]}.`;
  }

  if (matchedEntityText) {
    return `Relevant because it directly engages ${matchedEntityText}.`;
  }

  return "Relevant because it contributes direct evidence to the question.";
}

async function createQueryEmbedding(question: string) {
  const baseUrl = process.env.SELF_HOSTED_AI_BASE_URL;

  if (!baseUrl) {
    return null;
  }

  const [embedding] = await createOpenAICompatibleEmbeddings({
    apiKey: process.env.SELF_HOSTED_AI_API_KEY,
    baseUrl,
    input: question,
    model: process.env.SELF_HOSTED_EMBEDDING_MODEL ?? "BAAI/bge-m3",
  });

  return embedding ?? null;
}

async function loadDocumentLookup(workspaceId: string, selectedDocumentIds: string[]) {
  const admin = createAdminInsforgeClient();
  let query = admin.database
    .from("documents")
    .select(
      "academic_domain, academic_subdomain, author, canonical_author, canonical_work, discipline, id, metadata, publication_year, source_role, title, trust_status",
    )
    .eq("workspace_id", workspaceId)
    .eq("ingestion_status", "ready");

  if (selectedDocumentIds.length) {
    query = query.in("id", selectedDocumentIds);
  }

  const response = await query
    .order("created_at", { ascending: false })
    .limit(MAX_DOCUMENT_LOOKUP);

  if (response.error) {
    throw new Error("ScholarVerse could not load indexed documents.");
  }

  return new Map(
    (response.data ?? []).map((row) => {
      const metadata = asObject(row.metadata);
      const focus = asStringArray(metadata.focus);
      const academicDomain = normalizeDomain(
        row.academic_domain,
        inferDomainFromLegacyDocument(row.title, row.discipline, metadata),
      );

      return [
        row.id,
        {
          academicDomain,
          academicSubdomain:
            typeof row.academic_subdomain === "string"
              ? row.academic_subdomain
              : typeof metadata.academic_subdomain === "string"
                ? metadata.academic_subdomain
                : null,
          author: row.author,
          canonicalAuthor:
            typeof row.canonical_author === "string"
              ? row.canonical_author
              : typeof metadata.canonical_author === "string"
                ? metadata.canonical_author
                : row.author,
          canonicalWork:
            typeof row.canonical_work === "string"
              ? row.canonical_work
              : typeof metadata.canonical_work === "string"
                ? metadata.canonical_work
                : row.title,
          citationMap: {
            APA:
              typeof metadata.apa_citation === "string"
                ? metadata.apa_citation
                : `${row.author} (${row.publication_year ?? "n.d."}). ${row.title}. Uploaded research source.`,
            Chicago:
              typeof metadata.chicago_citation === "string"
                ? metadata.chicago_citation
                : `${row.author}, ${row.title}, uploaded research source.`,
            MLA:
              typeof metadata.mla_citation === "string"
                ? metadata.mla_citation
                : `${row.author}. ${row.title}. Uploaded research source.`,
          },
          discipline: row.discipline,
          entities: uniqueStrings([
            ...asStringArray(metadata.entities),
            row.author,
            row.title,
          ]),
          focus: focus.length ? focus : [row.discipline],
          id: row.id,
          keywords: uniqueStrings(asStringArray(metadata.keywords)),
          sourceRole: normalizeSourceRole(
            row.source_role,
            inferSourceRoleFromDocument(row.title, metadata),
          ),
          title: row.title,
          trustState:
            row.trust_status === "verified"
              ? "verified"
              : row.trust_status === "draft"
                ? "draft"
                : "reviewing",
          year: row.publication_year ?? 0,
        } satisfies DocumentLookup,
      ];
    }),
  );
}

async function loadChunksForDocuments(workspaceId: string, documentIds: string[]) {
  const admin = createAdminInsforgeClient();
  const rows: ChunkRow[] = [];
  let offset = 0;

  while (rows.length < MAX_ROUTED_CHUNKS) {
    const response = await admin.database
      .from("document_chunks")
      .select(
        "chapter_title, content, document_id, id, metadata, page_end, page_start, section_path, source_locator",
      )
      .eq("workspace_id", workspaceId)
      .in("document_id", documentIds)
      .order("document_id", { ascending: true })
      .order("chunk_index", { ascending: true })
      .range(offset, offset + ROUTED_CHUNK_PAGE_SIZE - 1);

    if (response.error) {
      throw new Error("ScholarVerse could not load indexed chunks.");
    }

    const batch = (response.data ?? []) as ChunkRow[];

    rows.push(...batch);

    if (batch.length < ROUTED_CHUNK_PAGE_SIZE) {
      break;
    }

    offset += ROUTED_CHUNK_PAGE_SIZE;
  }

  return rows.slice(0, MAX_ROUTED_CHUNKS);
}

async function loadVectorScores(chunkIds: string[], queryEmbedding: number[] | null) {
  if (!chunkIds.length || !queryEmbedding?.length) {
    return new Map<string, number>();
  }

  const admin = createAdminInsforgeClient();
  const response = await admin.database
    .from("chunk_embeddings")
    .select("chunk_id, embedding")
    .eq(
      "embedding_model",
      process.env.SELF_HOSTED_EMBEDDING_MODEL ?? "BAAI/bge-m3",
    )
    .in("chunk_id", chunkIds);

  if (response.error) {
    return new Map<string, number>();
  }

  return new Map(
    ((response.data ?? []) as EmbeddingRow[]).map((row) => [
      row.chunk_id,
      clampScore((cosineSimilarity(queryEmbedding, parseVector(row.embedding)) + 1) / 2),
    ]),
  );
}

async function tryRemoteRerank(question: string, candidates: Candidate[]) {
  const baseUrl = process.env.SELF_HOSTED_RERANKER_BASE_URL?.replace(/\/$/, "");

  if (!baseUrl || !candidates.length) {
    return null;
  }

  try {
    const response = await fetch(`${baseUrl}/rerank`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        documents: candidates.map((candidate) => ({
          id: candidate.chunk.id,
          text: candidate.chunk.content,
          title: candidate.document.title,
        })),
        model: process.env.SELF_HOSTED_RERANKER_MODEL ?? "cross-encoder",
        query: question,
      }),
      cache: "no-store",
    });

    if (!response.ok) {
      return null;
    }

    const payload = (await response.json()) as
      | {
          data?: Array<{ index: number; relevance_score?: number; score?: number }>;
          results?: Array<{ index: number; relevance_score?: number; score?: number }>;
        }
      | undefined;

    const results: Array<{ index: number; relevance_score?: number; score?: number }> =
      payload?.results ?? payload?.data ?? [];

    return new Map(
      results
        .map((result) => {
          const candidate = candidates[result.index];

          if (!candidate) {
            return null;
          }

          return [
            candidate.chunk.id,
            clampScore(result.score ?? result.relevance_score ?? 0),
          ] as const;
        })
        .filter((entry): entry is readonly [string, number] => entry !== null),
    );
  } catch {
    return null;
  }
}

function buildCandidate(
  question: string,
  route: QueryRoute,
  chunk: ChunkRow,
  document: DocumentLookup,
  vectorScore: number,
) {
  const bm25Score = scoreLexicalMatch(question, chunk, document);
  const { matchedEntities, score: entityConsistencyScore } = scoreEntityConsistency(
    route,
    document,
    chunk,
  );
  const domainMatchScore = scoreDomainMatch(route, document);
  const titleAuthorWorkScore = scoreTitleAuthorWorkMatch(question, route, document);
  const sourceRoleScore = scoreSourceRole(route, document);
  const trustScore = scoreTrust(document);
  const frontMatterPenalty = scoreFrontMatterPenalty(chunk, document);
  const referenceListPenalty = scoreReferenceListPenalty(chunk, document);
  let preRerankScore =
    bm25Score * 0.3 +
    vectorScore * 0.25 +
    entityConsistencyScore * 0.2 +
    domainMatchScore * 0.2 +
    titleAuthorWorkScore * 0.1 +
    trustScore * 0.05;

  if (!route.candidateDomains.includes(document.academicDomain)) {
    preRerankScore -= 0.35;
  }

  if (!titleAuthorWorkScore) {
    preRerankScore -= 0.25;
  }

  if (
    route.answerTemplate === "literary-analysis" &&
    (document.sourceRole === "methodology" || document.sourceRole === "reference")
  ) {
    preRerankScore -= 0.15;
  }

  preRerankScore -= frontMatterPenalty;
  preRerankScore -= referenceListPenalty;

  const alignmentScore = clampScore(preRerankScore);
  const sectionLabel = buildSectionLabel(chunk);

  const hit: RetrievalHit = {
    academicDomain: document.academicDomain,
    alignmentScore,
    author: document.author,
    bm25Score,
    canonicalAuthor: document.canonicalAuthor,
    canonicalWork: document.canonicalWork,
    chunkId: chunk.id,
    documentId: chunk.document_id,
    documentTitle: document.title,
    domainMatchScore,
    entityConsistencyScore,
    excerpt: truncate(chunk.content, 640),
    matchedEntities,
    pageEnd: chunk.page_end,
    pageStart: chunk.page_start,
    relevanceNote: "",
    score: alignmentScore,
    sectionLabel,
    sourceRole: document.sourceRole,
    titleAuthorWorkScore,
    trustScore,
    trustState: document.trustState,
    vectorScore,
  };

  hit.relevanceNote = generateSourceRelevanceNote(route, hit);

  return {
    alignmentScore,
    bm25Score,
    chunk,
    document,
    domainMatchScore,
    entityConsistencyScore,
    hit,
    matchedEntities,
    preRerankScore,
    rerankScore: null,
    sourceRoleScore,
    titleAuthorWorkScore,
    trustScore,
    vectorScore,
  } satisfies Candidate;
}

function selectCandidates(route: QueryRoute, candidates: Candidate[]) {
  const lexical = [...candidates]
    .sort((left, right) => right.bm25Score - left.bm25Score)
    .slice(0, LEXICAL_CANDIDATE_LIMIT);
  const vector = [...candidates]
    .sort((left, right) => right.vectorScore - left.vectorScore)
    .slice(0, VECTOR_CANDIDATE_LIMIT);
  const merged = new Map<string, Candidate>();

  for (const candidate of [...lexical, ...vector]) {
    if (!merged.has(candidate.chunk.id)) {
      merged.set(candidate.chunk.id, candidate);
    }
  }

  const forcedNamedWorkCandidates: Candidate[] = [];

  if (route.answerTemplate === "comparative-analysis" && route.workEntities.length >= 2) {
    for (const work of route.workEntities) {
      const strongestMatch = [...candidates]
        .filter((candidate) => documentMatchesNamedWork(candidate.document, work))
        .sort((left, right) => right.preRerankScore - left.preRerankScore)[0];

      if (strongestMatch) {
        forcedNamedWorkCandidates.push(strongestMatch);
        if (!merged.has(strongestMatch.chunk.id)) {
          merged.set(strongestMatch.chunk.id, strongestMatch);
        }
      }
    }
  }

  const prioritized = [
    ...new Map(forcedNamedWorkCandidates.map((candidate) => [candidate.chunk.id, candidate])).values(),
    ...[...merged.values()].filter(
      (candidate) => !forcedNamedWorkCandidates.some((forced) => forced.chunk.id === candidate.chunk.id),
    ),
  ];

  return prioritized.slice(0, FINAL_CANDIDATE_LIMIT);
}

function finalizeCandidateScore(
  route: QueryRoute,
  candidate: Candidate,
  rerankerUsed: boolean,
  rerankScores: Map<string, number> | null,
  options?: {
    preserveNamedWorkCoverage?: boolean;
  },
) {
  const rerankScore = rerankScores?.get(candidate.chunk.id) ?? null;
  const weightedScore = rerankerUsed
    ? rerankScore !== null
      ? rerankScore * 0.45 +
        candidate.entityConsistencyScore * 0.2 +
        candidate.domainMatchScore * 0.15 +
        candidate.bm25Score * 0.1 +
        candidate.vectorScore * 0.1
      : candidate.preRerankScore
    : candidate.bm25Score * 0.3 +
      candidate.vectorScore * 0.25 +
      candidate.entityConsistencyScore * 0.2 +
      candidate.domainMatchScore * 0.2 +
      candidate.titleAuthorWorkScore * 0.1 +
      candidate.trustScore * 0.05;

  const adjustedScore = clampScore(
    weightedScore -
      scoreFrontMatterPenalty(candidate.chunk, candidate.document) -
      scoreReferenceListPenalty(candidate.chunk, candidate.document),
  );
  const preserveNamedWorkCoverage = Boolean(options?.preserveNamedWorkCoverage);
  const entityConsistencyScore =
    preserveNamedWorkCoverage &&
    route.answerTemplate === "comparative-analysis" &&
    route.workEntities.some((work) => documentMatchesNamedWork(candidate.document, work))
      ? Math.max(candidate.entityConsistencyScore, 0.32)
      : candidate.entityConsistencyScore;
  const matchedEntities =
    preserveNamedWorkCoverage && !candidate.matchedEntities.length
      ? uniqueStrings([
          candidate.document.canonicalWork ?? candidate.document.title,
          candidate.document.canonicalAuthor ?? candidate.document.author,
        ]).slice(0, 2)
      : candidate.matchedEntities;

  return {
    ...candidate,
    coverageInjected: candidate.coverageInjected ?? preserveNamedWorkCoverage,
    entityConsistencyScore,
    hit: {
      ...candidate.hit,
      alignmentScore: adjustedScore,
      entityConsistencyScore,
      matchedEntities,
      relevanceNote: generateSourceRelevanceNote(route, {
        ...candidate.hit,
        alignmentScore: adjustedScore,
        entityConsistencyScore,
        matchedEntities,
        score: adjustedScore,
      }),
      score: adjustedScore,
    },
    matchedEntities,
    rerankScore,
  } satisfies Candidate;
}

function finalizeRanking(
  route: QueryRoute,
  candidates: Candidate[],
  rerankScores: Map<string, number> | null,
) {
  const rerankerUsed = Boolean(rerankScores?.size);

  return candidates
    .map((candidate) => finalizeCandidateScore(route, candidate, rerankerUsed, rerankScores))
    .filter((candidate) => candidateSupportsNamedWorkRoute(route, candidate.document))
    .filter((candidate) => candidate.entityConsistencyScore >= 0.25)
    .filter((candidate) => route.candidateDomains.includes(candidate.document.academicDomain))
    .sort(
      (left, right) =>
        (right.hit.alignmentScore ?? right.hit.score) -
        (left.hit.alignmentScore ?? left.hit.score),
    );
}

function rebalanceComparativeHits(route: QueryRoute, candidates: Candidate[]) {
  if (route.answerTemplate !== "comparative-analysis" || route.workEntities.length < 2) {
    return candidates;
  }

  const selected = new Map<string, Candidate>();

  for (const work of route.workEntities) {
    const match = candidates.find((candidate) =>
      documentMatchesNamedWork(candidate.document, work),
    );

    if (match) {
      selected.set(match.chunk.id, match);
    }
  }

  if (!selected.size) {
    return candidates;
  }

  return [
    ...selected.values(),
    ...candidates.filter((candidate) => !selected.has(candidate.chunk.id)),
  ];
}

function ensureComparativeNamedWorkCoverage(
  route: QueryRoute,
  rankedCandidates: Candidate[],
  allCandidates: Candidate[],
  rerankScores: Map<string, number> | null,
) {
  if (route.answerTemplate !== "comparative-analysis" || route.workEntities.length < 2) {
    return rankedCandidates;
  }

  const rerankerUsed = Boolean(rerankScores?.size);
  const selected = new Map(rankedCandidates.map((candidate) => [candidate.chunk.id, candidate]));
  const injected: Candidate[] = [];

  for (const work of route.workEntities) {
    const alreadyPresent = rankedCandidates.some((candidate) =>
      documentMatchesNamedWork(candidate.document, work),
    );

    if (alreadyPresent) {
      continue;
    }

    const fallback = [...allCandidates]
      .filter((candidate) => documentMatchesNamedWork(candidate.document, work))
      .sort((left, right) => {
        const titleDelta = right.titleAuthorWorkScore - left.titleAuthorWorkScore;

        if (titleDelta !== 0) {
          return titleDelta;
        }

        return right.preRerankScore - left.preRerankScore;
      })[0];

    if (!fallback || selected.has(fallback.chunk.id)) {
      continue;
    }

    const finalized = finalizeCandidateScore(route, fallback, rerankerUsed, rerankScores, {
      preserveNamedWorkCoverage: true,
    });

    selected.set(finalized.chunk.id, finalized);
    injected.push(finalized);
  }

  if (!injected.length) {
    return rankedCandidates;
  }

  return rebalanceComparativeHits(
    route,
    [...new Map([...injected, ...rankedCandidates].map((candidate) => [candidate.chunk.id, candidate])).values()],
  );
}

function buildCitationSeed(hit: RetrievalHit, document: DocumentLookup): CitationSeed {
  return {
    author: document.author,
    chunkId: hit.chunkId,
    documentId: hit.documentId,
    locator:
      hit.sectionLabel.startsWith("Act ")
        ? hit.sectionLabel
        : `pp. ${hit.pageStart}-${hit.pageEnd}`,
    matchedSnippet: hit.excerpt,
    pageEnd: hit.pageEnd,
    pageStart: hit.pageStart,
    quote: truncate(hit.excerpt, 280),
    relevanceNote: hit.relevanceNote,
    sourceTitle: hit.documentTitle,
    styleMap: document.citationMap,
    trustState: document.trustState,
    year: document.year,
  };
}

function buildQuoteCandidates(text: string) {
  const sanitized = text.replace(/\r/g, "").trim();

  if (!sanitized) {
    return [];
  }

  if (isLikelyReferenceListText(sanitized)) {
    return [];
  }

  const segments = uniqueStrings([
    ...sanitized
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length >= 18 && line.length <= 220),
    ...sanitized
      .split(/(?<=[.!?])\s+/)
      .map((segment) => segment.trim())
      .filter((segment) => segment.length >= 18 && segment.length <= 220),
  ]);

  return segments.slice(0, 6);
}

export function buildQuoteBank(hits: RetrievalHit[]) {
  const entries: QuoteBankEntry[] = [];

  for (const hit of hits) {
    const quotes = buildQuoteCandidates(hit.excerpt);

    for (const quote of quotes) {
      entries.push({
        chunkId: hit.chunkId,
        documentId: hit.documentId,
        documentTitle: hit.documentTitle,
        locator:
          hit.sectionLabel.startsWith("Act ")
            ? hit.sectionLabel
            : `pp. ${hit.pageStart}-${hit.pageEnd}`,
        pageEnd: hit.pageEnd,
        pageStart: hit.pageStart,
        quote,
        relevanceNote: hit.relevanceNote ?? "Directly relevant to the answer.",
      });
    }
  }

  const seen = new Set<string>();

  return entries.filter((entry) => {
    const key = normalizeText(entry.quote);

    if (!key || seen.has(key)) {
      return false;
    }

    seen.add(key);
    return true;
  });
}

function buildAssessmentReason(route: QueryRoute, hits: RetrievalHit[], availableQuoteCount: number) {
  if (!hits.length) {
    if (route.primaryDomain === "literature" && route.workEntities.length) {
      return `I cannot offer a reliable literary analysis yet because the current library does not contain enough directly relevant material on ${route.workEntities[0]}.`;
    }

    return "I cannot answer reliably from the current library because it does not contain enough directly relevant evidence for this question.";
  }

  if (route.answerTemplate === "literary-analysis" && availableQuoteCount < 3) {
    return "The current library contains some relevant material, but not enough verified textual evidence to support a careful literary analysis with multiple quotations.";
  }

  return "The current library supports a narrow answer, but parts of the question still lack strong direct evidence.";
}

export function assessAnswerability(route: QueryRoute, hits: RetrievalHit[], rerankerUsed: boolean): GroundingReport {
  const distinctSources = new Set(hits.map((hit) => hit.documentId)).size;
  const topAlignment = hits[0]?.alignmentScore ?? hits[0]?.score ?? 0;
  const topThree = hits.slice(0, 3);
  const averageEntityConsistency =
    topThree.reduce((sum, hit) => sum + (hit.entityConsistencyScore ?? 0), 0) /
    Math.max(1, topThree.length);
  const quoteBank = buildQuoteBank(hits);
  const primaryTextHits = hits.filter((hit) => hit.sourceRole === "primary_text");
  const criticismHits = hits.filter((hit) => hit.sourceRole === "criticism");
  const matchedWorkCount = uniqueStrings(
    route.workEntities.filter((work) => {
      const normalizedWork = normalizeText(work);

      return hits.some((hit) => {
        const documentWork = normalizeText(hit.canonicalWork ?? hit.documentTitle);
        return Boolean(
          normalizedWork &&
            documentWork &&
            (documentWork.includes(normalizedWork) || normalizedWork.includes(documentWork)),
        );
      });
    }),
  ).length;
  const lexicalComparisonReady =
    route.answerTemplate === "comparative-analysis" &&
    route.workEntities.length >= 2 &&
    matchedWorkCount >= 2 &&
    distinctSources >= 2 &&
    hits.length >= 2 &&
    topAlignment >= 0.4 &&
    averageEntityConsistency >= 0.35;
  const namedWorkDirectReady =
    route.answerTemplate === "direct-answer" &&
    route.workEntities.length >= 1 &&
    matchedWorkCount >= 1 &&
    hits.length >= 2 &&
    topAlignment >= 0.45 &&
    averageEntityConsistency >= 0.45 &&
    route.workEntities.some((work) => hitMatchesNamedWork(hits[0] ?? { canonicalWork: null, documentTitle: "" }, work));
  const literaryPrimaryTextReady =
    route.answerTemplate === "literary-analysis" &&
    primaryTextHits.length >= 3 &&
    quoteBank.length >= 3 &&
    topAlignment >= 0.7 &&
    averageEntityConsistency >= 0.5;
  const grounded =
    hits.length >= 3 &&
    topAlignment >= 0.7 &&
    averageEntityConsistency >= 0.5 &&
    (distinctSources >= 2 || literaryPrimaryTextReady);
  const literatureReady =
    route.answerTemplate !== "literary-analysis" ||
    (primaryTextHits.length >= 2 &&
      (criticismHits.length >= 1 || primaryTextHits.length >= 3) &&
      quoteBank.length >= 3);

  let status: GroundingReport["status"] = "insufficient";

  if (grounded && literatureReady) {
    status = "grounded";
  } else if (
    (hits.length >= 2 && topAlignment >= 0.55 && averageEntityConsistency >= 0.35) ||
    lexicalComparisonReady ||
    namedWorkDirectReady
  ) {
    status = "partial";
  }

  if (
    route.answerTemplate === "comparative-analysis" &&
    route.workEntities.length >= 2 &&
    matchedWorkCount < 2
  ) {
    status = "insufficient";
  }

  return {
    abstained: status === "insufficient",
    alignmentScore: topAlignment,
    answerTemplate: route.answerTemplate,
    availableQuoteCount: quoteBank.length,
    domainConfidence: route.domainConfidence,
    entityOverlap: averageEntityConsistency,
    matchedEntities: uniqueStrings(hits.flatMap((hit) => hit.matchedEntities ?? [])).slice(0, 8),
    queryDomain: route.primaryDomain,
    queryEntities: route.entities.slice(0, 12),
    reason: buildAssessmentReason(route, hits, quoteBank.length),
    rerankerUsed,
    sourceCount: distinctSources,
    status,
    topScore: topAlignment,
    validatedHitCount: hits.length,
  };
}

function cleanRelevanceNote(note?: string) {
  if (!note) {
    return null;
  }

  const cleaned = note
    .replace(/^relevant because\s*/i, "")
    .replace(/^relevant to the answer because\s*/i, "")
    .trim()
    .replace(/\s+/g, " ");

  return cleaned.endsWith(".") ? cleaned.slice(0, -1) : cleaned;
}

function capitalize(input: string) {
  if (!input) {
    return input;
  }

  return input.charAt(0).toUpperCase() + input.slice(1);
}

function lowercaseInitial(input: string) {
  if (!input) {
    return input;
  }

  return input.charAt(0).toLowerCase() + input.slice(1);
}

function locatorLabel(hit: RetrievalHit) {
  return hit.sectionLabel.startsWith("Act ")
    ? hit.sectionLabel
    : `pp. ${hit.pageStart}-${hit.pageEnd}`;
}

function tightenQuote(quote: string, maxWords = 24) {
  const words = quote.trim().split(/\s+/).filter(Boolean);

  if (words.length <= maxWords) {
    return quote.trim();
  }

  return `${words.slice(0, maxWords).join(" ")}...`;
}

function pickQuoteForDocument(
  quoteBank: QuoteBankEntry[],
  documentId?: string | null,
  fallbackIndex = 0,
) {
  if (documentId) {
    const exact = quoteBank.find((entry) => entry.documentId === documentId)?.quote;

    if (exact) {
      return tightenQuote(exact);
    }
  }

  return tightenQuote(quoteBank[fallbackIndex]?.quote ?? "");
}

function scoreFallbackHitQuality(hit: RetrievalHit) {
  let quality = hit.alignmentScore ?? hit.score ?? 0;

  if (isLikelyReferenceListText(hit.excerpt)) {
    quality -= 2;
  }

  if (normalizeText(hit.excerpt).startsWith(normalizeText(hit.documentTitle).slice(0, 24))) {
    quality -= 0.15;
  }

  return quality;
}

function pickBestDocumentHit(
  hits: RetrievalHit[],
  matcher: (hit: RetrievalHit) => boolean,
) {
  return [...hits]
    .filter(matcher)
    .sort((left, right) => scoreFallbackHitQuality(right) - scoreFallbackHitQuality(left))[0];
}

function inferFocusPhrase(question: string, route: QueryRoute) {
  const loweredWorks = new Set(
    route.workEntities
      .flatMap((work) => tokenize(work))
      .map((token) => token.toLowerCase()),
  );
  const focusTokens = tokenize(question).filter(
    (token) =>
      token.length > 3 &&
      !loweredWorks.has(token.toLowerCase()) &&
      !["author", "compare", "discuss", "include", "question", "source", "sources"].includes(
        token.toLowerCase(),
      ),
  );

  if (!focusTokens.length) {
    return "the central problem raised by the question";
  }

  return uniqueStrings(focusTokens).slice(0, 3).join(", ");
}

function buildModeLimitation(mode: ResearchMode, task: ResearchTaskId) {
  if (task === "literature-review") {
    return "The present source base is suggestive rather than comprehensive, so this should be read as a focused map of the available debate, not as a full survey of the field.";
  }

  if (task === "methodology") {
    return "The available material supports this methodological direction, but not every procedural decision that a full research design would still need to specify.";
  }

  if (mode === "phd") {
    return "The claim should therefore remain tightly bounded by the present evidence rather than expanding into a broader theoretical generalization.";
  }

  if (mode === "undergraduate") {
    return "That means the point is reliable as a starting interpretation, but a fuller answer would still need more directly relevant sources.";
  }

  return "Any stronger conclusion would need a broader set of directly relevant sources.";
}

function buildDirectAnswerFallback(
  question: string,
  mode: ResearchMode,
  hits: RetrievalHit[],
  quoteBank: QuoteBankEntry[],
  task: ResearchTaskId,
  route?: QueryRoute,
) {
  const primary = hits[0];
  const secondary = hits[1];

  if (!primary) {
    return `The current library does not yet contain enough directly relevant material to answer "${question}" with confidence.`;
  }

  const primaryReason =
    cleanRelevanceNote(primary.relevanceNote) ?? "it addresses the question directly";
  const secondaryReason =
    cleanRelevanceNote(secondary?.relevanceNote) ??
    "it refines the argument from a second angle";
  const primaryQuote = pickQuoteForDocument(quoteBank, primary.documentId, 0);
  const secondaryQuote = pickQuoteForDocument(
    quoteBank,
    secondary?.documentId ?? null,
    1,
  );

  const namedWork = route?.workEntities.find((work) =>
    hitMatchesNamedWork(primary, work),
  );
  const focusPhrase = route ? inferFocusPhrase(question, route) : "the question";
  const opening = primaryQuote
    ? namedWork
      ? `${namedWork} is most useful here at ${locatorLabel(primary)}, where "${primaryQuote}" helps clarify ${focusPhrase}.`
      : `The clearest starting point is ${primary.documentTitle} at ${locatorLabel(primary)}, where "${primaryQuote}" is especially useful because ${lowercaseInitial(primaryReason)}.`
    : namedWork
      ? `${namedWork} addresses ${focusPhrase} most directly at ${locatorLabel(primary)}. ${capitalize(primaryReason)}.`
      : `${primary.documentTitle} addresses the question most directly at ${locatorLabel(primary)}. ${capitalize(primaryReason)}.`;

  const extension = secondary
    ? secondaryQuote
      ? secondary.documentId === primary.documentId
        ? `A later passage at ${locatorLabel(secondary)} extends that line of argument: "${secondaryQuote}" matters because ${lowercaseInitial(secondaryReason)}.`
        : `${secondary.documentTitle} extends the point at ${locatorLabel(secondary)}: "${secondaryQuote}" matters because ${lowercaseInitial(secondaryReason)}.`
      : `${secondary.documentTitle} sharpens the argument further, especially where ${lowercaseInitial(secondaryReason)}.`
    : buildModeLimitation(mode, task);

  return `${opening}\n\n${extension}`;
}

function buildLiteraryAnalysisFallback(
  question: string,
  mode: ResearchMode,
  hits: RetrievalHit[],
  route: QueryRoute,
  quoteBank: QuoteBankEntry[],
) {
  const workTitle = route.workEntities[0] ?? hits[0]?.documentTitle ?? "the text";
  const focusPhrase = inferFocusPhrase(question, route);
  const passages = hits.slice(0, 3).map((hit, index) => {
    const quote = pickQuoteForDocument(quoteBank, hit.documentId, index);
    const reason =
      cleanRelevanceNote(hit.relevanceNote) ?? "the passage bears directly on the argument";

    return quote
      ? `At ${locatorLabel(hit)}, "${quote}" matters because ${lowercaseInitial(reason)}.`
      : `${hit.documentTitle} at ${locatorLabel(hit)} matters because ${lowercaseInitial(reason)}.`;
  });

  const conclusion =
    mode === "phd"
      ? "The available passages therefore support a tightly bounded reading in which the text keeps the issue unsettled rather than allowing it to harden into a single moral or theoretical position."
      : "Taken together, these passages support a reading in which the text keeps the issue unsettled rather than reducing it to a single, stable meaning.";

  return [
    "## Thesis",
    `${workTitle} presents ${focusPhrase} through sustained tension rather than a settled moral or interpretive position. The strongest material in the current corpus supports a reading built from instability, pressure, and consequence.`,
    "",
    "## Analysis",
    passages[0] ??
      buildDirectAnswerFallback(question, mode, hits, quoteBank, "general-analysis"),
    passages[1] ??
      "A second closely related passage would be needed to widen the close reading.",
    passages[2] ??
      "A third passage would be needed to show how the pattern develops across the text.",
    "",
    "## Conclusion",
    conclusion,
  ].join("\n");
}

function buildComparativeAnalysisFallback(
  mode: ResearchMode,
  hits: RetrievalHit[],
  quoteBank: QuoteBankEntry[],
  route?: QueryRoute,
) {
  const distinctDocuments = route?.workEntities?.length
    ? route.workEntities
        .map((work) => pickBestDocumentHit(hits, (hit) => hitMatchesNamedWork(hit, work)))
        .filter((hit): hit is RetrievalHit => Boolean(hit))
        .slice(0, 2)
    : uniqueStrings(hits.map((hit) => hit.documentId))
        .map((documentId) => pickBestDocumentHit(hits, (hit) => hit.documentId === documentId))
        .filter((hit): hit is RetrievalHit => Boolean(hit))
        .slice(0, 2);
  const primary = distinctDocuments[0] ?? hits[0];
  const secondary = distinctDocuments[1] ?? hits[1];

  if (!primary) {
    return "The current source base is too thin for a reliable comparison.";
  }

  const primaryQuote = pickQuoteForDocument(quoteBank, primary.documentId, 0);
  const primaryReason =
    cleanRelevanceNote(primary.relevanceNote) ?? "the source defines one major line of argument";

  if (!secondary) {
    return buildDirectAnswerFallback(
      "this comparison",
      mode,
      [primary],
      quoteBank,
      "general-analysis",
      route,
    );
  }

  const secondaryQuote = pickQuoteForDocument(quoteBank, secondary.documentId, 1);
  const secondaryReason =
    cleanRelevanceNote(secondary.relevanceNote) ??
    "the source shifts the emphasis in a meaningful way";

  return [
    `${primary.documentTitle} and ${secondary.documentTitle} speak to the same broad problem, but they do not frame it in identical terms. In ${primary.documentTitle}, ${primaryQuote ? `"${primaryQuote}"` : `the discussion at ${locatorLabel(primary)}`} matters because ${lowercaseInitial(primaryReason)}.`,
    `${secondary.documentTitle} develops a second line of argument: ${secondaryQuote ? `"${secondaryQuote}"` : `the relevant passage at ${locatorLabel(secondary)}`} matters because ${lowercaseInitial(secondaryReason)}. Read together, the two sources support a comparison in emphasis, explanation, or scope rather than a claim that they are simply saying the same thing.`,
    buildModeLimitation(mode, "general-analysis"),
  ].join("\n\n");
}

function buildLiteratureReviewFallback(
  mode: ResearchMode,
  hits: RetrievalHit[],
) {
  const distinctSources = uniqueStrings(hits.map((hit) => hit.documentTitle)).slice(0, 3);
  const first = hits[0];
  const second = hits[1];

  if (!first) {
    return "The current library is too narrow to support a reliable literature review.";
  }

  const firstReason =
    cleanRelevanceNote(first.relevanceNote) ?? "it anchors one major line of the discussion";
  const secondReason =
    cleanRelevanceNote(second?.relevanceNote) ??
    "it provides a second angle on the same problem";

  return [
    `The current library frames this topic through a small cluster of sources, especially ${distinctSources.join(", ")}. That means the review can identify the main line of discussion in the available corpus, but not claim to represent the whole field.`,
    `${first.documentTitle} is the clearest anchor point here, particularly at ${locatorLabel(first)}, because ${lowercaseInitial(firstReason)}. ${second ? `${second.documentTitle} widens that picture by showing how ${lowercaseInitial(secondReason)}.` : ""}`.trim(),
    buildModeLimitation(mode, "literature-review"),
  ].join("\n\n");
}

function buildMethodologyFallback(
  mode: ResearchMode,
  hits: RetrievalHit[],
  quoteBank: QuoteBankEntry[],
) {
  const primary = hits[0];
  const secondary = hits[1];

  if (!primary) {
    return "The current library does not yet provide enough direct methodological guidance to justify a reliable recommendation.";
  }

  const primaryQuote = pickQuoteForDocument(quoteBank, primary.documentId, 0);
  const primaryReason =
    cleanRelevanceNote(primary.relevanceNote) ?? "it offers the clearest methodological rationale";

  return [
    `A defensible methodological answer begins with ${primary.documentTitle}. ${primaryQuote ? `"${primaryQuote}"` : `The key discussion at ${locatorLabel(primary)}`} matters because ${lowercaseInitial(primaryReason)}.`,
    secondary
      ? `${secondary.documentTitle} supports that recommendation from a second angle, which helps keep the method tied to more than a single passage or authorial claim.`
      : buildModeLimitation(mode, "methodology"),
  ].join("\n\n");
}

function buildThesisSupportFallback(
  mode: ResearchMode,
  hits: RetrievalHit[],
  quoteBank: QuoteBankEntry[],
) {
  const primary = hits[0];

  if (!primary) {
    return "The current library is too narrow to support a defensible thesis direction yet.";
  }

  const primaryQuote = pickQuoteForDocument(quoteBank, primary.documentId, 0);
  const primaryReason =
    cleanRelevanceNote(primary.relevanceNote) ??
    "it identifies the strongest line of argument available in the current corpus";

  return [
    "## Provisional thesis",
    `A workable thesis from the present source base would begin with ${primary.documentTitle}, because ${lowercaseInitial(primaryReason)}.`,
    "",
    "## How the evidence supports it",
    primaryQuote
      ? `The most useful textual anchor is "${primaryQuote}," which provides a precise starting point for the argument.`
      : `The strongest available support appears at ${locatorLabel(primary)}, where the source addresses the problem most directly.`,
    "",
    "## Main limitation",
    buildModeLimitation(mode, "proposal-draft"),
  ].join("\n");
}

function buildSummaryFallback(
  question: string,
  mode: ResearchMode,
  hits: RetrievalHit[],
  quoteBank: QuoteBankEntry[],
  route?: QueryRoute,
) {
  return buildDirectAnswerFallback(
    question,
    mode,
    hits,
    quoteBank,
    "general-analysis",
    route,
  );
}

export function buildInsufficientEvidenceResponse(question: string, report: GroundingReport) {
  const domainLabel =
    report.queryDomain === "social-science"
      ? "social-science"
      : report.queryDomain;

  return [
    `The current ${domainLabel} library does not yet provide enough directly relevant evidence to answer "${question}" with confidence.`,
    report.reason,
    "If you add sources that address the text, author, concept, or debate more directly, I can return a firmer answer with traceable citations.",
  ].join("\n\n");
}

export function buildGroundedFallbackResponse(
  question: string,
  mode: ResearchMode,
  hits: RetrievalHit[],
  task: ResearchTaskId = "general-analysis",
  route?: QueryRoute,
) {
  const resolvedRoute =
    route ??
    ({
      answerTemplate: task === "literature-review" ? "literature-review" : "direct-answer",
      candidateDomains: [hits[0]?.academicDomain ?? "other"],
      domainConfidence: 0.55,
      entities: [],
      primaryDomain: hits[0]?.academicDomain ?? "other",
      queryIntent: task,
      workEntities: [],
    } satisfies QueryRoute);
  const quoteBank = buildQuoteBank(hits);

  if (resolvedRoute.answerTemplate === "literary-analysis") {
    return buildLiteraryAnalysisFallback(question, mode, hits, resolvedRoute, quoteBank);
  }

  if (resolvedRoute.answerTemplate === "literature-review") {
    return buildLiteratureReviewFallback(mode, hits);
  }

  if (resolvedRoute.answerTemplate === "comparative-analysis") {
    return buildComparativeAnalysisFallback(mode, hits, quoteBank, resolvedRoute);
  }

  if (resolvedRoute.answerTemplate === "methodology") {
    return buildMethodologyFallback(mode, hits, quoteBank);
  }

  if (resolvedRoute.answerTemplate === "thesis-support") {
    return buildThesisSupportFallback(mode, hits, quoteBank);
  }

  if (resolvedRoute.answerTemplate === "summary") {
    return buildSummaryFallback(question, mode, hits, quoteBank, resolvedRoute);
  }

  return buildDirectAnswerFallback(question, mode, hits, quoteBank, task, resolvedRoute);
}

export function buildCitationsFromSeeds(seeds: CitationSeed[]) {
  return seeds.map<CitationRecord>((seed) => ({
    author: seed.author,
    documentId: seed.documentId,
    id: `citation-${seed.chunkId}`,
    locator: seed.locator,
    matchedSnippet: seed.matchedSnippet,
    pageEnd: seed.pageEnd,
    pageStart: seed.pageStart,
    quote: seed.quote,
    relevanceNote: seed.relevanceNote,
    sourceTitle: seed.sourceTitle,
    styleMap: seed.styleMap,
    trustState: seed.trustState,
    year: seed.year,
  }));
}

export function evaluateGrounding(question: string, hits: RetrievalHit[]): GroundingReport {
  const primaryDomain = normalizeDomain(hits[0]?.academicDomain, "other");
  const route: QueryRoute = {
    answerTemplate: "direct-answer",
    candidateDomains: [primaryDomain],
    domainConfidence: 0.5,
    entities: tokenize(question),
    primaryDomain,
    queryIntent: "direct-answer",
    workEntities: hits
      .map((hit) => hit.canonicalWork)
      .filter((value): value is string => Boolean(value))
      .slice(0, 3),
  };

  return assessAnswerability(route, hits, false);
}

export async function performWorkspaceRetrieval(options: RetrievalOptions): Promise<RetrievalResult> {
  const documents = await loadDocumentLookup(options.workspaceId, options.selectedDocumentIds);
  const queryEmbedding = await createQueryEmbedding(options.question).catch(() => null);
  const route = await classifyAcademicQuery({
    documents: [...documents.values()],
    question: options.question,
    queryEmbedding,
    researchTask: options.researchTask ?? "general-analysis",
  });

  const allowedDocuments = [...documents.values()].filter((document) =>
    route.candidateDomains.includes(document.academicDomain),
  );

  if (!allowedDocuments.length) {
    return {
      assessment: {
        abstained: true,
        alignmentScore: 0,
        answerTemplate: route.answerTemplate,
        availableQuoteCount: 0,
        domainConfidence: route.domainConfidence,
        entityOverlap: 0,
        matchedEntities: [],
        queryDomain: route.primaryDomain,
        queryEntities: route.entities,
        reason: buildAssessmentReason(route, [], 0),
        rerankerUsed: false,
        sourceCount: 0,
        status: "insufficient",
        topScore: 0,
        validatedHitCount: 0,
      },
      citations: [],
      hits: [],
      quoteBank: [],
      route,
    };
  }

  const chunks = await loadChunksForDocuments(
    options.workspaceId,
    allowedDocuments.map((document) => document.id),
  );
  const vectorScores = await loadVectorScores(
    chunks.map((chunk) => chunk.id),
    queryEmbedding,
  );

  const candidates: Candidate[] = [];

  for (const chunk of chunks) {
    const document = documents.get(chunk.document_id);

    if (!document) {
      continue;
    }

    const candidate = buildCandidate(
      options.question,
      route,
      chunk,
      document,
      vectorScores.get(chunk.id) ?? 0,
    );

    if (candidate.domainMatchScore > 0) {
      candidates.push(candidate);
    }
  }

  const candidatePool = selectCandidates(route, candidates);
  const rerankScores = await tryRemoteRerank(
    options.question,
    candidatePool.sort((left, right) => right.preRerankScore - left.preRerankScore).slice(0, 20),
  );
  const ranked = rebalanceComparativeHits(
    route,
    finalizeRanking(route, candidatePool, rerankScores),
  );
  const coveredRanked = ensureComparativeNamedWorkCoverage(
    route,
    ranked,
    candidates,
    rerankScores,
  );
  const hits = coveredRanked
    .slice(0, options.maxHits ?? FINAL_HIT_LIMIT)
    .map((candidate) => candidate.hit);
  const quoteBank = buildQuoteBank(hits);
  const assessment = assessAnswerability(route, hits, Boolean(rerankScores?.size));
  const citations =
    assessment.status === "insufficient"
      ? []
      : hits
          .map((hit) => {
            const document = documents.get(hit.documentId);
            return document ? buildCitationSeed(hit, document) : null;
          })
          .filter((citation): citation is CitationSeed => citation !== null);

  return {
    assessment,
    citations,
    hits,
    quoteBank,
    route,
  };
}

export function extractQuotedStrings(value: string) {
  return uniqueStrings([
    ...[...value.matchAll(/[“"]([^"”]+)[”"]/g)].map((match) => match[1]?.trim() ?? ""),
    ...[...value.matchAll(/'([^']{12,220})'/g)].map((match) => match[1]?.trim() ?? ""),
  ]);
}

export function validateAnswerQuotations(answer: string, quoteBank: QuoteBankEntry[]) {
  const allowed = new Set(
    quoteBank.map((entry) => normalizeText(entry.quote)).filter(Boolean),
  );
  const quotedStrings = extractQuotedStrings(answer);
  const invalidQuotes = quotedStrings.filter((quote) => !allowed.has(normalizeText(quote)));

  return {
    invalidQuotes,
    valid: invalidQuotes.length === 0,
  };
}

function inferSectionKind(title: string): StructuredSection["kind"] {
  const normalized = title.toLowerCase();

  if (normalized.includes("counter")) {
    return "counterargument";
  }

  if (normalized.includes("evidence") || normalized.includes("analysis")) {
    return "evidence";
  }

  if (normalized.includes("interpret")) {
    return "interpretation";
  }

  if (normalized.includes("gap")) {
    return "research-gap";
  }

  return "thesis";
}

export function parseStructuredSections(markdown: string) {
  const matches = [
    ...markdown.matchAll(/^##\s+([^\n]+)\n([\s\S]*?)(?=^##\s+|\Z)/gm),
  ];

  if (!matches.length) {
    return [
      {
        content: markdown,
        id: "section-fallback",
        kind: "thesis" as const,
        title: "Answer",
      },
    ];
  }

  return matches.map((match, index) => ({
    content: (match[2] ?? "").trim(),
    id: `section-${index + 1}`,
    kind: inferSectionKind(match[1] ?? ""),
    title: (match[1] ?? "Answer").trim(),
  }));
}
