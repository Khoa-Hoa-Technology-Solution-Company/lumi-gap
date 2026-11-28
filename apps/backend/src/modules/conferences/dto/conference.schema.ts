import { z } from "zod";
import {
  CONFERENCE_CCF_RANKS,
  CONFERENCE_CORE_RANKS,
  CONFERENCE_FORMATS,
  CONFERENCE_INDEXING,
  CONFERENCE_PAPER_TYPES,
  CONFERENCE_SOURCES,
  CONFERENCE_STATUSES,
} from "@trend/shared-types";
import { databaseIdSchema } from "../../../common/validation/database-id.js";

/** Accepts `a,b` or repeated `?x=a&x=b` query values. */
function csvEnum<T extends readonly [string, ...string[]]>(values: T) {
  return z.preprocess(
    (value) => {
      if (value === undefined || value === "") return undefined;
      const list = Array.isArray(value) ? value : String(value).split(",");
      return list.map((item) => String(item).trim()).filter(Boolean);
    },
    z.array(z.enum(values)).max(values.length).optional(),
  );
}

const booleanQuery = z.preprocess(
  (value) => (value === "true" || value === "1" ? true : value === "false" || value === "0" ? false : value),
  z.boolean().optional(),
);

export const ConferenceFilterSchema = z.object({
  q: z.string().trim().max(200).optional(),
  area: z.string().trim().max(120).optional(),
  coreRank: csvEnum(CONFERENCE_CORE_RANKS),
  scopusOnly: booleanQuery,
  indexing: csvEnum(CONFERENCE_INDEXING),
  paperType: z.enum(CONFERENCE_PAPER_TYPES).optional(),
  format: z.enum(CONFERENCE_FORMATS).optional(),
  country: z.string().trim().max(120).optional(),
  deadlineWithinDays: z.coerce.number().int().min(1).max(730).optional(),
  includeClosed: booleanQuery,
});
export type ConferenceFilter = z.infer<typeof ConferenceFilterSchema>;

export const ListConferencesQuerySchema = ConferenceFilterSchema.extend({
  sort: z.enum(["deadline", "rank", "recent"]).default("deadline"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type ListConferencesQuery = z.infer<typeof ListConferencesQuerySchema>;

export const AdminListConferencesQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  status: z.enum(CONFERENCE_STATUSES).optional(),
  source: z.enum(CONFERENCE_SOURCES).optional(),
  unverifiedOnly: booleanQuery,
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type AdminListConferencesQuery = z.infer<typeof AdminListConferencesQuerySchema>;

export const ConferenceParamsSchema = z.object({ id: databaseIdSchema });

const optionalUrl = z.string().trim().url().max(500).nullable().optional();
const optionalText = (max: number) => z.string().trim().max(max).nullable().optional();
const isoDateTime = z.string().datetime({ offset: true });
const optionalDate = z.union([isoDateTime, z.string().date()]).nullable().optional();
const stringList = (maxItems: number, maxLength: number) =>
  z.array(z.string().trim().min(1).max(maxLength)).max(maxItems);

const ConferenceBodyShape = {
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, digits and dashes").max(120),
  acronym: z.string().trim().min(1).max(40),
  name: z.string().trim().min(3).max(300),
  edition: z.number().int().min(1950).max(2100).nullable().optional(),
  websiteUrl: optionalUrl,
  cfpUrl: optionalUrl,
  city: optionalText(120),
  country: optionalText(120),
  format: z.enum(CONFERENCE_FORMATS).optional(),
  researchAreas: stringList(20, 120).optional(),
  topics: stringList(80, 200).optional(),
  paperTypes: z.array(z.enum(CONFERENCE_PAPER_TYPES)).max(CONFERENCE_PAPER_TYPES.length).optional(),
  pageLimit: optionalText(200),
  coreRank: z.enum(CONFERENCE_CORE_RANKS).nullable().optional(),
  rankSource: optionalText(40),
  ccfRank: z.enum(CONFERENCE_CCF_RANKS).nullable().optional(),
  scopusIndexed: z.boolean().optional(),
  indexing: z.array(z.enum(CONFERENCE_INDEXING)).max(CONFERENCE_INDEXING.length).optional(),
  publisher: optionalText(120),
  abstractDeadline: isoDateTime.nullable().optional(),
  submissionDeadline: isoDateTime,
  notificationDate: optionalDate,
  cameraReadyDate: optionalDate,
  eventStartDate: optionalDate,
  eventEndDate: optionalDate,
  datesConfirmed: z.boolean().optional(),
  sourceNote: optionalText(1000),
  status: z.enum(CONFERENCE_STATUSES).optional(),
};

const abstractBeforePaper = (value: { abstractDeadline?: string | null; submissionDeadline?: string }) =>
  !value.abstractDeadline || !value.submissionDeadline || new Date(value.abstractDeadline) <= new Date(value.submissionDeadline);
const abstractMessage = { message: "The abstract deadline must not be after the paper deadline", path: ["abstractDeadline"] };

export const CreateConferenceSchema = z.object(ConferenceBodyShape).strict().refine(abstractBeforePaper, abstractMessage);
export type CreateConferenceInput = z.infer<typeof CreateConferenceSchema>;

export const UpdateConferenceSchema = z
  .object(ConferenceBodyShape)
  .partial()
  .extend({ markVerified: z.boolean().optional() })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: "Nothing to update" })
  .refine(abstractBeforePaper, abstractMessage);
export type UpdateConferenceInput = z.infer<typeof UpdateConferenceSchema>;

export const ConferenceRecommendationSchema = z.object({
  projectId: databaseIdSchema.optional(),
  locale: z.enum(["vi", "en"]).default("vi"),
  minLeadDays: z.number().int().min(0).max(180).default(7),
}).strict();
export type ConferenceRecommendationInput = z.infer<typeof ConferenceRecommendationSchema>;
