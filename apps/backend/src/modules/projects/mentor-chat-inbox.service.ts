import type { MentorChatConversation, MentorChatInbox, MentorChatInboxQuery } from "@trend/shared-types";
import { AppError } from "../../common/exceptions/app-error.js";
import { Prisma } from "../../generated/prisma/client.js";
import { parseDatabaseId } from "../../infrastructure/database/database-id.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { assertVerifiedLecturer } from "./academic-relationship-access.js";
import { mentorChatMessage } from "./mentor-chat-query.js";

type ConversationRow = {
  projectId: string;
  projectTitle: string;
  accessId: string;
  messageId: string | null;
  preview: string | null;
  createdAt: string | null;
  own: boolean | null;
  unreadCount: number;
  canWrite: boolean;
};

const PAGE_SIZE = 30;

export async function readMentorChatInbox(actorInput: string, query: MentorChatInboxQuery): Promise<MentorChatInbox> {
  const id = parseDatabaseId(actorInput);
  if (!id) throw AppError.unauthorized();
  return getPrisma().$transaction(async tx => {
    const actor = await tx.user.findUnique({
      where: id.kind === "uuid" ? { id: id.value } : { legacyMongoId: id.value },
      select: { id: true },
    });
    if (!actor) throw AppError.unauthorized();
    await assertVerifiedLecturer(tx, actor.id);
    const project = query.projectId ? parseDatabaseId(query.projectId) : null;
    const projectFilter = project
      ? (project.kind === "uuid" ? Prisma.sql`p.id = ${project.value}::uuid` : Prisma.sql`p.legacy_mongo_id = ${project.value}`)
      : null;
    const exactConversation = projectFilter && query.accessId
      ? Prisma.sql`AND a.id = ${query.accessId}::uuid AND ${projectFilter}`
      : projectFilter
        ? Prisma.sql`AND ${projectFilter}`
        : Prisma.empty;
    const titleFilter = query.q
      ? Prisma.sql`AND strpos(lower(s.project_title), lower(${query.q})) > 0`
      : Prisma.empty;
    const unreadFilter = query.unread === "true" ? Prisma.sql`AND s.unread_count > 0` : Prisma.empty;
    const page = query.page ?? 1;
    const [result] = await tx.$queryRaw<{ items: ConversationRow[]; totalUnread: number }[]>`
      WITH scope AS (
        SELECT a.id AS access_id, p.id AS project_id, p.title AS project_title,
          p.status <> 'ARCHIVED' AS can_write
        FROM mentor_access a
        JOIN mentor_relationships r ON r.id = a.relationship_id AND r.project_id = a.project_id
          AND r.mentor_user_id = a.mentor_user_id AND r.source_request_id = a.request_id AND r.status = 'ACTIVE'
        JOIN mentorship_requests invitation ON invitation.id = a.request_id AND invitation.project_id = a.project_id
          AND invitation.mentor_user_id = a.mentor_user_id AND invitation.status = 'ACCEPTED'
        JOIN projects p ON p.id = a.project_id AND p.deleted_at IS NULL
        WHERE a.mentor_user_id = ${actor.id}::uuid AND a.revoked_at IS NULL
          AND (a.expires_at IS NULL OR a.expires_at > now()) AND 'MENTOR_CHAT' = ANY(a.permissions)
          ${exactConversation}
      ), counts AS (
        SELECT s.*, unread.unread_count
        FROM scope s
        LEFT JOIN LATERAL (
          SELECT r.message_id, r.message_created_at
          FROM mentor_chat_reads r
          JOIN mentor_access a ON a.id = r.access_id
          WHERE a.project_id = s.project_id
            AND a.mentor_user_id = ${actor.id}::uuid
            AND a.relationship_id IS NOT NULL
            AND 'MENTOR_CHAT' = ANY(a.permissions)
            AND r.user_id = ${actor.id}::uuid
          ORDER BY r.message_created_at DESC, r.message_id DESC
          LIMIT 1
        ) cursor ON true
        CROSS JOIN LATERAL (
          SELECT count(*)::int AS unread_count
          FROM mentor_feedback f
          JOIN mentor_access a ON a.id = f.access_id
          WHERE f.project_id = s.project_id
            AND a.project_id = s.project_id
            AND a.mentor_user_id = ${actor.id}::uuid
            AND a.relationship_id IS NOT NULL
            AND 'MENTOR_CHAT' = ANY(a.permissions)
            AND f.author_id <> ${actor.id}::uuid
            AND (cursor.message_id IS NULL OR (f.created_at, f.id) > (cursor.message_created_at, cursor.message_id))
            AND ${mentorChatMessage}
        ) unread
      )
      SELECT (
        SELECT COALESCE(jsonb_agg(to_jsonb(page) ORDER BY page."createdAt" DESC NULLS LAST, page."projectTitle", page."accessId"), '[]'::jsonb)
        FROM (
          SELECT s.project_id AS "projectId", s.project_title AS "projectTitle", s.access_id AS "accessId",
            latest.id AS "messageId", latest.preview, latest.created_at AS "createdAt", latest.own,
            s.unread_count AS "unreadCount", s.can_write AS "canWrite"
          FROM counts s
          LEFT JOIN LATERAL (
            SELECT f.id, left(f.body, 160) AS preview, f.created_at, f.author_id = ${actor.id}::uuid AS own
            FROM mentor_feedback f
            JOIN mentor_access a ON a.id = f.access_id
            WHERE f.project_id = s.project_id
              AND a.project_id = s.project_id
              AND a.mentor_user_id = ${actor.id}::uuid
              AND a.relationship_id IS NOT NULL
              AND 'MENTOR_CHAT' = ANY(a.permissions)
              AND ${mentorChatMessage}
            ORDER BY f.created_at DESC, f.id DESC
            LIMIT 1
          ) latest ON true
          WHERE true ${titleFilter} ${unreadFilter}
          ORDER BY latest.created_at DESC NULLS LAST, s.project_title, s.access_id
          LIMIT ${PAGE_SIZE + 1} OFFSET ${(page - 1) * PAGE_SIZE}
        ) page
      ) AS items, COALESCE((SELECT sum(unread_count) FROM counts), 0)::int AS "totalUnread"
    `;
    const items = result!.items;
    return {
      items: items.slice(0, PAGE_SIZE).map(({ messageId, preview, createdAt, own, ...row }): MentorChatConversation => ({
        ...row,
        latestMessage: messageId && createdAt ? { id: messageId, preview: preview ?? "", createdAt: new Date(createdAt).toISOString(), own: own === true } : null,
      })),
      totalUnread: result!.totalUnread,
      page,
      hasNext: items.length > PAGE_SIZE,
    };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}
