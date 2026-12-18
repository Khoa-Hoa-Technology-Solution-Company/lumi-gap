import type { TrendTopicFollow, TrendVerdict } from "@trend/shared-types";
import { AppError } from "../../common/exceptions/app-error.js";
import { env } from "../../config/env.js";
import { parseDatabaseId } from "../../infrastructure/database/database-id.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { logger } from "../../infrastructure/logger.js";
import { notificationService } from "../notifications/notification.service.js";
import { notificationText, type NotificationLabelKey, type NotificationParamValue } from "../notifications/notification-messages.js";
import type { CreateTrendFollowBody } from "./dto/trends.schema.js";
import { shortId } from "./trend.openalex-client.js";
import { itScopeTopics } from "./trend.scope.js";
import { findUserId, trendService } from "./trend.service.js";

type FollowRow = Awaited<ReturnType<ReturnType<typeof getPrisma>["trendTopicFollow"]["findFirstOrThrow"]>>;

/** Followed topics are re-checked at most once in this interval, so a re-run of the job does not repeat work. */
const RECHECK_AFTER_MS = 20 * 60 * 60 * 1000;

/**
 * When the verdict method changed (IT-scope denominator, 15-year window, saturated and past-peak verdicts; spec
 * 2026-11-14). A baseline stored before this moment was computed with the earlier method, so a different verdict
 * now is not a change of the trend: the first check after it replaces the baseline without a notification.
 */
export const TREND_METHOD_SINCE = new Date("2026-11-17T00:00:00Z");

export const topicKey = (topic: string) => topic.trim().toLowerCase();

const VERDICT_LABEL = { rising: "trend.rising", saturated: "trend.saturated", past_peak: "trend.past_peak", declining: "trend.declining", stable: "trend.stable", insufficient: "trend.insufficient" } as const satisfies Record<TrendVerdict, NotificationLabelKey>;
/** A verdict as a translated word; a value this build does not know is shown as stored. */
function verdictParam(verdict: string): NotificationParamValue {
  return Object.prototype.hasOwnProperty.call(VERDICT_LABEL, verdict) ? { label: VERDICT_LABEL[verdict as TrendVerdict] } : verdict;
}

async function owner(userId: string) {
  const id = await findUserId(userId);
  if (!id) throw AppError.unauthorized();
  return id;
}

/** Ids and names of the topics of the IT scope, or null when OpenAlex cannot be asked (the label is then left out). */
async function scopeMembership(): Promise<{ ids: Set<string>; names: Set<string> } | null> {
  try {
    const topics = await itScopeTopics();
    return { ids: new Set(topics.map((topic) => topic.id)), names: new Set(topics.map((topic) => topicKey(topic.name))) };
  } catch (err) {
    logger.debug({ err }, "trend follow: scope membership unavailable");
    return null;
  }
}

function isInScope(row: FollowRow, scope: { ids: Set<string>; names: Set<string> }): boolean {
  return row.openalexTopicId ? scope.ids.has(shortId(row.openalexTopicId).toUpperCase()) : scope.names.has(row.topicKey);
}

