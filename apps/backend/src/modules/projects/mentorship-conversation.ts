import { Prisma } from "../../generated/prisma/client.js";
import type { MentorshipConversationPage, MentorshipRequestMessageItem } from "@trend/shared-types";
import { AppError } from "../../common/exceptions/app-error.js";
import { publicDatabaseId } from "../../infrastructure/database/database-id.js";
import { resolveCanonicalAvatarMap } from "../academic-profiles/canonical-avatar.js";

type Db = Prisma.TransactionClient;
type Request = { id: string; projectId: string; mentorUserId: string };

/** Follow only linked revisions with the same project and participants; UNION also breaks cycles. */
export async function invitationVersionIds(db: Db, request: Request, ownerId: string): Promise<string[]> {
  const versions = await db.$queryRaw<{ id: string }[]>`WITH RECURSIVE ancestors AS (
    SELECT id, previous_request_id FROM mentorship_requests
    WHERE id=${request.id}::uuid AND project_id=${request.projectId}::uuid AND mentor_user_id=${request.mentorUserId}::uuid
    UNION
    SELECT previous.id, previous.previous_request_id FROM mentorship_requests previous
    JOIN ancestors current ON previous.id=current.previous_request_id
    WHERE previous.project_id=${request.projectId}::uuid AND previous.mentor_user_id=${request.mentorUserId}::uuid
      AND previous.requested_by IN (${ownerId}::uuid, ${request.mentorUserId}::uuid)
  ), revisions AS (
    SELECT id, previous_request_id FROM ancestors
    UNION
    SELECT next.id, next.previous_request_id FROM mentorship_requests next JOIN revisions previous ON next.previous_request_id=previous.id
    WHERE next.project_id=${request.projectId}::uuid AND next.mentor_user_id=${request.mentorUserId}::uuid
      AND next.requested_by IN (${ownerId}::uuid, ${request.mentorUserId}::uuid)
  ) SELECT id::text FROM revisions`;
  return versions.map(row => row.id);
}

export async function invitationMessagePage(db: Db, request: Request, ownerId: string, input: { before?: string; limit?: number; viewerId?: string } = {}): Promise<MentorshipConversationPage> {
  const ids = await invitationVersionIds(db, request, ownerId);
  const where = { projectId: request.projectId, requestId: { in: ids }, authorId: { in: [ownerId, request.mentorUserId] } };
  const cursor = input.before ? await db.mentorshipRequestMessage.findFirst({ where: { ...where, id: input.before }, select: { id: true, createdAt: true } }) : null;
  if (input.before && !cursor) throw AppError.notFound("Conversation cursor not found");
  const limit = Math.max(1, Math.min(input.limit ?? 30, 50));
  const [rows, total, latest, users] = await Promise.all([
    db.mentorshipRequestMessage.findMany({ where: { ...where, ...(cursor ? { OR: [{ createdAt: { lt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { lt: cursor.id } }] } : {}) }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: limit + 1 }),
    db.mentorshipRequestMessage.count({ where }),
    db.mentorshipRequest.findFirst({ where: { id: { in: ids } }, orderBy: [{ proposalVersion: "desc" }, { createdAt: "desc" }, { id: "desc" }], select: { id: true } }),
    db.user.findMany({ where: { id: { in: [ownerId, request.mentorUserId] } }, select: { id: true, legacyMongoId: true, fullName: true, avatarUrl: true } }),
  ]);
  const avatarById = await resolveCanonicalAvatarMap(users, { viewerId: input.viewerId, authenticatedViewer: true, db });
  const usersById = new Map(users.map(user => [user.id, { ...user, avatarUrl: avatarById.get(user.id) ?? null }]));
  const items: MentorshipRequestMessageItem[] = rows.slice(0, limit).reverse().map(row => {
    const author = usersById.get(row.authorId);
    return {
      id: row.id, requestId: row.requestId,
      authorId: publicDatabaseId({ id: row.authorId, legacyMongoId: author?.legacyMongoId }),
      authorName: author?.fullName ?? "Participant",
      ...(author?.avatarUrl ? { authorAvatarUrl: author.avatarUrl } : {}),
      authorRole: row.authorId === request.mentorUserId ? "LECTURER" : "OWNER", body: row.body, createdAt: row.createdAt.toISOString(),
    };
  });
  return { items, total, latestRequestId: latest?.id ?? request.id, nextCursor: rows.length > limit ? items[0]!.id : null };
}

/** Batch inbox previews. Message text is never projected for ordinary project members. */
export async function invitationConversationPreviews(db: Db, requestIds: string[], actorId: string) {
  if (!requestIds.length) return new Map<string, { total: number; latest: MentorshipRequestMessageItem }>();
  const rows = await db.$queryRaw<Array<{ root: string; id: string; requestId: string; authorId: string; legacyAuthorId: string | null; authorName: string; authorAvatarUrl: string | null; mentorId: string; body: string; createdAt: Date; total: bigint }>>(Prisma.sql`
    WITH RECURSIVE versions AS (
      SELECT r.id AS root, r.id, r.previous_request_id, r.project_id, r.mentor_user_id, p.owner_id
      FROM mentorship_requests r JOIN projects p ON p.id=r.project_id
      WHERE r.id IN (${Prisma.join(requestIds.map(id => Prisma.sql`${id}::uuid`))}) AND (${actorId}::uuid=p.owner_id OR ${actorId}::uuid=r.mentor_user_id)
      UNION
      SELECT v.root, r.id, r.previous_request_id, r.project_id, r.mentor_user_id, v.owner_id
      FROM versions v JOIN mentorship_requests r ON r.id=v.previous_request_id
      WHERE r.project_id=v.project_id AND r.mentor_user_id=v.mentor_user_id AND r.requested_by IN (v.owner_id,v.mentor_user_id)
    ), messages AS (
      SELECT v.root::text, m.id::text, m.request_id::text AS "requestId", m.author_id::text AS "authorId",
        u.legacy_mongo_id AS "legacyAuthorId", u.full_name AS "authorName", u.avatar_url AS "authorAvatarUrl",
        v.mentor_user_id::text AS "mentorId", m.body, m.created_at AS "createdAt",
        COUNT(*) OVER (PARTITION BY v.root) AS total, ROW_NUMBER() OVER (PARTITION BY v.root ORDER BY m.created_at DESC,m.id DESC) AS position
      FROM versions v JOIN mentorship_request_messages m ON m.request_id=v.id AND m.project_id=v.project_id AND m.author_id IN (v.owner_id,v.mentor_user_id)
      JOIN users u ON u.id=m.author_id
    ) SELECT * FROM messages WHERE position=1`);
  const avatarById = await resolveCanonicalAvatarMap(
    rows.map(row => ({ id: row.authorId, legacyMongoId: row.legacyAuthorId, avatarUrl: row.authorAvatarUrl })),
    { viewerId: actorId, authenticatedViewer: true, db },
  );
  return new Map(rows.map(row => {
    const resolvedAvatar = avatarById.get(row.authorId);
    return [row.root, { total: Number(row.total), latest: {
      id: row.id, requestId: row.requestId,
      authorId: publicDatabaseId({ id: row.authorId, legacyMongoId: row.legacyAuthorId }), authorName: row.authorName,
      ...(resolvedAvatar ? { authorAvatarUrl: resolvedAvatar } : {}),
      authorRole: row.authorId === row.mentorId ? "LECTURER" as const : "OWNER" as const, body: row.body, createdAt: row.createdAt.toISOString(),
    } }];
  }));
}
