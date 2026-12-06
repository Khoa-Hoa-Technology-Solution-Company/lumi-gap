import { describe, expect, it, vi } from "vitest";
import { resolveCanonicalAvatarMap, resolveCanonicalAvatarUrl } from "../canonical-avatar.js";

describe("canonical avatar resolution", () => {
  const updatedAt = new Date("2026-10-03T00:00:00Z");
  const baseUser = { id: "u-1", legacyMongoId: null, avatarUrl: "https://lh3.googleusercontent.com/photo.jpg" };

  it("prefers uploaded academic avatar when profile is PUBLIC", () => {
    const url = resolveCanonicalAvatarUrl(baseUser, {
      avatarStorageKey: "avatars/u-1.webp",
      avatarUpdatedAt: updatedAt,
      profileVisibility: "PUBLIC",
    });
    expect(url).toBe(`/academic-profiles/u-1/avatar?v=${updatedAt.getTime()}`);
  });

  it("shows MEMBERS_ONLY uploaded avatar only to authenticated viewers", () => {
    const profile = {
      avatarStorageKey: "avatars/u-1.webp",
      avatarUpdatedAt: updatedAt,
      profileVisibility: "MEMBERS_ONLY",
    };
    expect(resolveCanonicalAvatarUrl(baseUser, profile)).toBeUndefined();
    expect(resolveCanonicalAvatarUrl(baseUser, profile, { viewerId: "u-2" })).toBe(
      `/academic-profiles/u-1/avatar?v=${updatedAt.getTime()}`,
    );
    expect(resolveCanonicalAvatarUrl(baseUser, profile, { authenticatedViewer: true })).toBe(
      `/academic-profiles/u-1/avatar?v=${updatedAt.getTime()}`,
    );
  });

  it("hides PRIVATE uploaded avatar from others while still showing it to self", () => {
    const profile = {
      avatarStorageKey: "avatars/u-1.webp",
      avatarUpdatedAt: updatedAt,
      profileVisibility: "PRIVATE",
    };
    expect(resolveCanonicalAvatarUrl(baseUser, profile, { viewerId: "u-2", authenticatedViewer: true })).toBeUndefined();
    expect(resolveCanonicalAvatarUrl(baseUser, profile, { viewerId: "u-1" })).toBe(
      `/academic-profiles/u-1/avatar?v=${updatedAt.getTime()}`,
    );
    expect(resolveCanonicalAvatarUrl(baseUser, profile, { isSelf: true })).toBe(
      `/academic-profiles/u-1/avatar?v=${updatedAt.getTime()}`,
    );
  });

  it("falls back to user.avatarUrl when no academic avatar is uploaded", () => {
    expect(resolveCanonicalAvatarUrl(baseUser, null)).toBe("https://lh3.googleusercontent.com/photo.jpg");
    expect(resolveCanonicalAvatarUrl({ id: "u-2", avatarUrl: null }, null)).toBeUndefined();
  });

  it("batch-resolves avatars and falls back gracefully when academicProfile mock is absent", async () => {
    const findMany = vi.fn().mockResolvedValue([
      { userId: "u-1", avatarStorageKey: "avatars/u-1.webp", avatarUpdatedAt: updatedAt, profileVisibility: "PUBLIC" },
    ]);
    const users = [baseUser, { id: "u-2", legacyMongoId: null, avatarUrl: "https://example.test/u2.png" }];
    const map = await resolveCanonicalAvatarMap(users, { db: { academicProfile: { findMany } } });
    expect(map.get("u-1")).toBe(`/academic-profiles/u-1/avatar?v=${updatedAt.getTime()}`);
    expect(map.get("u-2")).toBe("https://example.test/u2.png");

    const fallbackMap = await resolveCanonicalAvatarMap(users, { db: {} });
    expect(fallbackMap.get("u-1")).toBe(baseUser.avatarUrl);
    expect(fallbackMap.get("u-2")).toBe("https://example.test/u2.png");
  });
});
