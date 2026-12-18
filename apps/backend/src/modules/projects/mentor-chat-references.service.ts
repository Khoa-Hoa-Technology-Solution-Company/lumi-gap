import type { ProjectChatReference, ProjectChatReferenceCard } from "@trend/shared-types";
import { AppError } from "../../common/exceptions/app-error.js";
import { withWorkspace, type WorkspaceContext, type WorkspaceDb } from "./workspace-access.js";
import { canReadMentorShare, effectiveMentorAccess, mentorAccessEvent } from "./mentor-access.service.js";

type MentorAccessRow = NonNullable<Awaited<ReturnType<WorkspaceDb["mentorAccess"]["findFirst"]>>>;

const PAGE_SIZE = 30;
const ACTIVE_REVIEW_REQUEST_STATUSES = [
  "REQUESTED",
  "ACCEPTED",
  "IN_REVIEW",
  "RESUBMITTED",
  "REVISION_REQUESTED",
  "COMPLETED",
];

function isActiveRequest(req: { status: string; expiresAt: Date | null }) {
  return !(req.status === "REQUESTED" && req.expiresAt && req.expiresAt <= new Date());
}

function matchesSearch(q: string, ...fields: Array<string | null | undefined>) {
  if (!q) return true;
  const needle = q.toLowerCase();
  return fields.some(field => (field ?? "").toLowerCase().includes(needle));
}

function paginate<T>(items: T[], page: number, exactId?: string) {
  if (exactId) return items;
  const start = (page - 1) * PAGE_SIZE;
  return items.slice(start, start + PAGE_SIZE);
}

async function loadMentorReviewGrants(tx: WorkspaceDb, projectId: string, access: MentorAccessRow) {
  const assignments = await tx.reviewerAssignment.findMany({
    where: {
      mentorAccessId: access.id,
      reviewerId: access.mentorUserId,
      status: { in: ["assigned", "accepted", "completed"] },
    },
    select: { reviewRequestId: true, artifactRevisionId: true },
  });
  const requestIds = assignments.flatMap(a => (a.reviewRequestId ? [a.reviewRequestId] : []));
  if (!requestIds.length) return [];
  const requests = await tx.reviewRequest.findMany({
    where: {
      id: { in: requestIds },
      projectId,
      origin: "MENTOR_GUIDANCE",
      status: { in: ACTIVE_REVIEW_REQUEST_STATUSES },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      submissionId: true,
      artifactRevisionId: true,
      status: true,
      expiresAt: true,
      createdAt: true,
    },
  });
  return requests.filter(req =>
    isActiveRequest(req) &&
    assignments.some(a => a.reviewRequestId === req.id && a.artifactRevisionId === req.artifactRevisionId),
  );
}

async function hasChatMention(
  tx: WorkspaceDb,
  projectId: string,
  accessId: string,
  ref: ProjectChatReference,
): Promise<boolean> {
  const [row] = await tx.$queryRaw<{ found: number }[]>`
    SELECT 1 AS found
    FROM mentor_access_events e
    WHERE e.project_id = ${projectId}::uuid
      AND e.access_id = ${accessId}::uuid
      AND e.type = 'FEEDBACK_CREATED'
      AND e.details->'chatReference'->>'kind' = ${ref.kind}
      AND e.details->'chatReference'->>'id' = ${ref.id}
    LIMIT 1
  `;
  return Boolean(row);
}

