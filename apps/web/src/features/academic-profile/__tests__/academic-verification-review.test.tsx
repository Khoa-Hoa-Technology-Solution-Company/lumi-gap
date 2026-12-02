// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type {
  AcademicVerificationDecision,
  AdminAcademicVerificationItem,
  LecturerApprovalPolicyResult,
} from "@trend/shared-types";
import { LecturerReviewWorkspace } from "../components/lecturer-review-workspace";
import { AdminAcademicVerificationsPage } from "@/pages/admin/academic-verifications";

const mocks = vi.hoisted(() => ({
  assessImpl: null as null | ((reqId: string, input: AcademicVerificationDecision) => Promise<LecturerApprovalPolicyResult>),
  technicalChecks: [
    { code: "PENDING_CURRENT_REVISION", passed: true },
    { code: "DIFFERENT_REVIEWER", passed: true },
    { code: "ACTIVE_VERIFIED_ACCOUNT", passed: true },
    { code: "ACTIVE_INSTITUTION", passed: true },
    { code: "CLAIM_UNCHANGED", passed: true },
    { code: "SUPPORTED_REQUEST", passed: true },
    { code: "EVIDENCE_AVAILABLE", passed: true },
  ] as LecturerApprovalPolicyResult["technicalChecks"],
  existingLinkageEvidence: [] as NonNullable<LecturerApprovalPolicyResult["existingLinkageEvidence"]>,
  fail: false,
  language: "en",
  decide: vi.fn(),
  revoke: vi.fn(),
  download: vi.fn(),
  list: vi.fn(),
  assess: vi.fn(),
  claimReview: vi.fn(),
  releaseReview: vi.fn(),
  role: "LECTURER",
  type: "POSITION",
  status: "PENDING",
  method: "MANUAL_INSTITUTIONAL_EVIDENCE" as "MANUAL_INSTITUTIONAL_EVIDENCE" | "INSTITUTIONAL_EMAIL_AND_PROFILE",
  urlTrustStatus: "REGISTRY_APPROVED" as "REGISTRY_APPROVED" | "PENDING_ADMIN_VALIDATION",
}));

/** Faithful mirror of backend lecturer-approval.policy.ts Gate 1 vs Gate 2 blockers */
function simulateBackendAssessment(input: AcademicVerificationDecision): LecturerApprovalPolicyResult {
  const blockers: LecturerApprovalPolicyResult["blockers"] = [];
  for (const tc of mocks.technicalChecks) {
    if (!tc.passed) blockers.push({ code: tc.code });
  }
  const checks = input.evidenceChecks ?? [];
  for (const c of checks) {
    if (c.status === "UNCHECKED") blockers.push({ code: "SOURCE_REVIEW_REQUIRED", sourceId: c.id });
    else if (c.status === "INVALID") blockers.push({ code: "INVALID_EVIDENCE_PRESENT", sourceId: c.id });
    else if (c.status === "INCONCLUSIVE") blockers.push({ code: "INCONCLUSIVE_EVIDENCE_PRESENT", sourceId: c.id });
  }
  const a = input.assessment;
  if (!a) {
    blockers.push({ code: "ASSESSMENT_REQUIRED" });
  } else {
    if (!a.institutionSourceIds.length) blockers.push({ code: "INSTITUTION_EVIDENCE_REQUIRED" });
    for (const id of a.institutionSourceIds) {
      if (checks.find(c => c.id === id)?.status !== "VALID") blockers.push({ code: "RELIABLE_INSTITUTION_SOURCE_REQUIRED", sourceId: id });
      if (id === "faculty-url" && mocks.urlTrustStatus === "PENDING_ADMIN_VALIDATION" && !checks.find(c => c.id === id)?.institutionDomainConfirmed) {
        blockers.push({ code: "INSTITUTION_DOMAIN_UNCONFIRMED", sourceId: id });
      }
    }
    if (!a.applicantLinked) blockers.push({ code: "APPLICANT_LINK_NOT_ESTABLISHED" });
    if (!a.currentLecturerClaimSupported) blockers.push({ code: "CURRENT_LECTURER_CLAIM_UNSUPPORTED" });
    if (!a.noMaterialContradiction) blockers.push({ code: "MATERIAL_CONTRADICTION_UNRESOLVED" });
    if (!a.rationale.trim()) blockers.push({ code: "RATIONALE_REQUIRED" });
    if (a.applicantLink === "TRUSTED_INSTITUTION_RECORD" || a.applicantLink === "INSTITUTION_CONTACT") {
      if (!a.linkageReference?.trim()) blockers.push({ code: "INDEPENDENT_LINKAGE_REFERENCE_REQUIRED" });
    } else if (a.applicantLink === "EXISTING_TRUSTED_EVIDENCE") {
      if (!mocks.existingLinkageEvidence.some(e => e.id === a.linkageSourceId)) {
        blockers.push({ code: "EXISTING_LINKAGE_EVIDENCE_REQUIRED" });
      }
    }
  }
  return {
    eligible: blockers.length === 0,
    blockers,
    technicalChecks: mocks.technicalChecks,
    existingLinkageEvidence: mocks.existingLinkageEvidence,
  };
}

