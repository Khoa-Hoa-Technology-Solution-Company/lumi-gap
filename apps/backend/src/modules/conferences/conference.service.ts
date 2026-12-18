import type {
  Conference,
  ConferenceCcfRank,
  ConferenceCoreRank,
  ConferenceFormat,
  ConferenceIndexing,
  ConferencePaperType,
  ConferenceStats,
  ConferenceSource,
  ConferenceStatus,
  ResponseMeta,
} from "@trend/shared-types";
import { CONFERENCE_CORE_RANKS } from "@trend/shared-types";
import { AppError } from "../../common/exceptions/app-error.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { auditService } from "../audit/audit.service.js";
import { STARTER_CONFERENCES, STARTER_ESTIMATE_NOTE, type StarterConference } from "./conference.starter-catalogue.js";
import type {
  AdminListConferencesQuery,
  ConferenceFilter,
  CreateConferenceInput,
  ListConferencesQuery,
  UpdateConferenceInput,
} from "./dto/conference.schema.js";
import { buildConferenceStats, daysUntil, deadlineState, nextDeadline, normalizeText } from "./conference.rules.js";

export type ConferenceRow = NonNullable<Awaited<ReturnType<ReturnType<typeof getPrisma>["conference"]["findUnique"]>>>;

const DAY_MS = 24 * 60 * 60 * 1000;
const iso = (value: Date | null) => value?.toISOString() ?? null;
const day = (value: Date | null) => value?.toISOString().slice(0, 10) ?? null;

