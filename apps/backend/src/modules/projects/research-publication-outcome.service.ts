import { notificationText } from "../notifications/notification-messages.js";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { publicationStatusTransitions } from "@trend/shared-types";
import { z } from "zod";
import type {
  PublicationAttemptItem,
  PublicationAttemptStatus,
  PublicationAuthorshipComparison,
} from "@trend/shared-types";
import { AppError } from "../../common/exceptions/app-error.js";
import { publicDatabaseId } from "../../infrastructure/database/database-id.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { researchLedgerService } from "../audit/research-ledger.service.js";
import { toConference } from "../conferences/conference.service.js";
import { notificationService } from "../notifications/notification.service.js";
import { authorizeProjectTransaction, lockProjectAccounts } from "./project-transaction.js";
import { jsonSnapshot, withWorkspace, workspaceId, workspacePeople, type WorkspaceContext, type WorkspaceDb } from "./workspace-access.js";
import { normalizeResearchDoi, validateSafeExternalUrl } from "./research-output.service.js";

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

const dateValue = z.string().trim().refine(value => (z.string().date().safeParse(value).success || z.string().datetime({ offset: true }).safeParse(value).success));
const attemptFields = {
  snapshotId: z.string().uuid().nullable().optional(),
  externalSubmissionId: z.string().trim().max(160).nullable().optional(),
  externalUrl: z.string().trim().max(1000).nullable().optional(),
  publicationUrl: z.string().trim().max(1000).nullable().optional(),
  revisionDeadline: dateValue.nullable().optional(),
  acceptedAt: dateValue.nullable().optional(),
  publisherFeedback: z.string().trim().max(5000).nullable().optional(),
  doi: z.string().trim().max(200).nullable().optional(),
  publishedTitle: z.string().trim().max(400).nullable().optional(),
  publishedAt: dateValue.nullable().optional(),
  publishedAuthors: z.array(z.string().trim().min(1).max(200)).max(200).optional(),
  evidenceVersionIds: z.array(z.string().uuid()).max(30).optional(),
  occurredAt: dateValue.optional(),
  clientKey: z.string().uuid().optional(),
  checkDoiMetadata: z.boolean().optional(),
};
export const createPublicationAttemptSchema = z.object({
  ...attemptFields,
  manuscriptId: z.string().uuid().nullable().optional(),
  venueName: z.string().trim().min(2).max(300),
  venueType: z.enum(["CONFERENCE", "JOURNAL", "PREPRINT", "WORKSHOP", "OTHER"]).default("CONFERENCE"),
  submittedAt: dateValue.optional(),
  status: z.enum(PUBLICATION_ATTEMPT_STATUSES).default("SUBMITTED"),
  correspondingAuthorId: z.string().uuid().nullable().optional(),
}).strict();

export const updatePublicationAttemptSchema = z.object({
  ...attemptFields,
  status: z.enum(PUBLICATION_ATTEMPT_STATUSES).optional(),
  expectedVersion: z.number().int().positive().optional(),
  correction: z.boolean().optional(),
  note: z.string().trim().max(2000).optional(),
  correspondingAuthorId: z.string().uuid().nullable().optional(),
}).strict();

export const lookupDoiSchema = z
  .object({
    doi: z.string().trim().min(5).max(200),
  })
  .strict();

export const publicationTargetSchema = z.object({ conferenceId: z.string().uuid().nullable() }).strict();
const publicationTargetEvent = "PROJECT_PUBLICATION_TARGET_CHANGED";

function latestPublicationTarget(tx: WorkspaceDb, projectId: string) {
  return tx.researchEvidenceEvent.findFirst({
    where: { projectId, eventType: publicationTargetEvent },
    orderBy: { artifactVersion: "desc" },
    select: { currentVersionRef: true, artifactVersion: true },
  });
}

