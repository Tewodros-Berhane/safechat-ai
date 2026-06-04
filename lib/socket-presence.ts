export type VisiblePresenceUpdate = {
  userId: number;
  isOnline: boolean;
  lastSeen: string;
};

export type PresenceVisibilityPayload = VisiblePresenceUpdate & {
  visible: boolean;
};

export function parseSocketUserId(value: unknown): number | null {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export class UserConnectionTracker {
  private readonly connectionsByUser = new Map<number, Set<string>>();

  connect(userId: number, connectionId: string): boolean {
    const existing = this.connectionsByUser.get(userId);
    if (existing) {
      existing.add(connectionId);
      return false;
    }

    this.connectionsByUser.set(userId, new Set([connectionId]));
    return true;
  }

  disconnect(userId: number, connectionId: string): boolean {
    const existing = this.connectionsByUser.get(userId);
    if (!existing) {
      return true;
    }

    existing.delete(connectionId);
    if (existing.size > 0) {
      return false;
    }

    this.connectionsByUser.delete(userId);
    return true;
  }

  count(userId: number): number {
    return this.connectionsByUser.get(userId)?.size ?? 0;
  }
}

export function getVisiblePresenceUpdate(
  payload: PresenceVisibilityPayload
): VisiblePresenceUpdate | null {
  return payload.visible
    ? {
        userId: payload.userId,
        isOnline: payload.isOnline,
        lastSeen: payload.lastSeen,
      }
    : null;
}
