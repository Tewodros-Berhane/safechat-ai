import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  userUpdate: vi.fn(),
  compare: vi.fn(),
  hash: vi.fn(),
  createProfilePhotoUpload: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/lib/auth/guards", () => ({
  requireUser: mocks.requireUser,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      update: mocks.userUpdate,
    },
  },
}));

vi.mock("bcrypt", () => ({
  default: {
    compare: mocks.compare,
    hash: mocks.hash,
  },
}));

vi.mock("@/lib/storage/profile-photo", () => {
  class ProfilePhotoValidationError extends Error {
    constructor(message: string) {
      super(message);
      this.name = "ProfilePhotoValidationError";
    }
  }

  return {
    createProfilePhotoUpload: mocks.createProfilePhotoUpload,
    ProfilePhotoValidationError,
  };
});

vi.mock("@/lib/observability", () => ({
  createRequestId: () => "test-request-id",
  logError: mocks.logError,
  withRequestId: <T>(response: T) => response,
  withTiming: async <T>(_name: string, fn: () => Promise<T>) => fn(),
}));

const passwordRoute = await import("@/app/api/user/password/route");
const photoRoute = await import("@/app/api/user/profile-photo/route");
const storage = await import("@/lib/storage/profile-photo");

const sessionUser = {
  id: 10,
  username: "alice",
  email: "alice@example.com",
  passwordHash: "stored-hash",
  role: "USER",
  status: "ACTIVE",
};

function jsonRequest(url: string, body: unknown) {
  return new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("password update route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireUser.mockResolvedValue(sessionUser);
    mocks.compare.mockResolvedValue(true);
    mocks.hash.mockResolvedValue("new-hash");
    mocks.userUpdate.mockResolvedValue({});
  });

  it("requires authentication", async () => {
    mocks.requireUser.mockResolvedValue(null);

    const response = await passwordRoute.POST(
      jsonRequest("http://localhost/api/user/password", {
        currentPassword: "old-password",
        newPassword: "new-password",
      })
    );

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "Unauthorized" });
    expect(mocks.compare).not.toHaveBeenCalled();
  });

  it("requires both current and new passwords", async () => {
    const response = await passwordRoute.POST(
      jsonRequest("http://localhost/api/user/password", {
        currentPassword: "old-password",
      })
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Current password and new password are required",
    });
    expect(mocks.userUpdate).not.toHaveBeenCalled();
  });

  it("rejects short new passwords before hash comparison", async () => {
    const response = await passwordRoute.POST(
      jsonRequest("http://localhost/api/user/password", {
        currentPassword: "old-password",
        newPassword: "short",
      })
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "New password must be at least 8 characters",
    });
    expect(mocks.compare).not.toHaveBeenCalled();
  });

  it("rejects an incorrect current password", async () => {
    mocks.compare.mockResolvedValue(false);

    const response = await passwordRoute.POST(
      jsonRequest("http://localhost/api/user/password", {
        currentPassword: "wrong-password",
        newPassword: "new-password",
      })
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Current password is incorrect",
    });
    expect(mocks.compare).toHaveBeenCalledWith("wrong-password", "stored-hash");
    expect(mocks.hash).not.toHaveBeenCalled();
    expect(mocks.userUpdate).not.toHaveBeenCalled();
  });

  it("hashes and stores a valid new password", async () => {
    const response = await passwordRoute.POST(
      jsonRequest("http://localhost/api/user/password", {
        currentPassword: "old-password",
        newPassword: "new-password",
      })
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ success: true });
    expect(mocks.compare).toHaveBeenCalledWith("old-password", "stored-hash");
    expect(mocks.hash).toHaveBeenCalledWith("new-password", 10);
    expect(mocks.userUpdate).toHaveBeenCalledWith({
      where: { id: 10 },
      data: { passwordHash: "new-hash" },
    });
  });
});

describe("profile photo route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireUser.mockResolvedValue(sessionUser);
    mocks.createProfilePhotoUpload.mockResolvedValue({
      uploadUrl: "https://uploads.example.test/signed",
      publicUrl: "https://cdn.example.test/profiles/10/photo.png",
      key: "profiles/10/photo.png",
      expiresAt: "2026-06-04T12:01:00.000Z",
    });
  });

  it("requires authentication", async () => {
    mocks.requireUser.mockResolvedValue(null);

    const response = await photoRoute.POST(
      jsonRequest("http://localhost/api/user/profile-photo", {
        contentType: "image/png",
        contentLength: 1024,
      })
    );

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "Unauthorized" });
    expect(mocks.createProfilePhotoUpload).not.toHaveBeenCalled();
  });

  it("requires content type and length", async () => {
    const response = await photoRoute.POST(
      jsonRequest("http://localhost/api/user/profile-photo", {
        contentType: "image/png",
      })
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "contentType and contentLength are required",
    });
    expect(mocks.createProfilePhotoUpload).not.toHaveBeenCalled();
  });

  it("returns unsupported content type as a validation error", async () => {
    mocks.createProfilePhotoUpload.mockRejectedValue(
      new storage.ProfilePhotoValidationError(
        "Unsupported profile photo content type"
      )
    );

    const response = await photoRoute.POST(
      jsonRequest("http://localhost/api/user/profile-photo", {
        contentType: "text/plain",
        contentLength: 1024,
      })
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Unsupported profile photo content type",
    });
    expect(mocks.logError).not.toHaveBeenCalled();
  });

  it("returns invalid size as a validation error", async () => {
    mocks.createProfilePhotoUpload.mockRejectedValue(
      new storage.ProfilePhotoValidationError("Invalid profile photo size")
    );

    const response = await photoRoute.POST(
      jsonRequest("http://localhost/api/user/profile-photo", {
        contentType: "image/png",
        contentLength: 0,
      })
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Invalid profile photo size",
    });
    expect(mocks.logError).not.toHaveBeenCalled();
  });

  it("creates a signed upload for valid photo metadata", async () => {
    const response = await photoRoute.POST(
      jsonRequest("http://localhost/api/user/profile-photo", {
        contentType: "image/png",
        contentLength: "2048",
      })
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      upload: {
        uploadUrl: "https://uploads.example.test/signed",
        publicUrl: "https://cdn.example.test/profiles/10/photo.png",
        key: "profiles/10/photo.png",
        expiresAt: "2026-06-04T12:01:00.000Z",
      },
    });
    expect(mocks.createProfilePhotoUpload).toHaveBeenCalledWith(
      10,
      "image/png",
      2048
    );
  });
});
