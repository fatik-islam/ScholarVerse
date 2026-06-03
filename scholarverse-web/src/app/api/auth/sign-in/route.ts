import { NextResponse } from "next/server";
import { z } from "zod";

import {
  applySessionCookies,
  createServerInsforgeClient,
  isInsforgeConfigured,
} from "@/lib/insforge/server";

const signInSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
});

export async function POST(request: Request) {
  if (!isInsforgeConfigured()) {
    return NextResponse.json(
      { error: "InsForge is not configured." },
      { status: 503 },
    );
  }

  const payload = signInSchema.parse(await request.json());
  const client = createServerInsforgeClient();

  if (!client) {
    return NextResponse.json(
      { error: "InsForge client is unavailable." },
      { status: 503 },
    );
  }

  const result = await client.auth.signInWithPassword(payload);

  if (result.error || !result.data?.accessToken) {
    return NextResponse.json(
      {
        error: result.error?.message ?? "Invalid email or password.",
      },
      { status: 401 },
    );
  }

  const response = NextResponse.json({ ok: true });
  applySessionCookies(response, {
    accessToken: result.data.accessToken,
    refreshToken: result.data.refreshToken ?? null,
  });

  return response;
}