vi.mock("@/i18n", () => ({ useI18n: () => ({ language: mocks.language, t: (s: string) => s }) }));
vi.mock("../api/academic-profile.api", () => ({
  academicProfileApi: {
    assess: (reqId: string, input: AcademicVerificationDecision) => {
      mocks.assess(reqId, input);
      if (mocks.assessImpl) return mocks.assessImpl(reqId, input);
      return mocks.fail ? Promise.reject(new Error("offline")) : Promise.resolve(simulateBackendAssessment(input));
    },
    claimReview: (reqId: string, force = false) => mocks.claimReview(reqId, force),
    releaseReview: (reqId: string) => mocks.releaseReview(reqId),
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
          urlTrustStatus: mocks.urlTrustStatus,
          status: "UNCHECKED",
          documentAvailable: false,
        },
      ],
    },
    profile: {
      userId: "lecturer-user-1",
      publicHandle: "dr-applicant",
      displayName: "Dr. Applicant",
      academicRole: mocks.role,
      positionTitle: "Lecturer",
      headline: "Senior Cybersecurity Researcher",
      biography: "Researching distributed systems security and formal verification.",
      profileVisibility: "PUBLIC",
      expertiseAreas: ["Cybersecurity", "Formal Verification"],
      researchInterests: ["AI Safety"],
      affiliation: { institutionName: "University", department: "Computer Science" },
      academicIdentityLinks: [
        {
          id: "id-link-1",
          provider: "ORCID",
          identifier: "0000-0002-1825-0097",
          profileUrl: "https://orcid.org/0000-0002-1825-0097",
          visibility: "PUBLIC",
        },
      ],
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
  mocks.assessImpl = null;
  mocks.technicalChecks = [
    { code: "PENDING_CURRENT_REVISION", passed: true },
    { code: "DIFFERENT_REVIEWER", passed: true },
    { code: "ACTIVE_VERIFIED_ACCOUNT", passed: true },
    { code: "ACTIVE_INSTITUTION", passed: true },
    { code: "CLAIM_UNCHANGED", passed: true },
    { code: "SUPPORTED_REQUEST", passed: true },
    { code: "EVIDENCE_AVAILABLE", passed: true },
  ];
  mocks.existingLinkageEvidence = [];
  mocks.fail = false;
  mocks.language = "en";
  mocks.role = "LECTURER";
  mocks.type = "POSITION";
  mocks.status = "PENDING";
  mocks.method = "MANUAL_INSTITUTIONAL_EVIDENCE";
  mocks.urlTrustStatus = "REGISTRY_APPROVED";
  vi.clearAllMocks();
  mocks.decide.mockResolvedValue(undefined);
  mocks.revoke.mockResolvedValue(undefined);
  mocks.claimReview.mockResolvedValue({
    acquired: true,
    requestStatus: "PENDING",
    revision: 3,
    claim: { reviewerId: "admin-1", reviewerName: "Admin One", claimedAt: "2026-12-02T00:00:00Z", expiresAt: "2026-12-02T00:05:00Z", isSelf: true },
  });
  mocks.releaseReview.mockResolvedValue({ released: true });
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

const settle = async (ms = 240) => {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, ms));
  });
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 20));
  });
};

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
  await settle(60);
}

const findButton = (text: string, scope: ParentNode = document) =>
  [...scope.querySelectorAll("button")].find(
    b => b.textContent?.trim() === text || b.getAttribute("aria-label") === text,
  );

const clickRadioByLabel = async (labelText: string, scope: ParentNode = document) => {
  const label = [...scope.querySelectorAll("label")].find(el => el.textContent?.trim() === labelText)!;
  const input = label.querySelector<HTMLInputElement>("input")!;
  await act(async () => {
    input.click();
  });
};

