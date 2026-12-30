import { Prisma } from "../../generated/prisma/client.js";
import { parseDatabaseId, publicDatabaseId } from "../../infrastructure/database/database-id.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { resolveCanonicalAvatarMap } from "../academic-profiles/canonical-avatar.js";
import {
  APPROVED_PDF_POINTS_SQL,
  APPROVED_PDF_WHERE_SQL,
  FORUM_ACCEPTED_ANSWER_POINTS,
  FORUM_LIKE_POINTS,
  FORUM_LIKE_POINTS_PER_ITEM_CAP,
  RATING_POINTS,
  REQUESTED_STATUSES,
} from "./points.service.js";

type RankingRow = {
  id: string;
  legacyMongoId: string | null;
  fullName: string;
  institution: string | null;
  role: string;
  academicProfileType: string | null;
  avatarUrl: string | null;
  credits: number;
  points: number;
  rank: number;
  uploadedPdfs: number;
  uploadCreditReward: number;
  ratingsGiven: number;
  forumAcceptedAnswers: number;
  forumLikesReceived: number;
  forumPoints: number;
  penaltyPoints: number;
};

// Count each rated paper once, include community-validated forum contributions,
// and keep all scoring rules aligned with points.service.
const rankedUsers = Prisma.sql`
  WITH uploads AS (
    SELECT uploaded_by_id AS user_id, SUM(${APPROVED_PDF_POINTS_SQL})::int AS reward, COUNT(*)::int AS count
    FROM papers
    WHERE uploaded_by_id IS NOT NULL
      AND ${APPROVED_PDF_WHERE_SQL}
    GROUP BY uploaded_by_id
  ), ratings AS (
    SELECT user_id, COUNT(DISTINCT paper_id)::int AS count
    FROM user_ratings
    WHERE paper_id IS NOT NULL
    GROUP BY user_id
  ), forum_accepted AS (
    SELECT fc.author_id AS user_id, COUNT(*)::int AS count
    FROM forum_posts fp
    INNER JOIN forum_comments fc ON fc.id = fp.accepted_comment_id
    WHERE fp.accepted_comment_id IS NOT NULL
      AND fp.status = 'active' AND fp.visibility_status = 'ACTIVE'
      AND fc.status = 'active' AND fc.visibility_status = 'ACTIVE'
      AND fc.author_id <> fp.author_id
    GROUP BY fc.author_id
  ), forum_likes AS (
    SELECT user_id, SUM(likes)::int AS likes, SUM(points)::int AS points
    FROM (
      SELECT author_id AS user_id,
             GREATEST(vote_score, 0)::int AS likes,
             LEAST(GREATEST(vote_score, 0) * ${FORUM_LIKE_POINTS}::int, ${FORUM_LIKE_POINTS_PER_ITEM_CAP}::int)::int AS points
      FROM forum_posts
      WHERE status = 'active' AND visibility_status = 'ACTIVE' AND vote_score > 0
      UNION ALL
      SELECT author_id AS user_id,
             GREATEST(vote_score, 0)::int AS likes,
             LEAST(GREATEST(vote_score, 0) * ${FORUM_LIKE_POINTS}::int, ${FORUM_LIKE_POINTS_PER_ITEM_CAP}::int)::int AS points
      FROM forum_comments
      WHERE status = 'active' AND visibility_status = 'ACTIVE' AND vote_score > 0
    ) item_likes
    GROUP BY user_id
  ), scores AS (
    SELECT u.id, u.legacy_mongo_id AS "legacyMongoId", u.full_name AS "fullName",
           u.institution, u.role, u.academic_profile_type AS "academicProfileType",
           u.avatar_url AS "avatarUrl", u.credits, u.penalty_points AS "penaltyPoints",
           COALESCE(uploads.count, 0) AS "uploadedPdfs",
           COALESCE(uploads.reward, 0) AS "uploadCreditReward",
           COALESCE(ratings.count, 0) AS "ratingsGiven",
           COALESCE(forum_accepted.count, 0) AS "forumAcceptedAnswers",
           COALESCE(forum_likes.likes, 0) AS "forumLikesReceived",
           (COALESCE(forum_accepted.count, 0) * ${FORUM_ACCEPTED_ANSWER_POINTS}::int + COALESCE(forum_likes.points, 0))::int AS "forumPoints",
           GREATEST(
             0,
             COALESCE(uploads.reward, 0)
               + COALESCE(ratings.count, 0) * ${RATING_POINTS}::int
               + COALESCE(forum_accepted.count, 0) * ${FORUM_ACCEPTED_ANSWER_POINTS}::int
               + COALESCE(forum_likes.points, 0)
               - u.penalty_points
           ) AS points
    FROM users u
    LEFT JOIN uploads ON uploads.user_id = u.id
    LEFT JOIN ratings ON ratings.user_id = u.id
    LEFT JOIN forum_accepted ON forum_accepted.user_id = u.id
    LEFT JOIN forum_likes ON forum_likes.user_id = u.id
    WHERE u.is_active AND u.account_status = 'ACTIVE' AND u.role <> 'admin' AND u.system_role <> 'ADMIN'
  ), ranked AS (
    SELECT scores.*, RANK() OVER (ORDER BY points DESC)::int AS rank
    FROM scores
    WHERE points > 0
  )
`;

