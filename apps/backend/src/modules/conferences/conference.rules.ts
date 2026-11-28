import type {
  ConferenceCoreRank,
  ConferenceCount,
  ConferenceDeadlineState,
  ConferenceIndexing,
  ConferencePaperType,
  ConferenceStats,
} from "@trend/shared-types";
import { CONFERENCE_CORE_RANKS } from "@trend/shared-types";

const DAY_MS = 24 * 60 * 60 * 1000;
export const CLOSING_SOON_DAYS = 14;

/** The fields of a conference row the pure rules below need. */
export interface ConferenceFacts {
  id: string;
  acronym: string;
  name: string;
  researchAreas: string[];
  topics: string[];
  paperTypes: string[];
  coreRank: string | null;
  scopusIndexed: boolean;
  indexing: string[];
  country: string | null;
  abstractDeadline: Date | null;
  submissionDeadline: Date;
}

/** Abstract deadline while it is still ahead, otherwise the paper deadline. */
export function nextDeadline(c: Pick<ConferenceFacts, "abstractDeadline" | "submissionDeadline">, now: Date): Date {
  if (c.abstractDeadline && c.abstractDeadline.getTime() >= now.getTime()) return c.abstractDeadline;
  return c.submissionDeadline;
}

/** Whole days left before `deadline`; rounds up so a deadline later today is "0 days", negative once passed. */
export function daysUntil(deadline: Date, now: Date): number {
  const diff = deadline.getTime() - now.getTime();
  return diff >= 0 ? Math.floor(diff / DAY_MS) : -Math.ceil(-diff / DAY_MS);
}

export function deadlineState(c: Pick<ConferenceFacts, "abstractDeadline" | "submissionDeadline">, now: Date): ConferenceDeadlineState {
  if (c.submissionDeadline.getTime() < now.getTime()) return "CLOSED";
  return daysUntil(nextDeadline(c, now), now) <= CLOSING_SOON_DAYS ? "CLOSING_SOON" : "OPEN";
}

/** "TBA" is a placeholder, not a country. */
const PLACEHOLDER_COUNTRIES = new Set(["tba", "tbd", "n/a"]);
const knownCountry = (country: string | null) => Boolean(country && !PLACEHOLDER_COUNTRIES.has(country.trim().toLowerCase()));

function countBy<K extends string>(values: Iterable<K>): ConferenceCount<K>[] {
  const counts = new Map<K, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts.entries()]
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

/**
 * Aggregates the filtered conferences. `all` is the unfiltered catalogue (published), used only to
 * list every area and country for the filter controls.
 */
export function buildConferenceStats(rows: ConferenceFacts[], all: Pick<ConferenceFacts, "researchAreas" | "country">[], now: Date): ConferenceStats {
  const open = rows.filter((r) => r.submissionDeadline.getTime() >= now.getTime());
  const closingWithin = (days: number) => open.filter((r) => daysUntil(nextDeadline(r, now), now) <= days).length;
  const rankOrder = new Map<string, number>([...CONFERENCE_CORE_RANKS, "UNRANKED"].map((rank, index) => [rank, index]));

  return {
    total: rows.length,
    open: open.length,
    closed: rows.length - open.length,
    closingIn7Days: closingWithin(7),
    closingIn30Days: closingWithin(30),
    closingIn90Days: closingWithin(90),
    scopusIndexed: rows.filter((r) => r.scopusIndexed).length,
    ranked: rows.filter((r) => r.coreRank).length,
    byCoreRank: countBy(rows.map((r) => (r.coreRank ?? "UNRANKED") as ConferenceCoreRank | "UNRANKED"))
      .sort((a, b) => (rankOrder.get(a.key) ?? 99) - (rankOrder.get(b.key) ?? 99)),
    byIndexing: countBy(rows.flatMap((r) => r.indexing as ConferenceIndexing[])),
    byPaperType: countBy(rows.flatMap((r) => r.paperTypes as ConferencePaperType[])),
    byArea: countBy(rows.flatMap((r) => r.researchAreas)).slice(0, 12),
    byCountry: countBy(rows.flatMap((r) => (knownCountry(r.country) ? [r.country!] : []))).slice(0, 12),
    byDeadlineMonth: countBy(open.map((r) => nextDeadline(r, now).toISOString().slice(0, 7)))
      .sort((a, b) => a.key.localeCompare(b.key)),
    areas: [...new Set(all.flatMap((r) => r.researchAreas))].sort((a, b) => a.localeCompare(b)),
    countries: [...new Set(all.flatMap((r) => (knownCountry(r.country) ? [r.country!] : [])))].sort((a, b) => a.localeCompare(b)),
  };
}

// ---------------------------------------------------------------------------
// Project ↔ conference matching (deterministic shortlist before the LLM)
// ---------------------------------------------------------------------------