async function setInput(element: HTMLInputElement | HTMLTextAreaElement, value: string) {
  await act(async () => {
    const proto = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

it("renders the simplified 60/40 workspace with no A-B-C-D sections, no automated checks table, and Approve disabled by default", async () => {
  await render();
  expect(container.querySelectorAll("details")).toHaveLength(0);
  expect(container.textContent).not.toContain("A. Automated checks");
  expect(container.textContent).not.toContain("B. Admin verification checks");
  expect(container.textContent).not.toContain("C. Verification basis");
  expect(container.textContent).not.toContain("D. Decision");
  // Contradiction checkbox removed; optional lecturer message field present
  expect(container.querySelector('[data-verification-question="contradictions"]')).toBeNull();
  expect(container.querySelector('[data-verification-field="applicant-message"] textarea')).not.toBeNull();
  // Manual request without institutional email hides institutional email field completely
  expect(container.textContent).not.toContain("Institutional email");
  // Footer has 3 direct actions, with Approve strictly disabled
  expect(findButton("Reject")?.disabled).toBe(false);
  expect(findButton("Request info")?.disabled).toBe(false);
  expect(findButton("Approve")?.disabled).toBe(true);
  // Direct inline preview auto-loaded
  expect(mocks.download).toHaveBeenCalledWith({ requestId: "request", sourceId: "document" });
  expect(container.querySelector('img[alt="Private evidence"]')).not.toBeNull();
});

it("enforces simplified 3-option evidence evaluation, blocks approval when any source is insufficient/invalid, and unlocks Gate 1 -> Gate 2 when all sources are sufficient", async () => {
  await render();

  const docEval = container.querySelector('[data-source-evaluation="document"]')!;
  // Only 3 clean options (Sufficient / Insufficient / Invalid), none selected initially, plus optional comment box
  expect([...docEval.querySelectorAll('input[type="radio"]')]).toHaveLength(3);
  expect([...docEval.querySelectorAll<HTMLInputElement>('input[type="radio"]')].some(i => i.checked)).toBe(false);
  expect(docEval.querySelector("textarea")).not.toBeNull();

  // Source 1 (document): mark as "Sufficient evidence" + save optional comment
  await clickRadioByLabel("Sufficient evidence", docEval);
  await setInput(docEval.querySelector<HTMLTextAreaElement>("textarea")!, "Verified stamp matches department");
  await act(async () => findButton("Save comment", docEval)!.click());
  expect(docEval.querySelector('[data-saved-source-note="document"]')).not.toBeNull();

  // Switch to Source 2 (faculty-url): mark as "Insufficient evidence"
  await act(async () => {
    findButton("Next evidence", container)!.click();
  });
  await clickRadioByLabel("Insufficient evidence", container.querySelector('[data-source-evaluation="faculty-url"]')!);

  // Pass Q1 and Q2
  await clickRadioByLabel("Confirmed right person", container.querySelector('[data-verification-question="identity"]')!);
  await clickRadioByLabel("Confirmed", container.querySelector('[data-verification-question="position"]')!);
  await setInput(
    container.querySelector<HTMLTextAreaElement>('[data-verification-field="applicant-message"] textarea')!,
    "Welcome to LumiGap! You can enable mentoring availability when ready.",
  );
  await settle();

  // Source 2 is Insufficient -> Approve MUST remain strictly disabled even though Source 1 is Sufficient!
  expect(findButton("Approve")?.disabled).toBe(true);
  expect(container.textContent).toContain("Insufficient evidence");
  expect(mocks.assess.mock.calls.at(-1)?.[1]).toMatchObject({
    assessment: { institutionSourceIds: ["document"] },
    evidenceChecks: expect.arrayContaining([
      expect.objectContaining({ id: "document", status: "VALID", note: "Verified stamp matches department" }),
      expect.objectContaining({ id: "faculty-url", status: "INCONCLUSIVE" }),
    ]),
  });

  // Mark Source 2 as "Sufficient evidence" -> ALL sources now Sufficient -> Gate 1 unlocks!
  await clickRadioByLabel("Sufficient evidence", container.querySelector('[data-source-evaluation="faculty-url"]')!);
  await settle();

  // Gate 1 NOW passes even though rationale isn't entered yet (no circular dependency!)
  expect(findButton("Approve")?.disabled).toBe(false);

  // Open Gate 2 Approve dialog — zero extra typing required!
  await act(async () => {
    findButton("Approve")!.click();
  });
  await settle();
  const dialog = document.querySelector('[data-verification-dialog="approve"]')!;
  expect(dialog).not.toBeNull();
  // Official URL source auto-reused, auto-composed rationale ready, no extra textarea or checkbox required
  expect(findButton("Confirm approval", dialog)?.disabled).toBe(false);
  expect(
    dialog.querySelector('[data-verification-dialog-field="applicant-message"]')?.textContent,
  ).toContain("Welcome to LumiGap! You can enable mentoring availability when ready.");
  expect(dialog.querySelector('[data-approval-summary]')?.textContent).toContain("Dr. Applicant");
  expect(dialog.querySelector('[data-approval-summary]')?.textContent).toContain("University");
  expect(dialog.querySelector('[data-approval-source="faculty-url"] a')?.getAttribute("href")).toBe("https://staff.university.edu/people/applicant");
  expect(dialog.querySelectorAll("textarea")).toHaveLength(0);
  expect(dialog.querySelector('input[type="checkbox"]')).toBeNull();
  expect(mocks.decide).not.toHaveBeenCalled();

  await act(async () => {
    findButton("Confirm approval", dialog)!.click();
  });
  expect(mocks.decide).toHaveBeenCalledWith({
    requestId: "request",
    input: expect.objectContaining({
      decision: "approve",
      expectedRevision: 3,
      applicantMessage: "Welcome to LumiGap! You can enable mentoring availability when ready.",
      assessment: expect.objectContaining({
        institutionSourceIds: ["document", "faculty-url"],
        applicantLinked: true,
        currentLecturerClaimSupported: true,
        noMaterialContradiction: true,
        linkageReference: "https://staff.university.edu/people/applicant",
        rationale: expect.stringContaining("institution-evidence.png"),
      }),
    }),
  });
});

it("confirms an unregistered domain only through explicit sufficient-evidence evaluation and removes it when downgraded", async () => {
  mocks.urlTrustStatus = "PENDING_ADMIN_VALIDATION";
  await render();
  await clickRadioByLabel("Sufficient evidence", container.querySelector('[data-source-evaluation="document"]')!);
  await act(async () => findButton("Next evidence", container)!.click());
  expect(container.querySelector('input[type="checkbox"]')).toBeNull();
  expect(container.textContent).toContain("Select Sufficient evidence only after checking");
  await clickRadioByLabel("Insufficient evidence", container.querySelector('[data-source-evaluation="faculty-url"]')!);
  await settle();
  expect(findButton("Approve")?.disabled).toBe(true);
  expect(mocks.assess.mock.calls.at(-1)?.[1].evidenceChecks.find((source: { id: string }) => source.id === "faculty-url").institutionDomainConfirmed).toBeUndefined();
  await clickRadioByLabel("Sufficient evidence", container.querySelector('[data-source-evaluation="faculty-url"]')!);
  await clickRadioByLabel("Confirmed right person", container.querySelector('[data-verification-question="identity"]')!);
  await clickRadioByLabel("Confirmed", container.querySelector('[data-verification-question="position"]')!);
  await settle();
  expect(mocks.assess.mock.calls.at(-1)?.[1].evidenceChecks).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: "faculty-url", status: "VALID", institutionDomainConfirmed: true }),
  ]));
  expect(findButton("Approve")?.disabled).toBe(false);
  await act(async () => findButton("Approve")!.click());
  await settle();
  const dialog = document.querySelector('[data-verification-dialog="approve"]')!;
  expect(dialog.querySelector('input[type="checkbox"]')).toBeNull();
  expect(dialog.querySelectorAll("textarea")).toHaveLength(0);
  expect(findButton("Confirm approval", dialog)?.disabled).toBe(false);
  await act(async () => findButton("Cancel", dialog)!.click());
  expect(mocks.decide).not.toHaveBeenCalled();
  await clickRadioByLabel("Insufficient evidence", container.querySelector('[data-source-evaluation="faculty-url"]')!);
  await settle();
  expect(findButton("Approve")?.disabled).toBe(true);
  expect(mocks.assess.mock.calls.at(-1)?.[1].evidenceChecks.find((source: { id: string }) => source.id === "faculty-url").institutionDomainConfirmed).toBeUndefined();
});

