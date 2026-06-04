import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  findMany: vi.fn(),
  updateMany: vi.fn(),
  deleteMany: vi.fn(),
  create: vi.fn(),
  emitToUser: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/lib/auth/guards", () => ({
  requireUser: mocks.requireUser,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    notification: {
      findMany: mocks.findMany,
      updateMany: mocks.updateMany,
      deleteMany: mocks.deleteMany,
      create: mocks.create,
    },
  },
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

const notificationsRoute = await import("@/app/api/notifications/route");
const notificationIdRoute = await import("@/app/api/notifications/[id]/route");

const user = {
  id: 7,
  username: "alice",
  email: "alice@example.com",
  passwordHash: "hash",
  role: "USER",
  status: "ACTIVE",
};

function request(url: string) {
  return new Request(url);
}

function routeContext(id: string) {
  return { params: { id } };
}

describe("notifications API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireUser.mockResolvedValue(user);
  });

  it("lists notifications only for the authenticated user", async () => {
    const rows = [
      { id: 3, userId: user.id, isRead: false },
      { id: 2, userId: user.id, isRead: true },
    ];
    mocks.findMany.mockResolvedValue(rows);

    const response = await notificationsRoute.GET(
      request("http://localhost/api/notifications?limit=2")
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      notifications: rows,
      nextCursor: undefined,
    });
    expect(mocks.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: user.id },
        orderBy: { id: "desc" },
        take: 3,
      })
    );
  });

  it("supports unread-only filtering", async () => {
    mocks.findMany.mockResolvedValue([{ id: 5, userId: user.id, isRead: false }]);

    await notificationsRoute.GET(
      request("http://localhost/api/notifications?unreadOnly=true")
    );

    expect(mocks.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: user.id, isRead: false },
      })
    );
  });

  it("marks all unread notifications for the authenticated user as read", async () => {
    mocks.updateMany.mockResolvedValue({ count: 2 });

    const response = await notificationsRoute.POST();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ success: true });
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: {
        userId: user.id,
        isRead: false,
      },
      data: {
        isRead: true,
      },
    });
  });

  it("marks one owned notification as read", async () => {
    mocks.updateMany.mockResolvedValue({ count: 1 });

    const response = await notificationIdRoute.PATCH(
      request("http://localhost/api/notifications/12"),
      routeContext("12")
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ success: true });
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: {
        id: 12,
        userId: user.id,
      },
      data: {
        isRead: true,
      },
    });
  });

  it("prevents marking another user's notification as read", async () => {
    mocks.updateMany.mockResolvedValue({ count: 0 });

    const response = await notificationIdRoute.PATCH(
      request("http://localhost/api/notifications/12"),
      routeContext("12")
    );

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({
      error: "Notification not found",
    });
  });

  it.each(["abc", "123abc", "", "-1", "0", "1.2", "NaN"])(
    "rejects invalid notification id %s",
    async (id) => {
      const response = await notificationIdRoute.PATCH(
        request(`http://localhost/api/notifications/${id}`),
        routeContext(id)
      );

      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toEqual({
        error: "Invalid notification id",
      });
      expect(mocks.updateMany).not.toHaveBeenCalled();
    }
  );

  it("deletes only owned notifications", async () => {
    mocks.deleteMany.mockResolvedValue({ count: 1 });

    const response = await notificationIdRoute.DELETE(
      request("http://localhost/api/notifications/44"),
      routeContext("44")
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ success: true });
    expect(mocks.deleteMany).toHaveBeenCalledWith({
      where: {
        id: 44,
        userId: user.id,
      },
    });
  });
});
