import { randomUUID } from "node:crypto";
import { z } from "zod";
import type {
  PublicationAttemptItem,
  PublicationAttemptStatus,
  PublicationAuthorshipComparison,
} from "@trend/shared-types";
import { AppError } from "../../common/exceptions/app-error.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { researchLedgerService } from "../audit/research-ledger.service.js";
import { notificationService } from "../notifications/notification.service.js";
import { notificationText } from "../notifications/notification-messages.js";
import { authorizeProjectTransaction, lockProjectAccounts } from "./project-transaction.js";
import { workspaceId, workspacePeople } from "./workspace-access.js";

export const PUBLICATION_OUTCOME_STATUSES = [
  "NOT_PLANNED",
  "IN_PREPARATION",
  "SUBMITTED",
  "UNDER_REVIEW",
  "ACCEPTED",
  "PUBLISHED",
  "STOPPED_WITHOUT_PUBLICATION",
] as const;

export const PUBLICATION_ATTEMPT_STATUSES = [
  "NOT_SUBMITTED",
  "SUBMITTED",
  "UNDER_REVIEW",
  "REVISION_REQUESTED",
  "RESUBMITTED",
  "ACCEPTED",
  "REJECTED",
  "WITHDRAWN",
  "PUBLISHED",
] as const satisfies readonly PublicationAttemptStatus[];

export type ResearchPublicationOutcomeStatus = (typeof PUBLICATION_OUTCOME_STATUSES)[number];

export const recordPublicationOutcomeSchema = z
  .object({
    status: z.enum(PUBLICATION_OUTCOME_STATUSES),
    venue: z.string().trim().max(300).optional(),
    doi: z.string().trim().max(200).optional(),
    url: z.string().trim().url().max(1000).optional(),
    publishedAt: z.string().trim().max(60).optional(),
    closeoutSummary: z.string().trim().max(4000).optional(),
    note: z.string().trim().max(2000).optional(),
  })
  .strict();

export const createPublicationAttemptSchema = z
  .object({
    manuscriptId: z.string().uuid().optional().nullable(),
    snapshotId: z.string().uuid().optional().nullable(),
    venueName: z.string().trim().min(2).max(300),
    venueType: z.enum(["CONFERENCE", "JOURNAL", "PREPRINT", "WORKSHOP", "OTHER"]).optional().default("CONFERENCE"),
    submittedAt: z.string().trim().max(60).optional(),
    status: z.enum(PUBLICATION_ATTEMPT_STATUSES).optional().default("SUBMITTED"),
    externalSubmissionId: z.string().trim().max(160).optional().nullable(),
    externalUrl: z.string().trim().max(1000).optional().nullable(),
    correspondingAuthorId: z.string().uuid().optional().nullable(),
    revisionDeadline: z.string().trim().max(60).optional().nullable(),
    publisherFeedback: z.string().trim().max(5000).optional().nullable(),
    doi: z.string().trim().max(200).optional().nullable(),
    publishedTitle: z.string().trim().max(400).optional().nullable(),
    publishedAt: z.string().trim().max(60).optional().nullable(),
    publishedAuthors: z.array(z.string().trim().min(1).max(200)).max(200).optional().default([]),
    verificationState: z.enum(["SELF_DECLARED", "EXTERNAL_METADATA", "VERIFIED"]).optional().default("SELF_DECLARED"),
    metadataSource: z.enum(["USER", "CROSSREF", "OPENALEX"]).optional().nullable(),
  })
  .strict();

export const updatePublicationAttemptSchema = z
  .object({
    status: z.enum(PUBLICATION_ATTEMPT_STATUSES).optional(),
    snapshotId: z.string().uuid().optional().nullable(),
    externalSubmissionId: z.string().trim().max(160).optional().nullable(),
    externalUrl: z.string().trim().max(1000).optional().nullable(),
    revisionDeadline: z.string().trim().max(60).optional().nullable(),
    publisherFeedback: z.string().trim().max(5000).optional().nullable(),
    doi: z.string().trim().max(200).optional().nullable(),
    publishedTitle: z.string().trim().max(400).optional().nullable(),
    publishedAt: z.string().trim().max(60).optional().nullable(),
    publishedAuthors: z.array(z.string().trim().min(1).max(200)).max(200).optional(),
    verificationState: z.enum(["SELF_DECLARED", "EXTERNAL_METADATA", "VERIFIED"]).optional(),
    metadataSource: z.enum(["USER", "CROSSREF", "OPENALEX"]).optional().nullable(),
    note: z.string().trim().max(2000).optional(),
  })
  .strict();

