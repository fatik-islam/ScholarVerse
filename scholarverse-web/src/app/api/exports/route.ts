import { NextResponse } from "next/server";
import { z } from "zod";

import { createAdminInsforgeClient } from "@/lib/insforge/server";
import { buildExportPayload } from "@/lib/scholarverse/exports";
import {
  ensureWorkspaceContextForSession,
  getAuthenticatedSession,
} from "@/lib/scholarverse/repository";
import type {
  CitationRecord,
  CitationStyle,
  ConversationTurn,
  ExportFormat,
  ResearchNote,
} from "@/lib/scholarverse/types";

const exportSchema = z.object({
  conversationId: z.string().uuid(),
  format: z.enum(["bibliography", "bibtex", "research-brief"]),
  style: z.enum(["MLA", "APA", "Chicago"]).default("MLA"),
});

function asStyleMap(value: unknown, fallback: {
  APA: string;
  Chicago: string;
  MLA: string;
}) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return fallback;
  }

  return {
    APA:
      typeof (value as Record<string, unknown>).APA === "string"
        ? ((value as Record<string, string>).APA)
        : fallback.APA,
    Chicago:
      typeof (value as Record<string, unknown>).Chicago === "string"
        ? ((value as Record<string, string>).Chicago)
        : fallback.Chicago,
    MLA:
      typeof (value as Record<string, unknown>).MLA === "string"
        ? ((value as Record<string, string>).MLA)
        : fallback.MLA,
  };
}

export async function POST(request: Request) {
  const session = await getAuthenticatedSession();

  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const payload = exportSchema.parse(await request.json());
  const context = await ensureWorkspaceContextForSession(session);
  const admin = createAdminInsforgeClient();
  const conversation = await admin.database
    .from("conversations")
    .select("id, title")
    .eq("id", payload.conversationId)
    .eq("profile_id", context.profileId)
    .eq("workspace_id", context.workspaceId)
    .maybeSingle();

  if (conversation.error || !conversation.data) {
    return NextResponse.json(
      { error: "Conversation not found." },
      { status: 404 },
    );
  }

  const messageResponse = await admin.database
    .from("messages")
    .select("content, created_at, id, role, structured_sections")
    .eq("conversation_id", payload.conversationId)
    .order("created_at", { ascending: true });

  if (messageResponse.error) {
    return NextResponse.json(
      { error: "ScholarVerse could not load the conversation for export." },
      { status: 500 },
    );
  }

  const turns = (messageResponse.data ?? []).map<ConversationTurn>((message) => ({
    citations: [],
    content: String(message.content),
    createdAt: String(message.created_at),
    id: String(message.id),
    role: message.role === "assistant" ? "assistant" : "user",
    sections: Array.isArray(message.structured_sections)
      ? (message.structured_sections as ConversationTurn["sections"])
      : [],
  }));

  const messageIds = turns
    .filter((turn) => turn.role === "assistant")
    .map((turn) => turn.id);
  const citationResponse = messageIds.length
    ? await admin.database
        .from("message_citations")
        .select("chunk_id, locator, message_id, page_end, page_start, quote, style_map")
        .in("message_id", messageIds)
    : { data: [], error: null };

  if (citationResponse.error) {
    return NextResponse.json(
      { error: "ScholarVerse could not load citations for export." },
      { status: 500 },
    );
  }

  const chunkIds = [...new Set((citationResponse.data ?? []).map((row) => row.chunk_id))];
  const chunkResponse = chunkIds.length
    ? await admin.database
        .from("document_chunks")
        .select("document_id, id")
        .in("id", chunkIds)
    : { data: [], error: null };

  if (chunkResponse.error) {
    return NextResponse.json(
      { error: "ScholarVerse could not resolve citation chunks." },
      { status: 500 },
    );
  }

  const chunkToDocument = new Map(
    (chunkResponse.data ?? []).map((row) => [row.id as string, row.document_id as string]),
  );
  const documentIds = [...new Set([...chunkToDocument.values()])];
  const documentResponse = documentIds.length
    ? await admin.database
        .from("documents")
        .select("author, id, publication_year, title")
        .in("id", documentIds)
    : { data: [], error: null };

  if (documentResponse.error) {
    return NextResponse.json(
      { error: "ScholarVerse could not resolve citation sources." },
      { status: 500 },
    );
  }

  const documentsById = new Map(
    (documentResponse.data ?? []).map((row) => [
      row.id as string,
      {
        author: String(row.author),
        title: String(row.title),
        year: Number(row.publication_year ?? 0),
      },
    ]),
  );

  const citations = (citationResponse.data ?? []).flatMap<CitationRecord>((row) => {
    const documentId = chunkToDocument.get(row.chunk_id as string);
    const document = documentId ? documentsById.get(documentId) : null;

    if (!documentId || !document) {
      return [];
    }

    const fallbackStyleMap = {
      APA: `${document.author} (${document.year || "n.d."}). ${document.title}. Uploaded research source.`,
      Chicago: `${document.author}, ${document.title}, uploaded research source.`,
      MLA: `${document.author}. ${document.title}. Uploaded research source.`,
    };

    return [
      {
        author: document.author,
        documentId,
        id: `${row.message_id}-${row.chunk_id}`,
        locator: String(row.locator),
        pageEnd: Number(row.page_end),
        pageStart: Number(row.page_start),
        quote: String(row.quote),
        sourceTitle: document.title,
        styleMap: asStyleMap(row.style_map, fallbackStyleMap),
        trustState: "verified",
        year: document.year,
      },
    ];
  });

  const notesResponse = await admin.database
    .from("research_notes")
    .select("body, document_id, id, tags, title")
    .eq("workspace_id", context.workspaceId)
    .eq("profile_id", context.profileId)
    .order("updated_at", { ascending: false })
    .limit(12);

  if (notesResponse.error) {
    return NextResponse.json(
      { error: "ScholarVerse could not load notes for export." },
      { status: 500 },
    );
  }

  const notes = (notesResponse.data ?? []).map<ResearchNote>((note) => ({
    body: String(note.body),
    documentId: (note.document_id as string | null) ?? undefined,
    id: String(note.id),
    tag: Array.isArray(note.tags) ? String(note.tags[0] ?? "note") : "note",
    title: String(note.title),
  }));

  const exportPayload = buildExportPayload({
    citations,
    format: payload.format as ExportFormat,
    notes,
    style: payload.style as CitationStyle,
    turns,
  });

  await admin.database.from("citation_exports").insert({
    format: payload.format,
    metadata: {
      conversation_id: payload.conversationId,
      entry_count: citations.length,
      style: payload.style,
      title: conversation.data.title,
    },
    profile_id: context.profileId,
    workspace_id: context.workspaceId,
  });

  return NextResponse.json({
    content: exportPayload.content,
    contentType: exportPayload.contentType,
    fileName: `${conversation.data.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "scholarverse-export"}.${exportPayload.extension}`,
    ok: true,
  });
}
