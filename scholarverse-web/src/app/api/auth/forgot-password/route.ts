import { NextResponse } from "next/server";
import { z } from "zod";

import {
  createServerInsforgeClient,
  isInsforgeConfigured,
} from "@/lib/insforge/server";

const forgotPasswordSchema = z.object({
  email: z.string().email(),
});

export async function POST(request: Request) {
  if (!isInsforgeConfigured()) {
    return NextResponse.json(
      { error: "InsForge is not configured." },
      { status: 503 },
    );
  }

  const payload = forgotPasswordSchema.parse(await request.json());
  const client = createServerInsforgeClient();

  if (!client) {
    return NextResponse.json(
      { error: "InsForge client is unavailable." },
      { status: 503 },
    );
  }

  const origin = new URL(request.url).origin;
  const result = await client.auth.sendResetPasswordEmail({
    email: payload.email,
    redirectTo: `${origin}/?auth=reset-password`,
  });

  if (result.error) {
    return NextResponse.json(
      {
        error:
          result.error.message ??
          "ScholarVerse could not send the password reset email.",
      },
      { status: 400 },
    );
  }

  return NextResponse.json({
    ok: true,
    message: "If that email exists, a password reset link has been sent.",
  });
}
