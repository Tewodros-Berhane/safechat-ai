import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  findUnique: vi.fn(),
  findFirst: vi.fn(),
  update: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/lib/auth/guards", () => ({
  requireUser: mocks.requireUser,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: mocks.findUnique,
      findFirst: mocks.findFirst,
      update: mocks.update,
    },
  },
}));

vi.mock("@/lib/observability", () => ({
  createRequestId: () => "test-request-id",
  logError: mocks.logError,
  withRequestId: <T>(response: T) => response,
  withTiming: async <T>(_name: string, fn: () => Promise<T>) => fn(),
}));

const userRoute = await import("@/app/api/user/route");

const sessionUser = {
  id: 10,
  username: "alice",
  email: "alice@example.com",
  passwordHash: "hash",
  role: "USER",
  status: "ACTIVE",
};

const selectedUser = {
  id: 10,
  username: "alice",
  email: "alice@example.com",
  age: null,
  isPrivate: false,
  isOnline: false,
  lastSeen: new Date("2026-06-04T12:00:00.000Z"),
  role: "USER",
  profilePic: null,
  createdAt: new Date("2026-06-04T12:00:00.000Z"),
  updatedAt: new Date("2026-06-04T12:00:00.000Z"),
  _count: { chats1: 1, chats2: 2 },
};

function patchRequest(body: unknown, contentType = "application/json") {
  return new Request("http://localhost/api/user", {
    method: "PATCH",
    headers: { "Content-Type": contentType },
    body: JSON.stringify(body),
  }) as NextRequest;
}

describe("user profile route behavior", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireUser.mockResolvedValue(sessionUser);
    mocks.findFirst.mockResolvedValue(null);
  });

  it("requires authentication for profile fetch", async () => {
    mocks.requireUser.mockResolvedValue(null);

    const response = await userRoute.GET();

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "Unauthorized" });
  });

  it("fetches the current profile without password hash and includes chat count", async () => {
    mocks.findUnique.mockResolvedValue(selectedUser);

    const response = await userRoute.GET();

    expect(response.status).toBe(200);
    const json = await response.json();
    expect(json.user).toMatchObject({
      id: 10,
      username: "alice",
      email: "alice@example.com",
      chatCount: 3,
    });
    expect(json.user).not.toHaveProperty("passwordHash");
    expect(mocks.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: sessionUser.id } })
    );
  });

  it("rejects invalid profile update payloads", async () => {
    const response = await userRoute.PATCH(patchRequest({ username: "a" }));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Invalid profile input",
    });
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("updates privacy and public profile fields", async () => {
    mocks.update.mockResolvedValue({
      id: 10,
      username: "Alice2",
      email: "alice2@example.com",
      age: 30,
      isPrivate: true,
      role: "USER",
      profilePic: "/avatar.png",
      createdAt: selectedUser.createdAt,
      updatedAt: selectedUser.updatedAt,
    });

    const response = await userRoute.PATCH(
      patchRequest({
        username: " Alice2 ",
        email: "Alice2@Example.com",
        age: 30,
        isPrivate: true,
        profilePic: "/avatar.png",
      })
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      user: {
        username: "Alice2",
        email: "alice2@example.com",
        isPrivate: true,
      },
    });
    expect(mocks.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          username: "Alice2",
          email: "alice2@example.com",
          age: 30,
          isPrivate: true,
          profilePic: "/avatar.png",
        }),
      })
    );
  });

  it("rejects duplicate username before update", async () => {
    mocks.findFirst.mockResolvedValue({
      id: 99,
      username: "Alice2",
      email: "other@example.com",
    });

    const response = await userRoute.PATCH(
      patchRequest({ username: "Alice2" })
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Username already exists",
    });
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("rejects duplicate email before update", async () => {
    mocks.findFirst.mockResolvedValue({
      id: 99,
      username: "other",
      email: "alice2@example.com",
    });

    const response = await userRoute.PATCH(
      patchRequest({ email: "Alice2@Example.com" })
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Email already exists",
    });
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("rejects direct multipart profile uploads", async () => {
    const response = await userRoute.PATCH(
      patchRequest({}, "multipart/form-data; boundary=test")
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Direct uploads are no longer supported. Use signed uploads.",
    });
  });
});
