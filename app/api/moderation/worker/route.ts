import { NextResponse } from "next/server";
import { processModerationJob, type ModerationJob } from "@/lib/queue/moderation";
import { requireRedisClient } from "@/lib/redis";

const QUEUE_KEY = "queue:moderation";

export async function POST(request: Request) {
  let redis;
  try {
    redis = requireRedisClient();
  } catch (error) {
    console.error("Moderation worker Redis not configured:", error);
    return NextResponse.json(
      { error: "Moderation queue not configured" },
      { status: 500 }
    );
  }

  const url = new URL(request.url);
  const limitParam = Number(url.searchParams.get("limit"));
  const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(limitParam, 25) : 10;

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
      console.error("Failed processing moderation job:", error);
    }
  }

  return NextResponse.json({ processed });
}
