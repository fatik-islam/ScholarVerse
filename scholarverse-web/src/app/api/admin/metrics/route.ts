import { NextResponse } from "next/server";

import {
  getAuthenticatedSession,
  getWorkspaceSnapshot,
} from "@/lib/scholarverse/repository";

export async function GET() {
  const session = await getAuthenticatedSession();
  const snapshot = await getWorkspaceSnapshot(session);

  if (!snapshot) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  return NextResponse.json({
    metrics: snapshot.adminMetrics,
    jobs: snapshot.ingestionJobs,
    runtimeConnections: snapshot.runtimeConnections,
  });
}
