import { z } from "zod";
import { isValidTime, isValidTimeZone } from "../schedule.js";

const feedUrl = z.string().trim().max(500).refine((value) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}, "RSS feeds must be HTTPS URLs");

export const ScheduleInputSchema = z.object({
  name: z.string().trim().min(3).max(120),
  categoryId: z.string().uuid(),
  researchCommunityId: z.string().uuid().nullable().optional(),
  times: z.array(z.string().refine(isValidTime, "Use HH:mm (24-hour) times")).min(1).max(12),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).max(7),
  timezone: z.string().max(64).refine(isValidTimeZone, "Unknown time zone"),
  topics: z.array(z.string().trim().min(2).max(80)).max(10),
  useLumigap: z.boolean(),
  rssFeeds: z.array(feedUrl).max(10),
  generateImage: z.boolean(),
  imageModel: z.string().trim().max(120).regex(/^[A-Za-z0-9._:/-]*$/, "Use a model id such as gpt-image-1").nullable().optional(),
  language: z.enum(["vi", "en"]),
  instructions: z.string().trim().max(1000).nullable().optional(),
  enabled: z.boolean(),
}).refine((value) => value.useLumigap || value.rssFeeds.length > 0, { message: "Enable LumiGap data or add at least one RSS feed", path: ["rssFeeds"] })
  .refine((value) => value.topics.length > 0 || Boolean(value.researchCommunityId) || value.rssFeeds.length > 0, { message: "Add topics or pick a research community", path: ["topics"] });

export const IdParamsSchema = z.object({ id: z.string().uuid() });
