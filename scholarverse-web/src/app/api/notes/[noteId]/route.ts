import { NextResponse } from "next/server";
import { z } from "zod";

import { createAdminInsforgeClient } from "@/lib/insforge/server";
import {
  ensureWorkspaceContextForSession,
  getAuthenticatedSession,
} from "@/lib/scholarverse/repository";

const updateNoteSchema = z.object({
  body: z.string().trim().min(1).max(12000).optional(),
  documentId: z.string().uuid().nullable().optional(),
  tag: z.string().trim().max(80).nullable().optional(),
  title: z.string().trim().min(1).max(180).optional(),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ noteId: string }> },
) {
  const session = await getAuthenticatedSession();

  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const payload = updateNoteSchema.parse(await request.json());
  const context = await ensureWorkspaceContextForSession(session);
  const { noteId } = await params;
  const admin = createAdminInsforgeClient();
  const update = await admin.database
    .from("research_notes")
    .update({
      ...(payload.body ? { body: payload.body } : {}),
      ...(payload.documentId !== undefined ? { document_id: payload.documentId } : {}),
      ...(payload.tag !== undefined ? { tags: payload.tag ? [payload.tag] : [] } : {}),
      ...(payload.title ? { title: payload.title } : {}),
    })
    .eq("id", noteId)
    .eq("profile_id", context.profileId)
    .eq("workspace_id", context.workspaceId)
    .select("id")
    .single();

  if (update.error || !update.data) {
    return NextResponse.json(
      { error: "ScholarVerse could not update the note." },
      { status: 500 },
    );
  }

  return NextResponse.json({ ok: true });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ noteId: string }> },
) {
  const session = await getAuthenticatedSession();

  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const context = await ensureWorkspaceContextForSession(session);
  const { noteId } = await params;
  const admin = createAdminInsforgeClient();
  const deletion = await admin.database
    .from("research_notes")
    .delete()
    .eq("id", noteId)
    .eq("profile_id", context.profileId)
    .eq("workspace_id", context.workspaceId);

  if (deletion.error) {
    return NextResponse.json(
      { error: "ScholarVerse could not delete the note." },
      { status: 500 },
    );
  }

  return NextResponse.json({ ok: true });
}
