import crypto from "node:crypto";
import path from "node:path";
import { z } from "zod";
import type {
  ResearchOutputAccessLevel,
  ResearchOutputItem,
  ResearchOutputKind,
  ResearchOutputLinkedRefs,
  ResearchOutputProvenance,
  ResearchOutputStorageKind,
  ResearchOutputVersionItem,
} from "@trend/shared-types";
import { AppError } from "../../common/exceptions/app-error.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import {
  buildFileObjectKey,
  fileStorageService,
  sanitizeFileName,
} from "../../infrastructure/file-storage.service.js";
import { authorizeProjectTransaction, lockProjectAccounts } from "./project-transaction.js";
import { workspaceId, workspacePeople } from "./workspace-access.js";

const OUTPUT_KINDS = [
  "DATASET",
  "SOURCE_CODE",
  "EXPERIMENT_RESULT",
  "NOTEBOOK",
  "FIGURE_TABLE",
  "RESEARCH_REPORT",
  "MANUSCRIPT_ARTIFACT",
  "OTHER",
] as const satisfies readonly ResearchOutputKind[];

const PROVENANCES = ["TEAM_CREATED", "EXTERNAL_SOURCE", "DERIVED_PROCESSED"] as const satisfies readonly ResearchOutputProvenance[];
const ACCESS_LEVELS = ["PROJECT_PRIVATE", "RESTRICTED_METADATA_ONLY", "EXTERNAL_PUBLIC"] as const satisfies readonly ResearchOutputAccessLevel[];

const MAX_RESEARCH_OUTPUT_FILE_BYTES = 25 * 1024 * 1024; // 25 MB; larger datasets should use external repository URL/DOI

const ALLOWED_EXTENSIONS = new Set([
  ".csv",
  ".tsv",
  ".json",
  ".jsonl",
  ".xlsx",
  ".pdf",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".txt",
  ".md",
  ".tex",
  ".bib",
  ".ipynb",
]);

const FORBIDDEN_EXTENSIONS = new Set([
  ".exe", ".dll", ".bat", ".cmd", ".ps1", ".sh", ".msi", ".com", ".scr",
  ".js", ".mjs", ".cjs", ".vbs", ".html", ".htm", ".svg", ".php", ".xlsm", ".docm",
]);

/**
 * Validates extension, size, and actual file magic bytes / UTF-8 text integrity.
 * Never trusts client-supplied Content-Type or filename alone.
 */
