import type { UserSchema } from "@insforge/sdk";

import {
  createAdminInsforgeClient,
  getOptionalAuthenticatedSession,
  type AuthenticatedSession,
} from "@/lib/insforge/server";
import { getConfiguredModelOptions } from "@/lib/scholarverse/models";
import {
  evaluateGrounding,
  parseStructuredSections,
} from "@/lib/scholarverse/retrieval";
import type {
  AdminMetric,
  AnnotationRecord,
  CitationRecord,
  CitationStyle,
  ConversationSummary,
  ConversationTurn,
  GroundingReport,
  HallucinationReportRecord,
  IngestionJobPreview,
  LibraryDocument,
  ResearchMode,
  ResearchNote,
  RetrievalHit,
  RuntimeConnection,
  TrustState,
  WorkspaceSnapshot,
} from "@/lib/scholarverse/types";

type WorkspaceContext = {
  academicLevel: string;
  canManageCorpus: boolean;
  displayName: string;
  profileId: string;
  role: string;
  workspaceId: string;
  workspaceName: string;
};

type DocumentRow = {
  academic_domain: string | null;
  academic_subdomain: string | null;
  abstract: string | null;
  author: string;
  canonical_author: string | null;
  canonical_work: string | null;
  created_at: string;
  discipline: string;
  id: string;
  ingestion_status: "failed" | "processing" | "queued" | "ready";
  metadata: Record<string, unknown> | null;
  page_count: number | null;
  publication_year: number | null;
  source_role: string | null;
  source_type: "DOCX" | "EPUB" | "PDF" | "TXT";
  storage_path: string | null;
  title: string;
  trust_status: string;
};

type MessageRow = {
  content: string;
  conversation_id: string;
  created_at: string;
  id: string;
  model_name: string | null;
  retrieval_context: unknown;
  role: "assistant" | "system" | "user";
  structured_sections: unknown;
};

type MessageCitationRow = {
  chunk_id: string;
  confidence: number | null;
  citation_text: string;
  locator: string;
  message_id: string;
  page_end: number;
  page_start: number;
  quote: string;
  style_map: Record<string, unknown> | null;
};

type ChunkLookupRow = {
  chapter_title: string | null;
  document_id: string;
  id: string;
  page_end: number;
  page_start: number;
  section_path: string[] | null;
};

type MetricCount = {
  count: number | null;
};

type ConversationRow = {
  archived_at: string | null;
  id: string;
  mode: string;
  selected_document_ids: string[] | null;
  title: string;
  updated_at: string;
};

type CountQuery = PromiseLike<MetricCount & { error?: { message: string } | null }> & {
  eq: (column: string, value: unknown) => CountQuery;
  in: (column: string, values: unknown[]) => CountQuery;
};

type AnnotationRow = {
  color: string;
  comment: string | null;
  created_at: string;
  document_id: string | null;
  id: string;
  page_number: number | null;
  selected_text: string;
};

type HallucinationReportRow = {
  created_at: string;
  finding: string;
  id: string;
  message_id: string;
  resolution_status: string;
  severity: string;
};

const DEFAULT_DISCIPLINE = "Humanities";
const GLOBAL_WORKSPACE_NAME = "ScholarVerse Core Corpus";
const GLOBAL_WORKSPACE_SLUG = "scholarverse-global-corpus";
const DEFAULT_ADMIN_EMAILS = ["syedfatikislamm@gmail.com"];

function normalizeEmail(value: string | null | undefined) {
  return value?.trim().toLowerCase() ?? "";
}

function getConfiguredAdminEmails() {
  const fromEnvironment = (process.env.SCHOLARVERSE_ADMIN_EMAILS ?? "")
    .split(",")
    .map((value) => normalizeEmail(value))
    .filter(Boolean);

  return new Set(
    fromEnvironment.length ? fromEnvironment : DEFAULT_ADMIN_EMAILS,
  );
}

