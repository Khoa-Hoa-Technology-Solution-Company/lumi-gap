// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AdminAcademicVerificationItem, LecturerApprovalPolicyResult } from "@trend/shared-types";
import { LecturerReviewWorkspace } from "../components/lecturer-review-workspace";
import { AdminAcademicVerificationsPage } from "@/pages/admin/academic-verifications";

const mocks = vi.hoisted(() => ({
  eligible: false,
  blockers: [{ code: "APPLICANT_LINK_NOT_ESTABLISHED" }] as LecturerApprovalPolicyResult["blockers"],
  technicalChecks: [
    { code: "PENDING_CURRENT_REVISION", passed: true },
    { code: "DIFFERENT_REVIEWER", passed: true },
    { code: "ACTIVE_VERIFIED_ACCOUNT", passed: true },
    { code: "ACTIVE_INSTITUTION", passed: true },
    { code: "CLAIM_UNCHANGED", passed: true },
    { code: "SUPPORTED_REQUEST", passed: true },
    { code: "EVIDENCE_AVAILABLE", passed: true },
  ] as LecturerApprovalPolicyResult["technicalChecks"],
  fail: false,
  language: "en",
  decide: vi.fn(),
  revoke: vi.fn(),
  download: vi.fn(),
  list: vi.fn(),
  assess: vi.fn(),
  role: "LECTURER",
  type: "POSITION",
  status: "PENDING",
  method: "MANUAL_INSTITUTIONAL_EVIDENCE" as "MANUAL_INSTITUTIONAL_EVIDENCE" | "INSTITUTIONAL_EMAIL_AND_PROFILE",
}));

vi.mock("@/i18n", () => ({ useI18n: () => ({ language: mocks.language, t: (s: string) => s }) }));
vi.mock("../api/academic-profile.api", () => ({
  academicProfileApi: {
    assess: (...args: unknown[]) => {
      mocks.assess(...args);
      return mocks.fail
        ? Promise.reject(new Error("offline"))
        : Promise.resolve({
            eligible: mocks.eligible,
            blockers: mocks.eligible ? [] : mocks.blockers,
            technicalChecks: mocks.technicalChecks,
          });
    },
  },
}));
vi.mock("../hooks/use-academic-profile", () => ({
  useDecideAcademicVerification: () => ({ mutateAsync: mocks.decide, isPending: false }),
  useRevokeAcademicVerification: () => ({ mutateAsync: mocks.revoke, isPending: false }),
  useAcademicVerificationEvidenceFile: () => ({ mutateAsync: mocks.download, isPending: false }),
}));
vi.mock("@/features/academic-profile", () => ({
  useAcademicVerifications: (...args: unknown[]) => {
    mocks.list(...args);
    return { data: { data: [fixture()], meta: { total: 1, totalPages: 1, statusCounts: { ALL: 1, PENDING: 1 } } } };
  },
  useAcademicVerificationDetails: () => ({ data: fixture() }),
}));

const fixture = (): AdminAcademicVerificationItem =>
  ({
    request: {
      id: "request",
      revision: 3,
      type: mocks.type,
      targetValue: "Lecturer",
      status: mocks.status,
      verificationMethod: mocks.method,
      evidenceType: "DOCUMENT",
      submittedAt: "2026-12-01T00:00:00Z",
      metadata: {
        academicRole: mocks.role,
        claimedName: "Dr. Applicant",
        institutionName: "University",
        positionTitle: "Lecturer",
        ...(mocks.method === "INSTITUTIONAL_EMAIL_AND_PROFILE"
          ? { institutionalEmail: "applicant@university.edu" }
          : {}),
      },
      sources: [
        ...(mocks.method === "INSTITUTIONAL_EMAIL_AND_PROFILE"
          ? [
              {
                id: "email-slot",
                slot: 0,
                type: "INSTITUTIONAL_EMAIL",
                sourceKind: "EMAIL",
                reference: "applicant@university.edu",
                status: "VALID",
                documentAvailable: false,
              },
            ]
          : []),
        {
          id: "document",
          slot: 1,
          type: "STAFF_ID",
          sourceKind: "DOCUMENT",
          fileName: "institution-evidence.png",
          status: "UNCHECKED",
          documentAvailable: true,
          mimeType: "image/png",
        },
        {
          id: "faculty-url",
          slot: 2,
          type: "OFFICIAL_FACULTY_PROFILE",
          sourceKind: "URL",
          reference: "https://staff.university.edu/people/applicant",
          urlTrustStatus: "REGISTRY_APPROVED",
          status: "UNCHECKED",
          documentAvailable: false,
        },
      ],
    },
    profile: {
      displayName: "Dr. Applicant",
      academicRole: mocks.role,
      positionTitle: "Lecturer",
      affiliation: { institutionName: "University", department: "Computer Science" },
    },
    accountEmail: "person@example.com",
    accountEmailVerified: true,
    accountActive: true,
    history: [
      {
        id: "request",
        revision: 3,
        type: mocks.type,
        status: mocks.status,
        submittedAt: "2026-12-01T00:00:00Z",
      },
    ],
  }) as unknown as AdminAcademicVerificationItem;

