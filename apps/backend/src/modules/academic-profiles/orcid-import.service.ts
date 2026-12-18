import { createHash, randomBytes } from "node:crypto";
import type {
  AcademicIdentityVisibility,
  OrcidAssertionOrigin,
  OrcidExternalIdentifier,
  OrcidImportPreviewResponse,
  OrcidImportRequest,
  OrcidImportResult,
  OrcidImportedRecordView,
  OrcidPreviewAffiliationItem,
  OrcidPreviewKeywordItem,
  OrcidPreviewWebsiteItem,
  OrcidPreviewWorkItem,
  OrcidReconciliationStatus,
  OrcidRecordType,
  OrcidRefreshResult,
  OrcidSyncStatusKind,
  OrcidSyncStatusView,
} from "@trend/shared-types";
import type { Prisma } from "../../generated/prisma/client.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { redis } from "../../infrastructure/redis.js";
import { auditService } from "../audit/audit.service.js";
import { fetchOpenAlexWorkByDoi } from "../api-sync/providers/openalex.client.js";
import {
  fetchOrcidPublicRecord,
  orcidEnvironmentFromUrl,
  type OrcidApiEnvironment,
} from "./orcid-record.client.js";
import {
  mapOrcidPublicRecord,
  normalizeOrcidDoi,
  type MappedOrcidPublicRecord,
  type MappedOrcidWork,
} from "./orcid-import.mapper.js";

const PREVIEW_TTL_SECONDS = 15 * 60;
const MAX_FEATURED_WORKS = 12;
const MAX_OPENALEX_DOI_LOOKUPS_PER_PREVIEW = 5;
const NON_COMMERCIAL_NOTICE =
  "LumiGap reads public ORCID records through the official ORCID Public API (/read-public) for non-commercial academic research workflows. Importing ORCID data never verifies your academic position, institution, or expertise.";

interface StoredPreviewSession {
  userId: string;
  identityLinkId: string;
  orcid: string;
  environment: OrcidApiEnvironment;
  profileUrl: string;
  fetchedAt: string;
  mapped: MappedOrcidPublicRecord;
  reconciledWorks: Array<{
    sourceKey: string;
    reconciliationStatus: OrcidReconciliationStatus;
    matchedPaperId?: string;
    matchedPaperTitle?: string;
    matchedOpenAlexId?: string;
    reconciliationNote?: string;
  }>;
}

function previewRedisKey(token: string): string {
  return `orcid:import-preview:${createHash("sha256").update(token).digest("hex")}`;
}

function previewUserMarkerKey(userId: string): string {
  return `orcid:import-preview-user:${userId}`;
}

function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function titlesShareSignificantWords(a: string, b: string): boolean {
  const wordsA = new Set(normalizeTitle(a).split(" ").filter((w) => w.length >= 3));
  const wordsB = new Set(normalizeTitle(b).split(" ").filter((w) => w.length >= 3));
  if (wordsA.size === 0 || wordsB.size === 0) return true;
  let overlap = 0;
  for (const w of wordsA) if (wordsB.has(w)) overlap++;
  return overlap / Math.min(wordsA.size, wordsB.size) >= 0.4;
}

function mapImportedRecordRow(
  row: {
    id: string;
    orcid: string;
    environment: string;
    recordType: string;
    sourceKey: string;
    putCode: string | null;
    title: string | null;
    subtitle: string | null;
    organizationName: string | null;
    departmentName: string | null;
    roleTitle: string | null;
    publicationYear: number | null;
    startYear: number | null;
    startMonth: number | null;
    endYear: number | null;
    endMonth: number | null;
    workType: string | null;
    isPreprint: boolean;
    journalTitle: string | null;
    doi: string | null;
    externalIds: unknown;
    url: string | null;
    sourceName: string | null;
    assertionOrigin: string;
    reconciliationStatus: string;
    matchedPaperId: string | null;
    matchedOpenAlexId: string | null;
    reconciliationNote: string | null;
    visibility: string;
    withdrawnAt: Date | null;
    lastSeenAt: Date;
    importedAt: Date;
  },
  paperTitleById?: Map<string, string>,
): OrcidImportedRecordView {
  const externalIds = Array.isArray(row.externalIds)
    ? (row.externalIds as OrcidExternalIdentifier[])
    : [];
  return {
    id: row.id,
    orcid: row.orcid,
    environment: row.environment === "SANDBOX" ? "SANDBOX" : "PRODUCTION",
    recordType: row.recordType as OrcidRecordType,
    sourceKey: row.sourceKey,
    putCode: row.putCode ?? undefined,
    title: row.title ?? undefined,
    subtitle: row.subtitle ?? undefined,
    organizationName: row.organizationName ?? undefined,
    departmentName: row.departmentName ?? undefined,
    roleTitle: row.roleTitle ?? undefined,
    publicationYear: row.publicationYear ?? undefined,
    startYear: row.startYear ?? undefined,
    startMonth: row.startMonth ?? undefined,
    endYear: row.endYear ?? undefined,
    endMonth: row.endMonth ?? undefined,
    workType: row.workType ?? undefined,
    isPreprint: row.isPreprint,
    journalTitle: row.journalTitle ?? undefined,
    doi: row.doi ?? undefined,
    externalIds,
    url: row.url ?? undefined,
    sourceName: row.sourceName ?? undefined,
    assertionOrigin: row.assertionOrigin as OrcidAssertionOrigin,
    reconciliationStatus: row.reconciliationStatus as OrcidReconciliationStatus,
    matchedPaperId: row.matchedPaperId ?? undefined,
    matchedPaperTitle: row.matchedPaperId ? paperTitleById?.get(row.matchedPaperId) : undefined,
    matchedOpenAlexId: row.matchedOpenAlexId ?? undefined,
    reconciliationNote: row.reconciliationNote ?? undefined,
    visibility: row.visibility as AcademicIdentityVisibility,
    withdrawnAt: row.withdrawnAt?.toISOString(),
    lastSeenAt: row.lastSeenAt.toISOString(),
    importedAt: row.importedAt.toISOString(),
  };
}

async function getConnectedOrcidLink(userId: string) {
  const prisma = getPrisma();
  const link = await prisma.academicIdentityLink.findFirst({
    where: { userId, provider: "ORCID", verificationStatus: "PROVIDER_CONNECTED" },
  });
  if (!link || !link.identifier) {
    throw AppError.conflict(
      "Connect your ORCID iD before importing or refreshing public ORCID data.",
      "ORCID_NOT_CONNECTED",
    );
  }
  const environment = orcidEnvironmentFromUrl(link.profileUrl);
  const profileUrl =
    link.profileUrl ??
    `${environment === "SANDBOX" ? "https://sandbox.orcid.org" : "https://orcid.org"}/${link.identifier}`;
  return { link, orcid: link.identifier, environment, profileUrl };
}

/**
 * Reconciles ORCID works against LumiGap's local Paper corpus and optionally OpenAlex by DOI.
 * Strictly deterministic: matches ONLY by normalized DOI or authoritative external IDs (never title/name alone).
 */
