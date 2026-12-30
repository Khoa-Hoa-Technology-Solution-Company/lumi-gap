import crypto from "node:crypto";
import path from "node:path";
import { isIP } from "node:net";
import { isDeepStrictEqual } from "node:util";
import { unzipSync } from "fflate";
import { z } from "zod";
import type {
  ResearchOutputAccessLevel,
  ResearchOutputItem,
  ResearchOutputKind,
  ResearchOutputLinkedRefs,
  ResearchOutputProvenance,
  ResearchOutputRelatedVersion,
  ResearchOutputStorageKind,
  ResearchOutputVersionItem,
} from "@trend/shared-types";
import { AppError } from "../../common/exceptions/app-error.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { privateResearchFileStorage, sanitizeFileName, type PrivateResearchFileLocation } from "../../infrastructure/file-storage.service.js";
import { authorizeProjectTransaction, lockProjectAccounts } from "./project-transaction.js";
import { assertCanExportProjectSource, researchLedgerService } from "../audit/research-ledger.service.js";
import { githubService } from "../github/github.service.js";
import { githubRepository, githubSha } from "../github/github.schema.js";
import { withWorkspace, workspacePeople, jsonSnapshot, type WorkspaceContext } from "./workspace-access.js";

type StoredVersion = Omit<ResearchOutputVersionItem, "addedBy" | "createdAt" | "file"> & {
  file?: (NonNullable<ResearchOutputVersionItem["file"]> & { storageKey: string; storageLocation?: PrivateResearchFileLocation }) | null;
};
type OutputEvent = { id: string; projectId: string; actorId: string | null; eventType: string; resourceId: string | null; metadata: unknown; createdAt: Date };
type Upload = { buffer: Buffer; originalname: string };

const OUTPUT_KINDS = [
  "DATASET",
  "SOURCE_CODE",
  "EXPERIMENT_RESULT",
  "NOTEBOOK",
  "AI_MODEL",
  "RESEARCH_SOFTWARE",
  "FIGURE_TABLE",
  "RESEARCH_REPORT",
  "MANUSCRIPT_ARTIFACT",
  "OTHER",
] as const satisfies readonly ResearchOutputKind[];

const PROVENANCES = ["TEAM_CREATED", "EXTERNAL_SOURCE", "DERIVED_PROCESSED"] as const satisfies readonly ResearchOutputProvenance[];
const ACCESS_LEVELS = ["PROJECT_PRIVATE", "RESTRICTED_METADATA_ONLY", "EXTERNAL_PUBLIC"] as const satisfies readonly ResearchOutputAccessLevel[];