it("keeps manual identity reference editable and requires valid linkage before confirmation", async () => {
  const docOnly = fixture();
  docOnly.request.sources = docOnly.request.sources!.filter(s => s.id === "document");
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/admin/academic-verifications?requestId=request"]}>
          <LecturerReviewWorkspace item={docOnly} onDone={() => {}} />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  await settle(60);
  await clickRadioByLabel("Sufficient evidence", container.querySelector('[data-source-evaluation="document"]')!);
  await clickRadioByLabel("Confirmed right person", container.querySelector('[data-verification-question="identity"]')!);
  await clickRadioByLabel("Confirmed", container.querySelector('[data-verification-question="position"]')!);
  await settle();
  await act(async () => findButton("Approve")!.click());
  const dialog = document.querySelector('[data-verification-dialog="approve"]')!;
  const reference = dialog.querySelector<HTMLInputElement>('[aria-label="Identity evidence reference"]')!;
  await setInput(reference, "h");
  expect(dialog.querySelector('[aria-label="Identity evidence reference"]')).toBe(reference);
  await setInput(reference, "https://staff.university.edu/people/applicant");
  await settle();
  expect(findButton("Confirm approval", dialog)?.disabled).toBe(false);
  await setInput(reference, "");
  await settle();
  expect(findButton("Confirm approval", dialog)?.disabled).toBe(true);
});

