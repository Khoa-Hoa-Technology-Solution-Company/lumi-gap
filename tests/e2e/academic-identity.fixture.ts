import type { Page } from "@playwright/test";
import type { AcademicProfile } from "../../packages/shared-types/src/academic-profile.js";

import { identityFixture } from "../fixtures/academic-profile";
export { identityFixture };

export async function mountIdentityFixture(page: Page, profile: AcademicProfile, options: { owner?: boolean; language?: "vi" | "en"; dark?: boolean } = {}) {
  page.on("pageerror", error => console.error("Fixture page error:", error.message));
  page.on("console", message => { if (message.type() === "error") console.error("Fixture console:", message.text().slice(0, 1400)); });
  const user = { id: profile.userId, fullName: profile.displayName, email: "ui-fixture@example.test", role: "user", systemRole: "USER", accountStatus: "ACTIVE", academicProfileType: profile.academicType, emailVerifiedAt: "2026-01-01", onboarding: { completed: true }, capabilities: ["BASIC_RESEARCH"], points: 0 };
  await page.addInitScript(({ user, language, dark }) => {
    localStorage.setItem("trend-auth", JSON.stringify({ version: 1, state: { user, tokens: { accessToken: "ui-fixture", refreshToken: "ui-fixture" } } }));
    localStorage.setItem("lumigap.uiLanguage", language);
    localStorage.setItem("theme", dark ? "dark" : "light");
  }, { user, language: options.language ?? "vi", dark: options.dark ?? false });
  await page.route("**/api/v1/**", async route => {
    const path = new URL(route.request().url()).pathname;
    // Every API request is fulfilled locally; no fixture reaches a real account or provider.
    let data: unknown = [];
    if (route.request().method() !== "GET") return route.fulfill({ status: 405, json: { success: false } });
    if (path.endsWith("/auth/me")) data = { user };
    else if (path.endsWith("/academic-profiles/me") || path.endsWith("/academic-profiles/" + profile.userId) || path.includes("/academic-profiles/by-handle/")) data = options.owner === false ? { ...profile, privacy: undefined, verificationRequests: undefined, verificationEvidence: undefined, profileHistory: undefined } : profile;
    else if (path.endsWith("/academic-identities")) data = profile.academicIdentityLinks;
    else if (path.endsWith("/orcid")) data = { configured: true, environment: "PRODUCTION", connected: false, link: null };
    else if (path.endsWith("/projects/academic-support/preferences")) data = { acceptingMentorships: true, effectiveAcceptingMentorships: true, canEnable: true, capacityReached: false, emailEnabled: true, locale: "vi", activeProjectCount: 1, maxActiveProjects: 4, remainingSlots: 3, preferredTopics: [], supportTypes: [], preferredRoles: [] };
    else if (path.includes("forum-activity")) data = { items: [], total: 0, page: 1, pageSize: 10, totalPages: 0 };
    else if (path.includes("notifications")) data = [];
    else if (path.endsWith("/auth/academic-onboarding/options")) data = { institutions: [], researchAreas: [], programs: [] };
    await route.fulfill({ json: { success: true, data } });
  });
  await page.goto(options.owner === false ? `/academics/${profile.userId}` : "/profile");
}
