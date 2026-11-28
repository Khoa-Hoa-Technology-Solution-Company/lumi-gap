import type { ConferenceCcfRank, ConferenceCoreRank, ConferenceFormat, ConferenceIndexing } from "@trend/shared-types";
import { CONFERENCE_CCF_RANKS, CONFERENCE_CORE_RANKS } from "@trend/shared-types";

/**
 * Pure parsing of the ccf-deadlines dataset (https://github.com/ccfddl/ccf-deadlines, MIT licence).
 * One YAML list entry per conference series, each with its yearly editions ("confs") and deadline rounds.
 */
export interface CcfddlRound {
  abstract_deadline?: string | null;
  deadline?: string | null;
  comment?: string | null;
}
export interface CcfddlEdition {
  year?: number;
  id?: string;
  link?: string;
  timeline?: CcfddlRound[];
  timezone?: string;
  date?: string;
  place?: string;
}
export interface CcfddlSeries {
  title?: string;
  description?: string;
  sub?: string;
  rank?: { ccf?: string; core?: string };
  dblp?: string;
  confs?: CcfddlEdition[];
}

export interface DiscoveredConference {
  externalId: string;
  slug: string;
  acronym: string;
  name: string;
  edition: number | null;
  websiteUrl: string | null;
  city: string | null;
  country: string | null;
  format: ConferenceFormat;
  researchAreas: string[];
  topics: string[];
  coreRank: ConferenceCoreRank | null;
  ccfRank: ConferenceCcfRank | null;
  indexing: ConferenceIndexing[];
  abstractDeadline: Date | null;
  submissionDeadline: Date;
  eventStartDate: Date | null;
  eventEndDate: Date | null;
  /** The deadline round used, plus the other rounds, for the source note. */
  roundNote: string | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** CCF subject categories, mapped to research areas and the topics they usually cover. */
const SUBJECTS: Record<string, { areas: string[]; topics: string[] }> = {
  AI: { areas: ["Artificial Intelligence", "Machine Learning"], topics: ["Machine learning", "Deep learning", "Natural language processing", "Computer vision", "Knowledge representation and reasoning", "Multi-agent systems"] },
  CG: { areas: ["Computer Graphics", "Multimedia"], topics: ["Computer graphics", "Visualization", "Image and video processing", "Multimedia systems", "Virtual and augmented reality"] },
  CT: { areas: ["Theoretical Computer Science"], topics: ["Algorithms", "Computational complexity", "Logic in computer science", "Formal methods"] },
  DB: { areas: ["Databases", "Data Mining", "Information Retrieval"], topics: ["Data management", "Data mining", "Information retrieval", "Recommender systems", "Big data analytics"] },
  DS: { areas: ["Computer Architecture", "Distributed Systems"], topics: ["Parallel computing", "Distributed systems", "Cloud computing", "Storage systems", "High-performance computing"] },
  HI: { areas: ["Human-Computer Interaction"], topics: ["Human-computer interaction", "Ubiquitous computing", "User experience", "Accessibility", "Human-AI interaction"] },
  MX: { areas: ["Interdisciplinary Computing"], topics: ["Interdisciplinary computing", "Computational science", "Bioinformatics"] },
  NW: { areas: ["Computer Networks"], topics: ["Computer networks", "Wireless networks", "Internet of Things", "Mobile computing", "Network measurement"] },
  SC: { areas: ["Cybersecurity", "Privacy"], topics: ["Network security", "Cryptography", "Privacy", "Software security", "System security"] },
  SE: { areas: ["Software Engineering", "Programming Languages"], topics: ["Software engineering", "Software testing", "Program analysis", "Programming languages", "Operating systems"] },
};

const COUNTRY_ALIASES: Record<string, string> = {
  usa: "USA", "u.s.a.": "USA", us: "USA", "united states": "USA", "united states of america": "USA",
  uk: "United Kingdom", "u.k.": "United Kingdom", england: "United Kingdom", scotland: "United Kingdom",
  korea: "South Korea", "republic of korea": "South Korea", "south korea": "South Korea",
  "pr china": "China", "p.r. china": "China", "p. r. china": "China", prc: "China",
  uae: "United Arab Emirates", "viet nam": "Vietnam", czechia: "Czech Republic", "the netherlands": "Netherlands",
};

const VIRTUAL_PLACES = new Set(["virtual", "online", "virtual conference", "online conference", "tba", "tbd"]);

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

export function slugify(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[^\x00-\x7F]/g, "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
}

/** Hours from UTC. ccf-deadlines uses "UTC-12", "AoE", "UTC+8", "UTC", "PT"... Unknown zones fall back to AoE. */
export function timezoneOffsetHours(timezone: string | undefined): number {
  const tz = (timezone ?? "").trim().toUpperCase();
  if (!tz || tz === "AOE") return -12;
  if (tz === "PT" || tz === "PST") return -8;
  if (tz === "PDT") return -7;
  const match = /^(?:UTC|GMT)\s*([+-]\s*\d{1,2})?$/.exec(tz);
  if (!match) return -12;
  return match[1] ? Number(match[1].replace(/\s+/g, "")) : 0;
}

/** "2026-12-11 23:59:59" in the given zone → Date. Null for TBD or anything unparseable. */
export function parseDeadline(value: string | null | undefined, offsetHours: number): Date | null {
  if (!value) return null;
  const match = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(String(value).trim());
  if (!match) return null;
  const [, day, hh = "23", mm = "59", ss = "59"] = match;
  const sign = offsetHours < 0 ? "-" : "+";
  const offset = `${sign}${String(Math.abs(offsetHours)).padStart(2, "0")}:00`;
  const date = new Date(`${day}T${hh}:${mm}:${ss}${offset}`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function titleCase(value: string): string {
  return value.toLowerCase().replace(/\b\p{L}/gu, (letter) => letter.toUpperCase());
}

const US_STATES = new Set([
  "al", "ak", "az", "ar", "ca", "co", "ct", "de", "fl", "ga", "hi", "id", "il", "in", "ia", "ks", "ky", "la", "me", "md",
  "ma", "mi", "mn", "ms", "mo", "mt", "ne", "nv", "nh", "nj", "nm", "ny", "nc", "nd", "oh", "ok", "or", "pa", "ri", "sc",
  "sd", "tn", "tx", "ut", "vt", "va", "wa", "wv", "wi", "wy", "dc",
  "alabama", "alaska", "arizona", "arkansas", "california", "colorado", "connecticut", "delaware", "florida", "georgia",
  "hawaii", "idaho", "illinois", "indiana", "iowa", "kansas", "kentucky", "louisiana", "maine", "maryland", "massachusetts",
  "michigan", "minnesota", "mississippi", "missouri", "montana", "nebraska", "nevada", "new hampshire", "new jersey",
  "new mexico", "new york", "north carolina", "north dakota", "ohio", "oklahoma", "oregon", "pennsylvania", "rhode island",
  "south carolina", "south dakota", "tennessee", "texas", "utah", "vermont", "virginia", "washington", "west virginia",
  "wisconsin", "wyoming",
]);
const CANADIAN_PROVINCES = new Set([
  "on", "bc", "qc", "ab", "mb", "sk", "ns", "nb", "nl", "pe",
  "ontario", "british columbia", "quebec", "alberta", "manitoba", "saskatchewan", "nova scotia", "new brunswick",
]);

function normalizeCountry(raw: string): string {
  const cleaned = raw.trim().replace(/\.$/, "");
  // "San Diego, CA" / "Boulder, Colorado" end in a US state; "Toronto, ON" in a Canadian province.
  if (US_STATES.has(cleaned.toLowerCase())) return "USA";
  if (CANADIAN_PROVINCES.has(cleaned.toLowerCase())) return "Canada";
  const alias = COUNTRY_ALIASES[cleaned.toLowerCase()];
  if (alias) return alias;
  return cleaned === cleaned.toUpperCase() && cleaned.length > 3 ? titleCase(cleaned) : cleaned;
}

export function parsePlace(place: string | undefined): { city: string | null; country: string | null; format: ConferenceFormat } {
  const value = (place ?? "").trim();
  if (!value || VIRTUAL_PLACES.has(value.toLowerCase())) {
    return { city: null, country: null, format: value.toLowerCase().startsWith("virtual") || value.toLowerCase().startsWith("online") ? "VIRTUAL" : "IN_PERSON" };
  }
  // "Belgium and Online", "China / Online", "Lisbon (hybrid)": in person with remote attendance.
  const hybrid = /hybrid|\bonline\b|\bvirtual\b/i.test(value);
  const parts = value
    .replace(/\(.*?\)/g, "")
    .replace(/\s*(?:\/|&|\+|\band\b)\s*(?:online|virtual|hybrid)\b.*$/i, "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0) return { city: null, country: null, format: hybrid ? "HYBRID" : "IN_PERSON" };
  const country = normalizeCountry(parts[parts.length - 1]!);
  const city = parts.length > 1 ? (parts[0] === parts[0]!.toUpperCase() ? titleCase(parts[0]!) : parts[0]!) : null;
  return { city, country, format: hybrid ? "HYBRID" : "IN_PERSON" };
}

function monthIndex(word: string | undefined): number {
  return word ? MONTHS.indexOf(word.slice(0, 3).toLowerCase()) : -1;
}

/** "February 27-March 2, 2025" / "July 21-27, 2024" / "Nov. 3–7, 2026" → UTC days. */
export function parseEventDates(text: string | undefined): { start: Date | null; end: Date | null } {
  const match = /^([A-Za-z]+)\.?\s+(\d{1,2})(?:\s*[-–]\s*(?:([A-Za-z]+)\.?\s+)?(\d{1,2}))?,?\s+(\d{4})$/.exec((text ?? "").trim());
  if (!match) return { start: null, end: null };
  const [, startMonthWord, startDay, endMonthWord, endDay, yearText] = match;
  const startMonth = monthIndex(startMonthWord);
  const endMonth = endMonthWord ? monthIndex(endMonthWord) : startMonth;
  if (startMonth < 0 || endMonth < 0) return { start: null, end: null };
  const year = Number(yearText);
  const start = new Date(Date.UTC(year, startMonth, Number(startDay)));
  const end = new Date(Date.UTC(endMonth < startMonth ? year + 1 : year, endMonth, Number(endDay ?? startDay)));
  return { start, end };
}

function pickRank<T extends string>(value: string | undefined, allowed: readonly T[]): T | null {
  const rank = (value ?? "").trim().toUpperCase() as T;
  return allowed.includes(rank) ? rank : null;
}

interface ParsedRound {
  abstract: Date | null;
  paper: Date;
  comment: string | null;
}

/**
 * Turns the dataset into editions worth listing: the next open round of each edition, or its last round when
 * it closed within `keepClosedDays`. Current or future editions still without a deadline (TBD) are counted as
 * skipped; past editions are simply ignored.
 */
export function parseCcfddl(series: CcfddlSeries[], now: Date, keepClosedDays = 60): { editions: DiscoveredConference[]; skippedNoDeadline: number; seriesRead: number } {
  const editions: DiscoveredConference[] = [];
  const seen = new Set<string>();
  let skippedNoDeadline = 0;
  const closedCutoff = now.getTime() - keepClosedDays * DAY_MS;

  for (const s of Array.isArray(series) ? series : []) {
    const title = (s?.title ?? "").trim();
    if (!title) continue;
    const subject = SUBJECTS[(s.sub ?? "").trim().toUpperCase()];
    for (const conf of Array.isArray(s.confs) ? s.confs : []) {
      const offset = timezoneOffsetHours(conf.timezone);
      const rounds: ParsedRound[] = (Array.isArray(conf.timeline) ? conf.timeline : [])
        .map((round) => {
          const paper = parseDeadline(round?.deadline, offset);
          if (!paper) return null;
          const abstract = parseDeadline(round?.abstract_deadline, offset);
          return { paper, abstract: abstract && abstract <= paper ? abstract : null, comment: round?.comment?.trim() || null };
        })
        .filter((round): round is ParsedRound => round !== null)
        .sort((a, b) => a.paper.getTime() - b.paper.getTime());
      if (rounds.length === 0) {
        if (Number(conf.year) >= now.getUTCFullYear()) skippedNoDeadline += 1;
        continue;
      }
      const chosen = rounds.find((round) => round.paper.getTime() >= now.getTime()) ?? rounds[rounds.length - 1]!;
      if (chosen.paper.getTime() < closedCutoff) continue;

      const year = Number.isInteger(conf.year) ? Number(conf.year) : null;
      const externalId = String(conf.id ?? `${title}-${year ?? ""}`).trim().slice(0, 80);
      const slug = slugify(year ? `${title}-${year}` : title);
      if (!slug || seen.has(slug) || seen.has(`id:${externalId}`)) continue;
      seen.add(slug);
      seen.add(`id:${externalId}`);

      const place = parsePlace(conf.place);
      const event = parseEventDates(conf.date);
      const otherRounds = rounds.filter((round) => round !== chosen && round.paper.getTime() >= now.getTime());
      const roundNote = [
        chosen.comment ? `Round: ${chosen.comment}` : null,
        otherRounds.length ? `Other rounds: ${otherRounds.map((round) => `${round.comment ?? "round"} (${round.paper.toISOString().slice(0, 10)})`).join("; ")}` : null,
      ].filter(Boolean).join(". ") || null;

      editions.push({
        externalId,
        slug,
        acronym: title.slice(0, 40),
        name: ((s.description ?? "").trim() || title).slice(0, 300),
        edition: year,
        websiteUrl: /^https?:\/\//i.test(conf.link ?? "") ? conf.link!.trim() : null,
        city: place.city?.slice(0, 120) ?? null,
        country: place.country?.slice(0, 120) ?? null,
        format: place.format,
        researchAreas: subject?.areas ?? [],
        topics: subject?.topics ?? [],
        coreRank: pickRank(s.rank?.core, CONFERENCE_CORE_RANKS),
        ccfRank: pickRank(s.rank?.ccf, CONFERENCE_CCF_RANKS),
        indexing: s.dblp ? ["DBLP"] : [],
        abstractDeadline: chosen.abstract,
        submissionDeadline: chosen.paper,
        eventStartDate: event.start,
        eventEndDate: event.end,
        roundNote,
      });
    }
  }
  return { editions, skippedNoDeadline, seriesRead: Array.isArray(series) ? series.length : 0 };
}
