import { timingSafeEqual } from "node:crypto";

import { NextResponse } from "next/server";
import { z } from "zod";

import { createAdminInsforgeClient } from "@/lib/insforge/server";
import { logEvent } from "@/lib/observability/log";
import {
  createChunkEmbeddings,
  getConfiguredEmbeddingModel,
  serializeVector,
} from "@/lib/scholarverse/embeddings";

const MAX_CALLBACK_BYTES = 25 * 1024 * 1024;

class CallbackPayloadTooLargeError extends Error {}

async function readBoundedJson(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) {
    throw new SyntaxError("Missing callback body");
  }

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }

    totalBytes += value.byteLength;
    if (totalBytes > MAX_CALLBACK_BYTES) {
      await reader.cancel();
      throw new CallbackPayloadTooLargeError();
    }
    chunks.push(value);
  }

  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
}

const chunkSchema = z.object({
  chapter_title: z.string().max(500).nullable().optional(),
  chunk_index: z.number().int().nonnegative(),
  content: z.string().min(1).max(20_000),
  footnotes: z.array(z.string().max(1_000)).max(200).default([]),
  metadata: z.record(z.string(), z.unknown()).default({}),
  page_end: z.number().int().positive(),
  page_start: z.number().int().positive(),
  section_path: z.array(z.string().max(500)).max(24).default([]),
  source_locator: z.string().min(1).max(1_000),
  token_count: z.number().int().nonnegative().max(100_000),
});

const callbackSchema = z.object({
  chunk_count: z.number().int().nonnegative().max(10_000),
  chunks: z.array(chunkSchema).max(10_000).default([]),
  citations: z.array(z.string().max(2_000)).max(10_000).default([]),
  document_id: z.string().uuid(),
  duplicate_chunks: z.number().int().nonnegative(),
  error: z.string().max(8_000).optional(),
  ingestion_job_id: z.string().uuid(),
  job_id: z.string().min(1).max(500),
  metadata: z.record(z.string(), z.unknown()).default({}),
  page_count: z.number().int().nonnegative().max(1_000_000).default(0),
  status: z.enum(["completed", "failed"]),
  title: z.string().min(1).max(1_000),
  workspace_id: z.string().uuid(),
});

function tokenMatches(received: string | null, expected: string) {
  if (!received) {
    return false;
  }

  const left = Buffer.from(received);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

export async function POST(request: Request) {
  const requestId = crypto.randomUUID();
  const expectedToken = process.env.INGESTION_CALLBACK_TOKEN;

  if (!expectedToken) {
    return NextResponse.json(
      { error: "Ingestion callback credentials are not configured." },
      { status: 503 },
    );
  }

  const receivedToken = request.headers
    .get("authorization")
    ?.replace(/^Bearer\s+/i, "") ?? null;

  if (!tokenMatches(receivedToken, expectedToken)) {
    return NextResponse.json(
      { error: "Unauthorized ingestion callback." },
      { status: 401 },
    );
  }

  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > MAX_CALLBACK_BYTES) {
    return NextResponse.json({ error: "Callback payload is too large." }, { status: 413 });
  }

  let callbackBody: unknown;
  try {
    callbackBody = await readBoundedJson(request);
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof CallbackPayloadTooLargeError
            ? "Callback payload is too large."
            : "Invalid ingestion callback payload.",
      },
      { status: error instanceof CallbackPayloadTooLargeError ? 413 : 400 },
    );
  }

  const parsed = callbackSchema.safeParse(callbackBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid ingestion callback payload." }, { status: 400 });
  }

  const payload = parsed.data;
  if (payload.chunk_count !== payload.chunks.length) {
    return NextResponse.json({ error: "Chunk count does not match payload." }, { status: 400 });
  }

  const admin = createAdminInsforgeClient();
  const job = await admin.database
    .from("ingestion_jobs")
    .select("id")
    .eq("id", payload.ingestion_job_id)
    .eq("document_id", payload.document_id)
    .eq("workspace_id", payload.workspace_id)
    .maybeSingle();

  if (job.error || !job.data?.id) {
    return NextResponse.json(
      { error: "Ingestion job does not match the document and workspace." },
      { status: 409 },
    );
  }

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
      .eq("id", payload.document_id)
      .eq("workspace_id", payload.workspace_id);
    await admin.database
      .from("ingestion_jobs")
      .update({
        error_message: payload.error ?? "Unknown ingestion failure",
        finished_at: new Date().toISOString(),
        stage: "failed",
        status: "failed",
      })
      .eq("id", payload.ingestion_job_id)
      .eq("document_id", payload.document_id)
      .eq("workspace_id", payload.workspace_id);

    return NextResponse.json({ accepted: true, persisted: true, status: "failed" });
  }

  const embeddingVectors = await createChunkEmbeddings(
    payload.chunks.map((chunk) => chunk.content),
  ).catch(() => null);
  const chunks = payload.chunks.map((chunk, index) => ({
    ...chunk,
    embedding: embeddingVectors?.[index]
      ? serializeVector(embeddingVectors[index])
      : null,
  }));

  const committed = await admin.database.rpc("scholarverse_commit_ingestion", {
    requested_chunks: chunks,
    requested_citations: payload.citations,
    requested_document_id: payload.document_id,
    requested_embedding_model: getConfiguredEmbeddingModel(),
    requested_ingestion_job_id: payload.ingestion_job_id,
    requested_metadata: payload.metadata,
    requested_page_count: payload.page_count,
    requested_workspace_id: payload.workspace_id,
  });

  if (committed.error) {
    logEvent("error", "ingestion.commit.failed", {
      documentId: payload.document_id,
      requestId,
    });
    return NextResponse.json(
      { error: "ScholarVerse could not atomically commit the new index." },
      { status: 500 },
    );
  }

  logEvent("info", "ingestion.commit.completed", {
    chunkCount: payload.chunks.length,
    documentId: payload.document_id,
    requestId,
  });

  return NextResponse.json({
    accepted: true,
    chunksPersisted: payload.chunks.length,
    embeddingsPersisted: embeddingVectors?.length ?? 0,
    persisted: true,
    status: "completed",
  });
}
