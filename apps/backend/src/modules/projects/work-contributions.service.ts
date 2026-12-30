import { isDeepStrictEqual } from "node:util";
import {
  contributionCategories,
  creditRoles,
  type ContributionOverview,
  type ContributionSummary,
  inferContributionCategoryFromRoles,
  type ContributionArtifactLink,
  type ContributionCategoryKey,
  type ContributionInput,
  type CreditRole,
  type ResolvedContributionArtifactRef,
  type WorkContribution,
  type WorkspacePerson,
} from "@trend/shared-types";
import type { z } from "zod";
import type { ContributionParticipant, ContributionReview, ProjectContributionHistory, ProjectContributionProposal } from "../../generated/prisma/client.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { assertActiveProjectAccount, lockProjectAccounts } from "./project-transaction.js";
import { workspaceId, expectWorkspaceVersion, assertWorkspaceLink, jsonSnapshot, workspacePeople, workspacePerson, type WorkspaceContext } from "./workspace-access.js";
import { contributionsNotify } from "./contributions-notification.js";
import { contributionEvidenceManifest, contributionEvidenceChanged } from "./contribution-evidence.js";
import type { contributionsPageSchema, contributionReviewSchema } from "./dto/project-contributions.schema.js";
import { withResearchContributions } from "./research-contribution-projection.js";
import { effectiveMentorAccess } from "./mentor-access.service.js";
import { readableReviewAssignments } from "../reviews/mentor-review-access.js";
import { contributionAcknowledgement, declarationSource, isMeaningfulResearchActivity, meaningfulActivity } from "./research-contribution.rules.js";
import { verifyGithubContributionEvidence } from "./github-contribution-evidence.js";
import { resolveOutputVersion } from "./research-output.service.js";

type WritingEvidence = NonNullable<WorkContribution["writingEvidence"]>;
function retainedWritingEvidence(entries: ProjectContributionHistory[]): WritingEvidence | undefined {
  const creation = entries.find(entry => entry.action === "CREATED")?.snapshot as { creationInput?: { writingEvidence?: WritingEvidence } } | undefined;
  return creation?.creationInput?.writingEvidence;
}
async function privateWritingDrafts(context: Pick<WorkspaceContext, "tx" | "project" | "actorId">, recordId: string | null = null) {
  const rows = await context.tx.$queryRaw<{ id: string }[]>`
    SELECT p.id FROM project_contribution_proposals p
    WHERE p.project_id = ${context.project.id}::uuid AND p.proposed_by_id <> ${context.actorId}::uuid
      AND p.status = 'DRAFT' AND (${recordId}::uuid IS NULL OR p.id = ${recordId}::uuid)
      AND EXISTS (SELECT 1 FROM project_contribution_history h WHERE h.proposal_id = p.id AND h.action = 'CREATED'
        AND h.snapshot->'creationInput'->'writingEvidence'->>'reportId' IS NOT NULL)
      AND NOT EXISTS (SELECT 1 FROM project_contribution_history h WHERE h.proposal_id = p.id AND h.action = 'SUBMITTED')`;
  return rows.map(row => row.id);
}

