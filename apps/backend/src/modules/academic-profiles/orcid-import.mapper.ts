import {
  ACADEMIC_BIOGRAPHY_MAX_CHARACTERS,
  type OrcidAssertionOrigin,
  type OrcidExternalIdentifier,
} from "@trend/shared-types";

export interface MappedOrcidWork {
  sourceKey: string;
  putCode?: string;
  title: string;
  subtitle?: string;
  publicationYear?: number;
  workType?: string;
  isPreprint: boolean;
  journalTitle?: string;
  doi?: string;
  externalIds: OrcidExternalIdentifier[];
  url?: string;
  sourceName?: string;
  sourceClientId?: string;
  assertionOrigin: OrcidAssertionOrigin;
}

export interface MappedOrcidAffiliation {
  sourceKey: string;
  putCode?: string;
  recordType: "EDUCATION" | "EMPLOYMENT";
  organizationName: string;
  departmentName?: string;
  roleTitle?: string;
  startYear?: number;
  startMonth?: number;
  endYear?: number;
  endMonth?: number;
  sourceName?: string;
  sourceClientId?: string;
  assertionOrigin: OrcidAssertionOrigin;
}

export interface MappedOrcidKeyword {
  sourceKey: string;
  putCode?: string;
  value: string;
  sourceName?: string;
  sourceClientId?: string;
  assertionOrigin: OrcidAssertionOrigin;
}

export interface MappedOrcidWebsite {
  sourceKey: string;
  putCode?: string;
  name?: string;
  url: string;
  sourceName?: string;
  sourceClientId?: string;
  assertionOrigin: OrcidAssertionOrigin;
}

export interface MappedOrcidPublicRecord {
  biography?: string;
  keywords: MappedOrcidKeyword[];
  websites: MappedOrcidWebsite[];
  educations: MappedOrcidAffiliation[];
  employments: MappedOrcidAffiliation[];
  works: MappedOrcidWork[];
  partialWarnings: string[];
}

const MAX_WORKS = 200;
const MAX_AFFILIATIONS = 50;
const MAX_KEYWORDS = 50;
const MAX_WEBSITES = 30;

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function cleanString(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.replace(/\s+/g, " ").trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, maxLen);
}

function cleanParagraph(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, maxLen);
}

function safeHttpUrl(value: unknown, maxLen = 500): string | undefined {
  const raw = cleanString(value, maxLen);
  if (!raw) return undefined;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return undefined;
    return parsed.toString().slice(0, maxLen);
  } catch {
    return undefined;
  }
}

function parseYear(dateContainer: unknown): number | undefined {
  const rec = asRecord(dateContainer);
  const yearObj = asRecord(rec.year);
  const raw = yearObj.value ?? rec.year;
  if (typeof raw === "number" && Number.isInteger(raw) && raw >= 1800 && raw <= 2150) {
    return raw;
  }
  if (typeof raw === "string" && /^\d{4}$/.test(raw.trim())) {
    const num = Number(raw.trim());
    if (num >= 1800 && num <= 2150) return num;
  }
  return undefined;
}

function parseMonth(dateContainer: unknown): number | undefined {
  const rec = asRecord(dateContainer);
  const monthObj = asRecord(rec.month);
  const raw = monthObj.value ?? rec.month;
  if (typeof raw === "number" && Number.isInteger(raw) && raw >= 1 && raw <= 12) return raw;
  if (typeof raw === "string" && /^\d{1,2}$/.test(raw.trim())) {
    const num = Number(raw.trim());
    if (num >= 1 && num <= 12) return num;
  }
  return undefined;
}

export function normalizeOrcidDoi(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  const stripped = raw
    .trim()
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "")
    .replace(/^doi:\s*/i, "")
    .trim();
  if (!stripped || stripped.length > 200) return undefined;
  if (!/^10\.\d{4,9}\/\S+$/i.test(stripped)) return undefined;
  return stripped.toLowerCase();
}

function parseSource(container: Record<string, unknown>, ownerOrcid: string): {
  sourceName?: string;
  sourceClientId?: string;
  assertionOrigin: OrcidAssertionOrigin;
} {
  const source = asRecord(container.source);
  const sourceName =
    cleanString(asRecord(source["assertion-origin-name"]).value, 240) ??
    cleanString(asRecord(source["source-name"]).value, 240);
  const sourceClientId =
    cleanString(asRecord(source["source-client-id"]).path, 120) ??
    cleanString(asRecord(source["assertion-origin-client-id"]).path, 120);
  const sourceOrcidPath = cleanString(asRecord(source["source-orcid"]).path, 40);

  let assertionOrigin: OrcidAssertionOrigin = "ORCID_RECORD_HOLDER";
  if (sourceClientId) {
    assertionOrigin = "ORGANIZATION_ASSERTED";
  } else if (sourceOrcidPath && sourceOrcidPath.toUpperCase() !== ownerOrcid.toUpperCase()) {
    assertionOrigin = "EXTERNAL_SOURCE";
  }

  return { sourceName, sourceClientId, assertionOrigin };
}