function isCorpusAdminEmail(value: string | null | undefined) {
  return getConfiguredAdminEmails().has(normalizeEmail(value));
}

function mapAcademicLevelToMode(level: string | null | undefined): ResearchMode {
  if (level === "undergraduate") {
    return "undergraduate";
  }

  if (level === "phd" || level === "faculty") {
    return "phd";
  }

  return "graduate";
}

function normalizeTrustState(value: string | null | undefined): TrustState {
  if (value === "verified") {
    return "verified";
  }

  if (value === "draft") {
    return "draft";
  }

  return "reviewing";
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.filter((item): item is string => typeof item === "string");
}

function asObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }

  return value as Record<string, unknown>;
}

function buildCitationMap(document: {
  author: string;
  metadata?: Record<string, unknown> | null;
  publication_year?: number | null;
  title: string;
}) {
  const metadata = asObject(document.metadata);
  const year =
    typeof metadata.citation_year === "number"
      ? metadata.citation_year
      : document.publication_year;
  const yearLabel = year ? String(year) : "n.d.";
  const edition = typeof metadata.edition === "string" ? metadata.edition : null;

  const base = `${document.author}. ${document.title}.`;
  const editionSuffix = edition ? ` ${edition}.` : "";

  return {
    APA: `${document.author} (${yearLabel}). ${document.title}.${editionSuffix} Uploaded research source.`,
    Chicago: `${document.author}, ${document.title}${editionSuffix} uploaded research source, ${yearLabel}.`,
    MLA: `${base}${editionSuffix} Uploaded research source, ${yearLabel}.`,
  } satisfies Record<CitationStyle, string>;
}

function truncate(value: string, maxLength: number) {
  if (value.length <= maxLength) {
    return value;
  }

  return `${value.slice(0, maxLength - 1).trimEnd()}…`;
}

function deriveLocationLabel(document: DocumentRow) {
  if (document.storage_path) {
    return document.storage_path.split("/").slice(0, 3).join(" / ");
  }

  return document.discipline || DEFAULT_DISCIPLINE;
}

function mapDocumentRow(document: DocumentRow): LibraryDocument {
  const metadata = asObject(document.metadata);
  const previewQuote =
    typeof metadata.preview_quote === "string" ? metadata.preview_quote : "";
  const previewSection =
    typeof metadata.preview_section === "string"
      ? metadata.preview_section
      : "Indexed segment";
  const focus = asStringArray(metadata.focus);
  const pageStart =
    typeof metadata.preview_page_start === "number" ? metadata.preview_page_start : 1;
  const pageEnd =
    typeof metadata.preview_page_end === "number"
      ? metadata.preview_page_end
      : pageStart;

  return {
    academicDomain:
      document.academic_domain === "legal" ||
      document.academic_domain === "linguistics" ||
      document.academic_domain === "literature" ||
      document.academic_domain === "methodology" ||
      document.academic_domain === "other" ||
      document.academic_domain === "philosophy" ||
      document.academic_domain === "scientific" ||
      document.academic_domain === "social-science"
        ? document.academic_domain
        : undefined,
    academicSubdomain:
      document.academic_subdomain ??
      (typeof metadata.academic_subdomain === "string"
        ? metadata.academic_subdomain
        : null),
    abstract:
      document.abstract ||
      (typeof metadata.abstract_excerpt === "string"
        ? metadata.abstract_excerpt
        : "No abstract extracted yet."),
    author: document.author,
    canonicalAuthor:
      document.canonical_author ??
      (typeof metadata.canonical_author === "string"
        ? metadata.canonical_author
        : null),
    canonicalWork:
      document.canonical_work ??
      (typeof metadata.canonical_work === "string"
        ? metadata.canonical_work
        : null),
    citationMap: buildCitationMap(document),
    discipline: document.discipline,
    focus: focus.length ? focus : [document.discipline || DEFAULT_DISCIPLINE],
    id: document.id,
    ingestionStatus: document.ingestion_status,
    keywords: asStringArray(metadata.keywords),
    locationLabel: deriveLocationLabel(document),
    pageCount: document.page_count ?? 0,
    pageEnd,
    pageStart,
    quote: previewQuote,
    sectionLabel: previewSection,
    sourceRole:
      document.source_role === "criticism" ||
      document.source_role === "methodology" ||
      document.source_role === "primary_text" ||
      document.source_role === "reference"
        ? document.source_role
        : undefined,
    sourceType: document.source_type,
    title: document.title,
    trustState: normalizeTrustState(document.trust_status),
    year: document.publication_year ?? 0,
  };
}