export const lookupDoiSchema = z
  .object({
    doi: z.string().trim().min(5).max(200),
  })
  .strict();

export interface ResearchPublicationOutcomeRecord {
  id: string;
  projectId: string;
  status: ResearchPublicationOutcomeStatus;
  verificationState: "SELF_DECLARED" | "VERIFIED";
  venue: string | null;
  doi: string | null;
  url: string | null;
  publishedAt: string | null;
  closeoutSummary: string | null;
  note: string | null;
  recordedBy: { id: string; name: string };
  recordedAt: string;
  openIntegrityCaseCountAtRecord: number;
}

function normalizeAuthorName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, ch => (ch === "đ" ? "d" : "D"))
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function authorNamesMatch(a: string, b: string): boolean {
  const na = normalizeAuthorName(a);
  const nb = normalizeAuthorName(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const ta = na.split(" ").filter(t => t.length > 1);
  const tb = nb.split(" ").filter(t => t.length > 1);
  if (!ta.length || !tb.length) return false;
  const overlap = ta.filter(t => tb.includes(t));
  return overlap.length >= Math.min(2, ta.length) && overlap.length >= Math.ceil(ta.length * 0.6);
}

/**
 * Compares declared confirmed attribution authors against published authors.
 * Never auto-concludes misconduct or blocks accounts; surfaces transparent discrepancies for review.
 */
export function comparePublishedAuthorsWithAttribution(
  declaredAuthors: string[],
  publishedAuthors: string[],
): PublicationAuthorshipComparison {
  if (declaredAuthors.length === 0) {
    return {
      status: "NO_ATTRIBUTED_SNAPSHOT",
      declaredAuthors: [],
      publishedAuthors,
      missingDeclaredAuthors: [],
      unlistedPublishedAuthors: [],
      summary: "No verified manuscript attribution list is linked to this publication record yet.",
    };
  }
  if (publishedAuthors.length === 0) {
    return {
      status: "NO_PUBLISHED_AUTHORS",
      declaredAuthors,
      publishedAuthors: [],
      missingDeclaredAuthors: [],
      unlistedPublishedAuthors: [],
      summary: "Published author list has not been supplied yet.",
    };
  }

  const matchedPub = new Set<number>();
  const missingDeclaredAuthors: string[] = [];

  for (const declared of declaredAuthors) {
    const idx = publishedAuthors.findIndex(pub => authorNamesMatch(declared, pub));
    if (idx >= 0) {
      matchedPub.add(idx);
    } else {
      missingDeclaredAuthors.push(declared);
    }
  }
  const unlistedPublishedAuthors = publishedAuthors.filter((_, i) => !matchedPub.has(i));

  if (missingDeclaredAuthors.length === 0 && unlistedPublishedAuthors.length === 0) {
    return {
      status: "MATCHED",
      declaredAuthors,
      publishedAuthors,
      missingDeclaredAuthors: [],
      unlistedPublishedAuthors: [],
      summary: `All ${declaredAuthors.length} confirmed author(s) match the published author list.`,
    };
  }

  const notes: string[] = [];
  if (missingDeclaredAuthors.length > 0) {
    notes.push(`Confirmed in LumiGap but not found in published authors: ${missingDeclaredAuthors.join(", ")}`);
  }
  if (unlistedPublishedAuthors.length > 0) {
    notes.push(`Listed in published authors but not in confirmed attribution: ${unlistedPublishedAuthors.join(", ")}`);
  }

  return {
    status: "MISMATCH",
    declaredAuthors,
    publishedAuthors,
    missingDeclaredAuthors,
    unlistedPublishedAuthors,
    summary: `${notes.join(". ")}. Discrepancies may reflect name formatting differences or require clarification/review.`,
  };
}

function normalizeDoi(raw: string): string {
  const cleaned = raw.trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "").trim();
  if (!/^10\.\d{4,9}\/[^\s]+$/.test(cleaned)) {
    throw AppError.badRequest("Invalid DOI format. Expected format like 10.1145/1234567.1234568.");
  }
  return cleaned;
}

