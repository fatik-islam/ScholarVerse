import { NextResponse } from "next/server";
import { z } from "zod";

import {
  createServerInsforgeClient,
  isInsforgeConfigured,
} from "@/lib/insforge/server";

const exchangeResetPasswordTokenSchema = z.object({
  code: z.string().regex(/^\d{6}$/),
  email: z.string().email(),
});

export async function POST(request: Request) {
  if (!isInsforgeConfigured()) {
    return NextResponse.json(
      { error: "InsForge is not configured." },
      { status: 503 },
    );
  }

  const payload = exchangeResetPasswordTokenSchema.parse(await request.json());
  const client = createServerInsforgeClient();

  if (!client) {
    return NextResponse.json(
      { error: "InsForge client is unavailable." },
      { status: 503 },
    );
  }

  const result = await client.auth.exchangeResetPasswordToken({
    code: payload.code,
    email: payload.email,
  });

  if (result.error || !result.data?.token) {
    return NextResponse.json(
      {
        error:
          result.error?.message ??
          "ScholarVerse could not verify the reset code.",
      },
      { status: 400 },
    );
  }

  return NextResponse.json({
    message: "Reset code verified. Set your new password.",
    ok: true,
    resetToken: result.data.token,
  });
}
