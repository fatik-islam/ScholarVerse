import { NextResponse } from "next/server";
import { z } from "zod";

import { createAdminInsforgeClient } from "@/lib/insforge/server";
import {
  createChunkEmbeddings,
  getConfiguredEmbeddingModel,
  serializeVector,
} from "@/lib/scholarverse/embeddings";

const chunkSchema = z.object({
  chapter_title: z.string().nullable().optional(),
  chunk_index: z.number().int().nonnegative(),
  content: z.string().min(1),
  footnotes: z.array(z.string()).default([]),
  metadata: z.record(z.string(), z.unknown()).default({}),
  page_end: z.number().int().positive(),
  page_start: z.number().int().positive(),
  section_path: z.array(z.string()).default([]),
  source_locator: z.string().min(1),
  token_count: z.number().int().nonnegative(),
});

const callbackSchema = z.object({
  chunk_count: z.number().int().nonnegative(),
  chunks: z.array(chunkSchema).default([]),
  citations: z.array(z.string()).default([]),
  document_id: z.string().uuid(),
  duplicate_chunks: z.number().int().nonnegative(),
  error: z.string().optional(),
  ingestion_job_id: z.string().uuid(),
  job_id: z.string().min(1),
  metadata: z.record(z.string(), z.unknown()).default({}),
  page_count: z.number().int().nonnegative().default(0),
  status: z.enum(["completed", "failed"]),
  title: z.string().min(1),
  workspace_id: z.string().uuid(),
});

export async function POST(request: Request) {
  const expectedToken = process.env.INGESTION_CALLBACK_TOKEN;
  const authHeader = request.headers.get("authorization");

  if (expectedToken) {
    const receivedToken = authHeader?.replace(/^Bearer\s+/i, "");

    if (receivedToken !== expectedToken) {
      return NextResponse.json(
        { error: "Unauthorized ingestion callback." },
        { status: 401 },
      );
    }
  }

  const payload = callbackSchema.parse(await request.json());
  const admin = createAdminInsforgeClient();

  if (payload.status === "failed") {
    await admin.database
      .from("documents")
      .update({
        ingestion_status: "failed",
        metadata: {
          ...payload.metadata,
          last_error: payload.error ?? "Unknown ingestion failure",
        },
      })
      .eq("id", payload.document_id);
    await admin.database
      .from("ingestion_jobs")
      .update({
        error_message: payload.error ?? "Unknown ingestion failure",
        finished_at: new Date().toISOString(),
        stage: "failed",
        status: "failed",
      })
      .eq("id", payload.ingestion_job_id);

    return NextResponse.json({
      accepted: true,
      persisted: true,
      status: "failed",
    });
  }

  const currentDocument = await admin.database
    .from("documents")
    .select("metadata")
    .eq("id", payload.document_id)
    .single();

  if (currentDocument.error) {
    return NextResponse.json(
      { error: "ScholarVerse could not load the document before indexing." },
      { status: 500 },
    );
  }

  await admin.database.from("document_chunks").delete().eq("document_id", payload.document_id);

  const insertedChunks = await admin.database
    .from("document_chunks")
    .insert(
      payload.chunks.map((chunk) => ({
        chapter_title: chunk.chapter_title ?? null,
        content: chunk.content,
        document_id: payload.document_id,
        footnotes: chunk.footnotes,
        metadata: chunk.metadata,
        page_end: chunk.page_end,
        page_start: chunk.page_start,
        section_path: chunk.section_path,
        source_locator: chunk.source_locator,
        token_count: chunk.token_count,
        workspace_id: payload.workspace_id,
        chunk_index: chunk.chunk_index,
      })),
    )
    .select("chunk_index, id");

  if (insertedChunks.error) {
    return NextResponse.json(
      { error: "ScholarVerse could not persist indexed chunks." },
      { status: 500 },
    );
  }

  const embeddingVectors = await createChunkEmbeddings(
    payload.chunks.map((chunk) => chunk.content),
  ).catch(() => null);

  if (embeddingVectors?.length) {
    const chunkIdByIndex = new Map(
      (insertedChunks.data ?? []).map((row) => [row.chunk_index, row.id]),
    );
    const embeddingInsert = await admin.database.from("chunk_embeddings").insert(
      embeddingVectors
        .map((embedding, index) => {
          const chunkId = chunkIdByIndex.get(payload.chunks[index]?.chunk_index);

          if (!chunkId) {
            return null;
          }

          return {
            chunk_id: chunkId,
            embedding: serializeVector(embedding),
            embedding_model: getConfiguredEmbeddingModel(),
            workspace_id: payload.workspace_id,
          };
        })
        .filter((row): row is NonNullable<typeof row> => row !== null),
    );

    if (embeddingInsert.error) {
      return NextResponse.json(
        { error: "ScholarVerse could not persist chunk embeddings." },
        { status: 500 },
      );
    }
  }

  const firstChunk = payload.chunks[0];
  const mergedMetadata = {
    ...(currentDocument.data.metadata ?? {}),
    ...payload.metadata,
    citation_candidates: payload.citations,
    preview_page_end: firstChunk?.page_end ?? 1,
    preview_page_start: firstChunk?.page_start ?? 1,
    preview_quote: firstChunk?.content.slice(0, 280) ?? "",
    preview_section:
      firstChunk?.chapter_title ??
      firstChunk?.section_path?.join(" / ") ??
      "Indexed segment",
  };

  await admin.database
    .from("documents")
    .update({
      academic_domain:
        typeof payload.metadata.academic_domain === "string"
          ? payload.metadata.academic_domain
          : "other",
      academic_subdomain:
        typeof payload.metadata.academic_subdomain === "string"
          ? payload.metadata.academic_subdomain
          : null,
      abstract:
        typeof payload.metadata.abstract_excerpt === "string"
          ? payload.metadata.abstract_excerpt
          : null,
      canonical_author:
        typeof payload.metadata.canonical_author === "string"
          ? payload.metadata.canonical_author
          : null,
      canonical_work:
        typeof payload.metadata.canonical_work === "string"
          ? payload.metadata.canonical_work
          : null,
      ingestion_status: "ready",
      metadata: mergedMetadata,
      page_count: payload.page_count,
      source_role:
        typeof payload.metadata.source_role === "string"
          ? payload.metadata.source_role
          : "reference",
      trust_status:
        typeof payload.metadata.trust_status === "string"
          ? payload.metadata.trust_status
          : "reviewing",
    })
    .eq("id", payload.document_id);
  await admin.database
    .from("ingestion_jobs")
    .update({
      finished_at: new Date().toISOString(),
      stage: "completed",
      status: "ready",
    })
    .eq("id", payload.ingestion_job_id);

  return NextResponse.json({
    accepted: true,
    chunksPersisted: payload.chunks.length,
    embeddingsPersisted: embeddingVectors?.length ?? 0,
    persisted: true,
    status: "completed",
  });
}
