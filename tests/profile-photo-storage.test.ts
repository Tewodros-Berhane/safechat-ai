import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  randomUUID: vi.fn(),
  s3Client: vi.fn(),
  putObjectCommand: vi.fn(),
  getSignedUrl: vi.fn(),
}));

vi.mock("crypto", () => ({
  randomUUID: mocks.randomUUID,
}));

vi.mock("@aws-sdk/client-s3", () => {
  class S3Client {
    constructor(input: unknown) {
      mocks.s3Client(input);
    }
  }

  class PutObjectCommand {
    input: unknown;

    constructor(input: unknown) {
      this.input = input;
      mocks.putObjectCommand(input);
    }
  }

  return { PutObjectCommand, S3Client };
});

vi.mock("@aws-sdk/s3-request-presigner", () => ({
  getSignedUrl: mocks.getSignedUrl,
}));

const storage = await import("@/lib/storage/profile-photo");

const storageEnvKeys = [
  "S3_BUCKET",
  "AWS_S3_BUCKET",
  "S3_REGION",
  "AWS_REGION",
  "S3_ENDPOINT",
  "S3_ACCESS_KEY_ID",
  "AWS_ACCESS_KEY_ID",
  "S3_SECRET_ACCESS_KEY",
  "AWS_SECRET_ACCESS_KEY",
  "S3_FORCE_PATH_STYLE",
  "S3_PUBLIC_BASE_URL",
  "S3_UPLOAD_EXPIRES_IN",
];

describe("profile photo storage validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const key of storageEnvKeys) {
      delete process.env[key];
    }

    process.env.S3_BUCKET = "safechat-uploads";
    process.env.S3_REGION = "us-west-2";
    process.env.S3_PUBLIC_BASE_URL = "https://cdn.example.test/";
    process.env.S3_UPLOAD_EXPIRES_IN = "120";
    mocks.randomUUID.mockReturnValue("fixed-upload-id");
    mocks.getSignedUrl.mockResolvedValue("https://signed.example.test/upload");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-04T12:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
    for (const key of storageEnvKeys) {
      delete process.env[key];
    }
  });

  it.each([
    ["text/plain"],
    ["image/svg+xml"],
    ["IMAGE/PNG"],
    [""],
  ])("rejects unsupported content type %s", async (contentType) => {
    await expect(
      storage.createProfilePhotoUpload(10, contentType, 1024)
    ).rejects.toThrow(storage.ProfilePhotoValidationError);

    expect(mocks.s3Client).not.toHaveBeenCalled();
    expect(mocks.getSignedUrl).not.toHaveBeenCalled();
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects invalid photo size %s",
    async (contentLength) => {
      await expect(
        storage.createProfilePhotoUpload(10, "image/png", contentLength)
      ).rejects.toThrow("Invalid profile photo size");

      expect(mocks.s3Client).not.toHaveBeenCalled();
      expect(mocks.getSignedUrl).not.toHaveBeenCalled();
    }
  );

  it("rejects photos larger than the configured maximum", async () => {
    await expect(
      storage.createProfilePhotoUpload(10, "image/png", 5 * 1024 * 1024 + 1)
    ).rejects.toThrow("Profile photo exceeds size limit");

    expect(mocks.s3Client).not.toHaveBeenCalled();
    expect(mocks.getSignedUrl).not.toHaveBeenCalled();
  });

  it("requires a configured bucket before signing uploads", async () => {
    delete process.env.S3_BUCKET;

    await expect(
      storage.createProfilePhotoUpload(10, "image/png", 1024)
    ).rejects.toThrow("S3 bucket not configured");

    expect(mocks.getSignedUrl).not.toHaveBeenCalled();
  });

  it("generates sanitized profile keys and public URLs", async () => {
    const upload = await storage.createProfilePhotoUpload(10, "image/jpeg", 1024);

    expect(upload).toEqual({
      uploadUrl: "https://signed.example.test/upload",
      publicUrl: "https://cdn.example.test/profiles/10/fixed-upload-id.jpg",
      key: "profiles/10/fixed-upload-id.jpg",
      expiresAt: "2026-06-04T12:02:00.000Z",
    });
    expect(mocks.randomUUID).toHaveBeenCalled();
  });

  it("passes content type, bucket, key, and expiry constraints to signed uploads", async () => {
    await storage.createProfilePhotoUpload(42, "image/webp", 2048);

    expect(mocks.s3Client).toHaveBeenCalledWith(
      expect.objectContaining({
        region: "us-west-2",
        endpoint: undefined,
        forcePathStyle: false,
      })
    );
    expect(mocks.putObjectCommand).toHaveBeenCalledWith({
      Bucket: "safechat-uploads",
      Key: "profiles/42/fixed-upload-id.webp",
      ContentType: "image/webp",
    });
    expect(mocks.getSignedUrl).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        input: {
          Bucket: "safechat-uploads",
          Key: "profiles/42/fixed-upload-id.webp",
          ContentType: "image/webp",
        },
      }),
      { expiresIn: 120 }
    );
  });

  it("supports path-style endpoints and explicit credentials when configured", async () => {
    process.env.S3_ENDPOINT = "http://localhost:9000";
    process.env.S3_ACCESS_KEY_ID = "test-key";
    process.env.S3_SECRET_ACCESS_KEY = "test-secret";
    process.env.S3_FORCE_PATH_STYLE = "true";

    await storage.createProfilePhotoUpload(10, "image/gif", 1024);

    expect(mocks.s3Client).toHaveBeenCalledWith(
      expect.objectContaining({
        endpoint: "http://localhost:9000",
        forcePathStyle: true,
        credentials: {
          accessKeyId: "test-key",
          secretAccessKey: "test-secret",
        },
      })
    );
  });
});
