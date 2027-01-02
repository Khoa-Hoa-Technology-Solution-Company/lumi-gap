import { notificationText } from "../notifications/notification-messages.js";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import {
  creditRoles,
  latexContactIssues,
  pdfContactIssues,
  validPublicationEmail,
  canonicalCreditRoles,
  creditRoleMetadata,
  CREDIT_STANDARD,
  escapeCreditLatex,
  type CreditContributionStatement,
  type ManuscriptPublicationPolicy,
  type CreditRole,
  type DetectedScopeContributor,
  type ManuscriptAttributionCheckView,
  type ManuscriptAttributionClarificationReply,
  type ManuscriptAttributionDecisionView,
  type ManuscriptAttributionHistoryItem,
  type ManuscriptAttributionStatus,
  type ManuscriptAttributionWorkRecord,
  type ProposedManuscriptAcknowledgement,
  type ProposedManuscriptAuthor,
  type ReviewedNonAuthorJustification,
  type SaveManuscriptAttributionInput,
} from "@trend/shared-types";
import { Prisma } from "../../generated/prisma/client.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { logger } from "../../infrastructure/logger.js";
import { researchLedgerService } from "../audit/research-ledger.service.js";
import { assertActiveProjectAccount, lockProjectAccounts } from "../projects/project-transaction.js";
import { jsonSnapshot, workspacePeople } from "../projects/workspace-access.js";
import { isValidOrcid } from "../academic-profiles/dto/academic-profile.schema.js";
import { contributionEvidenceChanged } from "../projects/contribution-evidence.js";
import { notificationService } from "../notifications/notification.service.js";
import { acknowledgementMentionsPerson, inspectSnapshotLatexAttribution, reconcileManuscriptSnapshotAuthors } from "./manuscript-author-reconciliation.js";
import { readCompiledCover } from "./manuscript-pdf-contacts.js";
import { stampUnverifiedDraftPdf } from "./manuscript-export-integrity.js";
import { findManuscriptReviewRevisions } from "./manuscript-review-revisions.js";

type Db = Prisma.TransactionClient;

const WORK_LINK_EVENT = "MANUSCRIPT_CONTRIBUTION_LINKED";
const LINKABLE_WORK_STATUSES = ["ACCEPTED", "SUBMITTED", "SELF_RECORDED", "PENDING_CONFIRMATION"];

export const linkAttributionWorkSchema = z.object({
  contributionId: z.string().uuid(),
  expectedVersion: z.number().int().positive(),
}).strict();

const EXTERNAL_SUBMISSION_NOTICE =
  "LumiGap verifies attribution before internal platform submission and peer-review sealing. It cannot technically prevent external journal submission outside LumiGap, but preserves timestamped SHA-256 contribution and attribution evidence for institutional review.";

export const saveManuscriptAttributionSchema = z
  .object({
    expectedVersion: z.number().int().min(0).optional(),
    expectedDraftRevision: z.number().int().nonnegative().optional(),
    publicationPolicy: z.object({ name: z.string().trim().min(3).max(200), version: z.string().trim().min(1).max(80), guidanceUrl: z.string().url().max(1000).refine(value => value.startsWith("https://"), "Use an HTTPS policy link").optional(), requireAcknowledgementPermission: z.boolean(), doubleBlind: z.boolean().optional() }).strict().optional(),
    proposedAuthors: z
      .array(
        z
          .object({
            userId: z.string().uuid(),
            order: z.number().int().positive().max(200),
            creditRoles: z
              .array(z.enum(creditRoles))
              .min(1, "Assign at least one CRediT contribution role per author")
              .max(creditRoles.length)
              .refine(r => new Set(r).size === r.length, "Duplicate CRediT role"),
            rationale: z.string().trim().max(1000).optional().default(""),
            displayName: z.string().trim().min(1).max(200).optional(),
            email: z.string().trim().email().max(254).refine(validPublicationEmail, "Invalid author email").optional(),
            affiliation: z.string().trim().max(240).optional(),
            orcid: z.string().regex(/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/).refine(isValidOrcid, "Invalid ORCID checksum").optional(),
            orcidSource: z.enum(["AUTHENTICATED", "MANUAL"]).optional(),
            orcidSharingConsent: z.boolean().optional(),
            corresponding: z.boolean().optional(),
          })
          .strict(),
      )
      .min(1, "Propose at least one manuscript author")
      .max(200),
    acknowledgements: z
      .array(
        z
          .object({
            userId: z.string().uuid().nullable().optional(),
            name: z.string().trim().min(1).max(200),
            affiliation: z.string().trim().max(240).optional().default(""),
            contributionSummary: z.string().trim().max(1000).optional().default(""),
            permissionNote: z.string().trim().max(1000).optional(),
            creditRoles: z
              .array(z.enum(creditRoles))
              .max(creditRoles.length)
              .optional()
              .default([]),
          })
          .strict(),
      )
      .max(200)
      .optional()
      .default([]),
    acknowledgementText: z.string().trim().max(5000).optional().default(""),
    amendmentReason: z.string().trim().max(1000).optional().default(""),
    omittedContributors: z
      .array(
        z
          .object({
            userId: z.string().uuid(),
            justification: z.string().trim().min(5, "Explain why this contributor is not listed as an author or acknowledged").max(1000),
          })
          .strict(),
      )
      .max(200)
      .optional()
      .default([]),
  })
  .strict();

// Drafts may be incomplete. Final submission always uses the stricter schema above.
const declaration = saveManuscriptAttributionSchema.shape;
export const attributionDraftSchema = z.object({
  expectedRevision: z.number().int().nonnegative(),
  draft: z.object({
    proposedAuthors: z.array(declaration.proposedAuthors.element.extend({
      creditRoles: z.array(z.enum(creditRoles)).max(creditRoles.length),
      displayName: z.string().max(200).optional(),
      email: z.string().max(254).optional(),
      orcid: z.string().max(100).optional(),
    })).max(200),
    acknowledgements: z.array(declaration.acknowledgements.removeDefault().unwrap().element.extend({
      name: z.string().max(200),
    })).max(200),
    omittedContributors: z.array(z.object({
      userId: z.string().uuid(), justification: z.string().max(1000),
    }).strict()).max(200),
    publicationPolicy: declaration.publicationPolicy.unwrap(),
  }).strict().nullable(),
}).strict();

export const manuscriptAttributionDecisionSchema = z
  .object({
    decision: z.enum(["CONFIRM", "CLARIFY", "DISPUTE"]),
    expectedVersion: z.number().int().positive().optional(),
    expectedDecisionId: z.string().uuid().nullable().optional(),
    note: z.string().trim().max(2000).optional().default(""),
    orcidSharingConsent: z.boolean().optional(),
  })
  .strict()
  .refine(
    v => v.decision === "CONFIRM" || v.note.length >= 3,
    "Provide a note when requesting clarification or disputing attribution",
  );

export const manuscriptAttributionRemindSchema = z
  .object({
    targetUserId: z.string().uuid(),
    expectedVersion: z.number().int().positive().optional(),
  })
  .strict();

export const manuscriptAttributionClarificationReplySchema = z
  .object({
    targetUserId: z.string().uuid(),
    reply: z.string().trim().min(3, "Reply must be at least 3 characters").max(2000),
    expectedVersion: z.number().int().positive().optional(),
  })
  .strict();

export const manuscriptAttributionResolveBlockerSchema = z
  .object({
    targetUserId: z.string().uuid(),
    kind: z.enum(["UNRESPONSIVE_PROCEED", "MENTOR_ADJUDICATION", "PROCEED_WITH_DISSENT"]),
    reason: z.string().trim().min(10, "Provide a clear documented reason (at least 10 characters)").max(2000),
    expectedVersion: z.number().int().positive().optional(),
  })
  .strict()
  .refine(
    v => v.kind !== "PROCEED_WITH_DISSENT" || v.reason.length >= 15,
    "Provide a detailed justification (at least 15 characters) when proceeding with a recorded dissenting note",
  );

const DAY_MS = 24 * 60 * 60 * 1000;
const REMINDER_COOLDOWN_MS = DAY_MS;
const RESPONSE_TARGET_DAYS = 7;
const OMISSION_REVIEW_DAYS = 3;

function formatBasisPoints(bps: number): string {
  const whole = Math.floor(bps / 100);
  const frac = bps % 100;
  return `${whole}.${String(frac).padStart(2, "0")}%`;
}

// Role order carries no CRediT meaning. Preserve all other metadata and author order.
function compareRoleSets(value: unknown): unknown {
  if (!Array.isArray(value)) return value;
  return value.map(entry => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return entry;
    const roles = (entry as Record<string, unknown>).creditRoles;
    return Array.isArray(roles) && roles.every(role => typeof role === "string")
      ? { ...entry, creditRoles: [...roles].sort() }
      : entry;
  });
}

function materialSignature(payload: {
  authors: unknown;
  acknowledgements: unknown;
  omitted: unknown;
  text: string;
  policy: unknown;
}) {
  const normAuthors = Array.isArray(payload.authors)
    ? payload.authors.map(entry => {
        const a = entry as Record<string, unknown>;
        return {
          userId: String(a.userId ?? ""),
          order: Number(a.order ?? 0),
          displayName: String(a.displayName ?? "").trim(),
          corresponding: a.corresponding === true,
          creditRoles: Array.isArray(a.creditRoles) ? [...(a.creditRoles as string[])].sort() : [],
        };
      })
    : [];
  const normAcks = Array.isArray(payload.acknowledgements)
    ? payload.acknowledgements.map(entry => {
        const a = entry as Record<string, unknown>;
        return {
          userId: a.userId ? String(a.userId) : null,
          name: String(a.name ?? "").trim(),
          contributionSummary: String(a.contributionSummary ?? "").trim(),
          permissionNote: String(a.permissionNote ?? "").trim(),
          creditRoles: Array.isArray(a.creditRoles) ? [...(a.creditRoles as string[])].sort() : [],
        };
      })
    : [];
  const normOmitted = Array.isArray(payload.omitted)
    ? payload.omitted.map(entry => {
        const o = entry as Record<string, unknown>;
        return {
          userId: String(o.userId ?? ""),
          justification: String(o.justification ?? "").trim(),
        };
      })
    : [];
  return {
    authors: normAuthors,
    acknowledgements: normAcks,
    omitted: normOmitted,
    text: payload.text ?? "",
    policy: payload.policy ?? null,
  };
}