async function reconcileOrcidWorks(
  works: MappedOrcidWork[],
  options: { allowOpenAlexFallback?: boolean } = {},
): Promise<
  Map<
    string,
    {
      reconciliationStatus: OrcidReconciliationStatus;
      matchedPaperId?: string;
      matchedPaperTitle?: string;
      matchedOpenAlexId?: string;
      reconciliationNote?: string;
    }
  >
> {
  const result = new Map<
    string,
    {
      reconciliationStatus: OrcidReconciliationStatus;
      matchedPaperId?: string;
      matchedPaperTitle?: string;
      matchedOpenAlexId?: string;
      reconciliationNote?: string;
    }
  >();
  if (works.length === 0) return result;

  const prisma = getPrisma();
  const dois = [...new Set(works.flatMap((w) => (w.doi ? [w.doi] : [])))];
  const arxivIds = [
    ...new Set(
      works.flatMap((w) =>
        w.externalIds
          .filter((e) => e.type === "arxiv")
          .map((e) => e.value.replace(/^arxiv:/i, "").trim()),
      ),
    ),
  ];
  const pmids = [
    ...new Set(
      works.flatMap((w) =>
        w.externalIds.filter((e) => e.type === "pmid").map((e) => e.value.trim()),
      ),
    ),
  ];

  const orConditions: Prisma.PaperWhereInput[] = [];
  if (dois.length > 0) {
    orConditions.push({ doi: { in: dois, mode: "insensitive" } });
  }
  if (arxivIds.length > 0) {
    orConditions.push({ arxivId: { in: arxivIds, mode: "insensitive" } });
  }
  if (pmids.length > 0) {
    orConditions.push({ pubmedId: { in: pmids } });
  }

  const localPapers =
    orConditions.length > 0
      ? await prisma.paper.findMany({
          where: { dataStatus: "active", OR: orConditions },
          select: {
            id: true,
            title: true,
            doi: true,
            arxivId: true,
            pubmedId: true,
            openalexId: true,
            publicationYear: true,
          },
          take: 500,
        })
      : [];

  const paperByDoi = new Map<string, (typeof localPapers)[number]>();
  const paperByArxiv = new Map<string, (typeof localPapers)[number]>();
  const paperByPmid = new Map<string, (typeof localPapers)[number]>();
  for (const paper of localPapers) {
    const normDoi = normalizeOrcidDoi(paper.doi);
    if (normDoi && !paperByDoi.has(normDoi)) paperByDoi.set(normDoi, paper);
    if (paper.arxivId) paperByArxiv.set(paper.arxivId.toLowerCase(), paper);
    if (paper.pubmedId) paperByPmid.set(paper.pubmedId, paper);
  }

  const openAlexQueue: MappedOrcidWork[] = [];

  for (const work of works) {
    let matched = work.doi ? paperByDoi.get(work.doi) : undefined;
    let matchedBy = matched ? "DOI" : undefined;

    if (!matched) {
      const arxiv = work.externalIds.find((e) => e.type === "arxiv")?.value.replace(/^arxiv:/i, "").trim().toLowerCase();
      if (arxiv) {
        matched = paperByArxiv.get(arxiv);
        if (matched) matchedBy = "arXiv ID";
      }
    }
    if (!matched) {
      const pmid = work.externalIds.find((e) => e.type === "pmid")?.value.trim();
      if (pmid) {
        matched = paperByPmid.get(pmid);
        if (matched) matchedBy = "PubMed ID";
      }
    }

    if (matched) {
      const yearMismatch =
        work.publicationYear !== undefined &&
        matched.publicationYear !== null &&
        Math.abs(work.publicationYear - matched.publicationYear) > 2;
      const titleMismatch = !titlesShareSignificantWords(work.title, matched.title);

      if (yearMismatch || titleMismatch) {
        result.set(work.sourceKey, {
          reconciliationStatus: "CONFLICTING_METADATA",
          matchedPaperId: matched.id,
          matchedPaperTitle: matched.title,
          matchedOpenAlexId: matched.openalexId ?? undefined,
          reconciliationNote: `Matched LumiGap record by ${matchedBy}, but title or publication year differs; review before featuring.`,
        });
      } else {
        result.set(work.sourceKey, {
          reconciliationStatus: "MATCHED_LUMIGAP_PAPER",
          matchedPaperId: matched.id,
          matchedPaperTitle: matched.title,
          matchedOpenAlexId: matched.openalexId ?? undefined,
          reconciliationNote: `Matched to LumiGap corpus via ${matchedBy}.`,
        });
      }
    } else if (
      options.allowOpenAlexFallback &&
      work.doi &&
      openAlexQueue.length < MAX_OPENALEX_DOI_LOOKUPS_PER_PREVIEW
    ) {
      openAlexQueue.push(work);
    } else {
      result.set(work.sourceKey, {
        reconciliationStatus: "UNMATCHED_EXTERNAL",
        reconciliationNote: work.doi
          ? "External ORCID record (DOI not yet indexed in LumiGap corpus)."
          : "External ORCID record without a matched DOI.",
      });
    }
  }

  // Bounded, non-fatal OpenAlex DOI enrichment for unmatched works with valid DOIs
  if (openAlexQueue.length > 0) {
    const lookups = await Promise.allSettled(
      openAlexQueue.map(async (work) => {
        const oaWork = await fetchOpenAlexWorkByDoi(work.doi!);
        return { work, oaWork };
      }),
    );
    const oaIds: string[] = [];
    for (const outcome of lookups) {
      if (outcome.status === "fulfilled" && outcome.value.oaWork?.id) {
        const cleanOaId = outcome.value.oaWork.id.replace("https://openalex.org/", "").trim();
        if (cleanOaId) oaIds.push(cleanOaId);
      }
    }
    const existingByOa =
      oaIds.length > 0
        ? await prisma.paper.findMany({
            where: { openalexId: { in: oaIds }, dataStatus: "active" },
            select: { id: true, title: true, openalexId: true },
          })
        : [];
    const localByOaId = new Map(
      existingByOa.flatMap((p) => (p.openalexId ? [[p.openalexId, p] as const] : [])),
    );

    for (const outcome of lookups) {
      if (outcome.status !== "fulfilled") continue;
      const { work, oaWork } = outcome.value;
      const cleanOaId = oaWork?.id?.replace("https://openalex.org/", "").trim();
      if (cleanOaId) {
        const localPaper = localByOaId.get(cleanOaId);
        if (localPaper) {
          result.set(work.sourceKey, {
            reconciliationStatus: "MATCHED_LUMIGAP_PAPER",
            matchedPaperId: localPaper.id,
            matchedPaperTitle: localPaper.title,
            matchedOpenAlexId: cleanOaId,
            reconciliationNote: "Matched to LumiGap corpus via OpenAlex DOI resolution.",
          });
        } else {
          result.set(work.sourceKey, {
            reconciliationStatus: "MATCHED_OPENALEX",
            matchedOpenAlexId: cleanOaId,
            reconciliationNote: "Confirmed DOI in OpenAlex metadata (not imported into LumiGap corpus).",
          });
        }
      } else {
        result.set(work.sourceKey, {
          reconciliationStatus: "UNMATCHED_EXTERNAL",
          reconciliationNote: "External ORCID record (DOI not found in LumiGap or OpenAlex).",
        });
      }
    }
    for (const work of openAlexQueue) {
      if (!result.has(work.sourceKey)) {
        result.set(work.sourceKey, {
          reconciliationStatus: "UNMATCHED_EXTERNAL",
          reconciliationNote: "External ORCID record (OpenAlex lookup unavailable).",
        });
      }
    }
  }

  return result;
}

