export type CitationStyle = "APA" | "Chicago" | "MLA";
export type ResearchMode = "graduate" | "phd" | "undergraduate";
export type SourceType = "DOCX" | "EPUB" | "PDF" | "TXT";
export type TrustState = "draft" | "reviewing" | "verified";
export type GroundingStatus = "grounded" | "insufficient" | "partial";
export type AcademicDomain =
  | "legal"
  | "linguistics"
  | "literature"
  | "methodology"
  | "other"
  | "philosophy"
  | "scientific"
  | "social-science";
export type SourceRole =
  | "criticism"
  | "methodology"
  | "primary_text"
  | "reference";
export type AnswerTemplate =
  | "citation-only"
  | "comparative-analysis"
  | "direct-answer"
  | "literary-analysis"
  | "literature-review"
  | "methodology"
  | "summary"
  | "thesis-support";
export type ExportFormat = "bibliography" | "bibtex" | "research-brief";
export type ResearchTaskId =
  | "general-analysis"
  | "literature-review"
  | "thesis-topics"
  | "proposal-draft"
  | "methodology"
  | "research-gaps"
  | "viva-prep";
export type ResearchSectionKind =
  | "counterargument"
  | "evidence"
  | "interpretation"
  | "research-gap"
  | "thesis";

export type RuntimeConnection = {
  active: boolean;
  description: string;
  label: string;
};

export type ModelOption = {
  availability?: "configured" | "unavailable";
  description?: string;
  shortLabel?: string;
  host: string;
  label: string;
  purpose: "chat" | "embedding";
  value: string;
};

export type LibraryDocument = {
  academicDomain?: AcademicDomain;
  academicSubdomain?: string | null;
  abstract: string;
  author: string;
  canonicalAuthor?: string | null;
  canonicalWork?: string | null;
  citationMap: Record<CitationStyle, string>;
  discipline: string;
  focus: string[];
  id: string;
  ingestionStatus: "failed" | "indexing" | "processing" | "queued" | "ready";
  keywords?: string[];
  locationLabel: string;
  pageCount: number;
  pageEnd: number;
  pageStart: number;
  quote: string;
  sectionLabel: string;
  sourceRole?: SourceRole;
  sourceType: SourceType;
  title: string;
  trustState: TrustState;
  year: number;
};

export type RetrievalHit = {
  academicDomain?: AcademicDomain;
  alignmentScore?: number;
  author?: string;
  bm25Score?: number;
  canonicalAuthor?: string | null;
  canonicalWork?: string | null;
  chunkId: string;
  documentId: string;
  documentTitle: string;
  domainMatchScore?: number;
  entityConsistencyScore?: number;
  excerpt: string;
  matchedEntities?: string[];
  pageEnd: number;
  pageStart: number;
  relevanceNote?: string;
  score: number;
  sectionLabel: string;
  sourceRole?: SourceRole;
  titleAuthorWorkScore?: number;
  trustState?: TrustState;
  trustScore?: number;
  vectorScore?: number;
};

export type CitationRecord = {
  author: string;
  documentId: string;
  id: string;
  locator: string;
  matchedSnippet?: string;
  pageEnd: number;
  pageStart: number;
  quote: string;
  relevanceNote?: string;
  sourceTitle: string;
  styleMap: Record<CitationStyle, string>;
  trustState: TrustState;
  year: number;
};

export type QueryRoute = {
  answerTemplate: AnswerTemplate;
  candidateDomains: AcademicDomain[];
  domainConfidence: number;
  entities: string[];
  primaryDomain: AcademicDomain;
  queryIntent: ResearchTaskId | "direct-answer" | "summary";
  workEntities: string[];
};

export type QuoteBankEntry = {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  locator: string;
  pageEnd: number;
  pageStart: number;
  quote: string;
  relevanceNote: string;
};

export type GroundingReport = {
  abstained: boolean;
  alignmentScore: number;
  answerTemplate: AnswerTemplate;
  availableQuoteCount: number;
  domainConfidence: number;
  entityOverlap: number;
  matchedEntities: string[];
  queryDomain: AcademicDomain;
  queryEntities: string[];
  reason: string;
  rerankerUsed: boolean;
  sourceCount: number;
  status: GroundingStatus;
  topScore: number;
  validatedHitCount: number;
};

export type StructuredSection = {
  content: string;
  id: string;
  kind: ResearchSectionKind;
  title: string;
};

export type ConversationTurn = {
  citations: CitationRecord[];
  content: string;
  createdAt: string;
  id: string;
  grounding?: GroundingReport | null;
  model?: string;
  question?: string;
  retrievalHits?: RetrievalHit[];
  role: "assistant" | "user";
  sections: StructuredSection[];
  uncertainty?: string | null;
};

export type ResearchNote = {
  body: string;
  documentId?: string;
  id: string;
  tag: string;
  title: string;
};

export type AnnotationRecord = {
  color: string;
  comment?: string | null;
  createdAt: string;
  documentId?: string;
  documentTitle?: string;
  id: string;
  pageNumber?: number | null;
  selectedText: string;
};

export type HallucinationReportRecord = {
  createdAt: string;
  finding: string;
  id: string;
  messageId: string;
  messagePreview: string;
  resolutionStatus: string;
  severity: string;
};

export type ResearchTaskOption = {
  description: string;
  id: ResearchTaskId;
  label: string;
  placeholder: string;
  promptTemplate: string;
};

export type AdminMetric = {
  changeLabel: string;
  id: string;
  label: string;
  tone: "neutral" | "risk" | "strong";
  value: string;
};

export type IngestionJobPreview = {
  documentTitle: string;
  eta: string;
  id: string;
  stage: string;
  status: "failed" | "processing" | "queued";
};

export type ConversationSummary = {
  archivedAt: string | null;
  id: string;
  mode: ResearchMode;
  title: string;
  updatedAt: string;
};

export type WorkspaceSnapshot = {
  activityFeed: string[];
  adminMetrics: AdminMetric[];
  annotations: AnnotationRecord[];
  canManageCorpus: boolean;
  conversations: ConversationSummary[];
  defaultMode: ResearchMode;
  documents: LibraryDocument[];
  hallucinationReports: HallucinationReportRecord[];
  ingestionJobs: IngestionJobPreview[];
  initialConversationId: string | null;
  initialTurns: ConversationTurn[];
  models: ModelOption[];
  notes: ResearchNote[];
  querySuggestions: string[];
  runtimeConnections: RuntimeConnection[];
  selectedDocumentIds: string[];
  viewerRole: string;
};

export type ChatStreamChunk =
  | {
      type: "token";
      value: string;
    }
  | {
      citations: CitationRecord[];
      conversationId: string;
      grounding: GroundingReport;
      model: string;
      route: QueryRoute;
      sections: StructuredSection[];
      type: "final";
      uncertainty: string | null;
    }
  | {
      message: string;
      type: "error";
    };