export const MAX_RESEARCH_OUTPUT_FILE_BYTES = 25 * 1024 * 1024; // 25 MB; larger datasets should use external repository URL/DOI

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
    const entries = new Set<string>();
    try {
      unzipSync(buffer, { filter(file) { entries.add(file.name); return false; } });
    } catch {
      throw AppError.badRequest("Invalid XLSX archive.");
    }
    if (!entries.has("[Content_Types].xml") || !entries.has("xl/workbook.xml") ||
        [...entries].some(name => /(?:vbaProject|activeX|embeddings\/)/i.test(name))) {
      throw AppError.badRequest("Invalid or active XLSX workbook.");
    }
    normalizedContentType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  } else {
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
      if (text.includes("\0")) throw Error();
    } catch {
      throw AppError.badRequest("Expected a UTF-8 text file.");
    }
    if (ext === ".json" || ext === ".jsonl" || ext === ".ipynb") {
      try {
        const value = ext === ".jsonl" ? text.split(/\r?\n/).filter(line => line.trim()).map(line => JSON.parse(line)) : JSON.parse(text);
        if (ext === ".ipynb" && (!value || !Number.isInteger(value.nbformat) || !Array.isArray(value.cells))) throw Error();
      } catch {
        throw AppError.badRequest("Invalid JSON or notebook structure.");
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

export function validateSafeExternalUrl(rawUrl: string): { url: string; githubRepo?: NonNullable<ResearchOutputVersionItem["githubRepo"]> } {
  let parsed: URL;
  try { parsed = new URL(rawUrl); } catch { throw AppError.badRequest("Invalid external URL"); }
  const host = parsed.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
  if (parsed.protocol !== "https:" || parsed.port || parsed.username || parsed.password ||
      isIP(host) || !host.includes(".") || /\.(local|localhost|internal|lan|test|invalid|home\.arpa)$/.test(host) ||
      [...parsed.searchParams.keys(), ...new URLSearchParams(parsed.hash.slice(1)).keys()].some(key => /token|secret|signature|credential|password|api[_-]?key|authorization|^code$|^key$/i.test(key))) {
    throw AppError.badRequest("Use a public HTTPS address without credentials");
  }
  if (host !== "github.com" && host !== "www.github.com") return { url: parsed.toString() };
  const [owner, repo, kind, ...ref] = parsed.pathname.split("/").filter(Boolean);
  if (!githubRepository.safeParse(`${owner}/${repo}`).success) return { url: parsed.toString() };
  const commitSha = kind === "commit" && githubSha.safeParse(ref[0]?.toLowerCase()).success ? ref[0]!.toLowerCase() : undefined;
  const releaseTag = kind === "releases" && ref[0] === "tag" ? ref.slice(1).join("/") || undefined : undefined;
  const branch = kind === "tree" ? ref.join("/") || undefined : undefined;
  return { url: parsed.toString(), githubRepo: { owner: owner!, repo: repo!, commitSha, branch, releaseTag, role: "IMPLEMENTATION" } };
}

export function normalizeResearchDoi(raw: string) {
  const doi = raw.trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "");
  if (!/^10\.\d{4,9}\/[^\s?#]+$/i.test(doi)) throw AppError.badRequest("Invalid DOI");
  return doi.toLowerCase();
}

const ids = z.array(z.string().uuid()).max(50).optional();
const linkedRefsSchema = z.object({
  taskIds: ids, milestoneIds: ids, evidenceIds: ids, manuscriptIds: ids, snapshotIds: ids, contributionIds: ids,
  researchQuestionIds: z.array(z.string().trim().min(1).max(120)).max(50).optional(),
  parentOutputVersions: z.array(z.object({
    outputId: z.string().uuid(),
    versionId: z.string().uuid().optional(),
    versionLabel: z.string().trim().min(1).max(80).optional(),
  }).strict().refine(value => value.versionId || value.versionLabel, "Choose an output version")).max(50).optional(),
}).strict();

const sourceFields = {
  externalUrl: z.string().trim().min(1).max(1000).optional(),
  doi: z.string().trim().min(1).max(200).optional(),
  internalRef: z.object({ kind: z.enum(["MANUSCRIPT", "MANUSCRIPT_SNAPSHOT", "REPORT", "EVIDENCE"]), id: z.string().uuid(), version: z.number().int().positive().optional() }).strict().optional(),
  githubCommitSha: z.string().trim().regex(/^[0-9a-f]{7,40}$/i).optional(),
  githubBranch: z.string().trim().max(120).optional(),
  githubReleaseTag: z.string().trim().max(120).optional(),
  clientKey: z.string().uuid().optional(),
  linkedRefs: linkedRefsSchema.optional().default({}),
};

export const createResearchOutputSchema = z.object({
  ...sourceFields,
  title: z.string().trim().min(2).max(200),
  kind: z.enum(OUTPUT_KINDS),
  description: z.string().trim().max(4000).optional(),
  provenance: z.enum(PROVENANCES).default("TEAM_CREATED"),
  accessLevel: z.enum(ACCESS_LEVELS).default("PROJECT_PRIVATE"),
  license: z.string().trim().max(120).optional(),
  versionLabel: z.string().trim().min(1).max(80).default("v1"),
  contributorIds: z.array(z.string().uuid()).max(50).default([]),
}).strict();

export const addResearchOutputVersionSchema = z.object({
  ...sourceFields,
  versionLabel: z.string().trim().min(1).max(80),
  changeNote: z.string().trim().max(2000).optional(),
  expectedVersion: z.number().int().positive().optional(),
}).strict();

export const updateResearchOutputSchema = z.object({
  title: z.string().trim().min(2).max(200).optional(),
  description: z.string().trim().max(4000).nullable().optional(),
  provenance: z.enum(PROVENANCES).optional(),
  accessLevel: z.enum(ACCESS_LEVELS).optional(),
  license: z.string().trim().max(120).nullable().optional(),
  contributorIds: ids,
  linkedRefs: linkedRefsSchema.optional(),
  archived: z.boolean().optional(),
  expectedUpdatedAt: z.string().datetime().optional(),
}).strict();

function presentVersion(version: StoredVersion, event: OutputEvent, actor: { id: string; name: string }): ResearchOutputVersionItem {
  const file = version.file;
  const referenceState = version.referenceState ?? (file?.checksumSha256 ? "VERIFIED_IMMUTABLE"
    : version.doi || version.githubRepo?.commitSha || version.githubRepo?.releaseTag ? "VERSIONED_UNVERIFIED" : "MUTABLE");
  let externalUrl: string | null = null;
  try { if (version.externalUrl) externalUrl = validateSafeExternalUrl(version.externalUrl).url; } catch { /* Preserve old records without exposing unsafe URLs. */ }
  return {
    ...version, versionId: version.versionId ?? event.id, referenceState, externalUrl,
    isImmutableRef: referenceState === "VERIFIED_IMMUTABLE",
    file: file ? { fileName: file.fileName, contentType: file.contentType, sizeBytes: file.sizeBytes, checksumSha256: file.checksumSha256 } : null,
    addedBy: actor, createdAt: event.createdAt.toISOString(),
  };
}

export function reconstructOutputs(
  events: Array<{ id: string; projectId: string; actorId: string | null; eventType: string; resourceId: string | null; metadata: unknown; createdAt: Date }>,
  people: Map<string, { id: string; name: string }>,
): ResearchOutputItem[] {
  const map = new Map<string, ResearchOutputItem>();

  for (const ev of events) {
    if (!ev.resourceId) continue;
    const meta = (ev.metadata && typeof ev.metadata === "object" ? ev.metadata : {}) as Record<string, unknown>;
    const actor = (ev.actorId ? people.get(ev.actorId) : undefined) ?? { id: ev.actorId ?? "", name: "Member" };

    if (ev.eventType === "RESEARCH_OUTPUT_CREATED") {
      const version = (meta.version as StoredVersion | undefined) ?? {
        versionNumber: 1, versionLabel: typeof meta.versionLabel === "string" ? meta.versionLabel : "v1",
        storageKind: (meta.storageKind as ResearchOutputStorageKind) ?? "EXTERNAL_LINK",
        externalUrl: typeof meta.externalUrl === "string" ? meta.externalUrl : null,
        doi: typeof meta.doi === "string" ? meta.doi : null,
      };
      const hydratedVersion = presentVersion(version, ev, actor);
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
      const version = meta.version as StoredVersion | undefined;
      if (!existing || !version) continue;
      const hydratedVersion = presentVersion(version, ev, actor);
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

type VersionInput = z.infer<typeof addResearchOutputVersionSchema>;
type CreateInput = z.infer<typeof createResearchOutputSchema>;
type Db = WorkspaceContext["tx"];
const eventsFor = (tx: Db, projectId: string, resourceId?: string) => tx.researchEvidenceEvent.findMany({
  where: { projectId, resourceKind: "RESEARCH_OUTPUT", ...(resourceId ? { resourceId } : {}) },
  orderBy: [{ createdAt: "asc" }, { id: "asc" }],
});

async function validateInternalRef(tx: Db, projectId: string, ref: NonNullable<VersionInput["internalRef"]>) {
  if (ref.kind === "MANUSCRIPT") {
    const item = await tx.draftWorkspace.findFirst({ where: { id: ref.id, projectId, deletedAt: null }, select: { id: true } });
    if (item && ref.version === undefined) return ref;
  } else if (ref.kind === "MANUSCRIPT_SNAPSHOT") {
    const item = await tx.manuscriptSnapshot.findFirst({ where: { id: ref.id, projectId }, select: { sourceVersion: true, workspaceId: true } });
    if (item && (ref.version === undefined || ref.version === item.sourceVersion)) return { ...ref, version: item.sourceVersion, workspaceId: item.workspaceId };
  } else if (ref.kind === "REPORT") {
    const item = await tx.report.findFirst({ where: { id: ref.id, projectId, artifactStatus: "FINAL" }, select: { id: true } });
    if (item && ref.version === undefined) return ref;
  } else {
    const item = await tx.projectEvidenceItem.findFirst({ where: { id: ref.id, projectId }, select: { version: true } });
    if (item && (ref.version === undefined || ref.version === item.version)) return { ...ref, version: item.version };
  }
  throw AppError.badRequest("Choose a valid resource and version from this project");
}

async function validateOutputLinks(tx: Db, projectId: string, refs: ResearchOutputLinkedRefs, contributors: string[] = [], outputId?: string): Promise<ResearchOutputLinkedRefs> {
  const idsOf = (values: string[] = []) => [...new Set(values)];
  const tasks = idsOf(refs.taskIds), milestones = idsOf(refs.milestoneIds), evidence = idsOf(refs.evidenceIds);
  const manuscripts = idsOf(refs.manuscriptIds), snapshots = idsOf(refs.snapshotIds), work = idsOf(refs.contributionIds);
  const people = idsOf(contributors);
  const questions = idsOf(refs.researchQuestionIds);
  const [taskRows, milestoneRows, evidenceRows, manuscriptCount, snapshotsRows, workRows, peopleCount, plan] = await Promise.all([
    tasks.length ? tx.projectTask.findMany({ where: { projectId, id: { in: tasks }, deletedAt: null }, select: { id: true, version: true, title: true } }) : [],
    milestones.length ? tx.projectMilestone.findMany({ where: { projectId, id: { in: milestones } }, select: { id: true, version: true, title: true } }) : [],
    evidence.length ? tx.projectEvidenceItem.findMany({ where: { projectId, id: { in: evidence } }, select: { id: true, version: true, claim: true } }) : [],
    manuscripts.length ? tx.draftWorkspace.count({ where: { projectId, id: { in: manuscripts }, deletedAt: null } }) : 0,
    snapshots.length ? tx.manuscriptSnapshot.findMany({ where: { projectId, id: { in: snapshots } }, select: { id: true, sourceVersion: true, label: true } }) : [],
    work.length ? tx.projectContributionProposal.findMany({ where: { projectId, id: { in: work }, status: { not: "DRAFT" } }, select: { id: true, version: true, title: true } }) : [],
    people.length ? tx.projectMember.count({ where: { projectId, userId: { in: people }, status: "ACTIVE" } }) : 0,
    questions.length ? tx.researchPlan.findUnique({ where: { projectId }, select: { questions: true, version: true } }) : null,
  ]);
  if (taskRows.length !== tasks.length || milestoneRows.length !== milestones.length || evidenceRows.length !== evidence.length ||
      manuscriptCount !== manuscripts.length || snapshotsRows.length !== snapshots.length || workRows.length !== work.length || peopleCount !== people.length ||
      questions.some(id => !Array.isArray(plan?.questions) || !plan.questions.some(question => question && typeof question === "object" && !Array.isArray(question) && question.id === id))) {
    throw AppError.badRequest("Research links and contributors must belong to this project");
  }
  const parents = await Promise.all((refs.parentOutputVersions ?? []).map(async parent => {
    if (parent.outputId === outputId) throw AppError.badRequest("An output cannot be its own parent");
    const events = await eventsFor(tx, projectId, parent.outputId);
    const matching = events.filter(event => {
      const version = (event.metadata as { version?: StoredVersion } | null)?.version;
      return version && (parent.versionId ? (version.versionId ?? event.id) === parent.versionId : version.versionLabel === parent.versionLabel);
    });
    const event = matching.length === 1 ? matching[0] : undefined;
    if (!event) throw AppError.badRequest("Choose an existing, unambiguous parent output version");
    const version = (event.metadata as unknown as { version: StoredVersion }).version;
    return { outputId: parent.outputId, versionId: version.versionId ?? event.id, versionLabel: version.versionLabel };
  }));
  const versions: ResearchOutputRelatedVersion[] = [
    ...taskRows.map(row => ({ ...row, kind: "TASK" as const })),
    ...milestoneRows.map(row => ({ ...row, kind: "MILESTONE" as const })),
    ...evidenceRows.map(row => ({ id: row.id, version: row.version, title: row.claim, kind: "EVIDENCE" as const })),
    ...workRows.map(row => ({ id: row.id, version: row.version, title: row.title ?? row.id, kind: "CONTRIBUTION" as const })),
    ...snapshotsRows.map(row => ({ id: row.id, version: row.sourceVersion, title: row.label, kind: "MANUSCRIPT_SNAPSHOT" as const })),
    ...(Array.isArray(plan?.questions) ? plan.questions.flatMap(question =>
      question && typeof question === "object" && !Array.isArray(question) && typeof question.id === "string" && questions.includes(question.id)
        ? [{ id: question.id, version: plan.version, title: String(question.question ?? question.title ?? question.text ?? question.id), kind: "QUESTION" as const }]
        : [],
    ) : []),
  ];
  return { ...refs, ...(versions.length ? { versions } : {}), ...(refs.parentOutputVersions ? { parentOutputVersions: parents } : {}) };
}

async function readOutputs(tx: Db, projectId: string, resourceId?: string) {
  const events = await eventsFor(tx, projectId, resourceId);
  const peopleIds = events.flatMap(event => {
    const contributors = (event.metadata as { contributorIds?: string[] } | null)?.contributorIds ?? [];
    return [...(event.actorId ? [event.actorId] : []), ...contributors];
  });
  const people = await workspacePeople(tx, peopleIds);
  return reconstructOutputs(events, people).map(item => ({
    ...item, contributors: item.contributorIds.flatMap(id => people.has(id) ? [people.get(id)!] : []),
  }));
}

export async function resolveOutputVersion(context: Pick<WorkspaceContext, "tx" | "project" | "role">, versionId: string) {
  if (!context.role) throw AppError.notFound("Research output version not found");
  const { tx, project } = context;
  const event = await tx.researchEvidenceEvent.findFirst({ where: {
    projectId: project.id, resourceKind: "RESEARCH_OUTPUT", eventType: { in: ["RESEARCH_OUTPUT_CREATED", "RESEARCH_OUTPUT_VERSION_ADDED"] },
    OR: [{ currentVersionRef: versionId }, { id: versionId }],
  } });
  const version = (event?.metadata as { version?: StoredVersion } | null)?.version;
  const item = version && event?.resourceId ? (await readOutputs(tx, project.id, event.resourceId))[0] : undefined;
  if (!item || !event || (version?.versionId ?? event.id) !== versionId || (item.accessLevel === "RESTRICTED_METADATA_ONLY" && context.role !== "OWNER")) throw AppError.notFound("Research output version not found");
  return { item, version: version! };
}

function restrictOutput(item: ResearchOutputItem, isOwner: boolean) {
  if (isOwner || item.accessLevel !== "RESTRICTED_METADATA_ONLY") return item;
  const redactVersion = (version: ResearchOutputVersionItem) => ({
    ...version, externalUrl: null, doi: null, file: null, internalRef: null, githubRepo: null, changeNote: null, linkedRefs: {},
  });
  return { ...item, linkedRefs: {}, currentVersion: redactVersion(item.currentVersion), versions: item.versions.map(redactVersion) };
}

async function saveVersion(projectInput: string, actorInput: string, input: VersionInput | CreateInput, outputId: string | undefined, file?: Upload) {
  const isCreate = "title" in input;
  if (Number(Boolean(file)) + Number(Boolean(input.internalRef)) + Number(Boolean(input.externalUrl || !file && !input.internalRef && input.doi)) !== 1) {
    throw AppError.badRequest("Choose one file, external reference, or internal resource");
  }

  return withWorkspace(projectInput, actorInput, {}, async context => {
    const { project, actorId } = context;
    if (project.status === "ARCHIVED") throw AppError.conflict("Archived projects are read-only");
    const resourceId = outputId ?? input.clientKey ?? crypto.randomUUID();
    if (outputId && context.role !== "OWNER" && !await context.tx.researchEvidenceEvent.findFirst({ where: {
      projectId: project.id, resourceKind: "RESEARCH_OUTPUT", resourceId, eventType: "RESEARCH_OUTPUT_CREATED", actorId,
    }, select: { id: true } })) throw AppError.notFound("Research output not found");
    const doi = input.doi ? normalizeResearchDoi(input.doi) : null;
    const url = input.externalUrl ? validateSafeExternalUrl(input.externalUrl) : null;
    const githubRepo = url?.githubRepo;
    if (input.githubCommitSha && githubRepo?.commitSha !== input.githubCommitSha.toLowerCase()) {
      throw AppError.badRequest("Use a GitHub commit URL containing the full commit SHA");
    }
    const validated = file && validateResearchOutputUpload(file.buffer, file.originalname);
    const request = jsonSnapshot({ input, checksum: validated ? validated.checksumSha256 : null });
    let verifiedGithub = false;
    if (githubRepo?.commitSha) {
      const repository = `${githubRepo.owner}/${githubRepo.repo}`;
      try {
        const response = await githubService.request(actorId, { projectId: project.id, method: "GET", repository, path: `/git/commits/${githubRepo.commitSha}` });
        verifiedGithub = z.object({ sha: z.literal(githubRepo.commitSha) }).safeParse(response).success;
      } catch { /* Saving a reference is allowed without a GitHub connection. */ }
    }
    const prepared = file && validated ? await privateResearchFileStorage.save(project.id, validated.safeFileName, file.buffer) : null;
    let stored = false;
    try {
      const result = await getPrisma().$transaction(async tx => {
        await lockProjectAccounts(tx, [actorId], project.id);
        const { role } = await authorizeProjectTransaction(tx, project.id, actorId, "CONTRIBUTE");
        if (isCreate && input.accessLevel === "EXTERNAL_PUBLIC" && (prepared || input.internalRef)) {
          throw AppError.badRequest("Only an external reference can be marked as publicly available elsewhere");
        }
        const events = await eventsFor(tx, project.id, resourceId);
        const versionEvents = events.filter(event => event.eventType === "RESEARCH_OUTPUT_CREATED" || event.eventType === "RESEARCH_OUTPUT_VERSION_ADDED");
        const created = versionEvents[0];
        if (!isCreate && (!created || (role !== "OWNER" && created.actorId !== actorId))) throw AppError.notFound("Research output not found");
        if (isCreate && created && created.actorId !== actorId) throw AppError.conflict("This request key is in use");
        const retry = input.clientKey && versionEvents.find(event => event.actorId === actorId && (event.metadata as { clientKey?: string })?.clientKey === input.clientKey);
        if (retry) {
          if (!isDeepStrictEqual((retry.metadata as { request?: unknown }).request, request)) throw AppError.conflict("This request key was used with different data");
          return { item: (await readOutputs(tx, project.id, resourceId))[0]!, stored: false };
        }
        if (isCreate && created) throw AppError.conflict("Research output already exists");
        const current = isCreate ? undefined : reconstructOutputs(events, new Map())[0];
        if (current?.archived) throw AppError.conflict("This output is archived");
        if (current?.accessLevel === "EXTERNAL_PUBLIC" && (prepared || input.internalRef)) throw AppError.badRequest("Change the output access label before adding private content");
        if (!isCreate && input.expectedVersion !== undefined && input.expectedVersion !== current?.currentVersion.versionNumber) throw AppError.conflict("A newer version was recorded");
        if (versionEvents.some(event => (event.metadata as { version?: StoredVersion })?.version?.versionLabel === input.versionLabel)) {
          throw AppError.conflict("This version label is already in use");
        }
        const linkedRefs = await validateOutputLinks(tx, project.id, input.linkedRefs, isCreate ? input.contributorIds : [], resourceId);
        const internalRef = input.internalRef ? await validateInternalRef(tx, project.id, input.internalRef) : null;
        const referenceState = prepared || internalRef?.kind === "MANUSCRIPT_SNAPSHOT" || verifiedGithub ? "VERIFIED_IMMUTABLE"
          : doi || githubRepo?.commitSha || githubRepo?.releaseTag || internalRef?.version ? "VERSIONED_UNVERIFIED" : "MUTABLE";
        const version: StoredVersion = {
          versionId: crypto.randomUUID(), versionNumber: Math.max(0, ...versionEvents.map(event => (event.metadata as { version?: StoredVersion }).version?.versionNumber ?? 1)) + 1, versionLabel: input.versionLabel,
          storageKind: prepared ? "PROJECT_FILE" : internalRef ? "INTERNAL_REF" : githubRepo ? "GITHUB_REPO" : "EXTERNAL_LINK",
          externalUrl: url?.url ?? null, doi, internalRef, linkedRefs, referenceState, githubRepo: githubRepo ?? null,
          changeNote: "changeNote" in input ? input.changeNote ?? null : null,
          file: prepared && validated && file ? {
            storageKey: prepared.key, storageLocation: prepared.location, fileName: validated.safeFileName,
            contentType: validated.normalizedContentType, sizeBytes: file.buffer.length, checksumSha256: validated.checksumSha256,
          } : null,
        };
        await tx.researchEvidenceEvent.create({ data: {
          projectId: project.id, actorId, eventType: isCreate ? "RESEARCH_OUTPUT_CREATED" : "RESEARCH_OUTPUT_VERSION_ADDED",
          resourceKind: "RESEARCH_OUTPUT", resourceId, artifactVersion: input.versionLabel,
          checksumSha256: version.file?.checksumSha256, currentVersionRef: version.versionId,
          retentionClass: "ATTRIBUTION_RECORD", visibility: "PROJECT_TEAM",
          createdAt: new Date(Math.max(Date.now(), (events.at(-1)?.createdAt.getTime() ?? 0) + 1)),
          metadata: jsonSnapshot({
            ...(isCreate ? {
              title: input.title, kind: input.kind, description: input.description, provenance: input.provenance,
              contributorIds: input.contributorIds, accessLevel: input.accessLevel, license: input.license, linkedRefs,
            } : {}), version, clientKey: input.clientKey, request,
          }),
        } });
        return { item: (await readOutputs(tx, project.id, resourceId))[0]!, stored: true };
      });
      stored = result.stored;
      return restrictOutput(result.item, context.role === "OWNER");
    } finally {
      if (prepared && !stored) await privateResearchFileStorage.remove(prepared.key, prepared.location).catch(() => undefined);
    }
  });
}

export const researchOutputService = {
  async references(projectId: string, actorId: string) {
    return withWorkspace(projectId, actorId, {}, async ({ tx, project, role }) => {
      const id = project.id;
      const [people, manuscripts, snapshots, reports, evidence, tasks, milestones, contributions, plan, outputs] = await Promise.all([
        tx.projectMember.findMany({ where: { projectId: id, status: "ACTIVE" }, select: { userId: true }, take: 150 }),
        tx.draftWorkspace.findMany({ where: { projectId: id, deletedAt: null }, select: { id: true, name: true }, orderBy: { updatedAt: "desc" }, take: 100 }),
        tx.manuscriptSnapshot.findMany({ where: { projectId: id }, select: { id: true, workspaceId: true, label: true }, orderBy: { createdAt: "desc" }, take: 250 }),
        tx.report.findMany({ where: { projectId: id, artifactStatus: "FINAL" }, select: { id: true, title: true, topic: true }, orderBy: { updatedAt: "desc" }, take: 100 }),
        tx.projectEvidenceItem.findMany({ where: { projectId: id }, select: { id: true, claim: true, version: true }, orderBy: { updatedAt: "desc" }, take: 150 }),
        tx.projectTask.findMany({ where: { projectId: id, deletedAt: null }, select: { id: true, title: true }, orderBy: { updatedAt: "desc" }, take: 150 }),
        tx.projectMilestone.findMany({ where: { projectId: id }, select: { id: true, title: true }, orderBy: { updatedAt: "desc" }, take: 100 }),
        tx.projectContributionProposal.findMany({ where: { projectId: id, status: { not: "DRAFT" } }, select: { id: true, title: true }, orderBy: { updatedAt: "desc" }, take: 150 }),
        tx.researchPlan.findUnique({ where: { projectId: id }, select: { questions: true } }),
        readOutputs(tx, id),
      ]);
      const memberIds = [...new Set([project.ownerId, ...people.map(item => item.userId)])];
      const [members, memberEmails] = await Promise.all([
        workspacePeople(tx, memberIds, actorId),
        memberIds.length
          ? tx.user.findMany({ where: { id: { in: memberIds } }, select: { id: true, email: true } })
          : [],
      ]);
      const emailById = new Map(memberEmails.map(u => [u.id, u.email]));
      const questions = (Array.isArray(plan?.questions) ? plan.questions : []).flatMap(question =>
        question && typeof question === "object" && !Array.isArray(question) && typeof question.id === "string"
          ? [{ id: question.id, title: String(question.question ?? question.title ?? question.text ?? question.id) }] : [],
      );
      return {
        members: [...members.values()].map(({ id, name, avatarUrl }) => ({
          id,
          name,
          ...(avatarUrl ? { avatarUrl } : {}),
          ...(emailById.get(id) ? { email: emailById.get(id) } : {}),
        })),
        manuscripts, snapshots, reports, evidence, tasks, milestones, contributions, questions,
        outputVersions: outputs.filter(item => !item.archived && (role === "OWNER" || item.accessLevel !== "RESTRICTED_METADATA_ONLY")).flatMap(item =>
          item.versions.map(version => ({ id: version.versionId!, outputId: item.id, title: item.title, versionLabel: version.versionLabel }))),
      };
    });
  },
  async list(projectId: string, actorId: string, filters: { kind?: string; provenance?: string; search?: string; includeArchived?: boolean } = {}, _systemRole?: string) {
    return withWorkspace(projectId, actorId, {}, async context => {
      const items = await readOutputs(context.tx, context.project.id);
      const q = filters.search?.trim().toLowerCase();
      const owner = context.role === "OWNER";
      return items.map(item => ({
        ...restrictOutput(item, owner),
        canAddVersion: !item.archived && context.project.status !== "ARCHIVED" && (owner || item.addedBy.id === context.actorId),
        canDownload: owner || (context.project.exportPolicy !== "OWNER_ONLY" && item.accessLevel !== "RESTRICTED_METADATA_ONLY"),
      })).filter(item =>
        (filters.includeArchived || !item.archived) &&
        (!filters.kind || filters.kind === "ALL" || item.kind === filters.kind) &&
        (!filters.provenance || item.provenance === filters.provenance) &&
        (!q || [item.title, item.description, item.currentVersion.doi].some(text => text?.toLowerCase().includes(q))),
      );
    });
  },
  create(projectId: string, actorId: string, raw: unknown, file?: Upload) {
    return saveVersion(projectId, actorId, createResearchOutputSchema.parse(raw), undefined, file);
  },
  addVersion(projectId: string, actorId: string, outputId: string, raw: unknown, file?: Upload) {
    return saveVersion(projectId, actorId, addResearchOutputVersionSchema.parse(raw), outputId, file);
  },
  async updateMetadata(projectId: string, actorId: string, outputId: string, raw: unknown) {
    const { expectedUpdatedAt, ...input } = updateResearchOutputSchema.parse(raw);
    return withWorkspace(projectId, actorId, { write: true, allowCompleted: true }, async ({ tx, project, actorId, role }) => {
      const current = (await readOutputs(tx, project.id, outputId))[0];
      if (!current) throw AppError.notFound("Research output not found");
      if (role !== "OWNER" && current.addedBy.id !== actorId) {
        throw AppError.forbidden("Only the project owner or the member who added this output can edit or delete it.");
      }
      if (input.archived === true && current.archived) return current;
      if (expectedUpdatedAt && expectedUpdatedAt !== current.updatedAt) throw AppError.conflict("This output has changed. Reload and try again.");
      const linkedRefs = await validateOutputLinks(tx, project.id, input.linkedRefs ?? {}, input.contributorIds, outputId);
      if (input.accessLevel === "EXTERNAL_PUBLIC" && current.versions.some(version => version.file || version.internalRef)) {
        throw AppError.badRequest("Only external references can be marked as publicly available elsewhere");
      }
      await tx.researchEvidenceEvent.create({ data: {
        projectId: project.id, actorId, eventType: "RESEARCH_OUTPUT_UPDATED", resourceKind: "RESEARCH_OUTPUT",
        resourceId: outputId, retentionClass: "ATTRIBUTION_RECORD",
        createdAt: new Date(Math.max(Date.now(), Date.parse(current.updatedAt) + 1)),
        metadata: jsonSnapshot({ ...input, ...(input.linkedRefs ? { linkedRefs } : {}) }),
      } });
      return (await readOutputs(tx, project.id, outputId))[0]!;
    });
  },
  async download(projectId: string, viewerId: string, outputId: string, versionNumber?: number) {
    return withWorkspace(projectId, viewerId, {}, async ({ tx, project, actorId, role }) => {
      assertCanExportProjectSource(project, actorId);
      const item = (await readOutputs(tx, project.id, outputId))[0];
      if (!item || (role !== "OWNER" && item.accessLevel === "RESTRICTED_METADATA_ONLY")) throw AppError.notFound("Research file not found");
      const events = await eventsFor(tx, project.id, outputId);
      const versions = events.flatMap(event => {
        const version = (event.metadata as { version?: StoredVersion })?.version;
        return version ? [version] : [];
      });
      const version = versionNumber === undefined ? versions.at(-1) : versions.find(entry => entry.versionNumber === versionNumber);
      const file = version?.file;
      if (!file?.storageKey?.startsWith(`research-outputs/${project.id}/`)) throw AppError.notFound("Research file not found");
      const bytes = await privateResearchFileStorage.read(file.storageKey, file.storageLocation);
      if (crypto.createHash("sha256").update(bytes).digest("hex") !== file.checksumSha256) throw AppError.conflict("Research file checksum differs from the recorded version");
      const live = await authorizeProjectTransaction(tx, project.id, actorId);
      assertCanExportProjectSource(live.project, actorId);
      const latest = await tx.researchEvidenceEvent.findFirst({ where: {
        projectId: project.id, resourceKind: "RESEARCH_OUTPUT", resourceId: outputId,
        eventType: "RESEARCH_OUTPUT_UPDATED",
        metadata: { path: ["accessLevel"], string_contains: "" },
      }, orderBy: { createdAt: "desc" } });
      const latestAccess = (latest?.metadata as { accessLevel?: string } | null)?.accessLevel;
      if (live.role !== "OWNER" && (latestAccess ?? item.accessLevel) === "RESTRICTED_METADATA_ONLY") throw AppError.notFound("Research file not found");
      await researchLedgerService.record({
        tx, projectId: project.id, actorId, eventType: "RESEARCH_OUTPUT_DOWNLOADED", resourceKind: "RESEARCH_OUTPUT",
        resourceId: outputId, artifactVersion: version?.versionLabel, checksumSha256: file.checksumSha256,
      });
      return { bytes, fileName: sanitizeFileName(file.fileName) };
    });
  },
};
