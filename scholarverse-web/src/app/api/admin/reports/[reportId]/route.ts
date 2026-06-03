import { NextResponse } from "next/server";
import { z } from "zod";

import { createAdminInsforgeClient } from "@/lib/insforge/server";
import {
  ensureWorkspaceContextForSession,
  getAuthenticatedSession,
} from "@/lib/scholarverse/repository";

const updateReportSchema = z.object({
  resolutionStatus: z.enum(["open", "reviewing", "resolved", "dismissed"]),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ reportId: string }> },
) {
  const session = await getAuthenticatedSession();

  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const context = await ensureWorkspaceContextForSession(session);

  if (!context.canManageCorpus) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const payload = updateReportSchema.parse(await request.json());
  const { reportId } = await params;
  const admin = createAdminInsforgeClient();
  const update = await admin.database
    .from("hallucination_reports")
    .update({
      resolution_status: payload.resolutionStatus,
      reviewer_id: context.profileId,
    })
    .eq("id", reportId)
    .eq("workspace_id", context.workspaceId)
    .select("id")
    .single();

  if (update.error || !update.data) {
    return NextResponse.json(
      { error: "ScholarVerse could not update the report." },
      { status: 500 },
    );
  }

  return NextResponse.json({ ok: true });
}
