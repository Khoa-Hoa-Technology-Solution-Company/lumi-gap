import { mentorReviewScopeView, reviewDocumentView } from "../submissions/mentor-review-artifact.js";
import { notificationText } from "../notifications/notification-messages.js";
import { createReviewNotification, dispatchReviewNotifications, reviewTeamRecipients } from "./review-notifications.js";
import { feedbackRequiresAction, hasLinkedReviewFeedback, isFeedbackItemComplete, mentorFeedbackIssue, scientificIntegrityChecks } from "@trend/shared-types";
import type {
  AcademicReviewInput,
  IntegrityEthicsDeclarationInput,
  IntegritySimilarityReportInput,
  IntegrityToolCheckRun,
  IntegrityToolFinding,
  ReviewAvailabilitySettings,
  ScientificIntegrityCheckKey,
  SubmissionType,
  ManuscriptSourceVersionLink,
  ReviewIntegrityEvidenceMap,
} from "@trend/shared-types";
import { AppError } from "../../common/exceptions/app-error.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { parseDatabaseId, publicDatabaseId } from "../../infrastructure/database/database-id.js";
import { auditService } from "../audit/audit.service.js";
import { assertPeerReviewer, assertReviewerInTransaction, countActiveReviewWorkload, lockReviewerAndSubmission, refreshSubmissionReviewStatus } from "./peer-review-access.js";
import { defaultReviewCriteria } from "./review.constants.js";
import { hydrateReviewTemplateVersion } from "./review-template.service.js";
import { decodeFeedbackItem, encodeFeedbackPriority, isLowRubricScore, revisionItemRequiresAction, reviewOutcome, weightedRubricScore } from "./academic-review.rules.js";
import { resolveFeaturedWorks } from "../academic-profiles/academic-featured-works.service.js";
import { createHash } from "node:crypto";
import { assertMentorReviewAccess, isMentorReviewAssignment, mentorComparisonHistory, visibleMentorReviewAssignments } from "./mentor-review-access.js";
import { validateScientificIntegrity } from "./scientific-review.rules.js";
import { getAssignmentIntegrityToolsState } from "./review-integrity-tools.service.js";

export function sanitizeIntegrityChecks(checks: AcademicReviewInput["integrityChecks"]): AcademicReviewInput["integrityChecks"] {
  if (!checks) return checks;
  return Object.fromEntries(
    Object.entries(checks).map(([key, entry]) => [
      key,
      entry.status === "CONCERN" || entry.status === "INSUFFICIENT_EVIDENCE"
        ? { status: entry.status, ...(entry.note?.trim() ? { note: entry.note.trim() } : {}) }
        : { status: entry.status },
    ]),
  );
}

/**
 * Assemble strictly assignment-scoped, privacy-safe evidence previews for the 8 integrity checks.
 * Never leaks private project files, private contribution histories, unrelated integrity cases,
 * unshared drafts, or conflicting user identities.
 */
