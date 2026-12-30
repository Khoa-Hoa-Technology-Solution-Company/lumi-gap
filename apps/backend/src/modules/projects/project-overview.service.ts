import type { ResearchStage, WorkspaceLink, WorkspaceOverview, WorkspacePage, WorkspacePendingAttribution, WorkspacePerson } from "@trend/shared-types";
import { publicDatabaseId } from "../../infrastructure/database/database-id.js";
import { withWorkspace, workspacePeople, workspacePerson, workspaceEvent, expectWorkspaceVersion, assertWorkspaceLink, type WorkspaceDb } from "./workspace-access.js";
import { planContent } from "./plan-history.js";
import { taskDtos } from "./project-tasks.service.js";
import { isVerifiedLecturer } from "./academic-relationship-access.js";
import { mailboxPolicyForUsers } from "../identity/email-ownership.service.js";

async function loadPendingAttributions(
  tx: WorkspaceDb,
  project: { id: string; legacyMongoId?: string | null; ownerId: string; status: string },
  actorId: string,
): Promise<WorkspacePendingAttribution[]> {
  if (project.status === "ARCHIVED") return [];
  const activeDrafts = await tx.draftWorkspace.findMany({
    where: { projectId: project.id, writingMode: "LATEX", deletedAt: null, archivedAt: null },
    select: { id: true, name: true },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    take: 25,
  });
  if (!activeDrafts.length) return [];
  const draftNameById = new Map(activeDrafts.map(d => [d.id, d.name]));

  const rawChecks = await tx.manuscriptAttributionCheck.findMany({
    where: {
      projectId: project.id,
      workspaceId: { in: activeDrafts.map(d => d.id) },
      status: { notIn: ["SUPERSEDED", "VERIFIED"] },
    },
    orderBy: [{ createdAt: "desc" }, { version: "desc" }, { id: "desc" }],
    take: 50,
    select: {
      id: true,
      workspaceId: true,
      snapshotId: true,
      version: true,
      createdAt: true,
      proposedAuthors: true,
      acknowledgements: true,
      omittedContributors: true,
      publicationPolicy: true,
    },
  });
  if (!rawChecks.length) return [];

  // Keep only the latest active check per manuscript so Overview stays concise.
  const latestByManuscript = new Map<string, (typeof rawChecks)[number]>();
  for (const row of rawChecks) {
    if (!latestByManuscript.has(row.workspaceId)) {
      latestByManuscript.set(row.workspaceId, row);
    }
  }
  const checks = [...latestByManuscript.values()];
  const snapshotIds = checks.map(c => c.snapshotId);
  const checkIds = checks.map(c => c.id);

  const [snapshots, sealedRows, decisions] = await Promise.all([
    tx.manuscriptSnapshot.findMany({
      where: { id: { in: snapshotIds } },
      select: { id: true, label: true, sourceVersion: true },
    }),
    tx.submissionRevision.findMany({
      where: { manuscriptSnapshotId: { in: snapshotIds }, attributionCheckId: { not: null } },
      select: { manuscriptSnapshotId: true },
    }),
    tx.manuscriptAttributionDecision.findMany({
      where: { checkId: { in: checkIds } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { checkId: true, userId: true, decision: true, note: true },
    }),
  ]);

  const snapshotById = new Map(snapshots.map(s => [s.id, s]));
  const sealedSnapshots = new Set(sealedRows.map(r => r.manuscriptSnapshotId).filter(Boolean));
  const projectPublicId = publicDatabaseId({ id: project.id, legacyMongoId: project.legacyMongoId ?? null });
  const results: WorkspacePendingAttribution[] = [];

  for (const check of checks) {
    if (sealedSnapshots.has(check.snapshotId)) continue;
    const snap = snapshotById.get(check.snapshotId);
    if (!snap) continue;

    const latestByUser = new Map<string, { decision: string; note: string }>();
    for (const dec of decisions) {
      if (dec.checkId === check.id) {
        latestByUser.set(dec.userId, { decision: dec.decision, note: dec.note });
      }
    }

    const authors = Array.isArray(check.proposedAuthors)
      ? (check.proposedAuthors as Array<{ userId?: string }>)
      : [];
    const acks = Array.isArray(check.acknowledgements)
      ? (check.acknowledgements as Array<{ userId?: string | null }>)
      : [];
    const omitted = Array.isArray(check.omittedContributors)
      ? (check.omittedContributors as Array<{ userId?: string }>)
      : [];
    const policy =
      check.publicationPolicy && typeof check.publicationPolicy === "object" && !Array.isArray(check.publicationPolicy)
        ? (check.publicationPolicy as { name?: string; requireAcknowledgementPermission?: boolean })
        : undefined;
    const requireAckPerm = policy?.requireAcknowledgementPermission !== false;
    const omissionWindowOpen = Date.now() < check.createdAt.getTime() + 3 * 24 * 60 * 60 * 1000;

    const requiredIds = new Set<string>();
    for (const a of authors) if (a.userId) requiredIds.add(a.userId);
    if (requireAckPerm) {
      for (const a of acks) if (a.userId) requiredIds.add(a.userId);
    }
    for (const o of omitted) {
      if (o.userId && (omissionWindowOpen || latestByUser.has(o.userId))) {
        requiredIds.add(o.userId);
      }
    }
    const totalRequiredCount = requiredIds.size;
    let confirmedCount = 0;
    for (const uid of requiredIds) {
      if (latestByUser.get(uid)?.decision === "CONFIRM") confirmedCount++;
    }

    const own = latestByUser.get(actorId);
    const ownCarriedForward = Boolean(own?.note?.startsWith("[Carried forward from decision "));
    const needsOwnResponse = !own || ownCarriedForward;

    const isProposedAuthor = authors.some(a => a.userId === actorId);
    const isLinkedAck = !isProposedAuthor && requireAckPerm && acks.some(a => a.userId === actorId);
    const isOmitted = !isProposedAuthor && !isLinkedAck && omitted.some(o => o.userId === actorId);
    const attributionHref = `/projects/${encodeURIComponent(projectPublicId)}/manuscripts/${encodeURIComponent(check.workspaceId)}/attribution/${encodeURIComponent(check.snapshotId)}`;
    const integrityHref = `/projects/${encodeURIComponent(projectPublicId)}/manuscripts/${encodeURIComponent(check.workspaceId)}/integrity?snapshot=${encodeURIComponent(check.snapshotId)}`;

    if (isProposedAuthor && needsOwnResponse) {
      results.push({
        checkId: check.id,
        manuscriptId: check.workspaceId,
        manuscriptTitle: draftNameById.get(check.workspaceId) ?? "Manuscript",
        snapshotId: check.snapshotId,
        snapshotLabel: snap.label,
        sourceVersion: snap.sourceVersion,
        declarationVersion: check.version,
        action: "CONFIRM_AUTHORSHIP",
        confirmedCount,
        totalRequiredCount,
        href: attributionHref,
      });
      continue;
    }

    if (isLinkedAck && needsOwnResponse) {
      results.push({
        checkId: check.id,
        manuscriptId: check.workspaceId,
        manuscriptTitle: draftNameById.get(check.workspaceId) ?? "Manuscript",
        snapshotId: check.snapshotId,
        snapshotLabel: snap.label,
        sourceVersion: snap.sourceVersion,
        declarationVersion: check.version,
        action: "CONFIRM_ACKNOWLEDGEMENT",
        confirmedCount,
        totalRequiredCount,
        href: attributionHref,
      });
      continue;
    }

    if (isOmitted && omissionWindowOpen && needsOwnResponse) {
      results.push({
        checkId: check.id,
        manuscriptId: check.workspaceId,
        manuscriptTitle: draftNameById.get(check.workspaceId) ?? "Manuscript",
        snapshotId: check.snapshotId,
        snapshotLabel: snap.label,
        sourceVersion: snap.sourceVersion,
        declarationVersion: check.version,
        action: "REVIEW_OMISSION",
        confirmedCount,
        totalRequiredCount,
        href: attributionHref,
      });
      continue;
    }

    if (actorId === project.ownerId) {
      const openFeedbackCount = [...latestByUser.entries()].filter(
        ([uid, dec]) => uid !== actorId && dec.decision !== "CONFIRM",
      ).length;
      if (openFeedbackCount > 0) {
        results.push({
          checkId: check.id,
          manuscriptId: check.workspaceId,
          manuscriptTitle: draftNameById.get(check.workspaceId) ?? "Manuscript",
          snapshotId: check.snapshotId,
          snapshotLabel: snap.label,
          sourceVersion: snap.sourceVersion,
          declarationVersion: check.version,
          action: "RESPOND_TO_FEEDBACK",
          pendingFeedbackCount: openFeedbackCount,
          confirmedCount,
          totalRequiredCount,
          href: integrityHref,
        });
        continue;
      }
    }

    const viewerIsInvolved = actorId === project.ownerId || isProposedAuthor || isLinkedAck || isOmitted;
    if (viewerIsInvolved && totalRequiredCount > 0 && confirmedCount < totalRequiredCount) {
      results.push({
        checkId: check.id,
        manuscriptId: check.workspaceId,
        manuscriptTitle: draftNameById.get(check.workspaceId) ?? "Manuscript",
        snapshotId: check.snapshotId,
        snapshotLabel: snap.label,
        sourceVersion: snap.sourceVersion,
        declarationVersion: check.version,
        action: "AWAITING_CONFIRMATIONS",
        confirmedCount,
        totalRequiredCount,
        href: actorId === project.ownerId ? integrityHref : attributionHref,
      });
    }
  }

  return results.slice(0, 5);
}

export const projectOverviewService = {
  async get(projectId: string, actorId: string): Promise<WorkspaceOverview> {
    return withWorkspace(projectId, actorId, {}, async context => {
      const { tx, project } = context, now = new Date(new Date().toISOString().slice(0, 10));
      const [plan, members, mentorRows, paperCounts, evidence, gaps, overdueTasks, blockedTasks, mentorQuestions, reviewResponses, myTasks, reports, manuscripts, nextMilestone, events, feedback, memberCount, pendingAttributions, contributionFeedbackRows] = await Promise.all([
        tx.researchPlan.findUniqueOrThrow({ where: { projectId: project.id } }),
        tx.projectMember.findMany({ where: { projectId: project.id, status: "ACTIVE" }, orderBy: { joinedAt: "asc" }, take: 100 }),
        tx.mentorRelationship.findMany({ where: { projectId: project.id, status: "ACTIVE" } }),
        tx.projectPaper.groupBy({ by: ["screeningStatus"], where: { projectId: project.id }, _count: true }),
        tx.$queryRaw<Array<{ n: bigint }>>`SELECT (SELECT count(*) FROM project_evidence_items WHERE project_id=${project.id}::uuid) + (SELECT count(*) FROM gap_evidence_records e JOIN research_gaps g ON g.id=e.gap_id WHERE g.project_id=${project.id}::uuid AND e.evidence_item_id IS NULL) AS n`,
        tx.researchGap.count({ where: { projectId: project.id } }),
        tx.projectTask.count({ where: { projectId: project.id, deletedAt: null, status: { not: "DONE" }, dueAt: { lt: now } } }),
        tx.projectTask.count({ where: { projectId: project.id, deletedAt: null, status: "BLOCKED" } }),
        tx.$queryRaw<Array<{ n: bigint }>>`
          SELECT count(*) AS n
          FROM project_discussions d
          JOIN mentor_relationships r ON r.id = d.mentor_relationship_id AND r.status = 'ACTIVE'
          WHERE d.project_id = ${project.id}::uuid AND d.category = 'MENTOR_QUESTION' AND d.status = 'OPEN'
        `.then(rows => Number(rows[0]?.n ?? 0)),
        tx.reviewRequest.count({ where: { projectId: project.id, status: "REVISION_REQUESTED" } }),
        tx.projectTask.findMany({ where: { projectId: project.id, deletedAt: null, assigneeId: context.actorId, status: { not: "DONE" } }, orderBy: [{ dueAt: { sort: "asc", nulls: "last" } }, { updatedAt: "desc" }], take: 5 }),
        tx.report.findMany({ where: { projectId: project.id }, select: { id: true, topic: true, updatedAt: true }, orderBy: { updatedAt: "desc" }, take: 3 }),
        tx.draftWorkspace.findMany({ where: { projectId: project.id, writingMode: "LATEX", deletedAt: null }, select: { id: true, name: true, updatedAt: true }, orderBy: [{ updatedAt: "desc" }, { id: "desc" }], take: 3 }),
        tx.projectMilestone.findFirst({ where: { projectId: project.id, status: "PLANNED" }, orderBy: [{ dueAt: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }] }),
        tx.projectActivity.findMany({ where: { projectId: project.id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 12 }),
        tx.$queryRaw<Array<{ n: bigint }>>`
          WITH latest_plan AS (
            SELECT DISTINCT ON (target_id) target_id,author_id FROM project_workspace_comments
            WHERE project_id=${project.id}::uuid AND target_kind='PLAN_REVISION' ORDER BY target_id,created_at DESC,id DESC
          ), latest_thread AS (
            SELECT DISTINCT ON (thread_id) thread_id,sender_id FROM project_team_messages
            WHERE project_id=${project.id}::uuid AND thread_id IS NOT NULL AND NOT is_deleted ORDER BY thread_id,created_at DESC,id DESC
          ), latest_section AS (
            SELECT d.id,d.target_id,COALESCE(x.sender_id,d.author_id) AS author_id
            FROM project_discussions d LEFT JOIN latest_thread x ON x.thread_id=d.id
            WHERE d.project_id=${project.id}::uuid AND d.target_kind='PLAN_REVISION'
              AND d.context ? 'planSection' AND d.status='OPEN'
          ), awaiting AS (
            SELECT 'plan:'||x.target_id::text AS key FROM latest_plan x
            JOIN plan_shares s ON s.revision_id=x.target_id AND s.revoked_at IS NULL
            JOIN mentor_relationships m ON m.id=s.relationship_id AND m.mentor_user_id=x.author_id AND m.status='ACTIVE'
            UNION
            SELECT 'thread:'||d.id::text AS key FROM latest_thread x
            JOIN project_discussions d ON d.id=x.thread_id AND d.status='OPEN'
            JOIN mentor_relationships m ON m.id=d.mentor_relationship_id AND m.mentor_user_id=x.sender_id AND m.status='ACTIVE'
            JOIN plan_shares s ON s.revision_id=d.target_id AND s.relationship_id=m.id AND s.revoked_at IS NULL
            UNION
            SELECT 'thread:'||x.id::text AS key FROM latest_section x
            JOIN mentor_relationships m ON m.project_id=${project.id}::uuid AND m.mentor_user_id=x.author_id AND m.status='ACTIVE'
            JOIN plan_shares s ON s.revision_id=x.target_id AND s.relationship_id=m.id AND s.revoked_at IS NULL
          ) SELECT count(DISTINCT key) AS n FROM awaiting`,
        tx.projectMember.count({ where: { projectId: project.id, status: "ACTIVE" } }),
        loadPendingAttributions(tx, project, context.actorId),
        tx.$queryRaw<Array<{ id: string }>>`
          SELECT DISTINCT c.id, c.updated_at
          FROM project_contribution_proposals c
          LEFT JOIN contribution_participants p ON p.proposal_id = c.id
          WHERE c.project_id = ${project.id}::uuid
            AND c.source <> 'LEGACY'
            AND (c.proposed_by_id = ${context.actorId}::uuid OR p.user_id = ${context.actorId}::uuid)
            AND (
              c.status IN ('NEEDS_CHANGES', 'DISPUTED')
              OR (
                c.status = 'SUBMITTED'
                AND EXISTS (
                  SELECT 1 FROM contribution_reviews r
                  WHERE r.proposal_id = c.id
                    AND r.version = c.version
                    AND r.decision = 'INSUFFICIENT_INFORMATION'
                    AND r.user_id <> ${context.actorId}::uuid
                )
              )
            )
          ORDER BY c.updated_at DESC
          LIMIT 25
        `,

      ]);
      const mentorIds = mentorRows.map(row => row.mentorUserId);
      const peopleIds = [
        ...members.map(row => row.userId),
        ...mentorIds,
        ...myTasks.map(row => row.createdById),
        ...events.flatMap(row => row.actorId ? [row.actorId] : []),
      ];
      const [mentorUsers, mentorProfiles, mentorMailboxes, people] = await Promise.all([
        mentorIds.length
          ? tx.user.findMany({ where: { id: { in: mentorIds } }, select: { id: true, isActive: true, accountStatus: true, emailVerifiedAt: true } })
          : Promise.resolve([]),
        mentorIds.length
          ? tx.academicProfile.findMany({ where: { userId: { in: mentorIds } }, select: { userId: true, academicRole: true, roleVerificationStatus: true, positionStatus: true, academicRestrictionCaseId: true } })
          : Promise.resolve([]),
        mentorIds.length ? mailboxPolicyForUsers(mentorIds, tx) : Promise.resolve(new Map()),
        workspacePeople(tx, peopleIds),
      ]);
      const mentors = mentorIds.length
        ? mentorRows.filter(row => mentorMailboxes.get(row.mentorUserId)?.primaryTrusted && isVerifiedLecturer(mentorUsers.find(user => user.id === row.mentorUserId) ?? null, mentorProfiles.find(profile => profile.userId === row.mentorUserId) ?? null))
        : [];
      const mutable = project.status !== "ARCHIVED" && project.status !== "COMPLETED";
      return {
        project: { id: project.id, title: project.title, status: project.status as WorkspaceOverview["project"]["status"], researchStage: project.researchStage as ResearchStage | null, version: project.version },
        capabilities: { editResearch: mutable, manageProject: context.role === "OWNER" && mutable, collaborate: mutable },
        members: members.map(row => workspacePerson(people, row.userId)), memberCount, mentors: mentors.map(row => ({ ...workspacePerson(people, row.mentorUserId), relationshipId: row.id })),
        plan: planContent(plan, project),
        progress: { papers: paperCounts.reduce((sum, row) => sum + row._count, 0), pendingScreening: paperCounts.filter(row => row.screeningStatus === "UNDECIDED" || row.screeningStatus === "MAYBE").reduce((sum, row) => sum + row._count, 0), included: paperCounts.find(row => row.screeningStatus === "INCLUDED")?._count ?? 0, evidence: Number(evidence[0]?.n ?? 0), gaps, questions: Array.isArray(plan.questions) ? plan.questions.length : 0 },
        attention: {
          overdueTasks,
          blockedTasks,
          mentorQuestions,
          mentorFeedback: Number(feedback[0]?.n ?? 0),
          reviewResponses,
          contributionFeedback: contributionFeedbackRows.length,
          contributionFeedbackItemId: contributionFeedbackRows.length === 1 ? contributionFeedbackRows[0]!.id : null,
        },
        pendingAttributions,
        myTasks: await taskDtos(context, myTasks),
        recentArtifacts: [...reports.map(row => ({ id: row.id, title: row.topic ?? "Research report", kind: "REPORT" as const, updatedAt: row.updatedAt.toISOString() })), ...manuscripts.map(row => ({ id: row.id, title: row.name, kind: "MANUSCRIPT" as const, updatedAt: row.updatedAt.toISOString() }))].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 3),
        nextMilestone: nextMilestone ? { id: nextMilestone.id, title: nextMilestone.title, description: nextMilestone.description, dueAt: nextMilestone.dueAt?.toISOString() ?? null, status: "PLANNED", version: nextMilestone.version } : null,
        activity: events.map(row => ({ id: row.id, type: row.type, actor: row.actorId ? workspacePerson(people, row.actorId) : null, createdAt: row.createdAt.toISOString(), entityKind: row.entityKind, entityId: row.entityId })),
        topContributors: [], // Retained response field for old clients; no ranking or activity shares.
      };
    });
  },
  async stage(projectId: string, actorId: string, input: { expectedVersion: number; stage: ResearchStage | null }) {
    return withWorkspace(projectId, actorId, { write: true, owner: true }, async context => {
      expectWorkspaceVersion(context.project.version, input.expectedVersion);
      if (context.project.researchStage === input.stage) return { version: context.project.version };
      const promoteToActive = context.project.status === "PLANNING" && Boolean(input.stage && input.stage !== "DISCOVERY");
      const project = await context.tx.project.update({
        where: { id: context.project.id },
        data: {
          researchStage: input.stage,
          ...(promoteToActive ? { status: "ACTIVE" } : {}),
          version: { increment: 1 },
        },
      });
      await workspaceEvent(context, "RESEARCH_STAGE_CHANGED", "PROJECT", project.id, {
        previous: context.project.researchStage,
        stage: input.stage,
        ...(promoteToActive ? { previousStatus: "PLANNING", status: "ACTIVE" } : {}),
      });
      return { version: project.version };
    });
  },
  async people(projectId: string, actorId: string, query: { q: string; page: number; pageSize: number }): Promise<WorkspacePage<WorkspacePerson>> {
    return withWorkspace(projectId, actorId, {}, async ({ tx, project, actorId: currentActorId }) => {
      const memberships = await tx.projectMember.findMany({ where: { projectId: project.id, status: "ACTIVE" }, select: { userId: true } });
      const where = {
        id: { in: [project.ownerId, ...memberships.map(row => row.userId)] },
        isActive: true,
        accountStatus: "ACTIVE",
        emailVerifiedAt: { not: null },
        ...(query.q ? {
          OR: [
            { fullName: { contains: query.q, mode: "insensitive" as const } },
            { email: { contains: query.q, mode: "insensitive" as const } },
          ],
        } : {}),
      };
      const [rows, total] = await Promise.all([
        tx.user.findMany({ where, select: { id: true, fullName: true, email: true }, take: query.pageSize, skip: (query.page - 1) * query.pageSize, orderBy: [{ fullName: "asc" }, { id: "asc" }] }),
        tx.user.count({ where }),
      ]);
      const canonical = await workspacePeople(tx, rows.map(row => row.id), currentActorId);
      return {
        items: rows.map(row => {
          const person = canonical.get(row.id);
          return {
            id: row.id,
            name: person?.name || row.fullName || "Researcher",
            ...(person?.avatarUrl ? { avatarUrl: person.avatarUrl } : {}),
            ...(row.email ? { email: row.email } : {}),
            ...(row.id === currentActorId ? { isSelf: true } : {}),
          };
        }),
        ...query,
        total,
        hasNext: query.page * query.pageSize < total,
      };
    });
  },
  async artifacts(projectId: string, actorId: string, kind: WorkspaceLink["kind"], q: string): Promise<WorkspaceLink[]> {
    return withWorkspace(projectId, actorId, {}, async ({ tx, project }) => {
      const query = { contains: q, mode: "insensitive" as const };
      switch (kind) {
        case "TEAM_MESSAGE": return (await tx.projectTeamMessage.findMany({ where: { projectId: project.id, threadId: null, isDeleted: false, content: query }, take: 50, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true, content: true } })).map(row => ({ kind, id: row.id, label: row.content.slice(0, 160) }));
        case "PAPER": case "SCREENING": {
          const rows = await tx.$queryRaw<Array<{ id: string; paper_id: string; title: string }>>`SELECT pp.id,pp.paper_id,p.title FROM project_papers pp JOIN papers p ON p.id=pp.paper_id WHERE pp.project_id=${project.id}::uuid AND p.title ILIKE ${"%" + q + "%"} ORDER BY pp.created_at DESC,pp.id LIMIT 50`;
          return rows.map(row => ({ kind, id: kind === "PAPER" ? row.paper_id : row.id, label: row.title }));
        }
        case "EVIDENCE": {
          const rows = await tx.$queryRaw<Array<{ id: string; label: string }>>`SELECT id,label FROM (
            SELECT e.id,left(e.claim,160) AS label,e.created_at FROM project_evidence_items e WHERE e.project_id=${project.id}::uuid AND e.claim ILIKE ${"%" + q + "%"}
            UNION ALL
            SELECT e.id,left(e.explanation,160) AS label,e.created_at FROM gap_evidence_records e JOIN research_gaps g ON g.id=e.gap_id WHERE g.project_id=${project.id}::uuid AND e.evidence_item_id IS NULL AND e.explanation ILIKE ${"%" + q + "%"}
          ) items ORDER BY created_at DESC,id LIMIT 50`;
          return rows.map(row => ({ ...row, kind }));
        }
        case "GAP": return (await tx.researchGap.findMany({ where: { projectId: project.id, title: query }, take: 50, orderBy: { updatedAt: "desc" }, select: { id: true, title: true } })).map(row => ({ kind, id: row.id, label: row.title }));
        case "REPORT": return (await tx.report.findMany({ where: { projectId: project.id, topic: query }, take: 50, orderBy: { updatedAt: "desc" }, select: { id: true, topic: true } })).map(row => ({ kind, id: row.id, label: row.topic ?? "Research report" }));
        case "TREND": return (await tx.projectTrendSnapshot.findMany({ where: { projectId: project.id, topic: query }, take: 50, orderBy: { createdAt: "desc" }, select: { id: true, topic: true, yearFrom: true, yearTo: true, verdict: true } })).map(row => ({ kind, id: row.id, label: `${row.topic} (${row.verdict}, ${row.yearFrom}-${row.yearTo})` }));
        case "MANUSCRIPT": return (await tx.draftWorkspace.findMany({ where: { projectId: project.id, writingMode: "LATEX", deletedAt: null, name: query }, take: 50, orderBy: [{ updatedAt: "desc" }, { id: "desc" }], select: { id: true, name: true } })).map(row => ({ kind, id: row.id, label: row.name }));
        case "MANUSCRIPT_SNAPSHOT": {
          const drafts = await tx.draftWorkspace.findMany({ where: { projectId: project.id, writingMode: "LATEX", deletedAt: null }, select: { id: true } });
          return (await tx.manuscriptSnapshot.findMany({ where: { projectId: project.id, workspaceId: { in: drafts.map(draft => draft.id) }, label: query }, take: 50, orderBy: { createdAt: "desc" }, select: { id: true, label: true } })).map(row => ({ ...row, kind }));
        }
        case "MENTOR_FEEDBACK": return (await tx.projectDiscussion.findMany({ where: { projectId: project.id, title: query, targetKind: { in: ["MANUSCRIPT_SNAPSHOT", "PLAN_REVISION"] }, mentorRelationshipId: { not: null } }, take: 50, orderBy: { createdAt: "desc" }, select: { id: true, title: true } })).map(row => ({ kind, id: row.id, label: row.title }));
        case "PLAN": { const plan = await tx.researchPlan.findUniqueOrThrow({ where: { projectId: project.id } }); return [{ kind, id: plan.id, label: project.title }]; }
        case "REVIEW_REQUEST": return (await tx.reviewRequest.findMany({ where: { projectId: project.id }, take: 50, orderBy: { createdAt: "desc" }, select: { id: true, status: true } })).map(row => ({ kind, id: row.id, label: row.status }));
        case "PLAN_REVISION": return (await tx.planRevision.findMany({ where: { projectId: project.id }, take: 50, orderBy: { version: "desc" }, select: { id: true, version: true } })).map(row => ({ kind, id: row.id, label: `v${row.version}` }));
        case "QUESTION": {
          const plan = await tx.researchPlan.findUniqueOrThrow({ where: { projectId: project.id } });
          const questions = plan.questions as unknown as Array<{ id: string; text: string }>;
          return questions.filter(question => question.text.toLocaleLowerCase().includes(q.toLocaleLowerCase())).map(question => ({ kind, id: question.id, label: question.text }));
        }
      }
    });
  },
  async artifactHref(projectId: string, actorId: string, link: WorkspaceLink) {
    return withWorkspace(projectId, actorId, {}, async context => {
      await assertWorkspaceLink(context, link);
      const base = `/projects/${context.project.id}`;
      if (link.kind === "MANUSCRIPT_SNAPSHOT") {
        const snapshot = await context.tx.manuscriptSnapshot.findUniqueOrThrow({ where: { id: link.id } });
        return { href: `${base}/manuscripts/${snapshot.workspaceId}?snapshot=${snapshot.id}` };
      }
      if (link.kind === "MENTOR_FEEDBACK") {
        const feedback = await context.tx.mentorFeedback.findFirst({ where: { id: link.id, projectId: context.project.id }, select: { id: true, accessId: true } });
        if (feedback) return { href: `${base}?tab=chat&channel=mentors&guidance=1&mentorAccess=${feedback.accessId}&feedback=${feedback.id}` };
        const thread = await context.tx.projectDiscussion.findUniqueOrThrow({ where: { id: link.id } });
        if (thread.targetKind === "MANUSCRIPT_SNAPSHOT") {
          const snapshot = await context.tx.manuscriptSnapshot.findFirstOrThrow({ where: { id: thread.targetId!, projectId: context.project.id } });
          return { href: `${base}/manuscripts/${snapshot.workspaceId}?snapshot=${snapshot.id}` };
        }
        return { href: `${base}?tab=discussions&thread=${thread.id}` };
      }
      if (link.kind === "TREND") return { href: `${base}?tab=overview&trend=${link.id}` };
      return { href: link.kind === "MANUSCRIPT" ? `${base}/manuscripts/${link.id}` : `${base}?tab=plan` };
    });
  },
};