async function teamReferenceChoices(
  c: WorkspaceContext,
  access: MentorAccessRow,
  kind: ProjectChatReference["kind"],
  q = "",
  page = 1,
  exactId?: string,
): Promise<ProjectChatReferenceCard[]> {
  const { tx, project } = c;
  const base = `/projects/${project.id}`;
  const pagination: { take?: number; skip?: number } = exactId ? {} : { take: PAGE_SIZE, skip: (page - 1) * PAGE_SIZE };

  if (kind === "PAPER") {
    const links = await tx.projectPaper.findMany({
      where: { projectId: project.id, ...(exactId ? { paperId: exactId } : {}) },
      select: { paperId: true },
    });
    const rows = await tx.paper.findMany({
      where: {
        id: { in: links.map(r => r.paperId) },
        ...(q ? { title: { contains: q, mode: "insensitive" } } : {}),
      },
      orderBy: [{ title: "asc" }, { id: "asc" }],
      ...pagination,
      select: { id: true, title: true, publicationYear: true, dataStatus: true },
    });
    const authors = rows.length
      ? await tx.paperAuthor.findMany({
          where: { paperId: { in: rows.map(r => r.id) } },
          orderBy: { position: "asc" },
          select: { paperId: true, displayName: true },
        })
      : [];
    return rows.map(r => ({
      kind,
      id: r.id,
      title: r.title,
      subtitle: [
        authors.filter(a => a.paperId === r.id).slice(0, 2).map(a => a.displayName).join(", "),
        r.publicationYear,
      ].filter(Boolean).join(" · "),
      href: `${base}?tab=papers&paper=${r.id}`,
      ...(r.dataStatus === "active" ? { paperHref: `/papers/${encodeURIComponent(r.id)}` } : {}),
    }));
  }

  if (kind === "TASK") {
    const rows = await tx.projectTask.findMany({
      where: {
        projectId: project.id,
        deletedAt: null,
        ...(exactId ? { id: exactId } : {}),
        ...(q ? { title: { contains: q, mode: "insensitive" } } : {}),
      },
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      ...pagination,
    });
    const users = rows.length
      ? await tx.user.findMany({
          where: { id: { in: rows.flatMap(r => (r.assigneeId ? [r.assigneeId] : [])) } },
          select: { id: true, fullName: true },
        })
      : [];
    return rows.map(r => ({
      kind,
      id: r.id,
      title: r.title,
      status: r.status,
      subtitle: users.find(u => u.id === r.assigneeId)?.fullName,
      href: `${base}?tab=tasks&task=${r.id}`,
    }));
  }

  if (kind === "MANUSCRIPT_SNAPSHOT") {
    const drafts = await tx.draftWorkspace.findMany({
      where: {
        projectId: project.id,
        deletedAt: null,
        writingMode: "LATEX",
        ...(q ? { name: { contains: q, mode: "insensitive" } } : {}),
      },
      select: { id: true, name: true, archivedAt: true },
    });
    const rows = drafts.length
      ? await tx.manuscriptSnapshot.findMany({
          where: {
            projectId: project.id,
            workspaceId: { in: drafts.map(d => d.id) },
            ...(exactId ? { id: exactId } : {}),
          },
          orderBy: [{ createdAt: "desc" }, { id: "asc" }],
          ...pagination,
          select: { id: true, workspaceId: true, label: true, sourceVersion: true },
        })
      : [];
    if (rows.length || !exactId) {
      return rows.map(r => {
        const draft = drafts.find(d => d.id === r.workspaceId)!;
        return {
          kind,
          id: r.id,
          title: draft.name,
          subtitle: r.label,
          version: r.sourceVersion,
          status: draft.archivedAt ? "ARCHIVED" : "SNAPSHOT",
          href: `${base}/manuscripts/${r.workspaceId}?snapshot=${r.id}`,
        };
      });
    }
    // Also resolve mentor-shared manuscript section references shared by the mentor in chat.
    const share = await tx.mentorResourceShare.findFirst({
      where: { id: exactId, projectId: project.id, accessId: access.id, kind: "MANUSCRIPT", revokedAt: null },
      select: { id: true, resourceId: true, title: true, sectionKey: true },
    });
    if (!share) return [];
    return [{
      kind,
      id: share.id,
      title: share.title,
      subtitle: share.sectionKey || undefined,
      status: "SNAPSHOT",
      href: `${base}/manuscripts/${share.resourceId}`,
    }];
  }

  const submissions = await tx.submission.findMany({
    where: { projectId: project.id, ...(q ? { title: { contains: q, mode: "insensitive" } } : {}) },
    select: { id: true, title: true, status: true },
  });
  const rows = submissions.length
    ? await tx.submissionRevision.findMany({
        where: {
          submissionId: { in: submissions.map(s => s.id) },
          ...(exactId ? { id: exactId } : {}),
        },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        ...pagination,
        select: { id: true, submissionId: true, revisionNumber: true },
      })
    : [];
  return rows.map(r => {
    const sub = submissions.find(s => s.id === r.submissionId)!;
    return {
      kind,
      id: r.id,
      title: sub.title,
      version: r.revisionNumber,
      status: sub.status,
      href: `${base}?tab=submissions&submission=${r.submissionId}&revision=${r.id}`,
    };
  });
}