function toDto(row: FollowRow, scope?: { ids: Set<string>; names: Set<string> } | null): TrendTopicFollow {
  return {
    ...(scope ? { inScope: isInScope(row, scope) } : {}),
    id: row.id,
    topic: row.topic,
    openalexTopicId: row.openalexTopicId ?? undefined,
    note: row.note ?? undefined,
    lastVerdict: (row.lastVerdict as TrendVerdict | null) ?? undefined,
    lastDataSource: (row.lastDataSource as TrendTopicFollow["lastDataSource"]) ?? undefined,
    lastCheckedAt: row.lastCheckedAt?.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}

/** The current verdict of a topic over the default window, or null when it cannot be computed (no data, OpenAlex down). */
async function currentVerdict(topic: string, openalexTopicId?: string | null) {
  try {
    const detail = await trendService.topic(topic, openalexTopicId ? { topicId: openalexTopicId } : {});
    const verdict = detail.statistics?.classification.verdict;
    return verdict ? { verdict, dataSource: detail.dataSource } : null;
  } catch (err) {
    logger.debug({ err, topic }, "trend follow: verdict unavailable");
    return null;
  }
}

export const trendFollowService = {
  async list(userId: string): Promise<TrendTopicFollow[]> {
    const rows = await getPrisma().trendTopicFollow.findMany({ where: { userId: await owner(userId) }, orderBy: { createdAt: "desc" } });
    // A topic outside the IT scope is still checked, against its own field; the list says so.
    const scope = rows.length > 0 ? await scopeMembership() : null;
    return rows.map((row) => toDto(row, scope));
  },

  async check(userId: string, topic: string): Promise<{ following: boolean; follow?: TrendTopicFollow }> {
    const row = await getPrisma().trendTopicFollow.findUnique({ where: { userId_topicKey: { userId: await owner(userId), topicKey: topicKey(topic) } } });
    return row ? { following: true, follow: toDto(row) } : { following: false };
  },

  async create(userId: string, input: CreateTrendFollowBody): Promise<TrendTopicFollow> {
    const id = await owner(userId), key = topicKey(input.topic);
    const prisma = getPrisma();
    if (await prisma.trendTopicFollow.findUnique({ where: { userId_topicKey: { userId: id, topicKey: key } }, select: { id: true } })) throw AppError.conflict("Topic is already followed");
    // The verdict at follow time is the baseline the daily check compares against.
    const baseline = await currentVerdict(input.topic, input.openalexTopicId);
    try {
      const row = await prisma.trendTopicFollow.create({
        data: { userId: id, topic: input.topic.trim(), topicKey: key, openalexTopicId: input.openalexTopicId ?? null, note: input.note?.trim() || null, lastVerdict: baseline?.verdict ?? null, lastDataSource: baseline?.dataSource ?? null, lastCheckedAt: baseline ? new Date() : null },
      });
      return toDto(row);
    } catch (error) {
      // A concurrent request (another tab or device) followed the topic while the baseline was being computed.
      if ((error as { code?: string }).code === "P2002") throw AppError.conflict("Topic is already followed");
      throw error;
    }
  },

  async remove(userId: string, followId: string): Promise<void> {
    const id = await owner(userId);
    const parsed = parseDatabaseId(followId);
    if (parsed?.kind !== "uuid") throw AppError.notFound("Followed topic not found");
    const row = await getPrisma().trendTopicFollow.findUnique({ where: { id: parsed.value } });
    if (!row || row.userId !== id) throw AppError.notFound("Followed topic not found");
    await getPrisma().trendTopicFollow.delete({ where: { id: row.id } });
  },

  /**
   * Re-computes the verdict of followed topics that were not checked recently and notifies followers whose
   * topic changed verdict. Each topic is computed once per run, however many users follow it. A topic whose
   * verdict cannot be computed keeps its previous verdict and is retried on the next run. A topic inside the IT
   * scope is measured against the scope, one outside it against its own field (trend.evidence.ts).
   */
  async checkFollowedTopics(now = new Date()): Promise<{ topics: number; changed: number }> {
    const prisma = getPrisma();
    const due = await prisma.trendTopicFollow.findMany({
      where: { OR: [{ lastCheckedAt: null }, { lastCheckedAt: { lt: new Date(now.getTime() - RECHECK_AFTER_MS) } }] },
      orderBy: { lastCheckedAt: { sort: "asc", nulls: "first" } },
      take: env.TREND_FOLLOW_CHECK_BATCH,
    });
    const byTopic = new Map<string, FollowRow[]>();
    for (const row of due) byTopic.set(row.topicKey, [...(byTopic.get(row.topicKey) ?? []), row]);
    let changed = 0;
    for (const rows of byTopic.values()) {
      const first = rows[0]!;
      const current = await currentVerdict(first.topic, rows.find((row) => row.openalexTopicId)?.openalexTopicId);
      if (!current) continue;
      for (const row of rows) {
        // A verdict from another data source (the local corpus while OpenAlex is down) is not comparable with the
        // baseline: an OpenAlex verdict replaces a local baseline silently, a local one only marks the row checked.
        if (row.lastVerdict && row.lastDataSource && row.lastDataSource !== current.dataSource) {
          const data = current.dataSource === "openalex" ? { lastVerdict: current.verdict, lastDataSource: current.dataSource, lastCheckedAt: now } : { lastCheckedAt: now };
          await prisma.trendTopicFollow.update({ where: { id: row.id }, data });
          continue;
        }
        // A baseline from before the method change is replaced silently (see TREND_METHOD_SINCE).
        if (row.lastVerdict && row.lastCheckedAt && row.lastCheckedAt < TREND_METHOD_SINCE) {
          await prisma.trendTopicFollow.update({ where: { id: row.id }, data: { lastVerdict: current.verdict, lastDataSource: current.dataSource, lastCheckedAt: now } });
          continue;
        }
        if (row.lastVerdict && row.lastVerdict !== current.verdict) {
          try {
            await notificationService.create({
              userId: row.userId,
              type: "TREND_VERDICT_CHANGED",
              ...notificationText("trends.verdict_changed", { topic: row.topic, verdict: verdictParam(current.verdict), previous: verdictParam(row.lastVerdict) }),
              // Keyed by the baseline, not the run date: a retry of a failed send reuses the notification row.
              eventKey: `TREND_VERDICT:${row.id}:${row.lastVerdict}:${current.verdict}:${row.lastCheckedAt?.toISOString() ?? "initial"}`,
              emailPayload: { topic: row.topic, openalexTopicId: row.openalexTopicId, from: row.lastVerdict, to: current.verdict },
            });
          } catch (err) {
            // Keep the old baseline so the next run detects the change again and retries the notification.
            logger.warn({ err, followId: row.id }, "trend follow: notification failed; will retry on the next run");
            continue;
          }
          changed++;
        }
        await prisma.trendTopicFollow.update({ where: { id: row.id }, data: { lastVerdict: current.verdict, lastDataSource: current.dataSource, lastCheckedAt: now } });
      }
    }
    return { topics: byTopic.size, changed };
  },
};
