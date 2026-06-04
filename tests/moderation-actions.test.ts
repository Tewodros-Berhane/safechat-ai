import { beforeEach, describe, expect, it, vi } from "vitest";
import { parsePositiveIntegerId } from "@/lib/validation/ids";

const mocks = vi.hoisted(() => ({
  requireModeratorUser: vi.fn(),
  messageFindUnique: vi.fn(),
  messageUpdate: vi.fn(),
  flaggedUpdateMany: vi.fn(),
  logCreate: vi.fn(),
  notifyUserModeration: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/lib/moderator-auth", () => ({
  requireModeratorUser: mocks.requireModeratorUser,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    message: {
      findUnique: mocks.messageFindUnique,
      update: mocks.messageUpdate,
    },
    flaggedMessage: {
      updateMany: mocks.flaggedUpdateMany,
    },
    moderationLog: {
      create: mocks.logCreate,
    },
  },
}));

vi.mock("@/lib/moderation", () => ({
  notifyUserModeration: mocks.notifyUserModeration,
}));

vi.mock("@/lib/observability", () => ({
  createRequestId: () => "test-request-id",
  logError: mocks.logError,
  withRequestId: <T>(response: T) => response,
  withTiming: async <T>(_name: string, fn: () => Promise<T>) => fn(),
}));

const approveRoute = await import("@/app/api/moderation/approve/route");
const deleteRoute = await import("@/app/api/moderation/delete/route");
const warnRoute = await import("@/app/api/moderation/warn/route");
const muteRoute = await import("@/app/api/moderation/mute/route");

const moderator = { id: 2, role: "MODERATOR", status: "ACTIVE" };
const message = {
  id: 11,
  chatId: 99,
  userId: 10,
  messageText: "bad message",
  toxicityScore: 0.91,
  toxicityCategory: "toxicity",
  flaggedMessage: {
    toxicityCategory: "toxicity",
    confidence: 0.91,
  },
};

function request(body: unknown) {
  return new Request("http://localhost/api/moderation/action", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("moderation action rules", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireModeratorUser.mockResolvedValue(moderator);
    mocks.messageFindUnique.mockResolvedValue(message);
    mocks.messageUpdate.mockResolvedValue({});
    mocks.flaggedUpdateMany.mockResolvedValue({ count: 1 });
    mocks.logCreate.mockResolvedValue({});
    mocks.notifyUserModeration.mockResolvedValue({});
  });

  it.each(["abc", "123abc", "", "-1", "0", "1.2", "NaN", undefined])(
    "rejects invalid moderation message id %s",
    async (messageId) => {
      const response = await approveRoute.POST(request({ messageId }));

      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toEqual({
        error: "messageId is required",
      });
      expect(mocks.messageFindUnique).not.toHaveBeenCalled();
    }
  );

  it("requires a moderator for action routes", async () => {
    mocks.requireModeratorUser.mockResolvedValue(null);

    const response = await approveRoute.POST(request({ messageId: 11 }));

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: "Forbidden" });
    expect(mocks.messageFindUnique).not.toHaveBeenCalled();
  });

  it("returns not found when the target message does not exist", async () => {
    mocks.messageFindUnique.mockResolvedValue(null);

    const response = await deleteRoute.POST(request({ messageId: 11 }));

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({ error: "Message not found" });
    expect(mocks.messageUpdate).not.toHaveBeenCalled();
    expect(mocks.logCreate).not.toHaveBeenCalled();
  });

  it("approves a flagged message and records a moderation log", async () => {
    const response = await approveRoute.POST(request({ messageId: 11 }));

    expect(response.status).toBe(200);
    expect(mocks.messageUpdate).toHaveBeenCalledWith({
      where: { id: 11 },
      data: { isFlagged: false },
    });
    expect(mocks.flaggedUpdateMany).toHaveBeenCalledWith({
      where: { messageId: 11 },
      data: { flaggedById: moderator.id },
    });
    expect(mocks.logCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        moderatorId: moderator.id,
        messageId: 11,
        action: "APPROVE",
        decision: "approved",
      }),
    });
  });

  it("removes a message and notifies the message owner", async () => {
    const response = await deleteRoute.POST(request({ messageId: 11 }));

    expect(response.status).toBe(200);
    expect(mocks.messageUpdate).toHaveBeenCalledWith({
      where: { id: 11 },
      data: expect.objectContaining({
        messageText: "[removed by moderation]",
        isFlagged: true,
      }),
    });
    expect(mocks.notifyUserModeration).toHaveBeenCalledWith(
      message.userId,
      expect.stringContaining("removed"),
      message.id,
      message.chatId
    );
  });

  it("warns a user and stores the provided reason", async () => {
    const response = await warnRoute.POST(
      request({ messageId: 11, reason: "Review guidelines" })
    );

    expect(response.status).toBe(200);
    expect(mocks.logCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: "WARN",
        decision: "warning",
        reason: "Review guidelines",
      }),
    });
    expect(mocks.notifyUserModeration).toHaveBeenCalledWith(
      message.userId,
      "Review guidelines",
      message.id,
      message.chatId
    );
  });

  it("mutes a user with a default duration", async () => {
    const response = await muteRoute.POST(request({ messageId: 11 }));

    expect(response.status).toBe(200);
    expect(mocks.logCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: "MUTE",
        decision: "muted",
        reason: "Muted for 1h",
      }),
    });
    expect(mocks.notifyUserModeration).toHaveBeenCalledWith(
      message.userId,
      expect.stringContaining("1h"),
      message.id,
      message.chatId
    );
  });

  it("parses only safe positive integer IDs", () => {
    expect(parsePositiveIntegerId("12")).toBe(12);
    expect(parsePositiveIntegerId(12)).toBe(12);
    expect(parsePositiveIntegerId("12.5")).toBeNull();
    expect(parsePositiveIntegerId("0")).toBeNull();
    expect(parsePositiveIntegerId(Number.POSITIVE_INFINITY)).toBeNull();
  });
});