function rankingUser(row: RankingRow, avatarUrl: string | null) {
  return {
    id: publicDatabaseId(row),
    name: row.fullName,
    university: row.institution ?? "",
    role: row.academicProfileType ?? (["student", "researcher", "lecturer"].includes(row.role) ? row.role : undefined),
    avatarUrl,
  };
}

export async function listRankings(page: number, limit: number, viewerId?: string, db: Prisma.TransactionClient = getPrisma()) {
  // A single snapshot supplies the page and the total, including an empty board.
  const rows = await db.$queryRaw<Array<{
    total: number;
    page: number;
    entry: RankingRow | null;
  }>>(Prisma.sql`
    ${rankedUsers},
    summary AS (SELECT COUNT(*)::int AS total FROM ranked),
    pagination AS (
      SELECT total, LEAST(${page}::numeric, GREATEST(1, CEIL(total::numeric / ${limit}::int)::int))::int AS page
      FROM summary
    )
    SELECT pagination.total, pagination.page, to_jsonb(entry) AS entry
    FROM pagination
    LEFT JOIN LATERAL (
      SELECT ranked.*
      FROM ranked
      ORDER BY rank, "fullName", id
      LIMIT ${limit}
      OFFSET ((pagination.page - 1)::bigint * ${limit}::bigint)
    ) entry ON TRUE
    ORDER BY entry.rank, entry."fullName", entry.id
  `);

  const entries = rows.flatMap(({ entry }) => entry ? [entry] : []);
  const avatars = await resolveCanonicalAvatarMap(entries, { viewerId, db });
  const total = rows[0]!.total;
  return {
    data: entries.map((row) => ({
      ...rankingUser(row, avatars.get(row.id) ?? null),
      rank: row.rank,
      points: row.points,
      credits: row.credits,
    })),
    meta: { page: rows[0]!.page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  };
}

export async function getMyRanking(userId: string, db: Prisma.TransactionClient = getPrisma()) {
  const parsed = parseDatabaseId(userId);
  if (!parsed) return null;
  const identity = parsed.kind === "uuid"
    ? Prisma.sql`ranked.id = ${parsed.value}::uuid`
    : Prisma.sql`ranked."legacyMongoId" = ${parsed.value}`;
  const [row] = await db.$queryRaw<Array<RankingRow & { requestedPapers: number }>>(Prisma.sql`
    ${rankedUsers}
    SELECT ranked.*, (
      SELECT COUNT(*)::int FROM papers
      WHERE requested_by_id = ranked.id AND paper_status IN (${Prisma.join(REQUESTED_STATUSES)})
    ) AS "requestedPapers"
    FROM ranked
    WHERE ${identity}
  `);
  if (!row) return null;
  const avatars = await resolveCanonicalAvatarMap([row], { viewerId: userId, db });
  return {
    rank: row.rank,
    user: rankingUser(row, avatars.get(row.id) ?? null),
    stats: {
      points: row.points,
      uploadedPdfs: row.uploadedPdfs,
      uploadCreditReward: row.uploadCreditReward,
      ratingsGiven: row.ratingsGiven,
      requestedPapers: row.requestedPapers,
      forumAcceptedAnswers: row.forumAcceptedAnswers,
      forumLikesReceived: row.forumLikesReceived,
      forumPoints: row.forumPoints,
      penaltyPoints: row.penaltyPoints,
    },
  };
}