it("keeps Approve disabled when identity or position mismatches or when backend assessment fails", async () => {
  await render();
  await clickRadioByLabel("Sufficient evidence", container.querySelector('[data-source-evaluation="document"]')!);
  await act(async () => findButton("Next evidence", container)!.click());
  await clickRadioByLabel("Sufficient evidence", container.querySelector('[data-source-evaluation="faculty-url"]')!);
  await clickRadioByLabel("Information does not match", container.querySelector('[data-verification-question="identity"]')!);
  await clickRadioByLabel("Confirmed", container.querySelector('[data-verification-question="position"]')!);
  await settle();
  expect(findButton("Approve")?.disabled).toBe(true);
  expect(container.textContent).toContain("Applicant identity does not match");

  // Fix identity, then simulate backend assessment error -> must fail closed!
  mocks.fail = true;
  await clickRadioByLabel("Confirmed right person", container.querySelector('[data-verification-question="identity"]')!);
  await settle();
  expect(findButton("Approve")?.disabled).toBe(true);
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("Could not check approval eligibility");
});

it("blocks approval immediately if conditions change while Approve dialog is open", async () => {
  await render();
  await clickRadioByLabel("Sufficient evidence", container.querySelector('[data-source-evaluation="document"]')!);
  await act(async () => findButton("Next evidence", container)!.click());
  await clickRadioByLabel("Sufficient evidence", container.querySelector('[data-source-evaluation="faculty-url"]')!);
  await clickRadioByLabel("Confirmed right person", container.querySelector('[data-verification-question="identity"]')!);
  await clickRadioByLabel("Confirmed", container.querySelector('[data-verification-question="position"]')!);
  await settle();

  await act(async () => findButton("Approve")!.click());
  await settle();
  const dialog = document.querySelector('[data-verification-dialog="approve"]')!;
  expect(findButton("Confirm approval", dialog)?.disabled).toBe(false);

  // Simulate backend technical check failing (e.g. concurrent revision change)
  mocks.technicalChecks = mocks.technicalChecks.map(c =>
    c.code === "PENDING_CURRENT_REVISION" ? { ...c, passed: false } : c,
  );
  await act(async () => {
    await client.invalidateQueries({ queryKey: ["academic-verifications"] });
  });
  await settle();

  expect(findButton("Confirm approval", dialog)?.disabled).toBe(true);
  expect(dialog.querySelector('[role="alert"]')?.textContent).toContain("Verification conditions changed");
});

