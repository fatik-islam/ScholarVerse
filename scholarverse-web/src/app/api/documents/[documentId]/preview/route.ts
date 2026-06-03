import { NextResponse } from "next/server";

import {
  ensureWorkspaceContextForSession,
  getAuthenticatedSession,
} from "@/lib/scholarverse/repository";
import { createAdminInsforgeClient } from "@/lib/insforge/server";

function asObject(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }

  return value as Record<string, unknown>;
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ documentId: string }> },
) {
  const session = await getAuthenticatedSession();

  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const context = await ensureWorkspaceContextForSession(session);
  const { documentId } = await params;
  const admin = createAdminInsforgeClient();
  const documentResponse = await admin.database
    .from("documents")
    .select(
      "abstract, academic_domain, author, canonical_work, id, metadata, page_count, publication_year, source_role, source_type, storage_path, title, trust_status",
    )
    .eq("id", documentId)
    .eq("workspace_id", context.workspaceId)
    .maybeSingle();

  if (documentResponse.error || !documentResponse.data) {
    return NextResponse.json({ error: "Document not found." }, { status: 404 });
  }

  const metadata = asObject(documentResponse.data.metadata);
  const searchParams = new URL(request.url).searchParams;
  const focusPageStart = Number(
    searchParams.get("pageStart") ??
      metadata.preview_page_start ??
      1,
  );
  const focusPageEnd = Number(
    searchParams.get("pageEnd") ??
      metadata.preview_page_end ??
      focusPageStart,
  );

  let chunkResponse = await admin.database
    .from("document_chunks")
    .select(
      "chapter_title, content, id, page_end, page_start, section_path, source_locator",
    )
    .eq("document_id", documentId)
    .lte("page_start", focusPageEnd)
    .gte("page_end", focusPageStart)
    .order("page_start", { ascending: true })
    .limit(8);

  if (chunkResponse.error) {
    return NextResponse.json(
      { error: "ScholarVerse could not load document excerpts." },
      { status: 500 },
    );
  }

  if (!(chunkResponse.data ?? []).length) {
    chunkResponse = await admin.database
      .from("document_chunks")
      .select(
        "chapter_title, content, id, page_end, page_start, section_path, source_locator",
      )
      .eq("document_id", documentId)
      .order("page_start", { ascending: true })
      .limit(8);
  }

  if (chunkResponse.error) {
    return NextResponse.json(
      { error: "ScholarVerse could not load fallback excerpts." },
      { status: 500 },
    );
  }

  return NextResponse.json({
    academicDomain:
      typeof documentResponse.data.academic_domain === "string"
        ? documentResponse.data.academic_domain
        : null,
    abstract:
      documentResponse.data.abstract ||
      (typeof metadata.abstract_excerpt === "string"
        ? metadata.abstract_excerpt
        : "No abstract extracted yet."),
    author: documentResponse.data.author,
    canonicalWork:
      typeof documentResponse.data.canonical_work === "string"
        ? documentResponse.data.canonical_work
        : null,
    documentId: documentResponse.data.id,
    downloadUrl: `/api/documents/${documentId}/file`,
    focusPageEnd,
    focusPageStart,
    pageCount: documentResponse.data.page_count ?? 0,
    relevanceExplanation:
      typeof metadata.canonical_work === "string"
        ? `Relevant because it contains evidence from ${metadata.canonical_work}.`
        : typeof documentResponse.data.canonical_work === "string"
          ? `Relevant because it contains evidence from ${documentResponse.data.canonical_work}.`
          : "Relevant because it contains evidence used in the answer.",
    sourceRole:
      typeof documentResponse.data.source_role === "string"
        ? documentResponse.data.source_role
        : null,
    sourceType: documentResponse.data.source_type,
    title: documentResponse.data.title,
    trustStatus: documentResponse.data.trust_status,
    year: documentResponse.data.publication_year ?? null,
    excerpts: (chunkResponse.data ?? []).map((chunk) => ({
      chapterTitle: chunk.chapter_title,
      content: chunk.content,
      id: chunk.id,
      pageEnd: chunk.page_end,
      pageStart: chunk.page_start,
      sectionLabel:
        chunk.chapter_title ||
        chunk.section_path?.join(" / ") ||
        chunk.source_locator,
    })),
  });
}
