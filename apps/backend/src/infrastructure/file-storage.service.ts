/**
 * General file storage service for images and documents (PDF, etc.)
 * Supports local, R2 (S3-compatible), and Cloudinary storage providers
 */

import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl as presignS3Url } from "@aws-sdk/s3-request-presigner";
import crypto from "node:crypto";
import path from "node:path";
import fs from "node:fs/promises";
import { env } from "../config/env.js";
import { AppError } from "../common/exceptions/app-error.js";

export type FileStorageProvider = "local" | "r2" | "cloudinary";

export interface UploadedFile {
  provider: FileStorageProvider;
  url: string;
  key: string;
  fileName: string;
  contentType: string;
  size: number;
}

export interface FileUploadOptions {
  folder: string;
  contentType: string;
  originalName: string;
  size: number;
  skipDefaultValidation?: boolean;
  contentDisposition?: "inline" | "attachment";
}

// File validation rules
const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const ALLOWED_DOCUMENT_TYPES = ["application/pdf"];
const MAX_IMAGE_SIZE = 5 * 1024 * 1024; // 5MB
const MAX_DOCUMENT_SIZE = 25 * 1024 * 1024; // 25MB

/**
 * Validate file type and size
 */
export function validateFile(contentType: string, size: number): void {
  const isImage = ALLOWED_IMAGE_TYPES.includes(contentType);
  const isDocument = ALLOWED_DOCUMENT_TYPES.includes(contentType);

  if (!isImage && !isDocument) {
    throw AppError.badRequest(
      `Invalid file type. Allowed: images (${ALLOWED_IMAGE_TYPES.join(", ")}) or documents (${ALLOWED_DOCUMENT_TYPES.join(", ")})`,
    );
  }

  if (isImage && size > MAX_IMAGE_SIZE) {
    throw AppError.badRequest(`Image file too large. Maximum size: ${MAX_IMAGE_SIZE / 1024 / 1024}MB`);
  }

  if (isDocument && size > MAX_DOCUMENT_SIZE) {
    throw AppError.badRequest(`Document file too large. Maximum size: ${MAX_DOCUMENT_SIZE / 1024 / 1024}MB`);
  }
}

/**
 * Build safe object key with date-based path
 * Format: {folder}/{yyyy/MM}/{uuid}.{ext}
 */
export function buildFileObjectKey(folder: string, originalName: string): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");

  // Extract extension
  const ext = path.extname(originalName).toLowerCase() || ".bin";

  // Generate UUID for filename
  const uuid = crypto.randomUUID();

  // Build key: folder/yyyy/MM/uuid.ext
  return `${folder}/${year}/${month}/${uuid}${ext}`;
}

/**
 * Sanitize filename for safe storage
 */
export function sanitizeFileName(fileName: string): string {
  return fileName
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "") // Remove diacritics
    .replace(/[^\w.-]+/g, "-") // Replace special chars with dash
    .replace(/-+/g, "-") // Collapse multiple dashes
    .replace(/^-|-$/g, "") // Trim dashes
    .slice(0, 120) // Limit length
    || "file";
}

/**
 * Get R2 client instance
 */
function getR2Client(): S3Client {
  assertR2Config();

  return new S3Client({
    region: "auto",
    endpoint: env.R2_ENDPOINT!,
    credentials: {
      accessKeyId: env.R2_ACCESS_KEY_ID!,
      secretAccessKey: env.R2_SECRET_ACCESS_KEY!,
    },
  });
}

/**
 * Assert R2 configuration is complete
 */
function assertR2Config(): void {
  if (!env.R2_ENDPOINT || !env.R2_ACCESS_KEY_ID || !env.R2_SECRET_ACCESS_KEY || !env.R2_BUCKET) {
    throw new Error("R2 storage is enabled but R2_ENDPOINT/R2_ACCESS_KEY_ID/R2_SECRET_ACCESS_KEY/R2_BUCKET is missing");
  }
}