function buildRuntimeConnections(): RuntimeConnection[] {
  return [
    {
      active: Boolean(
        process.env.NEXT_PUBLIC_INSFORGE_URL &&
          process.env.NEXT_PUBLIC_INSFORGE_ANON_KEY,
      ),
      description:
        "Authentication, metadata, chat history, notes, and storage persistence.",
      label: "InsForge backend",
    },
    {
      active: Boolean(process.env.SELF_HOSTED_AI_BASE_URL),
      description:
        "OpenAI-compatible self-hosted inference via vLLM or Ollama for local development.",
      label: "Self-hosted inference",
    },
    {
      active: Boolean(process.env.INGESTION_SERVICE_URL),
      description:
        "Redis-backed OCR and document intelligence workers for asynchronous ingestion.",
      label: "Ingestion workers",
    },
  ];
}

function buildInitialMetrics(counts: {
  citations: number;
  conversations: number;
  documents: number;
  reports: number;
}): AdminMetric[] {
  return [
    {
      changeLabel: `${counts.documents} ready`,
      id: "docs",
      label: "Indexed sources",
      tone: counts.documents > 0 ? "strong" : "neutral",
      value: String(counts.documents),
    },
    {
      changeLabel: `${counts.citations} linked`,
      id: "citations",
      label: "Traceable citations",
      tone: counts.citations > 0 ? "strong" : "neutral",
      value: String(counts.citations),
    },
    {
      changeLabel: `${counts.conversations} saved`,
      id: "conversations",
      label: "Stored chats",
      tone: counts.conversations > 0 ? "strong" : "neutral",
      value: String(counts.conversations),
    },
    {
      changeLabel: `${counts.reports} open`,
      id: "hallucination",
      label: "Hallucination reports",
      tone: counts.reports > 0 ? "risk" : "neutral",
      value: String(counts.reports),
    },
  ];
}

function buildActivityFeed(context: WorkspaceContext, documents: LibraryDocument[]) {
  const latest = documents[0];

  return [
    `${context.workspaceName} is ready for corpus-grounded chat.`,
    latest
      ? `Most recent source: ${latest.title}.`
      : "No sources have been uploaded yet.",
    `Current workspace role: ${context.role}.`,
  ];
}

function mapNoteRow(note: {
  body: string;
  document_id: string | null;
  id: string;
  tags: string[] | null;
  title: string;
}): ResearchNote {
  return {
    body: note.body,
    documentId: note.document_id ?? undefined,
    id: note.id,
    tag: note.tags?.[0] ?? "note",
    title: note.title,
  };
}

function mapAnnotationRow(
  annotation: AnnotationRow,
  documentsById: Map<string, LibraryDocument>,
): AnnotationRecord {
  const document = annotation.document_id
    ? documentsById.get(annotation.document_id)
    : undefined;

  return {
    color: annotation.color,
    comment: annotation.comment,
    createdAt: annotation.created_at,
    documentId: annotation.document_id ?? undefined,
    documentTitle: document?.title,
    id: annotation.id,
    pageNumber: annotation.page_number,
    selectedText: annotation.selected_text,
  };
}

