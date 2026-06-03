import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  classifyAcademicQuery,
  extractQueryEntities,
} from "@/lib/scholarverse/query-routing";
import {
  assessAnswerability,
  buildGroundedFallbackResponse,
  buildInsufficientEvidenceResponse,
  buildQuoteBank,
  candidateSupportsNamedWorkRoute,
  evaluateGrounding,
  validateAnswerQuotations,
} from "@/lib/scholarverse/retrieval";
import type { GroundingReport, QueryRoute, RetrievalHit } from "@/lib/scholarverse/types";

function loadFixture<T>(name: string) {
  const fixtureDirectory = path.dirname(fileURLToPath(import.meta.url));
  const fixturePath = path.resolve(fixtureDirectory, "fixtures", name);
  return JSON.parse(readFileSync(fixturePath, "utf-8")) as T;
}

const macbethFixture = loadFixture<{
  documents: Array<{
    academicDomain: "linguistics" | "literature" | "methodology";
    author: string;
    canonicalAuthor: string;
    canonicalWork: string;
    entities: string[];
    keywords: string[];
    sourceRole: "criticism" | "methodology" | "primary_text" | "reference";
    title: string;
  }>;
  query: string;
}>("macbeth-positive.json");

const driftFixture = loadFixture<{
  documents: typeof macbethFixture.documents;
  query: string;
}>("domain-drift-linguistics-negative.json");

const linguisticsComparisonDocuments = [
  {
    academicDomain: "linguistics" as const,
    author: "Susan M. Gass",
    canonicalAuthor: "Susan M. Gass",
    canonicalWork: "Second Language Acquisition",
    entities: ["Susan Gass", "Second Language Acquisition", "SLA"],
    keywords: ["second language acquisition", "language learning"],
    sourceRole: "reference" as const,
    title: "Second Language Acquisition",
  },
  {
    academicDomain: "linguistics" as const,
    author: "Patsy M. Lightbown and Nina Spada",
    canonicalAuthor: "Patsy M. Lightbown and Nina Spada",
    canonicalWork: "How Languages are Learned (4th Edition)",
    entities: ["Lightbown", "Spada", "How Languages are Learned"],
    keywords: ["second language learning", "language teaching"],
    sourceRole: "reference" as const,
    title: "How Languages are Learned (4th Edition)",
  },
];

const sampleMacbethHits: RetrievalHit[] = [
  {
    academicDomain: "literature",
    alignmentScore: 0.91,
    author: "William Shakespeare",
    chunkId: "macbeth-1",
    documentId: "doc-1",
    documentTitle: "Macbeth",
    entityConsistencyScore: 0.9,
    excerpt:
      "For brave Macbeth well he deserves that name, disdaining Fortune, with his brandished steel.",
    matchedEntities: ["Macbeth", "William Shakespeare", "heroism"],
    pageEnd: 8,
    pageStart: 7,
    relevanceNote:
      "Relevant because it establishes Macbeth's heroic public reputation at the opening of the play.",
    score: 0.91,
    sectionLabel: "Act I, Scene II",
    sourceRole: "primary_text",
  },
  {
    academicDomain: "literature",
    alignmentScore: 0.89,
    author: "William Shakespeare",
    chunkId: "macbeth-2",
    documentId: "doc-1",
    documentTitle: "Macbeth",
    entityConsistencyScore: 0.88,
    excerpt:
      "Fair is foul, and foul is fair: Hover through the fog and filthy air.",
    matchedEntities: ["Macbeth", "moral ambiguity"],
    pageEnd: 3,
    pageStart: 3,
    relevanceNote:
      "Relevant because it frames the play's unstable moral universe from the opening scene.",
    score: 0.89,
    sectionLabel: "Act I, Scene I",
    sourceRole: "primary_text",
  },
  {
    academicDomain: "literature",
    alignmentScore: 0.86,
    author: "William Shakespeare",
    chunkId: "macbeth-3",
    documentId: "doc-1",
    documentTitle: "Macbeth",
    entityConsistencyScore: 0.87,
    excerpt:
      "I have no spur to prick the sides of my intent, but only vaulting ambition, which o'erleaps itself.",
    matchedEntities: ["Macbeth", "ambition", "heroism"],
    pageEnd: 24,
    pageStart: 23,
    relevanceNote:
      "Relevant because Macbeth recognizes his moral fall before acting, which complicates any simple heroic reading.",
    score: 0.86,
    sectionLabel: "Act I, Scene VII",
    sourceRole: "primary_text",
  },
];