async function publishedConference(tx: WorkspaceDb, conferenceId: string | null) {
  if (!conferenceId) return null;
  const row = await tx.conference.findFirst({ where: { id: conferenceId, status: "PUBLISHED" } });
  return row ? toConference(row) : null;
}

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

type Db = WorkspaceContext["tx"];
type CreateAttempt = z.infer<typeof createPublicationAttemptSchema>;
type UpdateAttempt = z.infer<typeof updatePublicationAttemptSchema>;

function safeStoredUrl(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  try { return validateSafeExternalUrl(value).url; } catch { return null; }
}

async function loadDeclaredAuthorsForSnapshot(tx: Db, projectId: string, snapshotId?: string | null): Promise<string[]> {
  if (!snapshotId) return [];
  const check = await tx.manuscriptAttributionCheck.findFirst({
    where: { projectId, snapshotId, status: { not: "SUPERSEDED" } },
    orderBy: { version: "desc" }, select: { proposedAuthors: true },
  });
  if (!check || !Array.isArray(check.proposedAuthors)) return [];
  return (check.proposedAuthors as Array<{ displayName?: string; name?: string }>).map(a => (a.displayName || a.name || "").trim()).filter(Boolean);
}

const attemptEvents = (tx: Db, projectId: string, resourceId?: string) => tx.researchEvidenceEvent.findMany({
  where: { projectId, resourceKind: "PUBLICATION_ATTEMPT", ...(resourceId ? { resourceId } : {}) },
  orderBy: [{ createdAt: "asc" }, { id: "asc" }],
});

async function readAttempts(tx: Db, projectId: string, actorId: string, isOwner: boolean, attemptId?: string): Promise<PublicationAttemptItem[]> {
  const events = await attemptEvents(tx, projectId, attemptId);
  const people = await workspacePeople(tx, events.flatMap(event => event.actorId ? [event.actorId] : []));
  return reconstructPublicationAttempts(projectId, events, people, actorId, isOwner);
}

