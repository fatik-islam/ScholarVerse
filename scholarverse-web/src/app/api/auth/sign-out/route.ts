import { NextResponse } from "next/server";

import {
  clearSessionCookies,
  createServerInsforgeClient,
} from "@/lib/insforge/server";

export async function POST() {
  const client = createServerInsforgeClient();

  if (client) {
    await client.auth.signOut();
  }

  const response = NextResponse.json({ ok: true });
  clearSessionCookies(response);

  return response;
}
