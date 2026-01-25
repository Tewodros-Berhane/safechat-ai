import { NextResponse } from "next/server";
import { buildHealthPayload } from "@/lib/health";

const startedAt = Date.now();

export async function GET() {
  const payload = buildHealthPayload(startedAt);
  return NextResponse.json(payload);
}