async function gatherScopeState(
  tx: Db,
  projectId: string,
  manuscriptId: string,
  snapshotId: string,
  viewerId?: string,
  requestedCheckId?: string,
) {
  const [project, draft, snapshot] = await Promise.all([
    tx.project.findUnique({ where: { id: projectId } }),
    tx.draftWorkspace.findFirst({
      where: { id: manuscriptId, projectId, writingMode: "LATEX", deletedAt: null },
    }),
    tx.manuscriptSnapshot.findFirst({
      where: { id: snapshotId, workspaceId: manuscriptId, projectId },
    }),
  ]);
  if (!project || !draft || !snapshot) {
    throw AppError.notFound("Manuscript snapshot not found");
  }

  const [
    members,
    periods,
    files,
    updateActors,
    acceptedSuggestions,
    writingReport,
    successfulCompilations,
    failedOrPendingCompilations,
    projectProposals,
    projectRevisions,
    mentorAccesses,
    mentorRelationships,
    openIntegrityCases,
    currentCheck,
    snapshotCheckRows,
    official,
  ] = await Promise.all([
    tx.projectMember.findMany({ where: { projectId } }),
    tx.projectMembershipPeriod.findMany({ where: { projectId } }),
    tx.manuscriptFile.findMany({
      where: { workspaceId: manuscriptId, deletedAt: null, createdAt: { lte: snapshot.createdAt } },
      select: { id: true, createdById: true },
    }),
    tx.manuscriptUpdate.findMany({
      where: { fileId: { in: (await tx.manuscriptFile.findMany({ where: { workspaceId: manuscriptId }, select: { id: true } })).map(f => f.id) }, createdAt: { lte: snapshot.createdAt } },
      distinct: ["actorId"],
      select: { actorId: true },
    }),
    tx.manuscriptSuggestion.findMany({
      where: { workspaceId: manuscriptId, status: "ACCEPTED", resolvedAt: { lte: snapshot.createdAt } },
      select: { authorId: true },
    }),
    tx.manuscriptWritingReport.findUnique({ where: { snapshotId } }),
    tx.manuscriptCompilation.count({ where: { snapshotId, status: "SUCCESS" } }),
    tx.manuscriptCompilation.count({
      where: { snapshotId, status: { in: ["FAILED", "TIMED_OUT", "QUEUED", "COMPILING"] } },
    }),
    tx.projectContributionProposal.findMany({
      where: { projectId },
    }),
    tx.allocationRevision.findMany({
      where: { projectId, status: { in: ["FINALIZED", "DISPUTED", "AWAITING_APPROVAL"] } },
      orderBy: [{ createdAt: "desc" }, { revision: "desc" }],
    }),
    tx.mentorAccess.findMany({ where: { projectId } }),
    tx.mentorRelationship.findMany({ where: { projectId } }),
    tx.researchIntegrityCase.findMany({
      where: {
        projectId,
        kind: { in: ["CONTRIBUTION_DISPUTE", "ATTRIBUTION_DISPUTE"] },
        status: { in: ["REPORTED", "CONTAINED", "UNDER_REVIEW", "ESCALATED"] },
      },
    }),
    tx.manuscriptAttributionCheck.findFirst({
      where: { snapshotId, projectId, workspaceId: manuscriptId, status: { not: "SUPERSEDED" } },
      orderBy: { version: "desc" },
    }),
    tx.manuscriptAttributionCheck.findMany({
      where: { snapshotId, projectId, workspaceId: manuscriptId },
      orderBy: { version: "desc" },
    }),
    tx.submissionRevision.findFirst({
      where: { manuscriptSnapshotId: snapshotId, attributionCheckId: { not: null } },
      select: { submissionId: true },
    }),
  ]);

  const validSnapshotChecks = snapshotCheckRows.filter(
    (row): row is NonNullable<typeof currentCheck> =>
      Boolean(row && typeof row.id === "string" && typeof row.version === "number" && row.createdAt),
  );
  const latestCheck = requestedCheckId
    ? validSnapshotChecks.find(row => row.id === requestedCheckId) ??
      (currentCheck?.id === requestedCheckId ? currentCheck : null)
    : currentCheck;
  if (requestedCheckId && !latestCheck) {
    throw AppError.notFound("Attribution declaration version not found");
  }
  const isHistoricalDeclaration = Boolean(
    latestCheck && (latestCheck.status === "SUPERSEDED" || latestCheck.id !== currentCheck?.id),
  );
  const declarationHistory: ManuscriptAttributionHistoryItem[] = validSnapshotChecks.map(row => ({
    checkId: row.id,
    version: row.version,
    status: row.status as ManuscriptAttributionStatus,
    createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
    isCurrent: row.id === currentCheck?.id,
  }));

  // Project-wide declarations and negotiated shares do not belong to every paper.
  // Use explicit evidence links, including published revisions of this workspace.
  const manuscriptSnapshots = await tx.manuscriptSnapshot.findMany({ where: { workspaceId: manuscriptId, projectId }, select: { id: true } });
  // Include excerpt feedback when checking an unsealed round. Officially submitted
  // versions keep the same evidence scope that applied when they were sealed.
  const manuscriptRevisions = await findManuscriptReviewRevisions(tx, projectId, manuscriptId, manuscriptSnapshots.map(s => s.id), !official);
  const excerptRevisionIds = new Set(manuscriptRevisions.filter(revision => !revision.manuscriptSnapshotId).map(revision => revision.id));
  const manuscriptReviews = await tx.humanReview.findMany({
    where: { revisionId: { in: manuscriptRevisions.map(r => r.id) }, status: "SUBMITTED" },
    select: { id: true, revisionId: true, reviewerId: true, overallComment: true },
  });
  const targets = new Set([`MANUSCRIPT:${manuscriptId}`, ...manuscriptSnapshots.map(s => `MANUSCRIPT_SNAPSHOT:${s.id}`), ...manuscriptRevisions.flatMap(r => [`SUBMISSION:${r.submissionId}`, `SUBMISSION_REVISION:${r.id}`]), ...manuscriptReviews.map(r=>`HUMAN_REVIEW:${r.id}`)]);
  const scopedRefs = (value: unknown) => Array.isArray(value) && value.some(ref => ref && typeof ref === "object" && targets.has(`${ref.kind}:${ref.id}`));
  // The association is recorded separately from the reviewed work version. Later
  // snapshots can inherit it, while older snapshots and declarations retain their scope.
  const scopeLinks = await tx.researchEvidenceEvent.findMany({
    where: {
      projectId, eventType: WORK_LINK_EVENT, resourceKind: "MANUSCRIPT", resourceId: manuscriptId,
      OR: [{ currentVersionRef: snapshotId }, { createdAt: { lte: snapshot.createdAt } }],
      ...(isHistoricalDeclaration && latestCheck ? { createdAt: { lte: latestCheck.createdAt } } : {}),
    },
    select: { metadata: true },
  });
  const linkedWorkIds = new Set(scopeLinks.flatMap(({ metadata }) => {
    const contributionId = (metadata as { contributionId?: unknown } | null)?.contributionId;
    return typeof contributionId === "string" ? [contributionId] : [];
  }));
  const proposals = projectProposals.filter(proposal => linkedWorkIds.has(proposal.id) || scopedRefs(proposal.evidenceRefs));
  const revisions = projectRevisions.filter(revision => Array.isArray(revision.evidenceSummary) && revision.evidenceSummary.some(item => item && typeof item === "object" && "evidenceRefs" in item && scopedRefs(item.evidenceRefs)));
  const proposalIds = proposals.map(p => p.id);
  const participants = proposalIds.length
    ? await tx.contributionParticipant.findMany({ where: { proposalId: { in: proposalIds } } })
    : [];

  const referenceRevision =
    revisions.find(r => r.status === "FINALIZED") ??
    revisions.find(r => r.status === "AWAITING_APPROVAL") ??
    null;
  const allocationShares = referenceRevision
    ? await tx.allocationShare.findMany({ where: { revisionId: referenceRevision.id } })
    : [];

  const accessIds = mentorAccesses.map(a => a.id);
  const mentorFeedbacks = accessIds.length
    ? await tx.mentorFeedback.findMany({
          where: {
            accessId: { in: accessIds },
          },
        })
    : [];

  const decisions = latestCheck
    ? await tx.manuscriptAttributionDecision.findMany({
        where: { checkId: latestCheck.id },
        orderBy: { createdAt: "asc" },
      })
    : [];
  const attributionEvents = latestCheck
    ? await tx.researchEvidenceEvent.findMany({
        where: {
          projectId,
          eventType: {
            in: [
              "MANUSCRIPT_ATTRIBUTION_DECIDED",
              "MANUSCRIPT_ATTRIBUTION_SAVED",
              "MANUSCRIPT_ATTRIBUTION_REMINDER_SENT",
              "MANUSCRIPT_ATTRIBUTION_CLARIFICATION_REPLIED",
            ],
          },
          resourceKind: "MANUSCRIPT_ATTRIBUTION",
          resourceId: latestCheck.id,
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { actorId: true, eventType: true, reason: true, metadata: true, createdAt: true },
      })
    : [];
  type RecordedOrcidConsent = {
    consented: boolean;
    orcid?: string;
    authenticatedAt?: string;
    environment?: "PRODUCTION" | "SANDBOX";
  };
  const orcidConsentByAuthor = new Map<string, RecordedOrcidConsent>();
  let amendmentReason: string | null = null;
  const remindersByUser = new Map<string, { count: number; lastRemindedAt: string }>();
  const rawReplies: Array<{ targetUserId: string; reply: string; repliedById: string; repliedAt: string }> = [];
  for (const ev of attributionEvents) {
    const meta =
      ev.metadata && typeof ev.metadata === "object" && !Array.isArray(ev.metadata)
        ? (ev.metadata as Record<string, unknown>)
        : {};
    const evTimeIso = ev.createdAt ? new Date(ev.createdAt).toISOString() : new Date().toISOString();

    if (ev.eventType === "MANUSCRIPT_ATTRIBUTION_DECIDED" || (!ev.eventType && typeof meta.orcidConsented === "boolean")) {
      if (ev.actorId && typeof meta.orcidConsented === "boolean") {
        orcidConsentByAuthor.set(ev.actorId, {
          consented: meta.orcidConsented,
          orcid: typeof meta.orcidIdentifier === "string" ? meta.orcidIdentifier : undefined,
          authenticatedAt: typeof meta.orcidAuthenticatedAt === "string" ? meta.orcidAuthenticatedAt : undefined,
          environment: meta.orcidEnvironment === "SANDBOX" ? "SANDBOX" : "PRODUCTION",
        });
      }
    } else if (ev.eventType === "MANUSCRIPT_ATTRIBUTION_SAVED") {
      const reasonText =
        (typeof ev.reason === "string" && ev.reason.trim()) ||
        (typeof meta.amendmentReason === "string" && meta.amendmentReason.trim()) ||
        "";
      if (reasonText) amendmentReason = reasonText;
    } else if (ev.eventType === "MANUSCRIPT_ATTRIBUTION_REMINDER_SENT") {
      const targetUserId = typeof meta.targetUserId === "string" ? meta.targetUserId : null;
      if (targetUserId) {
        const prev = remindersByUser.get(targetUserId);
        remindersByUser.set(targetUserId, {
          count: (prev?.count ?? 0) + 1,
          lastRemindedAt: evTimeIso,
        });
      }
    } else if (ev.eventType === "MANUSCRIPT_ATTRIBUTION_CLARIFICATION_REPLIED") {
      const targetUserId = typeof meta.targetUserId === "string" ? meta.targetUserId : null;
      const replyText =
        (typeof ev.reason === "string" && ev.reason.trim()) ||
        (typeof meta.reply === "string" && meta.reply.trim()) ||
        "";
      if (targetUserId && replyText && ev.actorId) {
        rawReplies.push({
          targetUserId,
          reply: replyText,
          repliedById: ev.actorId,
          repliedAt: evTimeIso,
        });
      }
    }
  }

  // Only a participant's later response can clear their objection across snapshots.
  const checks = await tx.manuscriptAttributionCheck.findMany({ where: { projectId, workspaceId: manuscriptId }, select: { id: true, proposedAuthors: true, createdAt: true } });
  const allDecisions = await tx.manuscriptAttributionDecision.findMany({ where: { checkId: { in: checks.map(check => check.id) } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  const latestAcrossSnapshots = new Map(allDecisions.map(decision => [decision.userId, decision]));
  // A later objection also blocks an older snapshot that already has this author's
  // approval. Never import another snapshot's positive approval as consent here.
  // Do not overwrite a carried-forward row already recorded on latestCheck with an older-snapshot row of the same timestamp.
  for (const decision of latestAcrossSnapshots.values()) {
    if (decision.decision === "CONFIRM") continue;
    if (decisions.some(current => current.id === decision.id)) continue;
    const existingForUser = decisions.filter(current => current.userId === decision.userId).at(-1);
    if (
      existingForUser &&
      existingForUser.decision !== "CONFIRM" &&
      new Date(decision.createdAt).getTime() <= new Date(existingForUser.createdAt).getTime()
    ) {
      continue;
    }
    decisions.push(decision);
  }

  const sourceMap = new Map<string, Set<string>>();
  const roleMap = new Map<string, Set<CreditRole>>();
  const retainedWordsMap = new Map<string, number>();
  const addSource = (userId: string, label: string) => {
    if (!sourceMap.has(userId)) sourceMap.set(userId, new Set());
    sourceMap.get(userId)!.add(label);
  };
  const addRoles = (userId: string, roles: string[]) => {
    if (!roleMap.has(userId)) roleMap.set(userId, new Set());
    for (const r of roles) {
      if ((creditRoles as readonly string[]).includes(r)) {
        roleMap.get(userId)!.add(r as CreditRole);
      }
    }
  };

  addSource(draft.createdById, "Manuscript workspace creator");
  addSource(snapshot.createdById, "Snapshot creator");
  for (const f of files) addSource(f.createdById, "Manuscript file contributor");
  for (const u of updateActors) addSource(u.actorId, "LaTeX source revision");
  for (const s of acceptedSuggestions) addSource(s.authorId, "Accepted manuscript suggestion");
  for (const review of manuscriptReviews) {
    if ((review.overallComment?.trim().length ?? 0) >= 5) {
      addSource(review.reviewerId, excerptRevisionIds.has(review.revisionId)
        ? "Submitted review of a manuscript excerpt"
        : "Submitted review of a manuscript version");
    }
  }

  const reportContributors = (
    writingReport?.status === "COMPLETED" &&
    writingReport.result &&
    typeof writingReport.result === "object" &&
    Array.isArray((writingReport.result as { contributors?: unknown[] }).contributors)
      ? (writingReport.result as { contributors: Array<{ userId?: string; retainedWords?: number }> }).contributors
      : []
  );
  for (const entry of reportContributors) {
    if (entry.userId && typeof entry.retainedWords === "number" && entry.retainedWords > 0) {
      retainedWordsMap.set(entry.userId, entry.retainedWords);
      addSource(entry.userId, "Retained manuscript writing");
    }
  }

  for (const proposal of proposals) {
    if (!["REJECTED"].includes(proposal.status)) {
      const propParts = participants.filter(p => p.proposalId === proposal.id);
      if (propParts.length > 0) {
        for (const part of propParts) {
          addSource(part.userId, `Project contribution (${proposal.status.toLowerCase()})`);
          addRoles(part.userId, part.roles.length ? part.roles : proposal.roles);
        }
      } else {
        addSource(proposal.contributorId, `Project contribution (${proposal.status.toLowerCase()})`);
        addRoles(proposal.contributorId, proposal.roles);
      }
    }
  }

  // A correction draft must not erase the original contributor or their challenge.
  const workReviews = await tx.contributionReview.findMany({ where: { proposalId: { in: proposals.map(proposal => proposal.id) } } });
  const disputedReviews = workReviews.filter(review => ["DISPUTE", "NEEDS_CHANGES"].includes(review.decision));
  const unresolvedWork: typeof disputedReviews = [];
  for (const challenge of disputedReviews) {
    const resolution = workReviews.some(review => review.proposalId === challenge.proposalId && review.userId === challenge.userId && review.version > challenge.version && ["ACKNOWLEDGE", "ACCEPT"].includes(review.decision));
    if (!resolution) { if (!unresolvedWork.some(item => item.proposalId === challenge.proposalId && item.userId === challenge.userId)) unresolvedWork.push(challenge); addSource(challenge.userId, "Unresolved contribution correction"); }
  }

  const allocationShareMap = new Map(allocationShares.map(s => [s.userId, s.basisPoints]));
  for (const share of allocationShares) {
    if (share.basisPoints > 0) {
      addSource(share.userId, "Agreed contribution matrix share");
    }
  }

  const accessMentorMap = new Map(mentorAccesses.map(a => [a.id, a.mentorUserId]));
  // A mentorship/CRediT agreement is an intention, not evidence of work on this manuscript.
  const feedbackShares = await tx.mentorResourceShare.findMany({ where: { id: { in: mentorFeedbacks.flatMap(f => f.shareId ? [f.shareId] : []) }, projectId }, select: { id: true, kind: true, resourceId: true } });
  const scopedFeedbackShares = new Set(feedbackShares.filter(share => targets.has(`${share.kind}:${share.resourceId}`)).map(share => share.id));
  for (const fb of mentorFeedbacks) {
    const mentorId = accessMentorMap.get(fb.accessId);
    if (mentorId && fb.authorId === mentorId && fb.shareId && scopedFeedbackShares.has(fb.shareId) && fb.body.trim().length >= 20 && (fb.creditRoles.length > 0 || ["SUGGESTION", "REVIEW"].includes(fb.kind))) {
      const isConfirmed = fb.status === "ACCEPTED" || fb.status === "RESOLVED";
      addSource(
        mentorId,
        isConfirmed
          ? `Accepted advisor ${fb.kind.toLowerCase()}`
          : `Unconfirmed advisor ${fb.kind.toLowerCase()} (requires attribution review)`,
      );
      addRoles(mentorId, fb.creditRoles);
    }
  }

  // A previously confirmed author cannot disappear by changing the snapshot,
  // deleting a membership, or moving their name to acknowledgements.
  const previousAuthors = new Set(allDecisions
    .filter(d => d.participantKind === "AUTHOR" && d.decision === "CONFIRM" && d.checkId !== latestCheck?.id)
    .map(d => d.userId));
  for (const prior of checks) {
    if (prior.id === latestCheck?.id || !Array.isArray(prior.proposedAuthors) ||
        (latestCheck && prior.createdAt > latestCheck.createdAt)) continue;
    for (const author of prior.proposedAuthors) {
      if (author && typeof author === "object" && "userId" in author && typeof author.userId === "string" &&
          !previousAuthors.has(author.userId)) addSource(author.userId, "Previously proposed manuscript author");
    }
  }
  for (const uid of previousAuthors) addSource(uid, "Previously confirmed manuscript author");

  const memberMap = new Map(members.map(m => [m.userId, m]));
  const nowMs = Date.now();
  const activeMentorUserSet = new Set([
    ...mentorRelationships.filter(r => r.status === "ACTIVE").map(r => r.mentorUserId),
    ...mentorAccesses
      .filter(a => !a.revokedAt && (!a.expiresAt || new Date(a.expiresAt).getTime() > nowMs))
      .map(a => a.mentorUserId),
  ]);
  const mentorUserSet = new Set([
    ...mentorAccesses.map(a => a.mentorUserId),
    ...mentorRelationships.map(r => r.mentorUserId),
  ]);
  const historicalUserSet = new Set([
    project.ownerId,
    ...members.map(m => m.userId),
    ...periods.map(p => p.userId),
    ...sourceMap.keys(),
    ...mentorUserSet,
  ]);

  const rawAuthors = (Array.isArray(latestCheck?.proposedAuthors)
    ? latestCheck!.proposedAuthors
    : []) as unknown as ProposedManuscriptAuthor[];
  const rawAcknowledgements = (Array.isArray(latestCheck?.acknowledgements)
    ? latestCheck!.acknowledgements
    : []) as unknown as ProposedManuscriptAcknowledgement[];
  const rawOmitted = (Array.isArray(latestCheck?.omittedContributors)
    ? latestCheck!.omittedContributors
    : []) as unknown as ReviewedNonAuthorJustification[];

  const otherCandidateIds = [...historicalUserSet].filter(uid => !sourceMap.has(uid));
  const workCandidates = viewerId === project.ownerId && !isHistoricalDeclaration && !official &&
    !draft.attributionLockSnapshotId && !draft.archivedAt &&
    !["ARCHIVED", "COMPLETED"].includes(project.status) && draft.version === snapshot.sourceVersion
    ? projectProposals.filter(proposal => LINKABLE_WORK_STATUSES.includes(proposal.status))
    : [];
  const nonRejectedProjectProposals = projectProposals.filter(p => p.status !== "REJECTED");
  const proposalIdsForPeople = (otherCandidateIds.length ? nonRejectedProjectProposals : workCandidates).map(p => p.id);
  const projectWideParticipants = proposalIdsForPeople.length
    ? await tx.contributionParticipant.findMany({ where: { proposalId: { in: proposalIdsForPeople } } })
    : [];
  const participantsByProposal = new Map<string, typeof projectWideParticipants>();
  for (const participant of projectWideParticipants) {
    const group = participantsByProposal.get(participant.proposalId) ?? [];
    group.push(participant);
    participantsByProposal.set(participant.proposalId, group);
  }

  const allUserIds = [
    ...sourceMap.keys(),
    ...otherCandidateIds,
    ...rawAuthors.map(a => a.userId),
    ...rawAcknowledgements.flatMap(a => (a.userId ? [a.userId] : [])),
    ...rawOmitted.map(o => o.userId),
    ...decisions.map(d => d.userId),
    ...rawReplies.map(r => r.repliedById),
    ...proposals.filter(p => p.status === "DISPUTED").map(p => p.contributorId),
    ...openIntegrityCases.map(c => c.reporterId),
    ...workCandidates.flatMap(proposal => participantsByProposal.get(proposal.id)?.map(p => p.userId) ?? [proposal.contributorId]),
  ];
  const people = await workspacePeople(tx, allUserIds, viewerId);
  const alreadyScopedWork = new Set(proposals.map(proposal => proposal.id));
  const workContributionRecords: ManuscriptAttributionWorkRecord[] = workCandidates
    .map(proposal => {
      const recordParticipants = participantsByProposal.get(proposal.id) ??
        [{ userId: proposal.contributorId, roles: proposal.roles }];
      return {
        id: proposal.id,
        version: proposal.version,
        title: proposal.title.trim() || proposal.description.slice(0, 120),
        workDate: proposal.workDate.toISOString(),
        reviewStatus: proposal.status === "ACCEPTED" ? "CONFIRMED" as const
          : proposal.status === "SELF_RECORDED" ? "SELF_RECORDED" as const : "PENDING" as const,
        linked: alreadyScopedWork.has(proposal.id),
        participants: recordParticipants.map(p => ({
          userId: p.userId,
          name: people.get(p.userId)?.name ?? "Researcher",
          creditRoles: creditRoles.filter(role => (p.roles.length ? p.roles : proposal.roles).includes(role)),
        })),
      };
    })
    .sort((a, b) => Number(a.linked) - Number(b.linked) || b.workDate.localeCompare(a.workDate) || a.id.localeCompare(b.id));
  const connectedOrcidRows = allUserIds.length
    ? await tx.academicIdentityLink.findMany({
        where: {
          userId: { in: [...new Set(allUserIds)] },
          provider: "ORCID",
          verificationStatus: "PROVIDER_CONNECTED",
        },
        select: { userId: true, identifier: true, profileUrl: true, updatedAt: true },
      })
    : [];
  const connectedOrcidByUser = new Map(
    connectedOrcidRows
      .filter((r): r is typeof r & { identifier: string } => Boolean(r.identifier))
      .map(r => [r.userId, r]),
  );

  // Latest decision per user on this check
  const latestDecisionByUser = new Map<string, typeof decisions[number]>();
  for (const d of decisions) {
    latestDecisionByUser.set(d.userId, d);
  }

  const clarificationReplies: ManuscriptAttributionClarificationReply[] = rawReplies.map(raw => ({
    targetUserId: raw.targetUserId,
    reply: raw.reply,
    repliedById: raw.repliedById,
    repliedByName: people.get(raw.repliedById)?.name ?? "Project Owner",
    repliedAt: raw.repliedAt,
  }));
  const clarificationReplyByUser = new Map<string, ManuscriptAttributionClarificationReply>();
  for (const item of clarificationReplies) {
    clarificationReplyByUser.set(item.targetUserId, item);
  }

  const authorSet = new Set(rawAuthors.map(a => a.userId));
  const ackSet = new Set(rawAcknowledgements.flatMap(a => (a.userId ? [a.userId] : [])));
  const omittedSet = new Set(rawOmitted.map(o => o.userId));

  const detectedUserIds = [...sourceMap.keys()];
  const profileLookupIds = [...new Set(allUserIds)];
  const detectedUserProfiles =
    profileLookupIds.length && typeof tx.user?.findMany === "function"
      ? await tx.user.findMany({
          where: { id: { in: profileLookupIds } },
          select: { id: true, email: true, institution: true },
        })
      : [];
  const profileByUserId = new Map(detectedUserProfiles.map(u => [u.id, u]));

  // Gather project-wide CRediT roles (outside this specific manuscript) for other project members/advisors
  const projectWideRoleMap = new Map<string, Set<CreditRole>>();
  const projectWideHasWork = new Set<string>();
  if (otherCandidateIds.length > 0 && nonRejectedProjectProposals.length > 0) {
    const otherCandidateSet = new Set(otherCandidateIds);
    const addProjectRoles = (uid: string, roles: string[]) => {
      if (!otherCandidateSet.has(uid)) return;
      projectWideHasWork.add(uid);
      if (!projectWideRoleMap.has(uid)) projectWideRoleMap.set(uid, new Set());
      for (const r of roles) {
        if ((creditRoles as readonly string[]).includes(r)) {
          projectWideRoleMap.get(uid)!.add(r as CreditRole);
        }
      }
    };
    for (const prop of nonRejectedProjectProposals) {
      const parts = participantsByProposal.get(prop.id);
      if (parts?.length) {
        for (const part of parts) addProjectRoles(part.userId, part.roles.length ? part.roles : prop.roles);
      } else {
        addProjectRoles(prop.contributorId, prop.roles);
      }
    }
  }

  const membershipRank: Record<DetectedScopeContributor["membershipStatus"], number> = {
    OWNER: 0,
    ACTIVE: 1,
    ADVISOR: 2,
    FORMER: 3,
  };
  const eligibleProjectParticipants: DetectedScopeContributor[] = otherCandidateIds
    .map(userId => {
      const member = memberMap.get(userId);
      const membershipStatus: DetectedScopeContributor["membershipStatus"] =
        project.ownerId === userId
          ? "OWNER"
          : member?.status === "ACTIVE"
            ? "ACTIVE"
            : mentorUserSet.has(userId) && !member
              ? "ADVISOR"
              : "FORMER";
      const attributionState: DetectedScopeContributor["attributionState"] = authorSet.has(userId)
        ? "AUTHOR"
        : ackSet.has(userId)
          ? "ACKNOWLEDGED"
          : omittedSet.has(userId)
            ? "JUSTIFIED_NON_AUTHOR"
            : "UNREVIEWED";
      const prof = profileByUserId.get(userId);
      const candidateSources: string[] = [];
      if (projectWideHasWork.has(userId)) candidateSources.push("Project-wide research contribution");
      else if (membershipStatus === "ADVISOR") candidateSources.push("Project research advisor");
      else if (membershipStatus === "FORMER") candidateSources.push("Former project member");
      else candidateSources.push("Active project member");
      const person = people.get(userId);
      return {
        userId,
        name: person?.name ?? "Researcher",
        ...(person?.avatarUrl ? { avatarUrl: person.avatarUrl } : {}),
        ...(prof?.email ? { email: prof.email } : {}),
        ...(prof?.institution?.trim() ? { affiliation: prof.institution.trim() } : {}),
        membershipStatus,
        sources: candidateSources,
        creditRoles: [...(projectWideRoleMap.get(userId) ?? [])],
        retainedWords: 0,
        allocationPercentage: null,
        attributionState,
      };
    })
    .sort((a, b) => membershipRank[a.membershipStatus] - membershipRank[b.membershipStatus] || a.name.localeCompare(b.name));

  const detectedContributors: DetectedScopeContributor[] = detectedUserIds.map(userId => {
    const member = memberMap.get(userId);
    const membershipStatus: DetectedScopeContributor["membershipStatus"] =
      project.ownerId === userId
        ? "OWNER"
        : member?.status === "ACTIVE"
          ? "ACTIVE"
          : mentorUserSet.has(userId) && !member
            ? "ADVISOR"
            : "FORMER";
    const attributionState: DetectedScopeContributor["attributionState"] = authorSet.has(userId)
      ? "AUTHOR"
      : ackSet.has(userId)
        ? "ACKNOWLEDGED"
        : omittedSet.has(userId)
          ? "JUSTIFIED_NON_AUTHOR"
          : "UNREVIEWED";
    const bps = allocationShareMap.get(userId);
    const prof = profileByUserId.get(userId);
    const person = people.get(userId);
    return {
      userId,
      name: person?.name ?? "Researcher",
      ...(person?.avatarUrl ? { avatarUrl: person.avatarUrl } : {}),
      ...(prof?.email ? { email: prof.email } : {}),
      ...(prof?.institution?.trim() ? { affiliation: prof.institution.trim() } : {}),
      membershipStatus,
      sources: [...(sourceMap.get(userId) ?? [])],
      creditRoles: [...(roleMap.get(userId) ?? [])],
      retainedWords: retainedWordsMap.get(userId) ?? 0,
      allocationPercentage: bps !== undefined ? formatBasisPoints(bps) : null,
      attributionState,
    };
  });

  const proposedAuthors: ProposedManuscriptAuthor[] = [...rawAuthors]
    .sort((a, b) => a.order - b.order)
    .map(a => {
      const dec = latestDecisionByUser.get(a.userId);
      const consent = orcidConsentByAuthor.get(a.userId);
      const mergedOrcid =
        consent?.consented === true && consent.orcid
          ? {
              orcid: consent.orcid,
              orcidSource: "AUTHENTICATED" as const,
              orcidSharingConsent: true,
              orcidAuthenticatedAt: consent.authenticatedAt,
              orcidEnvironment: consent.environment ?? ("PRODUCTION" as const),
            }
          : consent?.consented === false
            ? {
                ...(a.orcidSource === "MANUAL" && a.orcid ? { orcid: a.orcid, orcidSource: "MANUAL" as const } : { orcid: undefined, orcidSource: undefined }),
                orcidSharingConsent: false,
                orcidAuthenticatedAt: undefined,
                orcidEnvironment: undefined,
              }
            : {};
      const person = people.get(a.userId);
      const prof = profileByUserId.get(a.userId);
      const reminderInfo = remindersByUser.get(a.userId);
      const replyInfo = clarificationReplyByUser.get(a.userId) ?? null;
      return {
        ...a,
        ...mergedOrcid,
        userId: a.userId,
        name: person?.name ?? "Researcher",
        ...(person?.avatarUrl ? { avatarUrl: person.avatarUrl } : {}),
        ...(prof?.email ? { accountEmail: prof.email } : {}),
        order: a.order,
        creditRoles: a.creditRoles,
        rationale: a.rationale ?? "",
        confirmed: dec?.decision === "CONFIRM",
        decision: (dec?.decision as "CONFIRM" | "CLARIFY" | "DISPUTE" | undefined) ?? null,
        decisionNote: dec?.note ?? null,
        ...(reminderInfo ? { reminderCount: reminderInfo.count, lastRemindedAt: reminderInfo.lastRemindedAt } : {}),
        ...(replyInfo ? { clarificationReply: replyInfo } : {}),
      };
    });

  const acknowledgements: ProposedManuscriptAcknowledgement[] = rawAcknowledgements.map(a => {
    const person = a.userId ? people.get(a.userId) : undefined;
    const prof = a.userId ? profileByUserId.get(a.userId) : undefined;
    return {
      userId: a.userId ?? null,
      name: a.userId ? (person?.name ?? a.name) : a.name,
      ...(person?.avatarUrl ? { avatarUrl: person.avatarUrl } : {}),
      ...(prof?.email ? { email: prof.email } : {}),
      affiliation: a.affiliation ?? "",
      contributionSummary: a.contributionSummary,
      creditRoles: a.creditRoles ?? [],
      permissionNote: a.permissionNote,
    };
  });

  const omittedContributors: ReviewedNonAuthorJustification[] = rawOmitted.map(o => {
    const person = people.get(o.userId);
    const prof = profileByUserId.get(o.userId);
    return {
      userId: o.userId,
      name: person?.name ?? "Researcher",
      ...(person?.avatarUrl ? { avatarUrl: person.avatarUrl } : {}),
      ...(prof?.email ? { email: prof.email } : {}),
      justification: o.justification,
    };
  });

  const decisionViews: ManuscriptAttributionDecisionView[] = decisions.map(d => {
    const person = people.get(d.userId);
    const prof = profileByUserId.get(d.userId);
    const carriedForward =
      d.decision !== "CONFIRM" &&
      Boolean(
        (latestCheck && d.checkId !== latestCheck.id) ||
          d.note.startsWith("[Carried forward from decision "),
      );
    return {
      id: d.id,
      userId: d.userId,
      userName: person?.name ?? "Researcher",
      ...(person?.avatarUrl ? { avatarUrl: person.avatarUrl } : {}),
      ...(prof?.email ? { email: prof.email } : {}),
      participantKind: d.participantKind as ManuscriptAttributionDecisionView["participantKind"],
      decision: d.decision as ManuscriptAttributionDecisionView["decision"],
      note: d.note,
      ...(carriedForward ? { carriedForward: true } : {}),
      createdAt: d.createdAt.toISOString(),
    };
  });

  const unreviewedContributorIds = detectedContributors
    .filter(c => c.attributionState === "UNREVIEWED")
    .map(c => c.userId);

  const pendingAuthorIds = proposedAuthors
    .filter(a => a.decision !== "CONFIRM")
    .map(a => a.userId);
  const publicationPolicy = latestCheck?.publicationPolicy as unknown as ManuscriptPublicationPolicy | undefined;
  const modernPolicy = Boolean(publicationPolicy?.name);
  const pendingAcknowledgementIds = modernPolicy && publicationPolicy?.requireAcknowledgementPermission
    ? acknowledgements.flatMap(a =>
        a.userId &&
        latestDecisionByUser.get(a.userId)?.decision !== "CONFIRM"
          ? [a.userId]
          : [],
      )
    : [];

  const responseDueAt = latestCheck ? new Date(latestCheck.createdAt.getTime() + RESPONSE_TARGET_DAYS * DAY_MS) : null;
  const omissionDeadline = latestCheck ? new Date(latestCheck.createdAt.getTime() + OMISSION_REVIEW_DAYS * DAY_MS) : null;
  const requiredReleaseIds: string[] = [];
  const pendingOmissionIds: string[] = [];
  for (const uid of detectedUserIds) {
    if (authorSet.has(uid) || latestDecisionByUser.get(uid)?.decision === "CONFIRM") continue;
    if (!omittedSet.has(uid) && !ackSet.has(uid)) continue;
    // Retained writing and accepted work need an explicit review even after the
    // notice window. A time limit only applies to lower-signal omissions.
    const protectedWork = previousAuthors.has(uid) || retainedWordsMap.has(uid) ||
      (allocationShareMap.get(uid) ?? 0) > 0 || participants.some(p => p.userId === uid &&
        proposals.some(proposal => proposal.id === p.proposalId && proposal.status === "ACCEPTED")) ||
      proposals.some(p => p.contributorId === uid && p.status === "ACCEPTED");
    if (protectedWork) requiredReleaseIds.push(uid);
    else if (omittedSet.has(uid) && omissionDeadline && nowMs < omissionDeadline.getTime()) pendingOmissionIds.push(uid);
  }

  const unresolvedDisputes: Array<{ source: string; userId?: string; summary: string }> = [];
  for (const proposal of proposals) if (Array.isArray(proposal.evidenceRefs) && proposal.evidenceRefs.length && await contributionEvidenceChanged(tx, projectId, proposal.id, proposal.version, proposal.evidenceRefs as unknown as import("@trend/shared-types").ContributionArtifactLink[])) unresolvedDisputes.push({ source: "CHANGED_CONTRIBUTION_EVIDENCE", summary: "Linked contribution evidence changed. Its record creator must submit a correction in Contributions for renewed review." });
  for (const [uid, dec] of latestDecisionByUser.entries()) {
    // Questions from unlisted observers do not veto submission. A specific
    // authorship dispute is actionable even for work outside the editor.
    const involved = authorSet.has(uid) || ackSet.has(uid) || sourceMap.has(uid) || omittedSet.has(uid);
    if (dec.decision === "DISPUTE" || (dec.decision === "CLARIFY" && involved)) {
      unresolvedDisputes.push({
        source: dec.decision === "DISPUTE" ? "ATTRIBUTION_DECISION" : "ATTRIBUTION_CLARIFICATION",
        userId: uid,
        summary: `${people.get(uid)?.name ?? "Contributor"} marked ${dec.decision.toLowerCase()}: ${dec.note || "Review requested"}`,
      });
    }
  }
  for (const disputedWork of proposals.filter(p => p.status === "DISPUTED" && !unresolvedWork.some(challenge => challenge.proposalId === p.id))) {
    unresolvedDisputes.push({
      source: "WORK_CONTRIBUTION",
      userId: disputedWork.contributorId,
      summary: `Disputed contribution record: ${disputedWork.title || disputedWork.description.slice(0, 80)}`,
    });
  }
  for (const challenge of unresolvedWork) unresolvedDisputes.push({ source: challenge.decision === "DISPUTE" ? "WORK_CORRECTION" : "WORK_CLARIFICATION", userId: challenge.userId, summary: "The affected reviewer must acknowledge the corrected contribution or seek institutional review." });
  for (const disputedAlloc of revisions.filter(r => r.status === "DISPUTED")) {
    unresolvedDisputes.push({
      source: "ALLOCATION_REVISION",
      summary: `Disputed contribution allocation revision #${disputedAlloc.revision}`,
    });
  }
  for (const openCase of openIntegrityCases) {
    unresolvedDisputes.push({
      source: openCase.kind,
      userId: openCase.reporterId,
      summary: `Open ${openCase.kind.toLowerCase().replace(/_/g, " ")}: ${openCase.title}`,
    });
  }

  const blockingReasons: string[] = [];
  if (requiredReleaseIds.length) blockingReasons.push("Affected contributors must confirm the proposed change to their attribution.");
  if (pendingOmissionIds.length) blockingReasons.push("The review period for omitted contributors is still open.");
  if (modernPolicy && proposedAuthors.filter(a => a.corresponding).length !== 1) blockingReasons.push("Select exactly one corresponding author in Manuscript Attribution.");
  if (modernPolicy && proposedAuthors.some(a => !a.displayName || !a.email || !a.affiliation)) blockingReasons.push("Each proposed author must review their display name, email and affiliation in Manuscript Attribution.");
  if (pendingAcknowledgementIds.length || modernPolicy && publicationPolicy?.requireAcknowledgementPermission && acknowledgements.some(a => !a.userId && !a.permissionNote?.trim())) blockingReasons.push("Acknowledged contributors must confirm permission, or documented permission is required for people without an account.");
  if (!latestCheck || proposedAuthors.length === 0) {
    blockingReasons.push("Save an ordered author list and CRediT contribution roles before internal submission.");
  }
  if (unreviewedContributorIds.length > 0) {
    blockingReasons.push(
      `${unreviewedContributorIds.length} detected scope contributor(s) have not been reviewed as author, acknowledged contributor, or justified non-author.`,
    );
  }
  if (pendingAuthorIds.length > 0) {
    blockingReasons.push(
      `${pendingAuthorIds.length} proposed author(s) have not confirmed authorship and author order yet.`,
    );
  }
  if (unresolvedDisputes.length > 0) {
    blockingReasons.push(
      `${unresolvedDisputes.length} unresolved contribution or attribution dispute/clarification item(s) must be resolved before submission.`,
    );
  }

  const authorReconciliation = reconcileManuscriptSnapshotAuthors({
    manifest: snapshot.manifest,
    proposedAuthors,
    doubleBlindPolicy: publicationPolicy?.doubleBlind,
  });
  if (latestCheck && proposedAuthors.length > 0 && authorReconciliation.status === "MISMATCH") {
    blockingReasons.push(
      `Manuscript LaTeX author list does not match declared attribution: ${authorReconciliation.summary}`,
    );
  }

  // A sealed revision keeps its evidence even when the team starts another round.
  if (isHistoricalDeclaration || (latestCheck && !official && draft.attributionLockSnapshotId !== snapshotId)) {
    blockingReasons.push("This authorship round is no longer active.");
  }
  const readyForInternalSubmission = Boolean(latestCheck) && blockingReasons.length === 0;
  const computedStatus: ManuscriptAttributionStatus = !latestCheck
    ? "UNINITIALIZED"
    : unresolvedDisputes.some(d => ["ATTRIBUTION_DECISION", "ATTRIBUTION_DISPUTE", "CONTRIBUTION_DISPUTE", "WORK_CONTRIBUTION", "WORK_CORRECTION", "ALLOCATION_REVISION"].includes(d.source))
      ? "DISPUTED"
      : readyForInternalSubmission
        ? "VERIFIED"
        : "PENDING_CONFIRMATION";

  // When this snapshot has no declaration yet, surface the latest declaration from
  // a previous snapshot of the same manuscript as an editable draft so users don't
  // lose authors/emails/roles after editing LaTeX. Positive approvals are NEVER copied.
  let inheritedDraft: ManuscriptAttributionCheckView["inheritedDraft"] = null;
  if (!latestCheck && typeof tx.manuscriptAttributionCheck?.findFirst === "function") {
    const priorCheck = await tx.manuscriptAttributionCheck.findFirst({
      where: {
        projectId,
        workspaceId: manuscriptId,
        // An explicitly reopened round is also a draft source, never a source of consent.
      },
      orderBy: [{ createdAt: "desc" }, { version: "desc" }],
    });
    if (priorCheck) {
      const priorSnapshot =
        typeof tx.manuscriptSnapshot?.findUnique === "function"
          ? await tx.manuscriptSnapshot.findUnique({
              where: { id: priorCheck.snapshotId },
              select: { sourceVersion: true },
            })
          : null;
      const priorAuthorsRaw = (Array.isArray(priorCheck.proposedAuthors)
        ? priorCheck.proposedAuthors
        : []) as unknown as ProposedManuscriptAuthor[];
      const priorAcksRaw = (Array.isArray(priorCheck.acknowledgements)
        ? priorCheck.acknowledgements
        : []) as unknown as ProposedManuscriptAcknowledgement[];
      const priorOmittedRaw = (Array.isArray(priorCheck.omittedContributors)
        ? priorCheck.omittedContributors
        : []) as unknown as ReviewedNonAuthorJustification[];
      const priorPolicy = priorCheck.publicationPolicy as unknown as ManuscriptPublicationPolicy | undefined;
      if (priorAuthorsRaw.length > 0 || priorAcksRaw.length > 0 || priorOmittedRaw.length > 0) {
        const priorPeopleIds = [
          ...priorAuthorsRaw.map(a => a.userId),
          ...priorAcksRaw.flatMap(a => (a.userId ? [a.userId] : [])),
          ...priorOmittedRaw.map(o => o.userId),
        ].filter(uid => !people.has(uid));
        const extraPeople = priorPeopleIds.length ? await workspacePeople(tx, priorPeopleIds, viewerId) : new Map();
        const nameOf = (uid: string, fallback?: string) =>
          people.get(uid)?.name ?? extraPeople.get(uid)?.name ?? fallback ?? "Researcher";
        const avatarOf = (uid: string) =>
          people.get(uid)?.avatarUrl ?? extraPeople.get(uid)?.avatarUrl;

        const carriedAuthors: ProposedManuscriptAuthor[] = [...priorAuthorsRaw]
          .sort((a, b) => a.order - b.order)
          .map((a, idx) => {
            const avatarUrl = avatarOf(a.userId);
            const prof = profileByUserId.get(a.userId);
            return {
              ...a,
              userId: a.userId,
              name: nameOf(a.userId, a.displayName),
              ...(avatarUrl ? { avatarUrl } : {}),
              ...(prof?.email ? { accountEmail: prof.email } : {}),
              order: a.order || idx + 1,
              creditRoles: [...a.creditRoles],
              rationale: a.rationale ?? "",
              confirmed: false,
              decision: null,
              decisionNote: null,
            };
          });
        const carriedAcks: ProposedManuscriptAcknowledgement[] = priorAcksRaw.map(a => {
          const avatarUrl = a.userId ? avatarOf(a.userId) : undefined;
          const prof = a.userId ? profileByUserId.get(a.userId) : undefined;
          return {
            userId: a.userId ?? null,
            name: a.userId ? nameOf(a.userId, a.name) : a.name,
            ...(avatarUrl ? { avatarUrl } : {}),
            ...(prof?.email ? { email: prof.email } : {}),
            affiliation: a.affiliation ?? "",
            contributionSummary: a.contributionSummary ?? "",
            creditRoles: a.creditRoles ?? [],
            permissionNote: a.permissionNote,
          };
        });
        const carriedOmitted: ReviewedNonAuthorJustification[] = priorOmittedRaw.map(o => {
          const avatarUrl = avatarOf(o.userId);
          const prof = profileByUserId.get(o.userId);
          return {
            userId: o.userId,
            name: nameOf(o.userId, o.name),
            ...(avatarUrl ? { avatarUrl } : {}),
            ...(prof?.email ? { email: prof.email } : {}),
            justification: o.justification ?? "",
          };
        });
        const carriedReconciliation = reconcileManuscriptSnapshotAuthors({
          manifest: snapshot.manifest,
          proposedAuthors: carriedAuthors,
          doubleBlindPolicy: priorPolicy?.doubleBlind,
        });
        inheritedDraft = {
          sourceSnapshotId: priorCheck.snapshotId,
          sourceVersion: priorSnapshot?.sourceVersion ?? null,
          proposedAuthors: carriedAuthors,
          acknowledgements: carriedAcks,
          omittedContributors: carriedOmitted,
          publicationPolicy: priorPolicy?.name ? priorPolicy : undefined,
          authorReconciliation: carriedReconciliation,
        };
      }
    }
  }

  return {
    sealed: Boolean(official),
    officialSubmissionId: official?.submissionId,
    project,
    draft,
    snapshot,
    memberMap,
    activeMentorUserSet,
    mentorUserSet,
    historicalUserSet,
    latestCheck,
    amendmentReason,
    remindersByUser,
    clarificationReplies,
    clarificationReplyByUser,
    connectedOrcidByUser,
    detectedContributors,
    eligibleProjectParticipants,
    workContributionRecords,
    proposedAuthors,
    acknowledgements,
    omittedContributors,
    decisionViews,
    unreviewedContributorIds,
    pendingAuthorIds,
    pendingAcknowledgementIds,
    requiredReleaseIds,
    pendingOmissionIds,
    responseDueAt,
    omissionDeadline,
    soloExportEligible: historicalUserSet.size === 1 && checks.length === 0 && !latestCheck && unresolvedDisputes.length === 0,
    publicationPolicy: modernPolicy ? publicationPolicy : undefined,
    unresolvedDisputes,
    blockingReasons,
    readyForInternalSubmission,
    computedStatus,
    hasSucceededCompilation: successfulCompilations > 0,
    hasFailedOrPendingCompilation: failedOrPendingCompilations > 0,
    authorReconciliation,
    inheritedDraft,
    isHistoricalDeclaration,
    declarationHistory,
  };
}

function buildView(
  state: Awaited<ReturnType<typeof gatherScopeState>>,
  actorId: string,
): ManuscriptAttributionCheckView {
  const isProjectOwner = state.project.ownerId === actorId;
  const isActiveMentor = state.activeMentorUserSet.has(actorId);
  const canSeeExchangeFor = (targetUserId?: string) =>
    isProjectOwner || isActiveMentor || (Boolean(targetUserId) && targetUserId === actorId);
  const isActiveProjectMember =
    isProjectOwner || state.memberMap.get(actorId)?.status === "ACTIVE";
  const writable =
    !state.isHistoricalDeclaration &&
    state.draft.version === state.snapshot.sourceVersion &&
    (!state.draft.attributionLockSnapshotId || state.draft.attributionLockSnapshotId === state.snapshot.id) &&
    isProjectOwner &&
    !state.sealed &&
    state.project.status !== "ARCHIVED" &&
    !state.draft.archivedAt;
  const isInvolved =
    state.proposedAuthors.some(a => a.userId === actorId) ||
    state.acknowledgements.some(a => a.userId === actorId) ||
    state.omittedContributors.some(o => o.userId === actorId) ||
    state.detectedContributors.some(c => c.userId === actorId) || state.decisionViews.some(d => d.userId === actorId);

  const proposedAuthorsWithViewerOrcid = state.proposedAuthors.map(author => {
    const viewerLink = author.userId === actorId ? state.connectedOrcidByUser.get(actorId) : undefined;
    const allowedDetail = canSeeExchangeFor(author.userId);
    const { clarificationReply, ...authorBase } = author;
    return {
      ...authorBase,
      decisionNote: allowedDetail ? author.decisionNote : null,
      ...(allowedDetail && clarificationReply ? { clarificationReply } : {}),
      ...(viewerLink
        ? {
            viewerCanAttachAuthenticatedOrcid: true,
            viewerAuthenticatedOrcid: viewerLink.identifier,
          }
        : {}),
    };
  });

  const visibleDecisions = state.decisionViews.map(d =>
    canSeeExchangeFor(d.userId)
      ? d
      : { ...d, note: "" },
  );
  const visibleReplies = state.clarificationReplies.filter(r => canSeeExchangeFor(r.targetUserId));
  const visibleOmitted = state.omittedContributors.map(o =>
    canSeeExchangeFor(o.userId)
      ? o
      : { ...o, justification: "" },
  );
  const visibleDisputes = state.unresolvedDisputes.map(d => {
    if (
      (d.source === "ATTRIBUTION_DECISION" || d.source === "ATTRIBUTION_CLARIFICATION") &&
      !canSeeExchangeFor(d.userId)
    ) {
      return {
        ...d,
        summary:
          d.source === "ATTRIBUTION_DECISION"
            ? "An authorship dispute is currently under review."
            : "A clarification request is currently under review.",
      };
    }
    return d;
  });

  return {
    viewerId: actorId,
    checkId: state.latestCheck?.id ?? null,
    attributionLockSnapshotId: state.draft.attributionLockSnapshotId ?? null,
    viewerCanReopen: isProjectOwner && !state.isHistoricalDeclaration && Boolean(state.latestCheck)
      && state.draft.attributionLockSnapshotId === state.snapshot.id && !state.draft.archivedAt
      && !["ARCHIVED", "COMPLETED"].includes(state.project.status),
    projectId: state.project.id,
    manuscriptId: state.draft.id,
    snapshotId: state.snapshot.id,
    snapshotLabel: state.snapshot.label,
    ...(isProjectOwner && state.snapshot.manifest && typeof state.snapshot.manifest === "object" &&
      "title" in state.snapshot.manifest && typeof state.snapshot.manifest.title === "string"
      ? { manuscriptTitle: state.snapshot.manifest.title } : {}),
    sourceVersion: state.snapshot.sourceVersion,
    snapshotChecksum: state.snapshot.checksum,
    hasSucceededCompilation: state.hasSucceededCompilation,
    version: state.latestCheck?.version ?? 0,
    status: state.isHistoricalDeclaration ? "SUPERSEDED" : state.computedStatus,
    proposedAuthors: proposedAuthorsWithViewerOrcid,
    acknowledgements: state.acknowledgements,
    acknowledgementText: state.latestCheck?.acknowledgementText ?? "",
    omittedContributors: visibleOmitted,
    detectedContributors: state.detectedContributors,
    ...(isActiveProjectMember ? { eligibleProjectParticipants: state.eligibleProjectParticipants } : {}),
    ...(writable && !state.draft.attributionLockSnapshotId && state.workContributionRecords.length
      ? { workContributionRecords: state.workContributionRecords } : {}),
    decisions: visibleDecisions,
    unreviewedContributorIds: state.unreviewedContributorIds,
    pendingAuthorIds: state.pendingAuthorIds,
    unresolvedDisputes: visibleDisputes,
    readyForInternalSubmission: state.readyForInternalSubmission,
    blockingReasons: state.blockingReasons,
    snapshotDigestSha256: state.latestCheck?.snapshotDigestSha256 ?? null,
    verifiedAt: state.readyForInternalSubmission ? state.latestCheck?.verifiedAt?.toISOString() ?? null : null,
    createdAt: state.latestCheck?.createdAt?.toISOString() ?? null,
    viewerIsProjectOwner: isProjectOwner,
    viewerCanManage: writable,
    canRequestIndependentReview: writable && state.project.ownerId === actorId && state.project.status !== "COMPLETED",
    documentType: state.snapshot.manifest && typeof state.snapshot.manifest === "object" && "documentType" in state.snapshot.manifest
      ? String(state.snapshot.manifest.documentType) : undefined,
    viewerCanDecide:
      !state.isHistoricalDeclaration &&
      Boolean(state.latestCheck) &&
      state.draft.attributionLockSnapshotId === state.snapshot.id && !state.draft.archivedAt &&
      !state.sealed &&
      (isInvolved || isActiveProjectMember) &&
      state.project.status !== "ARCHIVED",
    hasActiveMentor: state.activeMentorUserSet.size > 0,
    viewerIsActiveMentor: isActiveMentor && !isProjectOwner,
    ...(state.amendmentReason ? { amendmentReason: state.amendmentReason } : {}),
    ...(state.declarationHistory.length > 0 ? { declarationHistory: state.declarationHistory } : {}),
    ...(state.isHistoricalDeclaration ? { isHistoricalDeclaration: true } : {}),
    ...(visibleReplies.length > 0 ? { clarificationReplies: visibleReplies } : {}),
    publicationPolicy: state.publicationPolicy,
    pendingAcknowledgementIds: state.pendingAcknowledgementIds,
    requiredReleaseIds: state.requiredReleaseIds,
    pendingOmissionIds: state.pendingOmissionIds,
    responseDueAt: state.responseDueAt?.toISOString() ?? null,
    omissionReviewUntil: state.pendingOmissionIds.length ? state.omissionDeadline?.toISOString() : null,
    soloExportEligible: state.soloExportEligible,
    sealed: state.sealed,
    officialSubmissionId: state.project.ownerId === actorId ? state.officialSubmissionId : undefined,
    authorReconciliation: state.authorReconciliation,
    ...(writable && state.inheritedDraft ? { inheritedDraft: state.inheritedDraft } : {}),
    ...(writable ? { latexAttribution: inspectSnapshotLatexAttribution(state.snapshot.manifest) } : {}),
    externalSubmissionNotice: EXTERNAL_SUBMISSION_NOTICE,
  };
}

/** Read-only orchestration adapter; the existing attribution decision logic remains authoritative. */
export async function readManuscriptAttribution(tx: Db, projectId: string, manuscriptId: string, snapshotId: string, actorId: string): Promise<ManuscriptAttributionCheckView> {
  return buildView(await gatherScopeState(tx, projectId, manuscriptId, snapshotId, actorId), actorId);
}

export async function assertVerifiedAttributionForPublish(
  tx: Db,
  projectId: string,
  manuscriptId: string,
  snapshotId: string,
  authorIds: string[],
): Promise<{ checkId: string; eligibleAuthorIds: Set<string>; doubleBlind: boolean }> {
  const state = await gatherScopeState(tx, projectId, manuscriptId, snapshotId);
  if (!state.latestCheck || !state.readyForInternalSubmission) {
    throw AppError.conflict(
      state.blockingReasons[0] ??
        "Complete pre-submission attribution verification before sealing this manuscript snapshot.",
    );
  }
  const verifiedAuthorIds = state.proposedAuthors.map(a => a.userId);
  if (JSON.stringify(verifiedAuthorIds) !== JSON.stringify(authorIds)) {
    throw AppError.conflict(
      "Declared submission authors must match the verified attribution author list and order.",
    );
  }
  if (!state.latestCheck.verifiedAt || state.latestCheck.status !== "VERIFIED") {
    await tx.manuscriptAttributionCheck.update({
      where: { id: state.latestCheck.id },
      data: { status: "VERIFIED", verifiedAt: state.latestCheck.verifiedAt ?? new Date() },
    });
  }
  return {
    checkId: state.latestCheck.id,
    eligibleAuthorIds: state.historicalUserSet,
    doubleBlind: state.publicationPolicy?.doubleBlind ?? state.authorReconciliation.doubleBlind,
  };
}

/** Hourly notification worker. Re-read under the same project lock as a reply or amendment. */
export async function remindPendingAttributions(now = new Date()) {
  const db = getPrisma();
  for (const day of [3, 6]) {
    let cursor: string | undefined;
    for (;;) {
      const rows = await db.manuscriptAttributionCheck.findMany({
        where: {
          status: { in: ["PENDING_CONFIRMATION", "DISPUTED"] },
          createdAt: { gt: new Date(now.getTime() - (day + 1) * DAY_MS), lte: new Date(now.getTime() - day * DAY_MS) },
          ...(cursor ? { id: { gt: cursor } } : {}),
        },
        orderBy: { id: "asc" }, take: 50,
        select: { id: true, projectId: true, workspaceId: true, snapshotId: true },
      });
      for (const row of rows) {
        const { projectId, workspaceId: manuscriptId, snapshotId } = row;
        try {
          await db.$transaction(async tx => {
            await lockProjectAccounts(tx, [], projectId);
            const current = await tx.manuscriptAttributionCheck.findFirst({
              where: { projectId, workspaceId: manuscriptId, status: { not: "SUPERSEDED" } },
              orderBy: [{ createdAt: "desc" }, { version: "desc" }],
            });
            if (!current || current.id !== row.id) return;
            const state = await gatherScopeState(tx, projectId, manuscriptId, snapshotId);
            if (state.draft.attributionLockSnapshotId !== snapshotId || state.sealed || state.project.status === "ARCHIVED" || state.draft.archivedAt ||
              state.latestCheck?.id !== row.id || state.readyForInternalSubmission) return;
            const recipients = new Set([...state.pendingAuthorIds, ...state.pendingAcknowledgementIds, ...state.requiredReleaseIds]);
            for (const uid of recipients) {
              if (state.decisionViews.some(d => d.userId === uid)) continue;
              const last = state.remindersByUser.get(uid);
              if (last && now.getTime() - Date.parse(last.lastRemindedAt) < REMINDER_COOLDOWN_MS) continue;
              await researchLedgerService.record({
                tx, projectId, actorId: null, eventType: "MANUSCRIPT_ATTRIBUTION_REMINDER_SENT",
                resourceKind: "MANUSCRIPT_ATTRIBUTION", resourceId: row.id, artifactVersion: String(current.version),
                checksumSha256: current.snapshotDigestSha256, visibility: "PROJECT_TEAM", retentionClass: "ATTRIBUTION_RECORD",
                metadata: { manuscriptId, snapshotId, targetUserId: uid, automaticDay: day, reminderNumber: (last?.count ?? 0) + 1 },
              });
              await notificationService.create({
                userId: uid, type: "MANUSCRIPT_ATTRIBUTION_REVIEW",
                ...notificationText("manuscript.review_reminder"),
                targetKind: "project", targetId: projectId, eventKey: ["ATTRIBUTION_AUTO", row.id, uid, day].join(":"),
                emailStatus: "SKIPPED", emailPayload: { manuscriptId, snapshotId },
              }, tx);
            }
          }, { maxWait: 10000, timeout: 20000 });
        } catch (err) {
          logger.warn({ err, checkId: row.id }, "Attribution reminder will retry on the next sweep");
        }
      }
      if (rows.length < 50) break;
      cursor = rows[rows.length - 1]!.id;
    }
  }
}

export const manuscriptAttributionService = {
  async reviewPdf(projectId: string, actorId: string, manuscriptId: string, snapshotId: string) {
    return getPrisma().$transaction(async tx => {
      await lockProjectAccounts(tx, [actorId], projectId); await assertActiveProjectAccount(tx, actorId);
      const state = await gatherScopeState(tx, projectId, manuscriptId, snapshotId);
      const member = state.project.ownerId === actorId || state.memberMap.get(actorId)?.status === "ACTIVE";
      const isProposedAuthor = state.proposedAuthors.some(author => author.userId === actorId);
      const isAcknowledged = state.acknowledgements.some(entry => entry.userId === actorId);
      if (!member && !isProposedAuthor && !isAcknowledged) throw AppError.notFound("Attribution review PDF not found");
      const compiled = await tx.manuscriptCompilation.findFirst({ where: { snapshotId, status: "SUCCESS" }, orderBy: { completedAt: "desc" }, select: { id: true, pdfData: true } });
      if (!compiled?.pdfData) throw AppError.notFound("Ask the team to compile this exact snapshot before opening its review PDF.");
      await researchLedgerService.record({ tx, projectId, actorId, eventType: "ATTRIBUTION_REVIEW_PDF_READ", resourceKind: "MANUSCRIPT_COMPILATION", resourceId: compiled.id, checksumSha256: state.snapshot.checksum, visibility: "PROJECT_TEAM", retentionClass: "SECURITY_AUDIT", metadata: { manuscriptId, snapshotId } });
      const exemptDoc = state.draft.documentType === "PRESENTATION" || state.draft.documentType === "RESEARCH_PROPOSAL";
      if (!state.readyForInternalSubmission && !state.soloExportEligible && !exemptDoc) {
        const stamped = await stampUnverifiedDraftPdf(compiled.pdfData, state.snapshot.sourceVersion);
        return stamped.bytes;
      }
      return compiled.pdfData;
    }, { maxWait: 10000, timeout: 20000 });
  },
  async statement(projectId: string, actorId: string, manuscriptId: string, snapshotId: string): Promise<CreditContributionStatement> {
    const check = await this.getAttributionCheck(projectId, actorId, manuscriptId, snapshotId);
    if (!check.checkId || !check.readyForInternalSubmission) throw AppError.conflict("Complete attribution, individual approvals and unresolved disputes before exporting the final CRediT statement.");
    const authors = check.proposedAuthors.map(author => {
      const orcidUri = author.orcid
        ? `${author.orcidEnvironment === "SANDBOX" ? "https://sandbox.orcid.org" : "https://orcid.org"}/${author.orcid}`
        : undefined;
      return {
        userId: author.userId,
        name: author.displayName || author.name || "Researcher",
        order: author.order,
        corresponding: author.corresponding === true,
        email: author.email ?? "",
        affiliation: author.affiliation ?? "",
        ...(author.orcid
          ? {
              orcid: author.orcid,
              orcidSource: author.orcidSource ?? ("MANUAL" as const),
              orcidUri,
            }
          : {}),
        roles: canonicalCreditRoles(author.creditRoles).map(code => ({ code, id: creditRoleMetadata[code].id, name: creditRoleMetadata[code].name, source: creditRoleMetadata[code].source })),
      };
    });
    const text = authors
      .map(author => {
        return `${author.name}${author.orcidUri ? ` (ORCID: ${author.orcidUri})` : ""}: ${author.roles.map(role => role.name).join(", ")}.`;
      })
      .join("\n");
    const latex =
      "\\section*{CRediT author contribution statement}\n" +
      authors
        .map(author => {
          const orcidTex = author.orcidUri ? ` (ORCID: ${escapeCreditLatex(author.orcidUri)})` : "";
          return `${escapeCreditLatex(author.name)}${orcidTex}: ${author.roles.map(role => escapeCreditLatex(role.name)).join(", ")}.`;
        })
        .join("\n\n");
    await researchLedgerService.record({ projectId, actorId, eventType: "CREDIT_STATEMENT_EXPORTED", resourceKind: "MANUSCRIPT_ATTRIBUTION", resourceId: check.checkId, artifactVersion: String(check.version), checksumSha256: check.snapshotDigestSha256, visibility: "PROJECT_TEAM", retentionClass: "ATTRIBUTION_RECORD", metadata: { manuscriptId, snapshotId, standard: CREDIT_STANDARD } });
    return { standard: CREDIT_STANDARD, projectId, manuscriptId, snapshotId, snapshotChecksum: check.snapshotChecksum, attributionCheckId: check.checkId, attributionDigest: check.snapshotDigestSha256!, authors, acknowledgements: check.acknowledgements, policy: check.publicationPolicy, text, latex };
  },
  async getAttributionCheck(
    projectId: string,
    actorId: string,
    manuscriptId: string,
    snapshotId: string,
    requestedCheckId?: string,
  ): Promise<ManuscriptAttributionCheckView> {
    return getPrisma().$transaction(async tx => {
      await lockProjectAccounts(tx, [actorId], projectId);
      await assertActiveProjectAccount(tx, actorId);
      const state = await gatherScopeState(tx, projectId, manuscriptId, snapshotId, actorId, requestedCheckId);
      const activeMember =
        state.project.ownerId === actorId ||
        state.memberMap.get(actorId)?.status === "ACTIVE" ||
        state.activeMentorUserSet.has(actorId);
      const involved =
        state.detectedContributors.some(c => c.userId === actorId) ||
        state.proposedAuthors.some(a => a.userId === actorId) ||
        state.acknowledgements.some(a => a.userId === actorId) ||
        state.omittedContributors.some(o => o.userId === actorId) || state.decisionViews.some(d => d.userId === actorId);
      if (!activeMember && !involved) {
        throw AppError.notFound("Manuscript snapshot not found");
      }
      return buildView(state, actorId);
    }, { maxWait: 10000, timeout: 20000 });
  },

  async linkWorkContribution(
    projectId: string, actorId: string, manuscriptId: string, snapshotId: string,
    input: z.infer<typeof linkAttributionWorkSchema>,
  ): Promise<ManuscriptAttributionCheckView> {
    return getPrisma().$transaction(async tx => {
      await lockProjectAccounts(tx, [actorId], projectId);
      await assertActiveProjectAccount(tx, actorId);
      const state = await gatherScopeState(tx, projectId, manuscriptId, snapshotId, actorId);
      if (state.project.deletedAt || state.project.ownerId !== actorId) throw AppError.notFound("Manuscript snapshot not found");
      const view = buildView(state, actorId);
      if (!view.viewerCanManage || state.draft.attributionLockSnapshotId || state.project.status === "COMPLETED") {
        throw AppError.conflict("Open the current editable attribution round before linking research work.");
      }
      const work = state.workContributionRecords.find(record => record.id === input.contributionId);
      if (!work) throw AppError.notFound("Research contribution is unavailable for this manuscript.");
      if (work.version !== input.expectedVersion) throw AppError.conflict("The contribution changed. Reload and review its current version.");
      if (work.linked) return view;
      await researchLedgerService.record({
        tx, projectId, actorId, eventType: WORK_LINK_EVENT, resourceKind: "MANUSCRIPT", resourceId: manuscriptId,
        currentVersionRef: snapshotId, artifactVersion: work.version, retentionClass: "ATTRIBUTION_RECORD",
        metadata: { contributionId: work.id, snapshotId },
      });
      return buildView(await gatherScopeState(tx, projectId, manuscriptId, snapshotId, actorId), actorId);
    }, { maxWait: 10000, timeout: 20000 });
  },

  async reopenAttribution(projectId: string, actorId: string, manuscriptId: string, checkId: string) {
    return getPrisma().$transaction(async tx => {
      await lockProjectAccounts(tx, [actorId], projectId);
      await assertActiveProjectAccount(tx, actorId);
      const project = await tx.project.findUnique({ where: { id: projectId } });
      if (!project || project.deletedAt || project.ownerId !== actorId) throw AppError.notFound("Manuscript not found");
      const check = await tx.manuscriptAttributionCheck.findFirst({ where: { id: checkId, projectId, workspaceId: manuscriptId } });
      if (!check || check.status === "SUPERSEDED") throw AppError.conflict("Attribution changed. Reload before deciding.");
      const draft = await tx.draftWorkspace.findFirst({ where: { id: manuscriptId, projectId, writingMode: "LATEX", deletedAt: null } });
      if (!draft || draft.attributionLockSnapshotId !== check.snapshotId || draft.archivedAt || ["ARCHIVED", "COMPLETED"].includes(project.status)) {
        throw AppError.conflict("This manuscript cannot be reopened.");
      }
      const sealed = await tx.submissionRevision.findFirst({
        where: { manuscriptSnapshotId: check.snapshotId, attributionCheckId: { not: null } }, select: { submissionId: true },
      });
      // Sealed evidence stays immutable. A subsequent submission needs a fresh snapshot.
      if (!sealed) await tx.manuscriptAttributionCheck.update({ where: { id: check.id }, data: { status: "SUPERSEDED" } });
      await tx.draftWorkspace.update({
        where: { id: manuscriptId },
        data: { attributionLockSnapshotId: null, ...(sealed ? { version: { increment: 1 } } : {}) },
      });
      await researchLedgerService.record({
        tx, projectId, actorId, eventType: "MANUSCRIPT_ATTRIBUTION_REOPENED", resourceKind: "MANUSCRIPT_ATTRIBUTION",
        resourceId: check.id, artifactVersion: String(check.version), checksumSha256: check.snapshotDigestSha256,
        visibility: "PROJECT_TEAM", retentionClass: "ATTRIBUTION_RECORD",
        metadata: { manuscriptId, snapshotId: check.snapshotId, sealed: Boolean(sealed) },
      });
      return { manuscriptId, snapshotId: check.snapshotId };
    });
  },

  async saveAttributionCheck(
    projectId: string,
    actorId: string,
    manuscriptId: string,
    snapshotId: string,
    rawInput: SaveManuscriptAttributionInput,
  ): Promise<ManuscriptAttributionCheckView> {
    const input = saveManuscriptAttributionSchema.parse(rawInput);
    return getPrisma().$transaction(async tx => {
      const referencedIds = [
        actorId,
        ...input.proposedAuthors.map(a => a.userId),
        ...input.acknowledgements.flatMap(a => (a.userId ? [a.userId] : [])),
        ...input.omittedContributors.map(o => o.userId),
      ];
      await lockProjectAccounts(tx, referencedIds, projectId);
      await assertActiveProjectAccount(tx, actorId);

      const state = await gatherScopeState(tx, projectId, manuscriptId, snapshotId, actorId);
      const activeMember =
        state.project.ownerId === actorId ||
        state.memberMap.get(actorId)?.status === "ACTIVE" ||
        state.activeMentorUserSet.has(actorId);
      if (!activeMember) throw AppError.notFound("Manuscript snapshot not found");
      if (state.project.ownerId !== actorId) {
        throw AppError.forbidden("Only the project owner can create or edit the manuscript attribution declaration.");
      }
      if (["ARCHIVED", "COMPLETED"].includes(state.project.status) || state.draft.archivedAt) {
        throw AppError.conflict("Archived manuscripts or projects are read-only");
      }
      if (state.sealed) throw AppError.conflict("This snapshot is sealed. Create a new manuscript snapshot for attribution changes.");
      const workingCopy = await tx.manuscriptAttributionDraft.findUnique({ where: { workspaceId: manuscriptId } });
      if ((input.expectedDraftRevision !== undefined && input.expectedDraftRevision !== (workingCopy?.revision ?? 0)) ||
          (workingCopy?.payload && workingCopy.ownerId === actorId && input.expectedDraftRevision === undefined)) {
        throw AppError.conflict("The authorship draft changed. Reload the editor before sending.");
      }
      if (state.draft.version !== state.snapshot.sourceVersion ||
          (state.draft.attributionLockSnapshotId && state.draft.attributionLockSnapshotId !== snapshotId)) {
        throw AppError.conflict("The manuscript changed. Review the current version before requesting confirmation.");
      }
      if (!state.hasSucceededCompilation && (input.expectedDraftRevision !== undefined || state.hasFailedOrPendingCompilation)) {
        throw AppError.conflict(
          "This manuscript version needs a successfully compiled PDF before sending an authorship declaration.",
        );
      }
      const currentVersion = state.latestCheck?.version ?? 0;
      if (currentVersion > 0 && input.expectedVersion !== currentVersion) throw AppError.conflict("Attribution changed. Reload before saving.");
      if (input.expectedVersion !== undefined && input.expectedVersion !== currentVersion) throw AppError.conflict("Attribution changed. Reload before saving.");
      const publicationPolicy = input.publicationPolicy ?? { name: "Team publication policy", version: "1", requireAcknowledgementPermission: true };

      const priorAuthorByUserId = new Map(state.proposedAuthors.map(a => [a.userId, a]));
      const sortedAuthors = [...input.proposedAuthors]
        .sort((a, b) => a.order - b.order)
        .map(author => {
          const prior = priorAuthorByUserId.get(author.userId);
          const liveLink = state.connectedOrcidByUser.get(author.userId);
          const wantsAuth = author.orcidSharingConsent === true || author.orcidSource === "AUTHENTICATED";

          // Only the author themselves can grant fresh authenticated ORCID sharing consent.
          if (wantsAuth && author.userId === actorId) {
            if (!liveLink) {
              throw AppError.conflict("Connect your ORCID account before attaching an authenticated ORCID to this manuscript.");
            }
            const isSandbox = Boolean(liveLink.profileUrl?.startsWith("https://sandbox.orcid.org/"));
            return {
              ...author,
              orcid: liveLink.identifier,
              orcidSource: "AUTHENTICATED" as const,
              orcidSharingConsent: true,
              orcidAuthenticatedAt: liveLink.updatedAt.toISOString(),
              orcidEnvironment: isSandbox ? ("SANDBOX" as const) : ("PRODUCTION" as const),
            };
          }

          // Preserve an author's previously recorded authenticated ORCID consent if unchanged.
          if (
            prior?.orcidSource === "AUTHENTICATED" &&
            prior.orcidSharingConsent === true &&
            prior.orcid &&
            author.orcid === prior.orcid &&
            author.orcidSharingConsent !== false
          ) {
            return {
              ...author,
              orcid: prior.orcid,
              orcidSource: "AUTHENTICATED" as const,
              orcidSharingConsent: true,
              orcidAuthenticatedAt: prior.orcidAuthenticatedAt,
              orcidEnvironment: prior.orcidEnvironment,
            };
          }

          // Any manually entered ORCID (especially by another team member) is strictly MANUAL.
          if (author.orcid) {
            return {
              ...author,
              orcidSource: "MANUAL" as const,
              orcidSharingConsent: false,
            };
          }

          const { orcidSource: _s, orcidSharingConsent: _c, ...rest } = author;
          return rest;
        });
      if (
        new Set(sortedAuthors.map(a => a.userId)).size !== sortedAuthors.length ||
        sortedAuthors.some((a, idx) => a.order !== idx + 1)
      ) {
        throw AppError.badRequest(
          "Proposed authors must have unique accounts and sequential author order starting at 1",
        );
      }

      for (const author of sortedAuthors) {
        if (!state.historicalUserSet.has(author.userId)) {
          throw AppError.badRequest(
            "Proposed authors must be current or historical project contributors or advisors",
          );
        }
        await assertActiveProjectAccount(tx, author.userId);
      }

      if (sortedAuthors.some(a => a.email && !validPublicationEmail(a.email))) {
        throw AppError.badRequest("Invalid author email");
      }
      if (!publicationPolicy.doubleBlind) {
        const latex = inspectSnapshotLatexAttribution(state.snapshot.manifest);
        if (latexContactIssues(sortedAuthors, latex.authorEntries ?? []).some(issue => issue.blocking)) {
          throw AppError.conflict("Author email or ORCID in LaTeX differs from the declaration. Update the source and recompile.");
        }
        if (state.hasSucceededCompilation) {
          const compiled = await tx.manuscriptCompilation.findFirst({
            where: { snapshotId, status: "SUCCESS" }, orderBy: { completedAt: "desc" }, select: { pdfData: true },
          });
          if (compiled?.pdfData && pdfContactIssues(await readCompiledCover(compiled.pdfData), sortedAuthors).length) {
            throw AppError.conflict("Author email or ORCID in the PDF differs from the declaration. Update the source and recompile.");
          }
        }
      }

      const bucketUsers = new Set<string>();
      for (const uid of [
        ...sortedAuthors.map(a => a.userId),
        ...input.acknowledgements.flatMap(a => (a.userId ? [a.userId] : [])),
        ...input.omittedContributors.map(o => o.userId),
      ]) {
        if (!state.historicalUserSet.has(uid)) throw AppError.badRequest("Choose a documented project contributor");
        if (bucketUsers.has(uid)) {
          throw AppError.badRequest(
            "Each contributor may appear in only one category: Author, Acknowledged, or Justified Non-Author",
          );
        }
        bucketUsers.add(uid);
      }

      if (input.acknowledgements.some(a => a.contributionSummary.trim().length < 3)) {
        const latexAckText = inspectSnapshotLatexAttribution(state.snapshot.manifest).acknowledgementsText;
        for (const ack of input.acknowledgements) {
          const hasSummary = ack.contributionSummary.trim().length >= 3;
          const hasRoles = (ack.creditRoles?.length ?? 0) > 0;
          const mentionedInLatex = acknowledgementMentionsPerson(latexAckText, ack.name);
          if (!hasSummary && !hasRoles && !mentionedInLatex) {
            throw AppError.badRequest(
              `Enter a contribution summary (≥ 3 characters), assign a CRediT role, or include "${ack.name}" in the manuscript Acknowledgments section.`,
            );
          }
        }
      }

      const maxRow = await tx.manuscriptAttributionCheck.findFirst({
        where: { snapshotId },
        orderBy: { version: "desc" },
        select: { version: true },
      });
      const nextVersion = (maxRow?.version ?? 0) + 1;

      if (state.draft.attributionLockSnapshotId === snapshotId && state.latestCheck && isDeepStrictEqual({ authors: compareRoleSets(state.latestCheck.proposedAuthors), acknowledgements: compareRoleSets(state.latestCheck.acknowledgements), omitted: state.latestCheck.omittedContributors, text: state.latestCheck.acknowledgementText, policy: state.latestCheck.publicationPolicy }, { authors: compareRoleSets(jsonSnapshot(sortedAuthors)), acknowledgements: compareRoleSets(jsonSnapshot(input.acknowledgements)), omitted: jsonSnapshot(input.omittedContributors), text: input.acknowledgementText, policy: jsonSnapshot(publicationPolicy) })) return buildView(state, actorId);

      // Distinguish material changes (authors, order, displayName, corresponding, CRediT roles,
      // acknowledgments, omissions, policy) from minor metadata edits (email, affiliation, ORCID, rationale).
      // Minor metadata edits preserve existing co-author confirmations and avoid notification spam.
      const isMaterialChange = !state.latestCheck || !isDeepStrictEqual(
        materialSignature({
          authors: state.latestCheck.proposedAuthors,
          acknowledgements: state.latestCheck.acknowledgements,
          omitted: state.latestCheck.omittedContributors,
          text: state.latestCheck.acknowledgementText,
          policy: state.latestCheck.publicationPolicy,
        }),
        materialSignature({
          authors: jsonSnapshot(sortedAuthors),
          acknowledgements: jsonSnapshot(input.acknowledgements),
          omitted: jsonSnapshot(input.omittedContributors),
          text: input.acknowledgementText,
          policy: jsonSnapshot(publicationPolicy),
        }),
      );

      await tx.manuscriptAttributionCheck.updateMany({
        where: { snapshotId, status: { not: "SUPERSEDED" } },
        data: { status: "SUPERSEDED" },
      });

      const digestSource = {
        projectId,
        manuscriptId,
        snapshotId,
        snapshotChecksum: state.snapshot.checksum,
        version: nextVersion,
        proposedAuthors: sortedAuthors,
        acknowledgements: input.acknowledgements,
        acknowledgementText: input.acknowledgementText,
        omittedContributors: input.omittedContributors,
        publicationPolicy,
      };
      const snapshotDigestSha256 = createHash("sha256")
        .update(JSON.stringify(digestSource))
        .digest("hex");

      const created = await tx.manuscriptAttributionCheck.create({
        data: {
          projectId,
          workspaceId: manuscriptId,
          snapshotId,
          version: nextVersion,
          status: "PENDING_CONFIRMATION",
          proposedAuthors: jsonSnapshot(sortedAuthors),
          acknowledgements: jsonSnapshot(input.acknowledgements),
          acknowledgementText: input.acknowledgementText,
          publicationPolicy: jsonSnapshot(publicationPolicy),
          omittedContributors: jsonSnapshot(input.omittedContributors),
          snapshotDigestSha256,
          createdById: actorId,
        },
      });

      if (!state.draft.attributionLockSnapshotId) {
        await tx.draftWorkspace.update({ where: { id: manuscriptId }, data: { attributionLockSnapshotId: snapshotId } });
        await tx.manuscriptAttributionDraft.upsert({
          where: { workspaceId: manuscriptId },
          create: { workspaceId: manuscriptId, ownerId: actorId },
          update: { payload: Prisma.DbNull, ownerId: actorId, revision: { increment: 1 } },
        });
      }
      // An editor cannot resolve another person's challenge by superseding a check.
      // For minor metadata-only edits, also preserve existing co-author CONFIRM decisions.
      const latestDecisions = new Map(state.decisionViews.map(decision => [decision.userId, decision]));
      const preservedConfirmedUserIds = new Set<string>();
      for (const decision of latestDecisions.values()) {
        if (decision.decision !== "CONFIRM") {
          await tx.manuscriptAttributionDecision.create({
            data: {
              checkId: created.id,
              projectId,
              userId: decision.userId,
              participantKind: decision.participantKind,
              decision: decision.decision,
              note: `[Carried forward from decision ${decision.id}] ${decision.note}`,
              createdAt: new Date(decision.createdAt),
            },
          });
        } else if (!isMaterialChange) {
          await tx.manuscriptAttributionDecision.create({
            data: {
              checkId: created.id,
              projectId,
              userId: decision.userId,
              participantKind: decision.participantKind,
              decision: "CONFIRM",
              note: decision.note,
              createdAt: new Date(decision.createdAt),
            },
          });
          preservedConfirmedUserIds.add(decision.userId);
        }
      }

      // Automatically record confirmation for the declaration creator (project owner) when
      // they are listed in the declaration and have no open self-objection — avoiding redundant self-approval.
      const actorIsAuthor = sortedAuthors.some(a => a.userId === actorId);
      const actorIsAcknowledged = !actorIsAuthor && input.acknowledgements.some(a => a.userId === actorId);
      const actorIsOmitted = input.omittedContributors.some(o => o.userId === actorId);
      const actorCarriedObjection = Boolean(latestDecisions.get(actorId) && latestDecisions.get(actorId)!.decision !== "CONFIRM");
      const autoConfirmedCreator = (actorIsAuthor || actorIsAcknowledged || actorIsOmitted) && !actorCarriedObjection;
      if (autoConfirmedCreator && !preservedConfirmedUserIds.has(actorId)) {
        await tx.manuscriptAttributionDecision.create({
          data: {
            checkId: created.id,
            projectId,
            userId: actorId,
            participantKind: actorIsAuthor ? "AUTHOR" : actorIsAcknowledged ? "ACKNOWLEDGED" : "CONTRIBUTOR",
            decision: "CONFIRM",
            note: "",
            createdAt: new Date(),
          },
        });
      }

      const refreshed = await gatherScopeState(tx, projectId, manuscriptId, snapshotId, actorId);
      if (refreshed.computedStatus !== created.status) {
        await tx.manuscriptAttributionCheck.update({
          where: { id: created.id },
          data: {
            status: refreshed.computedStatus,
            ...(refreshed.computedStatus === "VERIFIED" ? { verifiedAt: new Date() } : {}),
          },
        });
      }

      const amendmentReason = input.amendmentReason?.trim() ?? "";
      if (amendmentReason) refreshed.amendmentReason = amendmentReason;

      await researchLedgerService.record({
        tx,
        projectId,
        actorId,
        eventType: "MANUSCRIPT_ATTRIBUTION_SAVED",
        resourceKind: "MANUSCRIPT_ATTRIBUTION",
        resourceId: created.id,
        artifactVersion: String(nextVersion),
        checksumSha256: snapshotDigestSha256,
        reason: amendmentReason || null,
        visibility: "PROJECT_TEAM",
        retentionClass: "ATTRIBUTION_RECORD",
        metadata: {
          manuscriptId,
          snapshotId,
          proposedAuthorCount: sortedAuthors.length,
          status: refreshed.computedStatus,
          autoConfirmedCreator,
          materialChange: isMaterialChange,
          ...(currentVersion > 0 ? { supersedesVersion: currentVersion } : {}),
          ...(amendmentReason ? { amendmentReason } : {}),
        },
      });
      // Only send review/amendment notifications on initial submission or material changes.
      // Minor metadata edits (email, affiliation, ORCID, internal rationale) keep confirmations intact without spamming teammates.
      if (isMaterialChange) {
        const involvedRecipients = new Set([
          ...sortedAuthors.map(author => author.userId),
          ...input.acknowledgements.flatMap(person => (person.userId ? [person.userId] : [])),
          ...input.omittedContributors.map(person => person.userId),
          ...refreshed.detectedContributors.map(person => person.userId),
          ...state.proposedAuthors.map(author => author.userId),
          ...state.acknowledgements.flatMap(person => (person.userId ? [person.userId] : [])),
          ...state.omittedContributors.map(person => person.userId),
        ]);
        const activeMemberIds = [...state.memberMap.values()]
          .filter(m => m.status === "ACTIVE")
          .map(m => m.userId);
        const isAmendment = currentVersion > 0;
        const reviewText = !isAmendment
          ? notificationText("manuscript.attribution_review")
          : amendmentReason
            ? notificationText("manuscript.attribution_amended_reason", { version: nextVersion, reason: amendmentReason })
            : notificationText("manuscript.attribution_amended", { version: nextVersion });

        for (const userId of involvedRecipients) {
          if (userId === actorId && autoConfirmedCreator) continue;
          await notificationService.create(
            {
              userId,
              type: "MANUSCRIPT_ATTRIBUTION_REVIEW",
              ...reviewText,
              targetKind: "project",
              targetId: projectId,
              eventKey: `ATTRIBUTION_REVIEW:${created.id}:${userId}`,
              emailStatus: "SKIPPED",
              emailPayload: { manuscriptId, snapshotId },
            },
            tx,
          );
        }

        // Transparently notify active project members who were NOT listed (e.g. non-LaTeX contributors)
        // so they can inspect the declaration and raise a clarification/dispute if omitted unfairly.
        for (const memberId of activeMemberIds) {
          if (memberId === actorId || involvedRecipients.has(memberId)) continue;
          await notificationService.create(
            {
              userId: memberId,
              type: "MANUSCRIPT_ATTRIBUTION_REVIEW",
              ...(isAmendment
                ? notificationText("manuscript.unlisted_amended", { version: nextVersion })
                : notificationText("manuscript.unlisted_initial")),
              targetKind: "project",
              targetId: projectId,
              eventKey: `ATTRIBUTION_REVIEW:${created.id}:${memberId}`,
              emailStatus: "SKIPPED",
              emailPayload: { manuscriptId, snapshotId },
            },
            tx,
          );
        }
      } else {
        // Even on non-material metadata edits (email, affiliation, ORCID, rationale),
        // notify participants who had an open CLARIFY or DISPUTE so they know their feedback was addressed.
        for (const decision of latestDecisions.values()) {
          if (decision.decision === "CONFIRM" || decision.userId === actorId) continue;
          await notificationService.create(
            {
              userId: decision.userId,
              type: "MANUSCRIPT_ATTRIBUTION_REVIEW",
              ...(amendmentReason
                ? notificationText("manuscript.feedback_review_reason", { version: nextVersion, reason: amendmentReason })
                : notificationText("manuscript.feedback_review", { version: nextVersion })),
              targetKind: "project",
              targetId: projectId,
              eventKey: `ATTRIBUTION_REVIEW:${created.id}:${decision.userId}`,
              emailStatus: "SKIPPED",
              emailPayload: { manuscriptId, snapshotId },
            },
            tx,
          );
        }
      }

      refreshed.latestCheck = await tx.manuscriptAttributionCheck.findUnique({ where: { id: created.id } });
      return buildView(refreshed, actorId);
    }, { maxWait: 10000, timeout: 20000 });
  },

  async decideAttributionCheck(
    projectId: string,
    actorId: string,
    manuscriptId: string,
    checkId: string,
    rawInput: z.infer<typeof manuscriptAttributionDecisionSchema>,
  ): Promise<ManuscriptAttributionCheckView> {
    const input = manuscriptAttributionDecisionSchema.parse(rawInput);
    return getPrisma().$transaction(async tx => {
      await lockProjectAccounts(tx, [actorId], projectId);
      await assertActiveProjectAccount(tx, actorId);

      const check = await tx.manuscriptAttributionCheck.findFirst({
        where: { id: checkId, projectId, workspaceId: manuscriptId },
      });
      if (!check) throw AppError.notFound("Attribution check not found");
      if (check.status === "SUPERSEDED") {
        throw AppError.conflict("A newer attribution check version exists; reload before deciding");
      }

      const state = await gatherScopeState(tx, projectId, manuscriptId, check.snapshotId, actorId);
      if (state.draft.attributionLockSnapshotId !== check.snapshotId || state.latestCheck?.id !== check.id) {
        throw AppError.conflict("This authorship round is no longer active.");
      }
      if (state.project.status === "ARCHIVED") {
        throw AppError.conflict("Archived projects are read-only");
      }
      if (state.sealed || state.draft.archivedAt) throw AppError.conflict("Sealed or archived attribution is read-only. Raise an integrity case for a post-submission concern.");
      if (input.expectedVersion !== undefined && input.expectedVersion !== check.version) throw AppError.conflict("Attribution changed. Reload before deciding.");

      const isAuthor = state.proposedAuthors.some(a => a.userId === actorId);
      const isAcknowledged = state.acknowledgements.some(a => a.userId === actorId);
      const isAdvisor = state.mentorUserSet.has(actorId);
      const isActiveProjectMember =
        state.project.ownerId === actorId || state.memberMap.get(actorId)?.status === "ACTIVE";
      const isDetectedOrOmitted =
        state.detectedContributors.some(c => c.userId === actorId) ||
        state.omittedContributors.some(o => o.userId === actorId);

      const ownHistory = state.decisionViews.filter(d => d.userId === actorId);
      const carriedChallenge = ownHistory.some(d => d.decision !== "CONFIRM");
      if (input.decision === "DISPUTE" && !isAuthor && !isAcknowledged && !isDetectedOrOmitted && input.note.length < 15) {
        throw AppError.badRequest("Describe the missing work and requested change in at least 15 characters.");
      }
      if (input.decision !== "CONFIRM" && input.note.startsWith("[Carried forward from decision ")) {
        throw AppError.badRequest("Enter your own attribution feedback.");
      }
      const isDirectlyInvolved = isAuthor || isAcknowledged || isDetectedOrOmitted || carriedChallenge;
      if (!isDirectlyInvolved && !isActiveProjectMember) {
        throw AppError.forbidden("Only listed authors, acknowledged contributors, or active project members can record a decision");
      }
      if (!isDirectlyInvolved && isActiveProjectMember && input.decision === "CONFIRM") {
        throw AppError.badRequest(
          "You are not listed in this declaration. Submit a clarification request or dispute if your contribution was omitted.",
        );
      }

      const participantKind = isAuthor
        ? "AUTHOR"
        : isAcknowledged
          ? "ACKNOWLEDGED"
          : isAdvisor
            ? "ADVISOR"
            : "CONTRIBUTOR";

      const latestOwn = ownHistory.at(-1);
      if (input.decision !== "CONFIRM" && latestOwn?.decision === "CONFIRM" &&
          ownHistory.some(d => d.decision === input.decision && d.note.trim().toLowerCase() === input.note.toLowerCase())) {
        throw AppError.conflict("This concern has already been resolved. Describe what changed before reopening it.");
      }
      const updatingOrcidConsent = isAuthor && input.orcidSharingConsent !== undefined;
      if (!updatingOrcidConsent && latestOwn?.decision === input.decision && latestOwn.note === input.note) return buildView(state, actorId);
      if ((latestOwn?.id ?? null) !== (input.expectedDecisionId ?? null)) throw AppError.conflict("Your attribution response changed. Reload before replacing it.");

      const isCarriedForwardDecision = Boolean(latestOwn?.carriedForward);
      if (latestOwn && !isCarriedForwardDecision) {
        if (latestOwn.decision === "CLARIFY" && input.decision === "CLARIFY") {
          throw AppError.conflict(
            "You have already submitted a clarification request for this declaration version. Wait for an amended declaration, or confirm/escalate to a dispute.",
          );
        }
        if (latestOwn.decision === "DISPUTE" && input.decision !== "CONFIRM") {
          throw AppError.conflict(
            "You have already submitted a dispute for this declaration version. Wait for an amended declaration, or confirm if your concern has been resolved.",
          );
        }
      }

      // Record author ORCID sharing consent immutably in the research ledger (never mutating sealed proposedAuthors JSONB)
      let recordedOrcidConsent:
        | { consented: boolean; orcid?: string; authenticatedAt?: string; environment?: "PRODUCTION" | "SANDBOX" }
        | undefined;
      if (updatingOrcidConsent) {
        const liveLink = state.connectedOrcidByUser.get(actorId);
        if (input.orcidSharingConsent === true) {
          if (!liveLink) {
            throw AppError.conflict("Connect your ORCID account before authorizing authenticated ORCID sharing on this manuscript.");
          }
          const isSandbox = Boolean(liveLink.profileUrl?.startsWith("https://sandbox.orcid.org/"));
          recordedOrcidConsent = {
            consented: true,
            orcid: liveLink.identifier,
            authenticatedAt: liveLink.updatedAt.toISOString(),
            environment: isSandbox ? "SANDBOX" : "PRODUCTION",
          };
        } else {
          recordedOrcidConsent = { consented: false };
        }
      }

      await tx.manuscriptAttributionDecision.create({
        data: {
          checkId: check.id,
          projectId,
          userId: actorId,
          participantKind,
          decision: input.decision,
          note: input.note ?? "",
          createdAt: new Date(),
        },
      });

      await researchLedgerService.record({
        tx,
        projectId,
        actorId,
        eventType: "MANUSCRIPT_ATTRIBUTION_DECIDED",
        resourceKind: "MANUSCRIPT_ATTRIBUTION",
        resourceId: check.id,
        artifactVersion: String(check.version),
        checksumSha256: check.snapshotDigestSha256,
        reason: input.note || null,
        visibility: "PROJECT_TEAM",
        retentionClass: "ATTRIBUTION_RECORD",
        metadata: {
          manuscriptId,
          snapshotId: check.snapshotId,
          decision: input.decision,
          participantKind,
          ...(recordedOrcidConsent
            ? {
                orcidConsented: recordedOrcidConsent.consented,
                ...(recordedOrcidConsent.orcid ? { orcidIdentifier: recordedOrcidConsent.orcid } : {}),
                ...(recordedOrcidConsent.authenticatedAt ? { orcidAuthenticatedAt: recordedOrcidConsent.authenticatedAt } : {}),
                ...(recordedOrcidConsent.environment ? { orcidEnvironment: recordedOrcidConsent.environment } : {}),
              }
            : {}),
        },
      });

      const refreshed = await gatherScopeState(tx, projectId, manuscriptId, check.snapshotId, actorId);
      await tx.manuscriptAttributionCheck.update({
        where: { id: check.id },
        data: {
          status: refreshed.computedStatus,
          verifiedAt: refreshed.computedStatus === "VERIFIED" ? new Date() : null,
        },
      });
      const notifyTargets = new Set<string>();
      if (check.createdById !== actorId) notifyTargets.add(check.createdById);
      if (state.project.ownerId !== actorId) notifyTargets.add(state.project.ownerId);
      for (const recipientId of notifyTargets) {
        await notificationService.create({ userId: recipientId, type: "MANUSCRIPT_ATTRIBUTION_RESPONSE", ...notificationText("manuscript.attribution_response"), targetKind: "project", targetId: projectId, eventKey: `ATTRIBUTION_RESPONSE:${check.id}:${state.decisionViews.length + 1}:${actorId}:${recipientId}`, emailStatus: "SKIPPED", emailPayload: { manuscriptId, snapshotId: check.snapshotId } }, tx);
      }

      refreshed.latestCheck = await tx.manuscriptAttributionCheck.findUnique({ where: { id: check.id } });
      return buildView(refreshed, actorId);
    }, { maxWait: 10000, timeout: 20000 });
  },

  async remindAttributionParticipant(
    projectId: string,
    actorId: string,
    manuscriptId: string,
    checkId: string,
    rawInput: z.infer<typeof manuscriptAttributionRemindSchema>,
  ): Promise<ManuscriptAttributionCheckView> {
    const input = manuscriptAttributionRemindSchema.parse(rawInput);
    return getPrisma().$transaction(async tx => {
      await lockProjectAccounts(tx, [actorId, input.targetUserId], projectId);
      await assertActiveProjectAccount(tx, actorId);

      const check = await tx.manuscriptAttributionCheck.findFirst({
        where: { id: checkId, projectId, workspaceId: manuscriptId },
      });
      if (!check) throw AppError.notFound("Attribution check not found");
      if (check.status === "SUPERSEDED") {
        throw AppError.conflict("A newer attribution check version exists; reload before sending a reminder.");
      }

      const state = await gatherScopeState(tx, projectId, manuscriptId, check.snapshotId, actorId);
      if (state.draft.attributionLockSnapshotId !== check.snapshotId || state.latestCheck?.id !== check.id) {
        throw AppError.conflict("This authorship round is no longer active.");
      }
      if (state.project.ownerId !== actorId) {
        throw AppError.forbidden("Only the project owner can send attribution confirmation reminders.");
      }
      if (state.project.status === "ARCHIVED" || state.draft.archivedAt || state.sealed) {
        throw AppError.conflict("Archived or sealed attribution checks are read-only.");
      }
      if (input.expectedVersion !== undefined && input.expectedVersion !== check.version) {
        throw AppError.conflict("Attribution changed. Reload before sending a reminder.");
      }

      const isPendingTarget =
        state.pendingAuthorIds.includes(input.targetUserId) ||
        state.pendingAcknowledgementIds.includes(input.targetUserId) || state.requiredReleaseIds.includes(input.targetUserId);
      if (!isPendingTarget || state.decisionViews.some(d => d.userId === input.targetUserId)) {
        throw AppError.conflict("This participant has no pending confirmation on this declaration.");
      }

      const prevReminder = state.remindersByUser.get(input.targetUserId);
      if (prevReminder) {
        const elapsedMs = Date.now() - new Date(prevReminder.lastRemindedAt).getTime();
        if (elapsedMs < REMINDER_COOLDOWN_MS) {
          throw AppError.conflict(
            "A confirmation reminder was already sent to this participant within the last 24 hours.",
          );
        }
      } else if (state.latestCheck?.createdAt) {
        const sinceSentMs = Date.now() - new Date(state.latestCheck.createdAt).getTime();
        if (sinceSentMs < REMINDER_COOLDOWN_MS) {
          throw AppError.conflict(
            "The declaration was just sent. Wait 24 hours before sending a confirmation reminder.",
          );
        }
      }

      const reminderNumber = (prevReminder?.count ?? 0) + 1;
      await researchLedgerService.record({
        tx,
        projectId,
        actorId,
        eventType: "MANUSCRIPT_ATTRIBUTION_REMINDER_SENT",
        resourceKind: "MANUSCRIPT_ATTRIBUTION",
        resourceId: check.id,
        artifactVersion: String(check.version),
        checksumSha256: check.snapshotDigestSha256,
        visibility: "PROJECT_TEAM",
        retentionClass: "ATTRIBUTION_RECORD",
        metadata: {
          manuscriptId,
          snapshotId: check.snapshotId,
          targetUserId: input.targetUserId,
          reminderNumber,
        },
      });

      await notificationService.create(
        {
          userId: input.targetUserId,
          type: "MANUSCRIPT_ATTRIBUTION_REVIEW",
          ...notificationText("manuscript.owner_reminder", { version: check.version, number: reminderNumber }),
          targetKind: "project",
          targetId: projectId,
          eventKey: `ATTRIBUTION_REMIND:${check.id}:${input.targetUserId}:${reminderNumber}`,
          emailStatus: "SKIPPED",
          emailPayload: { manuscriptId, snapshotId: check.snapshotId },
        },
        tx,
      );

      const refreshed = await gatherScopeState(tx, projectId, manuscriptId, check.snapshotId, actorId);
      return buildView(refreshed, actorId);
    }, { maxWait: 10000, timeout: 20000 });
  },

  async replyToClarification(
    projectId: string,
    actorId: string,
    manuscriptId: string,
    checkId: string,
    rawInput: z.infer<typeof manuscriptAttributionClarificationReplySchema>,
  ): Promise<ManuscriptAttributionCheckView> {
    const input = manuscriptAttributionClarificationReplySchema.parse(rawInput);
    return getPrisma().$transaction(async tx => {
      await lockProjectAccounts(tx, [actorId, input.targetUserId], projectId);
      await assertActiveProjectAccount(tx, actorId);

      const check = await tx.manuscriptAttributionCheck.findFirst({
        where: { id: checkId, projectId, workspaceId: manuscriptId },
      });
      if (!check) throw AppError.notFound("Attribution check not found");
      if (check.status === "SUPERSEDED") {
        throw AppError.conflict("A newer attribution check version exists; reload before replying.");
      }

      const state = await gatherScopeState(tx, projectId, manuscriptId, check.snapshotId, actorId);
      if (state.draft.attributionLockSnapshotId !== check.snapshotId || state.latestCheck?.id !== check.id) {
        throw AppError.conflict("This authorship round is no longer active.");
      }
      const isOwner = state.project.ownerId === actorId;
      const ownDecision = state.decisionViews.filter(d => d.userId === actorId).at(-1);
      const isMediator = state.activeMentorUserSet.has(actorId) && (!ownDecision || ownDecision.decision === "CONFIRM");
      if ((!isOwner && !isMediator) || actorId === input.targetUserId) {
        throw AppError.forbidden("Only the project owner or an uninvolved active advisor can reply.");
      }
      if (state.project.status === "ARCHIVED" || state.draft.archivedAt || state.sealed) {
        throw AppError.conflict("Archived or sealed attribution checks are read-only.");
      }
      if (input.expectedVersion !== undefined && input.expectedVersion !== check.version) {
        throw AppError.conflict("Attribution changed. Reload before replying.");
      }

      const targetDecision = state.decisionViews.filter(d => d.userId === input.targetUserId).at(-1);
      if (!targetDecision || targetDecision.decision === "CONFIRM") {
        throw AppError.conflict("This participant does not have an open clarification or dispute to reply to.");
      }

      const alreadyRepliedOnThisVersion = state.clarificationReplies.some(
        r => r.targetUserId === input.targetUserId && r.repliedById === actorId,
      );
      if (alreadyRepliedOnThisVersion) {
        throw AppError.conflict(
          "You have already replied to this feedback on the current declaration version.",
        );
      }

      await researchLedgerService.record({
        tx,
        projectId,
        actorId,
        eventType: "MANUSCRIPT_ATTRIBUTION_CLARIFICATION_REPLIED",
        resourceKind: "MANUSCRIPT_ATTRIBUTION",
        resourceId: check.id,
        artifactVersion: String(check.version),
        checksumSha256: check.snapshotDigestSha256,
        reason: input.reply,
        visibility: "PROJECT_TEAM",
        retentionClass: "ATTRIBUTION_RECORD",
        metadata: {
          manuscriptId,
          snapshotId: check.snapshotId,
          targetUserId: input.targetUserId,
          reply: input.reply,
        },
      });

      await notificationService.create(
        {
          userId: input.targetUserId,
          type: "MANUSCRIPT_ATTRIBUTION_REVIEW",
          ...notificationText(isOwner ? "manuscript.owner_reply" : "manuscript.advisor_reply", { version: check.version }),
          targetKind: "project",
          targetId: projectId,
          eventKey: `ATTRIBUTION_REPLY:${check.id}:${input.targetUserId}:${Date.now()}`,
          emailStatus: "SKIPPED",
          emailPayload: { manuscriptId, snapshotId: check.snapshotId },
        },
        tx,
      );

      const refreshed = await gatherScopeState(tx, projectId, manuscriptId, check.snapshotId, actorId);
      return buildView(refreshed, actorId);
    }, { maxWait: 10000, timeout: 20000 });
  },

  // Keep the legacy route explicit for older clients. Historical override events
  // remain in the ledger and can never grant consent on a live declaration.
  async resolveAttributionBlocker(
    _projectId: string,
    _actorId: string,
    _manuscriptId: string,
    _checkId: string,
    _input: z.infer<typeof manuscriptAttributionResolveBlockerSchema>,
  ): Promise<ManuscriptAttributionCheckView> {
    throw AppError.conflict("Only the affected participant can confirm their attribution. Reply or amend the declaration.");
  },
};