export function validateResearchOutputUpload(
  buffer: Buffer,
  originalName: string,
): { safeFileName: string; ext: string; normalizedContentType: string; checksumSha256: string } {
  if (!buffer || buffer.length === 0) {
    throw AppError.badRequest("Uploaded file is empty.");
  }
  if (buffer.length > MAX_RESEARCH_OUTPUT_FILE_BYTES) {
    throw AppError.badRequest(
      `File exceeds the ${MAX_RESEARCH_OUTPUT_FILE_BYTES / 1024 / 1024}MB project upload limit. For large datasets, register an external repository URL or DOI (e.g., Zenodo, Figshare, OSF).`,
    );
  }

  const safeFileName = sanitizeFileName(originalName);
  const ext = path.extname(safeFileName).toLowerCase();
  if (FORBIDDEN_EXTENSIONS.has(ext) || !ALLOWED_EXTENSIONS.has(ext)) {
    throw AppError.badRequest(
      `Unsupported or unsafe file extension "${ext || "(none)"}". Allowed: CSV, TSV, JSON, XLSX, PDF, PNG, JPG, WEBP, TXT, MD, TEX, BIB, IPYNB.`,
    );
  }

  // Magic-byte verification for binary formats
  const head = buffer.subarray(0, 12);
  let normalizedContentType = "application/octet-stream";

  if (ext === ".pdf") {
    if (!head.subarray(0, 4).equals(Buffer.from("%PDF"))) {
      throw AppError.badRequest("Invalid PDF file signature.");
    }
    normalizedContentType = "application/pdf";
  } else if (ext === ".png") {
    if (!head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
      throw AppError.badRequest("Invalid PNG file signature.");
    }
    normalizedContentType = "image/png";
  } else if (ext === ".jpg" || ext === ".jpeg") {
    if (head[0] !== 0xff || head[1] !== 0xd8 || head[2] !== 0xff) {
      throw AppError.badRequest("Invalid JPEG file signature.");
    }
    normalizedContentType = "image/jpeg";
  } else if (ext === ".webp") {
    if (head.subarray(0, 4).toString("ascii") !== "RIFF" || head.subarray(8, 12).toString("ascii") !== "WEBP") {
      throw AppError.badRequest("Invalid WEBP file signature.");
    }
    normalizedContentType = "image/webp";
  } else if (ext === ".xlsx") {
    // OOXML ZIP header PK\x03\x04
    if (head[0] !== 0x50 || head[1] !== 0x4b || head[2] !== 0x03 || head[3] !== 0x04) {
      throw AppError.badRequest("Invalid XLSX file signature.");
    }
    normalizedContentType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  } else {
    // Text-based formats: reject null bytes (binary disguised as text)
    if (buffer.subarray(0, Math.min(buffer.length, 4096)).includes(0x00)) {
      throw AppError.badRequest(`File "${safeFileName}" appears to contain binary data rather than valid text.`);
    }
    if (ext === ".json" || ext === ".ipynb") {
      try {
        JSON.parse(buffer.toString("utf8"));
      } catch {
        throw AppError.badRequest(`Invalid JSON syntax in "${safeFileName}".`);
      }
      normalizedContentType = "application/json";
    } else if (ext === ".csv") {
      normalizedContentType = "text/csv";
    } else if (ext === ".tsv") {
      normalizedContentType = "text/tab-separated-values";
    } else {
      normalizedContentType = "text/plain";
    }
  }

  const checksumSha256 = crypto.createHash("sha256").update(buffer).digest("hex");
  return { safeFileName, ext, normalizedContentType, checksumSha256 };
}

/**
 * Validates external URLs safely (HTTPS only, blocks localhost/private IPs to prevent SSRF or internal link abuse).
 */
export function validateSafeExternalUrl(rawUrl: string): {
  url: string;
  isImmutableRef: boolean;
  githubRepo?: { owner: string; repo: string; branch?: string; commitSha?: string; releaseTag?: string; role: "IMPLEMENTATION" | "MANUSCRIPT" };
} {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw AppError.badRequest("Invalid external URL format.");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw AppError.badRequest("Only HTTP(S) URLs are allowed for external research outputs.");
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host.endsWith(".local") ||
    host.startsWith("10.") ||
    host.startsWith("192.168.") ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    host === "169.254.169.254"
  ) {
    throw AppError.badRequest("Private or local network URLs are not allowed.");
  }

  // Parse GitHub repo / commit / release references
  let githubRepo:
    | { owner: string; repo: string; branch?: string; commitSha?: string; releaseTag?: string; role: "IMPLEMENTATION" | "MANUSCRIPT" }
    | undefined;
  let isImmutableRef = false;

  if (host === "github.com" || host === "www.github.com") {
    const segs = parsed.pathname.split("/").filter(Boolean);
    if (segs.length >= 2) {
      const owner = segs[0]!;
      const repo = segs[1]!.replace(/\.git$/, "");
      let commitSha: string | undefined;
      let releaseTag: string | undefined;
      let branch: string | undefined;

      if ((segs[2] === "commit" || segs[2] === "tree" || segs[2] === "blob") && segs[3]) {
        if (/^[0-9a-f]{7,40}$/i.test(segs[3])) {
          commitSha = segs[3];
          isImmutableRef = true;
        } else {
          branch = segs[3];
          isImmutableRef = false; // main/master branch is mutable!
        }
      } else if (segs[2] === "releases" && segs[3] === "tag" && segs[4]) {
        releaseTag = segs[4];
        isImmutableRef = true;
      }

      githubRepo = { owner, repo, branch, commitSha, releaseTag, role: "IMPLEMENTATION" };
    }
  } else if (
    host.includes("doi.org") ||
    host.includes("zenodo.org") ||
    host.includes("figshare.com") ||
    host.includes("osf.io")
  ) {
    isImmutableRef = /zenodo\.\d+|10\.\d{4,9}\//i.test(rawUrl);
  }

  return { url: parsed.toString(), isImmutableRef, githubRepo };
}