async function computeAndPersistSyncCounts(
  tx: Prisma.TransactionClient,
  userId: string,
  meta: {
    identityLinkId: string;
    orcid: string;
    environment: OrcidApiEnvironment;
    status: OrcidSyncStatusKind;
    lastSyncedAt?: Date;
    lastErrorCode?: string | null;
    lastErrorSummary?: string | null;
  },
): Promise<OrcidSyncStatusView> {
  const activeRecords = await tx.orcidImportedRecord.findMany({
    where: { userId, removedByUserAt: null },
    select: { recordType: true, withdrawnAt: true },
  });
  let worksCount = 0;
  let eduCount = 0;
  let empCount = 0;
  let kwCount = 0;
  let withdrawnCount = 0;
  for (const row of activeRecords) {
    if (row.withdrawnAt) withdrawnCount++;
    if (row.recordType === "WORK") worksCount++;
    else if (row.recordType === "EDUCATION") eduCount++;
    else if (row.recordType === "EMPLOYMENT") empCount++;
    else if (row.recordType === "KEYWORD") kwCount++;
  }
  const now = new Date();
  const saved = await tx.orcidSyncState.upsert({
    where: { userId },
    create: {
      userId,
      identityLinkId: meta.identityLinkId,
      orcid: meta.orcid,
      environment: meta.environment,
      status: meta.status,
      lastSyncedAt: meta.lastSyncedAt ?? now,
      lastAttemptedAt: now,
      lastErrorCode: meta.lastErrorCode ?? null,
      lastErrorSummary: meta.lastErrorSummary ?? null,
      importedWorksCount: worksCount,
      importedEducationCount: eduCount,
      importedEmploymentCount: empCount,
      importedKeywordsCount: kwCount,
      withdrawnCount,
    },
    update: {
      identityLinkId: meta.identityLinkId,
      orcid: meta.orcid,
      environment: meta.environment,
      status: meta.status,
      ...(meta.lastSyncedAt ? { lastSyncedAt: meta.lastSyncedAt } : {}),
      lastAttemptedAt: now,
      lastErrorCode: meta.lastErrorCode ?? null,
      lastErrorSummary: meta.lastErrorSummary ?? null,
      importedWorksCount: worksCount,
      importedEducationCount: eduCount,
      importedEmploymentCount: empCount,
      importedKeywordsCount: kwCount,
      withdrawnCount,
    },
  });

  const profileUrl = `${meta.environment === "SANDBOX" ? "https://sandbox.orcid.org" : "https://orcid.org"}/${meta.orcid}`;
  return {
    connected: true,
    orcid: meta.orcid,
    profileUrl,
    environment: meta.environment,
    status: saved.status as OrcidSyncStatusKind,
    lastSyncedAt: saved.lastSyncedAt?.toISOString(),
    lastAttemptedAt: saved.lastAttemptedAt?.toISOString(),
    lastErrorCode: saved.lastErrorCode ?? undefined,
    lastErrorSummary: saved.lastErrorSummary ?? undefined,
    importedWorksCount: saved.importedWorksCount,
    importedEducationCount: saved.importedEducationCount,
    importedEmploymentCount: saved.importedEmploymentCount,
    importedKeywordsCount: saved.importedKeywordsCount,
    withdrawnCount: saved.withdrawnCount,
  };
}

