import type { TrendListScope, TrendPersonalGroup } from "@trend/shared-types";
import type { NextFunction, Request, Response } from "express";
import { TREND_FORECAST_JOB, trendForecastQueue } from "../../infrastructure/queue.js";
import { trendForecastService } from "./trend-forecast.service.js";
import { trendFollowService } from "./trend-follow.service.js";
import { getPersonalScope } from "./trend.profile-scope.js";
import { trendService } from "./trend.service.js";
import {
  CreateTrendFollowSchema,
  TrendExplainHistoryQuerySchema,
  TrendFollowCheckQuerySchema,
  TrendForecastExplainBodySchema,
  TrendForecastQuerySchema,
  TopicTrendQuerySchema,
  TrendCompareQuerySchema,
  TrendExplainBodySchema,
  TrendPeriodsQuerySchema,
  TrendEmergingQuerySchema,
  TrendRelationshipQuerySchema,
  TrendTopicCandidatesQuerySchema,
  TrendsOverviewQuerySchema,
} from "./dto/trends.schema.js";

/** Topics to keep for scope=mine, and the scope the answer really has; nothing for a request that did not ask. */
async function personalList(scope: TrendListScope | undefined, field: string | undefined, subject: string | undefined): Promise<{ onlyTopicIds?: string[]; groups?: TrendPersonalGroup[]; listScope?: TrendListScope }> {
  if (scope !== "mine") return {};
  const personal = await getPersonalScope(subject);
  if (personal.status !== "matched") return { listScope: "all" };
  // A field that left the profile since the page was opened shows all of the caller's fields again.
  const group = field ? personal.groups.find((item) => item.name === field) : undefined;
  return { onlyTopicIds: group?.topicIds ?? personal.topicIds, groups: group ? [group] : personal.groups, listScope: "mine" };
}

/**
 * Trends endpoints. Query is parsed inline (not via the validate() middleware)
 * because Express 5 makes `req.query` a read-only getter — reassigning throws.
 */
