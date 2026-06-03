import { NextResponse } from "next/server";

export async function GET() {
  return NextResponse.json({
    service: "scholarverse-web",
    status: "ok",
  });
}
