import { NextResponse } from "next/server";
import { buildReadyPayload, checkDatabase } from "@/lib/health";

export async function GET() {
  const checks = [await checkDatabase()];
  const payload = buildReadyPayload(checks);
  const status = payload.status === "ok" ? 200 : 503;
  return NextResponse.json(payload, { status });
}