export const trendController = {
  /** GET /api/v1/trends?yearFrom=&yearTo=&limit=&minPapers=&sortBy=&scope=mine */
  async overview(req: Request, res: Response, next: NextFunction) {
    const parsed = TrendsOverviewQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      next(parsed.error);
      return;
    }

    const { scope, field, ...query } = parsed.data;
    const { onlyTopicIds, listScope } = await personalList(scope, field, req.user?.sub);
    const data = await trendService.overview(query, onlyTopicIds);
    res.json({ success: true, data: listScope ? { ...data, listScope } : data });
  },

  /** GET /api/v1/trends/my-fields — the topics the caller's academic profile stands for. */
  async myFields(req: Request, res: Response) {
    res.json({ success: true, data: await getPersonalScope(req.user?.sub) });
  },

  /** GET /api/v1/trends/periods?granularity=month|quarter&window=rolling|year-to-date&periods= */
  async periods(req: Request, res: Response, next: NextFunction) {
    const parsed = TrendPeriodsQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      next(parsed.error);
      return;
    }

    const data = await trendService.periods(parsed.data);
    res.json({ success: true, data });
  },

  /** GET /api/v1/trends/:topic?yearFrom=&yearTo=   (:topic is URL-encoded) */
  async topic(req: Request, res: Response, next: NextFunction) {
    const parsed = TopicTrendQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      next(parsed.error);
      return;
    }

    const data = await trendService.topic(req.params.topic as string, parsed.data);
    res.json({ success: true, data });
  },

  /** GET /api/v1/trends/compare?topics=a,b&yearFrom=&yearTo= */
  async compare(req: Request, res: Response, next: NextFunction) {
    const parsed = TrendCompareQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      next(parsed.error);
      return;
    }

    const data = await trendService.compare(parsed.data);
    res.json({ success: true, data });
  },

  /** GET /api/v1/trends/topic-candidates?q=nlp&yearFrom=&yearTo= */
  async topicCandidates(req: Request, res: Response, next: NextFunction) {
    const parsed = TrendTopicCandidatesQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      next(parsed.error);
      return;
    }

    const data = await trendService.topicCandidates(parsed.data);
    res.json({ success: true, data });
  },

  /** GET /api/v1/trends/emerging?limit=10 — emerging keyword signals of the IT scope. */
  async emerging(req: Request, res: Response, next: NextFunction) {
    const parsed = TrendEmergingQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      next(parsed.error);
      return;
    }

    const data = await trendService.emerging(parsed.data);
    res.json({ success: true, data });
  },

  /** GET /api/v1/trends/relationships?topic=a&limit=12&yearFrom=&yearTo= */
  async relationships(req: Request, res: Response, next: NextFunction) {
    const parsed = TrendRelationshipQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      next(parsed.error);
      return;
    }

    const data = await trendService.relationships(parsed.data);
    res.json({ success: true, data });
  },

  /** POST /api/v1/trends/explain — AI explanation grounded in trend aggregate data. */
  async explain(req: Request, res: Response, next: NextFunction) {
    const parsed = TrendExplainBodySchema.safeParse(req.body);
    if (!parsed.success) {
      next(parsed.error);
      return;
    }

    const data = await trendService.explain(parsed.data, req.user?.emailVerified ? req.user.sub : undefined);
    res.json({ success: true, data });
  },

  /** GET /api/v1/trends/explain/history — user's saved explain runs. */
  async explainHistory(req: Request, res: Response, next: NextFunction) {
    const parsed = TrendExplainHistoryQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      next(parsed.error);
      return;
    }

    const data = await trendService.explainHistory(req.user!.sub, parsed.data);
    res.json({ success: true, data });
  },
  /** GET /api/v1/trends/follows — topics the user follows. */
  async listFollows(req: Request, res: Response) {
    res.json({ success: true, data: await trendFollowService.list(req.user!.sub) });
  },

  /** GET /api/v1/trends/follows/check?topic= */
  async checkFollow(req: Request, res: Response, next: NextFunction) {
    const parsed = TrendFollowCheckQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      next(parsed.error);
      return;
    }

    res.json({ success: true, data: await trendFollowService.check(req.user!.sub, parsed.data.topic) });
  },

  /** POST /api/v1/trends/follows — follow a topic; the current verdict becomes the baseline. */
  async createFollow(req: Request, res: Response, next: NextFunction) {
    const parsed = CreateTrendFollowSchema.safeParse(req.body);
    if (!parsed.success) {
      next(parsed.error);
      return;
    }

    res.status(201).json({ success: true, data: await trendFollowService.create(req.user!.sub, parsed.data) });
  },

  /** DELETE /api/v1/trends/follows/:id */
  async deleteFollow(req: Request, res: Response) {
    await trendFollowService.remove(req.user!.sub, req.params.id as string);
    res.json({ success: true, data: { ok: true } });
  },

  /** GET /api/v1/trends/forecast?lang=vi&limit=50&includeFlagged=true&scope=mine — latest stored forecast, null before the first run. */
  async forecast(req: Request, res: Response, next: NextFunction) {
    const parsed = TrendForecastQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      next(parsed.error);
      return;
    }

    const { onlyTopicIds, groups, listScope } = await personalList(parsed.data.scope, parsed.data.field, req.user?.sub);
    const data = await trendForecastService.latest(parsed.data.lang, parsed.data.limit, parsed.data.includeFlagged, onlyTopicIds, groups);
    res.json({ success: true, data: data && listScope ? { ...data, listScope } : data });
  },

  /** POST /api/v1/trends/forecast/explain { runId, topicId, lang } — the stored AI write-up of a topic, written now if missing. */
  async explainForecast(req: Request, res: Response, next: NextFunction) {
    const parsed = TrendForecastExplainBodySchema.safeParse(req.body);
    if (!parsed.success) {
      next(parsed.error);
      return;
    }
    const { runId, topicId, lang } = parsed.data;
    res.json({ success: true, data: await trendForecastService.explainTopic(runId, topicId, lang) });
  },

  /** POST /api/v1/trends/forecast/refresh — admin: queue a forecast run; repeated clicks within the hour dedupe. */
  async refreshForecast(req: Request, res: Response) {
    const job = await trendForecastQueue.add(TREND_FORECAST_JOB, { triggeredById: req.user!.sub }, { jobId: `trend-forecast-manual-${new Date().toISOString().slice(0, 13)}` });
    res.status(202).json({ success: true, data: { jobId: job.id, queued: true } });
  },
};
