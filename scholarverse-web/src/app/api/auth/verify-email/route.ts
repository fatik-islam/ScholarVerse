import { NextResponse } from "next/server";
import { z } from "zod";

import {
  applySessionCookies,
  createServerInsforgeClient,
  isInsforgeConfigured,
} from "@/lib/insforge/server";

const verifySchema = z.object({
  email: z.string().email(),
  otp: z.string().trim().min(4).max(12),
  password: z.string().min(6),
});

export async function POST(request: Request) {
  if (!isInsforgeConfigured()) {
    return NextResponse.json(
      { error: "InsForge is not configured." },
      { status: 503 },
    );
  }

  const payload = verifySchema.parse(await request.json());
  const client = createServerInsforgeClient();

  if (!client) {
    return NextResponse.json(
      { error: "InsForge client is unavailable." },
      { status: 503 },
    );
  }

  const verification = await client.auth.verifyEmail({
    email: payload.email,
    otp: payload.otp,
  });

  if (verification.error) {
    return NextResponse.json(
      { error: verification.error.message },
      { status: 400 },
    );
  }

  const signIn = await client.auth.signInWithPassword({
    email: payload.email,
    password: payload.password,
  });

  if (signIn.error || !signIn.data?.accessToken) {
    return NextResponse.json(
      { error: signIn.error?.message ?? "Email verified, but sign-in failed." },
      { status: 400 },
    );
  }

  const response = NextResponse.json({ ok: true });
  applySessionCookies(response, {
    accessToken: signIn.data.accessToken,
    refreshToken: signIn.data.refreshToken ?? null,
  });

  return response;
}
