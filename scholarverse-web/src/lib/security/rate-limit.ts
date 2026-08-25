import "server-only";

import { createHash } from "node:crypto";

import { createAdminInsforgeClient } from "@/lib/insforge/server";

type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  retry_after_seconds: number;
};

function requestSubject(request: Request) {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const address = request.headers.get("x-real-ip") ?? forwarded ?? "unknown";
  const salt = process.env.RATE_LIMIT_SALT;

  if (!salt && process.env.NODE_ENV === "production") {
    throw new Error("RATE_LIMIT_SALT is not configured.");
  }

  return createHash("sha256")
    .update(`${salt ?? "scholarverse-development"}:${address}`)
    .digest("hex");
}

export async function consumeRateLimit(
  request: Request,
  options: { limit: number; scope: string; windowSeconds: number },
) {
  const admin = createAdminInsforgeClient();
  const response = await admin.database.rpc("scholarverse_consume_rate_limit", {
    requested_limit: options.limit,
    requested_scope: options.scope,
    requested_subject_hash: requestSubject(request),
    requested_window_seconds: options.windowSeconds,
  });

  if (response.error || !Array.isArray(response.data) || !response.data[0]) {
    throw new Error("The rate limiter is unavailable.");
  }

  return response.data[0] as RateLimitResult;
}
