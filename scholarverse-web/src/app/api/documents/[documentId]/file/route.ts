import { NextResponse } from "next/server";

import { createAdminInsforgeClient } from "@/lib/insforge/server";
import {
  ensureWorkspaceContextForSession,
  getAuthenticatedSession,
} from "@/lib/scholarverse/repository";

function resolveContentType(sourceType: string) {
  switch (sourceType) {
    case "PDF":
      return "application/pdf";
    case "DOCX":
      return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    case "EPUB":
      return "application/epub+zip";
    case "TXT":
    default:
      return "text/plain; charset=utf-8";
  }
}

export async function GET(
  _request: Request,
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
    .select("ingestion_status, source_type, storage_bucket, storage_path, title")
    .eq("id", documentId)
    .eq("workspace_id", context.workspaceId)
    .maybeSingle();

  if (documentResponse.error || !documentResponse.data?.storage_bucket || !documentResponse.data.storage_path) {
    return NextResponse.json({ error: "Document file not found." }, { status: 404 });
  }

  if (documentResponse.data.ingestion_status !== "ready" && !context.canManageCorpus) {
    return NextResponse.json({ error: "Document file not found." }, { status: 404 });
  }

  const download = await admin.storage
    .from(documentResponse.data.storage_bucket)
    .download(documentResponse.data.storage_path);

  if (download.error || !download.data) {
    return NextResponse.json(
      { error: "ScholarVerse could not open the source file." },
      { status: 502 },
    );
  }

  const fileBuffer = Buffer.from(await download.data.arrayBuffer());

  return new Response(fileBuffer, {
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Disposition": `inline; filename="${documentResponse.data.title.replace(/"/g, "")}"`,
      "Content-Type": resolveContentType(documentResponse.data.source_type),
    },
    status: 200,
  });
}
