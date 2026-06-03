import { createHash, randomUUID } from "node:crypto";

import { NextResponse } from "next/server";

import { applySessionCookies, createAdminInsforgeClient } from "@/lib/insforge/server";
import {
  ensureWorkspaceContextForSession,
  getAuthenticatedSession,
} from "@/lib/scholarverse/repository";

const ALLOWED_TYPES = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/epub+zip",
  "text/plain",
]);

const ALLOWED_EXTENSIONS = [".pdf", ".docx", ".epub", ".txt"];
const MAX_FILE_SIZE_BYTES = 60 * 1024 * 1024;
const STORAGE_BUCKET = "scholarverse-documents";

function hasAllowedExtension(fileName: string) {
  const normalized = fileName.toLowerCase();

  return ALLOWED_EXTENSIONS.some((extension) => normalized.endsWith(extension));
}

function sanitizeFileName(fileName: string) {
  return fileName.replace(/[^a-zA-Z0-9._-]/g, "-");
}

export async function POST(request: Request) {
  const session = await getAuthenticatedSession();

  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const context = await ensureWorkspaceContextForSession(session);

  if (!context.canManageCorpus) {
    return NextResponse.json(
      { error: "Only corpus admins can upload sources to the global library." },
      { status: 403 },
    );
  }

  const formData = await request.formData();
  const file = formData.get("file");

  if (!(file instanceof File)) {
    return NextResponse.json(
      { error: "A source file is required." },
      { status: 400 },
    );
  }

  if (!ALLOWED_TYPES.has(file.type) && !hasAllowedExtension(file.name)) {
    return NextResponse.json(
      { error: "Only PDF, DOCX, EPUB, and TXT uploads are supported." },
      { status: 415 },
    );
  }

  if (file.size > MAX_FILE_SIZE_BYTES) {
    return NextResponse.json(
      { error: "Uploads must be 60 MB or smaller." },
      { status: 413 },
    );
  }

  const admin = createAdminInsforgeClient();
  const fileBuffer = Buffer.from(await file.arrayBuffer());
  const checksum = createHash("sha256").update(fileBuffer).digest("hex");
  const existing = await admin.database
    .from("documents")
    .select("id, title")
    .eq("checksum", checksum)
    .maybeSingle();

  if (!existing.error && existing.data?.id) {
    return NextResponse.json(
      {
        error: `This source already exists as "${existing.data.title}".`,
      },
      { status: 409 },
    );
  }

  const documentId = randomUUID();
  const safeFileName = sanitizeFileName(file.name);
  const storagePath = `workspaces/${context.workspaceId}/documents/${documentId}/${safeFileName}`;
  const upload = await admin.storage.from(STORAGE_BUCKET).upload(storagePath, file);

  if (upload.error) {
    return NextResponse.json(
      { error: "ScholarVerse could not store the uploaded file." },
      { status: 502 },
    );
  }

  const title = String(formData.get("title") || file.name).trim() || file.name;
  const author = String(formData.get("author") || "Unknown author").trim() || "Unknown author";
  const sourceType = String(formData.get("sourceType") || "PDF");
  const citationStyle = String(formData.get("citationStyle") || "MLA");
  const discipline = "Humanities";
  const documentInsert = await admin.database
    .from("documents")
    .insert({
      academic_domain: "other",
      academic_subdomain: null,
      author,
      canonical_author: author,
      canonical_work: title,
      checksum,
      discipline,
      id: documentId,
      ingestion_status: "queued",
      metadata: {
        citation_style: citationStyle,
        source_role: "reference",
        original_file_name: file.name,
      },
      source_role: "reference",
      source_type: sourceType,
      storage_bucket: STORAGE_BUCKET,
      storage_path: storagePath,
      title,
      uploaded_by: context.profileId,
      workspace_id: context.workspaceId,
    })
    .select("id")
    .single();

  if (documentInsert.error || !documentInsert.data) {
    return NextResponse.json(
      { error: "ScholarVerse could not create the document record." },
      { status: 500 },
    );
  }

  const jobInsert = await admin.database
    .from("ingestion_jobs")
    .insert({
      document_id: documentId,
      payload: {
        academic_domain: "other",
        author,
        canonical_author: author,
        canonical_work: title,
        citation_style: citationStyle,
        file_name: file.name,
        source_role: "reference",
        source_type: sourceType,
        title,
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
      { error: "ScholarVerse could not create the ingestion job." },
      { status: 500 },
    );
  }

  const ingestionServiceUrl = process.env.INGESTION_SERVICE_URL;

  if (!ingestionServiceUrl) {
    const response = NextResponse.json({
      documentId,
      jobId: jobInsert.data.id,
      status: "stored",
      title,
    });

    if (session.refreshed) {
      applySessionCookies(response, session);
    }

    return response;
  }

  const forward = new FormData();
  forward.set("author", author);
  forward.set("academic_domain", "other");
  forward.set("canonical_author", author);
  forward.set("canonical_work", title);
  forward.set("citation_style", citationStyle);
  forward.set("discipline", discipline);
  forward.set("document_id", documentId);
  forward.set("file", file);
  forward.set("ingestion_job_id", jobInsert.data.id);
  forward.set("source_role", "reference");
  forward.set("source_type", sourceType);
  forward.set("title", title);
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
      method: "POST",
      body: forward,
      cache: "no-store",
    },
  );

  if (!ingestionResponse.ok) {
    await admin.database
      .from("documents")
      .update({
        ingestion_status: "failed",
      })
      .eq("id", documentId);
    await admin.database
      .from("ingestion_jobs")
      .update({
        error_message: "The ingestion service rejected the upload.",
        finished_at: new Date().toISOString(),
        stage: "failed",
        status: "failed",
      })
      .eq("id", jobInsert.data.id);

    return NextResponse.json(
      { error: "The ingestion service rejected the upload." },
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

  const result = await ingestionResponse.json();
  const response = NextResponse.json({
    documentId,
    jobId: jobInsert.data.id,
    status: "queued",
    title,
    ...result,
  });

  if (session.refreshed) {
    applySessionCookies(response, session);
  }

  return response;
}