it("reuses verified institutional mailbox for INSTITUTIONAL_EMAIL_AND_PROFILE without asking for extra linkage input", async () => {
  mocks.method = "INSTITUTIONAL_EMAIL_AND_PROFILE";
  mocks.technicalChecks = [
    ...mocks.technicalChecks,
    { code: "INSTITUTION_MAILBOX_VERIFIED", passed: true },
  ];
  await render();
  expect(container.textContent).toContain("applicant@university.edu");

  await clickRadioByLabel("Sufficient evidence", container.querySelector('[data-source-evaluation="document"]')!);
  await act(async () => findButton("Next evidence", container)!.click());
  await clickRadioByLabel("Sufficient evidence", container.querySelector('[data-source-evaluation="faculty-url"]')!);
  await clickRadioByLabel("Confirmed right person", container.querySelector('[data-verification-question="identity"]')!);
  await clickRadioByLabel("Confirmed", container.querySelector('[data-verification-question="position"]')!);
  await settle();

  await act(async () => findButton("Approve")!.click());
  await settle();
  const dialog = document.querySelector('[data-verification-dialog="approve"]')!;
  expect(dialog.textContent).toContain("Linked via verified institutional email (applicant@university.edu)");
  expect(dialog.textContent).not.toContain("Official institutional contact email");
});