async function assertPublicationWriteAccess(projectId: string, actorId: string) {
  const db = getPrisma();
  const [project, member] = await Promise.all([
    db.project.findUnique({ where: { id: projectId }, select: { id: true, ownerId: true, deletedAt: true } }),
    db.projectMember.findUnique({ where: { projectId_userId: { projectId, userId: actorId } } }),
  ]);
  if (!project || project.deletedAt) throw AppError.notFound("Project not found");
  // Allowed even when project is COMPLETED or ARCHIVED so teams can update publication/DOI after research completion!
  if (project.ownerId !== actorId && member?.status !== "ACTIVE") {
    throw AppError.forbidden("Only active project members or owner can record publication updates.");
  }
  return project;
}

async function loadDeclaredAuthorsForSnapshot(snapshotId: string | null | undefined): Promise<string[]> {
  if (!snapshotId) return [];
  const db = getPrisma();
  const check = await db.manuscriptAttributionCheck.findFirst({
    where: { snapshotId, status: { not: "SUPERSEDED" } },
    orderBy: { version: "desc" },
    select: { proposedAuthors: true },
  });
  if (!check || !Array.isArray(check.proposedAuthors)) return [];
  return (check.proposedAuthors as Array<{ displayName?: string; name?: string }>)
    .map(a => (a.displayName || a.name || "").trim())
    .filter(Boolean);
}

