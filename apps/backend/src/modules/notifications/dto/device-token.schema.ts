import { z } from "zod";

export const RegisterDeviceTokenSchema = z.object({
  token: z.string().min(10).max(512),
  platform: z.enum(["android", "ios", "web", "unknown"]).default("unknown"),
  deviceName: z.string().max(120).optional(),
  /** The app language, used to write push notifications in it. Omitted by older app builds. */
  locale: z.enum(["en", "vi"]).optional(),
});

export type RegisterDeviceTokenInput = z.infer<typeof RegisterDeviceTokenSchema>;

export const UnregisterDeviceTokenSchema = z.object({
  token: z.string().min(10).max(512),
}).strict();

export type UnregisterDeviceTokenInput = z.infer<typeof UnregisterDeviceTokenSchema>;

/** `GET /notifications?locale=vi` returns the text in that language; English when omitted. */
export const ListNotificationsQuerySchema = z.object({
  locale: z.enum(["en", "vi"]).default("en"),
}).strict();

export type ListNotificationsQuery = z.infer<typeof ListNotificationsQuerySchema>;
