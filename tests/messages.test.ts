import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  chatFindFirst: vi.fn(),
  chatUpdate: vi.fn(),
  messageFindMany: vi.fn(),
  messageCreate: vi.fn(),
  receiptCreateMany: vi.fn(),
  receiptFindMany: vi.fn(),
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
      update: mocks.chatUpdate,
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

const messagesLib = await import("@/lib/messages");
const messagesRoute = await import("@/app/api/chats/[id]/messages/route");
const readRoute = await import("@/app/api/chats/[id]/messages/read/route");

const user = {
  id: 10,
  username: "alice",
  email: "alice@example.com",
  passwordHash: "hash",
  role: "USER",
  status: "ACTIVE",
};

const otherUser = {
  id: 20,
  username: "bob",
  profilePic: null,
  isPrivate: false,
  isOnline: false,
  lastSeen: new Date("2026-06-04T11:00:00.000Z"),
};

function routeContext(id: string) {
  return { params: { id } };
}

function request(url: string, body?: unknown) {
  return new Request(url, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function message(id: number, userId = otherUser.id) {
  return {
    id,
    chatId: 99,
    userId,
    messageText: `message ${id}`,
    toxicityScore: null,
    toxicityCategory: null,
    emotion: null,
    isFlagged: false,
    createdAt: new Date(`2026-06-04T12:00:0${id % 10}.000Z`),
    user: otherUser,
    readReceipts: [],
  };
}

describe("message services and routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireUser.mockResolvedValue(user);
    mocks.enqueueModerationJob.mockResolvedValue(undefined);
    mocks.chatUpdate.mockResolvedValue({});
  });

  it("lists messages in chronological order while querying newest-first with cursor pagination", async () => {
    mocks.messageFindMany.mockResolvedValue([
      message(9),
      message(8),
      message(7),
    ]);

    const result = await messagesLib.listMessagesPage(99, user.id, {
      limit: 2,
      cursor: 10,
    });

    expect(mocks.messageFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { chatId: 99 },
        orderBy: { id: "desc" },
        cursor: { id: 10 },
        skip: 1,
        take: 3,
      })
    );
    expect(result.items.map((item) => item.id)).toEqual([8, 9]);
    expect(result.nextCursor).toBe(8);
  });

  it("does not create read receipts for the sender's own messages", async () => {
    mocks.messageFindMany.mockResolvedValue([]);

    const result = await messagesLib.markMessagesRead(user.id, 99, [1, 2, 3]);

    expect(result).toEqual([]);
    expect(mocks.messageFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          chatId: 99,
          id: { in: [3, 2, 1] },
          userId: { not: user.id },
          readReceipts: { none: { userId: user.id } },
        }),
      })
    );
    expect(mocks.receiptCreateMany).not.toHaveBeenCalled();
  });

  it("deduplicates read receipt inputs and skips duplicates at insert time", async () => {
    mocks.messageFindMany.mockResolvedValue([{ id: 4 }, { id: 2 }]);
    const receipts = [
      { messageId: 4, userId: user.id, readAt: new Date("2026-06-04T12:00:00.000Z") },
      { messageId: 2, userId: user.id, readAt: new Date("2026-06-04T12:00:00.000Z") },
    ];
    mocks.receiptFindMany.mockResolvedValue(receipts);

    const result = await messagesLib.markMessagesRead(user.id, 99, [
      2,
      2,
      4,
      Number.NaN,
    ]);

    expect(mocks.messageFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: { in: [4, 2] },
        }),
      })
    );
    expect(mocks.receiptCreateMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({ messageId: 4, userId: user.id }),
        expect.objectContaining({ messageId: 2, userId: user.id }),
      ],
      skipDuplicates: true,
    });
    expect(result).toBe(receipts);
  });

  it("does not mark messages read when the user is not a chat participant", async () => {
    mocks.chatFindFirst.mockResolvedValue(null);

    const response = await readRoute.POST(
      request("http://localhost/api/chats/99/messages/read", {
        messageIds: [1, 2],
      }),
      routeContext("99")
    );

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({
      error: "Chat not found or access denied",
    });
    expect(mocks.messageFindMany).not.toHaveBeenCalled();
    expect(mocks.receiptCreateMany).not.toHaveBeenCalled();
  });

  it("rejects empty message text before creating a message", async () => {
    mocks.chatFindFirst.mockResolvedValue({
      id: 99,
      user1Id: user.id,
      user2Id: otherUser.id,
      type: "direct",
      title: null,
      createdAt: new Date("2026-06-04T12:00:00.000Z"),
      updatedAt: new Date("2026-06-04T12:00:00.000Z"),
      user1: { ...otherUser, id: user.id, username: user.username },
      user2: otherUser,
    });

    const response = await messagesRoute.POST(
      request("http://localhost/api/chats/99/messages", {
        messageText: "   ",
      }),
      routeContext("99")
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Message text is required",
    });
    expect(mocks.messageCreate).not.toHaveBeenCalled();
    expect(mocks.enqueueModerationJob).not.toHaveBeenCalled();
  });
});