/**
 * Parse R2 URI (r2://{bucket}/{key})
 */
export function parseR2Uri(uri: string): { bucket: string; key: string } | null {
  if (!uri.startsWith("r2://")) return null;
  const withoutScheme = uri.slice("r2://".length);
  const slash = withoutScheme.indexOf("/");
  if (slash <= 0) return null;
  return {
    bucket: withoutScheme.slice(0, slash),
    key: withoutScheme.slice(slash + 1),
  };
}

function buildR2PublicUrl(baseUrl: string, key: string): string {
  const encodedKey = key.replace(/^\/+/, "").split("/").map(encodeURIComponent).join("/");
  return `${baseUrl.replace(/\/+$/, "")}/${encodedKey}`;
}

export function parseR2PublicUrl(url: string): string | null {
  if (!env.R2_PUBLIC_URL) return null;
  try {
    const base = new URL(env.R2_PUBLIC_URL);
    const target = new URL(url);
    const prefix = `${base.pathname.replace(/\/+$/, "")}/`;
    if (target.origin !== base.origin || !target.pathname.startsWith(prefix)) return null;
    return decodeURIComponent(target.pathname.slice(prefix.length)) || null;
  } catch {
    return null;
  }
}

/**
 * File Storage Service Interface
 */
export interface FileStorageService {
  uploadFile(buffer: Buffer, options: FileUploadOptions): Promise<UploadedFile>;
  deleteFile(urlOrKey: string): Promise<void>;
  getPublicUrl(key: string): string;
  getSignedUrl?(key: string, expiresInSeconds?: number): Promise<string>;
}

/**
 * Create R2 file storage service
 */
export function createR2FileStorageService(): FileStorageService {
  assertR2Config();
  const bucket = env.R2_BUCKET!;
  const publicUrl = env.R2_PUBLIC_URL;

  return {
    async uploadFile(buffer, options) {
      if (!options.skipDefaultValidation) {
        validateFile(options.contentType, options.size);
      }

      const key = buildFileObjectKey(options.folder, options.originalName);

      await getR2Client().send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: buffer,
          ContentType: options.contentType,
          ContentDisposition: options.contentDisposition ?? "inline",
          Metadata: {
            originalName: sanitizeFileName(options.originalName),
            uploadedAt: new Date().toISOString(),
          },
        }),
      );

      const url = publicUrl ? buildR2PublicUrl(publicUrl, key) : `r2://${bucket}/${key}`;

      return {
        provider: "r2",
        url,
        key,
        fileName: options.originalName,
        contentType: options.contentType,
        size: options.size,
      };
    },

    async deleteFile(urlOrKey) {
      const objectUri = parseR2Uri(urlOrKey);
      if (objectUri && (objectUri.bucket !== bucket || !objectUri.key)) {
        throw AppError.badRequest("Invalid R2 object URI for the configured bucket");
      }
      const key = objectUri?.key ?? parseR2PublicUrl(urlOrKey);
      if (!key && /^[a-z][a-z\d+.-]*:\/\//i.test(urlOrKey)) {
        throw AppError.badRequest("Invalid R2 public URL");
      }

      await getR2Client().send(
        new DeleteObjectCommand({
          Bucket: bucket,
          Key: key ?? urlOrKey,
        }),
      );
    },

    getPublicUrl(key) {
      if (!publicUrl) {
        throw new Error("R2_PUBLIC_URL is not configured");
      }
      return buildR2PublicUrl(publicUrl, key);
    },

    async getSignedUrl(key, expiresInSeconds = env.R2_SIGNED_URL_TTL_SECONDS) {
      return presignS3Url(
        getR2Client(),
        new GetObjectCommand({ Bucket: bucket, Key: key }),
        { expiresIn: expiresInSeconds },
      );
    },
  };
}

/**
 * Create default file storage service based on STORAGE_PROVIDER
 */