export function toConference(row: ConferenceRow, now: Date = new Date()): Conference {
  const next = nextDeadline(row, now);
  return {
    id: row.id,
    slug: row.slug,
    acronym: row.acronym,
    name: row.name,
    edition: row.edition,
    websiteUrl: row.websiteUrl,
    cfpUrl: row.cfpUrl,
    city: row.city,
    country: row.country,
    format: row.format as ConferenceFormat,
    researchAreas: row.researchAreas,
    topics: row.topics,
    paperTypes: row.paperTypes as ConferencePaperType[],
    pageLimit: row.pageLimit,
    coreRank: row.coreRank as ConferenceCoreRank | null,
    rankSource: row.rankSource,
    ccfRank: row.ccfRank as ConferenceCcfRank | null,
    scopusIndexed: row.scopusIndexed,
    indexing: row.indexing as ConferenceIndexing[],
    publisher: row.publisher,
    abstractDeadline: iso(row.abstractDeadline),
    submissionDeadline: row.submissionDeadline.toISOString(),
    notificationDate: day(row.notificationDate),
    cameraReadyDate: day(row.cameraReadyDate),
    eventStartDate: day(row.eventStartDate),
    eventEndDate: day(row.eventEndDate),
    datesConfirmed: row.datesConfirmed,
    sourceNote: row.sourceNote,
    lastVerifiedAt: iso(row.lastVerifiedAt),
    status: row.status as ConferenceStatus,
    source: row.source as ConferenceSource,
    lastSyncedAt: iso(row.lastSyncedAt),
    adminEditedAt: iso(row.adminEditedAt),
    deadlineState: deadlineState(row, now),
    daysUntilDeadline: daysUntil(next, now),
    nextDeadline: next.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Structured filters go to PostgreSQL; free text and the "next deadline" window are applied in memory. */
function whereFor(filter: ConferenceFilter, now: Date): Prisma.ConferenceWhereInput {
  const where: Prisma.ConferenceWhereInput = { status: "PUBLISHED" };
  if (!filter.includeClosed) where.submissionDeadline = { gte: now };
  if (filter.area) where.researchAreas = { has: filter.area };
  if (filter.coreRank?.length) where.coreRank = { in: filter.coreRank };
  if (filter.scopusOnly) where.scopusIndexed = true;
  if (filter.indexing?.length) where.indexing = { hasEvery: filter.indexing };
  if (filter.paperType) where.paperTypes = { has: filter.paperType };
  if (filter.format) where.format = filter.format;
  if (filter.country) where.country = { equals: filter.country, mode: "insensitive" };
  return where;
}

function matchesText(row: ConferenceRow, q: string | undefined): boolean {
  if (!q) return true;
  const needle = normalizeText(q).trim();
  if (!needle) return true;
  const haystack = normalizeText([row.acronym, row.name, row.city ?? "", row.country ?? "", row.publisher ?? "", ...row.researchAreas, ...row.topics].join(" | "));
  return needle.split(/\s+/).every((word) => haystack.includes(word));
}

function withinWindow(row: ConferenceRow, days: number | undefined, now: Date): boolean {
  if (!days) return true;
  const next = nextDeadline(row, now).getTime();
  return next >= now.getTime() && next <= now.getTime() + days * DAY_MS;
}

const rankIndex = (rank: string | null) => {
  const index = CONFERENCE_CORE_RANKS.indexOf(rank as ConferenceCoreRank);
  return index === -1 ? CONFERENCE_CORE_RANKS.length : index;
};

function compareByDeadline(a: ConferenceRow, b: ConferenceRow, now: Date): number {
  const aOpen = a.submissionDeadline.getTime() >= now.getTime();
  const bOpen = b.submissionDeadline.getTime() >= now.getTime();
  if (aOpen !== bOpen) return aOpen ? -1 : 1;
  const diff = nextDeadline(a, now).getTime() - nextDeadline(b, now).getTime();
  // Open: soonest first. Closed: most recently closed first.
  return aOpen ? diff : -diff;
}

async function loadFiltered(filter: ConferenceFilter, now: Date): Promise<ConferenceRow[]> {
  const rows = await getPrisma().conference.findMany({ where: whereFor(filter, now) });
  return rows.filter((row) => matchesText(row, filter.q) && withinWindow(row, filter.deadlineWithinDays, now));
}

export const conferenceService = {
  async list(query: ListConferencesQuery): Promise<{ data: Conference[]; meta: ResponseMeta }> {
    const now = new Date();
    const rows = await loadFiltered(query, now);
    rows.sort((a, b) => {
      if (query.sort === "rank") return rankIndex(a.coreRank) - rankIndex(b.coreRank) || compareByDeadline(a, b, now);
      if (query.sort === "recent") return b.updatedAt.getTime() - a.updatedAt.getTime();
      return compareByDeadline(a, b, now);
    });
    const start = (query.page - 1) * query.pageSize;
    return {
      data: rows.slice(start, start + query.pageSize).map((row) => toConference(row, now)),
      meta: { page: query.page, pageSize: query.pageSize, total: rows.length, totalPages: Math.max(1, Math.ceil(rows.length / query.pageSize)) },
    };
  },

  async stats(filter: ConferenceFilter): Promise<ConferenceStats> {
    const now = new Date();
    const [rows, all] = await Promise.all([
      loadFiltered(filter, now),
      getPrisma().conference.findMany({ where: { status: "PUBLISHED" }, select: { researchAreas: true, country: true } }),
    ]);
    return buildConferenceStats(rows, all, now);
  },

  async get(id: string, viewerIsAdmin: boolean): Promise<Conference> {
    const row = await getPrisma().conference.findUnique({ where: { id } });
    if (!row || (!viewerIsAdmin && row.status !== "PUBLISHED")) throw AppError.notFound("Conference not found");
    return toConference(row);
  },

  /** Published conferences whose paper deadline is at least `minLeadDays` away. */
  async openForSubmission(minLeadDays: number, now: Date = new Date()): Promise<ConferenceRow[]> {
    return getPrisma().conference.findMany({
      where: { status: "PUBLISHED", submissionDeadline: { gte: new Date(now.getTime() + minLeadDays * DAY_MS) } },
      orderBy: { submissionDeadline: "asc" },
    });
  },

  async create(userId: string | undefined, input: CreateConferenceInput): Promise<Conference> {
    const existing = await getPrisma().conference.findUnique({ where: { slug: input.slug }, select: { id: true } });
    if (existing) throw AppError.conflict("A conference with this slug already exists");
    const row = await getPrisma().conference.create({ data: { ...toData(input), createdById: userId ?? null } as Prisma.ConferenceUncheckedCreateInput });
    await auditService.log("conference.created", { userId, targetTableName: "conferences", targetRecordId: row.id, details: { slug: row.slug } });
    return toConference(row);
  },

  async update(userId: string | undefined, id: string, input: UpdateConferenceInput): Promise<Conference> {
    const current = await getPrisma().conference.findUnique({ where: { id } });
    if (!current) throw AppError.notFound("Conference not found");
    if (input.slug && input.slug !== current.slug) {
      const clash = await getPrisma().conference.findUnique({ where: { slug: input.slug }, select: { id: true } });
      if (clash) throw AppError.conflict("A conference with this slug already exists");
    }
    const abstract = input.abstractDeadline !== undefined ? input.abstractDeadline : current.abstractDeadline?.toISOString() ?? null;
    const paper = input.submissionDeadline ?? current.submissionDeadline.toISOString();
    if (abstract && new Date(abstract) > new Date(paper)) {
      throw AppError.badRequest("The abstract deadline must not be after the paper deadline");
    }
    const { markVerified, ...fields } = input;
    const row = await getPrisma().conference.update({
      where: { id },
      // Marks the row as admin-owned: automatic discovery stops overwriting it.
      data: { ...toData(fields), adminEditedAt: new Date(), ...(markVerified ? { lastVerifiedAt: new Date() } : {}) },
    });
    await auditService.log("conference.updated", { userId, targetTableName: "conferences", targetRecordId: id, details: input });
    return toConference(row);
  },

  /** Every conference, any status, for the admin screen. Free text and status filtering happen in memory (small catalogue). */
  async adminList(query: AdminListConferencesQuery): Promise<{ data: Conference[]; meta: ResponseMeta }> {
    const now = new Date();
    const rows = await getPrisma().conference.findMany({
      where: { ...(query.status ? { status: query.status } : {}), ...(query.source ? { source: query.source } : {}) },
      orderBy: [{ submissionDeadline: "asc" }],
    });
    const filtered = rows.filter((row) => matchesText(row, query.q) && (!query.unverifiedOnly || !row.datesConfirmed));
    const start = (query.page - 1) * query.pageSize;
    return {
      data: filtered.slice(start, start + query.pageSize).map((row) => toConference(row, now)),
      meta: { page: query.page, pageSize: query.pageSize, total: filtered.length, totalPages: Math.max(1, Math.ceil(filtered.length / query.pageSize)) },
    };
  },

  /** Adds the starter catalogue; existing slugs are skipped so admin corrections are never overwritten. */
  async importStarter(userId: string | undefined): Promise<{ created: number; skipped: number }> {
    const prisma = getPrisma();
    const existing = new Set(
      (await prisma.conference.findMany({ where: { slug: { in: STARTER_CONFERENCES.map((c) => c.slug) } }, select: { slug: true } })).map((r) => r.slug),
    );
    const missing = STARTER_CONFERENCES.filter((c) => !existing.has(c.slug));
    if (missing.length) {
      await prisma.conference.createMany({ data: missing.map((c) => starterRow(c, userId ?? null)), skipDuplicates: true });
    }
    await auditService.log("conference.starter_imported", { userId, targetTableName: "conferences", details: { created: missing.length } });
    return { created: missing.length, skipped: STARTER_CONFERENCES.length - missing.length };
  },

  /** Archives instead of deleting, so recommendations already shown keep resolving. */
  async archive(userId: string | undefined, id: string): Promise<void> {
    const current = await getPrisma().conference.findUnique({ where: { id }, select: { id: true } });
    if (!current) throw AppError.notFound("Conference not found");
    await getPrisma().conference.update({ where: { id }, data: { status: "ARCHIVED", adminEditedAt: new Date() } });
    await auditService.log("conference.archived", { userId, targetTableName: "conferences", targetRecordId: id });
  },
};

const utcDay = (value?: string) => (value ? new Date(`${value}T00:00:00.000Z`) : null);

function starterRow(c: StarterConference, createdById: string | null): Prisma.ConferenceCreateManyInput {
  return {
    slug: c.slug, acronym: c.acronym, name: c.name, edition: c.edition, websiteUrl: c.websiteUrl, cfpUrl: null,
    city: c.city ?? null, country: c.country ?? null, format: c.format ?? "IN_PERSON",
    researchAreas: c.researchAreas, topics: c.topics, paperTypes: c.paperTypes, pageLimit: c.pageLimit ?? null,
    coreRank: c.coreRank ?? null, rankSource: c.coreRank ? "CORE2023" : null, scopusIndexed: c.scopusIndexed,
    indexing: c.indexing, publisher: c.publisher ?? null,
    abstractDeadline: c.abstractDeadline ? new Date(c.abstractDeadline) : null,
    submissionDeadline: new Date(c.submissionDeadline),
    notificationDate: utcDay(c.notificationDate), eventStartDate: utcDay(c.eventStartDate), eventEndDate: utcDay(c.eventEndDate),
    datesConfirmed: false, sourceNote: STARTER_ESTIMATE_NOTE, status: "PUBLISHED", createdById, source: "STARTER",
  };
}

const toDate = (value: string | null | undefined) => (value === undefined ? undefined : value === null ? null : new Date(value));

function toData(input: Partial<CreateConferenceInput>): Prisma.ConferenceUpdateInput {
  const data: Record<string, unknown> = { ...input };
  for (const key of ["abstractDeadline", "submissionDeadline", "notificationDate", "cameraReadyDate", "eventStartDate", "eventEndDate"] as const) {
    if (key in input) data[key] = toDate(input[key]);
  }
  for (const key of Object.keys(data)) if (data[key] === undefined) delete data[key];
  return data as Prisma.ConferenceUpdateInput;
}