function normalizeSections(value: unknown, content: string) {
  if (!Array.isArray(value)) {
    return parseStructuredSections(content);
  }

  return value
    .filter(
      (item): item is {
        content: string;
        id: string;
        kind: ConversationTurn["sections"][number]["kind"];
        title: string;
      } =>
        Boolean(
          item &&
            typeof item === "object" &&
            "content" in item &&
            "id" in item &&
            "kind" in item &&
            "title" in item,
        ),
    )
    .map((section) => ({
      content: String(section.content),
      id: String(section.id),
      kind: section.kind,
      title: String(section.title),
    }));
}

async function ensureWorkspaceContextForUser(user: UserSchema) {
  const admin = createAdminInsforgeClient();
  const normalizedEmail = normalizeEmail(user.email);
  const isCorpusAdmin = isCorpusAdminEmail(normalizedEmail);
  const displayName =
    user.profile?.name?.trim() ||
    user.email.split("@")[0] ||
    "ScholarVerse Researcher";

  const upsertProfile = await admin.database
    .from("profiles")
    .upsert(
      {
        academic_level: "graduate",
        discipline: DEFAULT_DISCIPLINE,
        display_name: displayName,
        id: user.id,
      },
      {
        onConflict: "id",
      },
    )
    .select("academic_level, display_name, id")
    .single();

  if (upsertProfile.error || !upsertProfile.data) {
    throw new Error("ScholarVerse could not initialize the user profile.");
  }

  const workspaceUpsert = await admin.database
    .from("workspaces")
    .upsert(
      {
        created_by: isCorpusAdmin ? user.id : null,
        focus_area: DEFAULT_DISCIPLINE,
        name: GLOBAL_WORKSPACE_NAME,
        slug: GLOBAL_WORKSPACE_SLUG,
      },
      {
        onConflict: "slug",
      },
    )
    .select("id, name")
    .single();

  if (workspaceUpsert.error || !workspaceUpsert.data) {
    throw new Error("ScholarVerse could not initialize the global corpus.");
  }

  const workspaceId = workspaceUpsert.data.id;
  const membership = await admin.database
    .from("workspace_members")
    .select("role")
    .eq("workspace_id", workspaceId)
    .eq("profile_id", user.id)
    .maybeSingle();

  const existingRole = membership.data?.role ?? null;
  const role =
    existingRole === "owner"
      ? "owner"
      : isCorpusAdmin
        ? "admin"
        : existingRole ?? "student";

  const memberUpsert = await admin.database.from("workspace_members").upsert(
    {
      profile_id: user.id,
      role,
      workspace_id: workspaceId,
    },
    {
      onConflict: "workspace_id,profile_id",
    },
  );

  if (memberUpsert.error) {
    throw new Error("ScholarVerse could not attach the user to the global corpus.");
  }

  const workspace = await admin.database
    .from("workspaces")
    .select("id, name")
    .eq("id", workspaceId)
    .single();

  if (workspace.error || !workspace.data) {
    throw new Error("ScholarVerse could not load the active workspace.");
  }

  return {
    academicLevel: upsertProfile.data.academic_level,
    canManageCorpus: role === "admin" || role === "owner",
    displayName: upsertProfile.data.display_name ?? displayName,
    profileId: user.id,
    role,
    workspaceId,
    workspaceName: workspace.data.name,
  } satisfies WorkspaceContext;
}

async function loadMetricCount(
  table: string,
  filters?: (query: CountQuery) => CountQuery,
) {
  const admin = createAdminInsforgeClient();
  let query = admin.database
    .from(table)
    .select("*", { count: "exact", head: true }) as unknown as CountQuery;

  if (filters) {
    query = filters(query);
  }

  const result = (await query) as MetricCount & { error?: { message: string } | null };

  if ("error" in result && result.error) {
    throw new Error(result.error.message);
  }

  return result.count ?? 0;
}

