import type { Request, Response } from "express";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { EMBEDDING_BACKLOG_JOB, embeddingQueue } from "../../infrastructure/queue.js";
import { backlogRunState, queueBacklogNow } from "../../infrastructure/queue-maintenance.js";
import { COMMUNITY_EMBEDDING_JOB } from "../communities/community-embedding.service.js";

const isPaperBacklog = (job: { name: string }) => job.name !== COMMUNITY_EMBEDDING_JOB;

/**
 * Thin HTTP layer for embedding. Triggering only ENQUEUES a BullMQ job and
 * returns immediately — the standalone worker (pnpm worker:embedding) does the
 * actual vectorisation.
 */
export const embeddingController = {
  async trigger(_req: Request, res: Response) {
    res.status(202).json({ success: true, data: await queueBacklogNow(embeddingQueue, "manual-embedding", EMBEDDING_BACKLOG_JOB) });
  },

  async status(_req: Request, res: Response) {
    const prisma = getPrisma();
    const [analyzable, embedded, run] = await Promise.all([
      prisma.paper.count({ where: { isAiAnalyzable: true } }),
      prisma.$queryRaw<Array<{ count: bigint }>>`
        SELECT COUNT(*)::bigint AS count
        FROM papers
        WHERE is_ai_analyzable = TRUE AND embedding IS NOT NULL
      `.then((rows) => Number(rows[0]?.count ?? 0)),
      // Queue state is best effort: the counts still answer when Redis is slow.
      backlogRunState(embeddingQueue, isPaperBacklog).catch(() => ({ active: false, nextRunAt: null })),
    ]);
    res.json({
      success: true,
      data: {
        analyzable,
        embedded,
        pending: analyzable - embedded,
        totalPapers: analyzable,
        embeddedPapers: embedded,
        pendingPapers: analyzable - embedded,
        isEmbeddingActive: run.active,
        nextRunAt: run.nextRunAt,
      },
    });
  },
};