const sampleComparisonHits: RetrievalHit[] = [
  {
    academicDomain: "linguistics",
    alignmentScore: 0.48,
    author: "Susan M. Gass",
    canonicalWork: "Second Language Acquisition",
    chunkId: "sla-1",
    documentId: "doc-sla",
    documentTitle: "Second Language Acquisition",
    entityConsistencyScore: 0.41,
    excerpt:
      "Second language acquisition research has increasingly examined how input, interaction, and learner-internal processes work together.",
    matchedEntities: ["Second Language Acquisition", "Susan Gass", "language learning"],
    pageEnd: 12,
    pageStart: 11,
    relevanceNote: "Relevant because it directly frames the book's explanation of SLA.",
    score: 0.48,
    sectionLabel: "Chapter 1",
    sourceRole: "reference",
    vectorScore: 0,
  },
  {
    academicDomain: "linguistics",
    alignmentScore: 0.46,
    author: "Patsy M. Lightbown and Nina Spada",
    canonicalWork: "How Languages are Learned (4th Edition)",
    chunkId: "hll-1",
    documentId: "doc-hll",
    documentTitle: "How Languages are Learned (4th Edition)",
    entityConsistencyScore: 0.39,
    excerpt:
      "Teachers and researchers ask how second languages are learned and why some learners succeed more rapidly than others.",
    matchedEntities: ["How Languages are Learned", "Lightbown", "Spada"],
    pageEnd: 6,
    pageStart: 5,
    relevanceNote: "Relevant because it states the book's central comparative concern.",
    score: 0.46,
    sectionLabel: "Chapter 1",
    sourceRole: "reference",
    vectorScore: 0,
  },
  {
    academicDomain: "linguistics",
    alignmentScore: 0.44,
    author: "Susan M. Gass",
    canonicalWork: "Second Language Acquisition",
    chunkId: "sla-2",
    documentId: "doc-sla",
    documentTitle: "Second Language Acquisition",
    entityConsistencyScore: 0.38,
    excerpt:
      "Input alone is not enough; the learner's developing system, attention, and prior linguistic knowledge shape acquisition outcomes.",
    matchedEntities: ["Second Language Acquisition", "Susan Gass", "input"],
    pageEnd: 28,
    pageStart: 27,
    relevanceNote: "Relevant because it refines the source's account of what drives acquisition.",
    score: 0.44,
    sectionLabel: "Chapter 2",
    sourceRole: "reference",
    vectorScore: 0,
  },
  {
    academicDomain: "linguistics",
    alignmentScore: 0.43,
    author: "Patsy M. Lightbown and Nina Spada",
    canonicalWork: "How Languages are Learned (4th Edition)",
    chunkId: "hll-2",
    documentId: "doc-hll",
    documentTitle: "How Languages are Learned (4th Edition)",
    entityConsistencyScore: 0.37,
    excerpt:
      "The evidence reviewed here shows that learners benefit from rich exposure, interaction, and opportunities to notice patterns in the language.",
    matchedEntities: ["How Languages are Learned", "Lightbown", "Spada", "interaction"],
    pageEnd: 33,
    pageStart: 32,
    relevanceNote: "Relevant because it gives a second anchor point for the comparison.",
    score: 0.43,
    sectionLabel: "Chapter 2",
    sourceRole: "reference",
    vectorScore: 0,
  },
];

const bannedPhrases = [
  "retrieved passages",
  "fallback answer",
  "extractive mode",
  "corpus grounded",
  "supporting sources",
];

