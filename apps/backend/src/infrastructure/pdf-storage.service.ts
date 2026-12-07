import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl as presignS3Url } from "@aws-sdk/s3-request-presigner";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { env } from "../config/env.js";
import { cloudinaryPrivateDownloadUrl, deleteCloudinaryAsset, uploadCloudinaryBuffer } from "./cloudinary-storage.service.js";

export type PdfStorageProvider = "local" | "r2" | "cloudinary";

export interface StoredPdf {
  provider: PdfStorageProvider;
  uri: string;
  key: string;
}

type PutObjectInput = {
  Bucket: string;
  Key: string;
  Body: Buffer;
  ContentType: string;
};

interface BaseStorageOptions {
  randomId?: () => string;
}

interface LocalStorageOptions extends BaseStorageOptions {
  provider: "local";
  uploadsDir: string;
  mkdir?: typeof fs.mkdir;
  writeFile?: typeof fs.writeFile;
  unlink?: typeof fs.unlink;
}

interface R2StorageOptions extends BaseStorageOptions {
  provider: "r2";
  bucket: string;
  putObject?: (input: PutObjectInput) => Promise<unknown>;
  deleteObject?: (input: { Bucket: string; Key: string }) => Promise<unknown>;
  getSignedUrl?: (key: string, expiresInSeconds: number) => Promise<string>;
}

interface CloudinaryStorageOptions extends BaseStorageOptions {
  provider: "cloudinary";
  cloudName: string;
  upload?: (input: { key: string; body: Buffer }) => Promise<unknown>;
  deleteObject?: (key: string) => Promise<unknown>;
  getSignedUrl?: (key: string, expiresInSeconds: number) => Promise<string>;
}

export type PdfStorageOptions = LocalStorageOptions | R2StorageOptions | CloudinaryStorageOptions;

export interface PdfStorageService {
  savePdf(buffer: Buffer, originalName: string): Promise<StoredPdf>;
  deletePdf(uri: string): Promise<void>;
  getSignedDownloadUrl(uri: string, expiresInSeconds?: number): Promise<string | null>;
  resolveLocalPath(uri: string): string | null;
}

