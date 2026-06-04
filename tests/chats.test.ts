import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  chatFindMany: vi.fn(),
  chatFindFirst: vi.fn(),
  chatCreate: vi.fn(),
  messageGroupBy: vi.fn(),
  userFindUnique: vi.fn(),
  friendshipFindFirst: vi.fn(),
  createRealtimeNotification: vi.fn(),
  emitToUser: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/lib/auth/guards", () => ({
  requireUser: mocks.requireUser,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    chat: {
      findMany: mocks.chatFindMany,
      findFirst: mocks.chatFindFirst,
      create: mocks.chatCreate,
    },
    message: {
      groupBy: mocks.messageGroupBy,
    },
    user: {
      findUnique: mocks.userFindUnique,
    },
    friendship: {
      findFirst: mocks.friendshipFindFirst,
    },
  },
}));

vi.mock("@/lib/notifications", () => ({
  createRealtimeNotification: mocks.createRealtimeNotification,
}));

vi.mock("@/lib/socket", () => ({
  emitToUser: mocks.emitToUser,
}));

vi.mock("@/lib/observability", () => ({
  createRequestId: () => "test-request-id",
  logError: mocks.logError,
  withRequestId: <T>(response: T) => response,
  withTiming: async <T>(_name: string, fn: () => Promise<T>) => fn(),
}));

const chatsRoute = await import("@/app/api/chats/route");

const user = {
  id: 10,
  username: "alice",
  email: "alice@example.com",
  passwordHash: "hash",
  role: "USER",
  status: "ACTIVE",
};

const targetUser = {
  id: 20,
  username: "bob",
  isPrivate: false,
};

function chat(id = 99, user1Id = user.id, user2Id = targetUser.id) {
  const createdAt = new Date("2026-06-04T12:00:00.000Z");
  return {
    id,
    user1Id,
    user2Id,
    type: "direct",
    title: null,
    createdAt,
    updatedAt: createdAt,
    user1: {
      id: user1Id,
      username: user1Id === user.id ? user.username : targetUser.username,
      profilePic: null,
      isPrivate: false,
      isOnline: false,
      lastSeen: createdAt,
    },
    user2: {
      id: user2Id,
      username: user2Id === user.id ? user.username : targetUser.username,
      profilePic: null,
      isPrivate: false,
      isOnline: false,
      lastSeen: createdAt,
    },
    messages: [],
  };
}

function jsonRequest(body: unknown) {
  return new Request("http://localhost/api/chats", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("direct chat route rules", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireUser.mockResolvedValue(user);
    mocks.userFindUnique.mockResolvedValue(targetUser);
    mocks.createRealtimeNotification.mockResolvedValue({});
  });

  it("lists only chats where the current user is a participant", async () => {
    mocks.chatFindMany.mockResolvedValue([chat()]);
    mocks.messageGroupBy.mockResolvedValue([{ chatId: 99, _count: { _all: 2 } }]);

    const response = await chatsRoute.GET();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      chats: [{ id: 99, unreadCount: 2 }],
    });
    expect(mocks.chatFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          OR: [{ user1Id: user.id }, { user2Id: user.id }],
        },
      })
    );
  });

  it("rejects creating a chat with self", async () => {
    const response = await chatsRoute.POST(jsonRequest({ targetUserId: user.id }));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "You cannot start a chat with yourself",
    });
    expect(mocks.chatCreate).not.toHaveBeenCalled();
  });

  it("reuses an existing direct chat regardless of participant order", async () => {
    const existing = chat(55, targetUser.id, user.id);
    mocks.chatFindFirst.mockResolvedValue(existing);

    const response = await chatsRoute.POST(
      jsonRequest({ targetUserId: targetUser.id })
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      chat: { id: 55, user1Id: targetUser.id, user2Id: user.id },
    });
    expect(mocks.chatFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          OR: [
            { user1Id: user.id, user2Id: targetUser.id },
            { user1Id: targetUser.id, user2Id: user.id },
          ],
        },
      })
    );
    expect(mocks.chatCreate).not.toHaveBeenCalled();
  });

  it("requires friendship before chatting with a private user", async () => {
    mocks.userFindUnique.mockResolvedValue({ ...targetUser, isPrivate: true });
    mocks.chatFindFirst.mockResolvedValue(null);
    mocks.friendshipFindFirst.mockResolvedValue(null);

    const response = await chatsRoute.POST(
      jsonRequest({ targetUserId: targetUser.id })
    );

    expect(response.status).toBe(403);
    expect(mocks.friendshipFindFirst).toHaveBeenCalledWith({
      where: {
        OR: [
          { userAId: user.id, userBId: targetUser.id },
          { userAId: targetUser.id, userBId: user.id },
        ],
      },
    });
    expect(mocks.chatCreate).not.toHaveBeenCalled();
  });

  it("creates a chat and notifies the target user when allowed", async () => {
    const created = chat();
    mocks.chatFindFirst.mockResolvedValue(null);
    mocks.chatCreate.mockResolvedValue(created);

    const response = await chatsRoute.POST(
      jsonRequest({ targetUserId: targetUser.id })
    );

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toMatchObject({
      chat: { id: created.id, user1Id: user.id, user2Id: targetUser.id },
    });
    expect(mocks.chatCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          user1Id: user.id,
          user2Id: targetUser.id,
          type: "direct",
        },
      })
    );
    expect(mocks.createRealtimeNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: targetUser.id,
        type: "CHAT",
        chatId: created.id,
      })
    );
    expect(mocks.emitToUser).toHaveBeenCalledWith(
      targetUser.id,
      "chat:new",
      expect.objectContaining({
        chat: expect.objectContaining({ id: created.id }),
      })
    );
  });
});