describe("academic query routing", () => {
  it("routes the Macbeth benchmark to literature instead of linguistics", async () => {
    const route = await classifyAcademicQuery({
      documents: macbethFixture.documents,
      question: macbethFixture.query,
      queryEmbedding: null,
      researchTask: "general-analysis",
    });

    expect(route.primaryDomain).toBe("literature");
    expect(route.candidateDomains).toEqual(["literature"]);
    expect(route.answerTemplate).toBe("literary-analysis");
    expect(route.entities).toContain("Macbeth");
  });

  it("keeps a literature-analysis template even when the prompt asks for MLA citations", async () => {
    const route = await classifyAcademicQuery({
      documents: macbethFixture.documents,
      question:
        "Using only the indexed corpus, analyze how Shakespeare presents moral ambiguity in Macbeth. Discuss Macbeth’s changing sense of heroism, include at least 3 short textual references, explain each reference closely, and end with MLA-style source citations.",
      queryEmbedding: null,
      researchTask: "general-analysis",
    });

    expect(route.primaryDomain).toBe("literature");
    expect(route.answerTemplate).toBe("literary-analysis");
  });

  it("still routes Macbeth to literature even when the available documents are from the wrong field", async () => {
    const route = await classifyAcademicQuery({
      documents: driftFixture.documents,
      question: driftFixture.query,
      queryEmbedding: null,
      researchTask: "general-analysis",
    });

    expect(route.primaryDomain).toBe("literature");
    expect(route.candidateDomains).not.toContain("linguistics");
  });

  it("keeps linguistics inside the candidate domains for explicit two-book comparisons", async () => {
    const route = await classifyAcademicQuery({
      documents: linguisticsComparisonDocuments,
      question:
        "Using only the indexed corpus, compare Susan Gass’s Second Language Acquisition with Lightbown and Spada’s How Languages are Learned (4th Edition). Identify 3 points of agreement and 2 differences about how second language learning happens. Include short quotations and end with MLA-style citations.",
      queryEmbedding: null,
      researchTask: "general-analysis",
    });

    expect(route.primaryDomain).toBe("linguistics");
    expect(route.answerTemplate).toBe("comparative-analysis");
    expect(route.candidateDomains).toContain("linguistics");
    expect(route.workEntities).toContain("Second Language Acquisition");
  });

  it("drops low-value lexical fragments from extracted entities for book comparisons", () => {
    const entities = extractQueryEntities(
      "Using only the indexed corpus, compare Susan Gass’s Second Language Acquisition with Lightbown and Spada’s How Languages are Learned (4th Edition). Include short quotations and MLA-style citations.",
      linguisticsComparisonDocuments,
    );

    expect(entities.entities).toContain("Second Language Acquisition");
    expect(entities.entities).toContain("How Languages are Learned (4th Edition)");
    expect(entities.entities).not.toContain("second");
    expect(entities.entities).not.toContain("learned");
    expect(entities.entities).not.toContain("citations");
  });
});