export function buildPdfObjectKey(originalName: string, id: string = crypto.randomUUID()): string {
  const base = path.basename(originalName || "paper.pdf");
  const withoutExt = base.replace(/\.pdf$/i, "");
  const safeName = withoutExt
    .normalize("NFKD")
    .replace(/[^\w.-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 120) || "paper";
  return `papers/${id}-${safeName}.pdf`;
}

export function createPdfStorageService(options: PdfStorageOptions): PdfStorageService {
  const randomId = options.randomId ?? (() => crypto.randomUUID());

  if (options.provider === "local") {
    const mkdir = options.mkdir ?? fs.mkdir;
    const writeFile = options.writeFile ?? fs.writeFile;
    const unlink = options.unlink ?? fs.unlink;
    const uploadsDir = options.uploadsDir;
    const absoluteDir = path.resolve(uploadsDir);

    return {
      async savePdf(buffer, originalName) {
        const key = buildPdfObjectKey(originalName, randomId());
        const filename = key.split("/").at(-1)!;
        const absolutePath = path.join(absoluteDir, filename);
        await mkdir(absoluteDir, { recursive: true });
        await writeFile(absolutePath, buffer);
        return { provider: "local", uri: `/uploads/${filename}`, key: filename };
      },
      async deletePdf(uri) {
        const localPath = this.resolveLocalPath(uri);
        if (!localPath) return;
        try {
          await unlink(localPath);
        } catch {
          // Ignore missing files; DB state is the source of truth for availability.
        }
      },
      async getSignedDownloadUrl() {
        return null;
      },
      resolveLocalPath(uri) {
        if (!uri || uri.startsWith("r2://")) return null;
        const prefix = "/uploads/";
        if (!uri.startsWith(prefix)) return null;
        const requestedName = uri.slice(prefix.length);
        const filename = path.basename(requestedName);
        if (!filename || filename !== requestedName) return null;
        const resolved = path.resolve(absoluteDir, filename);
        if (!resolved.startsWith(`${absoluteDir}${path.sep}`)) return null;
        return resolved;
      },
    };
  }

  if (options.provider === "cloudinary") {
    const cloudName = options.cloudName;
    const upload = options.upload;
    const deleteObject = options.deleteObject;
    const getSignedUrl = options.getSignedUrl;

    return {
      async savePdf(buffer, originalName) {
        const key = buildPdfObjectKey(originalName, randomId());
        if (upload) {
          await upload({ key, body: buffer });
        } else {
          await uploadCloudinaryBuffer(buffer, {
            resource_type: "raw",
            type: "authenticated",
            public_id: key,
            overwrite: true,
          });
        }
        return { provider: "cloudinary", uri: `cloudinary://${cloudName}/${key}`, key };
      },
      async deletePdf(uri) {
        const parsed = parseCloudinaryUri(uri);
        if (!parsed) return;
        if (deleteObject) {
          await deleteObject(parsed.key);
          return;
        }
        await deleteCloudinaryAsset(parsed.key, { resource_type: "raw", type: "authenticated" });
      },
      async getSignedDownloadUrl(uri, expiresInSeconds = env.R2_SIGNED_URL_TTL_SECONDS) {
        const parsed = parseCloudinaryUri(uri);
        if (!parsed?.key || parsed.cloudName !== cloudName) return null;
        if (getSignedUrl) return getSignedUrl(parsed.key, expiresInSeconds);
        return cloudinaryPrivateDownloadUrl(parsed.key, expiresInSeconds);
      },
      resolveLocalPath() {
        return null;
      },
    };
  }

  const bucket = options.bucket;
  const putObject = options.putObject;
  const deleteObject = options.deleteObject;
  const getSignedUrl = options.getSignedUrl;

  return {
    async savePdf(buffer, originalName) {
      const key = buildPdfObjectKey(originalName, randomId());
      await putR2Object({ bucket, key, body: buffer, putObject });
      return { provider: "r2", uri: `r2://${bucket}/${key}`, key };
    },
    async deletePdf(uri) {
      const parsed = parseR2Uri(uri);
      if (!parsed) return;
      if (deleteObject) {
        await deleteObject({ Bucket: parsed.bucket, Key: parsed.key });
        return;
      }
      await getR2Client().send(new DeleteObjectCommand({ Bucket: parsed.bucket, Key: parsed.key }));
    },
    async getSignedDownloadUrl(uri, expiresInSeconds = env.R2_SIGNED_URL_TTL_SECONDS) {
      const parsed = parseR2Uri(uri);
      if (!parsed) return null;
      if (getSignedUrl) return getSignedUrl(parsed.key, expiresInSeconds);
      return presignS3Url(
        getR2Client(),
        new GetObjectCommand({ Bucket: parsed.bucket, Key: parsed.key }),
        { expiresIn: expiresInSeconds },
      );
    },
    resolveLocalPath() {
      return null;
    },
  };
}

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

export function parseCloudinaryUri(uri: string): { cloudName: string; key: string } | null {
  if (!uri.startsWith("cloudinary://")) return null;
  const withoutScheme = uri.slice("cloudinary://".length);
  const slash = withoutScheme.indexOf("/");
  if (slash <= 0) return null;
  return {
    cloudName: withoutScheme.slice(0, slash),
    key: withoutScheme.slice(slash + 1),
  };
}

function getR2Client(): S3Client {
  assertR2Config();
  const endpoint = env.R2_ENDPOINT!;
  const accessKeyId = env.R2_ACCESS_KEY_ID!;
  const secretAccessKey = env.R2_SECRET_ACCESS_KEY!;

  return new S3Client({
    region: "auto",
    endpoint,
    credentials: {
      accessKeyId,
      secretAccessKey,
    },
  });
}

async function putR2Object(args: {
  bucket: string;
  key: string;
  body: Buffer;
  putObject?: (input: PutObjectInput) => Promise<unknown>;
}) {
  const input = {
    Bucket: args.bucket,
    Key: args.key,
    Body: args.body,
    ContentType: "application/pdf",
  };
  if (args.putObject) {
    await args.putObject(input);
    return;
  }
  await getR2Client().send(new PutObjectCommand(input));
}

function assertR2Config() {
  if (!env.R2_ENDPOINT || !env.R2_ACCESS_KEY_ID || !env.R2_SECRET_ACCESS_KEY || !env.R2_BUCKET) {
    throw new Error("R2 storage is enabled but R2_ENDPOINT/R2_ACCESS_KEY_ID/R2_SECRET_ACCESS_KEY/R2_BUCKET is missing");
  }
}

export function createDefaultPdfStorageService(): PdfStorageService {
  if (env.STORAGE_PROVIDER === "r2") assertR2Config();
  const local = createPdfStorageService({ provider: "local", uploadsDir: "uploads" });
  const r2 = env.R2_BUCKET && env.R2_ENDPOINT && env.R2_ACCESS_KEY_ID && env.R2_SECRET_ACCESS_KEY
    ? createPdfStorageService({ provider: "r2", bucket: env.R2_BUCKET }) : undefined;
  const cloudinary = env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET
    ? createPdfStorageService({ provider: "cloudinary", cloudName: env.CLOUDINARY_CLOUD_NAME }) : undefined;
  const storage = env.STORAGE_PROVIDER === "r2" ? r2! : env.STORAGE_PROVIDER === "cloudinary" ? cloudinary! : local;

  // The URI records where the file was written. The configured provider only selects new writes.
  const providerFor = (uri: string) => {
    if (uri.startsWith("/uploads/")) return local;
    const r2Uri = parseR2Uri(uri);
    if (r2Uri?.key) return r2;
    const cloudinaryUri = parseCloudinaryUri(uri);
    if (cloudinaryUri?.key && cloudinaryUri.cloudName === env.CLOUDINARY_CLOUD_NAME) return cloudinary;
    return undefined;
  };
  return {
    savePdf: (buffer, originalName) => storage.savePdf(buffer, originalName),
    resolveLocalPath: (uri) => local.resolveLocalPath(uri),
    async deletePdf(uri) {
      await providerFor(uri)?.deletePdf(uri);
    },
    async getSignedDownloadUrl(uri, expiresInSeconds) {
      return await providerFor(uri)?.getSignedDownloadUrl(uri, expiresInSeconds) ?? null;
    },
  };
}

export const pdfStorageService = createDefaultPdfStorageService();
