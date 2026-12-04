import { describe, expect, it } from "vitest";
import { safeForumImageUrl } from "../forum-formatting";

describe("safeForumImageUrl", () => {
  it("allows public HTTPS images and LumiGap's own scheduled-post illustrations", () => {
    expect(safeForumImageUrl("https://images.example.org/a.png")).toBe("https://images.example.org/a.png");
    expect(safeForumImageUrl("/api/v1/community-post-images/3f2b8c1e-9d4a-4b7e-8f21-6a5c0d9e1b23")).toBe("/api/v1/community-post-images/3f2b8c1e-9d4a-4b7e-8f21-6a5c0d9e1b23");
  });

  it("rejects other relative paths, private hosts and unsafe schemes", () => {
    expect(safeForumImageUrl("/api/v1/community-post-images/../admin")).toBeUndefined();
    expect(safeForumImageUrl("/api/v1/users/me")).toBeUndefined();
    expect(safeForumImageUrl("http://images.example.org/a.png")).toBeUndefined();
    expect(safeForumImageUrl("https://192.168.1.4/a.png")).toBeUndefined();
    expect(safeForumImageUrl("javascript:alert(1)")).toBeUndefined();
  });
});