export function reconstructPublicationAttempts(
  projectId: string,
  events: Awaited<ReturnType<typeof attemptEvents>>,
  people: Awaited<ReturnType<typeof workspacePeople>> = new Map(),
  actorId = "",
  isOwner = false,
): PublicationAttemptItem[] {
  const attempts = new Map<string, PublicationAttemptItem>();
  for (const event of events) {
    if (!event.resourceId) continue;
    if (event.eventType === "PUBLICATION_ATTEMPT_DELETED") {
      attempts.delete(event.resourceId);
      continue;
    }
    const metadata = (event.metadata ?? {}) as Partial<PublicationAttemptItem> & { occurredAt?: string; verificationVersion?: number };
    const current = attempts.get(event.resourceId);
    const actor = people.get(event.actorId ?? "") ?? { id: event.actorId ?? "", name: "Member" };
    const recordedAt = event.createdAt.toISOString();
    if (!current && event.eventType !== "PUBLICATION_ATTEMPT_RECORDED") continue;
    const next: PublicationAttemptItem = {
      id: event.resourceId, projectId, venueName: "Venue", submittedAt: recordedAt, status: "SUBMITTED",
      verificationState: "SELF_DECLARED", recordedBy: actor, ...current, ...metadata,
      updatedAt: recordedAt,
      version: (current?.version ?? 0) + 1,
      history: current?.history ?? [],
    };
    next.externalUrl = safeStoredUrl(next.externalUrl);
    next.publicationUrl = safeStoredUrl(next.publicationUrl);
    if (metadata.verificationState && metadata.verificationVersion !== 1) {
      next.verificationState = "SELF_DECLARED";
      next.metadataSource = "USER";
    }
    next.canManage = isOwner || next.correspondingAuthorId === actorId;
    next.history!.push({
      version: next.version!, status: next.status, snapshotId: next.snapshotId ?? null,
      occurredAt: metadata.occurredAt ?? recordedAt, recordedAt, recordedBy: actor, note: event.reason,
    });
    // Construct the public shape explicitly: audit/idempotency data are server-only.
    const { id, venueName, venueType, manuscriptId, snapshotId, submittedAt, status, externalSubmissionId, externalUrl,
      correspondingAuthorId, revisionDeadline, publisherFeedback, doi, publishedTitle, publishedAt, publishedAuthors,
      verificationState, metadataSource, authorshipComparison, recordedBy, updatedAt, version, history, canManage,
      acceptedAt, publicationUrl, evidenceVersionIds } = next;
    attempts.set(id, { id, projectId, venueName, venueType, manuscriptId, snapshotId, submittedAt, status, externalSubmissionId,
      externalUrl, correspondingAuthorId, revisionDeadline, publisherFeedback, doi, publishedTitle, publishedAt,
      publishedAuthors, verificationState, metadataSource, authorshipComparison, recordedBy, updatedAt, version, history,
      canManage, acceptedAt, publicationUrl, evidenceVersionIds });
  }
  return [...attempts.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

type DoiMetadata = Awaited<ReturnType<typeof lookupDoiMetadata>>;
function metadataMatches(record: PublicationAttemptItem, metadata?: DoiMetadata) {
  return Boolean(metadata && record.doi === metadata.doi && metadata.title && record.publishedTitle &&
    normalizeAuthorName(metadata.title) === normalizeAuthorName(record.publishedTitle) &&
    (metadata.venue ? normalizeAuthorName(metadata.venue) === normalizeAuthorName(record.venueName) : record.venueType === "PREPRINT") &&
    (record.venueType === "PREPRINT" ? metadata.documentType === "posted-content"
      : ["journal-article", "proceedings-article", "book-chapter"].includes(metadata.documentType ?? "")) &&
    metadata.authors.length > 0 && comparePublishedAuthorsWithAttribution(metadata.authors, record.publishedAuthors ?? []).status === "MATCHED");
}

async function saveAttempt(projectInput: string, actorInput: string, input: CreateAttempt | UpdateAttempt, existingId?: string): Promise<PublicationAttemptItem> {
  return withWorkspace(projectInput, actorInput, {}, async context => {
    const creating = "venueName" in input;
    if (creating && context.role !== "OWNER") throw AppError.forbidden("Only the project owner can record a new submission");
    if (!creating && context.role !== "OWNER") {
      const existing = (await readAttempts(context.tx, context.project.id, context.actorId, false, existingId))[0];
      if (!existing?.canManage) throw AppError.notFound("Publication attempt not found");
    }
    const { clientKey, checkDoiMetadata, ...fields } = input;
    const request = jsonSnapshot(fields);
    if (checkDoiMetadata && context.project.externalLookupPolicy === "LOCAL_CORPUS_ONLY") throw AppError.forbidden("External metadata lookup is disabled for this project");
    const metadata = checkDoiMetadata && fields.doi ? await lookupDoiMetadata(fields.doi) : undefined;
    const resourceId = existingId ?? clientKey ?? randomUUID();
    const db = getPrisma();
    return db.$transaction(async tx => {
      const actorId = context.actorId, projectId = context.project.id;
      await lockProjectAccounts(tx, [actorId], projectId);
      const { role, project } = await authorizeProjectTransaction(tx, projectId, actorId);
      const owner = role === "OWNER";
      const current = (await readAttempts(tx, projectId, actorId, owner, resourceId))[0];
      if (creating && !owner) throw AppError.forbidden("Only the project owner can record a new submission");
      if (!creating && (!current || !current.canManage)) throw AppError.notFound("Publication attempt not found");
      if (!creating && !owner && input.correspondingAuthorId !== undefined) throw AppError.forbidden("Only the project owner can delegate publication updates");
      const retry = clientKey && (await attemptEvents(tx, projectId, resourceId)).find(event =>
        event.actorId === actorId && (event.metadata as { clientKey?: string })?.clientKey === clientKey);
      if (retry) {
        if (!isDeepStrictEqual((retry.metadata as { request?: unknown }).request, request)) throw AppError.conflict("This request key was used with different data");
        return current!;
      }
      if (creating && current) throw AppError.conflict("Publication attempt already exists");
      if (!creating && input.expectedVersion !== undefined && input.expectedVersion !== current?.version) throw AppError.conflict("Publication record changed. Reload and try again.");
      if (!creating && input.correction && (!owner || (input.note?.length ?? 0) < 5)) {
        throw AppError.badRequest("An owner must explain a correction");
      }

      const now = new Date().toISOString();
      const record = { projectId, status: "SUBMITTED", publishedAuthors: [], submittedAt: now, ...current, ...fields } as PublicationAttemptItem;
      const snapshot = record.snapshotId ? await tx.manuscriptSnapshot.findFirst({ where: { id: record.snapshotId, projectId }, select: { workspaceId: true } }) : null;
      if (record.snapshotId && (!snapshot || record.manuscriptId && record.manuscriptId !== snapshot.workspaceId)) {
        throw AppError.badRequest("The snapshot must belong to the selected project manuscript");
      }
      record.manuscriptId = snapshot?.workspaceId ?? record.manuscriptId ?? null;
      if (record.manuscriptId && !await tx.draftWorkspace.findFirst({
        where: { id: record.manuscriptId, projectId, ...(creating ? { deletedAt: null } : {}) }, select: { id: true },
      })) throw AppError.badRequest("Choose a manuscript from this project");
      if (creating && !record.manuscriptId) throw AppError.badRequest("Choose the manuscript submitted to the venue");
      if (record.correspondingAuthorId && (creating || input.correspondingAuthorId !== undefined) && record.correspondingAuthorId !== project.ownerId &&
          !await tx.projectMember.findFirst({ where: { projectId, userId: record.correspondingAuthorId, status: "ACTIVE" }, select: { id: true } })) {
        throw AppError.badRequest("The corresponding author must be an active project member");
      }
      if (creating || input.externalSubmissionId !== undefined) {
        const others = await readAttempts(tx, projectId, actorId, owner);
        const duplicate = others.some(item => item.id !== resourceId && item.venueName.toLowerCase() === record.venueName.toLowerCase() &&
          (record.externalSubmissionId ? item.externalSubmissionId === record.externalSubmissionId :
            creating && !item.externalSubmissionId && item.manuscriptId === record.manuscriptId &&
            item.snapshotId === record.snapshotId && item.submittedAt.slice(0, 10) === record.submittedAt.slice(0, 10)));
        if (duplicate) throw AppError.conflict("This submission is already recorded for the venue");
      }

      if (current && record.status !== current.status && (!creating && !input.correction) &&
          (!publicationStatusTransitions[current.status].includes(record.status) && !(record.venueType === "PREPRINT" && current.status === "PUBLISHED" && record.status === "WITHDRAWN") ||
           (current.status === "SUBMITTED" && record.status === "PUBLISHED" && record.venueType !== "PREPRINT"))) {
        throw AppError.conflict("This publication status transition is unavailable");
      }
      if (record.venueType === "PREPRINT" && !["NOT_SUBMITTED", "SUBMITTED", "PUBLISHED", "WITHDRAWN"].includes(record.status)) {
        throw AppError.badRequest("Preprints do not use journal peer-review statuses");
      }
      if (record.status === "RESUBMITTED" && record.status !== current?.status &&
          (!record.snapshotId || record.snapshotId === current?.snapshotId)) throw AppError.badRequest("Select the new submitted manuscript snapshot");
      if (record.status === "ACCEPTED" && record.status !== current?.status && !record.acceptedAt) {
        throw AppError.badRequest("Enter the acceptance date");
      }
      if (record.status === "PUBLISHED" && !(record.publishedAt && record.publishedTitle &&
          (record.doi || record.publicationUrl) && record.publishedAuthors?.length)) {
        throw AppError.badRequest("Enter the published title, date, authors, and DOI or publication URL");
      }
      const submitted = Date.parse(record.submittedAt);
      const occurredAt = input.occurredAt ?? (creating ? record.submittedAt : now);
      if (Date.parse(occurredAt) < submitted ||
          [record.acceptedAt, record.publishedAt, record.revisionDeadline].some(date => date && Date.parse(date) < submitted) ||
          (record.acceptedAt && record.publishedAt && Date.parse(record.publishedAt) < Date.parse(record.acceptedAt))) {
        throw AppError.badRequest("Publication dates must follow submission and acceptance order");
      }
      if (current && !creating && !input.correction && Date.parse(occurredAt) < Date.parse(current.history?.at(-1)?.occurredAt ?? current.submittedAt)) {
        throw AppError.badRequest("Use an explained correction to record an earlier status");
      }
      record.externalUrl = record.externalUrl ? validateSafeExternalUrl(record.externalUrl).url : null;
      record.publicationUrl = record.publicationUrl ? validateSafeExternalUrl(record.publicationUrl).url : null;
      record.doi = record.doi ? normalizeResearchDoi(record.doi) : null;
      const evidenceIds = [...new Set(record.evidenceVersionIds ?? [])];
      if (evidenceIds.length && (creating || input.evidenceVersionIds !== undefined)) {
        const evidence = await tx.researchEvidenceEvent.findMany({
          where: { projectId, resourceKind: "RESEARCH_OUTPUT", eventType: { in: ["RESEARCH_OUTPUT_CREATED", "RESEARCH_OUTPUT_VERSION_ADDED"] } },
          select: { id: true, metadata: true },
        });
        if (evidenceIds.some(id => !evidence.some(event => (event.metadata as { version?: { versionId?: string } })?.version?.versionId === id ||
            (!(event.metadata as { version?: { versionId?: string } })?.version?.versionId && event.id === id)))) {
          throw AppError.badRequest("Publication evidence must be an output version from this project");
        }
      }

      const unchangedMetadata = current && current.doi === record.doi && current.publishedTitle === record.publishedTitle &&
        current.venueType === record.venueType && current.venueName === record.venueName &&
        isDeepStrictEqual(current.publishedAuthors, record.publishedAuthors);
      const matched = metadataMatches(record, metadata);
      const external = matched || Boolean(unchangedMetadata && current.verificationState === "EXTERNAL_METADATA");
      const previousMetadata = unchangedMetadata && existingId
        ? (await attemptEvents(tx, projectId, existingId)).at(-1)?.metadata as { externalDocumentType?: string; externalAuthorOrcids?: string[] } | undefined
        : undefined;
      const authorshipComparison = record.publishedAuthors?.length
        ? comparePublishedAuthorsWithAttribution(await loadDeclaredAuthorsForSnapshot(tx, projectId, record.snapshotId), record.publishedAuthors)
        : null;
      const { status, manuscriptId, snapshotId, venueName, venueType, submittedAt, externalSubmissionId, externalUrl,
        publicationUrl, correspondingAuthorId, revisionDeadline, publisherFeedback, doi, acceptedAt, publishedTitle, publishedAt, publishedAuthors } = record;
      await tx.researchEvidenceEvent.create({ data: {
        projectId, actorId, eventType: creating ? "PUBLICATION_ATTEMPT_RECORDED" : "PUBLICATION_ATTEMPT_UPDATED",
        resourceKind: "PUBLICATION_ATTEMPT", resourceId, reason: !creating ? input.note : null,
        retentionClass: "ATTRIBUTION_RECORD", visibility: "PROJECT_TEAM",
        createdAt: new Date(Math.max(Date.now(), current ? Date.parse(current.updatedAt) + 1 : 0)),
        metadata: jsonSnapshot({
          status, manuscriptId, snapshotId, venueName, venueType, submittedAt, externalSubmissionId, externalUrl,
          publicationUrl, correspondingAuthorId, revisionDeadline, publisherFeedback, doi, acceptedAt, publishedTitle,
          publishedAt, publishedAuthors, authorshipComparison, evidenceVersionIds: evidenceIds,
          verificationVersion: 1, verificationState: external ? "EXTERNAL_METADATA" : evidenceIds.length ? "EVIDENCE_ATTACHED" : "SELF_DECLARED",
          metadataSource: external ? "CROSSREF" : "USER", occurredAt, clientKey, request,
          ...(external ? {
            externalDocumentType: matched ? metadata?.documentType : previousMetadata?.externalDocumentType,
            externalAuthorOrcids: matched ? metadata?.authorOrcids : previousMetadata?.externalAuthorOrcids,
          } : {}),
        }),
      } });
      const nextVersion = (current?.version ?? 0) + 1;
      const statusChanged = creating || current?.status !== status;
      const statusLabel = { label: `publication.${status === "PUBLISHED" && venueType === "PREPRINT" ? "PREPRINT" : status}` as const };
      const actorUser = await tx.user.findUnique({ where: { id: actorId }, select: { fullName: true } });
      const actorName = actorUser?.fullName?.trim() || "Thành viên nhóm";

      // Notify all active project members (excluding actor) on create or update
      const members = await tx.projectMember.findMany({ where: { projectId, status: "ACTIVE" }, select: { userId: true } });
      const teamRecipientIds = new Set([project.ownerId, ...members.map(item => item.userId)]);
      const teamNotifType = status === "PUBLISHED" && current?.status !== status
        ? "PUBLICATION_RECORDED"
        : "PUBLICATION_ATTEMPT_UPDATED";
      const notificationParams = {
        project: project.title,
        venue: venueName,
        status: statusLabel,
        doi: status === "PUBLISHED" && doi ? ` (DOI: ${doi})` : "",
      };
      const teamText = notificationText(creating ? "projects.publication_attempt_created" : "projects.publication_attempt_updated", {
        ...notificationParams,
        actor: actorName,
      });

      for (const userId of teamRecipientIds) {
        if (userId === actorId) continue;
        await notificationService.create({
          userId,
          type: teamNotifType,
          ...teamText,
          targetKind: "project",
          targetId: projectId,
          eventKey:
            teamNotifType === "PUBLICATION_RECORDED"
              ? `PUB_RECORDED:${resourceId}:${userId}`
              : `PUB_ATTEMPT:${resourceId}:v${nextVersion}:${userId}`,
          emailStatus: "SKIPPED",
        }, tx);
      }

      // Notify active mentors (effective access only) on real submission milestones
      // — never expose internal drafts (NOT_SUBMITTED/WITHDRAWN), portal URLs, IDs, or reviewer notes.
      if (statusChanged && status !== "NOT_SUBMITTED" && status !== "WITHDRAWN") {
        const { effectiveMentorAccess } = await import("./mentor-access.service.js");
        const accessRows = await tx.mentorAccess.findMany({
          where: {
            projectId,
            relationshipId: { not: null },
            revokedAt: null,
            OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
          },
        });
        const notified = new Set(teamRecipientIds);
        for (const access of accessRows) {
          const mentorUserId = access.mentorUserId;
          if (mentorUserId === actorId || notified.has(mentorUserId)
            || !access.permissions.includes("SUBMISSIONS_VIEW") || !await effectiveMentorAccess(tx, access)) continue;
          notified.add(mentorUserId);
          await notificationService.create({
            userId: mentorUserId,
            type: "MENTOR_PUBLICATION_STATUS_UPDATED",
            ...notificationText("mentor.publication_status_updated", notificationParams),
            targetKind: "project",
            targetId: projectId,
            eventKey: `MENTOR_PUB_STATUS:${resourceId}:v${nextVersion}:${mentorUserId}`,
            emailStatus: "SKIPPED",
          }, tx);
        }
      }
      return (await readAttempts(tx, projectId, actorId, owner, resourceId))[0]!;
    });
  });
}

export const researchPublicationOutcomeService = {
  async list(projectInput: string, actorInput: string, _systemRole?: string): Promise<ResearchPublicationOutcomeRecord[]> {
    const db = getPrisma();
    const [projectRow, actorRow] = await Promise.all([
      db.project.findUnique({ where: workspaceId(projectInput) }),
      db.user.findUnique({ where: workspaceId(actorInput), select: { id: true } }),
    ]);
    if (!projectRow || !actorRow) throw AppError.notFound("Project not found");

    await withWorkspace(projectInput, actorInput, {}, async () => undefined);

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
        url: safeStoredUrl(meta.url),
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
    if (input.url) input.url = validateSafeExternalUrl(input.url).url;
    if (input.doi) input.doi = normalizeResearchDoi(input.doi);
    const db = getPrisma();
    const [projectRow, actorRow] = await Promise.all([
      db.project.findUnique({ where: workspaceId(projectInput) }),
      db.user.findUnique({ where: workspaceId(actorInput), select: { id: true, fullName: true } }),
    ]);
    if (!projectRow || !actorRow) throw AppError.notFound("Project not found");

    return db.$transaction(async tx => {
      await lockProjectAccounts(tx, [actorRow.id], projectRow.id);
      const { role } = await authorizeProjectTransaction(tx, projectRow.id, actorRow.id);
      if (role !== "OWNER") throw AppError.forbidden("Only the project owner can record publication outcomes");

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

  getTarget(projectId: string, actorId: string) {
    return withWorkspace(projectId, actorId, {}, async ({ tx, project }) => {
      const target = await latestPublicationTarget(tx, project.id);
      return publishedConference(tx, target?.currentVersionRef ?? null);
    });
  },
  setTarget(projectId: string, userId: string, raw: unknown) {
    const { conferenceId } = publicationTargetSchema.parse(raw);
    return withWorkspace(projectId, userId, { write: true, owner: true, allowCompleted: true }, async ({ tx, project, actorId }) => {
      const [previous, conference] = await Promise.all([
        latestPublicationTarget(tx, project.id),
        publishedConference(tx, conferenceId),
      ]);
      if (conferenceId && !conference) throw AppError.notFound("Conference not found");
      if ((previous?.currentVersionRef ?? null) === conferenceId) return conference;

      // The workspace lock serializes revisions even when transactions share a timestamp.
      const revision = String(Number(previous?.artifactVersion ?? 0) + 1).padStart(12, "0");
      await researchLedgerService.record({
        tx, projectId: project.id, actorId, eventType: publicationTargetEvent,
        resourceKind: "PROJECT_PUBLICATION_TARGET", resourceId: project.id,
        artifactVersion: revision, previousVersionRef: previous?.currentVersionRef ?? null,
        currentVersionRef: conferenceId,
      });
      return conference;
    });
  },
  async listAttempts(projectId: string, actorId: string, _systemRole?: string) {
    return withWorkspace(projectId, actorId, {}, async context => {
      const { tx, actorId } = context;
      const attempts = await readAttempts(tx, context.project.id, actorId, context.role === "OWNER");
      const dois = [...new Set(attempts.flatMap(attempt => attempt.status === "PUBLISHED" && attempt.doi ? [attempt.doi.toLowerCase()] : []))];
      if (!dois.length) return attempts;
      const [papers, identities] = await Promise.all([
        tx.paper.findMany({ where: { doi: { in: dois, mode: "insensitive" }, dataStatus: "active" }, select: { id: true, legacyMongoId: true, doi: true } }),
        tx.academicIdentityLink.findMany({ where: { userId: actorId, provider: "ORCID", verificationStatus: "PROVIDER_CONNECTED" }, select: { id: true } }),
      ]);
      const confirmed = identities.length ? await tx.orcidImportedRecord.findMany({
        where: { userId: actorId, identityLinkId: { in: identities.map(item => item.id) }, environment: "PRODUCTION",
          recordType: "WORK", doi: { in: dois, mode: "insensitive" }, withdrawnAt: null, removedByUserAt: null },
        select: { doi: true },
      }) : [];
      return attempts.map(attempt => {
        const doi = attempt.doi?.toLowerCase();
        if (!doi || attempt.status !== "PUBLISHED") return attempt;
        const paper = papers.find(item => item.doi?.toLowerCase() === doi);
        const suggestAcademicProfile = confirmed.some(record => record.doi?.toLowerCase() === doi);
        return { ...attempt, ...(paper ? { corpusPaperId: publicDatabaseId(paper) } : {}), suggestAcademicProfile };
      });
    });
  },
  createAttempt(projectId: string, actorId: string, raw: unknown) {
    return saveAttempt(projectId, actorId, createPublicationAttemptSchema.parse(raw));
  },
  updateAttempt(projectId: string, actorId: string, attemptId: string, raw: unknown) {
    return saveAttempt(projectId, actorId, updatePublicationAttemptSchema.parse(raw), attemptId);
  },
  async deleteAttempt(projectId: string, actorId: string, attemptId: string) {
    return withWorkspace(projectId, actorId, { write: true, owner: true, allowCompleted: true }, async ({ tx, project, actorId: resolvedActorId }) => {
      const current = (await readAttempts(tx, project.id, resolvedActorId, true, attemptId))[0];
      if (!current) throw AppError.notFound("Publication attempt not found");
      await tx.researchEvidenceEvent.create({
        data: {
          projectId: project.id,
          actorId: resolvedActorId,
          eventType: "PUBLICATION_ATTEMPT_DELETED",
          resourceKind: "PUBLICATION_ATTEMPT",
          resourceId: attemptId,
          visibility: "PROJECT_TEAM",
          retentionClass: "ATTRIBUTION_RECORD",
          metadata: jsonSnapshot({
            deletedVersion: current.version,
            venueName: current.venueName,
            statusAtDelete: current.status,
          }),
        },
      });
      return { id: attemptId, deleted: true };
    });
  },
  lookupDoiMetadata,
};

async function lookupDoiMetadata(rawDoi: string): Promise<{
    doi: string;
    title: string | null;
    venue: string | null;
    url: string;
    publishedAt: string | null;
    authors: string[];
    authorOrcids: string[];
    documentType: string | null;
    metadataSource: "CROSSREF";
    verificationState: "EXTERNAL_METADATA";
  }> {
    const doi = normalizeResearchDoi(rawDoi);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(`https://api.crossref.org/works/${encodeURIComponent(doi)}`, {
        headers: { Accept: "application/json", "User-Agent": "LumiGap/1.0 (Academic Research Platform)" },
        signal: controller.signal,
        redirect: "error",
      });
      if (!res.ok) {
        throw AppError.notFound(`Could not retrieve Crossref metadata for DOI ${doi} (HTTP ${res.status}).`);
      }
      const payload = (await res.json()) as {
        message?: {
          DOI?: string;
          type?: string;
          title?: string[];
          "container-title"?: string[];
          URL?: string;
          issued?: { "date-parts"?: number[][] };
          author?: Array<{ given?: string; family?: string; name?: string; ORCID?: string }>;
        };
      };
      const msg = payload.message;
      if (msg?.DOI?.toLowerCase() !== doi) throw AppError.badRequest("Crossref returned mismatched DOI metadata");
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
        url: safeStoredUrl(msg?.URL) ?? `https://doi.org/${encodeURI(doi)}`,
        publishedAt,
        authors,
        authorOrcids: [...new Set((msg?.author ?? []).flatMap(author => {
          const id = author.ORCID?.replace(/^https?:\/\/orcid\.org\//i, "").toUpperCase();
          return id && /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(id) ? [id] : [];
        }))],
        documentType: msg?.type ?? null,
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
}
