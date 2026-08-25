import { NextResponse } from "next/server";

import { createAdminInsforgeClient } from "@/lib/insforge/server";

type Check = { latencyMs: number; status: "ok" | "unavailable" };

async function timedCheck(operation: () => Promise<unknown>): Promise<Check> {
  const startedAt = Date.now();

  try {
    await Promise.race([
      operation(),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("Health check timeout")), 4_000),
      ),
    ]);
    return { latencyMs: Date.now() - startedAt, status: "ok" };
  } catch {
    return { latencyMs: Date.now() - startedAt, status: "unavailable" };
  }
}

export async function GET() {
  const checks: Record<string, Check> = {};

  checks.database = await timedCheck(async () => {
    const admin = createAdminInsforgeClient();
    const response = await admin.database.from("workspaces").select("id").limit(1);
    if (response.error) {
      throw new Error(response.error.message);
    }
  });

  const ingestionUrl = process.env.INGESTION_SERVICE_URL?.replace(/\/$/, "");
  if (ingestionUrl) {
    checks.ingestion = await timedCheck(async () => {
      const response = await fetch(`${ingestionUrl}/healthz`, { cache: "no-store" });
      if (!response.ok) {
        throw new Error("Ingestion health check failed");
      }
    });
  }

  const modelUrl = process.env.SELF_HOSTED_AI_BASE_URL?.replace(/\/$/, "");
  if (modelUrl) {
    checks.inference = await timedCheck(async () => {
      const response = await fetch(`${modelUrl}/models`, {
        cache: "no-store",
        headers: process.env.SELF_HOSTED_AI_API_KEY
          ? { Authorization: `Bearer ${process.env.SELF_HOSTED_AI_API_KEY}` }
          : undefined,
      });
      if (!response.ok) {
        throw new Error("Inference health check failed");
      }
    });
  }

  const healthy = Object.values(checks).every((check) => check.status === "ok");
  return NextResponse.json(
    {
      checks,
      service: "scholarverse-web",
      status: healthy ? "ok" : "degraded",
      timestamp: new Date().toISOString(),
    },
    { status: healthy ? 200 : 503 },
  );
}