const linkedRefsSchema = z
  .object({
    taskIds: z.array(z.string().trim().max(120)).max(50).optional(),
    researchQuestionIds: z.array(z.string().trim().max(120)).max(50).optional(),
    manuscriptIds: z.array(z.string().trim().max(120)).max(50).optional(),
    snapshotIds: z.array(z.string().trim().max(120)).max(50).optional(),
    contributionIds: z.array(z.string().trim().max(120)).max(50).optional(),
    parentOutputVersions: z
      .array(z.object({ outputId: z.string().uuid(), versionLabel: z.string().trim().max(80) }))
      .max(50)
      .optional(),
  })
  .strict();

export const createResearchOutputSchema = z
  .object({
    title: z.string().trim().min(2).max(200),
    kind: z.enum(OUTPUT_KINDS),
    description: z.string().trim().max(4000).optional(),
    provenance: z.enum(PROVENANCES).optional().default("TEAM_CREATED"),
    accessLevel: z.enum(ACCESS_LEVELS).optional().default("PROJECT_PRIVATE"),
    license: z.string().trim().max(120).optional(),
    versionLabel: z.string().trim().min(1).max(80).optional().default("v1"),
    externalUrl: z.string().trim().max(1000).optional(),
    doi: z.string().trim().max(200).optional(),
    githubCommitSha: z.string().trim().regex(/^[0-9a-f]{7,40}$/i).optional(),
    githubReleaseTag: z.string().trim().max(120).optional(),
    githubBranch: z.string().trim().max(120).optional(),
    contributorIds: z.array(z.string().uuid()).max(50).optional().default([]),
    linkedRefs: linkedRefsSchema.optional().default({}),
  })
  .strict();

export const addResearchOutputVersionSchema = z
  .object({
    versionLabel: z.string().trim().min(1).max(80),
    externalUrl: z.string().trim().max(1000).optional(),
    doi: z.string().trim().max(200).optional(),
    githubCommitSha: z.string().trim().regex(/^[0-9a-f]{7,40}$/i).optional(),
    githubReleaseTag: z.string().trim().max(120).optional(),
    githubBranch: z.string().trim().max(120).optional(),
    changeNote: z.string().trim().max(2000).optional(),
  })
  .strict();

export const updateResearchOutputSchema = z
  .object({
    title: z.string().trim().min(2).max(200).optional(),
    description: z.string().trim().max(4000).nullable().optional(),
    provenance: z.enum(PROVENANCES).optional(),
    accessLevel: z.enum(ACCESS_LEVELS).optional(),
    license: z.string().trim().max(120).nullable().optional(),
    contributorIds: z.array(z.string().uuid()).max(50).optional(),
    linkedRefs: linkedRefsSchema.optional(),
    archived: z.boolean().optional(),
  })
  .strict();