function parseExternalIds(container: unknown): {
  externalIds: OrcidExternalIdentifier[];
  doi?: string;
} {
  const list = asArray(asRecord(container)["external-id"]);
  const seen = new Set<string>();
  const externalIds: OrcidExternalIdentifier[] = [];
  let doi: string | undefined;

  for (const item of list) {
    const rec = asRecord(item);
    const type = cleanString(rec["external-id-type"], 40)?.toLowerCase();
    const rawValue = cleanString(rec["external-id-value"], 200);
    if (!type || !rawValue) continue;

    const relationshipRaw = cleanString(rec["external-id-relationship"], 32)?.toUpperCase();
    const normalizedValue = type === "doi" ? (normalizeOrcidDoi(rawValue) ?? rawValue) : rawValue;
    const dedupeKey = `${type}:${normalizedValue.toLowerCase()}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const url = safeHttpUrl(asRecord(rec["external-id-url"]).value, 500);
    externalIds.push({
      type,
      value: normalizedValue,
      ...(url ? { url } : {}),
      ...(relationshipRaw ? { relationship: relationshipRaw } : {}),
    });

    if (type === "doi" && relationshipRaw !== "PART_OF") {
      const validDoi = normalizeOrcidDoi(rawValue);
      if (validDoi && !doi) doi = validDoi;
    }
  }

  return { externalIds: externalIds.slice(0, 12), doi };
}

function parseAffiliations(
  section: unknown,
  summaryKey: "education-summary" | "employment-summary",
  recordType: "EDUCATION" | "EMPLOYMENT",
  ownerOrcid: string,
): MappedOrcidAffiliation[] {
  const groups = asArray(asRecord(section)["affiliation-group"]);
  const results: MappedOrcidAffiliation[] = [];
  const seenKeys = new Set<string>();

  for (const group of groups) {
    const summaries = asArray(asRecord(group).summaries);
    // Iterate ALL summaries per group — each may have a distinct put-code, source or date range.
    for (const summaryWrapper of summaries) {
      const summary = asRecord(asRecord(summaryWrapper)[summaryKey]);
      const organizationName = cleanString(asRecord(summary.organization).name, 240);
      if (!organizationName) continue;

      const putCode = summary["put-code"] !== undefined && summary["put-code"] !== null
        ? String(summary["put-code"]).slice(0, 64)
        : undefined;
      const departmentName = cleanString(summary["department-name"], 240);
      const roleTitle = cleanString(summary["role-title"], 240);
      const startYear = parseYear(summary["start-date"]);
      const startMonth = parseMonth(summary["start-date"]);
      const endYear = parseYear(summary["end-date"]);
      const endMonth = parseMonth(summary["end-date"]);
      const sourceKey = putCode
        ? `put:${putCode}`
        : `${recordType.toLowerCase()}:${organizationName.toLowerCase()}:${(roleTitle ?? "").toLowerCase()}:${startYear ?? ""}`.slice(0, 180);

      if (seenKeys.has(sourceKey)) continue;
      seenKeys.add(sourceKey);

      results.push({
        sourceKey,
        putCode,
        recordType,
        organizationName,
        departmentName,
        roleTitle,
        startYear,
        startMonth,
        endYear,
        endMonth,
        ...parseSource(summary, ownerOrcid),
      });

      if (results.length >= MAX_AFFILIATIONS) break;
    }
    if (results.length >= MAX_AFFILIATIONS) break;
  }

  return results;
}

function choosePreferredWorkSummary(summaries: unknown[]): Record<string, unknown> | null {
  const valid = summaries.map(asRecord).filter((s) => Boolean(cleanString(asRecord(asRecord(s.title).title).value, 500)));
  if (valid.length === 0) return null;
  if (valid.length === 1) return valid[0]!;

  // Prefer published non-preprint over preprint, then highest display-index
  return [...valid].sort((a, b) => {
    const aPreprint = String(a.type ?? "").toLowerCase() === "preprint" ? 1 : 0;
    const bPreprint = String(b.type ?? "").toLowerCase() === "preprint" ? 1 : 0;
    if (aPreprint !== bPreprint) return aPreprint - bPreprint;
    const aIdx = Number(a["display-index"] ?? 0);
    const bIdx = Number(b["display-index"] ?? 0);
    return bIdx - aIdx;
  })[0]!;
}

/**
 * Pure defensive mapper converting an official ORCID API v3.0 `/record` JSON object
 * into structured, bounded, provenance-preserving preview entries.
 * Never invents missing fields and never assumes ORCID data is institutionally verified.
 */
export function mapOrcidPublicRecord(
  raw: Record<string, unknown>,
  ownerOrcid: string,
): MappedOrcidPublicRecord {
  const partialWarnings: string[] = [];
  const person = asRecord(raw.person);
  const activities = asRecord(raw["activities-summary"]);

  // Biography
  const biography = cleanParagraph(
    asRecord(person.biography).content,
    ACADEMIC_BIOGRAPHY_MAX_CHARACTERS,
  );

  // Keywords
  const keywords: MappedOrcidKeyword[] = [];
  const seenKeywords = new Set<string>();
  for (const item of asArray(asRecord(person.keywords).keyword)) {
    const rec = asRecord(item);
    const value = cleanString(rec.content, 100);
    if (!value) continue;
    const norm = value.toLowerCase();
    if (seenKeywords.has(norm)) continue;
    seenKeywords.add(norm);
    const putCode = rec["put-code"] !== undefined && rec["put-code"] !== null
      ? String(rec["put-code"]).slice(0, 64)
      : undefined;
    keywords.push({
      sourceKey: `kw:${norm}`.slice(0, 180),
      putCode,
      value,
      ...parseSource(rec, ownerOrcid),
    });
    if (keywords.length >= MAX_KEYWORDS) break;
  }

  // Researcher URLs / Websites
  const websites: MappedOrcidWebsite[] = [];
  const seenUrls = new Set<string>();
  for (const item of asArray(asRecord(person["researcher-urls"])["researcher-url"])) {
    const rec = asRecord(item);
    const url = safeHttpUrl(asRecord(rec.url).value, 500);
    if (!url) continue;
    const normUrl = url.toLowerCase();
    if (seenUrls.has(normUrl)) continue;
    seenUrls.add(normUrl);
    const putCode = rec["put-code"] !== undefined && rec["put-code"] !== null
      ? String(rec["put-code"]).slice(0, 64)
      : undefined;
    websites.push({
      sourceKey: putCode ? `put:${putCode}` : `url:${normUrl}`.slice(0, 180),
      putCode,
      name: cleanString(rec["url-name"], 160),
      url,
      ...parseSource(rec, ownerOrcid),
    });
    if (websites.length >= MAX_WEBSITES) break;
  }

  // Educations & Employments
  const educations = parseAffiliations(
    activities.educations,
    "education-summary",
    "EDUCATION",
    ownerOrcid,
  );
  const employments = parseAffiliations(
    activities.employments,
    "employment-summary",
    "EMPLOYMENT",
    ownerOrcid,
  );

  // Works (grouped by ORCID work groups so duplicate publisher/preprint versions are reconciled cleanly)
  const rawWorkGroups = asArray(asRecord(activities.works).group);
  if (rawWorkGroups.length > MAX_WORKS) {
    partialWarnings.push(`Showing the first ${MAX_WORKS} of ${rawWorkGroups.length} public ORCID work groups.`);
  }

  const works: MappedOrcidWork[] = [];
  const seenWorkKeys = new Set<string>();
  for (const group of rawWorkGroups.slice(0, MAX_WORKS)) {
    const groupRec = asRecord(group);
    const summary = choosePreferredWorkSummary(asArray(groupRec["work-summary"]));
    if (!summary) continue;

    const titleObj = asRecord(summary.title);
    const title = cleanString(asRecord(titleObj.title).value, 500);
    if (!title) continue;
    const subtitle = cleanString(asRecord(titleObj.subtitle).value, 500);
    const publicationYear = parseYear(summary["publication-date"]);
    const workType = cleanString(summary.type, 80)?.toLowerCase();
    const isPreprint = workType === "preprint";
    const journalTitle = cleanString(asRecord(summary["journal-title"]).value, 300);
    const url = safeHttpUrl(asRecord(summary.url).value, 500);

    // Combine group-level and summary-level external IDs, preferring summary DOI when available
    const summaryIds = parseExternalIds(summary["external-ids"]);
    const groupIds = parseExternalIds(groupRec["external-ids"]);
    const mergedIds = [...summaryIds.externalIds];
    for (const gid of groupIds.externalIds) {
      if (!mergedIds.some((e) => e.type === gid.type && e.value.toLowerCase() === gid.value.toLowerCase())) {
        mergedIds.push(gid);
      }
    }
    const doi = summaryIds.doi ?? groupIds.doi;
    const putCode = summary["put-code"] !== undefined && summary["put-code"] !== null
      ? String(summary["put-code"]).slice(0, 64)
      : undefined;
    const sourceKey = putCode
      ? `put:${putCode}`
      : doi
        ? `doi:${doi}`.slice(0, 180)
        : `title:${title.toLowerCase().slice(0, 140)}:${publicationYear ?? ""}`.slice(0, 180);

    if (seenWorkKeys.has(sourceKey)) continue;
    seenWorkKeys.add(sourceKey);

    works.push({
      sourceKey,
      putCode,
      title,
      subtitle,
      publicationYear,
      workType,
      isPreprint,
      journalTitle,
      doi,
      externalIds: mergedIds.slice(0, 12),
      url,
      ...parseSource(summary, ownerOrcid),
    });
  }

  return {
    biography,
    keywords,
    websites,
    educations,
    employments,
    works,
    partialWarnings,
  };
}
