import { NextResponse } from "next/server";

import { createAdminInsforgeClient } from "@/lib/insforge/server";
import {
  ensureWorkspaceContextForSession,
  getAuthenticatedSession,
} from "@/lib/scholarverse/repository";

function resolveMimeType(sourceType: string) {
  switch (sourceType) {
    case "PDF":
      return "application/pdf";
    case "DOCX":
      return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    case "EPUB":
      return "application/epub+zip";
    case "TXT":
    default:
      return "text/plain";
  }
}

function fallbackFileName(title: string, sourceType: string) {
  const extension = sourceType.toLowerCase();

  return `${title.replace(/[^a-zA-Z0-9._-]/g, "-") || "scholarverse-source"}.${extension}`;
}

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ documentId: string }> },
) {
  const session = await getAuthenticatedSession();

  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const context = await ensureWorkspaceContextForSession(session);

  if (!context.canManageCorpus) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const ingestionServiceUrl = process.env.INGESTION_SERVICE_URL;

  if (!ingestionServiceUrl) {
    return NextResponse.json(
      { error: "Ingestion service is not configured." },
      { status: 412 },
    );
  }

  const { documentId } = await params;
  const admin = createAdminInsforgeClient();
  const documentResponse = await admin.database
    .from("documents")
    .select(
      "author, discipline, id, metadata, source_type, storage_bucket, storage_path, title",
    )
    .eq("id", documentId)
    .eq("workspace_id", context.workspaceId)
    .maybeSingle();

  if (documentResponse.error || !documentResponse.data?.storage_bucket || !documentResponse.data.storage_path) {
    return NextResponse.json({ error: "Document not found." }, { status: 404 });
  }

  const originalFileName =
    typeof documentResponse.data.metadata?.original_file_name === "string"
      ? documentResponse.data.metadata.original_file_name
      : fallbackFileName(documentResponse.data.title, documentResponse.data.source_type);
  const download = await admin.storage
    .from(documentResponse.data.storage_bucket)
    .download(documentResponse.data.storage_path);

  if (download.error || !download.data) {
    return NextResponse.json(
      { error: "ScholarVerse could not reopen the stored source file." },
      { status: 502 },
    );
  }

  const jobInsert = await admin.database
    .from("ingestion_jobs")
    .insert({
      document_id: documentId,
      payload: {
        action: "reindex",
        source_type: documentResponse.data.source_type,
        title: documentResponse.data.title,
      },
      requested_by: context.profileId,
      stage: "queued",
      status: "queued",
      workspace_id: context.workspaceId,
    })
    .select("id")
    .single();

  if (jobInsert.error || !jobInsert.data) {
    return NextResponse.json(
      { error: "ScholarVerse could not create the reindex job." },
      { status: 500 },
    );
  }

  const file = new File([await download.data.arrayBuffer()], originalFileName, {
    type: resolveMimeType(documentResponse.data.source_type),
  });
  const forward = new FormData();
  forward.set("author", documentResponse.data.author);
  forward.set("citation_style", "MLA");
  forward.set("discipline", documentResponse.data.discipline);
  forward.set("document_id", documentId);
  forward.set("file", file);
  forward.set("ingestion_job_id", jobInsert.data.id);
  forward.set("source_type", documentResponse.data.source_type);
  forward.set("title", documentResponse.data.title);
  forward.set("workspace_id", context.workspaceId);

  if (process.env.SCHOLARVERSE_APP_URL) {
    forward.set(
      "callback_url",
      `${process.env.SCHOLARVERSE_APP_URL.replace(/\/$/, "")}/api/documents/callback`,
    );
  }

  if (process.env.INGESTION_CALLBACK_TOKEN) {
    forward.set("callback_token", process.env.INGESTION_CALLBACK_TOKEN);
  }

  const ingestionResponse = await fetch(
    `${ingestionServiceUrl.replace(/\/$/, "")}/ingestions`,
    {
      body: forward,
      cache: "no-store",
      method: "POST",
    },
  );

  if (!ingestionResponse.ok) {
    await admin.database
      .from("ingestion_jobs")
      .update({
        error_message: "The ingestion service rejected the reindex request.",
        finished_at: new Date().toISOString(),
        stage: "failed",
        status: "failed",
      })
      .eq("id", jobInsert.data.id);

    return NextResponse.json(
      { error: "The ingestion service rejected the reindex request." },
      { status: 502 },
    );
  }

  await admin.database
    .from("documents")
    .update({
      ingestion_status: "processing",
    })
    .eq("id", documentId);
  await admin.database
    .from("ingestion_jobs")
    .update({
      stage: "worker queued",
      started_at: new Date().toISOString(),
      status: "processing",
    })
    .eq("id", jobInsert.data.id);

  return NextResponse.json({ jobId: jobInsert.data.id, ok: true });
}
