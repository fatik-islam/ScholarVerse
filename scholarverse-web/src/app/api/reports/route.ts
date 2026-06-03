import { NextResponse } from "next/server";
import { z } from "zod";

import { createAdminInsforgeClient } from "@/lib/insforge/server";
import {
  ensureWorkspaceContextForSession,
  getAuthenticatedSession,
} from "@/lib/scholarverse/repository";

const reportSchema = z.object({
  finding: z.string().trim().min(8).max(4000),
  messageId: z.string().uuid(),
  severity: z.enum(["warning", "major", "critical"]).default("warning"),
});

export async function POST(request: Request) {
  const session = await getAuthenticatedSession();

  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const payload = reportSchema.parse(await request.json());
  const context = await ensureWorkspaceContextForSession(session);
  const admin = createAdminInsforgeClient();
  const messageLookup = await admin.database
    .from("messages")
    .select("conversation_id, id")
    .eq("id", payload.messageId)
    .maybeSingle();

  if (messageLookup.error || !messageLookup.data?.id) {
    return NextResponse.json(
      { error: "Message not found." },
      { status: 404 },
    );
  }

  const conversationLookup = await admin.database
    .from("conversations")
    .select("id")
    .eq("id", messageLookup.data.conversation_id)
    .eq("workspace_id", context.workspaceId)
    .maybeSingle();

  if (conversationLookup.error || !conversationLookup.data?.id) {
    return NextResponse.json(
      { error: "Message is not available in this workspace." },
      { status: 404 },
    );
  }

  const insert = await admin.database
    .from("hallucination_reports")
    .insert({
      finding: payload.finding,
      message_id: payload.messageId,
      reviewer_id: context.profileId,
      severity: payload.severity,
      workspace_id: context.workspaceId,
    })
    .select("id")
    .single();

  if (insert.error || !insert.data) {
    return NextResponse.json(
      { error: "ScholarVerse could not create the report." },
      { status: 500 },
    );
  }

  return NextResponse.json({ id: insert.data.id, ok: true });
}