export async function buildScopedIntegrityEvidence(params: {
  prisma: ReturnType<typeof getPrisma>;
  assignment: { id: string; reviewerId: string; mentorAccessId: string | null; conflictChecks: unknown };
  request: { origin: string | null } | null;
  submission: {
    id: string;
    projectId: string;
    submissionType: string | null;
    methodology: string | null;
    sourceReportId: string | null;
  };
  revision: {
    id: string;
    revisionNumber: number;
    contentType: string;
    checksumSha256?: string | null;
    reviewScope?: unknown;
    manuscriptSnapshotId: string | null;
    attributionCheckId: string | null;
    integrityReportId: string | null;
  };
  authorCount: number;
}): Promise<ReviewIntegrityEvidenceMap> {
  const { prisma, assignment, request, submission, revision, authorCount } = params;
  const isMentorGuidance = request?.origin === "MENTOR_GUIDANCE";
  const scopeView = mentorReviewScopeView(revision.reviewScope);
  const reviewScopeMode: "FULL" | "EXCERPT" =
    scopeView.mode === "EXCERPT" ? "EXCERPT" : "FULL";

  // Check whether an active mentor grant explicitly includes CONTRIBUTIONS_VIEW
  const mentorAccess = assignment.mentorAccessId
    ? await prisma.mentorAccess.findFirst({
      where: { id: assignment.mentorAccessId, revokedAt: null },
      select: { permissions: true },
    })
    : null;
  const canViewContributions = Boolean(mentorAccess?.permissions.includes("CONTRIBUTIONS_VIEW"));

  const [snapshotRecords, attributionCheck, declaredConflictCount, aiPreReviews, researchOutputEvents, reviewToolEvents] = await Promise.all([
    reviewScopeMode === "FULL" && revision.manuscriptSnapshotId
      ? prisma.manuscriptIntegrityRecord.findMany({
        where: {
          projectId: submission.projectId,
          snapshotId: revision.manuscriptSnapshotId,
          kind: { in: ["CITATION_AUDIT", "AI_DECLARATION", "RIGHTS_DECLARATION", "ETHICS_DECLARATION", "SIMILARITY_REPORT", "TOOL_CHECK_RUN"] },
        },
        orderBy: [{ kind: "asc" }, { version: "desc" }],
        select: { id: true, kind: true, version: true, content: true, createdAt: true },
      })
      : Promise.resolve([]),
    revision.attributionCheckId && (canViewContributions || isMentorGuidance)
      ? prisma.manuscriptAttributionCheck.findUnique({
        where: { id: revision.attributionCheckId },
        select: { id: true, status: true, createdAt: true },
      })
      : Promise.resolve(null),
    prisma.submissionDeclaredConflict.count({ where: { submissionId: submission.id } }),
    reviewScopeMode === "FULL" && typeof prisma.aiPreReview?.findMany === "function"
      ? prisma.aiPreReview.findMany({
        where: { submissionId: submission.id, status: "COMPLETED" },
        orderBy: { completedAt: "desc" },
        take: 5,
        select: { id: true, citationIssues: true, unsupportedClaims: true, reviewFocusAreas: true, rawStructuredOutput: true, completedAt: true },
      })
      : Promise.resolve([]),
    // Scoped, privacy-safe Research Output metadata (counts, types, immutable refs/DOIs only — never private storage keys)
    (isMentorGuidance || Boolean(revision.manuscriptSnapshotId)) && typeof prisma.researchEvidenceEvent?.findMany === "function"
      ? prisma.researchEvidenceEvent.findMany({
        where: { projectId: submission.projectId, resourceKind: "RESEARCH_OUTPUT" },
        orderBy: { createdAt: "desc" },
        take: 50,
        select: { id: true, resourceId: true, checksumSha256: true, createdAt: true, metadata: true },
      })
      : Promise.resolve([]),
    // Revision-pinned mentor tool results (AI Integrity Assistant, Citation Checker, External Similarity Report)
    typeof prisma.researchEvidenceEvent?.findMany === "function"
      ? prisma.researchEvidenceEvent.findMany({
        where: {
          projectId: submission.projectId,
          resourceId: revision.id,
          resourceKind: { in: ["REVIEW_SIMILARITY_REPORT", "REVIEW_CITATION_CHECK", "REVIEW_AI_INTEGRITY_ANALYSIS"] },
        },
        orderBy: { createdAt: "desc" },
        take: 10,
        select: { id: true, actorId: true, resourceKind: true, createdAt: true, metadata: true },
      })
      : Promise.resolve([]),
  ]);

  const matchesArtifactAndScope = (meta: unknown): boolean => {
    if (!meta || typeof meta !== "object") return true;
    const m = meta as Record<string, unknown>;
    if (revision.checksumSha256 && typeof m.artifactChecksum === "string" && m.artifactChecksum !== revision.checksumSha256) {
      return false;
    }
    if (typeof m.reviewScopeMode === "string" && m.reviewScopeMode !== reviewScopeMode) {
      return false;
    }
    return true;
  };
  const latestReviewAiEvent = reviewToolEvents.find(
    e => e.resourceKind === "REVIEW_AI_INTEGRITY_ANALYSIS" && e.actorId === assignment.reviewerId &&
      (e.metadata as { assignmentId?: string } | null)?.assignmentId === assignment.id && matchesArtifactAndScope(e.metadata),
  );
  const latestReviewCitationEvent = reviewToolEvents.find(
    e => e.resourceKind === "REVIEW_CITATION_CHECK" && matchesArtifactAndScope(e.metadata),
  );
  const latestReviewSimEvent = reviewToolEvents.find(
    e => e.resourceKind === "REVIEW_SIMILARITY_REPORT" && matchesArtifactAndScope(e.metadata),
  );
  const reviewAiMeta = (latestReviewAiEvent?.metadata ?? null) as {
    status?: string;
    findings?: IntegrityToolFinding[];
    limitations?: string[];
    checkedAt?: string;
  } | null;
  const reviewCitationMeta = (latestReviewCitationEvent?.metadata ?? null) as {
    status?: string;
    summary?: string;
    sources?: Array<{ verificationStatus?: string }>;
    limitations?: string[];
    checkedAt?: string;
  } | null;
  const reviewSimMeta = (latestReviewSimEvent?.metadata ?? null) as {
    provider?: string;
    similarityPercent?: number | null;
    provenance?: string;
  } | null;

  // Pin AI pre-review strictly to this revision so v1 advisory notes never leak onto v2
  const latestAiPreReview =
    aiPreReviews.find(pr => {
      const raw = pr.rawStructuredOutput as Record<string, unknown> | null;
      return raw?.sourceRevisionId === revision.id;
    }) ?? null;

  const latestRecordByKind = new Map<string, (typeof snapshotRecords)[number]>();
  for (const rec of snapshotRecords) {
    if (!latestRecordByKind.has(rec.kind)) latestRecordByKind.set(rec.kind, rec);
  }

  const toolRun = (latestRecordByKind.get("TOOL_CHECK_RUN")?.content ?? null) as IntegrityToolCheckRun | null;
  const reviewAiFindings = Array.isArray(reviewAiMeta?.findings) ? reviewAiMeta!.findings : [];
  const toolFindingsFor = (criterionKey: ScientificIntegrityCheckKey): IntegrityToolFinding[] => {
    const combined = [
      ...(toolRun?.findings ?? []).filter(f => f.criterionKey === criterionKey),
      ...reviewAiFindings.filter(f => f.criterionKey === criterionKey),
    ];
    const seen = new Set<string>();
    return combined.filter(f => {
      if (seen.has(f.id)) return false;
      seen.add(f.id);
      return true;
    }).slice(0, 8);
  };
  const toolMetaFor = (criterionKey: ScientificIntegrityCheckKey) => {
    const findings = toolFindingsFor(criterionKey);
    const matchingCheckers = (toolRun?.checkers ?? []).filter(c => c.criteria.includes(criterionKey));
    const limitations = [
      ...new Set([
        ...matchingCheckers.flatMap(c => c.limitations),
        ...(findings.some(f => f.checker === "AI_INTEGRITY_ASSISTANT") ? (reviewAiMeta?.limitations ?? []) : []),
      ]),
    ].slice(0, 4);
    const executionStatus = matchingCheckers.some(c => c.executionStatus === "FAILED")
      ? "FAILED"
      : matchingCheckers.some(c => c.executionStatus === "UNAVAILABLE")
        ? "UNAVAILABLE"
        : matchingCheckers.some(c => c.executionStatus === "PARTIAL")
          ? "PARTIAL"
          : matchingCheckers.some(c => c.executionStatus === "STALE")
            ? "STALE"
            : matchingCheckers.length > 0
              ? matchingCheckers[0]!.executionStatus
              : findings.length > 0 && reviewAiMeta?.status === "COMPLETED"
                ? ("COMPLETED" as const)
                : undefined;
    return {
      ...(executionStatus ? { executionStatus } : {}),
      ...(toolRun?.checkedAt || reviewAiMeta?.checkedAt ? { checkedAt: toolRun?.checkedAt ?? reviewAiMeta?.checkedAt } : {}),
      ...(findings.length ? { findings } : {}),
      ...(limitations.length ? { limitations } : {}),
    };
  };

  // Deduplicate active Research Outputs (privacy-safe metadata only)
  const latestOutputMap = new Map<string, (typeof researchOutputEvents)[number]>();
  for (const ev of researchOutputEvents) {
    const key = ev.resourceId ?? ev.id;
    if (!latestOutputMap.has(key)) latestOutputMap.set(key, ev);
  }
  const activeOutputs = [...latestOutputMap.values()].filter(ev => {
    const m = (ev.metadata ?? {}) as Record<string, unknown>;
    return m.deleted !== true && m.status !== "ARCHIVED";
  });

  // 1. Authorship & contributions (scoped to assigned revision & mentor permissions)
  const authorship: ReviewIntegrityEvidenceMap["authorship"] = (() => {
    const facts: NonNullable<ReviewIntegrityEvidenceMap["authorship"]>["facts"] = [];
    if (isMentorGuidance && authorCount > 0) {
      facts.push({ label: "submission_authors", value: String(authorCount), tone: "neutral" });
    }
    if (attributionCheck) {
      facts.push({
        label: "attribution_snapshot",
        value: attributionCheck.status,
        tone: attributionCheck.status === "DISPUTED" || attributionCheck.status === "NEEDS_REVIEW" ? "attention" : "info",
      });
    }
    const meta = isMentorGuidance || canViewContributions ? toolMetaFor("authorship") : {};
    if (facts.length > 0 || (meta.findings && meta.findings.length > 0)) return { access: "AVAILABLE", facts, ...meta };
    if (!isMentorGuidance && !canViewContributions) return { access: "RESTRICTED", facts: [] };
    return { access: "EMPTY", facts: [], ...meta };
  })();

  // 2 & 4. Source attribution (borrowing) & Source credibility (sources)
  const citationAudit = latestRecordByKind.get("CITATION_AUDIT");
  const citationContent = (citationAudit?.content ?? null) as {
    citedKeys?: unknown[];
    entries?: Array<{ identity?: string; metadata?: string; evidence?: { status?: string } }>;
    findings?: Array<{ code?: string; message?: string }>;
  } | null;
  const similarityRecord = latestRecordByKind.get("SIMILARITY_REPORT");
  const similarityContent = (similarityRecord?.content ?? null) as IntegritySimilarityReportInput | null;

  const borrowing: ReviewIntegrityEvidenceMap["borrowing"] = (() => {
    const facts: NonNullable<ReviewIntegrityEvidenceMap["borrowing"]>["facts"] = [];
    const advisoryNotes: string[] = [];
    if (citationContent && Array.isArray(citationContent.citedKeys)) {
      facts.push({ label: "cited_keys", value: String(citationContent.citedKeys.length), tone: "neutral" });
    }
    if (reviewSimMeta?.provider) {
      facts.push({
        label: "external_similarity_report",
        value: `sim:${reviewSimMeta.provider}:${reviewSimMeta.similarityPercent ?? ""}:${reviewSimMeta.provenance ?? "MENTOR_UPLOADED"}`,
        tone: "info",
      });
    } else if (similarityContent && reviewScopeMode === "FULL") {
      facts.push({
        label: "external_similarity_report",
        value: `sim:${similarityContent.toolName}:${similarityContent.similarityPercent ?? ""}:${similarityContent.provenance}`,
        tone: similarityContent.provenance === "HUMAN_VERIFIED" || similarityContent.provenance === "PROVIDER_VERIFIED" ? "info" : "attention",
      });
    }
    if (latestAiPreReview?.citationIssues?.length) {
      facts.push({
        label: "ai_citation_notes",
        value: String(latestAiPreReview.citationIssues.length),
        tone: "info",
      });
      advisoryNotes.push(...latestAiPreReview.citationIssues.slice(0, 2));
    }
    const meta = toolMetaFor("borrowing");
    return facts.length > 0 || (meta.findings && meta.findings.length > 0)
      ? { access: "AVAILABLE", facts, ...(advisoryNotes.length ? { advisoryNotes } : {}), ...meta }
      : { access: "EMPTY", facts: [], ...meta };
  })();

  const sources: ReviewIntegrityEvidenceMap["sources"] = (() => {
    const facts: NonNullable<ReviewIntegrityEvidenceMap["sources"]>["facts"] = [];
    if (citationContent && Array.isArray(citationContent.entries)) {
      const total = citationContent.entries.length;
      const verified = citationContent.entries.filter(e => e.metadata === "VERIFIED").length;
      const needsReview = citationContent.entries.filter(e => e.metadata === "NEEDS_REVIEW").length;
      const retracted = citationContent.entries.filter(e => e.evidence?.status === "RETRACTED").length;
      const corrected = citationContent.entries.filter(e => e.evidence?.status === "CORRECTED").length;
      const undefinedCount = (citationContent.findings ?? []).filter(f => f.code === "UNDEFINED_CITATION").length;
      const duplicateCount = (citationContent.findings ?? []).filter(f => f.code === "DUPLICATE_IDENTIFIER").length;
      const screeningWarnCount = (citationContent.findings ?? []).filter(f => f.code?.startsWith("SCREENING_")).length;
      facts.push({ label: "citation_entries", value: String(total), tone: "neutral" });
      facts.push({ label: "citation_metadata_verified", value: `${verified}/${total}`, tone: "info" });
      if (needsReview > 0) {
        facts.push({ label: "citation_metadata_review", value: String(needsReview), tone: "attention" });
      }
      if (retracted > 0) {
        facts.push({ label: "citation_retracted_notice", value: String(retracted), tone: "attention" });
      }
      if (corrected > 0) {
        facts.push({ label: "citation_corrected_notice", value: String(corrected), tone: "info" });
      }
      if (undefinedCount > 0) {
        facts.push({ label: "citation_undefined_keys", value: String(undefinedCount), tone: "attention" });
      }
      if (duplicateCount > 0) {
        facts.push({ label: "citation_duplicate_keys", value: String(duplicateCount), tone: "attention" });
      }
      if (screeningWarnCount > 0) {
        facts.push({ label: "screening_traceability_notes", value: String(screeningWarnCount), tone: "attention" });
      }
    } else if (reviewCitationMeta?.sources && reviewCitationMeta.sources.length > 0) {
      const total = reviewCitationMeta.sources.length;
      const verified = reviewCitationMeta.sources.filter(s => s.verificationStatus === "VERIFIED").length;
      const retracted = reviewCitationMeta.sources.filter(s => s.verificationStatus === "RETRACTED").length;
      const mismatch = reviewCitationMeta.sources.filter(s => s.verificationStatus === "MISMATCH").length;
      facts.push({ label: "citation_entries", value: String(total), tone: "neutral" });
      facts.push({ label: "citation_metadata_verified", value: `${verified}/${total}`, tone: "info" });
      if (mismatch > 0) facts.push({ label: "citation_metadata_review", value: String(mismatch), tone: "attention" });
      if (retracted > 0) facts.push({ label: "citation_retracted_notice", value: String(retracted), tone: "attention" });
    }
    const meta = toolMetaFor("sources");
    return facts.length > 0 || (meta.findings && meta.findings.length > 0)
      ? { access: "AVAILABLE", facts, ...meta }
      : { access: "EMPTY", facts: [], ...meta };
  })();

  // 3. Data integrity (scoped to assigned submission metadata, Research Outputs & revision-pinned AI advisory)
  const data: ReviewIntegrityEvidenceMap["data"] = (() => {
    const facts: NonNullable<ReviewIntegrityEvidenceMap["data"]>["facts"] = [];
    facts.push({
      label: "assigned_artifact",
      value: `v${revision.revisionNumber} (${revision.contentType})`,
      tone: "neutral",
    });
    if (submission.methodology?.trim()) {
      facts.push({ label: "methodology_declared", value: "YES", tone: "info" });
    }
    if (activeOutputs.length > 0) {
      const withProvenance = activeOutputs.filter(ev => {
        const m = (ev.metadata ?? {}) as Record<string, unknown>;
        return Boolean(m.immutableRef || m.doi || ev.checksumSha256);
      }).length;
      facts.push({
        label: "research_outputs_registered",
        value: `outputs:${activeOutputs.length}:${withProvenance}`,
        tone: withProvenance < activeOutputs.length ? "attention" : "info",
      });
    }
    const unsupportedCount = Array.isArray(latestAiPreReview?.unsupportedClaims)
      ? latestAiPreReview.unsupportedClaims.length
      : 0;
    if (unsupportedCount > 0) {
      facts.push({ label: "ai_unsupported_claims", value: String(unsupportedCount), tone: "info" });
    }
    return { access: "AVAILABLE", facts, ...toolMetaFor("data") };
  })();

  // 5. Conflicts of interest (aggregate count only; never leak user identities)
  const conflicts: ReviewIntegrityEvidenceMap["conflicts"] = {
    access: "AVAILABLE",
    facts: [
      { label: "declared_conflicts_count", value: String(declaredConflictCount), tone: "neutral" },
      { label: "reviewer_coi_separate", value: "SEPARATE", tone: "info" },
    ],
    ...toolMetaFor("conflicts"),
  };

  // 6. AI-use disclosure (pinned snapshot AI_DECLARATION record)
  const aiRecord = latestRecordByKind.get("AI_DECLARATION");
  const aiContent = (aiRecord?.content ?? null) as {
    disclosure?: string;
    venuePolicy?: string;
    externalUsage?: Array<{ tool?: string; category?: string }>;
  } | null;
  const ai_disclosure: ReviewIntegrityEvidenceMap["ai_disclosure"] = (() => {
    const meta = toolMetaFor("ai_disclosure");
    if (!aiContent) return { access: meta.findings?.length ? "AVAILABLE" : "EMPTY", facts: [], ...meta };
    const facts: NonNullable<ReviewIntegrityEvidenceMap["ai_disclosure"]>["facts"] = [
      { label: "ai_declaration_version", value: `v${aiRecord!.version}`, tone: "info" },
    ];
    if (Array.isArray(aiContent.externalUsage)) {
      facts.push({ label: "ai_tools_declared", value: String(aiContent.externalUsage.length), tone: "neutral" });
    }
    if (aiContent.disclosure?.trim()) {
      facts.push({ label: "ai_disclosure_summary", value: aiContent.disclosure.trim().slice(0, 180), tone: "neutral" });
    }
    return { access: "AVAILABLE", facts, ...meta };
  })();

  // 7 & 8. Ethics & Confidentiality (pinned snapshot ETHICS_DECLARATION + RIGHTS_DECLARATION)
  const ethicsRecord = latestRecordByKind.get("ETHICS_DECLARATION");
  const ethicsContent = (ethicsRecord?.content ?? null) as IntegrityEthicsDeclarationInput | null;
  const rightsRecord = latestRecordByKind.get("RIGHTS_DECLARATION");
  const rightsContent = (rightsRecord?.content ?? null) as {
    basis?: string;
    restrictions?: string;
    thirdPartyContent?: string;
    unresolvedQuestions?: string;
  } | null;

  const ethics: ReviewIntegrityEvidenceMap["ethics"] = (() => {
    const facts: NonNullable<ReviewIntegrityEvidenceMap["ethics"]>["facts"] = [];
    if (ethicsContent) {
      facts.push({
        label: "ethics_status",
        value: ethicsContent.status,
        tone: ethicsContent.status === "PENDING" ? "attention" : "info",
      });
      if (ethicsContent.committeeName?.trim() || ethicsContent.approvalReference?.trim()) {
        facts.push({
          label: "ethics_approval_ref",
          value: [ethicsContent.committeeName, ethicsContent.approvalReference].filter(Boolean).join(" · ").slice(0, 180),
          tone: "neutral",
        });
      }
    }
    if (rightsContent?.unresolvedQuestions?.trim()) {
      facts.push({
        label: "unresolved_questions",
        value: rightsContent.unresolvedQuestions.trim().slice(0, 180),
        tone: "attention",
      });
    }
    const meta = toolMetaFor("ethics");
    return facts.length > 0 || (meta.findings && meta.findings.length > 0)
      ? { access: "AVAILABLE", facts, ...meta }
      : { access: "EMPTY", facts: [], ...meta };
  })();

  const confidentiality: ReviewIntegrityEvidenceMap["confidentiality"] = (() => {
    const facts: NonNullable<ReviewIntegrityEvidenceMap["confidentiality"]>["facts"] = [];
    if (ethicsContent?.involvesSensitiveData) {
      facts.push({
        label: "sensitive_data_declared",
        value: ethicsContent.consentAndPrivacySummary?.trim().slice(0, 180) || "YES",
        tone: "info",
      });
    }
    if (rightsContent?.restrictions?.trim()) {
      facts.push({
        label: "sharing_restrictions",
        value: rightsContent.restrictions.trim().slice(0, 180),
        tone: "info",
      });
    }
    if (rightsContent?.thirdPartyContent?.trim()) {
      facts.push({
        label: "third_party_content",
        value: rightsContent.thirdPartyContent.trim().slice(0, 180),
        tone: "neutral",
      });
    }
    const meta = toolMetaFor("confidentiality");
    return facts.length > 0 || (meta.findings && meta.findings.length > 0)
      ? { access: "AVAILABLE", facts, ...meta }
      : { access: "EMPTY", facts: [], ...meta };
  })();

  return { authorship, borrowing, data, sources, conflicts, ai_disclosure, ethics, confidentiality };
}

