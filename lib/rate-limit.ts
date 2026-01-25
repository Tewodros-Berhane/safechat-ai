import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

export type RateLimitResult = { ok: boolean; remaining: number; resetAt: number };
export type RateLimitOptions = { key: string; limit: number; windowSeconds: number };

let redisClient: Redis | null = null;
let warnedMissingRedis = false;

function getRedisClient() {
  if (redisClient) {
    return redisClient;
  }
  try {
    redisClient = Redis.fromEnv();
  } catch (error) {
    if (!warnedMissingRedis) {
      console.warn("Redis rate limiting not configured; allowing requests.", error);
      warnedMissingRedis = true;
    }
    redisClient = null;
  }
  return redisClient;
}

const limiterCache = new Map<string, Ratelimit>();

function getLimiter(limit: number, windowSeconds: number): Ratelimit | null {
  const redis = getRedisClient();
  if (!redis) {
    return null;
  }
  const key = `${limit}:${windowSeconds}`;
  const existing = limiterCache.get(key);
  if (existing) {
    return existing;
  }

  const limiter = new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(limit, `${windowSeconds} s`),
    analytics: true,
    prefix: "safechat:ratelimit",
  });
  limiterCache.set(key, limiter);
  return limiter;
}

export async function rateLimit(options: RateLimitOptions): Promise<RateLimitResult> {
  const limiter = getLimiter(options.limit, options.windowSeconds);
  if (!limiter) {
    return {
      ok: true,
      remaining: options.limit,
      resetAt: Date.now() + options.windowSeconds * 1000,
    };
  }

  const result = await limiter.limit(options.key);
  const resetAt =
    typeof result.reset === "number"
      ? result.reset
      : result.reset instanceof Date
        ? result.reset.getTime()
        : Date.now() + options.windowSeconds * 1000;

  return {
    ok: result.success,
    remaining: result.remaining,
    resetAt,
  };
}

export function getClientIp(
  headers?: Headers | Record<string, string | string[] | undefined> | null
): string {
  if (!headers) {
    return "unknown";
  }

  let raw: string | undefined;
  if (typeof (headers as Headers).get === "function") {
    const h = headers as Headers;
    raw = h.get("x-forwarded-for") || h.get("x-real-ip") || undefined;
  } else {
    const h = headers as Record<string, string | string[] | undefined>;
    const forwarded = h["x-forwarded-for"] || h["x-real-ip"];
    raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  }

  if (!raw) {
    return "unknown";
  }

  const ip = raw.split(",")[0]?.trim();
  return ip || "unknown";
}
