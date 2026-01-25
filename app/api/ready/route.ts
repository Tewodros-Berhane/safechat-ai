import { NextResponse } from "next/server";
import { buildReadyPayload, checkDatabase } from "@/lib/health";
import {
  createRequestId,
  logError,
  withRequestId,
  withTiming,
} from "@/lib/observability";

export async function GET() {
  const requestId = createRequestId();
  const route = "GET /api/ready";
  const withId = <T,>(response: NextResponse<T>) => withRequestId(response, requestId);

  return withTiming(route, async () => {
    try {
      const checks = [await checkDatabase()];
      const payload = buildReadyPayload(checks);
      const status = payload.status === "ok" ? 200 : 503;
      return withId(NextResponse.json(payload, { status }));
    } catch (error) {
      logError(error, { requestId, route });
      return withId(
        NextResponse.json({ error: "Readiness check failed" }, { status: 500 })
      );
    }
  });
}