const STOPWORDS = new Set([
  "a", "an", "and", "are", "as", "at", "based", "by", "for", "from", "in", "into", "is", "of", "on", "or", "the", "to",
  "using", "via", "with", "toward", "towards", "study", "approach", "analysis", "research", "system", "systems", "new",
  "cua", "cho", "cac", "va", "trong", "nghien", "cuu", "ung", "dung", "mot", "nhung", "voi", "de", "tai", "du", "an",
  "he", "thong", "phan", "tich", "dua", "tren", "ve", "la",
]);

export function normalizeText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\u0111/gi, "d")
    .toLowerCase();
}

/** Unigrams (and bigrams of them) without stopwords; used for the overlap score. */
export function terms(text: string): Set<string> {
  const words = normalizeText(text).split(/[^a-z0-9*+#]+/).filter((w) => w.length > 1 && !STOPWORDS.has(w));
  const out = new Set<string>(words);
  for (let i = 0; i + 1 < words.length; i += 1) out.add(`${words[i]} ${words[i + 1]}`);
  return out;
}

export interface ProjectProfile {
  title: string;
  description: string | null;
  researchField: string | null;
  researchAreas: string[];
  researchKeywords: string[];
  researchStage: string | null;
}

export interface CandidateScore {
  conferenceId: string;
  score: number;
  matchedTopics: string[];
}

const RANK_BONUS: Record<string, number> = { "A*": 6, A: 5, B: 3, C: 1 };

/** Days a project at this stage typically still needs before a paper can be submitted. */
export function stageLeadDays(stage: string | null): number {
  switch (stage) {
    case "WRITING":
    case "REVIEW":
      return 14;
    case "DESIGN":
    case "GAP_VALIDATION":
      return 45;
    case "EXTRACTION":
      return 60;
    case "SCREENING":
      return 75;
    case "DISCOVERY":
      return 90;
    default:
      return 60;
  }
}

export function readinessFor(stage: string | null, daysLeft: number): "ON_TRACK" | "TIGHT" | "AT_RISK" {
  const needed = stageLeadDays(stage);
  if (daysLeft >= needed) return "ON_TRACK";
  if (daysLeft >= needed * 0.6) return "TIGHT";
  return "AT_RISK";
}

/**
 * Scores a conference for a project: topic/keyword overlap dominates, then ranking, Scopus indexing and
 * whether the deadline leaves enough time for the project's stage. Explainable and stable for tests.
 */
export function scoreConference(project: ProjectProfile, conference: ConferenceFacts, now: Date): CandidateScore {
  const keywordTerms = new Set<string>();
  for (const keyword of [...project.researchKeywords, ...project.researchAreas, project.researchField ?? ""]) {
    for (const term of terms(keyword)) keywordTerms.add(term);
  }
  const textTerms = terms(`${project.title} ${project.description ?? ""}`);

  let overlap = 0;
  const matched: string[] = [];
  for (const topic of [...conference.topics, ...conference.researchAreas]) {
    const topicTerms = terms(topic);
    let hit = 0;
    for (const term of topicTerms) {
      if (keywordTerms.has(term)) hit += term.includes(" ") ? 3 : 2;
      else if (textTerms.has(term)) hit += term.includes(" ") ? 2 : 1;
    }
    if (hit > 0) {
      overlap += hit;
      if (matched.length < 6) matched.push(topic);
    }
  }

  // Synced conferences often only carry broad area topics; their full name ("... Computer Vision ...") still says a lot.
  const nameOverlap = [...terms(conference.name)].filter((term) => term.includes(" ") && (keywordTerms.has(term) || textTerms.has(term))).length;
  overlap += nameOverlap;

  const daysLeft = daysUntil(nextDeadline(conference, now), now);
  const readiness = readinessFor(project.researchStage, daysLeft);
  const timing = readiness === "ON_TRACK" ? 3 : readiness === "TIGHT" ? 1 : -3;
  const score = overlap * 4 + (RANK_BONUS[conference.coreRank ?? ""] ?? 0) + (conference.scopusIndexed ? 2 : 0) + timing;
  return { conferenceId: conference.id, score, matchedTopics: matched };
}

/** Top `limit` conferences, topic matches first; non-matching ones fill the list so the LLM still has choices. */
export function shortlistConferences(project: ProjectProfile, conferences: ConferenceFacts[], now: Date, limit: number): CandidateScore[] {
  return conferences
    .map((conference) => scoreConference(project, conference, now))
    .sort((a, b) => Number(b.matchedTopics.length > 0) - Number(a.matchedTopics.length > 0) || b.score - a.score)
    .slice(0, limit);
}

/** Maps a raw score to the 0-100 fit score shown when the rules fallback is used. */
export function fitFromScore(score: number, best: number): number {
  if (best <= 0) return Math.max(5, Math.min(40, 20 + score * 2));
  return Math.max(5, Math.min(95, Math.round((score / best) * 90)));
}
