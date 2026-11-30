import type { TagDeleteBlocker, TagDeleteImpact, TagDeleteResult, TagStatus } from "@trend/shared-types";
import { AppError } from "../../common/exceptions/app-error.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { logger } from "../../infrastructure/logger.js";
import { auditService } from "../audit/audit.service.js";
import { invalidateTaxonomyDictionary } from "../taxonomy/query-tag-resolver.js";

/** Same states the campaign and backfill services treat as still working. */
const LIVE_CAMPAIGN_STATES = ["planned", "running", "paused"];
const LIVE_BACKFILL_STATES = ["queued", "running"];
/** topic_watches and topic_backfill_runs point at tags through target_kind/target_id, without a foreign key. */
const TARGET_KIND = "tag";

async function loadTag(id: string) {
  const tag = await getPrisma().tag.findUnique({ where: { id }, select: { id: true, name: true, slug: true, status: true } });
  if (!tag) throw AppError.notFound("Tag not found");
  return tag;
}

async function impactOf(tag: Awaited<ReturnType<typeof loadTag>>): Promise<TagDeleteImpact> {
  const prisma = getPrisma();
  const [bySource, rules, campaignsLive, campaignsTotal, watchesEnabled, watchesTotal, runsLive, runsTotal, suggestions] = await Promise.all([
    prisma.paperTag.groupBy({ by: ["source"], where: { tagId: tag.id }, _count: { _all: true } }),
    prisma.tagRule.count({ where: { tagId: tag.id } }),
    prisma.openAlexIngestCampaign.count({ where: { targetTagId: tag.id, state: { in: LIVE_CAMPAIGN_STATES } } }),
    prisma.openAlexIngestCampaign.count({ where: { targetTagId: tag.id } }),
    prisma.topicWatch.count({ where: { targetKind: TARGET_KIND, targetId: tag.id, enabled: true } }),
    prisma.topicWatch.count({ where: { targetKind: TARGET_KIND, targetId: tag.id } }),
    prisma.topicBackfillRun.count({ where: { targetKind: TARGET_KIND, targetId: tag.id, state: { in: LIVE_BACKFILL_STATES } } }),
    prisma.topicBackfillRun.count({ where: { targetKind: TARGET_KIND, targetId: tag.id } }),
    prisma.tagSuggestion.count({ where: { createdTagId: tag.id, status: "accepted" } }),
  ]);
  const count = (source: string) => bySource.find((row) => row.source === source)?._count._all ?? 0;

  const blockers: TagDeleteBlocker[] = [];
  if (tag.status !== "archived") blockers.push("NOT_ARCHIVED");
  if (campaignsLive > 0) blockers.push("LIVE_CAMPAIGN");
  if (runsLive > 0) blockers.push("LIVE_BACKFILL");

  return {
    tag: { ...tag, status: tag.status as TagStatus },
    papers: { rule: count("rule"), embedding: count("embedding"), manual: count("manual"), blocked: count("blocked") },
    rules,
    campaigns: { live: campaignsLive, total: campaignsTotal },
    watches: { enabled: watchesEnabled, total: watchesTotal },
    backfillRuns: { live: runsLive, total: runsTotal },
    suggestions,
    blockers,
    canDelete: blockers.length === 0,
  };
}

/**
 * Permanent deletion of a curated tag. Archiving stays the everyday, reversible action; this is for tags created by
 * mistake or replaced by another. Only an archived tag with no live campaign or import can go, and the admin must
 * type its name. Database cascades remove its rules and paper_tags and unlink campaigns; the rows that point at it
 * without a foreign key (watches, import runs) are removed here, and suggestions it absorbed return to the queue.
 */
export const tagDeleteService = {
  async impact(id: string): Promise<TagDeleteImpact> {
    return impactOf(await loadTag(id));
  },

  async deletePermanently(actorId: string | undefined, id: string, confirmName: string): Promise<TagDeleteResult> {
    const tag = await loadTag(id);
    if (confirmName.trim() !== tag.name.trim()) {
      throw AppError.badRequest("Type the tag name exactly to confirm the deletion");
    }
    const impact = await impactOf(tag);
    if (!impact.canDelete) {
      throw AppError.conflict("This tag cannot be deleted yet", { blockers: impact.blockers });
    }

    const result = await getPrisma().$transaction(async (tx) => {
      // Re-check inside the transaction: a campaign or import may have started since the preview.
      const [liveCampaigns, liveRuns, current] = await Promise.all([
        tx.openAlexIngestCampaign.count({ where: { targetTagId: id, state: { in: LIVE_CAMPAIGN_STATES } } }),
        tx.topicBackfillRun.count({ where: { targetKind: TARGET_KIND, targetId: id, state: { in: LIVE_BACKFILL_STATES } } }),
        tx.tag.findUnique({ where: { id }, select: { status: true } }),
      ]);
      if (!current) throw AppError.notFound("Tag not found");
      if (current.status !== "archived" || liveCampaigns || liveRuns) {
        throw AppError.conflict("This tag cannot be deleted yet; reload and try again");
      }
      const watches = await tx.topicWatch.deleteMany({ where: { targetKind: TARGET_KIND, targetId: id } });
      const runs = await tx.topicBackfillRun.deleteMany({ where: { targetKind: TARGET_KIND, targetId: id } });
      const reopened = await tx.tagSuggestion.updateMany({
        where: { createdTagId: id, status: "accepted" },
        data: { status: "pending", createdTagId: null, decidedById: null, decidedAt: null },
      });
      await tx.tag.delete({ where: { id } });
      return { watches: watches.count, runs: runs.count, reopened: reopened.count };
    });

    invalidateTaxonomyDictionary();
    const removedPaperTags = impact.papers.rule + impact.papers.embedding + impact.papers.manual + impact.papers.blocked;
    await auditService.log("tag.deleted", {
      userId: actorId,
      targetTableName: "tags",
      targetRecordId: id,
      details: {
        name: tag.name, slug: tag.slug, papers: impact.papers, rules: impact.rules,
        campaignsUnlinked: impact.campaigns.total, watches: result.watches, backfillRuns: result.runs, reopenedSuggestions: result.reopened,
      },
    });
    logger.info({ tagId: id, slug: tag.slug, removedPaperTags }, "tag deleted permanently");
    return {
      id,
      name: tag.name,
      removedPaperTags,
      removedWatches: result.watches,
      removedBackfillRuns: result.runs,
      reopenedSuggestions: result.reopened,
    };
  },
};
