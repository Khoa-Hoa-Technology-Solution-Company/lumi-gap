// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AcademicProfile } from "@trend/shared-types";
import { StudentAffiliationPanel } from "../components/student-affiliation-panel";
vi.mock("@/i18n", () => ({ useI18n: () => ({ language: "vi" }) }));
vi.mock("@/features/auth", () => ({ useCurrentUser: () => ({ data: { user: { emailVerifiedAt: "2026-11-29T00:00:00Z" } }, isLoading: false }) }));
let root: Root, host: HTMLDivElement;
beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
it.each(["STUDENT", "RESEARCHER", "LECTURER"] as const)("does not request approval or documents for an ordinary %s profile", async academicRole => {
  const profile = { academicRole, affiliation: { institutionName: "Manually selected institution", isCurrent: true, affiliationVerificationStatus: "NOT_SUBMITTED" } } as AcademicProfile;
  await act(async () => root.render(<StudentAffiliationPanel profile={profile} editable />));
  expect(host.textContent).toContain("Không cần mã số sinh viên, giấy tờ hay phê duyệt");
  expect(host.querySelector("input, form, button")).toBeNull();
});
it("does not display unverified or legacy pending warnings on public profiles", async () => {
  const profile = { affiliation: { institutionName: "A university", isCurrent: true, affiliationVerificationStatus: "PENDING" } } as AcademicProfile;
  await act(async () => root.render(<StudentAffiliationPanel profile={profile} editable={false} />)); expect(host.textContent).not.toMatch(/Chưa xác minh|Đang chờ|Upload|Student ID/); expect(host.querySelector("button, input, form")).toBeNull();
});
it("separates verified affiliation scope from Lecturer and mentor privileges", async () => {
  const profile = { affiliation: { institutionName: "A university", isCurrent: true, affiliationVerificationStatus: "VERIFIED" } } as AcademicProfile;
  await act(async () => root.render(<StudentAffiliationPanel profile={profile} editable />));
  expect(host.textContent).toContain("không xác nhận việc đang học hay đang công tác");
});
