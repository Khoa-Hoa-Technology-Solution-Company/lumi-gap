// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminAuditLogItem, AdminStats } from "@trend/shared-types";
import { AdminOverviewCharts, bucketActivity } from "../admin-overview-charts";

vi.mock("next-themes", () => ({ useTheme: () => ({ resolvedTheme: "light" }) }));

const event = (createdAt: string, actionName = "USER_UPDATED"): AdminAuditLogItem => ({ id: createdAt, actionName, createdAt });

const STATS = {
  generatedAt: "2026-11-28T10:00:00.000Z",
  unavailableSections: [],
  users: {
    total: 10,
    byRole: { USER: 9, ADMIN: 1 },
    byStatus: { ACTIVE: 8, SUSPENDED: 1, DISABLED: 1 },
    byAcademicRole: { STUDENT: 5, LECTURER: 2, RESEARCHER: 2, UNSPECIFIED: 1 },
    unverifiedEmail: 0,
  },
  projects: null,
  corpus: { totalPapers: 1000, activePapers: 990, analyzablePapers: 800, embeddedPapers: 600, aiAnalyzedPapers: 400, embeddingCoveragePct: 75, aiAnalysisCoveragePct: 50 },
  aiOperations: null,
  recentActivity: [event("2026-11-28T08:10:00.000Z"), event("2026-11-28T08:40:00.000Z", "PAPER_APPROVED"), event("2026-11-28T10:05:00.000Z")],
} as unknown as AdminStats;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("bucketActivity", () => {
  it("groups events hourly across their own span, including empty hours", () => {
    const buckets = bucketActivity(STATS.recentActivity, false);
    expect(buckets.map((bucket) => bucket.count)).toEqual([2, 0, 1]);
  });

  it("switches to daily buckets beyond two days and ignores invalid dates", () => {
    const buckets = bucketActivity([event("2026-11-20T08:00:00.000Z"), event("not-a-date"), event("2026-11-24T08:00:00.000Z")], false);
    expect(buckets).toHaveLength(5);
    expect(buckets.reduce((sum, bucket) => sum + bucket.count, 0)).toBe(2);
  });
});

describe("AdminOverviewCharts", () => {
  it("shows real figures with their shares and marks missing sources unavailable instead of zero", () => {
    act(() => root.render(
      <MemoryRouter>
        <AdminOverviewCharts stats={STATS} loading={false} isVi={false} attention={[{ key: "verifications", label: "Pending verifications", count: 3, to: "/admin/academic-verifications" }]} />
      </MemoryRouter>,
    ));
    const text = container.textContent ?? "";
    // Users donut legend: 5 of 10 students.
    expect(text).toContain("Students");
    expect(text).toContain("(50%)");
    // Corpus funnel percentages are of analyzable papers: 600/800 and 400/800.
    expect(text).toContain("75%");
    expect(text).toContain("50%");
    // Projects and AI operations were not returned by the backend.
    expect(text.match(/Unavailable — this source did not respond/g)).toHaveLength(2);
    expect(text).toContain("3 latest audit events");
  });
});
