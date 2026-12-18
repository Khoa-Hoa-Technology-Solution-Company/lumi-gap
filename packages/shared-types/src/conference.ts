import type { ISODateString } from "./common.js";

/** CORE conference ranking (https://portal.core.edu.au/conf-ranks/). */
export const CONFERENCE_CORE_RANKS = ["A*", "A", "B", "C"] as const;
export type ConferenceCoreRank = (typeof CONFERENCE_CORE_RANKS)[number];

export const CONFERENCE_INDEXING = ["SCOPUS", "WOS", "EI", "IEEE_XPLORE", "ACM_DL", "DBLP", "SPRINGER"] as const;
export type ConferenceIndexing = (typeof CONFERENCE_INDEXING)[number];

export const CONFERENCE_PAPER_TYPES = ["FULL", "SHORT", "POSTER", "DEMO", "WORKSHOP", "DOCTORAL", "INDUSTRY"] as const;
export type ConferencePaperType = (typeof CONFERENCE_PAPER_TYPES)[number];

export const CONFERENCE_FORMATS = ["IN_PERSON", "HYBRID", "VIRTUAL"] as const;
export type ConferenceFormat = (typeof CONFERENCE_FORMATS)[number];

export const CONFERENCE_STATUSES = ["DRAFT", "PUBLISHED", "ARCHIVED"] as const;
export type ConferenceStatus = (typeof CONFERENCE_STATUSES)[number];

export const CONFERENCE_CCF_RANKS = ["A", "B", "C"] as const;
export type ConferenceCcfRank = (typeof CONFERENCE_CCF_RANKS)[number];

/** MANUAL: added by an admin. STARTER: estimated starter catalogue. CCFDDL: synced from the ccf-deadlines dataset. */
export const CONFERENCE_SOURCES = ["MANUAL", "STARTER", "CCFDDL"] as const;
export type ConferenceSource = (typeof CONFERENCE_SOURCES)[number];

export type ConferenceDeadlineState = "OPEN" | "CLOSING_SOON" | "CLOSED";

export interface Conference {
  id: string;
  slug: string;
  acronym: string;
  name: string;
  edition: number | null;
  websiteUrl: string | null;
  cfpUrl: string | null;
  city: string | null;
  country: string | null;
  format: ConferenceFormat;
  researchAreas: string[];
  /** Topics listed in the call for papers. */
  topics: string[];
  paperTypes: ConferencePaperType[];
  pageLimit: string | null;
  coreRank: ConferenceCoreRank | null;
  /** Ranking edition the rank comes from, e.g. "CORE2023". */
  rankSource: string | null;
  /** China Computer Federation rank. */
  ccfRank: ConferenceCcfRank | null;
  scopusIndexed: boolean;
  indexing: ConferenceIndexing[];
  publisher: string | null;
  abstractDeadline: ISODateString | null;
  submissionDeadline: ISODateString;
  notificationDate: ISODateString | null;
  cameraReadyDate: ISODateString | null;
  eventStartDate: ISODateString | null;
  eventEndDate: ISODateString | null;
  /** False when the dates are estimated from the previous edition and not yet on the official CFP. */
  datesConfirmed: boolean;
  sourceNote: string | null;
  lastVerifiedAt: ISODateString | null;
  status: ConferenceStatus;
  source: ConferenceSource;
  /** When automatic sync last refreshed this row. */
  lastSyncedAt: ISODateString | null;
  /** When an admin last edited the row; sync no longer overwrites it after that. */
  adminEditedAt: ISODateString | null;
  /** Computed from the next deadline (abstract or full paper) at request time. */
  deadlineState: ConferenceDeadlineState;
  /** Whole days until the next deadline; negative once closed. */
  daysUntilDeadline: number;
  /** Abstract deadline when it is still ahead, otherwise the paper deadline. */
  nextDeadline: ISODateString;
  updatedAt: ISODateString;
}

export type ConferenceSort = "deadline" | "rank" | "recent";