it("requires selecting or entering a saved reason for Invalid evidence before Request info / Reject and sends it in evidenceChecks", async () => {
  await render();
  const docEval = container.querySelector('[data-source-evaluation="document"]')!;
  await clickRadioByLabel("Invalid", docEval);
  await clickRadioByLabel("Information does not match", container.querySelector('[data-verification-question="identity"]')!);

  // Without choosing an invalid reason, Request info blocks with an actionable alert
  await act(async () => findButton("Request info")!.click());
  expect(document.querySelector('[data-verification-dialog="more_info"]')).toBeNull();
  expect(container.querySelector('[data-verification-section="sticky-footer"] [role="alert"]')?.textContent).toContain(
    "select or enter an invalid reason",
  );

  // Choose preset reason -> immediately saved and carried into Request info
  const reasonSelect = docEval.querySelector<HTMLSelectElement>("select")!;
  await act(async () => {
    reasonSelect.value = "NOT_OFFICIAL_DOCUMENT";
    reasonSelect.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(docEval.querySelector('[data-saved-source-note="document"]')?.textContent).toContain("Reason saved");

  await act(async () => findButton("Request info")!.click());
  const moreInfoDialog = document.querySelector('[data-verification-dialog="more_info"]')!;
  expect(moreInfoDialog).not.toBeNull();
  const moreInfoArea = moreInfoDialog.querySelectorAll<HTMLTextAreaElement>("textarea")[0]!;
  expect(moreInfoArea.value).toContain("Not an official institutional document");
  await setInput(moreInfoArea, "Please upload an official appointment letter or faculty directory link.");
  await act(async () => findButton("Send request", moreInfoDialog)!.click());
  expect(mocks.decide).toHaveBeenCalledWith({
    requestId: "request",
    input: expect.objectContaining({
      decision: "more_info",
      reason: "Please upload an official appointment letter or faculty directory link.",
      evidenceChecks: expect.arrayContaining([
        expect.objectContaining({ id: "document", status: "INVALID", note: "Not an official institutional document (e.g. personal CV)" }),
      ]),
      reviewOutcome: {
        identityStatus: "MISMATCH",
        positionStatus: "UNCHECKED",
        officialSourceIds: [],
      },
    }),
  });

  // Also supports selecting "Other reason…" and explicitly saving a custom reason
  await act(async () => {
    reasonSelect.value = "OTHER";
    reasonSelect.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await setInput(docEval.querySelector<HTMLTextAreaElement>("textarea")!, "Screenshot lacks university header and date");
  await act(async () => findButton("Save reason", docEval)!.click());
  expect(docEval.querySelector('[data-saved-source-note="document"]')?.textContent).toContain("Reason saved");

  // Typing in right-column message box pre-fills Reject dialog too
  await setInput(
    container.querySelector<HTMLTextAreaElement>('[data-verification-field="applicant-message"] textarea')!,
    "Evidence does not confirm current Lecturer status.",
  );
  // Reject dialog requires >= 10 chars AND explicit confirmation checkbox
  await act(async () => findButton("Reject")!.click());
  const rejectDialog = document.querySelector('[data-verification-dialog="reject"]')!;
  expect(rejectDialog.querySelectorAll<HTMLTextAreaElement>("textarea")[0]!.value).toBe(
    "Evidence does not confirm current Lecturer status.",
  );
  expect(findButton("Confirm rejection", rejectDialog)?.disabled).toBe(true);
  await act(async () => rejectDialog.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
  expect(findButton("Confirm rejection", rejectDialog)?.disabled).toBe(false);
});

it("supports revoking a verified Lecturer credential and keeps legacy affiliation read-only", async () => {
  mocks.status = "VERIFIED";
  await render();
  expect(container.querySelector('[data-verification-section="revoke"]')).not.toBeNull();
  expect(findButton("Revoke verification")?.disabled).toBe(true);
  await setInput(container.querySelector<HTMLTextAreaElement>('[data-verification-section="revoke"] textarea')!, "Employment at declared institution could no longer be verified.");
  expect(findButton("Revoke verification")?.disabled).toBe(false);
  await act(async () => findButton("Revoke verification")!.click());
  expect(mocks.revoke).toHaveBeenCalledWith({
    requestId: "request",
    input: { reason: "Employment at declared institution could no longer be verified.", note: undefined },
  });
});

it("renders clean Vietnamese reference labels on admin page and keeps POSITION queue default", async () => {
  mocks.language = "vi";
  await render(true);
  expect(JSON.stringify(mocks.list.mock.calls.at(-1))).toContain('"verificationType":"POSITION"');
  expect(document.body.textContent).toContain("Xác minh hồ sơ");
  expect(document.body.textContent).toContain("Đánh giá minh chứng");
  expect(document.body.textContent).toContain("Đủ căn cứ");
  expect(document.body.textContent).toContain("Không đủ căn cứ");
  expect(document.body.textContent).toContain("Không hợp lệ");
  expect(document.body.textContent).toContain("Nhận xét (tùy chọn)");
  expect(document.body.textContent).not.toContain("Hợp lệ nhưng chỉ để tham khảo");
  expect(document.body.textContent).toContain("Chưa thể phê duyệt");
  expect(document.body.textContent).not.toContain("A. Kiểm tra tự động");
});

it("locks controls in read-only mode when another admin is reviewing and allows explicit takeover", async () => {
  mocks.claimReview.mockResolvedValueOnce({
    acquired: false,
    requestStatus: "PENDING",
    revision: 3,
    claim: { reviewerId: "admin-2", reviewerName: "Admin B", claimedAt: "2026-12-02T00:00:00Z", expiresAt: "2026-12-02T00:05:00Z", isSelf: false },
  });
  await render();
  const lockBanner = container.querySelector('[data-verification-lock="other"]');
  expect(lockBanner).not.toBeNull();
  expect(lockBanner?.textContent).toContain("Admin B");
  expect(findButton("Reject")?.disabled).toBe(true);
  expect(findButton("Request info")?.disabled).toBe(true);
  expect(findButton("Approve")?.disabled).toBe(true);

  mocks.claimReview.mockResolvedValueOnce({
    acquired: true,
    requestStatus: "PENDING",
    revision: 3,
    claim: { reviewerId: "admin-1", reviewerName: "Admin One", claimedAt: "2026-12-02T00:00:00Z", expiresAt: "2026-12-02T00:05:00Z", isSelf: true },
  });
  await act(async () => findButton("Take over review", lockBanner!)!.click());
  await settle(40);
  expect(mocks.claimReview).toHaveBeenLastCalledWith("request", true);
  expect(container.querySelector('[data-verification-lock="other"]')).toBeNull();
  expect(findButton("Reject")?.disabled).toBe(false);
  expect(findButton("Request info")?.disabled).toBe(false);
});

it("lets admins inspect the lecturer personal profile tab and open the public profile link without losing review state", async () => {
  await render();
  const profileLink = container.querySelector<HTMLAnchorElement>('[data-verification-link="public-profile"]');
  expect(profileLink?.getAttribute("href")).toBe("/u/dr-applicant");
  expect(profileLink?.getAttribute("target")).toBe("_blank");

  await clickRadioByLabel("Sufficient evidence", container.querySelector('[data-source-evaluation="document"]')!);
  await act(async () => findButton("Profile", container)!.click());
  const profileSection = container.querySelector('[data-verification-section="applicant-profile"]');
  expect(profileSection).not.toBeNull();
  expect(profileSection?.textContent).toContain("Senior Cybersecurity Researcher");
  expect(profileSection?.textContent).toContain("Researching distributed systems security");
  expect(profileSection?.textContent).toContain("Cybersecurity");
  expect(profileSection?.textContent).toContain("0000-0002-1825-0097");

  // Switching back to Review preserves the in-progress source evaluation
  await act(async () => findButton("Review", container)!.click());
  const docEval = container.querySelector('[data-source-evaluation="document"]')!;
  expect(docEval.querySelector<HTMLInputElement>('input[type="radio"]')?.checked).toBe(true);
});
