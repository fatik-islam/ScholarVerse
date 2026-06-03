import { createOpenAICompatibleEmbeddings } from "@/lib/ai/openai-compatible";
import type {
  AcademicDomain,
  AnswerTemplate,
  QueryRoute,
  ResearchTaskId,
  SourceRole,
} from "@/lib/scholarverse/types";

type RoutedDocument = {
  academicDomain: AcademicDomain;
  author: string;
  canonicalAuthor?: string | null;
  canonicalWork?: string | null;
  entities: string[];
  keywords: string[];
  sourceRole: SourceRole;
  title: string;
};

const stopWords = new Set([
  "a",
  "about",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "by",
  "does",
  "for",
  "from",
  "how",
  "in",
  "include",
  "is",
  "it",
  "of",
  "on",
  "or",
  "should",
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

const domainKeywords: Record<AcademicDomain, string[]> = {
  legal: [
    "case law",
    "contract",
    "court",
    "evidence law",
    "judgment",
    "jurisdiction",
    "legal",
    "precedent",
    "statute",
    "tort",
  ],
  linguistics: [
    "applied linguistics",
    "discourse",
    "grammar",
    "language",
    "linguistic",
    "morphology",
    "phonology",
    "pragmatics",
    "semantics",
    "sociolinguistics",
    "syntax",
  ],
  literature: [
    "character",
    "deconstruction",
    "drama",
    "ecocriticism",
    "feminist criticism",
    "heroism",
    "literary",
    "literature",
    "macbeth",
    "metaphor",
    "moral ambiguity",
    "narrative",
    "play",
    "poem",
    "postcolonial",
    "shakespeare",
    "theme",
    "tragedy",
    "victorian",
  ],
  methodology: [
    "case study",
    "data collection",
    "method",
    "methodology",
    "mixed methods",
    "qualitative",
    "quantitative",
    "research design",
    "sampling",
    "survey",
  ],
  other: [],
  philosophy: [
    "ethics",
    "epistemology",
    "foucault",
    "hegel",
    "metaphysics",
    "nietzsche",
    "ontology",
    "phenomenology",
    "philosophy",
  ],
  scientific: [
    "biology",
    "chemistry",
    "clinical",
    "experiment",
    "hypothesis",
    "physics",
    "scientific",
    "statistical significance",
  ],
  "social-science": [
    "anthropology",
    "economics",
    "gender",
    "identity",
    "politics",
    "power",
    "society",
    "social",
    "sociology",
  ],
};

const domainPrototypes: Record<AcademicDomain, string> = {
  legal:
    "legal analysis statute precedent case law court judgment contract tort evidence",
  linguistics:
    "linguistics language grammar syntax semantics pragmatics phonology discourse sociolinguistics",
  literature:
    "literature literary analysis drama poetry novel tragedy criticism Shakespeare theme character symbolism heroism moral ambiguity",
  methodology:
    "research methodology methods qualitative quantitative mixed methods sampling case study design",
  other: "general academic research reference study analysis",
  philosophy:
    "philosophy ethics epistemology ontology metaphysics political theory phenomenology deconstruction",
  scientific:
    "scientific analysis biology chemistry physics empirical experiment hypothesis data model",
  "social-science":
    "social science sociology anthropology gender politics identity power institutions society",
};

const domainAdjacency: Record<AcademicDomain, AcademicDomain[]> = {
  legal: ["philosophy", "social-science"],
  linguistics: ["social-science", "methodology"],
  literature: ["philosophy", "social-science"],
  methodology: ["scientific", "social-science", "linguistics"],
  other: ["literature", "social-science"],
  philosophy: ["literature", "legal", "social-science"],
  scientific: ["methodology"],
  "social-science": ["philosophy", "methodology"],
};

const genericCapitalizedPhrases = new Set([
  "Compare",
  "Explain",
  "Find",
  "Generate",
  "How",
  "Include",
]);

const noisyLexicalEntityTokens = new Set([
  "citation",
  "citations",
  "compare",
  "comparison",
  "corpus",
  "difference",
  "differences",
  "edition",
  "identify",
  "include",
  "indexed",
  "learned",
  "mla",
  "quotation",
  "quotations",
  "source",
  "sources",
  "using",
]);

let cachedPrototypeEmbeddings:
  | Promise<Map<AcademicDomain, number[]> | null>
  | null = null;

function normalizeText(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}

function tokenize(value: string) {
  return normalizeText(value)
    .split(" ")
    .filter((token) => token.length > 2 && !stopWords.has(token));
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

function clampScore(value: number) {
  return Math.max(0, Math.min(1, value));
}

function uniqueStrings(values: string[]) {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function extractCapitalizedPhrases(question: string) {
  return uniqueStrings(
    [...question.matchAll(/\b([A-Z][\p{L}'’.-]+(?:\s+[A-Z][\p{L}'’.-]+){0,4})\b/gu)]
      .map((match) => match[1]?.trim() ?? "")
      .filter((phrase) => !genericCapitalizedPhrases.has(phrase)),
  );
}

function extractQuotedPhrases(question: string) {
  return uniqueStrings(
    [...question.matchAll(/[“"]([^"”]+)[”"]/g)].map((match) => match[1]?.trim() ?? ""),
  );
}

function inferAnswerTemplate(
  question: string,
  domain: AcademicDomain,
  researchTask: ResearchTaskId,
): AnswerTemplate {
  const normalized = normalizeText(question);
  const analyticalRequest =
    normalized.includes("analy") ||
    normalized.includes("analysis") ||
    normalized.includes("theme") ||
    normalized.includes("heroism") ||
    normalized.includes("criticism") ||
    normalized.includes("character") ||
    normalized.includes("explain") ||
    normalized.includes("discuss");

  if (researchTask === "literature-review") {
    return "literature-review";
  }

  if (researchTask === "methodology") {
    return "methodology";
  }

  if (researchTask === "proposal-draft" || researchTask === "thesis-topics") {
    return "thesis-support";
  }

  if (
    normalized.includes("compare") ||
    normalized.includes("contrast") ||
    normalized.includes("versus")
  ) {
    return "comparative-analysis";
  }

  if (
    normalized.includes("summary") ||
    normalized.includes("summarize") ||
    normalized.includes("overview")
  ) {
    return "summary";
  }

  if (
    !analyticalRequest &&
    (normalized.includes("citation") ||
      normalized.includes("mla") ||
      normalized.includes("apa") ||
      normalized.includes("chicago") ||
      normalized.includes("bibliograph"))
  ) {
    return "citation-only";
  }

  if (
    domain === "literature" &&
    analyticalRequest
  ) {
    return "literary-analysis";
  }

  return "direct-answer";
}

function scoreKeywords(question: string, domain: AcademicDomain) {
  const normalized = normalizeText(question);
  const keywords = domainKeywords[domain];

  if (!keywords.length) {
    return 0;
  }

  let matches = 0;

  for (const keyword of keywords) {
    if (normalized.includes(normalizeText(keyword))) {
      matches += keyword.includes(" ") ? 2 : 1;
    }
  }

  return clampScore(matches / 8);
}

function scoreMetadataMatches(question: string, documents: RoutedDocument[], domain: AcademicDomain) {
  const normalized = normalizeText(question);
  let score = 0;

  for (const document of documents) {
    if (document.academicDomain !== domain) {
      continue;
    }

    const title = normalizeText(document.canonicalWork ?? document.title);
    const author = normalizeText(document.canonicalAuthor ?? document.author);
    const entities = document.entities.map(normalizeText);
    const keywords = document.keywords.map(normalizeText);

    if (title && normalized.includes(title)) {
      score += 3;
    }

    if (author && normalized.includes(author)) {
      score += 2;
    }

    for (const entity of [...entities, ...keywords]) {
      if (entity && normalized.includes(entity)) {
        score += entity.includes(" ") ? 1.5 : 0.5;
      }
    }
  }

  return clampScore(score / 10);
}

async function getDomainPrototypeEmbeddings() {
  if (cachedPrototypeEmbeddings) {
    return cachedPrototypeEmbeddings;
  }

  const baseUrl = process.env.SELF_HOSTED_AI_BASE_URL;

  if (!baseUrl) {
    cachedPrototypeEmbeddings = Promise.resolve(null);
    return cachedPrototypeEmbeddings;
  }

  cachedPrototypeEmbeddings = createOpenAICompatibleEmbeddings({
    apiKey: process.env.SELF_HOSTED_AI_API_KEY,
    baseUrl,
    input: Object.values(domainPrototypes),
    model: process.env.SELF_HOSTED_EMBEDDING_MODEL ?? "BAAI/bge-m3",
  })
    .then((vectors): Map<AcademicDomain, number[]> => {
      const entries = (Object.keys(domainPrototypes) as AcademicDomain[]).map(
        (domain, index): [AcademicDomain, number[]] => [
          domain,
          vectors[index] ?? [],
        ],
      );

      return new Map<AcademicDomain, number[]>(entries);
    })
    .catch(() => null);

  return cachedPrototypeEmbeddings;
}

function boostForCanonicalLiterature(question: string) {
  const normalized = normalizeText(question);

  if (normalized.includes("macbeth") || normalized.includes("shakespeare")) {
    return {
      domain: "literature" as const,
      score: 0.92,
      workEntities: uniqueStrings(
        [
          normalized.includes("macbeth") ? "Macbeth" : "",
          normalized.includes("shakespeare") ? "William Shakespeare" : "",
        ].filter(Boolean),
      ),
    };
  }

  return null;
}

export function extractQueryEntities(question: string, documents: RoutedDocument[]) {
  const normalized = normalizeText(question);
  const lexical = tokenize(question);
  const capitalized = extractCapitalizedPhrases(question);
  const quoted = extractQuotedPhrases(question);
  const metadataMatches: string[] = [];
  const workEntities: string[] = [];

  for (const document of documents) {
    const title = document.canonicalWork ?? document.title;
    const author = document.canonicalAuthor ?? document.author;

    if (title && normalized.includes(normalizeText(title))) {
      metadataMatches.push(title);
      workEntities.push(title);
    }

    if (author && normalized.includes(normalizeText(author))) {
      metadataMatches.push(author);
    }

    for (const entity of document.entities) {
      if (normalized.includes(normalizeText(entity))) {
        metadataMatches.push(entity);
      }
    }
  }

  const metadataTokens = new Set(
    tokenize([...metadataMatches, ...workEntities].join(" ")).map((token) => token.toLowerCase()),
  );

  const entities = uniqueStrings([
    ...quoted,
    ...capitalized,
    ...metadataMatches,
    ...lexical.filter(
      (token) =>
        token.length > 4 &&
        !noisyLexicalEntityTokens.has(token.toLowerCase()) &&
        !metadataTokens.has(token.toLowerCase()),
    ),
  ]).slice(0, 18);

  return {
    entities,
    workEntities: uniqueStrings(workEntities),
  };
}

export async function classifyAcademicQuery({
  documents,
  question,
  queryEmbedding,
  researchTask,
}: {
  documents: RoutedDocument[];
  question: string;
  queryEmbedding: number[] | null;
  researchTask: ResearchTaskId;
}): Promise<QueryRoute> {
  const forcedLiterature = boostForCanonicalLiterature(question);
  const extracted = extractQueryEntities(question, documents);
  const prototypeEmbeddings = queryEmbedding?.length
    ? await getDomainPrototypeEmbeddings()
    : null;

  const scoredDomains = (Object.keys(domainKeywords) as AcademicDomain[]).map((domain) => {
    const keywordScore = scoreKeywords(question, domain);
    const metadataScore = scoreMetadataMatches(question, documents, domain);
    const semanticScore =
      queryEmbedding?.length && prototypeEmbeddings?.get(domain)?.length
        ? clampScore((cosineSimilarity(queryEmbedding, prototypeEmbeddings.get(domain) ?? []) + 1) / 2)
        : 0;

    const combined = clampScore(keywordScore * 0.5 + metadataScore * 0.3 + semanticScore * 0.2);

    return {
      combined,
      domain,
      keywordScore,
      metadataScore,
      semanticScore,
    };
  });

  const best = scoredDomains.sort((left, right) => right.combined - left.combined)[0];
  let domainConfidence = best?.combined ?? 0.5;
  let primaryDomain = best?.domain ?? "other";
  let workEntities = extracted.workEntities;

  if (forcedLiterature) {
    primaryDomain = forcedLiterature.domain;
    domainConfidence = forcedLiterature.score;
    workEntities = uniqueStrings([...workEntities, ...forcedLiterature.workEntities]);
  }

  let candidateDomains: AcademicDomain[] = [primaryDomain];

  if (domainConfidence >= 0.7) {
    candidateDomains = [primaryDomain];
  } else if (domainConfidence >= 0.55) {
    candidateDomains = [primaryDomain, ...(domainAdjacency[primaryDomain] ?? [])];
  } else {
    candidateDomains = [primaryDomain, ...(domainAdjacency[primaryDomain] ?? []).slice(0, 2)];

    if (!candidateDomains.length) {
      candidateDomains = [primaryDomain];
    }
  }

  const queryIntent: QueryRoute["queryIntent"] =
    researchTask === "general-analysis"
      ? inferAnswerTemplate(question, primaryDomain, researchTask) === "summary"
        ? "summary"
        : "direct-answer"
      : researchTask;

  return {
    answerTemplate: inferAnswerTemplate(question, primaryDomain, researchTask),
    candidateDomains: uniqueStrings(candidateDomains) as AcademicDomain[],
    domainConfidence,
    entities: extracted.entities,
    primaryDomain,
    queryIntent,
    workEntities,
  };
}
