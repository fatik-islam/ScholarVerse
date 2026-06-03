import { NextResponse } from "next/server";
import { z } from "zod";

import {
  applySessionCookies,
  createAdminInsforgeClient,
} from "@/lib/insforge/server";
import {
  ensureWorkspaceContextForSession,
  getAuthenticatedSession,
} from "@/lib/scholarverse/repository";

const patchSchema = z.object({
  action: z.enum(["archive", "restore"]),
});

const conversationIdSchema = z.string().uuid();

async function resolveConversationParams(context: {
  params: Promise<{ conversationId: string }> | { conversationId: string };
}) {
  const params = await context.params;
  return conversationIdSchema.parse(params.conversationId);
}

export async function PATCH(
  request: Request,
  context: {
    params: Promise<{ conversationId: string }> | { conversationId: string };
  },
) {
  const session = await getAuthenticatedSession();

  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const conversationId = await resolveConversationParams(context);
  const payload = patchSchema.parse(await request.json());
  const workspace = await ensureWorkspaceContextForSession(session);
  const admin = createAdminInsforgeClient();
  const lookup = await admin.database
    .from("conversations")
    .select("id")
    .eq("id", conversationId)
    .eq("profile_id", workspace.profileId)
    .eq("workspace_id", workspace.workspaceId)
    .maybeSingle();

  if (lookup.error) {
    return NextResponse.json(
      { error: "ScholarVerse could not load the conversation." },
      { status: 500 },
    );
  }

  if (!lookup.data?.id) {
    return NextResponse.json({ error: "Conversation not found." }, { status: 404 });
  }

  const update = await admin.database
    .from("conversations")
    .update({
      archived_at:
        payload.action === "archive" ? new Date().toISOString() : null,
    })
    .eq("id", conversationId);

  if (update.error) {
    return NextResponse.json(
      { error: "ScholarVerse could not update the conversation." },
      { status: 500 },
    );
  }

  const response = NextResponse.json({
    action: payload.action,
    ok: true,
  });

  if (session.refreshed) {
    applySessionCookies(response, session);
  }

  return response;
}

export async function DELETE(
  _request: Request,
  context: {
    params: Promise<{ conversationId: string }> | { conversationId: string };
  },
) {
  const session = await getAuthenticatedSession();

  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const conversationId = await resolveConversationParams(context);
  const workspace = await ensureWorkspaceContextForSession(session);
  const admin = createAdminInsforgeClient();
  const deletion = await admin.database
    .from("conversations")
    .delete()
    .eq("id", conversationId)
    .eq("profile_id", workspace.profileId)
    .eq("workspace_id", workspace.workspaceId);

  if (deletion.error) {
    return NextResponse.json(
      { error: "ScholarVerse could not delete the conversation." },
      { status: 500 },
    );
  }

  const response = NextResponse.json({ ok: true });

  if (session.refreshed) {
    applySessionCookies(response, session);
  }

  return response;
}
