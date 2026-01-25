import { getRedisClient } from "@/lib/redis";

export type PresenceState = { isOnline: boolean; lastSeen: string };

export interface PresenceStore {
  setOnline(userId: number, ttlSeconds: number): Promise<void>;
  setOffline(userId: number): Promise<void>;
  get(userId: number): Promise<PresenceState | null>;
}

const PRESENCE_KEY_PREFIX = "presence:";

class RedisPresenceStore implements PresenceStore {
  constructor(
    private readonly redis: NonNullable<ReturnType<typeof getRedisClient>>
  ) {}

  async setOnline(userId: number, ttlSeconds: number): Promise<void> {
    if (!this.redis) {
      return;
    }
    const now = new Date().toISOString();
    await this.redis.set(`${PRESENCE_KEY_PREFIX}${userId}`, now, {
      ex: ttlSeconds,
    });
  }

  async setOffline(userId: number): Promise<void> {
    if (!this.redis) {
      return;
    }
    await this.redis.del(`${PRESENCE_KEY_PREFIX}${userId}`);
  }

  async get(userId: number): Promise<PresenceState | null> {
    if (!this.redis) {
      return null;
    }
    const value = await this.redis.get<string>(`${PRESENCE_KEY_PREFIX}${userId}`);
    if (!value) {
      return null;
    }
    return { isOnline: true, lastSeen: value };
  }
}

let cachedStore: PresenceStore | null | undefined;

export function getPresenceStore(): PresenceStore | null {
  if (cachedStore !== undefined) {
    return cachedStore;
  }

  const redis = getRedisClient();
  cachedStore = redis ? new RedisPresenceStore(redis) : null;
  return cachedStore;
}
