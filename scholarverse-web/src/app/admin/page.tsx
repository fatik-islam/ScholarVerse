import { redirect } from "next/navigation";

import { AdminDashboard } from "@/components/scholarverse/admin-dashboard";
import {
  getAuthenticatedSession,
  getWorkspaceSnapshot,
} from "@/lib/scholarverse/repository";

export default async function AdminPage() {
  const session = await getAuthenticatedSession();
  const snapshot = await getWorkspaceSnapshot(session);

  if (!snapshot) {
    redirect("/");
  }

  if (!snapshot.canManageCorpus) {
    redirect("/");
  }

  return <AdminDashboard snapshot={snapshot} />;
}
