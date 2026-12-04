import type { ISODateString } from "./common.js";

/** Scheduled AI community posts (Admin → Community posts). */
export type CommunityPostLanguage = "vi" | "en";
export type CommunityPostRunStatus = "QUEUED" | "RUNNING" | "PUBLISHED" | "SKIPPED" | "FAILED";
export type CommunityPostRunTrigger = "SCHEDULE" | "MANUAL";

export interface CommunityPostRun {
  id: string;
  scheduleId: string;
  status: CommunityPostRunStatus;
  trigger: CommunityPostRunTrigger;
  title: string | null;
  /** Forum path of the published post, e.g. /forum/<slug>. */
  postPath: string | null;
  /** Public image path (relative to the API origin), when an illustration was generated. */
  imageUrl: string | null;
  sourceCount: number;
  message: string | null;
  startedAt: ISODateString | null;
  finishedAt: ISODateString | null;
  createdAt: ISODateString;
}

export interface CommunityPostSchedule {
  id: string;
  name: string;
  categoryId: string;
  categoryName: string | null;
  researchCommunityId: string | null;
  researchCommunityName: string | null;
  author: { id: string; fullName: string | null } | null;
  /** Local "HH:mm" slots. */
  times: string[];
  /** 0 = Sunday ... 6 = Saturday; empty means every day. */
  daysOfWeek: number[];
  timezone: string;
  topics: string[];
  useLumigap: boolean;
  rssFeeds: string[];
  generateImage: boolean;
  /** Image model for this schedule; null uses the server default for the AI connection. */
  imageModel: string | null;
  language: CommunityPostLanguage;
  instructions: string | null;
  enabled: boolean;
  nextRunAt: ISODateString | null;
  lastRunAt: ISODateString | null;
  lastRun: CommunityPostRun | null;
  createdAt: ISODateString;
}

export interface CommunityPostScheduleInput {
  name: string;
  categoryId: string;
  researchCommunityId?: string | null;
  times: string[];
  daysOfWeek: number[];
  timezone: string;
  topics: string[];
  useLumigap: boolean;
  rssFeeds: string[];
  generateImage: boolean;
  imageModel?: string | null;
  language: CommunityPostLanguage;
  instructions?: string | null;
  enabled: boolean;
}

/** Forum categories and research communities an admin can target. */
export interface CommunityPostTargets {
  categories: Array<{ id: string; name: string }>;
  communities: Array<{ id: string; name: string; topics: string[] }>;
}
