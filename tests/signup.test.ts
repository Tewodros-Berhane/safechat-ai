import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  create: vi.fn(),
  hash: vi.fn(),
  rateLimit: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: mocks.findUnique,
      create: mocks.create,
    },
  },
}));

vi.mock("bcrypt", () => ({
  default: {
    hash: mocks.hash,
  },
}));

vi.mock("@/lib/rate-limit", () => ({
  getClientIp: () => "127.0.0.1",
  rateLimit: mocks.rateLimit,
}));

vi.mock("@/lib/observability", () => ({
  createRequestId: () => "test-request-id",
  logError: mocks.logError,
  withRequestId: <T>(response: T) => response,
  withTiming: async <T>(_name: string, fn: () => Promise<T>) => fn(),
}));

const { POST } = await import("@/app/api/auth/signup/route");

function signupRequest(body: unknown) {
  return new Request("http://localhost/api/auth/signup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

const publicUser = {
  id: 1,
  username: "Alice",
  email: "alice@example.com",
  age: null,
  isPrivate: false,
  isOnline: false,
  lastSeen: new Date("2026-01-01T00:00:00.000Z"),
  role: "USER",
  profilePic: null,
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedAt: new Date("2026-01-01T00:00:00.000Z"),
};

describe("POST /api/auth/signup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.hash.mockResolvedValue("hashed-password");
    mocks.rateLimit.mockResolvedValue({
      ok: true,
      remaining: 4,
      resetAt: Date.now() + 60_000,
    });
  });

  it("returns safe public user fields for successful signup", async () => {
    mocks.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    mocks.create.mockResolvedValue(publicUser);

    const response = await POST(
      signupRequest({
        username: " Alice ",
        email: "Alice@Example.com",
        password: "password123",
      })
    );

    expect(response.status).toBe(200);
    const json = await response.json();

    expect(json.success).toBe(true);
    expect(json.user).toMatchObject({
      id: 1,
      username: "Alice",
      email: "alice@example.com",
      isPrivate: false,
      role: "USER",
    });
    expect(json.user).not.toHaveProperty("passwordHash");
    expect(JSON.stringify(json)).not.toContain("hashed-password");
  });

  it("creates the user with a hashed password but does not select credential fields", async () => {
    mocks.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    mocks.create.mockResolvedValue(publicUser);

    await POST(
      signupRequest({
        username: "alice",
        email: "alice@example.com",
        password: "password123",
      })
    );

    expect(mocks.hash).toHaveBeenCalledWith("password123", 10);
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          passwordHash: "hashed-password",
        }),
        select: expect.not.objectContaining({
          passwordHash: true,
        }),
      })
    );
  });

  it("returns a controlled error for duplicate email", async () => {
    mocks.findUnique.mockResolvedValueOnce({ id: 1, email: "alice@example.com" });

    const response = await POST(
      signupRequest({
        username: "alice",
        email: "alice@example.com",
        password: "password123",
      })
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "User already exists" });
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("returns a controlled error for duplicate username", async () => {
    mocks.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 2, username: "alice" });

    const response = await POST(
      signupRequest({
        username: "alice",
        email: "alice@example.com",
        password: "password123",
      })
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Username already exists",
    });
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("returns a validation error for invalid input", async () => {
    const response = await POST(
      signupRequest({
        username: "a",
        email: "not-an-email",
        password: "short",
      })
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Invalid signup input",
    });
    expect(mocks.findUnique).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });
});