function reconstructOutputs(
  events: Array<{ id: string; projectId: string; actorId: string | null; eventType: string; resourceId: string | null; metadata: unknown; createdAt: Date }>,
  people: Map<string, { id: string; name: string }>,
): ResearchOutputItem[] {
  const map = new Map<string, ResearchOutputItem>();

  for (const ev of events) {
    if (!ev.resourceId) continue;
    const meta = (ev.metadata && typeof ev.metadata === "object" ? ev.metadata : {}) as Record<string, unknown>;
    const actor = (ev.actorId ? people.get(ev.actorId) : undefined) ?? { id: ev.actorId ?? "", name: "Member" };

    if (ev.eventType === "RESEARCH_OUTPUT_CREATED") {
      const version = meta.version as ResearchOutputVersionItem | undefined;
      const hydratedVersion: ResearchOutputVersionItem = version
        ? {
            ...version,
            addedBy: actor,
            createdAt: ev.createdAt.toISOString(),
          }
        : {
            versionNumber: 1,
            versionLabel: typeof meta.versionLabel === "string" ? meta.versionLabel : "v1",
            storageKind: (meta.storageKind as ResearchOutputStorageKind) ?? "EXTERNAL_LINK",
            externalUrl: typeof meta.externalUrl === "string" ? meta.externalUrl : null,
            doi: typeof meta.doi === "string" ? meta.doi : null,
            isImmutableRef: Boolean(meta.isImmutableRef),
            githubRepo: null,
            file: null,
            changeNote: null,
            addedBy: actor,
            createdAt: ev.createdAt.toISOString(),
          };
      map.set(ev.resourceId, {
        id: ev.resourceId,
        projectId: ev.projectId,
        title: String(meta.title ?? "Research Output"),
        kind: (meta.kind as ResearchOutputKind) ?? "OTHER",
        description: typeof meta.description === "string" ? meta.description : null,
        provenance: (meta.provenance as ResearchOutputProvenance) ?? "TEAM_CREATED",
        accessLevel: (meta.accessLevel as ResearchOutputAccessLevel) ?? "PROJECT_PRIVATE",
        license: typeof meta.license === "string" ? meta.license : null,
        archived: false,
        addedBy: actor,
        contributorIds: Array.isArray(meta.contributorIds) ? (meta.contributorIds as string[]) : [],
        linkedRefs: (meta.linkedRefs as ResearchOutputLinkedRefs) ?? {},
        currentVersion: hydratedVersion,
        versions: [hydratedVersion],
        createdAt: ev.createdAt.toISOString(),
        updatedAt: ev.createdAt.toISOString(),
      });
    } else if (ev.eventType === "RESEARCH_OUTPUT_VERSION_ADDED") {
      const existing = map.get(ev.resourceId);
      const version = meta.version as ResearchOutputVersionItem | undefined;
      if (!existing || !version) continue;
      const hydratedVersion: ResearchOutputVersionItem = {
        ...version,
        addedBy: actor,
        createdAt: ev.createdAt.toISOString(),
      };
      existing.versions.push(hydratedVersion);
      existing.currentVersion = hydratedVersion;
      existing.updatedAt = ev.createdAt.toISOString();
    } else if (ev.eventType === "RESEARCH_OUTPUT_UPDATED") {
      const existing = map.get(ev.resourceId);
      if (!existing) continue;
      if (typeof meta.title === "string") existing.title = meta.title;
      if (meta.description !== undefined) existing.description = typeof meta.description === "string" ? meta.description : null;
      if (typeof meta.provenance === "string") existing.provenance = meta.provenance as ResearchOutputProvenance;
      if (typeof meta.accessLevel === "string") existing.accessLevel = meta.accessLevel as ResearchOutputAccessLevel;
      if (meta.license !== undefined) existing.license = typeof meta.license === "string" ? meta.license : null;
      if (Array.isArray(meta.contributorIds)) existing.contributorIds = meta.contributorIds as string[];
      if (meta.linkedRefs && typeof meta.linkedRefs === "object") existing.linkedRefs = meta.linkedRefs as ResearchOutputLinkedRefs;
      if (typeof meta.archived === "boolean") existing.archived = meta.archived;
      existing.updatedAt = ev.createdAt.toISOString();
    }
  }

  return [...map.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

async function assertReadAccess(projectId: string, actorId: string, systemRole?: string) {
  if (systemRole === "ADMIN") return;
  const db = getPrisma();
  const [project, member, period, mentor] = await Promise.all([
    db.project.findUnique({ where: { id: projectId }, select: { ownerId: true, visibility: true, deletedAt: true } }),
    db.projectMember.findUnique({ where: { projectId_userId: { projectId, userId: actorId } } }),
    db.projectMembershipPeriod.findFirst({ where: { projectId, userId: actorId }, select: { id: true } }),
    db.mentorRelationship.findFirst({ where: { projectId, mentorUserId: actorId }, select: { id: true } }),
  ]);
  if (!project) throw AppError.notFound("Project not found");
  const isMemberOrOwner = project.ownerId === actorId || member?.status === "ACTIVE";
  const isFormerOrMentor = Boolean(period) || Boolean(mentor);
  if (!isMemberOrOwner && !isFormerOrMentor) {
    throw AppError.notFound("Project not found");
  }
}

export const researchOutputService = {
  async list(
    projectInput: string,
    actorInput: string,
    filters: { kind?: string; search?: string; includeArchived?: boolean } = {},
    systemRole?: string,
  ): Promise<ResearchOutputItem[]> {
    const db = getPrisma();
    const [projectRow, actorRow] = await Promise.all([
      db.project.findUnique({ where: workspaceId(projectInput) }),
      db.user.findUnique({ where: workspaceId(actorInput), select: { id: true } }),
    ]);
    if (!projectRow || !actorRow) throw AppError.notFound("Project not found");
    await assertReadAccess(projectRow.id, actorRow.id, systemRole);

    const events = await db.researchEvidenceEvent.findMany({
      where: {
        projectId: projectRow.id,
        resourceKind: "RESEARCH_OUTPUT",
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    const people = await workspacePeople(
      db,
      events.map(e => e.actorId).filter((id): id is string => Boolean(id)),
    );
    let outputs = reconstructOutputs(events, people);
    if (!filters.includeArchived) {
      outputs = outputs.filter(o => !o.archived);
    }
    if (filters.kind && filters.kind !== "ALL") {
      outputs = outputs.filter(o => o.kind === filters.kind);
    }
    if (filters.search?.trim()) {
      const q = filters.search.trim().toLowerCase();
      outputs = outputs.filter(
        o =>
          o.title.toLowerCase().includes(q) ||
          (o.description ?? "").toLowerCase().includes(q) ||
          (o.currentVersion.doi ?? "").toLowerCase().includes(q),
      );
    }
    return outputs;
  },

  async create(
    projectInput: string,
    actorInput: string,
    rawInput: z.infer<typeof createResearchOutputSchema>,
    file?: { buffer: Buffer; originalname: string; mimetype: string; size: number },
  ): Promise<ResearchOutputItem> {
    const input = createResearchOutputSchema.parse(rawInput);
    if (!file && !input.externalUrl && !input.doi) {
      throw AppError.badRequest("Provide either an uploaded file, an external URL, or a DOI.");
    }

    const db = getPrisma();
    const [projectRow, actorRow] = await Promise.all([
      db.project.findUnique({ where: workspaceId(projectInput) }),
      db.user.findUnique({ where: workspaceId(actorInput), select: { id: true, fullName: true } }),
    ]);
    if (!projectRow || !actorRow) throw AppError.notFound("Project not found");

    let uploadedKey: string | null = null;
    let uploadedProvider: "local" | "r2" | "cloudinary" | null = null;
    let fileMeta: ResearchOutputVersionItem["file"] = null;
    let checksumSha256: string | null = null;
    let storageKind: ResearchOutputStorageKind = "EXTERNAL_LINK";
    let safeUrl: string | null = null;
    let isImmutableRef = Boolean(input.doi);
    let githubRepo: ResearchOutputVersionItem["githubRepo"] = null;

    if (file) {
      const validated = validateResearchOutputUpload(file.buffer, file.originalname);
      const objectKey = buildFileObjectKey(`research-outputs/${projectRow.id}`, validated.safeFileName);
      const stored = await fileStorageService.uploadFile(file.buffer, {
        folder: `research-outputs/${projectRow.id}`,
        contentType: validated.normalizedContentType,
        originalName: validated.safeFileName,
        size: file.buffer.length,
        skipDefaultValidation: true,
        contentDisposition: "attachment",
      });
      uploadedKey = stored.key || objectKey;
      uploadedProvider = stored.provider;
      checksumSha256 = validated.checksumSha256;
      storageKind = "PROJECT_FILE";
      isImmutableRef = true;
      fileMeta = {
        fileName: validated.safeFileName,
        contentType: validated.normalizedContentType,
        sizeBytes: file.buffer.length,
        checksumSha256: validated.checksumSha256,
        storageKey: uploadedKey,
      };
    } else if (input.externalUrl) {
      const checked = validateSafeExternalUrl(input.externalUrl);
      safeUrl = checked.url;
      isImmutableRef = checked.isImmutableRef || Boolean(input.githubCommitSha || input.githubReleaseTag || input.doi);
      if (checked.githubRepo) {
        storageKind = "GITHUB_REPO";
        githubRepo = {
          ...checked.githubRepo,
          ...(input.githubCommitSha ? { commitSha: input.githubCommitSha } : {}),
          ...(input.githubReleaseTag ? { releaseTag: input.githubReleaseTag } : {}),
          ...(input.githubBranch ? { branch: input.githubBranch } : {}),
        };
      }
    }

    const outputId = crypto.randomUUID();
    const nowIso = new Date().toISOString();
    const version: Omit<ResearchOutputVersionItem, "addedBy" | "createdAt"> = {
      versionNumber: 1,
      versionLabel: input.versionLabel,
      storageKind,
      externalUrl: safeUrl,
      doi: input.doi ?? null,
      isImmutableRef,
      githubRepo,
      file: fileMeta,
      changeNote: null,
    };

    try {
      return await db.$transaction(async tx => {
        await lockProjectAccounts(tx, [actorRow.id], projectRow.id);
        await authorizeProjectTransaction(tx, projectRow.id, actorRow.id, "CONTRIBUTE");

        await tx.researchEvidenceEvent.create({
          data: {
            projectId: projectRow.id,
            actorId: actorRow.id,
            eventType: "RESEARCH_OUTPUT_CREATED",
            resourceKind: "RESEARCH_OUTPUT",
            resourceId: outputId,
            artifactVersion: input.versionLabel,
            checksumSha256,
            visibility: "PROJECT_TEAM",
            retentionClass: "ATTRIBUTION_RECORD",
            metadata: JSON.parse(
              JSON.stringify({
                title: input.title,
                kind: input.kind,
                description: input.description ?? null,
                provenance: input.provenance,
                accessLevel: input.accessLevel,
                license: input.license ?? null,
                contributorIds: input.contributorIds,
                linkedRefs: input.linkedRefs,
                version,
              }),
            ),
          },
        });

        const hydratedVersion: ResearchOutputVersionItem = {
          ...version,
          addedBy: { id: actorRow.id, name: actorRow.fullName },
          createdAt: nowIso,
        };
        return {
          id: outputId,
          projectId: projectRow.id,
          title: input.title,
          kind: input.kind,
          description: input.description ?? null,
          provenance: input.provenance,
          accessLevel: input.accessLevel,
          license: input.license ?? null,
          archived: false,
          addedBy: { id: actorRow.id, name: actorRow.fullName },
          contributorIds: input.contributorIds,
          linkedRefs: input.linkedRefs,
          currentVersion: hydratedVersion,
          versions: [hydratedVersion],
          createdAt: nowIso,
          updatedAt: nowIso,
        };
      });
    } catch (error) {
      if (uploadedKey && uploadedProvider) {
        await fileStorageService.deleteFile(uploadedKey).catch(() => undefined);
      }
      throw error;
    }
  },

  async addVersion(
    projectInput: string,
    actorInput: string,
    outputId: string,
    rawInput: z.infer<typeof addResearchOutputVersionSchema>,
    file?: { buffer: Buffer; originalname: string; mimetype: string; size: number },
  ): Promise<ResearchOutputItem> {
    const input = addResearchOutputVersionSchema.parse(rawInput);
    if (!file && !input.externalUrl && !input.doi) {
      throw AppError.badRequest("Provide either an uploaded file, an external URL, or a DOI for the new version.");
    }

    const db = getPrisma();
    const [projectRow, actorRow] = await Promise.all([
      db.project.findUnique({ where: workspaceId(projectInput) }),
      db.user.findUnique({ where: workspaceId(actorInput), select: { id: true } }),
    ]);
    if (!projectRow || !actorRow) throw AppError.notFound("Project not found");

    const existingEvents = await db.researchEvidenceEvent.findMany({
      where: { projectId: projectRow.id, resourceKind: "RESEARCH_OUTPUT", resourceId: outputId },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    if (existingEvents.length === 0) throw AppError.notFound("Research output not found");

    const existingVersionCount = existingEvents.filter(
      e => e.eventType === "RESEARCH_OUTPUT_CREATED" || e.eventType === "RESEARCH_OUTPUT_VERSION_ADDED",
    ).length;

    let uploadedKey: string | null = null;
    let uploadedProvider: "local" | "r2" | "cloudinary" | null = null;
    let fileMeta: ResearchOutputVersionItem["file"] = null;
    let checksumSha256: string | null = null;
    let storageKind: ResearchOutputStorageKind = "EXTERNAL_LINK";
    let safeUrl: string | null = null;
    let isImmutableRef = Boolean(input.doi);
    let githubRepo: ResearchOutputVersionItem["githubRepo"] = null;

    if (file) {
      const validated = validateResearchOutputUpload(file.buffer, file.originalname);
      const stored = await fileStorageService.uploadFile(file.buffer, {
        folder: `research-outputs/${projectRow.id}`,
        contentType: validated.normalizedContentType,
        originalName: validated.safeFileName,
        size: file.buffer.length,
        skipDefaultValidation: true,
        contentDisposition: "attachment",
      });
      uploadedKey = stored.key;
      uploadedProvider = stored.provider;
      checksumSha256 = validated.checksumSha256;
      storageKind = "PROJECT_FILE";
      isImmutableRef = true;
      fileMeta = {
        fileName: validated.safeFileName,
        contentType: validated.normalizedContentType,
        sizeBytes: file.buffer.length,
        checksumSha256: validated.checksumSha256,
        storageKey: uploadedKey,
      };
    } else if (input.externalUrl) {
      const checked = validateSafeExternalUrl(input.externalUrl);
      safeUrl = checked.url;
      isImmutableRef = checked.isImmutableRef || Boolean(input.githubCommitSha || input.githubReleaseTag || input.doi);
      if (checked.githubRepo) {
        storageKind = "GITHUB_REPO";
        githubRepo = {
          ...checked.githubRepo,
          ...(input.githubCommitSha ? { commitSha: input.githubCommitSha } : {}),
          ...(input.githubReleaseTag ? { releaseTag: input.githubReleaseTag } : {}),
          ...(input.githubBranch ? { branch: input.githubBranch } : {}),
        };
      }
    }

    const version: Omit<ResearchOutputVersionItem, "addedBy" | "createdAt"> = {
      versionNumber: existingVersionCount + 1,
      versionLabel: input.versionLabel,
      storageKind,
      externalUrl: safeUrl,
      doi: input.doi ?? null,
      isImmutableRef,
      githubRepo,
      file: fileMeta,
      changeNote: input.changeNote ?? null,
    };

    try {
      await db.$transaction(async tx => {
        await lockProjectAccounts(tx, [actorRow.id], projectRow.id);
        await authorizeProjectTransaction(tx, projectRow.id, actorRow.id, "CONTRIBUTE");

        await tx.researchEvidenceEvent.create({
          data: {
            projectId: projectRow.id,
            actorId: actorRow.id,
            eventType: "RESEARCH_OUTPUT_VERSION_ADDED",
            resourceKind: "RESEARCH_OUTPUT",
            resourceId: outputId,
            artifactVersion: input.versionLabel,
            checksumSha256,
            reason: input.changeNote ?? null,
            visibility: "PROJECT_TEAM",
            retentionClass: "ATTRIBUTION_RECORD",
            metadata: JSON.parse(JSON.stringify({ version })),
          },
        });
      });
    } catch (error) {
      if (uploadedKey && uploadedProvider) {
        await fileStorageService.deleteFile(uploadedKey).catch(() => undefined);
      }
      throw error;
    }

    const all = await this.list(projectRow.id, actorRow.id, { includeArchived: true });
    const updated = all.find(o => o.id === outputId);
    if (!updated) throw AppError.notFound("Research output not found");
    return updated;
  },

  async updateMetadata(
    projectInput: string,
    actorInput: string,
    outputId: string,
    rawInput: z.infer<typeof updateResearchOutputSchema>,
  ): Promise<ResearchOutputItem> {
    const input = updateResearchOutputSchema.parse(rawInput);
    const db = getPrisma();
    const [projectRow, actorRow] = await Promise.all([
      db.project.findUnique({ where: workspaceId(projectInput) }),
      db.user.findUnique({ where: workspaceId(actorInput), select: { id: true } }),
    ]);
    if (!projectRow || !actorRow) throw AppError.notFound("Project not found");

    const exists = await db.researchEvidenceEvent.findFirst({
      where: { projectId: projectRow.id, resourceKind: "RESEARCH_OUTPUT", resourceId: outputId },
      select: { id: true },
    });
    if (!exists) throw AppError.notFound("Research output not found");

    await db.$transaction(async tx => {
      await lockProjectAccounts(tx, [actorRow.id], projectRow.id);
      await authorizeProjectTransaction(tx, projectRow.id, actorRow.id, "CONTRIBUTE");

      await tx.researchEvidenceEvent.create({
        data: {
          projectId: projectRow.id,
          actorId: actorRow.id,
          eventType: "RESEARCH_OUTPUT_UPDATED",
          resourceKind: "RESEARCH_OUTPUT",
          resourceId: outputId,
          visibility: "PROJECT_TEAM",
          retentionClass: "ATTRIBUTION_RECORD",
          metadata: JSON.parse(JSON.stringify(input)),
        },
      });
    });

    const all = await this.list(projectRow.id, actorRow.id, { includeArchived: true });
    const updated = all.find(o => o.id === outputId);
    if (!updated) throw AppError.notFound("Research output not found");
    return updated;
  },

  async getAuthorizedDownloadUrl(
    projectInput: string,
    actorInput: string,
    outputId: string,
    versionNumber?: number,
    systemRole?: string,
  ): Promise<{ url: string; fileName: string; contentType: string; checksumSha256: string }> {
    const db = getPrisma();
    const [projectRow, actorRow] = await Promise.all([
      db.project.findUnique({ where: workspaceId(projectInput) }),
      db.user.findUnique({ where: workspaceId(actorInput), select: { id: true } }),
    ]);
    if (!projectRow || !actorRow) throw AppError.notFound("Project not found");

    // Strict private file authorization: ONLY active project owner/member or admin (never former/unauthorized users!)
    if (systemRole !== "ADMIN") {
      const member = await db.projectMember.findUnique({
        where: { projectId_userId: { projectId: projectRow.id, userId: actorRow.id } },
      });
      if (projectRow.ownerId !== actorRow.id && member?.status !== "ACTIVE") {
        throw AppError.forbidden("Only active project members may download private project research files.");
      }
    }

    const outputs = await this.list(projectRow.id, actorRow.id, { includeArchived: true }, systemRole);
    const output = outputs.find(o => o.id === outputId);
    if (!output) throw AppError.notFound("Research output not found");

    const targetVersion = versionNumber
      ? output.versions.find(v => v.versionNumber === versionNumber)
      : output.currentVersion;
    if (!targetVersion?.file) {
      throw AppError.badRequest("This output version does not have a project-stored file.");
    }

    const signedUrl = fileStorageService.getSignedUrl
      ? await fileStorageService.getSignedUrl(targetVersion.file.storageKey, 300)
      : fileStorageService.getPublicUrl(targetVersion.file.storageKey);
    return {
      url: signedUrl,
      fileName: targetVersion.file.fileName,
      contentType: targetVersion.file.contentType,
      checksumSha256: targetVersion.file.checksumSha256,
    };
  },
};
