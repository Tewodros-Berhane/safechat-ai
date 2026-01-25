import { Redis } from "@upstash/redis";

let cachedRedis: Redis | null | undefined;
let warnedMissingRedis = false;

export function getRedisClient(): Redis | null {
  if (cachedRedis !== undefined) {
    return cachedRedis;
  }

  try {
    cachedRedis = Redis.fromEnv();
  } catch (error) {
    if (!warnedMissingRedis) {
      console.warn("Redis not configured; falling back to in-memory behavior.", error);
      warnedMissingRedis = true;
    }
    cachedRedis = null;
  }

  return cachedRedis;
}

export function requireRedisClient(): Redis {
  const client = getRedisClient();
  if (!client) {
    throw new Error("Redis client not configured");
  }
  return client;
}