export interface ConferenceListQuery {
  q?: string;
  area?: string;
  coreRank?: ConferenceCoreRank[];
  scopusOnly?: boolean;
  indexing?: ConferenceIndexing[];
  paperType?: ConferencePaperType;
  format?: ConferenceFormat;
  country?: string;
  deadlineWithinDays?: number;
  includeClosed?: boolean;
  sort?: ConferenceSort;
  page?: number;
  pageSize?: number;
}

export interface ConferenceCount<K extends string = string> {
  key: K;
  count: number;
}

export interface ConferenceStats {
  total: number;
  open: number;
  closed: number;
  closingIn7Days: number;
  closingIn30Days: number;
  closingIn90Days: number;
  scopusIndexed: number;
  ranked: number;
  byCoreRank: ConferenceCount<ConferenceCoreRank | "UNRANKED">[];
  byIndexing: ConferenceCount<ConferenceIndexing>[];
  byPaperType: ConferenceCount<ConferencePaperType>[];
  byArea: ConferenceCount[];
  byCountry: ConferenceCount[];
  /** Open conferences per deadline month, "YYYY-MM". */
  byDeadlineMonth: ConferenceCount[];
  /** Every research area in the catalogue, for the filter. */
  areas: string[];
  countries: string[];
}

export interface ConferenceUpsertRequest {
  slug: string;
  acronym: string;
  name: string;
  edition?: number | null;
  websiteUrl?: string | null;
  cfpUrl?: string | null;
  city?: string | null;
  country?: string | null;
  format?: ConferenceFormat;
  researchAreas?: string[];
  topics?: string[];
  paperTypes?: ConferencePaperType[];
  pageLimit?: string | null;
  coreRank?: ConferenceCoreRank | null;
  rankSource?: string | null;
  ccfRank?: ConferenceCcfRank | null;
  scopusIndexed?: boolean;
  indexing?: ConferenceIndexing[];
  publisher?: string | null;
  abstractDeadline?: ISODateString | null;
  submissionDeadline: ISODateString;
  notificationDate?: ISODateString | null;
  cameraReadyDate?: ISODateString | null;
  eventStartDate?: ISODateString | null;
  eventEndDate?: ISODateString | null;
  datesConfirmed?: boolean;
  sourceNote?: string | null;
  status?: ConferenceStatus;
}

export interface ConferenceDiscoveryRunSummary {
  source: "CCFDDL";
  startedAt: ISODateString;
  finishedAt: ISODateString;
  /** Conference series read from the dataset. */
  seriesRead: number;
  created: number;
  updated: number;
  /** Starter rows replaced by synced data. */
  replacedStarter: number;
  /** Editions an admin added or edited, left untouched. */
  skippedAdminEdited: number;
  /** Current or future editions announced without a deadline yet (TBD). */
  skippedNoDeadline: number;
  error: string | null;
}

export interface ConferenceDiscoveryStatus {
  sourceName: string;
  sourceUrl: string;
  schedule: string;
  queued: boolean;
  lastRun: ConferenceDiscoveryRunSummary | null;
  syncedCount: number;
}

export interface ConferenceRecommendationRequest {
  /** Omit to recommend for every active project the caller belongs to (up to 5). */
  projectId?: string;
  locale?: "vi" | "en";
  /** Ignore deadlines closer than this many days (default 7). */
  minLeadDays?: number;
}

export type ConferenceRecommendationSource = "ai" | "rules";

export interface ConferenceRecommendationItem {
  conference: Conference;
  /** 0-100. */
  fitScore: number;
  reasons: string[];
  matchedTopics: string[];
  suggestedPaperType: ConferencePaperType | null;
  /** Whether the project can realistically be ready before the deadline. */
  readiness: "ON_TRACK" | "TIGHT" | "AT_RISK";
  readinessNote: string;
}

export interface ProjectConferenceRecommendations {
  project: {
    id: string;
    title: string;
    status: string;
    researchStage: string | null;
    researchKeywords: string[];
  };
  source: ConferenceRecommendationSource;
  /** Why the rules fallback was used instead of AI, when it was. */
  fallbackReason: string | null;
  summary: string;
  recommendations: ConferenceRecommendationItem[];
  generatedAt: ISODateString;
}

export interface ConferenceRecommendationResponse {
  projects: ProjectConferenceRecommendations[];
}
