import { describe, expect, it } from "vitest";
import type { User } from "@trend/shared-types";
import { requiresAcademicProfile } from "./academic-profile";

const baseUser: User = {
  id: "user-1",
  email: "user@example.test",
  fullName: "Test User",
  role: "user",
  systemRole: "USER",
  accountStatus: "ACTIVE",
  onboarding: { completed: false },
  createdAt: "2026-09-22T00:00:00.000Z",
  updatedAt: "2026-09-22T00:00:00.000Z",
};

describe("requiresAcademicProfile", () => {
  it("requires onboarding for a regular user without an academic profile", () => {
    expect(requiresAcademicProfile(baseUser)).toBe(true);
  });

  it("allows a regular user after completing onboarding", () => {
    expect(requiresAcademicProfile({ ...baseUser, primaryPosition: "RESEARCH_STAFF", onboarding: { completed: true } })).toBe(false);
  });

  it("requires onboarding for admin users without a profile", () => {
    expect(requiresAcademicProfile({ ...baseUser, role: "admin", systemRole: "ADMIN", onboarding: { completed: false } })).toBe(true);
  });

  it("allows admin users after completing onboarding", () => {
    expect(requiresAcademicProfile({ ...baseUser, role: "admin", systemRole: "ADMIN", onboarding: { completed: true } })).toBe(false);
  });
});
