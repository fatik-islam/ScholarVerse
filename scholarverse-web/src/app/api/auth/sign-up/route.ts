import { NextResponse } from "next/server";
import { z } from "zod";

import {
  applySessionCookies,
  createServerInsforgeClient,
  isInsforgeConfigured,
} from "@/lib/insforge/server";

const signUpSchema = z.object({
  autoConfirm: z.boolean().optional(),
  email: z.string().email(),
  name: z.string().trim().min(2).max(120),
  password: z.string().min(6),
});

export async function POST(request: Request) {
  if (!isInsforgeConfigured()) {
    return NextResponse.json(
      { error: "InsForge is not configured." },
      { status: 503 },
    );
  }

  const payload = signUpSchema.parse(await request.json());
  const client = createServerInsforgeClient();

  if (!client) {
    return NextResponse.json(
      { error: "InsForge client is unavailable." },
      { status: 503 },
    );
  }

  const result = await client.auth.signUp({
    autoConfirm:
      process.env.NODE_ENV !== "production" ? payload.autoConfirm : undefined,
    email: payload.email,
    name: payload.name,
    password: payload.password,
  });

  if (result.error || !result.data) {
    return NextResponse.json(
      {
        error: result.error?.message ?? "ScholarVerse could not create the account.",
      },
      { status: 400 },
    );
  }

  if (!result.data.accessToken) {
    return NextResponse.json({
      ok: true,
      requiresVerification: true,
    });
  }

  const response = NextResponse.json({ ok: true });
  applySessionCookies(response, {
    accessToken: result.data.accessToken,
    refreshToken: result.data.refreshToken ?? null,
  });

  return response;
}
