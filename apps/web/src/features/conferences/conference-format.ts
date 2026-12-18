import type {
  ConferenceCoreRank,
  ConferenceDeadlineState,
  ConferenceFormat,
  ConferenceIndexing,
  ConferencePaperType,
} from "@trend/shared-types";

export const PAPER_TYPE_LABELS: Record<ConferencePaperType, string> = {
  FULL: "Full paper",
  SHORT: "Short paper",
  POSTER: "Poster",
  DEMO: "Demo",
  WORKSHOP: "Workshop",
  DOCTORAL: "Doctoral consortium",
  INDUSTRY: "Industry track",
};

export const INDEXING_LABELS: Record<ConferenceIndexing, string> = {
  SCOPUS: "Scopus",
  WOS: "Web of Science",
  EI: "EI Compendex",
  IEEE_XPLORE: "IEEE Xplore",
  ACM_DL: "ACM Digital Library",
  DBLP: "DBLP",
  SPRINGER: "SpringerLink",
};

export const FORMAT_LABELS: Record<ConferenceFormat, string> = {
  IN_PERSON: "In person",
  HYBRID: "Hybrid",
  VIRTUAL: "Virtual",
};

export const RANK_LABELS: Record<ConferenceCoreRank | "UNRANKED", string> = {
  "A*": "CORE A*",
  A: "CORE A",
  B: "CORE B",
  C: "CORE C",
  UNRANKED: "Unranked",
};

/** Tailwind classes per rank: strongest venues read warmest. */
export const RANK_TONE: Record<ConferenceCoreRank | "UNRANKED", string> = {
  "A*": "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30",
  A: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
  B: "bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30",
  C: "bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30",
  UNRANKED: "bg-muted text-muted-foreground border-border",
};

export const DEADLINE_TONE: Record<ConferenceDeadlineState, string> = {
  OPEN: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  CLOSING_SOON: "bg-orange-500/15 text-orange-700 dark:text-orange-300",
  CLOSED: "bg-muted text-muted-foreground",
};

export const READINESS_LABELS = {
  ON_TRACK: "On track",
  TIGHT: "Tight timeline",
  AT_RISK: "At risk",
} as const;

export const READINESS_TONE = {
  ON_TRACK: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  TIGHT: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  AT_RISK: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
} as const;

/** "28 Jan 2027" in the interface language; dates without a time are read as UTC days. */
export function formatConferenceDate(value: string | null, language: string): string | null {
  if (!value) return null;
  const date = value.length === 10 ? new Date(`${value}T00:00:00.000Z`) : new Date(value);
  return new Intl.DateTimeFormat(language, { day: "numeric", month: "short", year: "numeric", timeZone: value.length === 10 ? "UTC" : undefined }).format(date);
}

export function formatDateRange(start: string | null, end: string | null, language: string): string | null {
  const from = formatConferenceDate(start, language);
  const to = formatConferenceDate(end, language);
  if (from && to && from !== to) return `${from} – ${to}`;
  return from ?? to;
}

export function formatMonth(key: string, language: string): string {
  return new Intl.DateTimeFormat(language, { month: "short", year: "2-digit", timeZone: "UTC" }).format(new Date(`${key}-01T00:00:00.000Z`));
}

export function formatMonthShort(key: string, language: string): string {
  return new Intl.DateTimeFormat(language, { month: "short", timeZone: "UTC" }).format(new Date(`${key}-01T00:00:00.000Z`));
}
