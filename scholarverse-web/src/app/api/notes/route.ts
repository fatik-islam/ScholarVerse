import { NextResponse } from "next/server";
import { z } from "zod";

import { createAdminInsforgeClient } from "@/lib/insforge/server";
import {
  ensureWorkspaceContextForSession,
  getAuthenticatedSession,
} from "@/lib/scholarverse/repository";

const createNoteSchema = z.object({
  body: z.string().trim().min(1).max(12000),
  documentId: z.string().uuid().optional().nullable(),
  tag: z.string().trim().max(80).optional(),
  title: z.string().trim().min(1).max(180),
});

export async function POST(request: Request) {
  const session = await getAuthenticatedSession();

  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const payload = createNoteSchema.parse(await request.json());
  const context = await ensureWorkspaceContextForSession(session);
  const admin = createAdminInsforgeClient();
  const insert = await admin.database
    .from("research_notes")
    .insert({
      body: payload.body,
      document_id: payload.documentId ?? null,
      profile_id: context.profileId,
      tags: payload.tag ? [payload.tag] : [],
      title: payload.title,
      workspace_id: context.workspaceId,
    })
    .select("id")
    .single();

  if (insert.error || !insert.data) {
    return NextResponse.json(
      { error: "ScholarVerse could not save the note." },
      { status: 500 },
    );
  }

  return NextResponse.json({ id: insert.data.id, ok: true });
}
