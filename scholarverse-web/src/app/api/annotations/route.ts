import { NextResponse } from "next/server";
import { z } from "zod";

import { createAdminInsforgeClient } from "@/lib/insforge/server";
import {
  ensureWorkspaceContextForSession,
  getAuthenticatedSession,
} from "@/lib/scholarverse/repository";

const createAnnotationSchema = z.object({
  color: z.string().trim().min(1).max(32).default("amber"),
  comment: z.string().trim().max(4000).optional().nullable(),
  documentId: z.string().uuid().optional().nullable(),
  pageNumber: z.number().int().positive().optional().nullable(),
  selectedText: z.string().trim().min(1).max(8000),
});

export async function POST(request: Request) {
  const session = await getAuthenticatedSession();

  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const payload = createAnnotationSchema.parse(await request.json());
  const context = await ensureWorkspaceContextForSession(session);
  const admin = createAdminInsforgeClient();
  const insert = await admin.database
    .from("annotations")
    .insert({
      color: payload.color,
      comment: payload.comment ?? null,
      document_id: payload.documentId ?? null,
      page_number: payload.pageNumber ?? null,
      profile_id: context.profileId,
      selected_text: payload.selectedText,
      workspace_id: context.workspaceId,
    })
    .select("id")
    .single();

  if (insert.error || !insert.data) {
    return NextResponse.json(
      { error: "ScholarVerse could not save the annotation." },
      { status: 500 },
    );
  }

  return NextResponse.json({ id: insert.data.id, ok: true });
}