async function mentorReferenceChoices(
  c: WorkspaceContext,
  access: MentorAccessRow,
  kind: ProjectChatReference["kind"],
  q = "",
  page = 1,
  exactId?: string,
  allowMentionFallback = false,
): Promise<ProjectChatReferenceCard[]> {
  const { tx, project } = c;
  const projectBase = `/mentor-workspace?view=project&projectId=${project.id}`;

  if (kind === "PAPER") {
    const shares = await tx.mentorResourceShare.findMany({
      where: {
        projectId: project.id,
        accessId: access.id,
        kind: "PAPER",
        revokedAt: null,
        ...(exactId ? { resourceId: exactId } : {}),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { id: true, resourceId: true, title: true, accessMode: true, kind: true },
    });
    const readableShares = shares.filter(s => canReadMentorShare(access, s));
    const uniqueByPaper = new Map<string, typeof readableShares[number]>();
    for (const share of readableShares) {
      if (!uniqueByPaper.has(share.resourceId)) uniqueByPaper.set(share.resourceId, share);
    }
    const paperIds = [...uniqueByPaper.keys()];
    if (!paperIds.length) return [];
    const [papers, authors] = await Promise.all([
      tx.paper.findMany({
        where: { id: { in: paperIds } },
        orderBy: [{ title: "asc" }, { id: "asc" }],
        select: { id: true, title: true, publicationYear: true, dataStatus: true },
      }),
      tx.paperAuthor.findMany({
        where: { paperId: { in: paperIds } },
        orderBy: { position: "asc" },
        select: { paperId: true, displayName: true },
      }),
    ]);
    const cards: ProjectChatReferenceCard[] = papers
      .filter(p => matchesSearch(q, p.title))
      .map(p => {
        const share = uniqueByPaper.get(p.id)!;
        return {
          kind,
          id: p.id,
          title: p.title,
          subtitle: [
            authors.filter(a => a.paperId === p.id).slice(0, 2).map(a => a.displayName).join(", "),
            p.publicationYear,
          ].filter(Boolean).join(" · "),
          href: `${projectBase}&tab=papers&mentorShare=${share.id}`,
          ...(p.dataStatus === "active" ? { paperHref: `/papers/${encodeURIComponent(p.id)}` } : {}),
        };
      });
    return paginate(cards, page, exactId);
  }

  if (kind === "TASK") {
    const [guidedFeedback, taskShares] = await Promise.all([
      tx.mentorFeedback.findMany({
        where: {
          projectId: project.id,
          accessId: access.id,
          status: { in: ["ACCEPTED", "RESOLVED", "ASSIGNED"] },
        },
        select: { id: true },
      }),
      tx.mentorResourceShare.findMany({
        where: { projectId: project.id, accessId: access.id, kind: "TASK", revokedAt: null },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { id: true, resourceId: true, kind: true, accessMode: true },
      }),
    ]);
    const guidedIds = guidedFeedback.map(f => f.id);
    const sharedTaskMap = new Map<string, string>();
    for (const share of taskShares) {
      if (canReadMentorShare(access, share) && !sharedTaskMap.has(share.resourceId)) {
        sharedTaskMap.set(share.resourceId, share.id);
      }
    }
    const sharedTaskIds = [...sharedTaskMap.keys()];
    const orFilters: object[] = [{ assigneeId: c.actorId }];
    if (guidedIds.length) orFilters.push({ targetKind: "MENTOR_FEEDBACK", targetId: { in: guidedIds } });
    if (sharedTaskIds.length) orFilters.push({ id: { in: sharedTaskIds } });

    const directRows = await tx.projectTask.findMany({
      where: {
        projectId: project.id,
        deletedAt: null,
        ...(exactId ? { id: exactId } : {}),
        ...(q ? { title: { contains: q, mode: "insensitive" } } : {}),
        OR: orFilters,
      },
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    });

    const formatTasks = async (rows: typeof directRows, allowHref: boolean): Promise<ProjectChatReferenceCard[]> => {
      const users = rows.length
        ? await tx.user.findMany({
            where: { id: { in: rows.flatMap(r => (r.assigneeId ? [r.assigneeId] : [])) } },
            select: { id: true, fullName: true },
          })
        : [];
      return rows.map(r => {
        let href = "";
        if (allowHref) {
          if (r.targetKind === "MENTOR_FEEDBACK" && r.targetId && guidedIds.includes(r.targetId)) {
            href = `${projectBase}&tab=chat&channel=mentors&guidance=1&guidanceSection=proposals&feedback=${r.targetId}`;
          } else if (r.assigneeId === c.actorId) {
            href = `${projectBase}&tab=tasks&workItem=TASK:${r.id}`;
          } else if (sharedTaskMap.has(r.id)) {
            href = `${projectBase}&tab=papers&mentorShare=${sharedTaskMap.get(r.id)!}`;
          }
        }
        return {
          kind,
          id: r.id,
          title: r.title,
          status: r.status,
          subtitle: users.find(u => u.id === r.assigneeId)?.fullName,
          href,
        };
      });
    };

    if (directRows.length || !exactId || !allowMentionFallback) {
      return paginate(await formatTasks(directRows, true), page, exactId);
    }
    if (!await hasChatMention(tx, project.id, access.id, { kind, id: exactId })) return [];
    const mentioned = await tx.projectTask.findFirst({
      where: { id: exactId, projectId: project.id, deletedAt: null },
    });
    return mentioned ? formatTasks([mentioned], false) : [];
  }

  if (kind === "MANUSCRIPT_SNAPSHOT") {
    const [grants, manuscriptShares] = await Promise.all([
      loadMentorReviewGrants(tx, project.id, access),
      tx.mentorResourceShare.findMany({
        where: { projectId: project.id, accessId: access.id, kind: "MANUSCRIPT", revokedAt: null },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { id: true, resourceId: true, title: true, sectionKey: true, kind: true, accessMode: true },
      }),
    ]);
    const readableShares = manuscriptShares.filter(s => canReadMentorShare(access, s));
    const revisionIds = grants.map(g => g.artifactRevisionId);
    const revisions = revisionIds.length
      ? await tx.submissionRevision.findMany({
          where: { id: { in: revisionIds }, manuscriptSnapshotId: { not: null } },
          select: { id: true, manuscriptSnapshotId: true },
        })
      : [];
    const snapshotToGrant = new Map<string, { requestId: string; revisionId: string }>();
    for (const grant of grants) {
      const rev = revisions.find(r => r.id === grant.artifactRevisionId);
      if (rev?.manuscriptSnapshotId && !snapshotToGrant.has(rev.manuscriptSnapshotId)) {
        snapshotToGrant.set(rev.manuscriptSnapshotId, { requestId: grant.id, revisionId: rev.id });
      }
    }

    const cards: ProjectChatReferenceCard[] = [];
    const grantedSnapshotIds = [...snapshotToGrant.keys()];
    if (grantedSnapshotIds.length) {
      const snapshots = await tx.manuscriptSnapshot.findMany({
        where: {
          projectId: project.id,
          id: exactId ? (grantedSnapshotIds.includes(exactId) ? exactId : { in: [] }) : { in: grantedSnapshotIds },
        },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        select: { id: true, workspaceId: true, label: true, sourceVersion: true },
      });
      const drafts = snapshots.length
        ? await tx.draftWorkspace.findMany({
            where: { id: { in: snapshots.map(s => s.workspaceId) }, projectId: project.id, deletedAt: null },
            select: { id: true, name: true, archivedAt: true },
          })
        : [];
      for (const snap of snapshots) {
        const draft = drafts.find(d => d.id === snap.workspaceId);
        if (!draft || !matchesSearch(q, draft.name, snap.label)) continue;
        const grant = snapshotToGrant.get(snap.id)!;
        cards.push({
          kind,
          id: snap.id,
          title: draft.name,
          subtitle: snap.label,
          version: snap.sourceVersion,
          status: draft.archivedAt ? "ARCHIVED" : "SNAPSHOT",
          href: `/mentor-workspace?view=manuscript&requestId=${grant.requestId}&revisionId=${grant.revisionId}&reader=1`,
        });
      }
    }

    for (const share of readableShares) {
      if (exactId && share.id !== exactId) continue;
      if (!matchesSearch(q, share.title, share.sectionKey)) continue;
      cards.push({
        kind,
        id: share.id,
        title: share.title,
        subtitle: share.sectionKey || undefined,
        status: "SNAPSHOT",
        href: `${projectBase}&tab=papers&mentorShare=${share.id}`,
      });
    }

    if (cards.length || !exactId || !allowMentionFallback) {
      return paginate(cards, page, exactId);
    }
    if (!await hasChatMention(tx, project.id, access.id, { kind, id: exactId })) return [];
    const snapshot = await tx.manuscriptSnapshot.findFirst({
      where: { id: exactId, projectId: project.id },
      select: { id: true, workspaceId: true, label: true, sourceVersion: true },
    });
    if (!snapshot) return [];
    const draft = await tx.draftWorkspace.findFirst({
      where: { id: snapshot.workspaceId, projectId: project.id, deletedAt: null },
      select: { id: true, name: true, archivedAt: true },
    });
    if (!draft) return [];
    const matchingShare = readableShares.find(s => s.resourceId === draft.id);
    return [{
      kind,
      id: snapshot.id,
      title: draft.name,
      subtitle: snapshot.label,
      version: snapshot.sourceVersion,
      status: draft.archivedAt ? "ARCHIVED" : "SNAPSHOT",
      href: matchingShare ? `${projectBase}&tab=papers&mentorShare=${matchingShare.id}` : "",
    }];
  }

  // SUBMISSION_REVISION
  const [grants, submissionShares] = await Promise.all([
    loadMentorReviewGrants(tx, project.id, access),
    tx.mentorResourceShare.findMany({
      where: { projectId: project.id, accessId: access.id, kind: "SUBMISSION", revokedAt: null },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { id: true, resourceId: true, kind: true, accessMode: true },
    }),
  ]);
  const readableSubmissionShareBySubId = new Map<string, string>();
  for (const share of submissionShares) {
    if (canReadMentorShare(access, share) && !readableSubmissionShareBySubId.has(share.resourceId)) {
      readableSubmissionShareBySubId.set(share.resourceId, share.id);
    }
  }
  const grantByRevisionId = new Map<string, typeof grants[number]>();
  for (const grant of grants) {
    if (!grantByRevisionId.has(grant.artifactRevisionId)) grantByRevisionId.set(grant.artifactRevisionId, grant);
  }
  const grantedRevisionIds = [...grantByRevisionId.keys()];
  const sharedSubIds = [...readableSubmissionShareBySubId.keys()];

  const directRevisions = (grantedRevisionIds.length || sharedSubIds.length)
    ? await tx.submissionRevision.findMany({
        where: {
          ...(exactId ? { id: exactId } : {}),
          OR: [
            ...(grantedRevisionIds.length ? [{ id: { in: grantedRevisionIds } }] : []),
            ...(sharedSubIds.length ? [{ submissionId: { in: sharedSubIds } }] : []),
          ],
        },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        select: { id: true, submissionId: true, revisionNumber: true },
      })
    : [];
  const subIds = [...new Set(directRevisions.map(r => r.submissionId))];
  const subs = subIds.length
    ? await tx.submission.findMany({
        where: { id: { in: subIds }, projectId: project.id },
        select: { id: true, title: true, status: true },
      })
    : [];
  const subMap = new Map(subs.map(s => [s.id, s]));
  const directCards: ProjectChatReferenceCard[] = directRevisions.flatMap(rev => {
    const sub = subMap.get(rev.submissionId);
    if (!sub || !matchesSearch(q, sub.title)) return [];
    const grant = grantByRevisionId.get(rev.id);
    const shareId = readableSubmissionShareBySubId.get(sub.id);
    const href = grant
      ? `/mentor-workspace?view=manuscript&requestId=${grant.id}&revisionId=${rev.id}&reader=1`
      : shareId
        ? `${projectBase}&tab=papers&mentorShare=${shareId}`
        : "";
    return [{
      kind,
      id: rev.id,
      title: sub.title,
      version: rev.revisionNumber,
      status: sub.status,
      href,
    }];
  });

  if (directCards.length || !exactId || !allowMentionFallback) {
    return paginate(directCards, page, exactId);
  }
  if (!await hasChatMention(tx, project.id, access.id, { kind, id: exactId })) return [];
  const rev = await tx.submissionRevision.findFirst({
    where: { id: exactId },
    select: { id: true, submissionId: true, revisionNumber: true },
  });
  if (!rev) return [];
  const sub = await tx.submission.findFirst({
    where: { id: rev.submissionId, projectId: project.id },
    select: { id: true, title: true, status: true },
  });
  if (!sub) return [];
  return [{
    kind,
    id: rev.id,
    title: sub.title,
    version: rev.revisionNumber,
    status: sub.status,
    href: "",
  }];
}

async function resolveScopedAccess(c: WorkspaceContext, accessId: string) {
  const row = await c.tx.mentorAccess.findFirst({ where: { id: accessId, projectId: c.project.id } });
  if (!row || (!c.role && (row.mentorUserId !== c.actorId || !await effectiveMentorAccess(c.tx, row)))) {
    throw AppError.notFound("Không có quyền truy cập cố vấn này");
  }
  if (!row.permissions.includes("MENTOR_CHAT")) {
    throw AppError.forbidden("Mentor messaging is not enabled for this channel.");
  }
  return row;
}

/**
 * Validates that the current sender can attach `ref` to a mentor chat message.
 * When a team member shares a project PAPER in mentor chat that has not yet been
 * shared with this mentor, creates an auditable, revocable VIEW share in the same
 * transaction so the mentor can immediately open the shared paper.
 */
export async function assertMentorChatReference(
  c: WorkspaceContext,
  access: MentorAccessRow,
  ref: ProjectChatReference,
): Promise<ProjectChatReferenceCard> {
  if (!c.role) {
    const cards = await mentorReferenceChoices(c, access, ref.kind, "", 1, ref.id, false);
    const match = cards[0];
    if (!match) throw AppError.notFound("Research reference is unavailable");
    return match;
  }

  const cards = await teamReferenceChoices(c, access, ref.kind, "", 1, ref.id);
  const match = cards[0];
  if (!match) throw AppError.notFound("Research reference is unavailable");

  if (ref.kind === "PAPER") {
    const existing = await c.tx.mentorResourceShare.findFirst({
      where: {
        accessId: access.id,
        projectId: c.project.id,
        kind: "PAPER",
        resourceId: ref.id,
        sectionKey: "",
        revokedAt: null,
      },
      select: { id: true },
    });
    if (!existing) {
      const activeCount = await c.tx.mentorResourceShare.count({
        where: { accessId: access.id, revokedAt: null },
      });
      if (activeCount >= 100) {
        throw AppError.conflict("Tối đa 100 tài liệu đang chia sẻ cho mỗi cố vấn");
      }
      const [paper, sourceFile] = await Promise.all([
        c.tx.paper.findUniqueOrThrow({
          where: { id: ref.id },
          select: { title: true, abstractText: true, doi: true },
        }),
        c.tx.projectPaperFile.findFirst({
          where: { projectId: c.project.id, paperId: ref.id },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          select: { id: true },
        }),
      ]);
      const share = await c.tx.mentorResourceShare.create({
        data: {
          projectId: c.project.id,
          accessId: access.id,
          kind: "PAPER",
          resourceId: ref.id,
          sectionKey: "",
          sharedById: c.actorId,
          sourceFileId: sourceFile?.id ?? null,
          accessMode: "VIEW",
          title: paper.title.slice(0, 240),
          content: [paper.abstractText, paper.doi].filter(Boolean).join("\n\n").slice(0, 50000) || paper.title.slice(0, 50000),
        },
      });
      await c.tx.mentorAccess.update({
        where: { id: access.id },
        data: { version: { increment: 1 } },
      });
      await mentorAccessEvent(c.tx, access, c.actorId, "RESOURCE_SHARED", {
        shareId: share.id,
        kind: "PAPER",
        resourceId: ref.id,
        previous: null,
        next: "VIEW",
        source: "MENTOR_CHAT",
      });
    }
  }

  return match;
}

export const mentorChatReferences = {
  list(projectId: string, actorId: string, accessId: string, kind: ProjectChatReference["kind"], q: string, page: number) {
    return withWorkspace(projectId, actorId, { mentor: true, mentorScope: "SHARED_RESOURCES" }, async c => {
      const access = await resolveScopedAccess(c, accessId);
      return c.role
        ? teamReferenceChoices(c, access, kind, q, page)
        : mentorReferenceChoices(c, access, kind, q, page, undefined, false);
    });
  },
  resolve(projectId: string, actorId: string, accessId: string, ref: ProjectChatReference) {
    return withWorkspace(projectId, actorId, { mentor: true, mentorScope: "SHARED_RESOURCES" }, async c => {
      const access = await resolveScopedAccess(c, accessId);
      const cards = c.role
        ? await teamReferenceChoices(c, access, ref.kind, "", 1, ref.id)
        : await mentorReferenceChoices(c, access, ref.kind, "", 1, ref.id, true);
      const result = cards[0];
      if (!result) throw AppError.notFound("Research reference is unavailable");
      return result;
    });
  },
};