export const researchPublicationOutcomeService = {
  async list(projectInput: string, actorInput: string, systemRole?: string): Promise<ResearchPublicationOutcomeRecord[]> {
    const db = getPrisma();
    const [projectRow, actorRow] = await Promise.all([
      db.project.findUnique({ where: workspaceId(projectInput) }),
      db.user.findUnique({ where: workspaceId(actorInput), select: { id: true } }),
    ]);
    if (!projectRow || !actorRow) throw AppError.notFound("Project not found");

    const isAdmin = systemRole === "ADMIN";
    if (!isAdmin) {
      const [member, period, mentor] = await Promise.all([
        db.projectMember.findUnique({
          where: { projectId_userId: { projectId: projectRow.id, userId: actorRow.id } },
        }),
        db.projectMembershipPeriod.findFirst({
          where: { projectId: projectRow.id, userId: actorRow.id },
          select: { id: true },
        }),
        db.mentorRelationship.findFirst({
          where: { projectId: projectRow.id, mentorUserId: actorRow.id },
          select: { id: true },
        }),
      ]);
      if (projectRow.ownerId !== actorRow.id && !member && !period && !mentor) {
        throw AppError.notFound("Project not found");
      }
    }

    const events = await db.researchEvidenceEvent.findMany({
      where: {
        projectId: projectRow.id,
        eventType: { in: ["PUBLICATION_OUTCOME_RECORDED", "RESEARCH_CLOSEOUT_RECORDED"] },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 50,
    });

    const people = await workspacePeople(
      db,
      events.map(e => e.actorId).filter((id): id is string => Boolean(id)),
    );

    return events.map(ev => {
      const meta = (ev.metadata && typeof ev.metadata === "object" ? ev.metadata : {}) as Record<string, unknown>;
      const actor = ev.actorId ? people.get(ev.actorId) : undefined;
      return {
        id: ev.id,
        projectId: ev.projectId,
        status: (meta.status as ResearchPublicationOutcomeStatus) ?? "IN_PREPARATION",
        verificationState: meta.verificationState === "VERIFIED" ? "VERIFIED" : "SELF_DECLARED",
        venue: typeof meta.venue === "string" ? meta.venue : null,
        doi: typeof meta.doi === "string" ? meta.doi : null,
        url: typeof meta.url === "string" ? meta.url : null,
        publishedAt: typeof meta.publishedAt === "string" ? meta.publishedAt : null,
        closeoutSummary: typeof meta.closeoutSummary === "string" ? meta.closeoutSummary : null,
        note: ev.reason ?? null,
        recordedBy: { id: ev.actorId ?? "", name: actor?.name ?? "Member" },
        recordedAt: ev.createdAt.toISOString(),
        openIntegrityCaseCountAtRecord:
          typeof meta.openIntegrityCaseCountAtRecord === "number" ? meta.openIntegrityCaseCountAtRecord : 0,
      };
    });
  },

  async record(
    projectInput: string,
    actorInput: string,
    rawInput: z.infer<typeof recordPublicationOutcomeSchema>,
  ): Promise<ResearchPublicationOutcomeRecord> {
    const input = recordPublicationOutcomeSchema.parse(rawInput);
    const db = getPrisma();
    const [projectRow, actorRow] = await Promise.all([
      db.project.findUnique({ where: workspaceId(projectInput) }),
      db.user.findUnique({ where: workspaceId(actorInput), select: { id: true, fullName: true } }),
    ]);
    if (!projectRow || !actorRow) throw AppError.notFound("Project not found");

    return db.$transaction(async tx => {
      await lockProjectAccounts(tx, [actorRow.id], projectRow.id);
      await authorizeProjectTransaction(tx, projectRow.id, actorRow.id, "CONTRIBUTE");

      const openIntegrityCaseCount = await tx.researchIntegrityCase.count({
        where: {
          projectId: projectRow.id,
          status: { in: ["REPORTED", "CONTAINED", "UNDER_REVIEW", "ESCALATED"] },
        },
      });

      const isCloseout = input.status === "STOPPED_WITHOUT_PUBLICATION";
      const recordId = randomUUID();
      const recordedAt = new Date();
      await researchLedgerService.record({
        tx,
        projectId: projectRow.id,
        actorId: actorRow.id,
        eventType: isCloseout ? "RESEARCH_CLOSEOUT_RECORDED" : "PUBLICATION_OUTCOME_RECORDED",
        resourceKind: "PROJECT",
        resourceId: projectRow.id,
        reason: input.note || input.closeoutSummary || null,
        visibility: "PROJECT_TEAM",
        retentionClass: "ATTRIBUTION_RECORD",
        metadata: {
          recordId,
          status: input.status,
          verificationState: "SELF_DECLARED",
          ...(input.venue ? { venue: input.venue } : {}),
          ...(input.doi ? { doi: input.doi } : {}),
          ...(input.url ? { url: input.url } : {}),
          ...(input.publishedAt ? { publishedAt: input.publishedAt } : {}),
          ...(input.closeoutSummary ? { closeoutSummary: input.closeoutSummary } : {}),
          openIntegrityCaseCountAtRecord: openIntegrityCaseCount,
          contributionsPreserved: true,
        },
      });

      return {
        id: recordId,
        projectId: projectRow.id,
        status: input.status,
        verificationState: "SELF_DECLARED",
        venue: input.venue ?? null,
        doi: input.doi ?? null,
        url: input.url ?? null,
        publishedAt: input.publishedAt ?? null,
        closeoutSummary: input.closeoutSummary ?? null,
        note: input.note ?? input.closeoutSummary ?? null,
        recordedBy: { id: actorRow.id, name: actorRow.fullName },
        recordedAt: recordedAt.toISOString(),
        openIntegrityCaseCountAtRecord: openIntegrityCaseCount,
      };
    });
  },

  async listAttempts(
    projectInput: string,
    actorInput: string,
    systemRole?: string,
  ): Promise<PublicationAttemptItem[]> {
    const db = getPrisma();
    const [projectRow, actorRow] = await Promise.all([
      db.project.findUnique({ where: workspaceId(projectInput) }),
      db.user.findUnique({ where: workspaceId(actorInput), select: { id: true } }),
    ]);
    if (!projectRow || !actorRow) throw AppError.notFound("Project not found");

    if (systemRole !== "ADMIN") {
      const [member, period, mentor] = await Promise.all([
        db.projectMember.findUnique({
          where: { projectId_userId: { projectId: projectRow.id, userId: actorRow.id } },
        }),
        db.projectMembershipPeriod.findFirst({
          where: { projectId: projectRow.id, userId: actorRow.id },
          select: { id: true },
        }),
        db.mentorRelationship.findFirst({
          where: { projectId: projectRow.id, mentorUserId: actorRow.id },
          select: { id: true },
        }),
      ]);
      if (projectRow.ownerId !== actorRow.id && !member && !period && !mentor) {
        throw AppError.notFound("Project not found");
      }
    }

    const events = await db.researchEvidenceEvent.findMany({
      where: {
        projectId: projectRow.id,
        resourceKind: "PUBLICATION_ATTEMPT",
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });

    const people = await workspacePeople(
      db,
      events.map(e => e.actorId).filter((id): id is string => Boolean(id)),
    );

    const map = new Map<string, PublicationAttemptItem>();
    for (const ev of events) {
      if (!ev.resourceId) continue;
      const meta = (ev.metadata && typeof ev.metadata === "object" ? ev.metadata : {}) as Record<string, unknown>;
      const actor = (ev.actorId ? people.get(ev.actorId) : undefined) ?? { id: ev.actorId ?? "", name: "Member" };

      if (ev.eventType === "PUBLICATION_ATTEMPT_RECORDED") {
        map.set(ev.resourceId, {
          id: ev.resourceId,
          projectId: ev.projectId,
          manuscriptId: (meta.manuscriptId as string | null) ?? null,
          snapshotId: (meta.snapshotId as string | null) ?? null,
          venueName: String(meta.venueName ?? "Venue"),
          venueType: (meta.venueType as PublicationAttemptItem["venueType"]) ?? "CONFERENCE",
          submittedAt: typeof meta.submittedAt === "string" ? meta.submittedAt : ev.createdAt.toISOString(),
          status: (meta.status as PublicationAttemptStatus) ?? "SUBMITTED",
          externalSubmissionId: (meta.externalSubmissionId as string | null) ?? null,
          externalUrl: (meta.externalUrl as string | null) ?? null,
          correspondingAuthorId: (meta.correspondingAuthorId as string | null) ?? null,
          revisionDeadline: (meta.revisionDeadline as string | null) ?? null,
          publisherFeedback: (meta.publisherFeedback as string | null) ?? null,
          doi: (meta.doi as string | null) ?? null,
          publishedTitle: (meta.publishedTitle as string | null) ?? null,
          publishedAt: (meta.publishedAt as string | null) ?? null,
          publishedAuthors: Array.isArray(meta.publishedAuthors) ? (meta.publishedAuthors as string[]) : [],
          verificationState: (meta.verificationState as PublicationAttemptItem["verificationState"]) ?? "SELF_DECLARED",
          metadataSource: (meta.metadataSource as PublicationAttemptItem["metadataSource"]) ?? "USER",
          authorshipComparison: (meta.authorshipComparison as PublicationAuthorshipComparison | null) ?? null,
          recordedBy: actor,
          updatedAt: ev.createdAt.toISOString(),
        });
      } else if (ev.eventType === "PUBLICATION_ATTEMPT_UPDATED") {
        const existing = map.get(ev.resourceId);
        if (!existing) continue;
        if (typeof meta.status === "string") existing.status = meta.status as PublicationAttemptStatus;
        if (meta.snapshotId !== undefined) existing.snapshotId = (meta.snapshotId as string | null) ?? null;
        if (meta.externalSubmissionId !== undefined) existing.externalSubmissionId = (meta.externalSubmissionId as string | null) ?? null;
        if (meta.externalUrl !== undefined) existing.externalUrl = (meta.externalUrl as string | null) ?? null;
        if (meta.revisionDeadline !== undefined) existing.revisionDeadline = (meta.revisionDeadline as string | null) ?? null;
        if (meta.publisherFeedback !== undefined) existing.publisherFeedback = (meta.publisherFeedback as string | null) ?? null;
        if (meta.doi !== undefined) existing.doi = (meta.doi as string | null) ?? null;
        if (meta.publishedTitle !== undefined) existing.publishedTitle = (meta.publishedTitle as string | null) ?? null;
        if (meta.publishedAt !== undefined) existing.publishedAt = (meta.publishedAt as string | null) ?? null;
        if (Array.isArray(meta.publishedAuthors)) existing.publishedAuthors = meta.publishedAuthors as string[];
        if (typeof meta.verificationState === "string") {
          existing.verificationState = meta.verificationState as PublicationAttemptItem["verificationState"];
        }
        if (meta.metadataSource !== undefined) {
          existing.metadataSource = meta.metadataSource as PublicationAttemptItem["metadataSource"];
        }
        if (meta.authorshipComparison !== undefined) {
          existing.authorshipComparison = meta.authorshipComparison as PublicationAuthorshipComparison | null;
        }
        existing.updatedAt = ev.createdAt.toISOString();
      }
    }

    return [...map.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },

  async createAttempt(
    projectInput: string,
    actorInput: string,
    rawInput: z.infer<typeof createPublicationAttemptSchema>,
  ): Promise<PublicationAttemptItem> {
    const input = createPublicationAttemptSchema.parse(rawInput);
    const db = getPrisma();
    const [projectRow, actorRow] = await Promise.all([
      db.project.findUnique({ where: workspaceId(projectInput) }),
      db.user.findUnique({ where: workspaceId(actorInput), select: { id: true, fullName: true } }),
    ]);
    if (!projectRow || !actorRow) throw AppError.notFound("Project not found");
    await assertPublicationWriteAccess(projectRow.id, actorRow.id);

    const declaredAuthors = await loadDeclaredAuthorsForSnapshot(input.snapshotId);
    const authorshipComparison =
      input.publishedAuthors.length > 0 || input.status === "PUBLISHED"
        ? comparePublishedAuthorsWithAttribution(declaredAuthors, input.publishedAuthors)
        : null;

    const attemptId = randomUUID();
    const nowIso = new Date().toISOString();

    await db.$transaction(async tx => {
      await tx.researchEvidenceEvent.create({
        data: {
          projectId: projectRow.id,
          actorId: actorRow.id,
          eventType: "PUBLICATION_ATTEMPT_RECORDED",
          resourceKind: "PUBLICATION_ATTEMPT",
          resourceId: attemptId,
          visibility: "PROJECT_TEAM",
          retentionClass: "ATTRIBUTION_RECORD",
          metadata: JSON.parse(
            JSON.stringify({
              ...input,
              submittedAt: input.submittedAt ?? nowIso,
              authorshipComparison,
            }),
          ),
        },
      });

      if (input.status === "PUBLISHED") {
        const [members, mentors] = await Promise.all([
          tx.projectMember.findMany({ where: { projectId: projectRow.id, status: "ACTIVE" }, select: { userId: true } }),
          tx.mentorRelationship.findMany({ where: { projectId: projectRow.id }, select: { mentorUserId: true } }),
        ]);
        const recipients = new Set([
          projectRow.ownerId,
          ...members.map(m => m.userId),
          ...mentors.map(m => m.mentorUserId),
        ]);
        recipients.delete(actorRow.id);
        for (const uid of recipients) {
          await notificationService.create(
            {
              userId: uid,
              type: "PUBLICATION_RECORDED",
              ...notificationText("projects.publication_recorded", { venue: input.venueName, project: projectRow.title }),
              targetKind: "project",
              targetId: projectRow.id,
              eventKey: `PUB_RECORDED:${attemptId}:${uid}`,
              emailStatus: "SKIPPED",
            },
            tx,
          );
        }
      }
    });

    const list = await this.listAttempts(projectRow.id, actorRow.id);
    return list.find(a => a.id === attemptId)!;
  },

  async updateAttempt(
    projectInput: string,
    actorInput: string,
    attemptId: string,
    rawInput: z.infer<typeof updatePublicationAttemptSchema>,
  ): Promise<PublicationAttemptItem> {
    const input = updatePublicationAttemptSchema.parse(rawInput);
    const db = getPrisma();
    const [projectRow, actorRow] = await Promise.all([
      db.project.findUnique({ where: workspaceId(projectInput) }),
      db.user.findUnique({ where: workspaceId(actorInput), select: { id: true } }),
    ]);
    if (!projectRow || !actorRow) throw AppError.notFound("Project not found");
    await assertPublicationWriteAccess(projectRow.id, actorRow.id);

    const existingList = await this.listAttempts(projectRow.id, actorRow.id);
    const existing = existingList.find(a => a.id === attemptId);
    if (!existing) throw AppError.notFound("Publication attempt not found");

    const effectiveSnapshotId = input.snapshotId !== undefined ? input.snapshotId : existing.snapshotId;
    const effectivePublishedAuthors = input.publishedAuthors ?? existing.publishedAuthors ?? [];
    const effectiveStatus = input.status ?? existing.status;

    const declaredAuthors = await loadDeclaredAuthorsForSnapshot(effectiveSnapshotId);
    const authorshipComparison =
      effectivePublishedAuthors.length > 0 || effectiveStatus === "PUBLISHED"
        ? comparePublishedAuthorsWithAttribution(declaredAuthors, effectivePublishedAuthors)
        : existing.authorshipComparison ?? null;

    await db.$transaction(async tx => {
      await tx.researchEvidenceEvent.create({
        data: {
          projectId: projectRow.id,
          actorId: actorRow.id,
          eventType: "PUBLICATION_ATTEMPT_UPDATED",
          resourceKind: "PUBLICATION_ATTEMPT",
          resourceId: attemptId,
          reason: input.note ?? null,
          visibility: "PROJECT_TEAM",
          retentionClass: "ATTRIBUTION_RECORD",
          metadata: JSON.parse(
            JSON.stringify({
              ...input,
              authorshipComparison,
            }),
          ),
        },
      });
    });

    const refreshed = await this.listAttempts(projectRow.id, actorRow.id);
    return refreshed.find(a => a.id === attemptId)!;
  },

  async lookupDoiMetadata(rawDoi: string): Promise<{
    doi: string;
    title: string | null;
    venue: string | null;
    url: string;
    publishedAt: string | null;
    authors: string[];
    metadataSource: "CROSSREF";
    verificationState: "EXTERNAL_METADATA";
  }> {
    const doi = normalizeDoi(rawDoi);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(`https://api.crossref.org/works/${encodeURIComponent(doi)}`, {
        headers: { Accept: "application/json", "User-Agent": "LumiGap/1.0 (Academic Research Platform)" },
        signal: controller.signal,
      });
      if (!res.ok) {
        throw AppError.notFound(`Could not retrieve Crossref metadata for DOI ${doi} (HTTP ${res.status}).`);
      }
      const payload = (await res.json()) as {
        message?: {
          title?: string[];
          "container-title"?: string[];
          URL?: string;
          issued?: { "date-parts"?: number[][] };
          author?: Array<{ given?: string; family?: string; name?: string }>;
        };
      };
      const msg = payload.message;
      const dateParts = msg?.issued?.["date-parts"]?.[0];
      const publishedAt = dateParts?.length
        ? dateParts.map(p => String(p).padStart(2, "0")).join("-")
        : null;
      const authors = (msg?.author ?? [])
        .map(a => a.name ?? [a.given, a.family].filter(Boolean).join(" ").trim())
        .filter(Boolean);

      return {
        doi,
        title: msg?.title?.[0] ?? null,
        venue: msg?.["container-title"]?.[0] ?? null,
        url: msg?.URL ?? `https://doi.org/${doi}`,
        publishedAt,
        authors,
        metadataSource: "CROSSREF",
        verificationState: "EXTERNAL_METADATA",
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw AppError.badRequest(
        `Crossref lookup unavailable for DOI ${doi}. You can still record publication details manually as self-declared.`,
      );
    } finally {
      clearTimeout(timer);
    }
  },
};
