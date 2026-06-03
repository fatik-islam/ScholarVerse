import { NextResponse } from "next/server";
import { z } from "zod";

import { createAdminInsforgeClient } from "@/lib/insforge/server";
import {
  ensureWorkspaceContextForSession,
  getAuthenticatedSession,
} from "@/lib/scholarverse/repository";

const updateDocumentSchema = z.object({
  trustStatus: z.enum(["draft", "reviewing", "verified"]),
});

export async function PATCH(
  request: Request,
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

  const payload = updateDocumentSchema.parse(await request.json());
  const { documentId } = await params;
  const admin = createAdminInsforgeClient();
  const update = await admin.database
    .from("documents")
    .update({
      trust_status: payload.trustStatus,
    })
    .eq("id", documentId)
    .eq("workspace_id", context.workspaceId)
    .select("id")
    .single();

  if (update.error || !update.data) {
    return NextResponse.json(
      { error: "ScholarVerse could not update the document trust state." },
      { status: 500 },
    );
  }

  return NextResponse.json({ ok: true });
}