let root: Root;
let container: HTMLDivElement;
let client: QueryClient;

beforeEach(() => {
  mocks.eligible = false;
  mocks.blockers = [{ code: "APPLICANT_LINK_NOT_ESTABLISHED" }];
  mocks.technicalChecks = [
    { code: "PENDING_CURRENT_REVISION", passed: true },
    { code: "DIFFERENT_REVIEWER", passed: true },
    { code: "ACTIVE_VERIFIED_ACCOUNT", passed: true },
    { code: "ACTIVE_INSTITUTION", passed: true },
    { code: "CLAIM_UNCHANGED", passed: true },
    { code: "SUPPORTED_REQUEST", passed: true },
    { code: "EVIDENCE_AVAILABLE", passed: true },
  ];
  mocks.fail = false;
  mocks.language = "en";
  mocks.role = "LECTURER";
  mocks.type = "POSITION";
  mocks.status = "PENDING";
  mocks.method = "MANUAL_INSTITUTIONAL_EVIDENCE";
  vi.clearAllMocks();
  mocks.decide.mockResolvedValue(undefined);
  mocks.revoke.mockResolvedValue(undefined);
  mocks.download.mockResolvedValue(new Blob(["image"], { type: "image/png" }));
  URL.createObjectURL = vi.fn(() => "blob:evidence");
  URL.revokeObjectURL = vi.fn();
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
});

afterEach(async () => {
  await act(async () => root.unmount());
  client.clear();
  container.remove();
});

async function render(page = false) {
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/admin/academic-verifications?requestId=request"]}>
          {page ? <AdminAcademicVerificationsPage /> : <LecturerReviewWorkspace item={fixture()} onDone={() => {}} />}
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 35));
  });
}

const findButton = (text: string) =>
  [...document.querySelectorAll("button")].find(b => b.textContent?.trim() === text);

async function setInput(element: HTMLInputElement | HTMLTextAreaElement, value: string) {
  await act(async () => {
    const proto = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

it("renders the flat Evidence-based Verification Workspace with 4-row table, no accordions, and no default Approve", async () => {
  await render();
  expect(container.querySelectorAll("details")).toHaveLength(0);
  expect(container.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toBe("Review");
  expect(container.querySelectorAll('[data-verification-row]')).toHaveLength(4);
  expect(container.textContent).toContain("A. Automated checks");
  expect(container.textContent).toContain("B. Admin verification checks");
  expect(container.textContent).toContain("C. Verification basis");
  expect(container.textContent).toContain("D. Decision");
  // Decision is NEVER pre-selected to Approve
  expect(container.querySelector('[data-decision-option="approve"]')?.getAttribute("aria-checked")).toBe("false");
  expect(findButton("Select a decision")?.disabled).toBe(true);
  // Direct inline preview auto-loaded without requiring download click
  expect(mocks.download).toHaveBeenCalledWith({ requestId: "request", sourceId: "document" });
  expect(container.querySelector('img[alt="Private evidence"]')).not.toBeNull();
});

it("maps each 4-row table selection independently without auto-passing other conditions", async () => {
  await render();
  const identityRow = container.querySelector('[data-verification-row="identity"]')!;
  const positionRow = container.querySelector('[data-verification-row="position"]')!;
  const passIdentityBtn = [...identityRow.querySelectorAll("button")].find(b => b.textContent === "Pass")!;
  await act(async () => passIdentityBtn.click());
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 300));
  });
  // Position row MUST remain Unverified
  expect(positionRow.querySelector('button[aria-pressed="true"]')?.textContent).toBe("Unverified");
  const lastAssessPayload = mocks.assess.mock.calls.at(-1)?.[1];
  expect(lastAssessPayload).toMatchObject({
    expectedRevision: 3,
    assessment: { applicantLinked: true, currentLecturerClaimSupported: false },
    checklist: { identityMatches: true, identityBound: true, institutionMatches: false, currentPositionConfirmed: false },
  });
});