export const orcidImportService = {
  async listImportedRecords(
    userId: string,
    viewerId?: string,
  ): Promise<OrcidImportedRecordView[]> {
    const prisma = getPrisma();
    const isOwner = Boolean(viewerId && viewerId === userId);
    const where: Prisma.OrcidImportedRecordWhereInput = {
      userId,
      removedByUserAt: null,
      ...(!isOwner
        ? {
            withdrawnAt: null,
            visibility: viewerId ? { in: ["PUBLIC", "REGISTERED_USERS"] } : "PUBLIC",
          }
        : {}),
    };
    const rows = await prisma.orcidImportedRecord.findMany({
      where,
      orderBy: [{ recordType: "asc" }, { publicationYear: "desc" }, { startYear: "desc" }, { importedAt: "desc" }],
      take: 250,
    });
    const paperIds = [...new Set(rows.flatMap((r) => (r.matchedPaperId ? [r.matchedPaperId] : [])))];
    const papers =
      paperIds.length > 0
        ? await prisma.paper.findMany({
            where: { id: { in: paperIds }, dataStatus: "active" },
            select: { id: true, title: true },
          })
        : [];
    const paperTitleById = new Map(papers.map((p) => [p.id, p.title]));
    return rows.map((row) => mapImportedRecordRow(row, paperTitleById));
  },

  async getSyncStatus(userId: string): Promise<OrcidSyncStatusView> {
    const prisma = getPrisma();
    const [link, state] = await Promise.all([
      prisma.academicIdentityLink.findFirst({
        where: { userId, provider: "ORCID", verificationStatus: "PROVIDER_CONNECTED" },
      }),
      prisma.orcidSyncState.findUnique({ where: { userId } }),
    ]);

    if (!link || !link.identifier) {
      return {
        connected: false,
        environment: state?.environment === "SANDBOX" ? "SANDBOX" : "PRODUCTION",
        status: state?.status === "DISCONNECTED" ? "DISCONNECTED" : "NEVER_SYNCED",
        lastSyncedAt: state?.lastSyncedAt?.toISOString(),
        lastAttemptedAt: state?.lastAttemptedAt?.toISOString(),
        importedWorksCount: 0,
        importedEducationCount: 0,
        importedEmploymentCount: 0,
        importedKeywordsCount: 0,
        withdrawnCount: 0,
      };
    }

    const environment = orcidEnvironmentFromUrl(link.profileUrl);
    const profileUrl =
      link.profileUrl ??
      `${environment === "SANDBOX" ? "https://sandbox.orcid.org" : "https://orcid.org"}/${link.identifier}`;

    return {
      connected: true,
      orcid: link.identifier,
      profileUrl,
      environment,
      status: (state?.status as OrcidSyncStatusKind) ?? "NEVER_SYNCED",
      lastSyncedAt: state?.lastSyncedAt?.toISOString(),
      lastAttemptedAt: state?.lastAttemptedAt?.toISOString(),
      lastErrorCode: state?.lastErrorCode ?? undefined,
      lastErrorSummary: state?.lastErrorSummary ?? undefined,
      importedWorksCount: state?.importedWorksCount ?? 0,
      importedEducationCount: state?.importedEducationCount ?? 0,
      importedEmploymentCount: state?.importedEmploymentCount ?? 0,
      importedKeywordsCount: state?.importedKeywordsCount ?? 0,
      withdrawnCount: state?.withdrawnCount ?? 0,
    };
  },

  async previewImport(
    userId: string,
    options: { allowOpenAlexFallback?: boolean } = {},
  ): Promise<OrcidImportPreviewResponse> {
    const prisma = getPrisma();
    const { link, orcid, environment, profileUrl } = await getConnectedOrcidLink(userId);

    const rawRecord = await fetchOrcidPublicRecord(orcid, environment);
    const mapped = mapOrcidPublicRecord(rawRecord, orcid);
    const [user, profile, existingRecords, reconciledMap] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { researchInterests: true } }),
      prisma.academicProfile.findUnique({ where: { userId }, select: { biography: true } }),
      prisma.orcidImportedRecord.findMany({
        where: { userId, environment },
        select: { recordType: true, sourceKey: true, removedByUserAt: true },
      }),
      reconcileOrcidWorks(mapped.works, {
        allowOpenAlexFallback: options.allowOpenAlexFallback ?? process.env.NODE_ENV !== "test",
      }),
    ]);

    const existingIndex = new Map(
      existingRecords.map((r) => [`${r.recordType}:${r.sourceKey}`, r]),
    );
    const existingInterests = new Set(user.researchInterests.map((item) => item.trim().toLowerCase()));

    const works: OrcidPreviewWorkItem[] = mapped.works.map((w) => {
      const existing = existingIndex.get(`WORK:${w.sourceKey}`);
      const rec = reconciledMap.get(w.sourceKey);
      return {
        sourceKey: w.sourceKey,
        putCode: w.putCode,
        title: w.title,
        publicationYear: w.publicationYear,
        workType: w.workType,
        isPreprint: w.isPreprint,
        journalTitle: w.journalTitle,
        doi: w.doi,
        externalIds: w.externalIds,
        url: w.url,
        sourceName: w.sourceName,
        assertionOrigin: w.assertionOrigin,
        reconciliationStatus: rec?.reconciliationStatus ?? "IMPORTED_FROM_ORCID",
        matchedPaperId: rec?.matchedPaperId,
        matchedPaperTitle: rec?.matchedPaperTitle,
        matchedOpenAlexId: rec?.matchedOpenAlexId,
        reconciliationNote: rec?.reconciliationNote,
        alreadyImported: Boolean(existing && !existing.removedByUserAt),
        previouslyRemovedByUser: Boolean(existing?.removedByUserAt),
      };
    });

    const educations: OrcidPreviewAffiliationItem[] = mapped.educations.map((e) => {
      const existing = existingIndex.get(`EDUCATION:${e.sourceKey}`);
      return {
        sourceKey: e.sourceKey,
        putCode: e.putCode,
        recordType: "EDUCATION",
        organizationName: e.organizationName,
        departmentName: e.departmentName,
        roleTitle: e.roleTitle,
        startYear: e.startYear,
        startMonth: e.startMonth,
        endYear: e.endYear,
        endMonth: e.endMonth,
        sourceName: e.sourceName,
        assertionOrigin: e.assertionOrigin,
        alreadyImported: Boolean(existing && !existing.removedByUserAt),
        previouslyRemovedByUser: Boolean(existing?.removedByUserAt),
      };
    });

    const employments: OrcidPreviewAffiliationItem[] = mapped.employments.map((e) => {
      const existing = existingIndex.get(`EMPLOYMENT:${e.sourceKey}`);
      return {
        sourceKey: e.sourceKey,
        putCode: e.putCode,
        recordType: "EMPLOYMENT",
        organizationName: e.organizationName,
        departmentName: e.departmentName,
        roleTitle: e.roleTitle,
        startYear: e.startYear,
        startMonth: e.startMonth,
        endYear: e.endYear,
        endMonth: e.endMonth,
        sourceName: e.sourceName,
        assertionOrigin: e.assertionOrigin,
        alreadyImported: Boolean(existing && !existing.removedByUserAt),
        previouslyRemovedByUser: Boolean(existing?.removedByUserAt),
      };
    });

    const keywords: OrcidPreviewKeywordItem[] = mapped.keywords.map((k) => ({
      sourceKey: k.sourceKey,
      value: k.value,
      sourceName: k.sourceName,
      assertionOrigin: k.assertionOrigin,
      alreadyInProfile: existingInterests.has(k.value.trim().toLowerCase()),
    }));

    const websites: OrcidPreviewWebsiteItem[] = mapped.websites.map((site) => {
      const existing = existingIndex.get(`URL:${site.sourceKey}`);
      return {
        sourceKey: site.sourceKey,
        name: site.name,
        url: site.url,
        sourceName: site.sourceName,
        assertionOrigin: site.assertionOrigin,
        alreadyImported: Boolean(existing && !existing.removedByUserAt),
      };
    });

    const fetchedAt = new Date();
    const expiresAt = new Date(fetchedAt.getTime() + PREVIEW_TTL_SECONDS * 1000);
    const previewToken = randomBytes(32).toString("base64url");
    const session: StoredPreviewSession = {
      userId,
      identityLinkId: link.id,
      orcid,
      environment,
      profileUrl,
      fetchedAt: fetchedAt.toISOString(),
      mapped,
      reconciledWorks: works.map((w) => ({
        sourceKey: w.sourceKey,
        reconciliationStatus: w.reconciliationStatus,
        matchedPaperId: w.matchedPaperId,
        matchedPaperTitle: w.matchedPaperTitle,
        matchedOpenAlexId: w.matchedOpenAlexId,
        reconciliationNote: w.reconciliationNote,
      })),
    };

    await redis.set(previewRedisKey(previewToken), JSON.stringify(session), "EX", PREVIEW_TTL_SECONDS);
    await redis.set(previewUserMarkerKey(userId), previewToken, "EX", PREVIEW_TTL_SECONDS);

    const existingBio = profile?.biography?.trim();
    return {
      previewToken,
      expiresAt: expiresAt.toISOString(),
      orcid,
      profileUrl,
      environment,
      fetchedAt: fetchedAt.toISOString(),
      partialWarnings: mapped.partialWarnings,
      biography: {
        available: Boolean(mapped.biography),
        value: mapped.biography,
        hasExistingProfileBiography: Boolean(existingBio),
        existingProfileBiographyPreview: existingBio ? existingBio.slice(0, 240) : undefined,
      },
      keywords,
      websites,
      educations,
      employments,
      works,
      summary: {
        worksCount: works.length,
        matchedWorksCount: works.filter(
          (w) => w.reconciliationStatus === "MATCHED_LUMIGAP_PAPER" || w.reconciliationStatus === "MATCHED_OPENALEX",
        ).length,
        educationsCount: educations.length,
        employmentsCount: employments.length,
        keywordsCount: keywords.length,
        websitesCount: websites.length,
        hasBiography: Boolean(mapped.biography),
      },
      nonCommercialNotice: NON_COMMERCIAL_NOTICE,
    };
  },

  async confirmImport(userId: string, input: OrcidImportRequest): Promise<OrcidImportResult> {
    const rawSession = await redis.get(previewRedisKey(input.previewToken));
    if (!rawSession) {
      throw AppError.conflict(
        "This ORCID import preview has expired. Please reload the preview before importing.",
        "ORCID_PREVIEW_EXPIRED",
      );
    }

    let session: StoredPreviewSession;
    try {
      session = JSON.parse(rawSession) as StoredPreviewSession;
    } catch {
      throw AppError.conflict("Invalid ORCID import preview state.", "ORCID_PREVIEW_INVALID");
    }

    if (session.userId !== userId) {
      throw AppError.forbidden("This ORCID import preview belongs to another account.");
    }

    const prisma = getPrisma();
    const now = new Date();
    const reconciledByKey = new Map(session.reconciledWorks.map((r) => [r.sourceKey, r]));

    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR NO KEY UPDATE`;
      const activeLink = await tx.academicIdentityLink.findFirst({
        where: {
          id: session.identityLinkId,
          userId,
          provider: "ORCID",
          verificationStatus: "PROVIDER_CONNECTED",
          identifier: session.orcid,
        },
      });
      if (!activeLink) {
        throw AppError.conflict(
          "Your connected ORCID account changed or was disconnected. Please reconnect and preview again.",
          "ORCID_LINK_CHANGED",
        );
      }

      const defaultVisibility = (input.visibility ?? activeLink.visibility ?? "PRIVATE") as AcademicIdentityVisibility;
      const profile = await tx.academicProfile.upsert({
        where: { userId },
        create: { userId, verificationStatus: "SELF_DECLARED" },
        update: {},
      });
      const user = await tx.user.findUniqueOrThrow({
        where: { id: userId },
        select: { researchInterests: true },
      });

      // 1. Biography (never silently overwrite existing user text)
      let biographyAction: OrcidImportResult["biographyAction"] = "SKIPPED";
      const hasExistingBio = Boolean(profile.biography?.trim());
      if (session.mapped.biography && input.importBiography && input.importBiography !== "SKIP") {
        if (input.importBiography === "REPLACE" || !hasExistingBio) {
          await tx.academicProfile.update({
            where: { userId },
            data: { biography: session.mapped.biography },
          });
          biographyAction = "APPLIED";
        } else {
          biographyAction = "KEPT_EXISTING";
        }
      }

      // 2. Keywords -> append non-duplicates to user.researchInterests + record provenance
      const selectedKwSet = new Set(input.selectedKeywordKeys ?? []);
      const chosenKeywords = session.mapped.keywords.filter((k) => selectedKwSet.has(k.sourceKey));
      const existingInterestSet = new Set(user.researchInterests.map((i) => i.trim().toLowerCase()));
      const newInterests: string[] = [];
      for (const kw of chosenKeywords) {
        const lower = kw.value.trim().toLowerCase();
        if (!existingInterestSet.has(lower) && user.researchInterests.length + newInterests.length < 30) {
          existingInterestSet.add(lower);
          newInterests.push(kw.value.trim());
        }
        await tx.orcidImportedRecord.upsert({
          where: {
            userId_environment_recordType_sourceKey: {
              userId,
              environment: session.environment,
              recordType: "KEYWORD",
              sourceKey: kw.sourceKey,
            },
          },
          create: {
            userId,
            identityLinkId: activeLink.id,
            orcid: session.orcid,
            environment: session.environment,
            recordType: "KEYWORD",
            sourceKey: kw.sourceKey,
            putCode: kw.putCode ?? null,
            title: kw.value,
            sourceName: kw.sourceName ?? null,
            sourceClientId: kw.sourceClientId ?? null,
            assertionOrigin: kw.assertionOrigin,
            reconciliationStatus: "IMPORTED_FROM_ORCID",
            visibility: defaultVisibility,
            lastSeenAt: now,
            importedAt: now,
          },
          update: {
            identityLinkId: activeLink.id,
            title: kw.value,
            sourceName: kw.sourceName ?? null,
            sourceClientId: kw.sourceClientId ?? null,
            assertionOrigin: kw.assertionOrigin,
            withdrawnAt: null,
            removedByUserAt: null,
            lastSeenAt: now,
          },
        });
      }
      if (newInterests.length > 0) {
        await tx.user.update({
          where: { id: userId },
          data: { researchInterests: [...user.researchInterests, ...newInterests] },
        });
      }

      // 3. Websites
      const selectedWebsiteSet = new Set(input.selectedWebsiteKeys ?? []);
      const chosenWebsites = session.mapped.websites.filter((s) => selectedWebsiteSet.has(s.sourceKey));
      for (const site of chosenWebsites) {
        await tx.orcidImportedRecord.upsert({
          where: {
            userId_environment_recordType_sourceKey: {
              userId,
              environment: session.environment,
              recordType: "URL",
              sourceKey: site.sourceKey,
            },
          },
          create: {
            userId,
            identityLinkId: activeLink.id,
            orcid: session.orcid,
            environment: session.environment,
            recordType: "URL",
            sourceKey: site.sourceKey,
            putCode: site.putCode ?? null,
            title: site.name ?? site.url,
            url: site.url,
            sourceName: site.sourceName ?? null,
            sourceClientId: site.sourceClientId ?? null,
            assertionOrigin: site.assertionOrigin,
            reconciliationStatus: "IMPORTED_FROM_ORCID",
            visibility: defaultVisibility,
            lastSeenAt: now,
            importedAt: now,
          },
          update: {
            identityLinkId: activeLink.id,
            title: site.name ?? site.url,
            url: site.url,
            sourceName: site.sourceName ?? null,
            sourceClientId: site.sourceClientId ?? null,
            assertionOrigin: site.assertionOrigin,
            withdrawnAt: null,
            removedByUserAt: null,
            lastSeenAt: now,
          },
        });
      }

      // 4. Educations & Employments (stored strictly as ORCID-imported records; NEVER modifies verified affiliations!)
      const selectedEduSet = new Set(input.selectedEducationKeys ?? []);
      const chosenEdus = session.mapped.educations.filter((e) => selectedEduSet.has(e.sourceKey));
      for (const edu of chosenEdus) {
        await tx.orcidImportedRecord.upsert({
          where: {
            userId_environment_recordType_sourceKey: {
              userId,
              environment: session.environment,
              recordType: "EDUCATION",
              sourceKey: edu.sourceKey,
            },
          },
          create: {
            userId,
            identityLinkId: activeLink.id,
            orcid: session.orcid,
            environment: session.environment,
            recordType: "EDUCATION",
            sourceKey: edu.sourceKey,
            putCode: edu.putCode ?? null,
            organizationName: edu.organizationName,
            departmentName: edu.departmentName ?? null,
            roleTitle: edu.roleTitle ?? null,
            startYear: edu.startYear ?? null,
            startMonth: edu.startMonth ?? null,
            endYear: edu.endYear ?? null,
            endMonth: edu.endMonth ?? null,
            sourceName: edu.sourceName ?? null,
            sourceClientId: edu.sourceClientId ?? null,
            assertionOrigin: edu.assertionOrigin,
            reconciliationStatus: "IMPORTED_FROM_ORCID",
            visibility: defaultVisibility,
            lastSeenAt: now,
            importedAt: now,
          },
          update: {
            identityLinkId: activeLink.id,
            organizationName: edu.organizationName,
            departmentName: edu.departmentName ?? null,
            roleTitle: edu.roleTitle ?? null,
            startYear: edu.startYear ?? null,
            startMonth: edu.startMonth ?? null,
            endYear: edu.endYear ?? null,
            endMonth: edu.endMonth ?? null,
            sourceName: edu.sourceName ?? null,
            sourceClientId: edu.sourceClientId ?? null,
            assertionOrigin: edu.assertionOrigin,
            withdrawnAt: null,
            removedByUserAt: null,
            lastSeenAt: now,
          },
        });
      }

      const selectedEmpSet = new Set(input.selectedEmploymentKeys ?? []);
      const chosenEmps = session.mapped.employments.filter((e) => selectedEmpSet.has(e.sourceKey));
      for (const emp of chosenEmps) {
        await tx.orcidImportedRecord.upsert({
          where: {
            userId_environment_recordType_sourceKey: {
              userId,
              environment: session.environment,
              recordType: "EMPLOYMENT",
              sourceKey: emp.sourceKey,
            },
          },
          create: {
            userId,
            identityLinkId: activeLink.id,
            orcid: session.orcid,
            environment: session.environment,
            recordType: "EMPLOYMENT",
            sourceKey: emp.sourceKey,
            putCode: emp.putCode ?? null,
            organizationName: emp.organizationName,
            departmentName: emp.departmentName ?? null,
            roleTitle: emp.roleTitle ?? null,
            startYear: emp.startYear ?? null,
            startMonth: emp.startMonth ?? null,
            endYear: emp.endYear ?? null,
            endMonth: emp.endMonth ?? null,
            sourceName: emp.sourceName ?? null,
            sourceClientId: emp.sourceClientId ?? null,
            assertionOrigin: emp.assertionOrigin,
            reconciliationStatus: "IMPORTED_FROM_ORCID",
            visibility: defaultVisibility,
            lastSeenAt: now,
            importedAt: now,
          },
          update: {
            identityLinkId: activeLink.id,
            organizationName: emp.organizationName,
            departmentName: emp.departmentName ?? null,
            roleTitle: emp.roleTitle ?? null,
            startYear: emp.startYear ?? null,
            startMonth: emp.startMonth ?? null,
            endYear: emp.endYear ?? null,
            endMonth: emp.endMonth ?? null,
            sourceName: emp.sourceName ?? null,
            sourceClientId: emp.sourceClientId ?? null,
            assertionOrigin: emp.assertionOrigin,
            withdrawnAt: null,
            removedByUserAt: null,
            lastSeenAt: now,
          },
        });
      }

      // 5. Works
      const selectedWorkSet = new Set(input.selectedWorkKeys ?? []);
      const chosenWorks = session.mapped.works.filter((w) => selectedWorkSet.has(w.sourceKey));
      for (const work of chosenWorks) {
        const rec = reconciledByKey.get(work.sourceKey);
        await tx.orcidImportedRecord.upsert({
          where: {
            userId_environment_recordType_sourceKey: {
              userId,
              environment: session.environment,
              recordType: "WORK",
              sourceKey: work.sourceKey,
            },
          },
          create: {
            userId,
            identityLinkId: activeLink.id,
            orcid: session.orcid,
            environment: session.environment,
            recordType: "WORK",
            sourceKey: work.sourceKey,
            putCode: work.putCode ?? null,
            title: work.title,
            subtitle: work.subtitle ?? null,
            publicationYear: work.publicationYear ?? null,
            workType: work.workType ?? null,
            isPreprint: work.isPreprint,
            journalTitle: work.journalTitle ?? null,
            doi: work.doi ?? null,
            externalIds: work.externalIds as unknown as Prisma.InputJsonValue,
            url: work.url ?? null,
            sourceName: work.sourceName ?? null,
            sourceClientId: work.sourceClientId ?? null,
            assertionOrigin: work.assertionOrigin,
            reconciliationStatus: rec?.reconciliationStatus ?? "IMPORTED_FROM_ORCID",
            matchedPaperId: rec?.matchedPaperId ?? null,
            matchedOpenAlexId: rec?.matchedOpenAlexId ?? null,
            reconciliationNote: rec?.reconciliationNote ?? null,
            visibility: defaultVisibility,
            lastSeenAt: now,
            importedAt: now,
          },
          update: {
            identityLinkId: activeLink.id,
            title: work.title,
            subtitle: work.subtitle ?? null,
            publicationYear: work.publicationYear ?? null,
            workType: work.workType ?? null,
            isPreprint: work.isPreprint,
            journalTitle: work.journalTitle ?? null,
            doi: work.doi ?? null,
            externalIds: work.externalIds as unknown as Prisma.InputJsonValue,
            url: work.url ?? null,
            sourceName: work.sourceName ?? null,
            sourceClientId: work.sourceClientId ?? null,
            assertionOrigin: work.assertionOrigin,
            reconciliationStatus: rec?.reconciliationStatus ?? "IMPORTED_FROM_ORCID",
            matchedPaperId: rec?.matchedPaperId ?? null,
            matchedOpenAlexId: rec?.matchedOpenAlexId ?? null,
            reconciliationNote: rec?.reconciliationNote ?? null,
            withdrawnAt: null,
            removedByUserAt: null,
            lastSeenAt: now,
          },
        });
      }

      // 6. Optional Featured Works addition (idempotent, deduplicated, bounded)
      let featuredWorksAddedCount = 0;
      if (input.addSelectedWorksToFeatured && chosenWorks.length > 0) {
        const existingFeatured = await tx.academicFeaturedWork.findMany({
          where: { profileId: profile.id },
          orderBy: { position: "asc" },
        });
        const existingPaperIds = new Set(existingFeatured.flatMap((w) => (w.paperId ? [w.paperId] : [])));
        const existingDois = new Set(
          existingFeatured.flatMap((w) => {
            const norm = normalizeOrcidDoi(w.doi);
            return norm ? [norm] : [];
          }),
        );
        const existingTitles = new Set(
          existingFeatured.flatMap((w) => (w.title ? [normalizeTitle(w.title)] : [])),
        );
        let nextPosition = existingFeatured.length;

        for (const work of chosenWorks) {
          if (nextPosition >= MAX_FEATURED_WORKS) break;
          const rec = reconciledByKey.get(work.sourceKey);
          const normTitle = normalizeTitle(work.title);
          if (
            (rec?.matchedPaperId && existingPaperIds.has(rec.matchedPaperId)) ||
            (work.doi && existingDois.has(work.doi)) ||
            existingTitles.has(normTitle)
          ) {
            continue;
          }
          await tx.academicFeaturedWork.create({
            data: {
              profileId: profile.id,
              position: nextPosition++,
              kind: "PAPER",
              paperId: rec?.matchedPaperId ?? null,
              doi: work.doi ?? null,
              title: work.title.slice(0, 300),
              year: work.publicationYear ?? null,
              source: "ORCID",
            },
          });
          if (rec?.matchedPaperId) existingPaperIds.add(rec.matchedPaperId);
          if (work.doi) existingDois.add(work.doi);
          existingTitles.add(normTitle);
          featuredWorksAddedCount++;
        }
      }

      const syncStatus = await computeAndPersistSyncCounts(tx, userId, {
        identityLinkId: activeLink.id,
        orcid: session.orcid,
        environment: session.environment,
        status: "SYNCED",
        lastSyncedAt: now,
      });

      return {
        orcid: session.orcid,
        environment: session.environment,
        importedAt: now.toISOString(),
        biographyAction,
        addedInterestsCount: newInterests.length,
        importedWebsitesCount: chosenWebsites.length,
        importedEducationsCount: chosenEdus.length,
        importedEmploymentsCount: chosenEmps.length,
        importedWorksCount: chosenWorks.length,
        featuredWorksAddedCount,
        syncStatus,
      };
    });

    await auditService.log("academic_profile.orcid.imported", {
      userId,
      targetTableName: "orcid_sync_states",
      targetRecordId: userId,
      details: {
        orcid: session.orcid,
        environment: session.environment,
        biographyAction: result.biographyAction,
        addedInterestsCount: result.addedInterestsCount,
        importedWorksCount: result.importedWorksCount,
        importedEducationsCount: result.importedEducationsCount,
        importedEmploymentsCount: result.importedEmploymentsCount,
        featuredWorksAddedCount: result.featuredWorksAddedCount,
      },
    });

    return result;
  },

  /**
   * Controlled, user-initiated refresh of already-imported ORCID records.
   * Never overwrites local user profile edits, never resurrects user-removed items,
   * and never auto-publishes brand-new ORCID records without explicit user selection.
   */
  async refreshImportedRecords(userId: string): Promise<OrcidRefreshResult> {
    const prisma = getPrisma();
    const { link, orcid, environment } = await getConnectedOrcidLink(userId);
    const now = new Date();

    let rawRecord: Record<string, unknown>;
    try {
      rawRecord = await fetchOrcidPublicRecord(orcid, environment);
    } catch (error) {
      const code = error instanceof AppError ? error.code : "ORCID_REFRESH_FAILED";
      const summary = error instanceof AppError ? error.message.slice(0, 240) : "ORCID refresh failed.";
      await prisma.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR NO KEY UPDATE`;
        const active = await tx.academicIdentityLink.findFirst({ where: { id: link.id, userId, provider: "ORCID", identifier: orcid, verificationStatus: "PROVIDER_CONNECTED" } });
        if (!active) return;
        await tx.orcidSyncState.upsert({
        where: { userId },
        create: {
          userId,
          identityLinkId: link.id,
          orcid,
          environment,
          status: "ERROR",
          lastAttemptedAt: now,
          lastErrorCode: code,
          lastErrorSummary: summary,
        },
        update: {
          status: "ERROR",
          lastAttemptedAt: now,
          lastErrorCode: code,
          lastErrorSummary: summary,
        },
      });
      });
      throw error;
    }

    const mapped = mapOrcidPublicRecord(rawRecord, orcid);
    const reconciledMap = await reconcileOrcidWorks(mapped.works, { allowOpenAlexFallback: false });

    const workByKey = new Map(mapped.works.map((w) => [w.sourceKey, w]));
    const eduByKey = new Map(mapped.educations.map((e) => [e.sourceKey, e]));
    const empByKey = new Map(mapped.employments.map((e) => [e.sourceKey, e]));
    const kwByKey = new Map(mapped.keywords.map((k) => [k.sourceKey, k]));
    const urlByKey = new Map(mapped.websites.map((u) => [u.sourceKey, u]));

    const outcome = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR NO KEY UPDATE`;
      const activeLink = await tx.academicIdentityLink.findFirst({ where: { id: link.id, userId, provider: "ORCID", identifier: orcid, verificationStatus: "PROVIDER_CONNECTED" } });
      if (!activeLink) throw AppError.conflict("ORCID was disconnected or transferred. Reconnect before synchronizing.", "ORCID_LINK_CHANGED");
      const existing = await tx.orcidImportedRecord.findMany({
        where: { userId, environment },
      });

      const knownKeySet = new Set(existing.map((r) => `${r.recordType}:${r.sourceKey}`));
      let updatedRecordsCount = 0;
      let withdrawnRecordsCount = 0;

      for (const row of existing) {
        if (row.removedByUserAt) continue; // Respect user removal tombstone strictly!

        if (row.recordType === "WORK") {
          const fresh = workByKey.get(row.sourceKey);
          if (!fresh) {
            if (!row.withdrawnAt) {
              await tx.orcidImportedRecord.update({
                where: { id: row.id },
                data: { withdrawnAt: now },
              });
              withdrawnRecordsCount++;
            }
          } else {
            const rec = reconciledMap.get(fresh.sourceKey);
            await tx.orcidImportedRecord.update({
              where: { id: row.id },
              data: {
                title: fresh.title,
                subtitle: fresh.subtitle ?? null,
                publicationYear: fresh.publicationYear ?? null,
                workType: fresh.workType ?? null,
                isPreprint: fresh.isPreprint,
                journalTitle: fresh.journalTitle ?? null,
                doi: fresh.doi ?? null,
                externalIds: fresh.externalIds as unknown as Prisma.InputJsonValue,
                url: fresh.url ?? null,
                sourceName: fresh.sourceName ?? null,
                assertionOrigin: fresh.assertionOrigin,
                reconciliationStatus: rec?.reconciliationStatus ?? row.reconciliationStatus,
                matchedPaperId: rec?.matchedPaperId ?? row.matchedPaperId,
                matchedOpenAlexId: rec?.matchedOpenAlexId ?? row.matchedOpenAlexId,
                reconciliationNote: rec?.reconciliationNote ?? row.reconciliationNote,
                withdrawnAt: null,
                lastSeenAt: now,
              },
            });
            updatedRecordsCount++;
          }
        } else if (row.recordType === "EDUCATION" || row.recordType === "EMPLOYMENT") {
          const fresh = row.recordType === "EDUCATION" ? eduByKey.get(row.sourceKey) : empByKey.get(row.sourceKey);
          if (!fresh) {
            if (!row.withdrawnAt) {
              await tx.orcidImportedRecord.update({ where: { id: row.id }, data: { withdrawnAt: now } });
              withdrawnRecordsCount++;
            }
          } else {
            await tx.orcidImportedRecord.update({
              where: { id: row.id },
              data: {
                organizationName: fresh.organizationName,
                departmentName: fresh.departmentName ?? null,
                roleTitle: fresh.roleTitle ?? null,
                startYear: fresh.startYear ?? null,
                endYear: fresh.endYear ?? null,
                sourceName: fresh.sourceName ?? null,
                assertionOrigin: fresh.assertionOrigin,
                withdrawnAt: null,
                lastSeenAt: now,
              },
            });
            updatedRecordsCount++;
          }
        } else if (row.recordType === "KEYWORD") {
          const fresh = kwByKey.get(row.sourceKey);
          if (!fresh) {
            if (!row.withdrawnAt) {
              await tx.orcidImportedRecord.update({ where: { id: row.id }, data: { withdrawnAt: now } });
              withdrawnRecordsCount++;
            }
          } else {
            await tx.orcidImportedRecord.update({
              where: { id: row.id },
              data: { title: fresh.value, withdrawnAt: null, lastSeenAt: now },
            });
            updatedRecordsCount++;
          }
        } else if (row.recordType === "URL") {
          const fresh = urlByKey.get(row.sourceKey);
          if (!fresh) {
            if (!row.withdrawnAt) {
              await tx.orcidImportedRecord.update({ where: { id: row.id }, data: { withdrawnAt: now } });
              withdrawnRecordsCount++;
            }
          } else {
            await tx.orcidImportedRecord.update({
              where: { id: row.id },
              data: { title: fresh.name ?? fresh.url, url: fresh.url, withdrawnAt: null, lastSeenAt: now },
            });
            updatedRecordsCount++;
          }
        }
      }

      const newAvailableCount =
        mapped.works.filter((w) => !knownKeySet.has(`WORK:${w.sourceKey}`)).length +
        mapped.educations.filter((e) => !knownKeySet.has(`EDUCATION:${e.sourceKey}`)).length +
        mapped.employments.filter((e) => !knownKeySet.has(`EMPLOYMENT:${e.sourceKey}`)).length +
        mapped.keywords.filter((k) => !knownKeySet.has(`KEYWORD:${k.sourceKey}`)).length +
        mapped.websites.filter((u) => !knownKeySet.has(`URL:${u.sourceKey}`)).length;

      const syncStatus = await computeAndPersistSyncCounts(tx, userId, {
        identityLinkId: link.id,
        orcid,
        environment,
        status: mapped.partialWarnings.length > 0 ? "PARTIAL" : "SYNCED",
        lastSyncedAt: now,
      });

      return {
        orcid,
        environment,
        refreshedAt: now.toISOString(),
        updatedRecordsCount,
        withdrawnRecordsCount,
        newAvailableCount,
        partialWarnings: mapped.partialWarnings,
        syncStatus,
      };
    });

    await auditService.log("academic_profile.orcid.refreshed", {
      userId,
      targetTableName: "orcid_sync_states",
      targetRecordId: userId,
      details: {
        orcid,
        environment,
        updatedRecordsCount: outcome.updatedRecordsCount,
        withdrawnRecordsCount: outcome.withdrawnRecordsCount,
        newAvailableCount: outcome.newAvailableCount,
      },
    });

    return outcome;
  },

  async removeImportedRecord(userId: string, recordId: string): Promise<void> {
    const prisma = getPrisma();
    const existing = await prisma.orcidImportedRecord.findFirst({
      where: { id: recordId, userId },
    });
    if (!existing) throw AppError.notFound("Imported ORCID record not found");
    const now = new Date();
    await prisma.$transaction(async (tx) => {
      await tx.orcidImportedRecord.update({
        where: { id: recordId },
        data: { removedByUserAt: now, visibility: "PRIVATE" },
      });
      const link = await tx.academicIdentityLink.findFirst({
        where: { userId, provider: "ORCID", verificationStatus: "PROVIDER_CONNECTED" },
      });
      if (link?.identifier) {
        await computeAndPersistSyncCounts(tx, userId, {
          identityLinkId: link.id,
          orcid: link.identifier,
          environment: orcidEnvironmentFromUrl(link.profileUrl),
          status: "SYNCED",
        });
      }
    });
  },

  async updateImportedRecordVisibility(
    userId: string,
    recordId: string,
    visibility: AcademicIdentityVisibility,
  ): Promise<OrcidImportedRecordView> {
    const prisma = getPrisma();
    const existing = await prisma.orcidImportedRecord.findFirst({
      where: { id: recordId, userId, removedByUserAt: null },
    });
    if (!existing) throw AppError.notFound("Imported ORCID record not found");
    const updated = await prisma.orcidImportedRecord.update({
      where: { id: recordId },
      data: { visibility },
    });
    return mapImportedRecordRow(updated);
  },

  /**
   * Called inside the ORCID disconnect transaction to cleanly invalidate pending previews,
   * stop derived ORCID visibility, and optionally remove imported records per user choice.
   */
  async handleOrcidDisconnected(
    tx: Prisma.TransactionClient,
    userId: string,
    options: { removeImportedRecords?: boolean } = {},
  ): Promise<void> {
    const now = new Date();
    if (options.removeImportedRecords) {
      await tx.orcidImportedRecord.updateMany({
        where: { userId, removedByUserAt: null },
        data: { removedByUserAt: now, identityLinkId: null, visibility: "PRIVATE" },
      });
      const profile = await tx.academicProfile.findUnique({
        where: { userId },
        select: { id: true },
      });
      if (profile) {
        await tx.academicFeaturedWork.deleteMany({
          where: { profileId: profile.id, source: "ORCID" },
        });
      }
    } else {
      // Stop exposing unlinked ORCID imported records in public profile & mentor matching
      await tx.orcidImportedRecord.updateMany({
        where: { userId, removedByUserAt: null },
        data: { identityLinkId: null, visibility: "PRIVATE" },
      });
    }

    await tx.orcidSyncState.upsert({
      where: { userId },
      create: {
        userId,
        identityLinkId: null,
        orcid: null,
        status: "DISCONNECTED",
        lastAttemptedAt: now,
      },
      update: {
        identityLinkId: null,
        status: "DISCONNECTED",
        lastAttemptedAt: now,
        importedWorksCount: options.removeImportedRecords ? 0 : undefined,
        importedEducationCount: options.removeImportedRecords ? 0 : undefined,
        importedEmploymentCount: options.removeImportedRecords ? 0 : undefined,
        importedKeywordsCount: options.removeImportedRecords ? 0 : undefined,
      },
    });

    // Clear any in-flight preview token for this user (non-blocking)
    try {
      const marker = await redis.get(previewUserMarkerKey(userId));
      if (marker) {
        await redis.del(previewRedisKey(marker), previewUserMarkerKey(userId));
      }
    } catch {
      // Best-effort cleanup; confirmImport also verifies activeLink in Postgres!
    }
  },
};
