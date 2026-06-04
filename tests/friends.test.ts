import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  friendshipFindFirst: vi.fn(),
  friendshipUpsert: vi.fn(),
  userFindUnique: vi.fn(),
  friendRequestFindFirst: vi.fn(),
  friendRequestFindUnique: vi.fn(),
  friendRequestCreate: vi.fn(),
  friendRequestUpdate: vi.fn(),
  createRealtimeNotification: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/lib/auth/guards", () => ({
  requireUser: mocks.requireUser,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: mocks.userFindUnique,
    },
    friendship: {
      findFirst: mocks.friendshipFindFirst,
      upsert: mocks.friendshipUpsert,
    },
    friendRequest: {
      findFirst: mocks.friendRequestFindFirst,
      findUnique: mocks.friendRequestFindUnique,
      create: mocks.friendRequestCreate,
      update: mocks.friendRequestUpdate,
    },
  },
}));

vi.mock("@/lib/notifications", () => ({
  createRealtimeNotification: mocks.createRealtimeNotification,
}));

vi.mock("@/lib/observability", () => ({
  createRequestId: () => "test-request-id",
  logError: mocks.logError,
  withRequestId: <T>(response: T) => response,
  withTiming: async <T>(_name: string, fn: () => Promise<T>) => fn(),
}));

const friendsRoute = await import("@/app/api/friends/route");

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
  profilePic: null,
  isPrivate: false,
  isOnline: false,
  lastSeen: new Date("2026-06-04T12:00:00.000Z"),
};

function jsonRequest(body: unknown) {
  return new Request("http://localhost/api/friends", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }) as NextRequest;
}

describe("friends API invariants", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireUser.mockResolvedValue(user);
    mocks.userFindUnique.mockResolvedValue(targetUser);
    mocks.createRealtimeNotification.mockResolvedValue({});
  });

  it("rejects sending a friend request to self", async () => {
    const response = await friendsRoute.POST(jsonRequest({ targetUserId: user.id }));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "You cannot send a friend request to yourself",
    });
    expect(mocks.friendRequestCreate).not.toHaveBeenCalled();
  });

  it("prevents new requests when users are already friends", async () => {
    mocks.friendshipFindFirst.mockResolvedValue({ id: 1 });

    const response = await friendsRoute.POST(
      jsonRequest({ targetUserId: targetUser.id })
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "You are already friends",
    });
    expect(mocks.friendRequestCreate).not.toHaveBeenCalled();
  });

  it("prevents duplicate outgoing pending requests", async () => {
    mocks.friendshipFindFirst.mockResolvedValue(null);
    mocks.friendRequestFindFirst.mockResolvedValue({
      id: 2,
      requesterId: user.id,
      receiverId: targetUser.id,
      status: "PENDING",
    });

    const response = await friendsRoute.POST(
      jsonRequest({ targetUserId: targetUser.id })
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Friend request already sent",
    });
    expect(mocks.friendRequestCreate).not.toHaveBeenCalled();
  });

  it("prevents duplicate opposite-direction pending requests", async () => {
    mocks.friendshipFindFirst.mockResolvedValue(null);
    mocks.friendRequestFindFirst.mockResolvedValue({
      id: 2,
      requesterId: targetUser.id,
      receiverId: user.id,
      status: "PENDING",
    });

    const response = await friendsRoute.POST(
      jsonRequest({ targetUserId: targetUser.id })
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "You already have a pending request from this user",
    });
    expect(mocks.friendRequestCreate).not.toHaveBeenCalled();
  });

  it("allows only the intended recipient to accept or reject a request", async () => {
    mocks.friendRequestFindUnique.mockResolvedValue({
      id: 5,
      requesterId: 30,
      receiverId: 40,
      status: "PENDING",
      requester: targetUser,
      receiver: { ...targetUser, id: 40 },
    });

    const response = await friendsRoute.PATCH(
      jsonRequest({ requestId: 5, action: "ACCEPT" })
    );

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({
      error: "Friend request not found",
    });
    expect(mocks.friendshipUpsert).not.toHaveBeenCalled();
  });

  it("accepting a pending request updates status, creates normalized friendship, and notifies requester", async () => {
    mocks.friendRequestFindUnique.mockResolvedValue({
      id: 5,
      requesterId: targetUser.id,
      receiverId: user.id,
      status: "PENDING",
      requester: targetUser,
      receiver: { ...targetUser, id: user.id, username: user.username },
    });
    mocks.friendRequestUpdate.mockResolvedValue({});
    mocks.friendshipUpsert.mockResolvedValue({});

    const response = await friendsRoute.PATCH(
      jsonRequest({ requestId: 5, action: "ACCEPT" })
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      status: "accepted",
      friend: { id: targetUser.id, username: targetUser.username },
    });
    expect(mocks.friendRequestUpdate).toHaveBeenCalledWith({
      where: { id: 5 },
      data: { status: "ACCEPTED" },
    });
    expect(mocks.friendshipUpsert).toHaveBeenCalledWith({
      where: {
        userAId_userBId: { userAId: user.id, userBId: targetUser.id },
      },
      update: {},
      create: {
        userAId: user.id,
        userBId: targetUser.id,
      },
    });
    expect(mocks.createRealtimeNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: targetUser.id,
        type: "FRIEND_ACTIVITY",
      })
    );
  });
});