describe("quote validation and answer formatting", () => {
  it("builds a quote bank and rejects fabricated quotations", () => {
    const quoteBank = buildQuoteBank(sampleMacbethHits);
    const validation = validateAnswerQuotations(
      'Macbeth is called "brave Macbeth," but he is never described as "a stainless hero" in the evidence.',
      quoteBank,
    );

    expect(quoteBank.length).toBeGreaterThanOrEqual(3);
    expect(validation.valid).toBe(false);
    expect(validation.invalidQuotes).toContain("a stainless hero");
  });

  it("produces a literary fallback answer without banned internal phrases", () => {
    const answer = buildGroundedFallbackResponse(
      macbethFixture.query,
      "graduate",
      sampleMacbethHits,
      "general-analysis",
      {
        answerTemplate: "literary-analysis",
        candidateDomains: ["literature"],
        domainConfidence: 0.92,
        entities: ["Macbeth", "William Shakespeare", "heroism"],
        primaryDomain: "literature",
        queryIntent: "direct-answer",
        workEntities: ["Macbeth"],
      },
    );

    expect(answer).toContain("## Thesis");
    expect(answer).toContain("## Analysis");
    expect(answer).toContain("## Conclusion");

    for (const phrase of bannedPhrases) {
      expect(answer.toLowerCase()).not.toContain(phrase);
    }
  });

  it("produces a cleaner direct-answer fallback for named works", () => {
    const answer = buildGroundedFallbackResponse(
      "elaborate Susan Gass’s Second Language Acquisition",
      "graduate",
      sampleComparisonHits.slice(0, 2),
      "general-analysis",
      {
        answerTemplate: "direct-answer",
        candidateDomains: ["linguistics"],
        domainConfidence: 0.81,
        entities: ["Susan Gass", "Second Language Acquisition"],
        primaryDomain: "linguistics",
        queryIntent: "direct-answer",
        workEntities: ["Second Language Acquisition"],
      },
    );

    expect(answer).toContain("Second Language Acquisition is most useful here");
    expect(answer.toLowerCase()).not.toContain("susan, second");
  });

  it("accepts a primary-text-only Macbeth evidence packet when it has enough aligned quotations", () => {
    const report = assessAnswerability(
      {
        answerTemplate: "literary-analysis",
        candidateDomains: ["literature"],
        domainConfidence: 0.92,
        entities: ["Macbeth", "William Shakespeare", "heroism", "moral ambiguity"],
        primaryDomain: "literature",
        queryIntent: "direct-answer",
        workEntities: ["Macbeth"],
      },
      sampleMacbethHits,
      false,
    );

    expect(report.status).toBe("grounded");
    expect(report.abstained).toBe(false);
    expect(report.availableQuoteCount).toBeGreaterThanOrEqual(3);
  });

  it("allows a two-book comparative answer when lexical evidence exists but embeddings are absent", () => {
    const report = assessAnswerability(
      {
        answerTemplate: "comparative-analysis",
        candidateDomains: ["linguistics", "social-science", "methodology"],
        domainConfidence: 0.52,
        entities: [
          "Susan Gass",
          "Second Language Acquisition",
          "Lightbown",
          "Spada",
          "How Languages are Learned",
          "language learning",
        ],
        primaryDomain: "linguistics",
        queryIntent: "direct-answer",
        workEntities: [
          "Second Language Acquisition",
          "How Languages are Learned (4th Edition)",
        ],
      },
      sampleComparisonHits,
      false,
    );

    expect(report.status).toBe("partial");
    expect(report.abstained).toBe(false);
    expect(report.sourceCount).toBe(2);
  });

  it("allows a short two-book comparison when one validated hit exists for each named work", () => {
    const report = assessAnswerability(
      {
        answerTemplate: "comparative-analysis",
        candidateDomains: ["linguistics", "social-science", "methodology"],
        domainConfidence: 0.52,
        entities: [
          "Susan Gass",
          "Second Language Acquisition",
          "Lightbown",
          "Spada",
          "How Languages are Learned",
        ],
        primaryDomain: "linguistics",
        queryIntent: "direct-answer",
        workEntities: [
          "Second Language Acquisition",
          "How Languages are Learned (4th Edition)",
        ],
      },
      sampleComparisonHits.slice(0, 2),
      false,
    );

    expect(report.status).toBe("partial");
    expect(report.abstained).toBe(false);
    expect(report.sourceCount).toBe(2);
  });

  it("rejects a comparative answer when only one of the named works is represented", () => {
    const report = assessAnswerability(
      {
        answerTemplate: "comparative-analysis",
        candidateDomains: ["linguistics", "social-science", "methodology"],
        domainConfidence: 0.52,
        entities: [
          "Susan Gass",
          "Second Language Acquisition",
          "Lightbown",
          "Spada",
          "How Languages are Learned",
          "language learning",
        ],
        primaryDomain: "linguistics",
        queryIntent: "direct-answer",
        workEntities: [
          "Second Language Acquisition",
          "How Languages are Learned (4th Edition)",
        ],
      },
      sampleComparisonHits.filter((hit) => hit.documentId === "doc-sla"),
      false,
    );

    expect(report.status).toBe("insufficient");
    expect(report.abstained).toBe(true);
  });

  it("skips bibliography-like chunks when building a two-book comparison fallback", () => {
    const answer = buildGroundedFallbackResponse(
      "Using only the indexed corpus, compare Susan Gass’s Second Language Acquisition with Lightbown and Spada’s How Languages are Learned (4th Edition)",
      "undergraduate",
      [
        sampleComparisonHits[1],
        {
          ...sampleComparisonHits[0],
          chunkId: "sla-biblio",
          excerpt:
            "Levelt, W. J. M. (1989). Speaking: From Intention to Articulation. Cambridge, MA: MIT Press. Levenston, E. (1979). Second language acquisition: Issues and problems.",
          pageStart: 571,
          pageEnd: 571,
          relevanceNote:
            "Relevant because it directly addresses Second Language Acquisition within the comparison.",
          sectionLabel: "Unlabeled section",
        },
        sampleComparisonHits[0],
      ],
      "general-analysis",
      {
        answerTemplate: "comparative-analysis",
        candidateDomains: ["linguistics", "social-science", "methodology"],
        domainConfidence: 0.6,
        entities: [
          "Susan Gass",
          "Second Language Acquisition",
          "Lightbown",
          "Spada",
          "How Languages are Learned",
        ],
        primaryDomain: "linguistics",
        queryIntent: "general-analysis",
        workEntities: [
          "Second Language Acquisition",
          "How Languages are Learned (4th Edition)",
        ],
      },
    );

    expect(answer).toContain("How Languages are Learned (4th Edition)");
    expect(answer).toContain("Second Language Acquisition");
    expect(answer).not.toContain("Levelt, W. J. M.");
    expect(answer).toContain("input, interaction, and learner-internal processes");
  });

  it("allows a named-work direct answer when the requested book is strongly matched", () => {
    const report = assessAnswerability(
      {
        answerTemplate: "direct-answer",
        candidateDomains: ["linguistics"],
        domainConfidence: 0.74,
        entities: ["Susan Gass", "Second Language Acquisition", "second language acquisition"],
        primaryDomain: "linguistics",
        queryIntent: "direct-answer",
        workEntities: ["Second Language Acquisition"],
      },
      [
        {
          ...sampleComparisonHits[0],
          alignmentScore: 0.47,
          entityConsistencyScore: 0.58,
          score: 0.47,
        },
        {
          ...sampleComparisonHits[2],
          alignmentScore: 0.45,
          entityConsistencyScore: 0.51,
          score: 0.45,
        },
      ],
      true,
    );

    expect(report.status).toBe("partial");
    expect(report.abstained).toBe(false);
  });

  it("filters named-work routes away from unrelated books that only mention the concept", () => {
    const route: QueryRoute = {
      answerTemplate: "direct-answer",
      candidateDomains: ["linguistics"],
      domainConfidence: 0.74,
      entities: ["Susan Gass", "Second Language Acquisition", "second language acquisition"],
      primaryDomain: "linguistics",
      queryIntent: "direct-answer",
      workEntities: ["Second Language Acquisition"],
    };

    expect(
      candidateSupportsNamedWorkRoute(route, {
        author: "Susan M. Gass",
        canonicalAuthor: "Susan M. Gass",
        canonicalWork: "Second Language Acquisition",
        title: "Second Language Acquisition",
      }),
    ).toBe(true);

    expect(
      candidateSupportsNamedWorkRoute(route, {
        author: "Lia Litosseliti",
        canonicalAuthor: "Lia Litosseliti",
        canonicalWork: "Gender and Language: Theory and Practice",
        title: "Gender and Language: Theory and Practice",
      }),
    ).toBe(false);
  });

  it("returns a clean abstention message when evidence is insufficient", () => {
    const report: GroundingReport = {
      abstained: true,
      alignmentScore: 0,
      answerTemplate: "literary-analysis",
      availableQuoteCount: 0,
      domainConfidence: 0.93,
      entityOverlap: 0,
      matchedEntities: [],
      queryDomain: "literature",
      queryEntities: ["Macbeth", "William Shakespeare"],
      reason:
        "I cannot offer a reliable literary analysis yet because the current library does not contain enough directly relevant material on Macbeth.",
      rerankerUsed: false,
      sourceCount: 0,
      status: "insufficient",
      topScore: 0,
      validatedHitCount: 0,
    };

    const answer = buildInsufficientEvidenceResponse(macbethFixture.query, report);
    const fallbackGrounding = evaluateGrounding(macbethFixture.query, []);

    expect(answer.toLowerCase()).toContain("does not yet provide enough directly relevant evidence");
    expect(fallbackGrounding.status).toBe("insufficient");

    for (const phrase of bannedPhrases) {
      expect(answer.toLowerCase()).not.toContain(phrase);
    }
  });
});
