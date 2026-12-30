import { describe, expect, it } from "vitest";
import { ClearProjectPaperChatQuerySchema, ListProjectChatQuerySchema } from "../dto/project-chat.schema.js";

describe("project AI history query validation", () => {
  it("retains private history and 50 messages as defaults", () => {
    expect(ListProjectChatQuerySchema.parse({})).toEqual({ limit: 50, scope: "private" });
  });
  it("accepts bounded page sizes, paperId, and public database cursors", () => {
    const paperId = crypto.randomUUID();
    for (const beforeId of [crypto.randomUUID(), "0123456789abcdef01234567"]) {
      expect(ListProjectChatQuerySchema.parse({ limit: "100", scope: "team", beforeId, paperId })).toEqual({ limit: 100, scope: "team", beforeId, paperId });
    }
    expect(ClearProjectPaperChatQuerySchema.parse({ paperId })).toEqual({ paperId });
  });
  it("rejects invalid cursors, paperIds, scopes, and page sizes", () => {
    for (const input of [{ beforeId: "invalid" }, { beforeId: [crypto.randomUUID()] }, { paperId: "invalid" }, { scope: "general" }, { limit: "0" }, { limit: "101" }, { limit: "1.5" }]) {
      expect(ListProjectChatQuerySchema.safeParse(input).success).toBe(false);
    }
    expect(ClearProjectPaperChatQuerySchema.safeParse({}).success).toBe(false);
    expect(ClearProjectPaperChatQuerySchema.safeParse({ paperId: "bad" }).success).toBe(false);
  });
});
