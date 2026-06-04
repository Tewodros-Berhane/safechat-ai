import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextAuthOptions } from "next-auth";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  compare: vi.fn(),
  rateLimit: vi.fn(),
}));

vi.mock("next-auth", () => ({
  default: vi.fn(() => vi.fn()),
}));

vi.mock("next-auth/providers/credentials", () => ({
  default: vi.fn((config: unknown) => config),
}));

vi.mock("@auth/prisma-adapter", () => ({
  PrismaAdapter: vi.fn(() => ({})),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: mocks.findUnique,
    },
  },
}));

vi.mock("bcrypt", () => ({
  default: {
    compare: mocks.compare,
  },
}));

vi.mock("@/lib/rate-limit", () => ({
  getClientIp: () => "127.0.0.1",
  rateLimit: mocks.rateLimit,
}));

vi.mock("@/lib/observability", () => ({
  createRequestId: () => "test-request-id",
  logError: vi.fn(),
  withRequestId: <T>(response: T) => response,
  withTiming: async <T>(_name: string, fn: () => Promise<T>) => fn(),
}));

const { authOptions } = await import("@/app/api/auth/[...nextauth]/route");

type CredentialsProviderConfig = {
  authorize: (
    credentials: unknown,
    req?: { headers?: Headers | Record<string, string> }
  ) => Promise<unknown>;
};

const credentialsProvider = authOptions.providers[0] as unknown as CredentialsProviderConfig;
const callbacks = authOptions.callbacks as NonNullable<NextAuthOptions["callbacks"]>;
const jwtCallback = callbacks.jwt as NonNullable<typeof callbacks.jwt>;
const sessionCallback = callbacks.session as NonNullable<typeof callbacks.session>;

const activeUser = {
  id: 12,
  username: "alice",
  email: "alice@example.com",
  passwordHash: "stored-hash",
  role: "MODERATOR",
  status: "ACTIVE",
  profilePic: "/avatar.png",
};

describe("auth login and session behavior", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.rateLimit.mockResolvedValue({
      ok: true,
      remaining: 9,
      resetAt: Date.now() + 60_000,
    });
    mocks.findUnique.mockResolvedValue(activeUser);
    mocks.compare.mockResolvedValue(true);
  });

  it("rejects missing or invalid credentials before user lookup", async () => {
    await expect(credentialsProvider.authorize({ email: "bad", password: "" }))
      .rejects.toThrow("Missing email or password");

    expect(mocks.rateLimit).not.toHaveBeenCalled();
    expect(mocks.findUnique).not.toHaveBeenCalled();
    expect(mocks.compare).not.toHaveBeenCalled();
  });

  it("rejects unknown users", async () => {
    mocks.findUnique.mockResolvedValue(null);

    await expect(
      credentialsProvider.authorize({
        email: "Alice@Example.com",
        password: "password123",
      })
    ).rejects.toThrow("User not found");

    expect(mocks.findUnique).toHaveBeenCalledWith({
      where: { email: "alice@example.com" },
    });
    expect(mocks.compare).not.toHaveBeenCalled();
  });

  it("rejects inactive users before password comparison", async () => {
    mocks.findUnique.mockResolvedValue({ ...activeUser, status: "SUSPENDED" });

    await expect(
      credentialsProvider.authorize({
        email: "alice@example.com",
        password: "password123",
      })
    ).rejects.toThrow("Account is not active");

    expect(mocks.compare).not.toHaveBeenCalled();
  });

  it("rejects invalid passwords", async () => {
    mocks.compare.mockResolvedValue(false);

    await expect(
      credentialsProvider.authorize({
        email: "alice@example.com",
        password: "wrong-password",
      })
    ).rejects.toThrow("Invalid password");

    expect(mocks.compare).toHaveBeenCalledWith("wrong-password", "stored-hash");
  });

  it("returns a safe successful login shape without credential hashes", async () => {
    const user = await credentialsProvider.authorize({
      email: "Alice@Example.com",
      password: "password123",
    });

    expect(user).toEqual({
      id: "12",
      email: "alice@example.com",
      name: "alice",
      image: "/avatar.png",
    });
    expect(JSON.stringify(user)).not.toContain("stored-hash");
    expect(mocks.compare).toHaveBeenCalledWith("password123", "stored-hash");
  });

  it("stores id and role on jwt tokens during initial sign-in", async () => {
    mocks.findUnique.mockResolvedValue({ id: 12, role: "MODERATOR" });

    const token = await jwtCallback({
      token: { email: "alice@example.com" },
      user: { id: "12", email: "alice@example.com" },
      account: null,
      profile: undefined,
      trigger: "signIn",
      isNewUser: false,
      session: undefined,
    } as unknown as Parameters<typeof jwtCallback>[0]);

    expect(token).toMatchObject({
      email: "alice@example.com",
      id: 12,
      role: "MODERATOR",
    });
    expect(mocks.findUnique).toHaveBeenCalledWith({
      where: { id: 12 },
      select: { id: true, role: true },
    });
  });

  it("copies token id and role into session user fields", async () => {
    const session = await sessionCallback({
      session: {
        user: { email: "alice@example.com" },
        expires: "2026-06-04T12:00:00.000Z",
      },
      token: {
        id: 12,
        role: "MODERATOR",
      },
      user: undefined,
      newSession: undefined,
      trigger: "update",
    } as unknown as Parameters<typeof sessionCallback>[0]);

    expect(session).toEqual({
      user: {
        email: "alice@example.com",
        id: 12,
        role: "MODERATOR",
      },
      expires: "2026-06-04T12:00:00.000Z",
    });
  });
});