async function loadConversationTurns(
  conversationId: string,
  documentsById: Map<string, LibraryDocument>,
) {
  const admin = createAdminInsforgeClient();
  const messagesResponse = await admin.database
    .from("messages")
    .select(
      "content, conversation_id, created_at, id, model_name, retrieval_context, role, structured_sections",
    )
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true });

  if (messagesResponse.error) {
    throw new Error("ScholarVerse could not load the conversation messages.");
  }

  const messages = (messagesResponse.data ?? []) as MessageRow[];
  const messageIds = messages.map((message) => message.id);

  if (!messageIds.length) {
    return [] as ConversationTurn[];
  }

  const citationsResponse = await admin.database
    .from("message_citations")
    .select(
      "chunk_id, confidence, citation_text, locator, message_id, page_end, page_start, quote, style_map",
    )
    .in("message_id", messageIds);

  if (citationsResponse.error) {
    throw new Error("ScholarVerse could not load message citations.");
  }

  const citationRows = (citationsResponse.data ?? []) as MessageCitationRow[];
  const chunkIds = [...new Set(citationRows.map((citation) => citation.chunk_id))];
  const chunkLookup = new Map<string, ChunkLookupRow>();

  if (chunkIds.length) {
    const chunkResponse = await admin.database
      .from("document_chunks")
      .select("chapter_title, document_id, id, page_end, page_start, section_path")
      .in("id", chunkIds);

    if (chunkResponse.error) {
      throw new Error("ScholarVerse could not resolve citation chunk metadata.");
    }

    for (const row of (chunkResponse.data ?? []) as ChunkLookupRow[]) {
      chunkLookup.set(row.id, row);
    }
  }

  const citationsByMessage = new Map<string, CitationRecord[]>();

  for (const citationRow of citationRows) {
    const chunk = chunkLookup.get(citationRow.chunk_id);
    const document = chunk ? documentsById.get(chunk.document_id) : undefined;

    if (!chunk || !document) {
      continue;
    }

    const citations = citationsByMessage.get(citationRow.message_id) ?? [];
    citations.push({
      author: document.author,
      documentId: document.id,
      id: `${citationRow.message_id}-${citationRow.chunk_id}`,
      locator: citationRow.locator,
      pageEnd: citationRow.page_end,
      pageStart: citationRow.page_start,
      quote: citationRow.quote,
      sourceTitle: document.title,
      styleMap:
        (citationRow.style_map as Record<CitationStyle, string> | null) ??
        document.citationMap,
      trustState: document.trustState,
      year: document.year,
    });
    citationsByMessage.set(citationRow.message_id, citations);
  }

  return messages.map<ConversationTurn>((message, index) => {
    const retrievalHits = Array.isArray(message.retrieval_context)
      ? (message.retrieval_context as RetrievalHit[])
      : [];
    const previousUserTurn =
      index > 0 && messages[index - 1]?.role === "user"
        ? messages[index - 1]
        : null;
    const question = previousUserTurn?.content;
    const grounding: GroundingReport | null =
      message.role === "assistant" && question
        ? evaluateGrounding(question, retrievalHits)
        : null;

    return {
      citations: citationsByMessage.get(message.id) ?? [],
      content: message.content,
      createdAt: message.created_at,
      grounding,
      id: message.id,
      model: message.model_name ?? undefined,
      question,
      retrievalHits,
      role: message.role === "system" ? "assistant" : message.role,
      sections: normalizeSections(message.structured_sections, message.content),
      uncertainty:
        message.role === "assistant" && grounding && grounding.status !== "grounded"
          ? grounding.reason
          : null,
    };
  });
}

export async function getWorkspaceContext(session?: AuthenticatedSession | null) {
  const resolvedSession = session ?? (await getOptionalAuthenticatedSession());

  if (!resolvedSession?.user) {
    return null;
  }

  return ensureWorkspaceContextForUser(resolvedSession.user);
}

