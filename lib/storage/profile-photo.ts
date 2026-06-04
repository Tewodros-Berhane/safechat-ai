import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { randomUUID } from "crypto";

export type SignedUpload = {
  uploadUrl: string;
  publicUrl: string;
  key: string;
  expiresAt: string;
};

export class ProfilePhotoValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProfilePhotoValidationError";
  }
}

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = new Map<string, string>([
  ["image/jpeg", "jpg"],
  ["image/jpg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
  ["image/gif", "gif"],
]);

type StorageConfig = {
  client: S3Client;
  bucket: string;
  publicBaseUrl: string;
  expiresInSeconds: number;
};

function getStorageConfig(): StorageConfig {
  const bucket = process.env.S3_BUCKET || process.env.AWS_S3_BUCKET;
  if (!bucket) {
    throw new Error("S3 bucket not configured");
  }

  const region = process.env.S3_REGION || process.env.AWS_REGION || "us-east-1";
  const endpoint = process.env.S3_ENDPOINT || undefined;
  const accessKeyId = process.env.S3_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID;
  const secretAccessKey =
    process.env.S3_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY;

  const credentials =
    accessKeyId && secretAccessKey ? { accessKeyId, secretAccessKey } : undefined;

  const client = new S3Client({
    region,
    endpoint,
    credentials,
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE === "true",
  });

  const publicBaseUrl =
    process.env.S3_PUBLIC_BASE_URL ||
    `https://${bucket}.s3.${region}.amazonaws.com`;
  const expiresInSeconds = Number(process.env.S3_UPLOAD_EXPIRES_IN || 60);

  return {
    client,
    bucket,
    publicBaseUrl: publicBaseUrl.replace(/\/$/, ""),
    expiresInSeconds,
  };
}

function getExtension(contentType: string) {
  return ALLOWED_TYPES.get(contentType);
}

export async function createProfilePhotoUpload(
  userId: number,
  contentType: string,
  contentLength: number
): Promise<SignedUpload> {
  const extension = getExtension(contentType);
  if (!extension) {
    throw new ProfilePhotoValidationError("Unsupported profile photo content type");
  }

  if (!Number.isFinite(contentLength) || contentLength <= 0) {
    throw new ProfilePhotoValidationError("Invalid profile photo size");
  }

  if (contentLength > MAX_BYTES) {
    throw new ProfilePhotoValidationError("Profile photo exceeds size limit");
  }

  const { client, bucket, publicBaseUrl, expiresInSeconds } = getStorageConfig();
  const key = `profiles/${userId}/${randomUUID()}.${extension}`;

  const command = new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    ContentType: contentType,
  });

  const uploadUrl = await getSignedUrl(client, command, {
    expiresIn: expiresInSeconds,
  });

  return {
    uploadUrl,
    publicUrl: `${publicBaseUrl}/${key}`,
    key,
    expiresAt: new Date(Date.now() + expiresInSeconds * 1000).toISOString(),
  };
}
