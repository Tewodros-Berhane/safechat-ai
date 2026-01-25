import { NextResponse } from "next/server";
import { processModerationJob, type ModerationJob } from "@/lib/queue/moderation";
import { requireRedisClient } from "@/lib/redis";
import {
  createRequestId,
  logError,
  withRequestId,
  withTiming,
} from "@/lib/observability";

const QUEUE_KEY = "queue:moderation";

export async function POST(request: Request) {
  const requestId = createRequestId();
  const route = "POST /api/moderation/worker";
  const withId = <T,>(response: NextResponse<T>) => withRequestId(response, requestId);

  return withTiming(route, async () => {
    try {
      let redis;
      try {
        redis = requireRedisClient();
      } catch (error) {
        logError(error, { requestId, route });
        return withId(
          NextResponse.json(
            { error: "Moderation queue not configured" },
            { status: 500 }
          )
        );
      }

      const url = new URL(request.url);
      const limitParam = Number(url.searchParams.get("limit"));
      const limit =
        Number.isFinite(limitParam) && limitParam > 0 ? Math.min(limitParam, 25) : 10;

      let processed = 0;

      for (let i = 0; i < limit; i += 1) {
        const raw = await redis.rpop(QUEUE_KEY);
        if (!raw) {
          break;
        }

        try {
          const job = JSON.parse(raw) as ModerationJob;
          await processModerationJob(job);
          processed += 1;
        } catch (error) {
          logError(error, { requestId, route });
        }
      }

      return withId(NextResponse.json({ processed }));
    } catch (error) {
      logError(error, { requestId, route });
      return withId(
        NextResponse.json(
          { error: "Failed to process moderation queue" },
          { status: 500 }
        )
      );
    }
  });
}
