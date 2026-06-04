import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";
import { getInactiveUserError, isActiveUser } from "@/lib/auth/user-status";

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  chatFindFirst: vi.fn(),
  chatCreate: vi.fn(),
  chatUpdate: vi.fn(),
  userFindUnique: vi.fn(),
  friendshipFindFirst: vi.fn(),
  friendRequestFindFirst: vi.fn(),
  messageFindMany: vi.fn(),
  messageCreate: vi.fn(),
  receiptCreateMany: vi.fn(),
  receiptFindMany: vi.fn(),
  createRealtimeNotification: vi.fn(),
  emitToUser: vi.fn(),
  enqueueModerationJob: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/lib/auth/guards", () => ({
  requireUser: mocks.requireUser,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    chat: {
      findFirst: mocks.chatFindFirst,
      create: mocks.chatCreate,
      update: mocks.chatUpdate,
    },
    user: {
      findUnique: mocks.userFindUnique,
    },
    friendship: {
      findFirst: mocks.friendshipFindFirst,
    },
    friendRequest: {
      findFirst: mocks.friendRequestFindFirst,
    },
    message: {
      findMany: mocks.messageFindMany,
      create: mocks.messageCreate,
    },
    messageReadReceipt: {
      createMany: mocks.receiptCreateMany,
      findMany: mocks.receiptFindMany,
    },
  },
}));

vi.mock("@/lib/notifications", () => ({
  createRealtimeNotification: mocks.createRealtimeNotification,
}));

vi.mock("@/lib/socket", () => ({
  emitToUser: mocks.emitToUser,
}));

vi.mock("@/lib/queue/moderation", () => ({
  enqueueModerationJob: mocks.enqueueModerationJob,
}));

vi.mock("@/lib/observability", () => ({
  createRequestId: () => "test-request-id",
  logError: mocks.logError,
  withRequestId: <T>(response: T) => response,
  withTiming: async <T>(_name: string, fn: () => Promise<T>) => fn(),
}));

const chatsRoute = await import("@/app/api/chats/route");
const messagesRoute = await import("@/app/api/chats/[id]/messages/route");
const friendsRoute = await import("@/app/api/friends/route");

const activeUser = {
  id: 10,
  username: "alice",
  email: "alice@example.com",
  passwordHash: "hash",
  role: "USER",
  status: "ACTIVE",
};

function postRequest(url: string, body: unknown) {
  return new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function routeContext(id: string) {
  return { params: { id } };
}

describe("user status access rules", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("allows active users and active moderators through the status helper", () => {
    expect(isActiveUser(activeUser)).toBe(true);
    expect(isActiveUser({ status: "ACTIVE", role: "MODERATOR" })).toBe(true);
    expect(getInactiveUserError(activeUser)).toBeNull();
  });

  it.each(["SUSPENDED", "BANNED", undefined, null])(
    "rejects %s users through the status helper",
    (status) => {
      expect(isActiveUser({ status })).toBe(false);
      expect(getInactiveUserError({ status })).toBe("Account is not active");
    }
  );

  it.each(["SUSPENDED", "BANNED"])(
    "blocks %s users from creating chats",
    async (status) => {
      mocks.requireUser.mockResolvedValue({ ...activeUser, status });

      const response = await chatsRoute.POST(
        postRequest("http://localhost/api/chats", { targetUserId: 20 })
      );

      expect(response.status).toBe(403);
      await expect(response.json()).resolves.toEqual({
        error: "Account is not active",
      });
      expect(mocks.chatCreate).not.toHaveBeenCalled();
      expect(mocks.userFindUnique).not.toHaveBeenCalled();
    }
  );

  it.each(["SUSPENDED", "BANNED"])(
    "blocks %s users from sending messages",
    async (status) => {
      mocks.requireUser.mockResolvedValue({ ...activeUser, status });

      const response = await messagesRoute.POST(
        postRequest("http://localhost/api/chats/99/messages", {
          messageText: "hello",
        }),
        routeContext("99")
      );

      expect(response.status).toBe(403);
      await expect(response.json()).resolves.toEqual({
        error: "Account is not active",
      });
      expect(mocks.messageCreate).not.toHaveBeenCalled();
      expect(mocks.chatFindFirst).not.toHaveBeenCalled();
    }
  );

  it.each(["SUSPENDED", "BANNED"])(
    "blocks %s users from sending friend requests",
    async (status) => {
      mocks.requireUser.mockResolvedValue({ ...activeUser, status });

      const response = await friendsRoute.POST(
        postRequest("http://localhost/api/friends", {
          targetUserId: 20,
        }) as NextRequest
      );

      expect(response.status).toBe(403);
      await expect(response.json()).resolves.toEqual({
        error: "Account is not active",
      });
      expect(mocks.friendRequestFindFirst).not.toHaveBeenCalled();
      expect(mocks.userFindUnique).not.toHaveBeenCalled();
    }
  );
});
