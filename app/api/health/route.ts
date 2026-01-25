import { NextResponse } from "next/server";
import { buildHealthPayload } from "@/lib/health";
import {
  createRequestId,
  logError,
  withRequestId,
  withTiming,
} from "@/lib/observability";

const startedAt = Date.now();

export async function GET() {
  const requestId = createRequestId();
  const route = "GET /api/health";
  const withId = <T,>(response: NextResponse<T>) => withRequestId(response, requestId);

  return withTiming(route, async () => {
    try {
      const payload = buildHealthPayload(startedAt);
      return withId(NextResponse.json(payload));
    } catch (error) {
      logError(error, { requestId, route });
      return withId(
        NextResponse.json({ error: "Health check failed" }, { status: 500 })
      );
    }
  });
}