type AvailabilityInput = Omit<ReviewAvailabilitySettings, "activeReviewCount">;
type OpportunityFilters = { researchField?: string; topic?: string; submissionType?: SubmissionType; methodology?: string; dateFrom?: Date; sort?: "relevance" | "newest" };
type AvailabilityRecord = { enabled?: boolean; acceptedFields?: string[]; preferredTopics?: string[]; types?: string[]; maximumActiveReviews?: number; preferredReviewWorkload?: string; note?: string; temporarilyUnavailableUntil?: string | Date; autoRecommendationEnabled?: boolean };

const normalized = (value: string) => value.trim().toLocaleLowerCase();
const normalizedSet = (values: string[]) => new Set(values.map(normalized));

function idWhere(value: string): { id?: string; legacyMongoId?: string } {
  const parsed = parseDatabaseId(value);
  if (!parsed) throw AppError.badRequest("Invalid database identifier");
  return parsed.kind === "uuid" ? { id: parsed.value } : { legacyMongoId: parsed.value };
}

function jsonRecord(value: unknown): AvailabilityRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? value as AvailabilityRecord : {};
}

function mapReviewTypes(types: string[]): SubmissionType[] {
  const allowed = new Set<SubmissionType>(["RESEARCH_PROPOSAL", "LITERATURE_REVIEW", "THESIS_DRAFT", "RESEARCH_PAPER", "SOFTWARE_RESEARCH_PROJECT"]);
  return types.filter((value): value is SubmissionType => allowed.has(value as SubmissionType));
}

async function resolveUser(input: string) {
  const user = await getPrisma().user.findFirst({ where: idWhere(input) });
  if (!user || !user.isActive) throw AppError.unauthorized();
  return user;
}

async function reviewerContext(userInput: string) {
  const { user, profile } = await assertPeerReviewer(userInput);
  const activeReviewCount = await countActiveReviewWorkload(getPrisma(), user.id);
  return { user, profile, availability: jsonRecord(profile?.reviewAvailability), activeReviewCount };
}

function availabilityDto(context: Awaited<ReturnType<typeof reviewerContext>>): ReviewAvailabilitySettings {
  const value = context.availability;
  const unavailableUntil = value.temporarilyUnavailableUntil ? new Date(value.temporarilyUnavailableUntil) : undefined;
  return {
    availableForReview: value.enabled === true,
    acceptedFields: value.acceptedFields ?? context.profile?.expertiseAreas ?? [],
    acceptedTopics: value.preferredTopics ?? [],
    acceptedSubmissionTypes: mapReviewTypes(value.types ?? []),
    maximumActiveReviews: value.maximumActiveReviews ?? 3,
    preferredReviewWorkload: value.preferredReviewWorkload,
    availabilityNote: value.note,
    temporarilyUnavailableUntil: unavailableUntil && !Number.isNaN(unavailableUntil.getTime()) ? unavailableUntil.toISOString() : undefined,
    autoRecommendationEnabled: value.autoRecommendationEnabled !== false,
    activeReviewCount: context.activeReviewCount,
  };
}


async function resolveSubmission(input: string) {
  const submission = await getPrisma().submission.findFirst({ where: idWhere(input) });
  if (!submission) throw AppError.notFound("Submission not found");
  return submission;
}

export async function loadAuthorizedReviewAssignment(assignmentInput: string, reviewerInput: string) {
  const reviewer = await resolveUser(reviewerInput);
  const prisma = getPrisma();
  const assignment = await prisma.reviewerAssignment.findFirst({ where: { ...idWhere(assignmentInput), reviewerId: reviewer.id } });
  if (!assignment) throw AppError.notFound("Review assignment not found");
  if (!["accepted", "completed"].includes(assignment.status)) throw AppError.forbidden("Accept the review request before accessing the artifact");
  await assertPeerReviewer(reviewer.id);
  const request = assignment.reviewRequestId ? await prisma.reviewRequest.findUnique({ where: { id: assignment.reviewRequestId } }) : null;
  if (assignment.reviewRequestId && (!request || !["ACCEPTED", "IN_REVIEW", "RESUBMITTED", "REVISION_REQUESTED", "COMPLETED"].includes(request.status))) {
    throw AppError.forbidden("This review request is no longer accessible");
  }
  if (request?.origin === "MENTOR_GUIDANCE") {
    await assertMentorReviewAccess(prisma, request.projectId, reviewer.id, request.submissionId, assignment.id);
  }
  const submission = await prisma.submission.findUniqueOrThrow({ where: { id: assignment.submissionId } });
  const project = await prisma.project.findUnique({ where: { id: submission.projectId }, select: { deletedAt: true, title: true, status: true, ownerId: true, externalLookupPolicy: true, aiDataPolicy: true } });
  if (!project || project.deletedAt) throw AppError.notFound("Project not found");
  if (!request && assignment.anonymousCode.startsWith("mentor-")) {
    await assertMentorReviewAccess(prisma, submission.projectId, reviewer.id, submission.id, assignment.id);
  }
  const pinnedRevisionId = request?.artifactRevisionId ?? assignment.artifactRevisionId;
  const revision = pinnedRevisionId
    ? await prisma.submissionRevision.findFirst({ where: { id: pinnedRevisionId, submissionId: assignment.submissionId } })
    : null;
  if (!revision || (request && (request.submissionId !== assignment.submissionId || request.projectId !== submission.projectId || assignment.artifactRevisionId !== request.artifactRevisionId))) {
    throw AppError.conflict("Review assignment does not match the target artifact");
  }
  return { prisma, reviewer, assignment, request, submission, project, pinnedRevisionId: revision.id, revision };
}

/**
 * Assemble strictly read-only, batched (N+1-free) prior submitted review rounds
 * from this assignment. The read-only comparison endpoint may also include
 * explicitly authorized deliveries whose round numbers restart independently.
 */
