import { z } from "zod";

const keyListSchema = z.array(z.string().trim().min(1).max(180)).max(200).optional().default([]);

export const OrcidImportSchema = z
  .object({
    previewToken: z.string().trim().min(16).max(200),
    importBiography: z.enum(["SKIP", "KEEP_EXISTING", "REPLACE"]).optional().default("SKIP"),
    selectedKeywordKeys: keyListSchema,
    selectedWebsiteKeys: keyListSchema,
    selectedEducationKeys: keyListSchema,
    selectedEmploymentKeys: keyListSchema,
    selectedWorkKeys: keyListSchema,
    addSelectedWorksToFeatured: z.boolean().optional().default(false),
    visibility: z.enum(["PUBLIC", "REGISTERED_USERS", "PRIVATE"]).optional(),
  })
  .strict();

export const OrcidDisconnectSchema = z
  .object({
    removeImportedRecords: z.boolean().optional().default(false),
  })
  .strict();

export const OrcidImportedRecordParamsSchema = z.object({
  recordId: z.string().uuid(),
});

export const OrcidImportedRecordVisibilitySchema = z
  .object({
    visibility: z.enum(["PUBLIC", "REGISTERED_USERS", "PRIVATE"]),
  })
  .strict();

export type OrcidImportInput = z.infer<typeof OrcidImportSchema>;
export type OrcidDisconnectRequestInput = z.infer<typeof OrcidDisconnectSchema>;
