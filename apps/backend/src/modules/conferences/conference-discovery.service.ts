import { load } from "js-yaml";
import type { ConferenceDiscoveryRunSummary, ConferenceDiscoveryStatus } from "@trend/shared-types";
import { env } from "../../config/env.js";
import { cache } from "../../infrastructure/cache.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { logger } from "../../infrastructure/logger.js";
import { apiSyncQueue } from "../../infrastructure/queue.js";
import { auditService } from "../audit/audit.service.js";
import { parseCcfddl, type CcfddlSeries, type DiscoveredConference } from "./conference-discovery.parse.js";

/** Both run in worker:sync (api-sync queue). The daily one is registered as a repeatable job on CONFERENCE_DISCOVERY_CRON. */
export const CONFERENCE_DISCOVERY_DAILY_JOB = "conference-discovery-daily";
export const CONFERENCE_DISCOVERY_RUN_JOB = "conference-discovery-run";

const LAST_RUN_KEY = "conference-discovery:last-run";
const LAST_RUN_TTL_SECONDS = 90 * 24 * 60 * 60;
const FETCH_TIMEOUT_MS = 60_000;
const MAX_DATASET_BYTES = 20 * 1024 * 1024;
const SOURCE_NAME = "ccf-deadlines (MIT licence, community-maintained)";

function syncNote(edition: DiscoveredConference): string {
  return [`Synced from ccf-deadlines (${edition.externalId}); check the official call for papers.`, edition.roundNote].filter(Boolean).join(" ");
}

/** Fields the dataset owns: refreshed on every sync of a row nobody edited by hand. */
function datasetFields(edition: DiscoveredConference, now: Date) {
  return {
    name: edition.name,
    websiteUrl: edition.websiteUrl,
    city: edition.city,
    country: edition.country,
    format: edition.format,
    coreRank: edition.coreRank,
    rankSource: edition.coreRank ? "CORE (via ccf-deadlines)" : null,
    ccfRank: edition.ccfRank,
    abstractDeadline: edition.abstractDeadline,
    submissionDeadline: edition.submissionDeadline,
    eventStartDate: edition.eventStartDate,
    eventEndDate: edition.eventEndDate,
    // Published deadlines taken from the dataset, not estimates.
    datesConfirmed: true,
    sourceNote: syncNote(edition),
    source: "CCFDDL",
    externalId: edition.externalId,
    lastSyncedAt: now,
  };
}

export async function fetchCcfddlDataset(url = env.CONFERENCE_DISCOVERY_URL): Promise<CcfddlSeries[]> {
  const response = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), headers: { Accept: "text/yaml, text/plain, */*" } });
  if (!response.ok) throw new Error(`Conference dataset request failed with HTTP ${response.status}`);
  const text = await response.text();
  if (text.length > MAX_DATASET_BYTES) throw new Error("Conference dataset is unexpectedly large");
  const parsed = load(text, { json: true });
  if (!Array.isArray(parsed)) throw new Error("Conference dataset is not a YAML list");
  return parsed as CcfddlSeries[];
}

export const conferenceDiscoveryService = {
  /** One sync pass. Inserts new editions, refreshes synced ones, replaces estimated starter rows, never touches admin rows. */
  async run(now = new Date(), dataset?: CcfddlSeries[]): Promise<ConferenceDiscoveryRunSummary> {
    const startedAt = new Date();
    const summary: ConferenceDiscoveryRunSummary = {
      source: "CCFDDL", startedAt: startedAt.toISOString(), finishedAt: startedAt.toISOString(),
      seriesRead: 0, created: 0, updated: 0, replacedStarter: 0, skippedAdminEdited: 0, skippedNoDeadline: 0, error: null,
    };
    try {
      const series = dataset ?? (await fetchCcfddlDataset());
      const { editions, skippedNoDeadline, seriesRead } = parseCcfddl(series, now, env.CONFERENCE_DISCOVERY_KEEP_CLOSED_DAYS);
      summary.seriesRead = seriesRead;
      summary.skippedNoDeadline = skippedNoDeadline;
      const prisma = getPrisma();

      for (const edition of editions) {
        const existing =
          (await prisma.conference.findUnique({ where: { source_externalId: { source: "CCFDDL", externalId: edition.externalId } } })) ??
          (await prisma.conference.findUnique({ where: { slug: edition.slug } }));

        if (existing && (existing.adminEditedAt || existing.source === "MANUAL")) {
          summary.skippedAdminEdited += 1;
          continue;
        }
        if (existing) {
          await prisma.conference.update({ where: { id: existing.id }, data: datasetFields(edition, now) });
          if (existing.source === "STARTER") summary.replacedStarter += 1;
          else summary.updated += 1;
          continue;
        }
        await prisma.conference.create({
          data: {
            ...datasetFields(edition, now),
            slug: edition.slug,
            acronym: edition.acronym,
            edition: edition.edition,
            researchAreas: edition.researchAreas,
            topics: edition.topics,
            paperTypes: ["FULL"],
            indexing: edition.indexing,
            scopusIndexed: false,
            status: "PUBLISHED",
          },
        });
        summary.created += 1;
      }
    } catch (error) {
      summary.error = error instanceof Error ? error.message : String(error);
      logger.error({ err: error }, "conference discovery failed");
    }
    summary.finishedAt = new Date().toISOString();
    await cache.set(LAST_RUN_KEY, summary, LAST_RUN_TTL_SECONDS);
    await auditService.log("conference.discovery_run", { targetTableName: "conferences", details: summary });
    if (summary.error) throw new Error(summary.error);
    logger.info(summary, "conference discovery finished");
    return summary;
  },

  /** Queues a run now in worker:sync. False when one is already waiting or running. */
  async requestRun(userId: string | undefined): Promise<{ queued: boolean }> {
    const live = await apiSyncQueue.getJobs(["waiting", "active", "prioritized", "delayed"]);
    if (live.some((job) => job.name === CONFERENCE_DISCOVERY_RUN_JOB)) return { queued: false };
    await apiSyncQueue.add(CONFERENCE_DISCOVERY_RUN_JOB, {}, { attempts: 2 });
    await auditService.log("conference.discovery_requested", { userId, targetTableName: "conferences" });
    return { queued: true };
  },

  async status(): Promise<ConferenceDiscoveryStatus> {
    const [lastRun, live, syncedCount] = await Promise.all([
      cache.get<ConferenceDiscoveryRunSummary>(LAST_RUN_KEY),
      apiSyncQueue.getJobs(["waiting", "active", "prioritized", "delayed"]).catch(() => []),
      getPrisma().conference.count({ where: { source: "CCFDDL" } }),
    ]);
    return {
      sourceName: SOURCE_NAME,
      sourceUrl: env.CONFERENCE_DISCOVERY_URL,
      schedule: env.CONFERENCE_DISCOVERY_CRON,
      queued: live.some((job) => job.name === CONFERENCE_DISCOVERY_RUN_JOB),
      lastRun,
      syncedCount,
    };
  },
};
