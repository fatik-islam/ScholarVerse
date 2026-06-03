import { NextResponse } from "next/server";
import { z } from "zod";

import {
  createServerInsforgeClient,
  isInsforgeConfigured,
} from "@/lib/insforge/server";

const resetPasswordSchema = z.object({
  newPassword: z.string().min(6),
  token: z.string().min(1),
});

export async function POST(request: Request) {
  if (!isInsforgeConfigured()) {
    return NextResponse.json(
      { error: "InsForge is not configured." },
      { status: 503 },
    );
  }

  const payload = resetPasswordSchema.parse(await request.json());
  const client = createServerInsforgeClient();

  if (!client) {
    return NextResponse.json(
      { error: "InsForge client is unavailable." },
      { status: 503 },
    );
  }

  const result = await client.auth.resetPassword({
    newPassword: payload.newPassword,
    otp: payload.token,
  });

  if (result.error) {
    return NextResponse.json(
      {
        error:
          result.error.message ??
          "ScholarVerse could not update the password.",
      },
      { status: 400 },
    );
  }

  return NextResponse.json({
    ok: true,
    message: "Password updated. Sign in with your new password.",
    passwordReset: true,
  });
}