export function createDefaultFileStorageService(): FileStorageService {
  if (env.STORAGE_PROVIDER === "r2") {
    return createR2FileStorageService();
  }

  if (env.STORAGE_PROVIDER === "cloudinary") {
    throw new Error("Cloudinary file storage not yet implemented for general files");
  }

  throw new Error(`Local file storage not yet implemented for general files. Use R2 or Cloudinary. Current STORAGE_PROVIDER: ${env.STORAGE_PROVIDER}`);
}

// General uploads are optional. Resolve their provider when used, so an
// unconfigured optional provider cannot prevent the entire API from starting.
let defaultStorage: FileStorageService | undefined;
const storage = () => defaultStorage ??= createDefaultFileStorageService();
export type PrivateResearchFileLocation = "PRIVATE_LOCAL" | "PRIVATE_R2";

function privateResearchPath(key: string) {
  if (!/^research-outputs\/[a-f0-9-]{36}\/\d{4}\/\d{2}\/[a-f0-9-]{36}\.[a-z0-9]+$/i.test(key)) {
    throw AppError.notFound("Research file not found");
  }
  return path.resolve(process.cwd(), "uploads", "private", key);
}

function privateBucket() {
  const bucket = env.R2_PRIVATE_BUCKET;
  if (bucket && bucket === env.R2_BUCKET) {
    throw AppError.conflict("Research output storage requires a separate private bucket");
  }
  return bucket;
}

export const privateResearchFileStorage = {
  async save(projectId: string, name: string, bytes: Buffer): Promise<{ key: string; location: PrivateResearchFileLocation }> {
    const key = buildFileObjectKey(`research-outputs/${projectId}`, name);
    const bucket = env.STORAGE_PROVIDER === "r2" ? privateBucket() : undefined;
    if (bucket) {
      await getR2Client().send(new PutObjectCommand({
        Bucket: bucket, Key: key, Body: bytes, ContentType: "application/octet-stream",
        ContentDisposition: "attachment", CacheControl: "private, no-store",
      }));
      return { key, location: "PRIVATE_R2" };
    }
    const file = privateResearchPath(key);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, bytes, { flag: "wx", mode: 0o600 });
    return { key, location: "PRIVATE_LOCAL" };
  },
  async read(key: string, location?: PrivateResearchFileLocation): Promise<Buffer> {
    const file = privateResearchPath(key);
    if (location === "PRIVATE_LOCAL") {
      return fs.readFile(file).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") throw AppError.notFound("Research file not found");
        throw error;
      });
    }
    const bucket = location === "PRIVATE_R2" ? privateBucket() : env.R2_BUCKET;
    if (!bucket) throw AppError.notFound("Research file storage is unavailable");
    const result = await getR2Client().send(new GetObjectCommand({ Bucket: bucket, Key: key }), {
      abortSignal: AbortSignal.timeout(20_000),
    });
    if (!result.Body || result.ContentLength === undefined || result.ContentLength > 25 * 1024 * 1024) {
      throw AppError.notFound("Research file is unavailable");
    }
    return Buffer.from(await result.Body.transformToByteArray());
  },
  async remove(key: string, location: PrivateResearchFileLocation) {
    const file = privateResearchPath(key);
    if (location === "PRIVATE_LOCAL") await fs.unlink(file);
    else {
      const bucket = privateBucket();
      if (bucket) await getR2Client().send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    }
  },
};

export const fileStorageService: FileStorageService = {
  async uploadFile(buffer, options) { return storage().uploadFile(buffer, options); },
  async deleteFile(urlOrKey) { return storage().deleteFile(urlOrKey); },
  getPublicUrl(key) { return storage().getPublicUrl(key); },
  async getSignedUrl(key, expiresInSeconds) {
    const provider = storage();
    if (!provider.getSignedUrl) throw AppError.badRequest("Signed downloads are unavailable for this provider");
    return provider.getSignedUrl(key, expiresInSeconds);
  },
};
