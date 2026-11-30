import { z } from "zod";

export const UploadFileSchema = z.object({
  folder: z.string().regex(/^[a-zA-Z0-9_-]{1,50}$/).optional().default("general"),
});

export type UploadFileInput = z.infer<typeof UploadFileSchema>;

export const DeleteFileSchema = z.object({
  url: z.string().url(),
});

export type DeleteFileInput = z.infer<typeof DeleteFileSchema>;
