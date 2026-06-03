import { NextResponse } from "next/server";
import { z } from "zod";

import { createAdminInsforgeClient } from "@/lib/insforge/server";
import { getWorkspaceContext } from "@/lib/scholarverse/repository";
import {
  createChunkEmbeddings,
  getConfiguredEmbeddingModel,
  isEmbeddingRuntimeConfigured,
  serializeVector,
} from "@/lib/scholarverse/embeddings";

const requestSchema = z.object({
  limit: z.number().int().positive().max(96).optional(),
});

type BackfillChunkRow = {
  chunk_index: number;
  content: string;
  document_id: string;
  id: string;
  workspace_id: string;
};

const CHUNK_PAGE_SIZE = 1000;

function extractAdminKey(request: Request) {
  const authorization = request.headers.get("authorization");

  if (authorization?.match(/^Bearer\s+/i)) {
    return authorization.replace(/^Bearer\s+/i, "").trim();
  }

  return request.headers.get("x-api-key")?.trim() ?? null;
}

async function isAuthorized(request: Request) {
  const expectedKey = process.env.INSFORGE_API_KEY;
  const providedKey = extractAdminKey(request);

  if (expectedKey && providedKey === expectedKey) {
    return true;
  }

  const context = await getWorkspaceContext();

  return Boolean(context && (context.role === "admin" || context.role === "owner"));
}

async function loadAllChunks(admin: ReturnType<typeof createAdminInsforgeClient>) {
  const rows: BackfillChunkRow[] = [];
  let offset = 0;

  while (true) {
    const page = await admin.database
      .from("document_chunks")
      .select("chunk_index, content, document_id, id, workspace_id")
      .order("document_id", { ascending: true })
      .order("chunk_index", { ascending: true })
      .range(offset, offset + CHUNK_PAGE_SIZE - 1);

    if (page.error) {
      throw new Error("ScholarVerse could not load chunks for embedding backfill.");
    }

    const batch = (page.data ?? []) as BackfillChunkRow[];
    rows.push(...batch);

    if (batch.length < CHUNK_PAGE_SIZE) {
      break;
    }

    offset += CHUNK_PAGE_SIZE;
  }

  return rows;
}

async function loadEmbeddedChunkIds(
  admin: ReturnType<typeof createAdminInsforgeClient>,
  embeddingModel: string,
) {
  const ids = new Set<string>();
  let offset = 0;

  while (true) {
    const page = await admin.database
      .from("chunk_embeddings")
      .select("chunk_id")
      .eq("embedding_model", embeddingModel)
      .order("chunk_id", { ascending: true })
      .range(offset, offset + CHUNK_PAGE_SIZE - 1);

    if (page.error) {
      throw new Error("ScholarVerse could not inspect existing chunk embeddings.");
    }

    const batch = page.data ?? [];

    for (const row of batch) {
      if (typeof row.chunk_id === "string") {
        ids.add(row.chunk_id);
      }
    }

    if (batch.length < CHUNK_PAGE_SIZE) {
      break;
    }

    offset += CHUNK_PAGE_SIZE;
  }

  return ids;
}

export async function POST(request: Request) {
  if (!(await isAuthorized(request))) {
    return NextResponse.json(
      { error: "Unauthorized embedding backfill request." },
      { status: 401 },
    );
  }

  if (!isEmbeddingRuntimeConfigured()) {
    return NextResponse.json(
      { error: "Embedding runtime is not configured in production." },
      { status: 500 },
    );
  }

  const body = request.headers.get("content-length")
    ? requestSchema.parse(await request.json())
    : {};
  const limit = body.limit ?? 32;
  const embeddingModel = getConfiguredEmbeddingModel();
  const admin = createAdminInsforgeClient();
  let allChunks: BackfillChunkRow[] = [];

  try {
    allChunks = await loadAllChunks(admin);
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "ScholarVerse could not load chunks for embedding backfill.",
      },
      { status: 500 },
    );
  }

  if (!allChunks.length) {
    return NextResponse.json({
      completed: true,
      embeddedCount: 0,
      model: embeddingModel,
      processedCount: 0,
      remainingCount: 0,
      totalChunks: 0,
    });
  }

  let embeddedIds = new Set<string>();

  try {
    embeddedIds = await loadEmbeddedChunkIds(admin, embeddingModel);
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "ScholarVerse could not inspect existing chunk embeddings.",
      },
      { status: 500 },
    );
  }

  const missingChunks = allChunks.filter((chunk) => !embeddedIds.has(chunk.id));
  const batch = missingChunks.slice(0, limit);

  if (!batch.length) {
    return NextResponse.json({
      completed: true,
      embeddedCount: embeddedIds.size,
      model: embeddingModel,
      processedCount: 0,
      remainingCount: 0,
      totalChunks: allChunks.length,
    });
  }

  let vectors: number[][] | null = null;

  try {
    vectors = await createChunkEmbeddings(batch.map((chunk) => chunk.content));
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "ScholarVerse could not create embeddings for the current batch.",
      },
      { status: 502 },
    );
  }

  if (!vectors?.length || vectors.length !== batch.length) {
    return NextResponse.json(
      { error: "The embedding provider returned an incomplete batch." },
      { status: 502 },
    );
  }

  const upsert = await admin.database.from("chunk_embeddings").upsert(
    batch.map((chunk, index) => ({
      chunk_id: chunk.id,
      embedding: serializeVector(vectors[index]),
      embedding_model: embeddingModel,
      workspace_id: chunk.workspace_id,
    })),
    {
      onConflict: "chunk_id,embedding_model",
    },
  );

  if (upsert.error) {
    return NextResponse.json(
      { error: "ScholarVerse could not persist the embedding backfill batch." },
      { status: 500 },
    );
  }

  return NextResponse.json({
    completed: missingChunks.length <= batch.length,
    embeddedCount: embeddedIds.size + batch.length,
    model: embeddingModel,
    processedCount: batch.length,
    remainingCount: Math.max(0, missingChunks.length - batch.length),
    totalChunks: allChunks.length,
  });
}