async function buildPriorSubmittedFeedback(params: {
  prisma: ReturnType<typeof getPrisma>;
  reviewerName: string;
  submissionId: string;
  pinnedRevisionId: string;
  currentRoundNumber: number;
  reviews: Awaited<ReturnType<ReturnType<typeof getPrisma>["humanReview"]["findMany"]>>;
  comparisonReviewIds?: string[];
}) {
  const { prisma, reviewerName, submissionId, pinnedRevisionId, currentRoundNumber, reviews } = params;
  const priorSubmittedRows = reviews
    .filter(item => item.status === "SUBMITTED" && item.revisionId !== pinnedRevisionId && item.roundNumber < currentRoundNumber)
    .sort((a, b) => b.roundNumber - a.roundNumber);
  if (params.comparisonReviewIds?.length) {
    const earlier = await prisma.humanReview.findMany({
      where: { id: { in: params.comparisonReviewIds }, submissionId, status: "SUBMITTED", revisionId: { not: pinnedRevisionId } },
      orderBy: { submittedAt: "desc" },
    });
    priorSubmittedRows.push(...earlier);
  }

  const priorReviewIds = priorSubmittedRows.map(item => item.id);
  const priorReviewById = new Map(priorSubmittedRows.map(item => [item.id, item]));
  const priorTemplateVersionIds = [
    ...new Set(priorSubmittedRows.flatMap(item => (item.templateVersionId ? [item.templateVersionId] : []))),
  ];

  const [priorResponses, priorItems, priorTemplateVersions, priorCriteria] = await Promise.all([
    priorReviewIds.length
      ? prisma.reviewResponse.findMany({ where: { reviewId: { in: priorReviewIds } }, orderBy: { createdAt: "asc" } })
      : Promise.resolve([]),
    priorReviewIds.length
      ? prisma.reviewRevisionItem.findMany({ where: { reviewId: { in: priorReviewIds } }, orderBy: [{ createdAt: "asc" }, { position: "asc" }] })
      : Promise.resolve([]),
    priorTemplateVersionIds.length && typeof prisma.reviewTemplateVersion?.findMany === "function"
      ? prisma.reviewTemplateVersion.findMany({
        where: { id: { in: priorTemplateVersionIds } },
        select: { id: true, versionNumber: true, reviewMode: true, guidelines: true },
      })
      : Promise.resolve([]),
    priorTemplateVersionIds.length && typeof prisma.reviewCriterion?.findMany === "function"
      ? prisma.reviewCriterion.findMany({
        where: { versionId: { in: priorTemplateVersionIds } },
        orderBy: { order: "asc" },
        select: { id: true, versionId: true, key: true, label: true, weight: true, order: true },
      })
      : Promise.resolve([]),
  ]);

  const priorItemIds = priorItems.map(item => item.id);
  const priorCriterionIds = priorCriteria.map(c => c.id);
  const [priorItemResponses, priorLevels] = await Promise.all([
    priorItemIds.length
      ? prisma.reviewRevisionResponse.findMany({
        where: { revisionItemId: { in: priorItemIds }, status: { not: "DRAFT" } },
        orderBy: { createdAt: "desc" },
      })
      : Promise.resolve([]),
    priorCriterionIds.length && typeof prisma.reviewCriterionLevel?.findMany === "function"
      ? prisma.reviewCriterionLevel.findMany({
        where: { criterionId: { in: priorCriterionIds } },
        select: { id: true, criterionId: true, label: true, score: true },
      })
      : Promise.resolve([]),
  ]);

  const referencedRevisionIds = [
    ...new Set([
      ...priorSubmittedRows.map(r => r.revisionId),
      ...priorItemResponses.map(resp => resp.submissionRevisionId),
    ]),
  ];
  const referencedRevisions = referencedRevisionIds.length
    ? await prisma.submissionRevision.findMany({
      where: { submissionId, id: { in: referencedRevisionIds } },
      orderBy: { revisionNumber: "asc" },
    })
    : [];
  const revisionNumberById = new Map(referencedRevisions.map(v => [v.id, v.revisionNumber]));

  const maxScoreByCriterionId = new Map<string, number>();
  const levelById = new Map<string, { label: string; score: number }>();
  for (const level of priorLevels) {
    levelById.set(level.id, { label: level.label, score: level.score });
    if (level.score != null) {
      const prev = maxScoreByCriterionId.get(level.criterionId);
      if (prev === undefined || level.score > prev) maxScoreByCriterionId.set(level.criterionId, level.score);
    }
  }
  const templateMetaById = new Map(priorTemplateVersions.map(tv => [tv.id, tv]));
  const criterionMetaByKey = new Map(
    priorCriteria.map(c => [
      `${c.versionId}:${c.key}`,
      { title: c.label, weight: c.weight, order: c.order, maxScore: maxScoreByCriterionId.get(c.id) ?? null },
    ]),
  );

  const priorResponsesByReviewId = new Map<string, typeof priorResponses>();
  for (const resp of priorResponses) {
    const list = priorResponsesByReviewId.get(resp.reviewId) ?? [];
    list.push(resp);
    priorResponsesByReviewId.set(resp.reviewId, list);
  }
  const itemResponsesByItemId = new Map<string, typeof priorItemResponses>();
  for (const resp of priorItemResponses) {
    const list = itemResponsesByItemId.get(resp.revisionItemId) ?? [];
    list.push(resp);
    itemResponsesByItemId.set(resp.revisionItemId, list);
  }

  const previousRevisionItems = priorItems.map(item => {
    const originReview = priorReviewById.get(item.reviewId);
    const decoded = decodeFeedbackItem(item);
    return {
      ...decoded,
      reviewId: item.reviewId,
      roundNumber: originReview?.roundNumber,
      revisionId: originReview?.revisionId,
      revisionNumber: originReview ? revisionNumberById.get(originReview.revisionId) : undefined,
      createdAt: item.createdAt.toISOString(),
      responses: (itemResponsesByItemId.get(item.id) ?? []).map(resp => ({
        submissionRevisionId: resp.submissionRevisionId,
        submissionRevisionNumber: revisionNumberById.get(resp.submissionRevisionId),
        responseText: resp.responseText,
        status: resp.status,
        createdAt: resp.createdAt.toISOString(),
      })),
    };
  });

  const itemsByReviewId = new Map<string, typeof previousRevisionItems>();
  for (const item of previousRevisionItems) {
    const list = itemsByReviewId.get(item.reviewId) ?? [];
    list.push(item);
    itemsByReviewId.set(item.reviewId, list);
  }

  const previousReviews = priorSubmittedRows.map(item => {
    const tvMeta = item.templateVersionId ? templateMetaById.get(item.templateVersionId) : undefined;
    const rawResponses = priorResponsesByReviewId.get(item.id) ?? [];
    const mappedResponses = rawResponses
      .map(r => {
        const cleanKey = r.criterionKey.replace(/^rubric:/, "");
        const cMeta = item.templateVersionId
          ? criterionMetaByKey.get(`${item.templateVersionId}:${cleanKey}`) ??
          criterionMetaByKey.get(`${item.templateVersionId}:${r.criterionKey}`)
          : undefined;
        const level = r.performanceLevelId ? levelById.get(r.performanceLevelId) : undefined;
        return {
          criterionKey: r.criterionKey,
          criterionTitle: cMeta?.title ?? undefined,
          order: cMeta?.order ?? 999,
          maxScore: cMeta?.maxScore ?? undefined,
          levelLabel: level?.label ?? undefined,
          comment: r.comment,
          evidence: r.evidence ?? undefined,
          assessment: r.assessment ?? undefined,
          performanceLevelId: r.performanceLevelId ?? undefined,
          score: r.score ?? undefined,
          notApplicable: r.notApplicable,
          scopeStatus: r.scopeStatus ?? undefined,
        };
      })
      .sort((a, b) => a.order - b.order)
      .map(({ order: _order, ...rest }) => rest);

    return {
      id: item.id,
      roundNumber: item.roundNumber,
      revisionId: item.revisionId,
      revisionNumber: revisionNumberById.get(item.revisionId),
      reviewerName,
      templateVersionId: item.templateVersionId ?? undefined,
      templateVersionNumber: tvMeta?.versionNumber,
      reviewMode: tvMeta?.reviewMode,
      guidelines: tvMeta?.guidelines ?? undefined,
      keyStrengths: item.keyStrengths ?? undefined,
      keyConcerns: item.keyConcerns ?? undefined,
      overallComment: item.overallComment ?? undefined,
      overallAssessment: item.overallAssessment ?? undefined,
      recommendation: item.recommendation ?? undefined,
      weightedScore: item.weightedScore ?? undefined,
      integrityChecks: (item.integrityChecks && typeof item.integrityChecks === "object" && !Array.isArray(item.integrityChecks)
        ? item.integrityChecks
        : undefined) as AcademicReviewInput["integrityChecks"] | undefined,
      responses: mappedResponses,
      revisionItems: itemsByReviewId.get(item.id) ?? [],
      submittedAt: item.submittedAt?.toISOString(),
    };
  });

  return { previousReviews, previousRevisionItems };
}