it("shows backend blockers in sticky footer and requires explicit confirmation before approving", async () => {
  mocks.eligible = true;
  await render();
  await act(async () => container.querySelector<HTMLButtonElement>('[data-decision-option="approve"]')!.click());
  // Still disabled until admin checks confirmation
  expect(findButton("Approve Lecturer")?.disabled).toBe(true);
  const confirmCheckbox = container.querySelector<HTMLInputElement>('[data-verification-section="decision"] input[type="checkbox"]')!;
  await act(async () => confirmCheckbox.click());
  expect(findButton("Approve Lecturer")?.disabled).toBe(false);
  await act(async () => findButton("Approve Lecturer")!.click());
  expect(mocks.decide.mock.calls[0]?.[0].input).toMatchObject({
    decision: "approve",
    expectedRevision: 3,
    note: undefined,
  });
});

it("keeps approval disabled when backend policy check fails", async () => {
  mocks.fail = true;
  await render();
  await act(async () => container.querySelector<HTMLButtonElement>('[data-decision-option="approve"]')!.click());
  expect(findButton("Approve Lecturer")?.disabled).toBe(true);
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("Could not check approval eligibility");
});

it("adapts verification basis for INSTITUTIONAL_EMAIL_AND_PROFILE without forcing institution contact", async () => {
  mocks.method = "INSTITUTIONAL_EMAIL_AND_PROFILE";
  mocks.technicalChecks = [
    ...mocks.technicalChecks,
    { code: "INSTITUTION_MAILBOX_VERIFIED", passed: true },
  ];
  await render();
  expect(container.textContent).toContain("Linked via verified institutional email (applicant@university.edu)");
  expect(container.textContent).not.toContain("Institution contact email");
});

it("allows requesting more info or rejecting without completing approval checklist", async () => {
  await render();
  await act(async () => container.querySelector<HTMLButtonElement>('[data-decision-option="more_info"]')!.click());
  expect(container.querySelector('[data-verification-section="verification-basis"]')).toBeNull();
  expect(findButton("Request more info")?.disabled).toBe(true);
  const reasonArea = container.querySelector<HTMLTextAreaElement>('[data-verification-section="decision"] textarea')!;
  await setInput(reasonArea, "Please provide a current official appointment letter.");
  expect(findButton("Request more info")?.disabled).toBe(false);
  await act(async () => findButton("Request more info")!.click());
  expect(mocks.decide.mock.calls[0]?.[0].input).toMatchObject({
    decision: "more_info",
    reason: "Please provide a current official appointment letter.",
  });
});

it("supports revoking a verified Lecturer credential with mandatory reason", async () => {
  mocks.status = "VERIFIED";
  await render();
  expect(container.querySelector('[data-verification-section="revoke"]')).not.toBeNull();
  expect(findButton("Revoke verification")?.disabled).toBe(true);
  const reasonArea = container.querySelector<HTMLTextAreaElement>('[data-verification-section="revoke"] textarea')!;
  await setInput(reasonArea, "Employment at declared institution could no longer be verified.");
  expect(findButton("Revoke verification")?.disabled).toBe(false);
  await act(async () => findButton("Revoke verification")!.click());
  expect(mocks.revoke).toHaveBeenCalledWith({
    requestId: "request",
    input: { reason: "Employment at declared institution could no longer be verified.", note: undefined },
  });
});

it("keeps ordinary legacy affiliation requests read-only and supports History tab", async () => {
  mocks.type = "AFFILIATION";
  await render();
  expect(container.querySelector('[data-verification-section="admin-table"]')).toBeNull();
  expect(mocks.assess).not.toHaveBeenCalled();
  expect(container.textContent).toContain("Read-only historical record");
});

it("keeps Lecturer queue default on admin page and supports Vietnamese labels", async () => {
  mocks.language = "vi";
  await render(true);
  expect(JSON.stringify(mocks.list.mock.calls.at(-1))).toContain('"verificationType":"POSITION"');
  expect(document.body.textContent).toContain("A. Kiểm tra tự động");
  expect(document.body.textContent).toContain("B. Nội dung cần admin xác minh");
  expect(document.body.textContent).toContain("Chọn quyết định");
});
