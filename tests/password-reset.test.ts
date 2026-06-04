import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  userUpdate: vi.fn(),
  tokenCreate: vi.fn(),
  tokenFindUnique: vi.fn(),
  tokenDeleteMany: vi.fn(),
  sendPasswordResetEmail: vi.fn(),
  hash: vi.fn(),
  rateLimit: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: mocks.userFindUnique,
      update: mocks.userUpdate,
    },
    passwordResetToken: {
      create: mocks.tokenCreate,
      findUnique: mocks.tokenFindUnique,
      deleteMany: mocks.tokenDeleteMany,
    },
  },
}));

vi.mock("@/lib/mailer", () => ({
  sendPasswordResetEmail: mocks.sendPasswordResetEmail,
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

const forgotRoute = await import("@/app/api/auth/forgot-password/route");
const resetRoute = await import("@/app/api/auth/reset-password/route");

function jsonRequest(url: string, body: unknown) {
  return new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("password reset lifecycle", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_BASE_URL = "http://localhost:3000";
    mocks.rateLimit.mockResolvedValue({
      ok: true,
      remaining: 4,
      resetAt: Date.now() + 60_000,
    });
    mocks.hash.mockResolvedValue("new-hash");
  });

  it("forgot-password does not reveal whether an email exists", async () => {
    mocks.userFindUnique.mockResolvedValue(null);

    const response = await forgotRoute.POST(
      jsonRequest("http://localhost/api/auth/forgot-password", {
        email: "missing@example.com",
      })
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      message: "If an account exists, a reset email has been sent.",
    });
    expect(mocks.tokenCreate).not.toHaveBeenCalled();
    expect(mocks.sendPasswordResetEmail).not.toHaveBeenCalled();
  });

  it("forgot-password sends email for an existing valid user", async () => {
    mocks.userFindUnique.mockResolvedValue({ id: 12, email: "alice@example.com" });
    mocks.tokenCreate.mockResolvedValue({});
    mocks.sendPasswordResetEmail.mockResolvedValue(undefined);

    const response = await forgotRoute.POST(
      jsonRequest("http://localhost/api/auth/forgot-password", {
        email: " Alice@Example.com ",
      })
    );

    expect(response.status).toBe(200);
    expect(mocks.tokenCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 12,
        token: expect.any(String),
        expiresAt: expect.any(Date),
      }),
    });
    expect(mocks.sendPasswordResetEmail).toHaveBeenCalledWith(
      "alice@example.com",
      expect.stringContaining("/auth/reset-password?token=")
    );
  });

  it("does not send email for invalid forgot-password input", async () => {
    const response = await forgotRoute.POST(
      jsonRequest("http://localhost/api/auth/forgot-password", {
        email: "not-an-email",
      })
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "Email is required" });
    expect(mocks.userFindUnique).not.toHaveBeenCalled();
    expect(mocks.sendPasswordResetEmail).not.toHaveBeenCalled();
  });

  it("rejects expired reset tokens", async () => {
    mocks.tokenFindUnique.mockResolvedValue({
      token: "expired-token",
      userId: 12,
      expiresAt: new Date(Date.now() - 1_000),
    });

    const response = await resetRoute.POST(
      jsonRequest("http://localhost/api/auth/reset-password", {
        token: "expired-token",
        password: "new-password",
      })
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Invalid or expired token",
    });
    expect(mocks.userUpdate).not.toHaveBeenCalled();
  });

  it("rejects reused or missing reset tokens", async () => {
    mocks.tokenFindUnique.mockResolvedValue(null);

    const response = await resetRoute.POST(
      jsonRequest("http://localhost/api/auth/reset-password", {
        token: "already-used",
        password: "new-password",
      })
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Invalid or expired token",
    });
    expect(mocks.userUpdate).not.toHaveBeenCalled();
  });

  it("rejects short reset passwords before token lookup", async () => {
    const response = await resetRoute.POST(
      jsonRequest("http://localhost/api/auth/reset-password", {
        token: "valid-token",
        password: "short",
      })
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Invalid reset request",
    });
    expect(mocks.tokenFindUnique).not.toHaveBeenCalled();
  });

  it("updates password and invalidates all outstanding tokens for the user", async () => {
    mocks.tokenFindUnique.mockResolvedValue({
      token: "valid-token",
      userId: 12,
      expiresAt: new Date(Date.now() + 60_000),
    });
    mocks.userUpdate.mockResolvedValue({});
    mocks.tokenDeleteMany.mockResolvedValue({ count: 3 });

    const response = await resetRoute.POST(
      jsonRequest("http://localhost/api/auth/reset-password", {
        token: "valid-token",
        password: "new-password",
      })
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      message: "Password updated successfully",
    });
    expect(mocks.userUpdate).toHaveBeenCalledWith({
      where: { id: 12 },
      data: { passwordHash: "new-hash" },
    });
    expect(mocks.tokenDeleteMany).toHaveBeenCalledWith({
      where: { userId: 12 },
    });
  });
});
