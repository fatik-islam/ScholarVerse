import { NextResponse } from "next/server";
import { z } from "zod";

import { createAdminInsforgeClient } from "@/lib/insforge/server";
import {
  ensureWorkspaceContextForSession,
  getAuthenticatedSession,
} from "@/lib/scholarverse/repository";

const updateAnnotationSchema = z.object({
  color: z.string().trim().min(1).max(32).optional(),
  comment: z.string().trim().max(4000).nullable().optional(),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ annotationId: string }> },
) {
  const session = await getAuthenticatedSession();

  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const payload = updateAnnotationSchema.parse(await request.json());
  const context = await ensureWorkspaceContextForSession(session);
  const { annotationId } = await params;
  const admin = createAdminInsforgeClient();
  const update = await admin.database
    .from("annotations")
    .update({
      ...(payload.color ? { color: payload.color } : {}),
      ...(payload.comment !== undefined ? { comment: payload.comment } : {}),
    })
    .eq("id", annotationId)
    .eq("profile_id", context.profileId)
    .eq("workspace_id", context.workspaceId)
    .select("id")
    .single();

  if (update.error || !update.data) {
    return NextResponse.json(
      { error: "ScholarVerse could not update the annotation." },
      { status: 500 },
    );
  }

  return NextResponse.json({ ok: true });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ annotationId: string }> },
) {
  const session = await getAuthenticatedSession();

  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const context = await ensureWorkspaceContextForSession(session);
  const { annotationId } = await params;
  const admin = createAdminInsforgeClient();
  const deletion = await admin.database
    .from("annotations")
    .delete()
    .eq("id", annotationId)
    .eq("profile_id", context.profileId)
    .eq("workspace_id", context.workspaceId);

  if (deletion.error) {
    return NextResponse.json(
      { error: "ScholarVerse could not delete the annotation." },
      { status: 500 },
    );
  }

  return NextResponse.json({ ok: true });
}