function deduplicateEvidenceRefs(refs: ContributionArtifactLink[]): ContributionArtifactLink[] {
  const seen = new Set<string>();
  const out: ContributionArtifactLink[] = [];
  for (const ref of refs) {
    const key = `${ref.kind}:${ref.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(ref);
  }
  return out;
}

export async function resolveContributionArtifactRefs(
  context: WorkspaceContext,
  refs: ContributionArtifactLink[],
  includeLabels = true,
): Promise<ResolvedContributionArtifactRef[]> {
  const results: ResolvedContributionArtifactRef[] = [];
  for (const link of refs) {
    let available = false;
    let label: string | null = null;
    try {
      if (link.kind === "TASK") {
        available = Boolean(
          await context.tx.projectTask.findFirst({
            where: { id: link.id, projectId: context.project.id, deletedAt: null },
            select: { id: true },
          }),
        );
      } else {
        await assertContributionLink(context, link);
        available = true;
      }
      // Resolve names only after the existing source authorization succeeded.
      if (available && includeLabels) {
        if (link.kind === "RESEARCH_OUTPUT_VERSION") {
          const { item, version } = await resolveOutputVersion(context, link.id);
          label = `${item.title} · ${version.versionLabel}`;
        } else if (link.kind === "TASK") label = (await context.tx.projectTask.findUnique({ where: { id: link.id }, select: { title: true } }))?.title ?? null;
        else if (link.kind === "PAPER") label = (await context.tx.paper.findUnique({ where: { id: link.id }, select: { title: true } }))?.title ?? null;
        else if (link.kind === "MANUSCRIPT") label = (await context.tx.draftWorkspace.findUnique({ where: { id: link.id }, select: { name: true } }))?.name ?? null;
        else if (link.kind === "MANUSCRIPT_SNAPSHOT") { const snapshot = await context.tx.manuscriptSnapshot.findUnique({ where: { id: link.id }, select: { label: true, sourceVersion: true } }); label = snapshot ? `${snapshot.label} · v${snapshot.sourceVersion}` : null; }
        else if (link.kind === "SUBMISSION") label = (await context.tx.submission.findUnique({ where: { id: link.id }, select: { title: true } }))?.title ?? null;
        else if (link.kind === "SUBMISSION_REVISION") { const revision = await context.tx.submissionRevision.findUnique({ where: { id: link.id }, select: { revisionNumber: true } }); label = revision ? `v${revision.revisionNumber}` : null; }
        else if (link.kind === "HUMAN_REVIEW") {
          const review = await context.tx.humanReview.findUnique({
            where: { id: link.id },
            select: { overallComment: true, keyConcerns: true, roundNumber: true, submissionId: true, revisionId: true },
          });
          if (review) {
            const snippet = (review.overallComment || review.keyConcerns || "").replace(/\s+/g, " ").trim();
            if (snippet) {
              label = snippet.length > 90 ? `${snippet.slice(0, 87).trimEnd()}…` : snippet;
            } else {
              const [sub, rev] = await Promise.all([
                context.tx.submission.findUnique({ where: { id: review.submissionId }, select: { title: true } }),
                context.tx.submissionRevision.findUnique({ where: { id: review.revisionId }, select: { revisionNumber: true } }),
              ]);
              label = [sub?.title, rev ? `v${rev.revisionNumber}` : `Round ${review.roundNumber}`].filter(Boolean).join(" · ") || null;
            }
          }
        } else if (link.kind === "MENTOR_FEEDBACK") {
          const feedback = await context.tx.mentorFeedback.findUnique({ where: { id: link.id }, select: { body: true } });
          const rawText = feedback?.body ?? (await context.tx.projectDiscussion.findUnique({ where: { id: link.id }, select: { title: true, body: true } }).then(d => d?.title?.trim() || d?.body || "")) ?? "";
          const snippet = rawText.replace(/\s+/g, " ").trim();
          label = snippet ? (snippet.length > 90 ? `${snippet.slice(0, 87).trimEnd()}…` : snippet) : null;
        }
      }
    } catch {
      available = false;
    }
    results.push({
      kind: link.kind,
      id: link.id,
      available,
      label: available ? label : "Artifact unavailable or removed from project",
    });
  }
  return results;
}

export async function assertContributionLink(context: WorkspaceContext, link: ContributionArtifactLink) {
  const { tx, project } = context;
  if (link.kind === "RESEARCH_OUTPUT_VERSION") {
    await resolveOutputVersion(context, link.id);
    return;
  }
  if (link.kind === "PROJECT_ACTIVITY") {
    if (!context.role) throw AppError.notFound("Activity evidence unavailable");
    const activity = await tx.projectActivity.findFirst({ where: { id: link.id, projectId: project.id, actorId: { not: null }, type: { in: Object.values(meaningfulActivity).flat() } } });
    if (!activity || !isMeaningfulResearchActivity(activity)) throw AppError.notFound("Activity evidence unavailable");
    return;
  }
  if (link.kind === "MENTOR_FEEDBACK") {
    const feedback = await tx.mentorFeedback.findFirst({ where: { id: link.id, projectId: project.id } });
    const discussion = !feedback ? await tx.projectDiscussion.findFirst({ where: { id: link.id, projectId: project.id, mentorRelationshipId: { not: null } } }) : null;
    if ((!feedback && !discussion) || (!context.role && (feedback?.authorId ?? discussion?.authorId) !== context.actorId)) throw AppError.notFound("Feedback evidence unavailable");
    return;
  }
  if (!context.role) {
    if (!["SUBMISSION", "SUBMISSION_REVISION", "HUMAN_REVIEW"].includes(link.kind)) throw AppError.forbidden("Only shared review evidence can be linked by a mentor");
    const revision = link.kind === "SUBMISSION_REVISION" ? await tx.submissionRevision.findUnique({ where: { id: link.id } }) : null;
    const review = link.kind === "HUMAN_REVIEW" ? await tx.humanReview.findFirst({ where: { id: link.id, reviewerId: context.actorId, status: "SUBMITTED" } }) : null;
    const submissionId = link.kind === "SUBMISSION" ? link.id : revision?.submissionId ?? review?.submissionId;
    if (!submissionId || !await tx.submission.count({ where: { id: submissionId, projectId: project.id } })) throw AppError.notFound("Shared evidence unavailable");
    const policies = await tx.mentorAccess.findMany({ where: { projectId: project.id, mentorUserId: context.actorId, permissions: { has: "SUBMISSIONS_VIEW" } } });
    const assignments = await readableReviewAssignments(tx,submissionId,context.actorId);
    let allowed = assignments.some(assignment => link.kind === "SUBMISSION" || link.kind === "SUBMISSION_REVISION" && assignment.artifactRevisionId === link.id || link.kind === "HUMAN_REVIEW" && assignment.artifactRevisionId === review?.revisionId);
    for (const policy of policies) if (await effectiveMentorAccess(tx, policy) && await tx.mentorResourceShare.count({ where: { projectId: project.id, accessId: policy.id, kind: "SUBMISSION", resourceId: submissionId, revokedAt: null } })) allowed = true;
    if (!allowed) throw AppError.notFound("Shared evidence unavailable");
    return;
  }
  const valid = link.kind === "SYNTHESIS" ? await tx.projectWorkspaceRevision.count({where:{id:link.id,projectId:project.id,entityKind:"SYNTHESIS"}})
    : link.kind === "RESEARCH_DECISION" ? await tx.projectDecision.count({where:{id:link.id,projectId:project.id}})
    : link.kind === "SUBMISSION" ? await tx.submission.count({ where: { id: link.id, projectId: project.id } })
    : link.kind === "SUBMISSION_REVISION" ? (await tx.$queryRaw<{ id: string }[]>`SELECT r.id FROM submission_revisions r JOIN submissions s ON s.id=r.submission_id WHERE r.id=${link.id}::uuid AND s.project_id=${project.id}::uuid`).length
    : link.kind === "HUMAN_REVIEW" ? (await tx.$queryRaw<{ id: string }[]>`SELECT r.id FROM human_reviews r JOIN submissions s ON s.id=r.submission_id WHERE r.id=${link.id}::uuid AND s.project_id=${project.id}::uuid AND r.status='SUBMITTED'`).length
    : null;
  if (valid === null) {
    if (link.kind === "TASK") {
      if (!await tx.projectTask.count({ where: { id: link.id, projectId: project.id, deletedAt: null } })) throw AppError.badRequest("Task evidence is unavailable");
    } else await assertWorkspaceLink(context, link as import("@trend/shared-types").WorkspaceLink);
  } else if (!valid) throw AppError.badRequest("Contribution evidence is unavailable in this project");
}

function resolveRowCategory(row: ProjectContributionProposal): ContributionCategoryKey {
  if (row.source === "LEGACY" && Array.isArray(row.roles) && row.roles.length > 0) {
    return inferContributionCategoryFromRoles(row.roles as CreditRole[]);
  }
  const raw = (row as { category?: string | null }).category;
  if (raw && (contributionCategories as readonly string[]).includes(raw)) {
    return raw as ContributionCategoryKey;
  }
  return inferContributionCategoryFromRoles((row.roles ?? []) as CreditRole[]);
}

async function record(context: WorkspaceContext, id: string) {
  const row = await context.tx.projectContributionProposal.findFirst({ where: { id, projectId: context.project.id } });
  if (!row) throw AppError.notFound("Contribution not found");
  return row;
}
export async function withWorkRecord<T>(projectId: string, actorId: string, id: string, write: boolean, run: (context: WorkspaceContext) => Promise<T>) {
  const db = getPrisma(); const [project, actor] = await Promise.all([db.project.findUnique({ where: workspaceId(projectId) }), db.user.findUnique({ where: workspaceId(actorId) })]);
  if (!project || Boolean(project.deletedAt) || !actor) throw AppError.notFound("Contribution not found");
  return db.$transaction(async tx => {
    await lockProjectAccounts(tx, [actor.id], project.id); await assertActiveProjectAccount(tx, actor.id);
    const live = await tx.project.findUniqueOrThrow({ where: { id: project.id } });
    if (live.deletedAt) throw AppError.notFound("Contribution not found");
    const member = await tx.projectMember.findUnique({ where: { projectId_userId: { projectId: live.id, userId: actor.id } } });
    const role = live.ownerId === actor.id ? "OWNER" : member?.status === "ACTIVE" ? "MEMBER" : null;
    const row = await tx.projectContributionProposal.findFirst({ where: { id, projectId: live.id } });
    if (!row) throw AppError.notFound("Contribution not found");
    if (row.status === "DRAFT" && row.proposedById !== actor.id &&
        (await privateWritingDrafts({ tx, project: live, actorId: actor.id }, id)).length) throw AppError.notFound("Contribution not found");
    if (!role && !await tx.contributionParticipant.findUnique({ where: { proposalId_userId: { proposalId: id, userId: actor.id } } })) {
      const history = await tx.projectContributionHistory.findMany({ where: { proposalId: id }, select: { snapshot: true } });
      if (!history.some(h => (h.snapshot as { participants?: { userId: string }[] }).participants?.some(p => p.userId === actor.id))) throw AppError.notFound("Contribution not found");
    }
    if (write && live.status === "ARCHIVED") throw AppError.conflict("Archived projects are read-only");
    return run({ tx, project: live, actorId: actor.id, role });
  }, { maxWait: 10000, timeout: 20000 });
}
export type WorkListData = { participants: ContributionParticipant[]; reviews: ContributionReview[]; people: Map<string, WorkspacePerson>; history?: ProjectContributionHistory[]; mentorAllowed?: boolean };
export async function presentWorkContribution(context: WorkspaceContext, row: ProjectContributionProposal, detail = true, listData?: WorkListData): Promise<WorkContribution> {
  return present(context, row, detail, listData);
}
async function present(context: WorkspaceContext, row: ProjectContributionProposal, detail = true, listData?: WorkListData): Promise<WorkContribution> {
  let ownMentorRecord = Boolean(listData?.mentorAllowed && row.proposedById===context.actorId);
  if (!context.role && row.proposedById===context.actorId && !listData) {
    const policies = await context.tx.mentorAccess.findMany({ where: { projectId: context.project.id, mentorUserId: context.actorId, permissions: { has: "CONTRIBUTIONS_VIEW" } } });
    ownMentorRecord = (await Promise.all(policies.map(p=>effectiveMentorAccess(context.tx,p)))).some(Boolean);
  }
  const [participants, reviews, history] = listData ? [listData.participants.filter(p => p.proposalId === row.id), listData.reviews.filter(r => r.proposalId === row.id), listData.history?.filter(entry => entry.proposalId === row.id) ?? []] : await Promise.all([
    context.tx.contributionParticipant.findMany({ where: { proposalId: row.id } }),
    context.tx.contributionReview.findMany({ where: { proposalId: row.id, ...(!detail ? { version: row.version } : {}) }, orderBy: { createdAt: "asc" } }),
    detail ? context.tx.projectContributionHistory.findMany({ where: { proposalId: row.id }, orderBy: { createdAt: "asc" } }) : Promise.resolve([]),
  ]);
  const people = listData?.people ?? await workspacePeople(context.tx, [row.proposedById, ...participants.map(p => p.userId), ...reviews.map(r => r.userId)]);
  const independent = reviews.find(r => r.version === row.version && r.decision === "ACCEPT" && r.userId !== row.proposedById && !participants.some(p => p.userId === r.userId));
  const reviewActions: WorkContribution["reviewActions"] = [];
  const priorChallenge = contributionAcknowledgement(row.proposedById, row.version, participants, reviews, history).affected.has(context.actorId);
  if (context.project.status !== "ARCHIVED" && row.source !== "LEGACY" && ["SUBMITTED", "ACCEPTED", "SELF_RECORDED"].includes(row.status)) {
    if (row.proposedById !== context.actorId) {
      if (participants.some(p => p.userId === context.actorId) || priorChallenge) reviewActions.push("ACKNOWLEDGE");
      else if (context.role && row.status !== "ACCEPTED" && !independent) reviewActions.push("ACCEPT");
      reviewActions.push("NEEDS_CHANGES", "DISPUTE");
      if (row.status !== "ACCEPTED") reviewActions.push("INSUFFICIENT_INFORMATION");
    }
  }
  const visibleEvidenceRefs = context.role || ownMentorRecord ? (row.evidenceRefs as unknown as ContributionInput["evidenceRefs"]) : [];
  const evidenceRefDetails = (context.role || ownMentorRecord) && Array.isArray(visibleEvidenceRefs)
    ? await resolveContributionArtifactRefs(context, visibleEvidenceRefs, detail)
    : [];
  const evidenceChanged = detail && row.status !== "DRAFT" && row.source !== "LEGACY" && visibleEvidenceRefs.length > 0
    ? await contributionEvidenceChanged(context.tx, context.project.id, row.id, row.version, visibleEvidenceRefs)
    : false;
  const reviewScope = (review: ContributionReview): NonNullable<WorkContribution["reviews"][number]["scope"]> => {
    if (review.decision === "ACCEPT") return "INDEPENDENT_PEER";
    if (review.decision !== "ACKNOWLEDGE") return "UNDETERMINED";
    const snapshot = history.find(h => h.version === review.version)?.snapshot as { participants?: { userId: string }[] } | undefined;
    const named = review.version === row.version ? participants : snapshot?.participants;
    return named ? named.some(p => p.userId === review.userId) ? "SELF" : "AFFECTED_CONTRIBUTOR" : "UNDETERMINED";
  };
  const reconciliationStatus: WorkContribution["reconciliationStatus"] = row.status === "ACCEPTED" && independent ? "CONFIRMED" : row.status === "DISPUTED" ? "DISPUTED" : row.status === "NEEDS_CHANGES" ? "NEEDS_CLARIFICATION" : row.status === "SUBMITTED" ? "PENDING" : "NOT_REVIEWED";
  const writingEvidence = context.role && retainedWritingEvidence(history);
  return { ...(writingEvidence && evidenceRefDetails.some(ref => ref.kind === "MANUSCRIPT_SNAPSHOT" && ref.id === writingEvidence.snapshotId && ref.available) ? { writingEvidence } : {}), mentorScoped: !context.role, sourceRecord: declarationSource(history), outcome: row.outcome, milestoneId: row.milestoneId, externalEvidence: context.role || ownMentorRecord ? row.externalEvidence as unknown as ContributionInput["externalEvidence"] : [], recognitionSource: row.source === "LEGACY" ? "IMPORTED" : participants.some(p => p.userId === row.proposedById) ? "SELF_DECLARED" : "MEMBER_DECLARED", reconciliationStatus, confirmation: reconciliationStatus === "CONFIRMED" && independent ? { userId: independent.userId, name: workspacePerson(people, independent.userId).name, version: row.version, confirmedAt: independent.createdAt.toISOString(), scope: "REPORTED_WORK_ONLY" } : null, id: row.id, projectId: row.projectId, title: row.title, description: row.description, category: resolveRowCategory(row), source: row.source as ContributionInput["source"], workDate: row.workDate.toISOString(), version: row.version, status: row.status, createdBy: workspacePerson(people, row.proposedById), participants: participants.map(p => ({ ...p, name: workspacePerson(people, p.userId).name, roles: p.roles as CreditRole[], participation: p.participation as unknown as ContributionInput["participants"][number]["participation"] })), evidence: row.evidence ?? "", evidenceRefs: visibleEvidenceRefs, evidenceRefDetails, ...(evidenceChanged ? { evidenceChanged } : {}), reviews: reviews.map(r => ({ ...r, scope: reviewScope(r), name: workspacePerson(people, r.userId).name, createdAt: r.createdAt.toISOString() })), history: (detail ? history : []).map(h => ({ ...h, snapshot: context.role ? h.snapshot : { title: (h.snapshot as { title?: string }).title, description: (h.snapshot as { description?: string }).description, participants: (h.snapshot as { participants?: unknown }).participants, status: (h.snapshot as { status?: string }).status }, createdAt: h.createdAt.toISOString() })), viewerId: context.actorId, reviewActions, canManage: Boolean(context.role || ownMentorRecord) && row.proposedById === context.actorId && row.source !== "LEGACY" && context.project.status !== "ARCHIVED", readOnly: context.project.status === "ARCHIVED", createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
}
async function history(context: WorkspaceContext, row: ProjectContributionProposal, action: string, note?: string, input?: unknown) {
  const participants = await context.tx.contributionParticipant.findMany({ where: { proposalId: row.id } });
  const evidenceManifest = action === "SUBMITTED" ? await contributionEvidenceManifest(context.tx, context.project.id, row.evidenceRefs as unknown as ContributionArtifactLink[]) : undefined;
  await context.tx.projectContributionHistory.create({ data: { proposalId: row.id, actorId: context.actorId, action, version: row.version, note, snapshot: jsonSnapshot({ ...row, participants, ...(evidenceManifest ? { evidenceManifest } : {}), ...(input ? { creationInput: input } : {}) }), createdAt: new Date() } });
}
async function validateWork(context: WorkspaceContext, input: ContributionInput) {
  if (input.sourceRecord) {
    await assertContributionLink(context, input.sourceRecord);
    if (!input.evidenceRefs.some(ref => ref.kind === input.sourceRecord!.kind && ref.id === input.sourceRecord!.id)) throw AppError.badRequest("Keep the original activity reference in the declaration");
    const source = input.sourceRecord;
    const performer = source.kind === "PROJECT_ACTIVITY" ? (await context.tx.projectActivity.findUnique({ where: { id: source.id } }))?.actorId
      : source.kind === "HUMAN_REVIEW" ? (await context.tx.humanReview.findUnique({ where: { id: source.id } }))?.reviewerId
      : source.kind === "MENTOR_FEEDBACK" ? (await context.tx.mentorFeedback.findUnique({ where: { id: source.id } }))?.authorId ?? (await context.tx.projectDiscussion.findUnique({ where: { id: source.id } }))?.authorId
      : (await context.tx.projectWorkspaceRevision.findUnique({ where: { id: source.id } }))?.actorId;
    if (!performer || !input.participants.some(person => person.userId === performer)) throw AppError.badRequest("The recorded performer must remain a participant of the linked work");
  }
  if (input.milestoneId && !await context.tx.projectMilestone.count({ where: { id: input.milestoneId, projectId: context.project.id } })) throw AppError.badRequest("Milestone must belong to this project");
  if (!context.role && input.participants.some(p => p.userId !== context.actorId)) throw AppError.forbidden("Mentors can record only their own work");
  for (const person of input.participants) {
    const membership = await context.tx.projectMembershipPeriod.findFirst({ where: { projectId: context.project.id, userId: person.userId } });
    const mentorship = !membership ? await context.tx.mentorRelationship.findFirst({ where: { projectId: context.project.id, mentorUserId: person.userId } }) : null;
    if (!membership && !mentorship) throw AppError.badRequest("Participants must have documented research participation");
    if (!context.role && person.userId!==context.actorId) throw AppError.forbidden("Mentors may declare their own contributions only");
  }
  const uniqueRefs = deduplicateEvidenceRefs(input.evidenceRefs);
  for (const link of uniqueRefs) {
    if (!context.role) {
      const feedback = link.kind === "MENTOR_FEEDBACK" && (await context.tx.projectDiscussion.findFirst({ where: { id: link.id, projectId: context.project.id, authorId: context.actorId, mentorRelationshipId: { not: null } } }) || await context.tx.mentorFeedback.findFirst({ where: { id: link.id, projectId: context.project.id, authorId: context.actorId } }));
      if (!feedback) await assertContributionLink(context, link);
      continue;
    }
    if (link.kind === "TASK") { if (!await context.tx.projectTask.findFirst({ where: { id: link.id, projectId: context.project.id, deletedAt: null } })) throw AppError.badRequest("Related task must belong to this project"); }
    else await assertContributionLink(context, link);
  }
  if (new Date(input.workDate) > new Date()) throw AppError.badRequest("Work date cannot be in the future");
}
const fields = (input: ContributionInput, external = input.externalEvidence ?? []) => {
  const allRoles = [...new Set(input.participants.flatMap(p => p.roles))];
  const category = input.category ?? inferContributionCategoryFromRoles(allRoles);
  return {
    title: input.title,
    description: input.description,
    category,
    source: input.source,
    workDate: new Date(input.workDate),
    roles: allRoles,
    evidence: input.evidence,
    evidenceRefs: jsonSnapshot(deduplicateEvidenceRefs(input.evidenceRefs)),
    outcome: input.outcome ?? "",
    milestoneId: input.milestoneId ?? null,
    externalEvidence: jsonSnapshot(external),
  };
};
export const workContributionsService = {
  async summary(projectId: string, actorId: string): Promise<ContributionSummary> {
    return withResearchContributions(projectId, actorId, async context => {
      const ownIds = !context.role
        ? (await context.tx.contributionParticipant.findMany({ where: { userId: context.actorId }, select: { proposalId: true } })).map(p => p.proposalId)
        : null;
      const rows = await context.tx.projectContributionProposal.findMany({
        where: {
          projectId: context.project.id,
          ...(ownIds ? { OR: [{ proposedById: context.actorId }, { id: { in: ownIds } }] } : {}),
        },
        select: { id: true, status: true, version: true, source: true, proposedById: true },
      });
      if (!rows.length) {
        return { totalRecords: 0, independentlyAcknowledged: 0, pendingForViewer: 0 };
      }
      const rowIds = rows.map(r => r.id);
      const multiVersionSubmittedIds = rows
        .filter(r => r.status === "SUBMITTED" && r.version > 1)
        .map(r => r.id);
      const [participants, reviews, priorReviews, priorHistory] = await Promise.all([
        context.tx.contributionParticipant.findMany({ where: { proposalId: { in: rowIds } }, select: { proposalId: true, userId: true } }),
        context.tx.contributionReview.findMany({
          where: { OR: rows.map(r => ({ proposalId: r.id, version: r.version })) },
          select: { proposalId: true, version: true, userId: true, decision: true },
        }),
        multiVersionSubmittedIds.length
          ? context.tx.contributionReview.findMany({
              where: { proposalId: { in: multiVersionSubmittedIds }, decision: { in: ["DISPUTE", "NEEDS_CHANGES"] } },
              select: { proposalId: true, version: true, userId: true, decision: true },
            })
          : Promise.resolve([]),
        multiVersionSubmittedIds.length
          ? context.tx.projectContributionHistory.findMany({
              where: { proposalId: { in: multiVersionSubmittedIds } },
              select: { proposalId: true, version: true, action: true, snapshot: true },
            })
          : Promise.resolve([]),
      ]);
      const partsByProposal = new Map<string, Set<string>>();
      for (const p of participants) {
        let set = partsByProposal.get(p.proposalId);
        if (!set) { set = new Set(); partsByProposal.set(p.proposalId, set); }
        set.add(p.userId);
      }
      let independentlyAcknowledged = 0;
      let pendingForViewer = 0;
      const archived = context.project.status === "ARCHIVED";

      for (const row of rows) {
        const named = partsByProposal.get(row.id) ?? new Set<string>();
        const currentReviews = reviews.filter(r => r.proposalId === row.id && r.version === row.version);

        if (
          row.status === "ACCEPTED" &&
          currentReviews.some(r => r.decision === "ACCEPT" && r.userId !== row.proposedById && !named.has(r.userId))
        ) {
          independentlyAcknowledged += 1;
        }

        if (
          !archived &&
          row.status === "SUBMITTED" &&
          row.source !== "LEGACY" &&
          row.proposedById !== context.actorId &&
          !currentReviews.some(r => r.userId === context.actorId)
        ) {
          const isNamed = named.has(context.actorId);
          const isAffected =
            row.version > 1 &&
            contributionAcknowledgement(
              row.proposedById,
              row.version,
              [...named].map(userId => ({ userId })),
              [...currentReviews, ...priorReviews.filter(r => r.proposalId === row.id && r.version < row.version)],
              priorHistory.filter(h => h.proposalId === row.id),
            ).affected.has(context.actorId);
          const needsIndependentPeer = Boolean(context.role) && !currentReviews.some(r => r.decision === "ACCEPT");
          if (isNamed || isAffected || needsIndependentPeer) {
            pendingForViewer += 1;
          }
        }
      }

      return {
        totalRecords: rows.length,
        independentlyAcknowledged,
        pendingForViewer,
      };
    });
  },
  async overview(projectId: string, actorId: string): Promise<ContributionOverview> {
    return withResearchContributions(projectId, actorId, async context => {
      const own = context.role ? undefined : await context.tx.contributionParticipant.findMany({ where: { userId: context.actorId }, select: { proposalId: true } });
      const rows = await context.tx.projectContributionProposal.findMany({ where: { projectId: context.project.id, status: { notIn: ["DRAFT", "DISPUTED", "NEEDS_CHANGES", "REJECTED"] }, ...(own ? { id: { in: own.map(p => p.proposalId) } } : {}) }, select: { id: true, status: true, version: true, proposedById: true, contributorId: true, roles: true, evidenceRefs: true } });
      const participants = await context.tx.contributionParticipant.findMany({ where: { proposalId: { in: rows.map(r => r.id) } } });
      const reviews = await context.tx.contributionReview.findMany({ where: { proposalId: { in: rows.map(r => r.id) }, decision: "ACCEPT" } });
      const people = await workspacePeople(
        context.tx,
        context.role ? [...participants.map(p => p.userId), ...rows.map(r => r.contributorId)] : [context.actorId],
        context.actorId,
      );
      const result = new Map<string, ContributionOverview["people"][number]>(), artifacts = new Set<string>();
      for (const row of rows) {
        const parts = participants.filter(p => p.proposalId === row.id);
        const allParts = parts.length ? parts : [{ userId: row.contributorId, roles: row.roles }];
        const visibleParts = context.role ? allParts : allParts.filter(part => part.userId === context.actorId);
        for (const part of visibleParts) {
          const person = workspacePerson(people, part.userId);
          const item = result.get(part.userId) ?? { userId: part.userId, name: person.name, ...(person.avatarUrl ? { avatarUrl: person.avatarUrl } : {}), declaredRoles: [], independentlyAcknowledgedRoles: [] };
          item.declaredRoles = creditRoles.filter(role => item.declaredRoles.includes(role) || part.roles.includes(role));
          if (row.status === "ACCEPTED" && reviews.some(r => r.proposalId === row.id && r.version === row.version && r.userId !== row.proposedById && !parts.some(p => p.userId === r.userId))) item.independentlyAcknowledgedRoles = creditRoles.filter(role => item.independentlyAcknowledgedRoles.includes(role) || part.roles.includes(role));
          result.set(part.userId, item);
        }
        if (context.role && Array.isArray(row.evidenceRefs)) for (const ref of row.evidenceRefs as unknown as ContributionArtifactLink[]) artifacts.add(`${ref.kind}:${ref.id}`);
      }

      // Surface manuscript-level authorship & CRediT declarations alongside project-level CRediT overview
      const manuscriptAuthorships: NonNullable<ContributionOverview["manuscriptAuthorships"]> = [];
      if (
        typeof context.tx.draftWorkspace?.findMany === "function" &&
        typeof context.tx.manuscriptAttributionCheck?.findMany === "function"
      ) {
        const manuscripts = await context.tx.draftWorkspace.findMany({
          where: { projectId: context.project.id, writingMode: "LATEX", deletedAt: null },
          select: { id: true, name: true },
          orderBy: { updatedAt: "desc" },
        });
        if (manuscripts.length > 0) {
          const checks = await context.tx.manuscriptAttributionCheck.findMany({
            where: {
              projectId: context.project.id,
              workspaceId: { in: manuscripts.map(m => m.id) },
              status: { not: "SUPERSEDED" },
            },
            orderBy: [{ createdAt: "desc" }, { version: "desc" }],
            select: {
              id: true,
              workspaceId: true,
              snapshotId: true,
              version: true,
              status: true,
              proposedAuthors: true,
              verifiedAt: true,
            },
          });
          // Pick the most authoritative active check per manuscript (VERIFIED > newest check)
          const bestByManuscript = new Map<string, typeof checks[number]>();
          for (const chk of checks) {
            const existing = bestByManuscript.get(chk.workspaceId);
            if (!existing || (existing.status !== "VERIFIED" && chk.status === "VERIFIED")) {
              bestByManuscript.set(chk.workspaceId, chk);
            }
          }
          const chosenChecks = [...bestByManuscript.values()];
          if (chosenChecks.length > 0) {
            const [snapshots, decisions] = await Promise.all([
              context.tx.manuscriptSnapshot.findMany({
                where: { id: { in: chosenChecks.map(c => c.snapshotId) } },
                select: { id: true, sourceVersion: true },
              }),
              context.tx.manuscriptAttributionDecision.findMany({
                where: { checkId: { in: chosenChecks.map(c => c.id) } },
                orderBy: [{ createdAt: "asc" }, { id: "asc" }],
                select: { checkId: true, userId: true, decision: true },
              }),
            ]);
            const snapVersionMap = new Map(snapshots.map(s => [s.id, s.sourceVersion]));
            const manuscriptTitleMap = new Map(manuscripts.map(m => [m.id, m.name]));
            const decisionByCheckUser = new Map<string, string>();
            for (const dec of decisions) {
              decisionByCheckUser.set(`${dec.checkId}:${dec.userId}`, dec.decision);
            }

            type RawAuthor = {
              userId?: string;
              order?: number;
              displayName?: string;
              corresponding?: boolean;
              creditRoles?: string[];
            };
            const allAuthorIds: string[] = [];
            for (const chk of chosenChecks) {
              const rawList = Array.isArray(chk.proposedAuthors) ? (chk.proposedAuthors as RawAuthor[]) : [];
              for (const a of rawList) if (a?.userId) allAuthorIds.push(a.userId);
            }
            const authorPeople = allAuthorIds.length
              ? await workspacePeople(context.tx, allAuthorIds, context.actorId)
              : new Map();

            for (const chk of chosenChecks) {
              const rawList = Array.isArray(chk.proposedAuthors) ? (chk.proposedAuthors as RawAuthor[]) : [];
              const authors = rawList
                .filter((a): a is RawAuthor & { userId: string } => Boolean(a?.userId))
                .sort((a, b) => (a.order ?? 999) - (b.order ?? 999))
                .map((a, idx) => {
                  const person = workspacePerson(authorPeople, a.userId);
                  const roles = Array.isArray(a.creditRoles)
                    ? creditRoles.filter(role => a.creditRoles!.includes(role))
                    : [];
                  return {
                    userId: a.userId,
                    name: a.displayName?.trim() || person.name,
                    ...(person.avatarUrl ? { avatarUrl: person.avatarUrl } : {}),
                    order: a.order || idx + 1,
                    corresponding: a.corresponding === true,
                    creditRoles: roles,
                    confirmed: decisionByCheckUser.get(`${chk.id}:${a.userId}`) === "CONFIRM",
                  };
                });

              if (!authors.length) continue;
              if (!context.role && !authors.some(a => a.userId === context.actorId)) continue;

              const status: "PENDING_CONFIRMATION" | "DISPUTED" | "VERIFIED" =
                chk.status === "VERIFIED"
                  ? "VERIFIED"
                  : chk.status === "DISPUTED"
                    ? "DISPUTED"
                    : "PENDING_CONFIRMATION";
              manuscriptAuthorships.push({
                manuscriptId: chk.workspaceId,
                manuscriptTitle: manuscriptTitleMap.get(chk.workspaceId) ?? "Manuscript",
                snapshotId: chk.snapshotId,
                sourceVersion: snapVersionMap.get(chk.snapshotId) ?? 1,
                checkId: chk.id,
                version: chk.version,
                status,
                readyForInternalSubmission: status === "VERIFIED",
                verifiedAt: chk.verifiedAt?.toISOString() ?? null,
                authors,
              });
            }
          }
        }
      }

      return {
        people: [...result.values()].sort((a, b) => a.name.localeCompare(b.name)),
        distinctArtifactCount: artifacts.size,
        manuscriptAuthorships,
      };
    });
  },
  async people(projectId: string, actorId: string) {
    return withResearchContributions(projectId, actorId, async context => {
      const members = context.role ? await context.tx.projectMember.findMany({ where: { projectId: context.project.id }, select: { userId: true, status: true } }) : [];
      const mentors = context.role ? await context.tx.mentorRelationship.findMany({ where: { projectId: context.project.id, status: "ACTIVE" }, select: { mentorUserId: true } }) : [];
      const feedback = !context.role ? await context.tx.mentorFeedback.findMany({ where: { projectId: context.project.id, authorId: context.actorId }, orderBy: { createdAt: "desc" }, take: 50, select: { id: true, body: true } }) : [];
      const ids = [context.actorId, context.project.ownerId, ...members.map(m => m.userId), ...mentors.map(m => m.mentorUserId)];
      const basePeople = [...(await workspacePeople(context.tx, ids, context.actorId)).values()];
      const emails = context.role && basePeople.length
        ? new Map((await context.tx.user.findMany({ where: { id: { in: basePeople.map(p => p.id) } }, select: { id: true, email: true } })).map(row => [row.id, row.email]))
        : new Map<string, string>();
      const items = basePeople.map(person => ({
        ...person,
        ...(person.id === context.actorId ? { isSelf: true } : {}),
        ...(emails.get(person.id) ? { email: emails.get(person.id) } : {}),
      }));
      const activeMemberIds = context.role
        ? [...new Set([context.project.ownerId, ...members.filter(m => m.status === "ACTIVE").map(m => m.userId)])]
        : [];
      return { items, activeMemberIds, feedbackReferences: feedback.map(item => ({ kind: "MENTOR_FEEDBACK" as const, id: item.id, label: item.body.slice(0, 120) })), canSelfRecord: Boolean(context.role && context.actorId === context.project.ownerId && members.every(member => member.status !== "ACTIVE" || member.userId === context.actorId)) };
    });
  },
  async list(projectId: string, actorId: string, query: z.infer<typeof contributionsPageSchema>) {
    return withResearchContributions(projectId, actorId, async context => {
      const own = query.filter === "MINE" || !context.role
        ? (await context.tx.$queryRaw<{ proposalId: string }[]>`
            SELECT DISTINCT c.id AS "proposalId"
            FROM project_contribution_proposals c
            LEFT JOIN contribution_participants p ON p.proposal_id=c.id
            WHERE c.project_id=${context.project.id}::uuid
              AND (p.user_id=${context.actorId}::uuid OR (${Boolean(context.role)} AND c.proposed_by_id=${context.actorId}::uuid))
          `).map(p => p.proposalId)
        : undefined;
      const pending = query.filter === "PENDING" ? (await context.tx.$queryRaw<{ id: string }[]>`
        SELECT c.id FROM project_contribution_proposals c
        WHERE c.project_id=${context.project.id}::uuid AND c.status='SUBMITTED'
          AND c.source<>'LEGACY' AND c.proposed_by_id<>${context.actorId}::uuid
          AND NOT EXISTS (SELECT 1 FROM contribution_reviews r
            WHERE r.proposal_id=c.id AND r.version=c.version AND r.user_id=${context.actorId}::uuid)
          AND (EXISTS (SELECT 1 FROM contribution_participants p
                WHERE p.proposal_id=c.id AND p.user_id=${context.actorId}::uuid)
            OR EXISTS (SELECT 1 FROM contribution_reviews pr
                WHERE pr.proposal_id=c.id AND pr.version<c.version AND pr.user_id=${context.actorId}::uuid
                  AND pr.decision IN ('DISPUTE', 'NEEDS_CHANGES'))
            OR EXISTS (SELECT 1 FROM project_contribution_history ph
                WHERE ph.proposal_id=c.id AND ph.version<c.version
                  AND EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(ph.snapshot->'participants', '[]'::jsonb)) elem
                    WHERE elem->>'userId'=${context.actorId}))
            OR (${Boolean(context.role)} AND NOT EXISTS (SELECT 1 FROM contribution_reviews r
                WHERE r.proposal_id=c.id AND r.version=c.version AND r.decision='ACCEPT')))
      `).map(row => row.id).filter(id => !own || own.includes(id)) : undefined;
      const filteredParticipants = query.memberId || query.role
        ? await context.tx.$queryRaw<{ proposalId: string }[]>`
            SELECT DISTINCT cp.proposal_id AS "proposalId"
            FROM contribution_participants cp
            JOIN project_contribution_proposals c ON c.id = cp.proposal_id
            WHERE c.project_id = ${context.project.id}::uuid
              AND (${query.memberId ?? null}::uuid IS NULL OR cp.user_id = ${query.memberId ?? null}::uuid)
              AND (${query.role ?? null}::text IS NULL OR ${query.role ?? null}::text = ANY(cp.roles))
          `
        : null;
      const privateDrafts = await privateWritingDrafts(context);
      const where = { projectId: context.project.id, AND: [{ id: { notIn: privateDrafts } }, ...(filteredParticipants ? [{ id: { in: filteredParticipants.map(p => p.proposalId) } }] : []), ...(query.milestoneId ? [{ milestoneId: query.milestoneId }] : []), ...(query.status ? [{ status: query.status }] : [])], ...((pending ?? own) ? { id: { in: context.project.status === "ARCHIVED" && pending ? [] : (pending ?? own)! } } : {}), ...(query.filter === "PENDING" ? { status: "SUBMITTED" } : query.filter === "DISPUTED" ? { status: "DISPUTED" } : {}), ...(query.q ? { OR: [{ title: { contains: query.q, mode: "insensitive" as const } }, { description: { contains: query.q, mode: "insensitive" as const } }] } : {}) };
      const [rows, total] = await Promise.all([context.tx.projectContributionProposal.findMany({ where, skip: (query.page - 1) * query.pageSize, take: query.pageSize, orderBy: [{ createdAt: "desc" }, { id: "desc" }] }), context.tx.projectContributionProposal.count({ where })]);
      const [participants, reviews, history] = await Promise.all([
        context.tx.contributionParticipant.findMany({ where: { proposalId: { in: rows.map(row => row.id) } } }),
        context.tx.contributionReview.findMany({ where: { proposalId: { in: rows.map(row => row.id) } }, orderBy: { createdAt: "asc" } }),
        context.tx.projectContributionHistory.findMany({ where: { proposalId: { in: rows.map(row => row.id) } } }),
      ]);
      const people = await workspacePeople(context.tx, [...rows.map(r => r.proposedById), ...participants.map(p => p.userId), ...reviews.map(r => r.userId)]);
      return { items: await Promise.all(rows.map(row => present(context, row, false, { participants, reviews, history, people, mentorAllowed: !context.role }))), total, hasNext: query.page * query.pageSize < total, page: query.page, pageSize: query.pageSize, currentActorId: context.actorId };
    });
  },
  async detail(projectId: string, actorId: string, id: string) { return withWorkRecord(projectId, actorId, id, false, async context => {
    return present(context, await record(context, id));
  }); },
  async save(projectId: string, actorId: string, input: ContributionInput & { clientKey?: string; expectedVersion?: number; correctionReason?: string }, id?: string, writingEvidence?: WritingEvidence) {
    const verifiedExternal = await verifyGithubContributionEvidence(projectId, actorId, input.externalEvidence ?? []);
    return withResearchContributions(projectId, actorId, async context => {
      const values = fields(input, verifiedExternal);
      const creationInput = writingEvidence ? { ...input, writingEvidence } : input;
      const previous = id ? await record(context, id) : await context.tx.projectContributionProposal.findUnique({ where: { projectId_proposedById_clientKey: { projectId: context.project.id, proposedById: context.actorId, clientKey: input.clientKey! } } });
      if (previous && !id) {
        const original = await context.tx.projectContributionHistory.findFirst({ where: { proposalId: previous.id, action: "CREATED" } });
        if (!isDeepStrictEqual((original?.snapshot as { creationInput?: unknown })?.creationInput, jsonSnapshot(creationInput))) throw AppError.conflict("Request key was used with different content");
        return present(context, previous);
      }
      if (writingEvidence) {
        const duplicates = await context.tx.$queryRaw<{ id: string }[]>`
          SELECT h.id FROM project_contribution_history h
          JOIN project_contribution_proposals p ON p.id = h.proposal_id
          WHERE p.project_id = ${context.project.id}::uuid AND p.client_key = ${writingEvidence.reportId}::uuid
            AND h.action = 'CREATED'
            AND (h.snapshot->'creationInput'->'writingEvidence'->>'reportId' = ${writingEvidence.reportId}
              OR starts_with(h.snapshot->'creationInput'->>'evidence', 'RETAINED_WRITING_V1'))
          LIMIT 1`;
        if (duplicates.length) throw AppError.conflict("A contribution already references this writing report.");
      }
      if (previous) {
        if (previous.proposedById !== context.actorId) throw AppError.forbidden("Only the record creator can submit a correction");
        if (previous.source === "LEGACY") throw AppError.conflict("Legacy academic claims are read-only here");
        expectWorkspaceVersion(previous.version, input.expectedVersion!);
      }
      await validateWork(context, input);
      if (previous && id) {
        const originHistory = await context.tx.projectContributionHistory.findMany({ where: { proposalId: previous.id, action: "CREATED" } });
        const originalSource = declarationSource(originHistory);
        if (!isDeepStrictEqual(originalSource, input.sourceRecord)) throw AppError.conflict("Corrections must preserve the original activity identity");
      } else if (input.sourceRecord) {
        const duplicates = await context.tx.$queryRaw<{ proposalId: string }[]>`SELECT h.proposal_id AS "proposalId" FROM project_contribution_history h JOIN project_contribution_proposals p ON p.id=h.proposal_id WHERE p.project_id=${context.project.id}::uuid AND p.proposed_by_id=${context.actorId}::uuid AND h.action='CREATED' AND h.snapshot->'creationInput'->'sourceRecord'=${JSON.stringify(input.sourceRecord)}::jsonb LIMIT 1`;
        const duplicate = duplicates[0];
        if (duplicate) throw AppError.conflict("This activity already has a declaration. Open it to submit a correction.", { contributionId: duplicate.proposalId });
      }
      if (previous) {
        const parts = await context.tx.contributionParticipant.findMany({ where: { proposalId: previous.id } });
        const canonical = (people: { userId: string; roles: readonly string[]; participation?: unknown }[]) => people.map(p => ({ userId: p.userId, roles: [...p.roles].sort(), participation: p.participation ?? {} })).sort((a,b) => a.userId.localeCompare(b.userId));
        const before = fields({ ...input, title: previous.title, description: previous.description, category: resolveRowCategory(previous), source: previous.source as ContributionInput["source"], workDate: previous.workDate.toISOString(), evidence: previous.evidence ?? "", evidenceRefs: previous.evidenceRefs as unknown as ContributionArtifactLink[], outcome: previous.outcome, milestoneId: previous.milestoneId, externalEvidence: previous.externalEvidence as unknown as NonNullable<ContributionInput["externalEvidence"]> });
        if (isDeepStrictEqual(before, values) && isDeepStrictEqual(canonical(parts), canonical(input.participants))) return present(context, previous);
      }
      const row = previous ? await context.tx.projectContributionProposal.update({ where: { id: previous.id }, data: { ...values, status: "DRAFT", version: { increment: 1 }, confirmedById: null, confirmedAt: null } }) : await context.tx.projectContributionProposal.create({ data: { ...values, projectId: context.project.id, proposedById: context.actorId, contributorId: input.participants[0]!.userId, status: "DRAFT", visibility: "PRIVATE", confirmationRequiredFrom: "CONTRIBUTOR", clientKey: input.clientKey } });
      if (previous) await context.tx.contributionParticipant.deleteMany({ where: { proposalId: row.id } });
      await context.tx.contributionParticipant.createMany({ data: input.participants.map(p => ({ proposalId: row.id, userId: p.userId, roles: p.roles, participation: jsonSnapshot(p.participation ?? {}) })) });
      await history(context, row, previous ? "CORRECTED" : "CREATED", input.correctionReason, previous ? undefined : creationInput);
      // Saving a private draft never requests acknowledgement or notifies recipients.
      return present(context, row);
    }, true);
  },
  async submit(projectId: string, actorId: string, id: string, expectedVersion: number) {
    return withResearchContributions(projectId, actorId, async context => {
      const row = await record(context, id); expectWorkspaceVersion(row.version, expectedVersion);
      if (row.proposedById !== context.actorId || row.source === "LEGACY") throw AppError.forbidden("Only the record creator can submit");
      if (["SUBMITTED", "SELF_RECORDED"].includes(row.status)) return present(context, row);
      if (await context.tx.projectContributionHistory.findFirst({ where: { proposalId: id, version: row.version, action: "SUBMITTED" } })) return present(context, row);
      if (row.status !== "DRAFT") throw AppError.conflict("Create a corrected draft first");
      const roster = await context.tx.projectMember.findMany({ where: { projectId: context.project.id, status: "ACTIVE" } });
      const participants = await context.tx.contributionParticipant.findMany({ where: { proposalId: id } });
      const priorHistory = await context.tx.projectContributionHistory.findMany({ where: { proposalId: id } });
      if (retainedWritingEvidence(priorHistory) && !participants.some(person => person.roles.length)) {
        throw AppError.badRequest("Choose the CRediT roles that describe the work before submitting this writing declaration.");
      }
      const priorReviews = await context.tx.contributionReview.findMany({ where: { proposalId: id } });
      const acknowledgement = contributionAcknowledgement(row.proposedById, row.version, participants, priorReviews, priorHistory);
      const single = acknowledgement.acknowledged && [context.project.ownerId, ...roster.map(person => person.userId)].every(userId => userId === row.proposedById || participants.some(person => person.userId === userId));
      const isSoloProject = [context.project.ownerId, ...roster.map(person => person.userId)].every(userId => userId === row.proposedById);
      const hasEvidence = Boolean(
        row.evidence?.trim() ||
        (Array.isArray(row.evidenceRefs) && row.evidenceRefs.length > 0) ||
        (Array.isArray(row.externalEvidence) && row.externalEvidence.length > 0),
      );
      if (!isSoloProject && !hasEvidence) {
        throw AppError.badRequest(
          "Add at least one piece of evidence (a project item, external link, or explanation note) before submitting for acknowledgement.",
        );
      }
      const next = await context.tx.projectContributionProposal.update({ where: { id }, data: { status: single ? "SELF_RECORDED" : "SUBMITTED" } });
      await history(context, next, "SUBMITTED");
      const actorRow = await context.tx.user.findUnique({ where: { id: context.actorId }, select: { fullName: true } });
      await contributionsNotify(context, [context.project.ownerId, ...roster.map(p => p.userId), ...participants.map(p => p.userId), ...acknowledgement.affected], "SUBMITTED", id, row.version, false, false, { title: row.title, actorName: actorRow?.fullName ?? undefined });
      return present(context, next);
    }, true);
  },
  async review(projectId: string, actorId: string, id: string, input: z.infer<typeof contributionReviewSchema>) {
    return withWorkRecord(projectId, actorId, id, true, async context => {
      const row = await record(context, id); expectWorkspaceVersion(row.version, input.expectedVersion);
      const existing = await context.tx.contributionReview.findUnique({ where: { proposalId_version_userId_decision: { proposalId: id, version: row.version, userId: context.actorId, decision: input.decision } } });
      if (existing) {
        if (existing.decision !== input.decision || existing.note !== input.note) throw AppError.conflict("This revision already has your response; use a correction revision");
        return present(context, row);
      }
      if (row.source === "LEGACY" || !["SUBMITTED", "ACCEPTED", "SELF_RECORDED"].includes(row.status)) throw AppError.conflict("This record is not open for acknowledgement");
      const participants = await context.tx.contributionParticipant.findMany({ where: { proposalId: id } });
      const named = participants.some(p => p.userId === context.actorId);
      if (["ACKNOWLEDGE", "ACCEPT"].includes(input.decision) && await contributionEvidenceChanged(context.tx, context.project.id, id, row.version, row.evidenceRefs as unknown as ContributionArtifactLink[])) throw AppError.conflict("Linked evidence changed after submission. Request a corrected record and review its new version.");
      const allReviews = await context.tx.contributionReview.findMany({ where: { proposalId: id } });
      const priorHistory = await context.tx.projectContributionHistory.findMany({ where: { proposalId: id } });
      const correctingChallenge = contributionAcknowledgement(row.proposedById, row.version, participants, allReviews, priorHistory).affected.has(context.actorId);
      if (input.decision === "ACCEPT" && (!context.role || named || correctingChallenge || row.proposedById === context.actorId)) throw AppError.forbidden("Independent reviewers must be current peers outside the named contributors");
      if (input.decision === "ACCEPT" && (row.status === "ACCEPTED" || allReviews.some(r => r.version === row.version && r.decision === "ACCEPT" && r.userId !== context.actorId))) {
        throw AppError.conflict("This contribution version has already been independently confirmed.");
      }
      if (input.decision === "ACKNOWLEDGE" && !named && !correctingChallenge) throw AppError.forbidden("Only named participants or affected correction reviewers can acknowledge");
      if (context.actorId === row.proposedById && input.decision !== "ACKNOWLEDGE") throw AppError.forbidden("Record creators cannot review or challenge their own submission");
      if (input.decision === "ACCEPT" && !(row.evidence?.trim() || (row.evidenceRefs as unknown[]).length || (row.externalEvidence as unknown[]).length)) throw AppError.conflict("Add evidence before independent verification");
      await context.tx.contributionReview.create({ data: { proposalId: id, version: row.version, userId: context.actorId, decision: input.decision, note: input.note } });
      const reviews = await context.tx.contributionReview.findMany({ where: { proposalId: id, version: row.version } });
      const { acknowledged } = contributionAcknowledgement(row.proposedById, row.version, participants, [...allReviews.filter(review => review.version !== row.version), ...reviews], priorHistory);
      const team = await context.tx.projectMember.findMany({ where: { projectId: context.project.id, status: "ACTIVE" }, select: { userId: true } });
      const selfRecorded = acknowledged && [context.project.ownerId, ...team.map(p => p.userId)].every(userId => userId === row.proposedById || participants.some(named => named.userId === userId));
      const status = input.decision === "DISPUTE" ? "DISPUTED" : input.decision === "NEEDS_CHANGES" ? "NEEDS_CHANGES" : acknowledged && reviews.some(r => r.decision === "ACCEPT") ? "ACCEPTED" : selfRecorded ? "SELF_RECORDED" : row.status;
      const independent = reviews.find(r => r.decision === "ACCEPT");
      const next = await context.tx.projectContributionProposal.update({
        where: { id },
        data: {
          status,
          ...(status === "ACCEPTED" && independent
            ? { confirmedById: independent.userId, confirmedAt: independent.createdAt }
            : status !== "ACCEPTED"
              ? { confirmedById: null, confirmedAt: null }
              : {}),
        },
      });
      await history(context, next, input.decision, input.note);
      const actorRow = await context.tx.user.findUnique({ where: { id: context.actorId }, select: { fullName: true } });
      await contributionsNotify(context, [row.proposedById, ...participants.map(p => p.userId)], input.decision, id, row.version, false, false, { title: row.title, actorName: actorRow?.fullName ?? undefined });
      return present(context, next);
    });
  },
};