export async function getWorkspaceSnapshot(
  session?: AuthenticatedSession | null,
  options?: {
    conversationId?: string | null;
    startFresh?: boolean;
  },
): Promise<WorkspaceSnapshot | null> {
  const resolvedSession = session ?? (await getOptionalAuthenticatedSession());

  if (!resolvedSession?.user) {
    return null;
  }

  const admin = createAdminInsforgeClient();
  const context = await ensureWorkspaceContextForUser(resolvedSession.user);
  const documentsResponse = await admin.database
    .from("documents")
    .select(
      "academic_domain, academic_subdomain, abstract, author, canonical_author, canonical_work, created_at, discipline, id, ingestion_status, metadata, page_count, publication_year, source_role, source_type, storage_path, title, trust_status",
    )
    .eq("workspace_id", context.workspaceId)
    .order("created_at", { ascending: false });

  if (documentsResponse.error) {
    throw new Error("ScholarVerse could not load workspace documents.");
  }

  const documents = (documentsResponse.data ?? []) as DocumentRow[];
  const mappedDocuments = documents.map(mapDocumentRow);
  const documentsById = new Map(mappedDocuments.map((document) => [document.id, document]));
  const notesResponse = await admin.database
    .from("research_notes")
    .select("body, document_id, id, tags, title")
    .eq("workspace_id", context.workspaceId)
    .eq("profile_id", context.profileId)
    .order("updated_at", { ascending: false })
    .limit(24);

  if (notesResponse.error) {
    throw new Error("ScholarVerse could not load saved notes.");
  }

  const annotationsResponse = await admin.database
    .from("annotations")
    .select("color, comment, created_at, document_id, id, page_number, selected_text")
    .eq("workspace_id", context.workspaceId)
    .eq("profile_id", context.profileId)
    .order("created_at", { ascending: false })
    .limit(24);

  if (annotationsResponse.error) {
    throw new Error("ScholarVerse could not load saved annotations.");
  }

  const conversationsResponse = await admin.database
    .from("conversations")
    .select("archived_at, id, mode, selected_document_ids, title, updated_at")
    .eq("profile_id", context.profileId)
    .eq("workspace_id", context.workspaceId)
    .order("updated_at", { ascending: false })
    .limit(36);

  if (conversationsResponse.error) {
    throw new Error("ScholarVerse could not load conversation history.");
  }

  const conversations = (conversationsResponse.data ?? []) as ConversationRow[];
  const activeConversations = conversations.filter(
    (conversation) => !conversation.archived_at,
  );
  const activeConversation =
    (options?.conversationId
      ? conversations.find(
          (conversation) => conversation.id === options.conversationId,
        )
      : null) ??
    (options?.startFresh
      ? null
      : activeConversations[0] ??
        conversations[0] ??
        null) ??
    null;
  const conversationId = activeConversation?.id ?? null;
  const selectedDocumentIds = (activeConversation?.selected_document_ids ?? []).filter(
    (documentId) => documentsById.has(documentId),
  );
  const turns = conversationId
    ? await loadConversationTurns(conversationId, documentsById)
    : [];

  const hallucinationReports: HallucinationReportRecord[] = [];

  if (context.canManageCorpus) {
    const reportResponse = await admin.database
      .from("hallucination_reports")
      .select("created_at, finding, id, message_id, resolution_status, severity")
      .eq("workspace_id", context.workspaceId)
      .order("created_at", { ascending: false })
      .limit(24);

    if (reportResponse.error) {
      throw new Error("ScholarVerse could not load hallucination reports.");
    }

    const reportRows = (reportResponse.data ?? []) as HallucinationReportRow[];
    const reportMessageIds = [...new Set(reportRows.map((row) => row.message_id))];
    const reportMessageLookup = new Map<string, string>();

    if (reportMessageIds.length) {
      const reportMessages = await admin.database
        .from("messages")
        .select("content, id")
        .in("id", reportMessageIds);

      if (reportMessages.error) {
        throw new Error("ScholarVerse could not resolve hallucination report messages.");
      }

      for (const row of reportMessages.data ?? []) {
        reportMessageLookup.set(row.id as string, truncate(String(row.content ?? ""), 160));
      }
    }

    hallucinationReports.push(
      ...reportRows.map((report) => ({
        createdAt: report.created_at,
        finding: report.finding,
        id: report.id,
        messageId: report.message_id,
        messagePreview:
          reportMessageLookup.get(report.message_id) ??
          "Message preview unavailable.",
        resolutionStatus: report.resolution_status,
        severity: report.severity,
      })),
    );
  }

  const jobResponse = await admin.database
    .from("ingestion_jobs")
    .select("created_at, document_id, error_message, stage, status")
    .eq("workspace_id", context.workspaceId)
    .order("created_at", { ascending: false })
    .limit(8);

  if (jobResponse.error) {
    throw new Error("ScholarVerse could not load ingestion activity.");
  }

  const ingestionJobs = (jobResponse.data ?? []).map<IngestionJobPreview>((job) => {
    const document = job.document_id ? documentsById.get(job.document_id) : undefined;

    return {
      documentTitle: document?.title ?? "Untitled document",
      eta:
        job.status === "failed"
          ? truncate(job.error_message || "Processing failed.", 72)
          : job.status === "ready"
            ? "Indexed"
            : job.stage,
      id: `${job.document_id ?? "job"}-${job.created_at}`,
      stage: job.stage,
      status:
        job.status === "failed"
          ? "failed"
          : job.status === "queued"
            ? "queued"
            : "processing",
    };
  });

  const [documentCount, citationCount, conversationCount, reportCount] =
    await Promise.all([
      loadMetricCount("documents", (query) =>
        query.eq("workspace_id", context.workspaceId).eq("ingestion_status", "ready"),
      ),
      turns.length
        ? loadMetricCount("message_citations", (query) =>
            query.in(
              "message_id",
              turns.map((turn) => turn.id),
            ),
          )
        : Promise.resolve(0),
      Promise.resolve(activeConversations.length),
      loadMetricCount("hallucination_reports", (query) =>
        query.eq("workspace_id", context.workspaceId),
      ),
    ]);

  return {
    activityFeed: buildActivityFeed(context, mappedDocuments),
    adminMetrics: buildInitialMetrics({
      citations: citationCount,
      conversations: conversationCount,
      documents: documentCount,
      reports: reportCount,
    }),
    annotations: (annotationsResponse.data ?? []).map((annotation) =>
      mapAnnotationRow(annotation as AnnotationRow, documentsById),
    ),
    canManageCorpus: context.canManageCorpus,
    conversations: conversations.map<ConversationSummary>((conversation) => ({
      archivedAt: conversation.archived_at,
      id: conversation.id,
      mode:
        conversation.mode === "undergraduate" ||
        conversation.mode === "phd"
          ? conversation.mode
          : "graduate",
      title: conversation.title,
      updatedAt: conversation.updated_at,
    })),
    defaultMode: activeConversation?.mode
      ? (activeConversation.mode as ResearchMode)
      : mapAcademicLevelToMode(context.academicLevel),
    documents: mappedDocuments,
    hallucinationReports,
    ingestionJobs,
    initialConversationId: conversationId,
    initialTurns: turns,
    models: getConfiguredModelOptions(),
    notes: (notesResponse.data ?? []).map(mapNoteRow),
    querySuggestions: [],
    runtimeConnections: buildRuntimeConnections(),
    selectedDocumentIds,
    viewerRole: context.role,
  };
}

export async function getAuthenticatedSession() {
  return getOptionalAuthenticatedSession();
}

export async function ensureWorkspaceContextForSession(session: AuthenticatedSession) {
  return ensureWorkspaceContextForUser(session.user);
}