export const reviewService = {
  async getAvailability(userId: string) { return availabilityDto(await reviewerContext(userId)); },

  async listMyReviews(userIdInput: string) {
    const user = await resolveUser(userIdInput);
    const prisma = getPrisma();
    const assignments = await visibleMentorReviewAssignments(prisma, await prisma.reviewerAssignment.findMany({ where: { reviewerId: user.id, status: { not: "cancelled" } }, orderBy: { updatedAt: "desc" } }));
    const submissionIds = assignments.map((row) => row.submissionId);
    const [submissions, reviews] = await Promise.all([
      prisma.submission.findMany({ where: { id: { in: submissionIds } } }),
      prisma.humanReview.findMany({ where: { assignmentId: { in: assignments.map((row) => row.id) } }, orderBy: { roundNumber: "desc" } }),
    ]);
    const submissionMap = new Map(submissions.map((row) => [row.id, row]));
    const reviewMap = new Map<string, (typeof reviews)[number]>();
    for (const review of reviews) if (!reviewMap.has(review.assignmentId)) reviewMap.set(review.assignmentId, review);
    return assignments.map((assignment) => ({ ...assignment, id: publicDatabaseId(assignment), submissionId: submissionMap.get(assignment.submissionId) ? submissionDto(submissionMap.get(assignment.submissionId)!) : assignment.submissionId, review: reviewMap.get(assignment.id) }));
  },

  async updateAvailability(userIdInput: string, input: AvailabilityInput) {
    const context = await reviewerContext(userIdInput);
    const reviewAvailability = { enabled: input.availableForReview, acceptedFields: input.acceptedFields, preferredTopics: input.acceptedTopics, types: input.acceptedSubmissionTypes, maximumActiveReviews: input.maximumActiveReviews, preferredReviewWorkload: input.preferredReviewWorkload, note: input.availabilityNote, temporarilyUnavailableUntil: input.temporarilyUnavailableUntil ?? null, autoRecommendationEnabled: input.autoRecommendationEnabled, updatedAt: new Date().toISOString() };
    const profile = await getPrisma().academicProfile.upsert({ where: { userId: context.user.id }, create: { userId: context.user.id, reviewAvailability }, update: { reviewAvailability } });
    await auditService.log("review.availability.updated", { userId: context.user.id, targetTableName: "academic_profiles", targetRecordId: profile.id, details: { availableForReview: input.availableForReview, maximumActiveReviews: input.maximumActiveReviews } });
    return availabilityDto(await reviewerContext(context.user.id));
  },

  async listOpportunities(userIdInput: string, filters: OpportunityFilters) {
    const context = await reviewerContext(userIdInput);
    const settings = availabilityDto(context);
    if (!settings.availableForReview) return { availability: settings, opportunities: [] };
    const prisma = getPrisma();
    const [authored, declared, assignments, conflicts, ownedProjects, memberships] = await Promise.all([
      prisma.submissionAuthor.findMany({ where: { userId: context.user.id }, select: { submissionId: true } }),
      prisma.submissionDeclaredConflict.findMany({ where: { userId: context.user.id }, select: { submissionId: true } }),
      prisma.reviewerAssignment.findMany({ where: { reviewerId: context.user.id }, select: { submissionId: true } }),
      prisma.reviewConflict.findMany({ where: { reviewerId: context.user.id, status: { in: ["DECLARED", "SYSTEM_DETECTED", "BLOCKED"] } }, select: { submissionId: true } }),
      prisma.project.findMany({ where: { ownerId: context.user.id }, select: { id: true } }),
      prisma.projectMember.findMany({ where: { userId: context.user.id, status: "ACTIVE" }, select: { projectId: true } }),
    ]);
    const blockedSubmissions = [...authored, ...declared, ...assignments, ...conflicts].map((row) => row.submissionId);
    const blockedProjects = [...ownedProjects.map((row) => row.id), ...memberships.map((row) => row.projectId)];
    const submissions = await prisma.submission.findMany({ where: { openForReview: true, status: { in: ["submitted", "ready_for_review", "revised"] }, id: { notIn: blockedSubmissions }, projectId: { notIn: blockedProjects }, ...(filters.researchField ? { researchField: { contains: filters.researchField, mode: "insensitive" } } : {}), ...(filters.topic ? { keywords: { has: filters.topic } } : {}), ...(filters.submissionType ? { submissionType: filters.submissionType } : settings.acceptedSubmissionTypes.length ? { submissionType: { in: settings.acceptedSubmissionTypes } } : {}), ...(filters.methodology ? { methodology: { contains: filters.methodology, mode: "insensitive" } } : {}), ...(filters.dateFrom ? { createdAt: { gte: filters.dateFrom } } : {}) }, orderBy: { createdAt: "desc" }, take: 200 });
    const fields = normalizedSet(settings.acceptedFields), topics = normalizedSet(settings.acceptedTopics), expertise = normalizedSet(context.profile?.expertiseAreas ?? []), interests = normalizedSet(context.user.researchInterests);
    const opportunities = submissions.map((submission) => {
      const reasons: string[] = []; let score = 0;
      if (submission.researchField && (fields.has(normalized(submission.researchField)) || expertise.has(normalized(submission.researchField)))) { score += 45; reasons.push("Research field matches your expertise"); }
      const matchingKeywords = submission.keywords.filter((keyword) => topics.has(normalized(keyword)) || interests.has(normalized(keyword)) || expertise.has(normalized(keyword)));
      if (matchingKeywords.length) { score += Math.min(40, matchingKeywords.length * 10); reasons.push(`Topic match: ${matchingKeywords.slice(0, 3).join(", ")}`); }
      if (settings.acceptedSubmissionTypes.includes(submission.submissionType as SubmissionType)) { score += 15; reasons.push("Accepted submission type"); }
      return { id: publicDatabaseId(submission), title: submission.title, abstract: submission.abstractText, submissionType: submission.submissionType, researchField: submission.researchField, researchGoal: submission.researchGoal, claimedResearchGap: submission.claimedResearchGap, methodology: submission.methodology, keywords: submission.keywords, status: submission.status.toUpperCase(), currentRevisionNumber: submission.currentRevisionNumber, expectedWorkload: submission.expectedReviewWorkload, matchReasons: reasons, matchScore: score, submittedAt: submission.createdAt, authorVisibility: "SUMMARY_ONLY" as const };
    });
    opportunities.sort(filters.sort === "newest" ? (a, b) => b.submittedAt.getTime() - a.submittedAt.getTime() : (a, b) => b.matchScore - a.matchScore || b.submittedAt.getTime() - a.submittedAt.getTime());
    return { availability: settings, opportunities };
  },

  async acceptOpportunity(_submissionInput: string, _reviewerInput: string) {
    throw AppError.forbidden("Formal review requires a project request and Lecturer acceptance; self-assignment is disabled");
  },

  async declareConflict(submissionInput: string, reviewerInput: string, reason: string) {
    const context = await reviewerContext(reviewerInput); const submission = await resolveSubmission(submissionInput);
    const conflict = await getPrisma().reviewConflict.upsert({ where: { submissionId_reviewerId: { submissionId: submission.id, reviewerId: context.user.id } }, create: { submissionId: submission.id, reviewerId: context.user.id, status: "DECLARED", reason, detectedBy: "REVIEWER" }, update: { status: "DECLARED", reason, detectedBy: "REVIEWER", resolvedById: null, resolvedAt: null } });
    await auditService.log("review.conflict.declared", { userId: context.user.id, targetTableName: "review_conflicts", targetRecordId: conflict.id, details: { submissionId: submission.id } }); return conflict;
  },

  async saveReview(assignmentInput: string, reviewerInput: string, input: AcademicReviewInput, submit: boolean) {
    const { user: reviewer } = await assertPeerReviewer(reviewerInput); const prisma = getPrisma();
    const assignment = await prisma.reviewerAssignment.findFirst({ where: { ...idWhere(assignmentInput), reviewerId: reviewer.id } });
    if (!assignment) throw AppError.notFound("Review assignment not found");
    if (!assignment.reviewRequestId && assignment.anonymousCode.startsWith("mentor-")) throw AppError.conflict("Open the canonical mentor review workspace before saving feedback");
    const requestHash = createHash("sha256").update(JSON.stringify(input)).digest("hex");
    if (submit && input.clientKey) {
      const prior = await prisma.humanReview.findFirst({ where: { assignmentId: assignment.id, clientKey: input.clientKey, status: "SUBMITTED" } });
      if (prior) {
        if (prior.submissionHash !== requestHash) throw AppError.conflict("This submission key was already used for different feedback");
        if (assignment.reviewRequestId) { const linked = await prisma.reviewRequest.findUniqueOrThrow({ where: { id: assignment.reviewRequestId } }); if (linked.origin === "MENTOR_GUIDANCE") await assertMentorReviewAccess(prisma, linked.projectId, reviewer.id, linked.submissionId, assignment.id); }
        return { review: prior, responses: await prisma.reviewResponse.findMany({ where: { reviewId: prior.id } }), requiredRevisions: await prisma.reviewRevisionItem.findMany({ where: { reviewId: prior.id } }) };
      }
    }
    if (assignment.status !== "accepted") throw AppError.conflict("Only accepted assignments can be reviewed");
    const submission = await prisma.submission.findUnique({ where: { id: assignment.submissionId } });
    if (!submission?.currentRevisionId) throw AppError.conflict("Submission has no reviewable revision");
    const request = assignment.reviewRequestId ? await prisma.reviewRequest.findUnique({ where: { id: assignment.reviewRequestId } }) : null;
    if (assignment.reviewRequestId && (!request || !["ACCEPTED", "IN_REVIEW", "RESUBMITTED", "REVISION_REQUESTED", "COMPLETED"].includes(request.status))) throw AppError.forbidden("This review request is no longer accessible");
    const isMentor = request?.origin === "MENTOR_GUIDANCE";
    const revisionId = request?.artifactRevisionId ?? assignment.artifactRevisionId;
    if (!revisionId) throw AppError.conflict("This assignment has no pinned revision");
    const reviewScope = isMentor ? await prisma.submissionRevision.findFirst({
      where: { id: revisionId, submissionId: submission.id },
      select: { reviewScope: true },
    }) : null;
    const excerptAssessment = isMentor && !request.formalReviewRequired && mentorReviewScopeView(reviewScope?.reviewScope).mode === "EXCERPT";
    const version = request?.templateVersionId ? await prisma.reviewTemplateVersion.findUnique({ where: { id: request.templateVersionId } }) : null;
    if (request && !version && (!isMentor || request.formalReviewRequired || request.templateVersionId)) throw AppError.conflict("This review has no pinned template version");
    if (input.expectedTemplateVersionId !== undefined && input.expectedTemplateVersionId !== (version?.id ?? null)) throw AppError.conflict("The assigned template changed; refresh the workspace");
    if (isMentor && (!input.expectedRevisionId || !input.expectedRoundNumber)) throw AppError.badRequest("Mentor feedback must identify the assigned manuscript revision and review round");
    const isMentorFeedbackOnly = Boolean(input.feedbackOnly || input.commentOnly || (isMentor && !version));
    if (isMentorFeedbackOnly && (!isMentor || request?.formalReviewRequired)) throw AppError.badRequest("This request requires the assigned academic review");
    if (!isMentor && (input.mentorOutcome || input.mentorAction || input.feedbackIntegrityChecks || input.overallAssessment === "COMPLETE" || input.requiredRevisions?.some(item => item.requiresAction != null))) throw AppError.badRequest("This outcome is available for assigned mentor guidance only");
    if (input.revisionSeverity && (!isMentor || input.mentorOutcome !== "REQUEST_RESUBMISSION")) {
      throw AppError.badRequest("Overall revision severity only applies when requesting resubmission");
    }
    if (input.mentorOutcome) {
      if (input.overallAssessment || input.mentorAction || input.commentOnly) throw AppError.badRequest("Send a single review outcome");
      if (isMentorFeedbackOnly && input.mentorOutcome === "INTERNAL_APPROVAL") throw AppError.badRequest("Select an assessment template and complete the applicable checks before approving");
      const revisionSeverity = input.revisionSeverity ?? "MINOR_REVISION";
      if (isMentorFeedbackOnly) {
        const action = input.mentorOutcome === "REQUEST_RESUBMISSION" ? "RESUBMIT" : input.requiredRevisions?.some(feedbackRequiresAction) ? "SELF_REVISE" : "CONTINUE";
        input = { ...input, mentorAction: action, overallAssessment: action === "RESUBMIT" ? revisionSeverity : undefined };
      } else {
        const assessment = input.mentorOutcome === "INTERNAL_APPROVAL" ? "STRONG" : input.mentorOutcome === "SEND_FEEDBACK" ? "COMPLETE" : revisionSeverity;
        input = { ...input, overallAssessment: assessment };
      }
    }
    if (submit && !isMentorFeedbackOnly && input.mentorAction) throw AppError.badRequest("Choose an academic assessment instead of a feedback action");
    if (submit && input.requiredRevisions?.some(item => !isFeedbackItemComplete(item))) throw AppError.badRequest("Write at least 3 characters for each feedback item");
    const legacyResubmit = ["MINOR_REVISION", "MAJOR_REVISION", "NOT_READY"].includes(input.overallAssessment ?? "");
    const feedbackAction = isMentorFeedbackOnly ? input.mentorAction ?? (legacyResubmit ? "RESUBMIT" : "CONTINUE") : undefined;
    const isFeedbackResubmit = feedbackAction === "RESUBMIT";
    if (submit && isMentorFeedbackOnly && !isFeedbackResubmit && input.requiredRevisions?.some(item => item.priority === "MAJOR")) {
      throw AppError.badRequest("Major revision items require requesting a resubmission instead of continuing without revision");
    }
    if (submit && isMentorFeedbackOnly && input.overallAssessment && !(isFeedbackResubmit && legacyResubmit)) {
      throw AppError.badRequest("Choose a feedback action without an academic assessment");
    }
    if (submit && !input.feedbackOnly && input.commentOnly && (input.overallAssessment || input.requiredRevisions?.length)) {
      throw AppError.badRequest("Comments do not include readiness approval or required changes; choose the corresponding outcome");
    }
    const keepMentorResubmitRubric = Boolean(
      isMentorFeedbackOnly &&
      isFeedbackResubmit &&
      version &&
      input.responses.some(response => response.comment?.trim() || response.assessment || response.performanceLevelId || response.notApplicable || response.scopeStatus),
    );
    for (const response of input.responses) {
      if (!response.scopeStatus) continue;
      if (!excerptAssessment) throw AppError.badRequest("Criterion scope status is only available for mentor excerpt assessments");
      if (response.notApplicable || response.assessment || response.performanceLevelId) {
        throw AppError.badRequest("A criterion marked outside the review scope or lacking evidence cannot have a rating");
      }
    }
    const feedbackIntegrityChecks = sanitizeIntegrityChecks(input.feedbackIntegrityChecks);
    validateScientificIntegrity({ ...input, overallAssessment: undefined, integrityChecks: feedbackIntegrityChecks }, [], request?.origin, submit && isMentorFeedbackOnly, true);
    const cleanedIntegrityChecks = submit && isMentorFeedbackOnly && !keepMentorResubmitRubric ? feedbackIntegrityChecks : sanitizeIntegrityChecks(
      submit && isMentor ? { ...feedbackIntegrityChecks, ...input.integrityChecks } : input.integrityChecks,
    );
    if (!submit || !isMentorFeedbackOnly) validateScientificIntegrity({ ...input, integrityChecks: cleanedIntegrityChecks }, version?.guidelines ?? [], request?.origin, submit, excerptAssessment,
      isMentor ? { formalReviewRequired: request?.formalReviewRequired, internalApproval: input.overallAssessment === "STRONG" } : undefined);
    if (!version && isMentor && input.responses.length > 0) throw AppError.badRequest("Select a review template before assessing criteria");
    const reviewResponses = submit && isMentorFeedbackOnly && !keepMentorResubmitRubric ? [] : input.responses.map(response => response.assessment === "NOT_APPLICABLE" ? { ...response, notApplicable: true } : response);
    const criteria = version
      ? await prisma.reviewCriterion.findMany({ where: { versionId: version.id }, orderBy: { order: "asc" } })
      : defaultReviewCriteria.map(([key, label, description], order) => ({ id: key, key, label, description, order, required: true, allowNotApplicable: false, weight: null }));
    const allowedKeys = new Set(criteria.map((criterion) => criterion.key));
    if (new Set(reviewResponses.map((response) => response.criterionKey)).size !== reviewResponses.length) throw AppError.badRequest("Each criterion can only appear once");
    if (reviewResponses.some((response) => response.notApplicable && !criteria.find((item) => item.key === response.criterionKey)?.allowNotApplicable)) throw AppError.badRequest("This criterion cannot be marked not applicable");
    if (reviewResponses.some((response) => !allowedKeys.has(response.criterionKey))) throw AppError.badRequest("Review contains an unknown criterion");
    const responsesByKey = new Map(reviewResponses.map((response) => [response.criterionKey, response]));
    const hasActionableExplanation = (response: AcademicReviewInput["responses"][number]) => Boolean(response.comment?.trim()) || (isMentor && hasLinkedReviewFeedback(input.requiredRevisions, response.criterionKey));
    const hasAssessment = (response?: AcademicReviewInput["responses"][number]) => {
      if (!response || response.notApplicable || response.scopeStatus) return false;
      if (version?.reviewMode === "RUBRIC_ASSESSMENT") return Boolean(response.performanceLevelId);
      if (version?.reviewMode === "STRUCTURED_REVIEW") return Boolean(response.assessment);
      return Boolean(response.comment?.trim());
    };
    if (submit && excerptAssessment && (!isMentorFeedbackOnly || keepMentorResubmitRubric) && !reviewResponses.some(hasAssessment)) {
      throw AppError.badRequest("Assess at least one criterion within the shared excerpt");
    }
    if (submit && !isMentorFeedbackOnly) {
      const missing = excerptAssessment ? [] : criteria.filter(criterion => {
        if (!criterion.required) return false;
        const response = responsesByKey.get(criterion.key);
        return response?.notApplicable ? !criterion.allowNotApplicable : !hasAssessment(response);
      }).map(criterion => criterion.label);
      if (missing.length) throw AppError.badRequest("Complete every required review criterion before submitting", { missing });
      const commentsMissing = reviewResponses.filter((response) => !response.notApplicable && ["MAJOR_ISSUES", "NEEDS_IMPROVEMENT"].includes(response.assessment ?? "") && !hasActionableExplanation(response));
      if (commentsMissing.length) throw AppError.badRequest("Major issues and needs-improvement assessments require a comment");
      if (!input.overallAssessment) throw AppError.badRequest("Select an overall assessment before submitting");
      if (!input.overallComment?.trim()) throw AppError.badRequest("Explain the overall assessment before submitting");
    }
    const reviews = await prisma.humanReview.findMany({ where: { assignmentId: assignment.id }, orderBy: { roundNumber: "desc" } });
    const existing = reviews.find((review) => review.status === "DRAFT");
    const roundNumber = existing?.roundNumber ?? (reviews[0]?.roundNumber ?? 0) + 1;
    if ((input.expectedRevisionId && input.expectedRevisionId !== revisionId) || (input.expectedRoundNumber && input.expectedRoundNumber !== roundNumber)) throw AppError.conflict("The assigned revision or round has changed. Refresh before saving.");
    const levels = version?.reviewMode === "RUBRIC_ASSESSMENT" ? await prisma.reviewCriterionLevel.findMany({ where: { criterionId: { in: criteria.map((item) => item.id) } } }) : [];
    const levelMap = new Map(levels.map((level) => [level.id, level]));
    for (const response of reviewResponses) if (response.performanceLevelId && levelMap.get(response.performanceLevelId)?.criterionId !== criteria.find((item) => item.key === response.criterionKey)?.id) throw AppError.badRequest("Review contains an invalid performance level");
    const levelsByCriterionId = new Map<string, number[]>();
    for (const level of levels) {
      levelsByCriterionId.set(level.criterionId, [...(levelsByCriterionId.get(level.criterionId) ?? []), level.score]);
    }
    if (
      submit &&
      reviewResponses.some(response => {
        if (response.notApplicable || !response.performanceLevelId || hasActionableExplanation(response)) return false;
        const level = levelMap.get(response.performanceLevelId);
        if (!level) return false;
        const scale = levelsByCriterionId.get(level.criterionId) ?? [];
        return isLowRubricScore(level.score, scale);
      })
    ) {
      throw AppError.badRequest("Low ratings require actionable academic comments");
    }
    const scored = reviewResponses.flatMap((response) => {
      if (response.notApplicable || !response.performanceLevelId) return [];
      const level = levelMap.get(response.performanceLevelId); const criterion = criteria.find((item) => item.key === response.criterionKey);
      return level && criterion ? [{ score: level.score, weight: criterion.weight ?? 1 }] : [];
    });
    const weightedScore = excerptAssessment ? null : weightedRubricScore(scored);
    const persistable = reviewResponses.filter((response) => response.comment?.trim() || response.assessment || response.performanceLevelId || response.notApplicable || response.scopeStatus);
    const now = new Date();
    let outcome = reviewOutcome(input.overallAssessment, input.requiredRevisions?.length ?? 0);
    let replayed = false;
    const pendingNotifications: Awaited<ReturnType<typeof createReviewNotification>>[] = [];
    const review = await prisma.$transaction(async (tx) => {
      await lockReviewerAndSubmission(tx, reviewer.id, submission.id);
      await tx.$queryRaw`SELECT id FROM projects WHERE id = ${submission.projectId}::uuid FOR UPDATE`;
      const liveProfile = await assertReviewerInTransaction(tx, reviewer.id);
      const live = await tx.reviewerAssignment.findUniqueOrThrow({ where: { id: assignment.id } });
      const liveRequest = request ? await tx.reviewRequest.findUniqueOrThrow({ where: { id: request.id } }) : null;
      if (liveRequest?.origin === "MENTOR_GUIDANCE") await assertMentorReviewAccess(tx, liveRequest.projectId, reviewer.id, liveRequest.submissionId, assignment.id);
      if (submit && input.clientKey) {
        const prior = await tx.humanReview.findFirst({ where: { assignmentId: assignment.id, clientKey: input.clientKey, status: "SUBMITTED" } });
        if (prior) { if (prior.submissionHash !== requestHash) throw AppError.conflict("This submission key was already used for different feedback"); replayed = true; return prior; }
      }
      const liveProject = await tx.project.findUniqueOrThrow({ where: { id: submission.projectId } });
      const revision = await tx.submissionRevision.findFirst({ where: { id: revisionId, submissionId: submission.id } });
      if (["ARCHIVED", "COMPLETED"].includes(liveProject.status) || Boolean(liveProject.deletedAt)) throw AppError.conflict("Archived or completed projects are read-only");
      if (!revision || live.submissionId !== submission.id || live.reviewerId !== reviewer.id
        || (liveRequest && (liveRequest.submissionId !== submission.id || liveRequest.projectId !== submission.projectId || live.artifactRevisionId !== liveRequest.artifactRevisionId))) throw AppError.conflict("Review assignment does not match the target artifact");
      if (live.status !== "accepted" || (liveRequest && !["ACCEPTED", "RESUBMITTED", "IN_REVIEW"].includes(liveRequest.status)) || (liveRequest?.artifactRevisionId ?? live.artifactRevisionId) !== revisionId) throw AppError.conflict("This round has changed or was already submitted; refresh the workspace");
      if (liveRequest?.templateVersionId !== request?.templateVersionId || liveRequest?.formalReviewRequired !== request?.formalReviewRequired) throw AppError.conflict("The assigned template or review purpose changed; refresh the workspace");
      const storedRound = await tx.humanReview.findUnique({ where: { assignmentId_roundNumber: { assignmentId: assignment.id, roundNumber } } });
      if (storedRound?.status === "SUBMITTED") throw AppError.conflict("Submitted review rounds are immutable");
      if (input.expectedDraftUpdatedAt !== undefined && (storedRound?.updatedAt.toISOString() ?? null) !== input.expectedDraftUpdatedAt) throw AppError.conflict("This review draft changed in another session; reload before saving");
      let pendingRevisionCount = 0;
      const effectiveAssessment = submit && isMentorFeedbackOnly
        ? (isFeedbackResubmit
          ? (input.overallAssessment ?? (input.requiredRevisions?.some(r => r.priority === "MAJOR" && feedbackRequiresAction(r)) ? "MAJOR_REVISION" : "MINOR_REVISION"))
          : undefined)
        : input.overallAssessment;
      const effectiveRecommendation = isMentorFeedbackOnly
        ? (isFeedbackResubmit
          ? (effectiveAssessment ?? "MINOR_REVISION")
          : feedbackAction === "SELF_REVISE"
            ? "SELF_REVISION"
            : "COMMENT_ONLY")
        : input.overallAssessment ?? null;
      const mandatoryNewRevisionCount = (input.requiredRevisions ?? []).filter(feedbackRequiresAction).length;
      if (submit) {
        const previousReviews = await tx.humanReview.findMany({ where: { assignmentId: assignment.id, status: "SUBMITTED" }, select: { id: true } });
        const previousItems = (await tx.reviewRevisionItem.findMany({ where: { reviewId: { in: previousReviews.map((item) => item.id) } } })).filter(revisionItemRequiresAction);
        pendingRevisionCount = previousItems.filter(item => item.status !== "ACCEPTED").length;
        const awaitingVerification = previousItems.filter(item => item.status === "ADDRESSED").length;
        if (awaitingVerification) throw AppError.conflict("Accept or reopen every author response before submitting");
        if (feedbackAction) {
          const issue = mentorFeedbackIssue(input, feedbackAction, { unresolved: pendingRevisionCount, awaitingVerification, verified: previousItems.length - pendingRevisionCount });
          if (issue === "unresolvedPrevious") throw AppError.conflict("Resolve required changes before closing this round");
          if (issue) throw AppError.badRequest("Add feedback or an actionable revision item for the selected next step", { issue });
        }
        if (!isMentorFeedbackOnly && ["NOT_READY", "MINOR_REVISION", "MAJOR_REVISION"].includes(effectiveAssessment ?? "") && !mandatoryNewRevisionCount && !pendingRevisionCount) throw AppError.badRequest("Revision assessments require at least one actionable revision item");
        if (effectiveAssessment === "COMPLETE" && pendingRevisionCount) throw AppError.conflict("Resolve required changes before completing this review");
        if (effectiveAssessment === "STRONG" && (pendingRevisionCount || mandatoryNewRevisionCount)) throw AppError.conflict("Resolve required changes before marking this revision ready to advance");
        if (effectiveAssessment === "STRONG" && isMentor && mentorReviewScopeView(revision.reviewScope).mode === "EXCERPT") throw AppError.badRequest("Internal readiness requires reviewing the full manuscript");
      }
      for (const item of input.requiredRevisions ?? []) {
        if (item.criterionKey && !allowedKeys.has(item.criterionKey)) throw AppError.badRequest("Revision item references an unknown criterion");
        if (item.integrityCheckKey && !scientificIntegrityChecks.some(check => check.key === item.integrityCheckKey)) throw AppError.badRequest("Feedback item references an unknown integrity check");
        if (item.quotation && (!revision.contentSnapshot || !revision.contentSnapshot.includes(item.quotation))) throw AppError.badRequest("Quoted excerpt must match this exact manuscript revision; use a page/section locator for PDFs");
      }
      const selectedVersion = submit && isMentorFeedbackOnly && !keepMentorResubmitRubric ? null : version;
      const reviewData = { reviewerAcademicRole: submit ? liveProfile.academicRole : undefined, reviewerId: reviewer.id, submissionId: assignment.submissionId, revisionId, templateId: selectedVersion?.templateId ?? null, templateVersionId: selectedVersion?.id ?? null, overallComment: input.overallComment ?? null, keyStrengths: input.keyStrengths ?? null, keyConcerns: input.keyConcerns ?? null, overallAssessment: effectiveAssessment ?? null, recommendation: effectiveRecommendation, weightedScore: weightedScore ?? null, status: submit ? "SUBMITTED" : "DRAFT", submittedAt: submit ? now : null };
      // Keep the explicit comment-only or feedback-first choice in the existing recommendation field,
      // including drafts, without treating it as a readiness assessment.
      const metadata = { recommendation: effectiveRecommendation ?? null, integrityChecks: cleanedIntegrityChecks ?? {}, feedbackIntegrityChecks: submit ? {} : feedbackIntegrityChecks ?? {}, feedbackOnly: isMentor ? isMentorFeedbackOnly : null, mentorAction: (submit ? feedbackAction : feedbackAction ?? input.mentorAction) ?? null, ...(submit ? { clientKey: input.clientKey ?? null, submissionHash: requestHash } : {}) };
      const saved = await tx.humanReview.upsert({ where: { assignmentId_roundNumber: { assignmentId: assignment.id, roundNumber } }, create: { assignmentId: assignment.id, roundNumber, ...reviewData, ...metadata }, update: { ...reviewData, ...metadata } });
      for (const response of persistable) {
        const level = response.performanceLevelId ? levelMap.get(response.performanceLevelId) : undefined;
        const data = {
          comment: response.comment?.trim() ?? "",
          evidence: response.evidence?.trim() || null,
          assessment: response.assessment ?? null,
          performanceLevelId: response.notApplicable ? null : level?.id ?? null,
          score: response.notApplicable ? null : level?.score ?? null,
          notApplicable: response.notApplicable ?? false,
          scopeStatus: response.scopeStatus ?? null,
        };
        await tx.reviewResponse.upsert({
          where: { reviewId_criterionKey: { reviewId: saved.id, criterionKey: response.criterionKey } },
          create: { reviewId: saved.id, criterionKey: response.criterionKey, ...data },
          update: data,
        });
      }
      await tx.reviewResponse.deleteMany({ where: { reviewId: saved.id, criterionKey: { notIn: persistable.map((response) => response.criterionKey) } } });
      await tx.reviewRevisionItem.deleteMany({ where: { reviewId: saved.id } });
      if (input.requiredRevisions?.length) await tx.reviewRevisionItem.createMany({
        data: input.requiredRevisions.map((item, position) => {
          const encoded = encodeFeedbackPriority(item.priority, item.criterionKey);
          const integrityCheckKey = item.integrityCheckKey && (!submit || cleanedIntegrityChecks?.[item.integrityCheckKey]) ? item.integrityCheckKey : undefined;
          return { reviewId: saved.id, position, priority: encoded.priority, description: item.description.trim(), criterionKey: encoded.criterionKey, integrityCheckKey, requiresAction: item.requiresAction, locator: item.locator, quotation: item.quotation };
        })
      });
      if (liveRequest && !submit && ["ACCEPTED", "RESUBMITTED"].includes(liveRequest.status)) await tx.reviewRequest.update({ where: { id: liveRequest.id }, data: { status: "IN_REVIEW" } });
      if (submit) {
        const blockingRevisionCount = (isMentorFeedbackOnly && !isFeedbackResubmit) || effectiveAssessment === "COMPLETE" ? 0 : mandatoryNewRevisionCount + pendingRevisionCount;
        outcome = reviewOutcome(effectiveAssessment, blockingRevisionCount);
        await tx.reviewerAssignment.update({ where: { id: assignment.id }, data: { status: outcome.assignmentStatus, decision: effectiveAssessment?.toLowerCase(), reviewText: input.overallComment ?? input.keyConcerns ?? input.requiredRevisions?.[0]?.description, completedAt: outcome.requestStatus === "COMPLETED" ? now : null } });
        if (request) await tx.reviewRequest.update({
          where: { id: request.id }, data: {
            status: outcome.requestStatus,
            completedAt: outcome.requestStatus === "COMPLETED" ? now : null,
          }
        });
        await refreshSubmissionReviewStatus(tx, submission.id);
        if (liveRequest?.origin === "MENTOR_GUIDANCE") await tx.projectActivity.upsert({
          where: { projectId_idempotencyKey: { projectId: submission.projectId, idempotencyKey: `research:review:${saved.id}` } },
          create: {
            projectId: submission.projectId, actorId: reviewer.id, type: "MENTOR_REVIEW_SUBMITTED", entityKind: "HUMAN_REVIEW", entityId: saved.id,
            sourceModule: "REVIEW", idempotencyKey: `research:review:${saved.id}`, artifactVersion: roundNumber,
            metadata: { submissionId: submission.id, revisionId, reviewId: saved.id, roundNumber, feedbackOnly: isMentorFeedbackOnly, mentorAction: feedbackAction ?? null }, createdAt: now
          }, update: {},
        });
        if (liveRequest?.origin === "MENTOR_GUIDANCE") await tx.projectTask.updateMany({ where: { projectId: submission.projectId, targetKind: "submission", targetId: submission.id, assigneeId: reviewer.id, title: { startsWith: "Cần góp ý bản thảo" }, status: { not: "DONE" } }, data: { status: "DONE", completedAt: now, completedById: reviewer.id } });
        if (liveRequest?.origin === "MENTOR_GUIDANCE" && outcome.requestStatus === "COMPLETED" && input.overallAssessment === "STRONG") {
          await tx.submission.updateMany({ where: { id: submission.id, currentRevisionId: revisionId, status: "completed" }, data: { status: "READY_TO_ADVANCE" } });
        }
        const contribution = await tx.researchContribution.findFirst({ where: { contributorId: reviewer.id, submissionId: submission.id, contributionType: "REVIEW" } });
        const evidence = `Latest submitted review ${saved.id}; revision ${revisionId}; round ${roundNumber}`;
        if (contribution) await tx.researchContribution.update({ where: { id: contribution.id }, data: { evidence, verifiedAt: now, visibility: "PRIVATE" } });
        else {
          const activity = isMentorFeedbackOnly ? "Mentor feedback" : isMentor ? "Academic assessment" : "Peer review";
          await tx.researchContribution.create({ data: { contributorId: reviewer.id, projectId: submission.projectId, submissionId: submission.id, contributionType: "REVIEW", description: `${activity} of “${submission.title}”`, evidence, provenance: "LUMIGAP_REVIEW", verificationStatus: "VERIFIED_BY_LUMIGAP", visibility: "PRIVATE", verifiedById: reviewer.id, verifiedAt: now, sourceReviewAssignmentId: assignment.id } });
        }
        if (request) for (const userId of await reviewTeamRecipients(submission.projectId, submission.id, tx)) {
          const reviewEvent = outcome.requestStatus === "REVISION_REQUESTED" ? "REVISION_REQUESTED" : "REVIEW_SUBMITTED";
          pendingNotifications.push(await createReviewNotification({
            userId,
            ...notificationText(isMentorFeedbackOnly ? "reviews.feedback_sent" : "reviews.submitted", { title: submission.title }),
            type: reviewEvent,
            targetKind: "review_request",
            targetId: request.id,
            eventKey: `REVIEW_SUBMITTED:${saved.id}:${userId}`,
            emailStatus: "PENDING",
            emailPayload: {
              event: reviewEvent,
              requestId: request.id,
              roundNumber,
            },
          }, tx));
        }
      }
      return saved;
    });
    if (submit && !replayed) {
      await auditService.log("REVIEW_SUBMITTED", { userId: reviewer.id, targetTableName: "human_reviews", targetRecordId: review.id, details: { assignmentId: assignment.id, submissionId: assignment.submissionId, roundNumber } });
      await auditService.log(outcome.requestStatus === "REVISION_REQUESTED" ? "REVISION_REQUESTED" : "REVIEW_COMPLETED", { userId: reviewer.id, targetTableName: "review_requests", targetRecordId: request?.id, details: { reviewId: review.id, roundNumber } });
      await dispatchReviewNotifications(pendingNotifications);
    } else if (!submit && !existing) await auditService.log("REVIEW_STARTED", { userId: reviewer.id, targetTableName: "human_reviews", targetRecordId: review.id, details: { assignmentId: assignment.id, roundNumber } });
    return { review, responses: await prisma.reviewResponse.findMany({ where: { reviewId: review.id }, orderBy: { createdAt: "asc" } }), requiredRevisions: (await prisma.reviewRevisionItem.findMany({ where: { reviewId: review.id }, orderBy: { position: "asc" } })).map(decodeFeedbackItem) };
  },

  async getPreviousFeedback(assignmentInput: string, reviewerInput: string) {
    const { prisma, reviewer, assignment, pinnedRevisionId, revision, request } = await loadAuthorizedReviewAssignment(assignmentInput, reviewerInput);
    const reviews = await prisma.humanReview.findMany({ where: { assignmentId: assignment.id }, orderBy: { roundNumber: "desc" } });
    const currentReview =
      reviews.find(item => item.status === "DRAFT" && item.revisionId === pinnedRevisionId) ??
      reviews.find(item => item.revisionId === pinnedRevisionId);
    const currentRoundNumber = currentReview?.roundNumber ?? (reviews[0]?.roundNumber ?? 0) + 1;
    const history = request?.origin === "MENTOR_GUIDANCE" && assignment.mentorAccessId
      ? await mentorComparisonHistory(prisma, assignment, revision.revisionNumber)
      : undefined;
    const { previousReviews } = await buildPriorSubmittedFeedback({
      prisma,
      reviewerName: reviewer.fullName,
      submissionId: assignment.submissionId,
      pinnedRevisionId,
      currentRoundNumber,
      reviews,
      comparisonReviewIds: history?.reviewIds,
    });
    return {
      assignmentId: publicDatabaseId(assignment),
      submissionId: assignment.submissionId,
      currentRoundNumber,
      currentRevisionId: pinnedRevisionId,
      rounds: previousReviews,
    };
  },

  async getReview(assignmentInput: string, reviewerInput: string) {
    const { prisma, reviewer, assignment, request, submission, project, pinnedRevisionId, revision } =
      await loadAuthorizedReviewAssignment(assignmentInput, reviewerInput);
    const reviews = await prisma.humanReview.findMany({ where: { assignmentId: assignment.id }, orderBy: { roundNumber: "desc" } });
    const review = reviews.find((item) => item.status === "DRAFT" && item.revisionId === pinnedRevisionId) ?? reviews.find((item) => item.revisionId === pinnedRevisionId);
    const versionId = review?.status === "SUBMITTED" ? review.templateVersionId : request?.templateVersionId;
    const templateVersion = versionId ? await hydrateReviewTemplateVersion(versionId) : undefined;
    const history = request?.origin === "MENTOR_GUIDANCE" && assignment.mentorAccessId
      ? await mentorComparisonHistory(prisma, assignment, revision.revisionNumber)
      : undefined;
    const oldRevisionIds = new Set(reviews.filter(item => item.status === "SUBMITTED" && item.revisionId !== pinnedRevisionId).map(item => item.revisionId));
    for (const version of history?.versions ?? []) oldRevisionIds.add(version.id);
    const previousVersions = await prisma.submissionRevision.findMany({ where: { submissionId: assignment.submissionId, id: { in: [...oldRevisionIds] } }, orderBy: { revisionNumber: "asc" } });
    const mentorGuidance = isMentorReviewAssignment(assignment, request?.origin);
    const artifact = reviewDocumentView(revision, mentorGuidance);
    const manuscriptSnapshot = !mentorGuidance && artifact.manuscriptSnapshotId ? await prisma.manuscriptSnapshot.findUnique({ where: { id: artifact.manuscriptSnapshotId }, select: { id: true, projectId: true, workspaceId: true } }) : null;
    const manuscriptSource: ManuscriptSourceVersionLink | undefined = manuscriptSnapshot ? { projectId: manuscriptSnapshot.projectId, manuscriptId: manuscriptSnapshot.workspaceId, snapshotId: manuscriptSnapshot.id } : undefined;
    const authorLinks = request?.origin === "MENTOR_GUIDANCE" ? await prisma.submissionAuthor.findMany({ where: { submissionId: submission.id }, orderBy: { position: "asc" }, select: { userId: true } }) : [];
    const authorPeople = authorLinks.length ? await prisma.user.findMany({ where: { id: { in: authorLinks.map(row => row.userId) } }, select: { id: true, fullName: true } }) : [];
    const integrityEvidence = await buildScopedIntegrityEvidence({
      prisma,
      assignment,
      request,
      submission,
      revision,
      authorCount: authorLinks.length,
    });
    const integrityTools = await getAssignmentIntegrityToolsState({
      prisma,
      assignment,
      request,
      submission,
      revision,
      project,
      integrityEvidence,
    });
    const currentRoundNumber = review?.roundNumber ?? (reviews[0]?.roundNumber ?? 0) + 1;
    const { previousReviews: previousSubmittedReviews, previousRevisionItems } = await buildPriorSubmittedFeedback({
      prisma,
      reviewerName: reviewer.fullName,
      submissionId: assignment.submissionId,
      pinnedRevisionId,
      currentRoundNumber,
      reviews,
    });
    const draftResponseRows = review ? await prisma.reviewResponse.findMany({ where: { reviewId: review.id } }) : [];
    const submittedRoundCount = reviews.filter(r => r.status === "SUBMITTED").length;
    const mandatoryProjectTemplate = !mentorGuidance && templateVersion?.templateSource === "PROJECT";
    const canChangeTemplate = Boolean(
      request &&
      !request.formalReviewRequired &&
      assignment.status === "accepted" &&
      ["ACCEPTED", "IN_REVIEW", "RESUBMITTED"].includes(request.status) &&
      !["ARCHIVED", "COMPLETED"].includes(project.status) &&
      (!mandatoryProjectTemplate || project.ownerId === reviewer.id),
    );
    return {
      projectTitle: project.title,
      assignment: { ...assignment, id: publicDatabaseId(assignment), submissionId: submissionDto(submission) },
      request: request ? { id: publicDatabaseId(request), origin: request.origin, status: request.status, message: request.message, dueAt: request.dueAt, formalReviewRequired: request.formalReviewRequired, templateVersionId: request.templateVersionId } : undefined,
      review, responses: draftResponseRows,
      requiredRevisions: review ? (await prisma.reviewRevisionItem.findMany({ where: { reviewId: review.id }, orderBy: { position: "asc" } })).map(decodeFeedbackItem) : [],
      templateVersion,
      templateSelection: {
        canChangeTemplate,
        mandatoryProjectTemplate,
        hasDraftResponses: review?.status === "DRAFT" && draftResponseRows.length > 0,
        draftResponseCount: review?.status === "DRAFT" ? draftResponseRows.length : 0,
        submittedRoundCount,
      },
      criteria: templateVersion?.criteria ?? (mentorGuidance && request ? [] : defaultReviewCriteria.map(([key, label, description], order) => ({ key, title: label, description, order, required: true, allowNotApplicable: false, levels: [] }))),
      artifactContent: artifact.contentSnapshot ?? undefined,
      artifactRevision: { id: revision.id, revisionNumber: revision.revisionNumber, contentType: artifact.contentType, reviewScope: mentorReviewScopeView(revision.reviewScope) },
      manuscriptSource,
      integrityEvidence,
      integrityTools,
      delivery: request?.origin === "MENTOR_GUIDANCE" ? { sentAt: request.createdAt.toISOString(), authors: authorLinks.map(row => authorPeople.find(person => person.id === row.userId)?.fullName).filter(Boolean) } : undefined,
      comparisonFeedbackCount: previousSubmittedReviews.length + (history?.reviewIds.length ?? 0),
      comparisonVersions: [...previousVersions, revision].map(item => {
        const { contentType, contentSnapshot } = reviewDocumentView(item, mentorGuidance);
        return { id: item.id, revisionNumber: item.revisionNumber, contentType, contentSnapshot, reviewScope: mentorReviewScopeView(item.reviewScope), checksumSha256: item.checksumSha256, sizeBytes: item.sizeBytes, sourceRevisionId: item.sourceRevisionId, responseToReview: item.responseToReview, createdAt: item.createdAt.toISOString(), hasPdf: Boolean(item.storageUri), reviews: [] };
      }),
      previousReviews: previousSubmittedReviews,
      previousRevisionItems,
      roundNumber: currentRoundNumber,
    };
  },

  async listContributions(userInput: string, viewerInput?: string) {
    const user = await resolveUser(userInput); let viewerId: string | undefined;
    if (viewerInput) viewerId = (await resolveUser(viewerInput)).id;
    const prisma = getPrisma(); const rows = await prisma.researchContribution.findMany({ where: { contributorId: user.id, ...(user.id === viewerId ? {} : { visibility: "PUBLIC" }) }, orderBy: [{ verifiedAt: "desc" }, { createdAt: "desc" }] });
    const works = await resolveFeaturedWorks(rows.flatMap(row => [
      ...(row.projectId ? [{ kind: "PROJECT" as const, source: "LUMIGAP" as const, projectId: row.projectId }] : []),
      ...(row.submissionId ? [{ kind: "RESEARCH_ARTIFACT" as const, source: "LUMIGAP" as const, submissionId: row.submissionId }] : []),
    ]), viewerId);
    const projectMap = new Map(works.filter(work => work.projectId).map(work => [work.projectId!, { id: work.projectId!, title: work.title }]));
    const submissionMap = new Map(works.filter(work => work.submissionId).map(work => [work.submissionId!, { id: work.submissionId!, title: work.title }]));
    const sources = await prisma.project.findMany({ where: { id: { in: rows.flatMap(row => row.projectId ? [row.projectId] : []) } }, select: { id: true, legacyMongoId: true, title: true } });
    const artifacts = await prisma.submission.findMany({ where: { id: { in: rows.flatMap(row => row.submissionId ? [row.submissionId] : []) } }, select: { id: true, legacyMongoId: true } });
    const projectTitles = new Map(sources.map(row => [row.id, { id: publicDatabaseId(row), title: row.title }]));
    const projects = new Map(sources.map(row => [row.id, projectMap.get(publicDatabaseId(row))]));
    const submissions = new Map(artifacts.map(row => [row.id, submissionMap.get(publicDatabaseId(row))]));
    return rows.flatMap(row => {
      const project = row.projectId ? (projects.get(row.projectId) ?? (viewerId === user.id && row.contributionType !== "REVIEW" ? projectTitles.get(row.projectId) : undefined)) : undefined;
      const submission = row.submissionId ? submissions.get(row.submissionId) : undefined;
      // A PUBLIC contribution never publishes its underlying private artifact.
      if ((row.projectId && !project) || (row.submissionId && !submission)) return [];
      return [{
        id: publicDatabaseId(row), contributorId: publicDatabaseId(user), contributionType: row.contributionType,
        provenance: row.provenance, verificationStatus: row.verificationStatus, visibility: row.visibility,
        verifiedAt: row.verifiedAt, createdAt: row.createdAt, updatedAt: row.updatedAt, projectId: project, submissionId: submission,
        ...(viewerId === user.id ? { description: row.description, evidence: row.evidence } : {}),
      }];
    });
  },
};

function submissionDto(row: { id: string; legacyMongoId: string | null; title: string; abstractText: string | null; submissionType: string | null; researchField: string | null; status: string; currentRevisionNumber: number; expectedReviewWorkload: string | null; updatedAt: Date }) {
  return { id: publicDatabaseId(row), title: row.title, abstract: row.abstractText, submissionType: row.submissionType, researchField: row.researchField, status: row.status, currentRevisionNumber: row.currentRevisionNumber, expectedReviewWorkload: row.expectedReviewWorkload, updatedAt: row.updatedAt };
}
