import { NextRequest, NextResponse } from "next/server";

import { consumeRateLimit } from "@/lib/security/rate-limit";

function policy(request: NextRequest) {
  if (request.nextUrl.pathname.startsWith("/api/auth/")) {
    return { limit: 20, scope: "auth", windowSeconds: 15 * 60 };
  }

  if (request.nextUrl.pathname === "/api/chat") {
    return { limit: 30, scope: "chat", windowSeconds: 15 * 60 };
  }

  if (request.nextUrl.pathname.endsWith("/reindex")) {
    return { limit: 6, scope: "reindex", windowSeconds: 15 * 60 };
  }

  return { limit: 12, scope: "documents", windowSeconds: 15 * 60 };
}

export async function proxy(request: NextRequest) {
  if (request.method === "GET" || request.method === "HEAD" || request.method === "OPTIONS") {
    return NextResponse.next();
  }

  try {
    const result = await consumeRateLimit(request, policy(request));

    if (!result.allowed) {
      return NextResponse.json(
        { error: "Too many requests. Please try again shortly." },
        {
          headers: { "Retry-After": String(result.retry_after_seconds) },
          status: 429,
        },
      );
    }

    const response = NextResponse.next();
    response.headers.set("X-RateLimit-Remaining", String(result.remaining));
    return response;
  } catch {
    return NextResponse.json(
      { error: "Request protection is temporarily unavailable." },
      { status: 503 },
    );
  }
}

export const config = {
  matcher: [
    "/api/auth/:path*",
    "/api/chat",
    "/api/documents",
    "/api/admin/documents/:path*/reindex",
  ],
};
