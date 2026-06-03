import { AuthScreen } from "@/components/scholarverse/auth-screen";
import { ScholarWorkspace } from "@/components/scholarverse/workspace";
import { isInsforgeConfigured } from "@/lib/insforge/server";
import {
  getAuthenticatedSession,
  getWorkspaceSnapshot,
} from "@/lib/scholarverse/repository";

type HomeProps = {
  searchParams?: Promise<{
    conversation?: string | string[] | undefined;
  }>;
};

export default async function Home({ searchParams }: HomeProps) {
  const session = await getAuthenticatedSession();
  const resolvedSearchParams = searchParams ? await searchParams : undefined;
  const conversationId =
    typeof resolvedSearchParams?.conversation === "string"
      ? resolvedSearchParams.conversation
      : null;
  const snapshot = await getWorkspaceSnapshot(session, {
    conversationId,
    startFresh: !conversationId,
  });

  if (!snapshot) {
    return <AuthScreen enabled={isInsforgeConfigured()} />;
  }

  const workspaceKey = [
    conversationId ?? "new",
    snapshot.initialConversationId ?? "new",
    snapshot.conversations[0]?.updatedAt ?? "none",
  ].join(":");

  return <ScholarWorkspace key={workspaceKey} snapshot={snapshot} />;
}
