// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SupervisorInvitationForm } from "../components/supervisor-invitation-form";
import { supervisorInvitationEn } from "@/i18n/locales/supervisor-invitation";
import { toast } from "sonner";

const mocks = vi.hoisted(() => ({ draft: vi.fn(), saveDraft: vi.fn(), uploadAttachment: vi.fn(), settings: vi.fn(), list: vi.fn(), plan: vi.fn(), request: vi.fn(), previewDossier: vi.fn(), close: vi.fn(), saveSettings: vi.fn(), actor: "owner" }));
vi.mock("../api/academic-support.api", () => ({ academicSupportApi: mocks }));
vi.mock("@/stores/auth-store", () => ({ useAuthStore: Object.assign((select: any) => select({ user: { id: mocks.actor } }), { getState: () => ({ user: { id: mocks.actor } }) }) }));
vi.mock("@/i18n", () => ({ useI18n: () => ({ t: (key: string) => (supervisorInvitationEn as Record<string, string>)[key] ?? key }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));
vi.mock("../components/workspace-common", () => ({ useUnsavedWorkspace: vi.fn(), canLeaveWorkspace: async () => true }));

const summary = "Our team compares reproducible medical image analysis methods, documents the baseline and studies appropriate evaluation protocols.";
const project = { id: "project", title: "Clinical research", summary, researchField: "Computer Science", researchAreas: ["Medical imaging"], mentoringNeeds: "", expertise: [], stage: "PLANNING" as const, discovery: "CLOSED" as const, availableRoles: ["PRIMARY" as const], teamMemberCount: 3 };
let root: Root, host: HTMLDivElement, client: QueryClient;
async function tick() { await act(async () => { await new Promise(r => setTimeout(r, 20)); }); }
async function mount(recipient = "lecturer", initialMessage?: string) {
  await act(async () => root.render(<QueryClientProvider client={client}><MemoryRouter><SupervisorInvitationForm project={project} mentor={{ _id: recipient, fullName: "Dr. Lecturer", verifiedLecturer: true }} initialMessage={initialMessage} onClose={mocks.close} /></MemoryRouter></QueryClientProvider>));
  await tick(); await tick();
}
async function fill(index: number, value: string) {
  const input = document.querySelectorAll("textarea")[index]!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });
}
async function click(text: string) { await act(async () => { [...document.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent === text)!.click(); }); await tick(); }

async function valid() { await fill(1, "Please guide our medical imaging evaluation protocol."); }
async function submit() { await act(async () => document.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))); await tick(); }
beforeEach(() => {
  vi.resetAllMocks(); mocks.actor = "owner"; sessionStorage.clear(); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.draft.mockResolvedValue({ message: "", attachments: [], mentorRole: "UNASSIGNED", version: 0 });
  mocks.saveDraft.mockImplementation(async (_p, _d, input) => ({ ...input, attachments: [], version: input.expectedVersion + 1 }));
  mocks.settings.mockResolvedValue({ ...project, version: 1, previewToken: "a".repeat(64), invitationDefaults: { summary, goal: "Compare reproducible protocols", keywords: ["Imaging"] }, invitationSender: { fullName: "Student Owner" }, invitationContext: { title: project.title, researchField: project.researchField, researchAreas: project.researchAreas, senderDisplayName: "Student Owner", memberCount: 3, token: "b".repeat(64) } });
  mocks.list.mockResolvedValue({ positions: { PRIMARY: { status: "VACANT" }, SECONDARY: { status: "LOCKED" } } });
  mocks.plan.mockResolvedValue({ closedRoles: [], parallelInvitations: false }); mocks.request.mockResolvedValue({ status: "PENDING" });
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); client.clear(); host.remove(); vi.unstubAllGlobals(); });

it("autofills owner data and links to the selected academic profile without updating shared discovery", async () => {
  await mount(); expect(document.querySelector("textarea")?.value).toBe(summary);
  expect(document.body.textContent).toContain("Pre-filled from discovery profile");
  expect(document.body.textContent).not.toContain("Compare reproducible protocols");
  const profile = document.querySelector<HTMLAnchorElement>('.supervisor-recipient a')!;
  expect(profile.getAttribute("href")).toBe("/academics/lecturer"); expect(profile.target).toBe("_blank");
  expect(mocks.saveSettings).not.toHaveBeenCalled(); expect(mocks.request).not.toHaveBeenCalled();
  // Pre-filling from discovery profile must not auto-save a draft or pollute sessionStorage
  await act(async () => { await new Promise(r => setTimeout(r, 1100)); });
  expect(mocks.saveDraft).not.toHaveBeenCalled();
  expect(sessionStorage.getItem("lumigap-supervisor-invite:owner:project:lecturer")).toBeNull();
  // Clicking Clear empties the summary and hides the pre-fill hint
  await click("Clear");
  expect(document.querySelector<HTMLTextAreaElement>("#invite-summary")?.value).toBe("");
  expect(document.body.textContent).not.toContain("Pre-filled from discovery profile");
});

it("shows the project details being shared and sends the matching approval token", async () => {
  const details = { description: "We compare approaches to software maintenance.", keywords: ["Maintainability"], mentoringNeeds: "Help with study design" };
  mocks.settings.mockResolvedValue({ ...project, summary, invitationContext: {
    ...project, senderDisplayName: "Student Owner", memberCount: 3, token: "b".repeat(64), detailsToken: "d".repeat(64), details,
  } });
  await mount();
  expect(document.body.textContent).toContain(details.description);
  expect(document.body.textContent).toContain(details.keywords[0]);
  expect(document.body.textContent).toContain(details.mentoringNeeds);
  await valid();
  await submit();
  expect(mocks.request.mock.calls[0]?.[4]).toMatchObject({ expectedPreviewToken: "d".repeat(64), dossier: { shareProjectDetails: true, sharedNeedScopeIds: [], expectations: { supportAreas: [] } } });
});
it("uses the same approved needs for the draft, preview and send and stops on profile changes", async () => {
  const scopeId = "specific-" + "b".repeat(64);
  const context = { ...project, senderDisplayName: "Student Owner", memberCount: 3, token: "b".repeat(64), detailsToken: "d".repeat(64),
    details: { supportTypes: ["DATA_ANALYSIS"], sharedCollaboration: "Meet online every week",
      sharedNeeds: [{ scopeId, title: "Review our measures", description: "Evaluate baseline selection" }] } };
  mocks.settings.mockResolvedValue({ ...project, invitationContext: context, mentorshipProfile: { researchSupportNeeds: [{ title: "Private idea" }] } });
  await mount(); await valid();
  expect(document.body.textContent).toContain("Review our measures");
  expect(document.body.textContent).not.toContain("Private idea");
  await click("Save draft");
  const approved = { sharedNeedScopeIds: [scopeId], discoveryProfileToken: context.detailsToken, expectations: { supportAreas: ["DATA_ANALYSIS"] } };
  expect(mocks.saveDraft.mock.calls.at(-1)?.[2].dossier).toMatchObject(approved);
  await click("Preview invitation");
  expect(mocks.previewDossier.mock.calls[0]?.[1].dossier).toMatchObject(approved);
  await act(async () => { client.setQueryData(["academic-support", "owner", "discovery-settings", "project"],
    { ...project, invitationContext: { ...context, detailsToken: "e".repeat(64) } }); });
  await tick();
  await submit();
  expect(mocks.request).not.toHaveBeenCalled();
  await click("Use updated profile");
  await submit();
  expect(mocks.request.mock.calls[0]?.[4].dossier).toEqual({ ...mocks.previewDossier.mock.calls[0]?.[1].dossier, discoveryProfileToken: "e".repeat(64) });
});

it("removes the entire profile scope when the sender opts out", async () => {
  mocks.settings.mockResolvedValue({ ...project, invitationContext: { ...project, token: "b".repeat(64), detailsToken: "d".repeat(64),
    details: { supportTypes: ["DATA_ANALYSIS"], mentoringNeeds: "Review the evaluation plan" } } });
  await mount(); await valid();
  await act(async () => { document.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click(); });
  expect(document.body.textContent).not.toContain("Review the evaluation plan");
  await submit();
  const payload = mocks.request.mock.calls[0]![4];
  expect(payload.expectedPreviewToken).toBe("b".repeat(64));
  expect(payload.dossier.expectations.supportAreas).toEqual([]);
  expect(payload.dossier).not.toHaveProperty("discoveryProfileToken");
  expect(payload.dossier).not.toHaveProperty("sharedNeedScopeIds");
});

it("requires the summary and invitation while omitting the old support confirmation section", async () => {
  await mount(); await fill(0, ""); await submit();
  for (const field of ["summary", "message"]) expect(document.getElementById(`invite-${field}-error`)).not.toBeNull();
  expect(document.querySelector("#invite-scope-heading")).toBeNull();
  expect(document.body.textContent).not.toContain("Areas to confirm with the lecturer");
  expect(document.body.textContent).toContain("mentorGuidance.directPermissionDetail");
  await fill(0, summary); await fill(1, "Please guide our medical imaging evaluation protocol."); await submit();
  expect(mocks.request).toHaveBeenCalledTimes(1);
  expect(mocks.request.mock.calls[0]![4].access.permissions).toEqual(["OVERVIEW_VIEW", "MENTOR_CHAT", "TASKS_ASSIGN"]);
  expect(mocks.request.mock.calls[0]![4]).toMatchObject({ expectedPreviewToken: "b".repeat(64), dossier: { presentation: "BRIEF", researchSummary: summary, sharingConfirmed: true, expectations: { supportAreas: [] } } });
  expect(mocks.request.mock.calls[0]![4].dossier).not.toHaveProperty("approvedObjective");
  expect(mocks.request.mock.calls[0]![4].dossier).not.toHaveProperty("keywords");
});

it("explains the numeric-only inputs from the reported screenshot and accepts research text containing numbers", async () => {
  await mount();
  await fill(0, "12211221 122121"); await fill(1, "11212122121211221 121212"); await submit();
  expect(document.getElementById("invite-summary-error")?.textContent).toBe(supervisorInvitationEn["supervisor.summaryNumbersError"]);
  expect(document.getElementById("invite-message-error")?.textContent).toBe(supervisorInvitationEn["supervisor.reasonNumbersError"]);
  expect(document.activeElement?.id).toBe("invite-summary");
  expect(mocks.request).not.toHaveBeenCalled();
  expect(document.querySelectorAll("textarea")[0]!.value).toBe("12211221 122121");
  await fill(0, "Nhóm so sánh 2 mô hình học máy trên dữ liệu y tế.");
  await fill(1, "Nhờ thầy góp ý cách đánh giá 2 mô hình và thiết kế thực nghiệm.");
  expect(document.getElementById("invite-summary-error")).toBeNull();
  expect(document.getElementById("invite-message-error")).toBeNull();
  await submit(); expect(mocks.request).toHaveBeenCalledTimes(1);
});

it("retains the invitation after a lost response and reuses the same idempotency key across remount and retry", async () => {
  mocks.request.mockRejectedValueOnce(new Error("Response lost")); await mount(); await valid();
  await submit();
  const first = mocks.request.mock.calls[0]!; expect(document.querySelectorAll("textarea")[1]!.value).toBe(first[2]); expect(mocks.close).not.toHaveBeenCalled();
  expect(first[4].access.permissions).toEqual(["OVERVIEW_VIEW", "MENTOR_CHAT", "TASKS_ASSIGN"]);
  mocks.list.mockResolvedValue({ positions: { PRIMARY: { status: "INVITING" }, SECONDARY: { status: "LOCKED" } } });
  await act(async () => root.unmount()); root = createRoot(host); await mount();
  expect(document.querySelector("#invite-scope-heading")).toBeNull();
  await submit(); expect(mocks.request.mock.calls[1]).toEqual(first); expect(mocks.close).toHaveBeenCalledTimes(1);
  expect(sessionStorage.getItem("lumigap-supervisor-invite:owner:project:lecturer")).toBeNull();
});
it("sends once even when the submit event fires twice before React rerenders", async () => {
  let finish!: () => void; mocks.request.mockImplementation(() => new Promise<void>(r => { finish = r; }));
  await mount(); await valid();
  await act(async () => { const form = document.querySelector("form")!; for (let i = 0; i < 2; i++) form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
  expect(mocks.request).toHaveBeenCalledTimes(1); await act(async () => finish());
});
it("updates the message and summary immediately to match the exact send payload", async () => {
  await mount(); await valid(); await fill(0, "Study clinical AI."); await fill(1, "Please guide our comparison design.");
  await submit(); const call = mocks.request.mock.calls[0]!;
  expect(call[2]).toBe("Please guide our comparison design."); expect(call[4].dossier.researchSummary).toBe("Study clinical AI.");
});

it("separates drafts by account and recipient instead of carrying a previous sender's message", async () => {
  await mount(); await fill(1, "Private note belonging to the first owner");
  mocks.actor = "other-owner"; await mount(); expect(document.querySelectorAll("textarea")[1]!.value).toBe("");
  expect(sessionStorage.getItem("lumigap-supervisor-invite:owner:project:lecturer")).toContain("first owner");
  await fill(1, "Different recipient's invitation note"); await mount("other-lecturer"); expect(document.querySelectorAll("textarea")[1]!.value).toBe("");
});
it("blocks submission while authorization metadata fails and preserves the note for retry", async () => {
  mocks.settings.mockRejectedValueOnce(new Error("Offline")); await mount(); await fill(1, "Preserve my research invitation note");
  expect(document.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(true);
  await click("Try again"); expect(document.querySelectorAll("textarea")[1]!.value).toContain("Preserve"); expect(document.querySelector("textarea")!.value).toBe(summary);
});

it("accepts a short invitation without requested support areas or an optional team note", async () => {
  await mount(); expect(document.querySelectorAll("textarea")).toHaveLength(2);
  expect(document.querySelector("select")).toBeNull(); expect(document.querySelector('input[type="date"]')).toBeNull();
  expect(document.querySelector(".supervisor-optional")).toBeNull();
  expect(document.querySelector(".supervisor-privacy")).toBeNull();
  expect(document.querySelector('[data-testid="composer-team-sharing"]')).toBeNull();
  expect(document.querySelector("#invite-team-overview")).toBeNull();
  await fill(0, "Study clinical AI."); await fill(1, "Please guide our methods."); await submit();
  expect(mocks.request).toHaveBeenCalledWith("project", "lecturer", "Please guide our methods.", expect.any(String), expect.objectContaining({ mentorRole: "UNASSIGNED", dossier: expect.objectContaining({ expectations: { supportAreas: [] } }) }));
});
it.each(["", "test", "!!!!!!!!", "aaaaaaaaaaaa", "test test test"])("rejects the placeholder summary %s without using an 80-character minimum", async value => {
  await mount(); await fill(0, value); await fill(1, "Please help our research."); await submit();
  expect(mocks.request).not.toHaveBeenCalled(); expect(document.getElementById("invite-summary-error")).not.toBeNull();
});
it("recovers the former reason and additional message into one invitation without altering existing sent history", async () => {
  sessionStorage.setItem("lumigap-supervisor-invite:owner:project:lecturer", JSON.stringify({ summary, reason: "Our team seeks your research guidance.", additional: "We would appreciate a short introductory meeting.", support: [], period: "2026-12-01", role: "PRIMARY" }));
  await mount(); expect(document.querySelectorAll("textarea")[1]!.value).toContain("introductory meeting"); expect(document.querySelectorAll("textarea")[1]!.value).toContain("research guidance");
});


it("does not display legacy requested areas or mentor discovery needs and sends neither in a new invitation", async () => {
  const scopeId = `specific-${"a".repeat(64)}`;
  const privateNeed = "PRIVATE NEED FROM THE DISCOVERY PROFILE";
  mocks.draft.mockResolvedValue({
    message: "Our saved invitation message.",
    dossier: { researchSummary: "Our saved project brief.", shareProjectDetails: true, sharedNeedScopeIds: [scopeId], expectations: { supportAreas: ["EXPERIMENT_DESIGN"] } },
    attachments: [], mentorRole: "UNASSIGNED", version: 1,
  });
  mocks.settings.mockResolvedValue({
    ...project,
    version: 1,
    previewToken: "a".repeat(64),
    invitationContext: {
      title: project.title, researchField: project.researchField, researchAreas: project.researchAreas,
      senderDisplayName: "Student Owner", memberCount: 3, token: "b".repeat(64), detailsToken: "d".repeat(64),
      details: { topics: ["Medical imaging"], mentoringNeeds: privateNeed, supportTypes: ["EXPERIMENT_DESIGN"], supportUndecided: true, ongoingSupport: true, sharedNeeds: [{ scopeId, title: "Private need", description: privateNeed }] },
    },
  });
  await mount();
  expect(document.querySelector(".supervisor-scope-options")).toBeNull();
  expect(document.body.textContent).not.toContain("Areas to confirm with the lecturer");
  expect(document.body.textContent).not.toContain("Specific needs to include");
  expect(document.body.textContent).not.toContain(privateNeed);
  expect(document.body.textContent).not.toContain("Experiment design");
  await submit();
  expect(mocks.request.mock.calls[0]?.[4]).toMatchObject({
    expectedPreviewToken: "d".repeat(64),
    dossier: { sharedNeedScopeIds: [], expectations: { supportAreas: [] } },
  });
});


it("prepares an AI invitation without sending it and sends the user's exact final edited message", async () => {
  await mount("lecturer", "Dear lecturer, we would like to discuss our research project.");
  expect(document.querySelectorAll("textarea")[1]!.value).toContain("discuss our research"); expect(mocks.request).not.toHaveBeenCalled();
  await fill(1, "Please review the evaluation protocol we have prepared.");
  await submit(); expect(mocks.request.mock.calls[0]![2]).toBe("Please review the evaluation protocol we have prepared.");
});
it("keeps an edited durable draft and requires explicit choice before replacing it with AI", async () => {
  mocks.draft.mockResolvedValue({ message: "Our edited invitation should remain intact.", dossier: { researchSummary: "Our saved project brief.", expectations: { supportAreas: ["EXPERIMENT_DESIGN", "Discuss research ethics"] } }, attachments: [], mentorRole: "UNASSIGNED", version: 4 });
  await mount("lecturer", "New AI invitation for the same lecturer.");
  expect(document.querySelectorAll("textarea")[1]!.value).toBe("Our edited invitation should remain intact.");
  expect(document.querySelectorAll("textarea")[0]!.value).toBe("Our saved project brief.");
  expect(document.querySelector(".supervisor-scope-options")).toBeNull();
  expect(mocks.request).not.toHaveBeenCalled(); await click("Use AI draft");
  expect(document.querySelectorAll("textarea")[1]!.value).toBe("New AI invitation for the same lecturer.");
  await click("Save draft"); expect(mocks.saveDraft).toHaveBeenLastCalledWith("project", "PROJECT_TO_LECTURER", expect.objectContaining({ recipientId: "lecturer", message: "New AI invitation for the same lecturer.", dossier: expect.objectContaining({ researchSummary: "Our saved project brief.", expectations: { supportAreas: [] } }) }));
});

it("restores a saved summary but not old requested areas when the invitation message is empty", async () => {
  mocks.draft.mockResolvedValue({ message: "", dossier: { researchSummary: "An unfinished research brief.", expectations: { supportAreas: ["EXPERIMENT_DESIGN", "Discuss research ethics"] } }, attachments: [], mentorRole: "UNASSIGNED", version: 3 });
  await mount();
  expect(document.querySelector<HTMLTextAreaElement>("#invite-summary")!.value).toBe("An unfinished research brief.");
  expect(document.querySelector<HTMLTextAreaElement>("#invite-message")!.value).toBe("");
  expect(document.querySelector(".supervisor-scope-options")).toBeNull();
});

it("saves an incomplete draft durably and restores it with no browser storage or query cache", async () => {
  let persisted = { message: "", attachments: [], mentorRole: "UNASSIGNED", version: 0 } as Record<string, unknown>;
  mocks.draft.mockImplementation(async () => persisted);
  mocks.saveDraft.mockImplementation(async (_p, _d, input) => { persisted = { ...input, attachments: [], version: input.expectedVersion + 1 }; return persisted; });
  await mount(); await fill(0, "Only a project brief, no invitation message yet.");
  await click("Save draft");
  expect(persisted).toMatchObject({ message: "", dossier: { researchSummary: "Only a project brief, no invitation message yet." } });
  expect(toast.success).toHaveBeenCalledWith("Draft saved");
  expect(mocks.request).not.toHaveBeenCalled();
  await act(async () => root.unmount()); sessionStorage.clear(); client.clear(); root = createRoot(host);
  await mount();
  expect(document.querySelector<HTMLTextAreaElement>("#invite-summary")!.value).toBe("Only a project brief, no invitation message yet.");
  expect(document.querySelector<HTMLTextAreaElement>("#invite-message")!.value).toBe("");
});

it("reports manual saving only after the server succeeds and preserves input on failure", async () => {
  await mount(); await valid();
  let fail!: (reason: Error) => void;
  mocks.saveDraft.mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject; }));
  await click("Save draft");
  expect(toast.success).not.toHaveBeenCalled();
  expect([...document.querySelectorAll("button")].find(b => b.textContent === "Save draft")!.disabled).toBe(true);
  await act(async () => fail(new Error("Offline"))); await tick();
  expect(document.querySelector<HTMLTextAreaElement>("#invite-message")!.value).toContain("Please guide");
  expect(document.querySelector('[role="alert"]')).not.toBeNull();
  expect(toast.success).not.toHaveBeenCalled();
  await click("Save draft");
  expect(toast.success).toHaveBeenCalledWith("Draft saved");
  expect(mocks.request).not.toHaveBeenCalled();
});

it("shares eligible team academic profiles by default while keeping private members redacted, and supports optional invitation attachments", async () => {
  mocks.draft.mockResolvedValue({
    message: "", attachments: [{ id: "saved-file", fileName: "team-introduction.pdf", mimeType: "application/pdf", byteSize: 1024 }],
    mentorRole: "UNASSIGNED", version: 1,
  });
  mocks.settings.mockResolvedValue({
    ...project,
    version: 1,
    previewToken: "a".repeat(64),
    invitationDefaults: { summary, goal: "Compare protocols", keywords: ["Imaging"] },
    invitationSender: { fullName: "Student Owner" },
    invitationContext: { title: project.title, researchField: project.researchField, researchAreas: project.researchAreas, senderDisplayName: "Student Owner", memberCount: 3, token: "b".repeat(64) },
    memberConsentSummary: {
      totalMembers: 3,
      consentedCount: 2,
      members: [
        { userId: "owner", fullName: "Student Owner", role: "OWNER", consented: true, profileVisibility: "PUBLIC", effectiveVisibleToLecturers: true },
        { userId: "m1", fullName: "Consented Member", role: "MEMBER", consented: true, profileVisibility: "PUBLIC", effectiveVisibleToLecturers: true },
        { userId: "m2", fullName: "Private Member", role: "MEMBER", consented: false, profileVisibility: "PRIVATE", effectiveVisibleToLecturers: false },
      ],
    },
    dossierDefaults: {
      teamMemberCount: 3,
      shareableMemberCount: 1,
      representative: { _id: "owner", fullName: "Student Owner", profileUrl: "/academics/owner", institutionName: "FPT University", programName: "CS", researchInterests: ["AI"], skills: ["Python"], expertiseAreas: [], featuredWorks: [], publicLinks: [], affiliationVerified: true, provenance: ["VERIFIED_AFFILIATION"] },
      shareableMembers: [{ _id: "m1", fullName: "Consented Member", profileUrl: "/academics/m1", projectRole: "MEMBER", institutionName: "FPT University", skills: ["PyTorch"], researchInterests: ["CV"], affiliationVerified: false, provenance: "SELF_DECLARED" }],
      keywords: ["Imaging"],
      competencies: { researchMethods: [], technicalSkills: [], researchTools: [], experienceHighlights: [], integrityNotice: "" },
      defaultExpectations: { supportAreas: [] },
    },
  });
  mocks.previewDossier.mockResolvedValue({
    version: 1,
    presentation: "BRIEF",
    senderDisplayName: "Student Owner",
    generatedAt: "2026-12-02T10:00:00Z",
    project: { id: "project", title: project.title, abstract: summary, abstractApproved: true, researchField: project.researchField, researchAreas: project.researchAreas, keywords: [], stage: "PLANNING", teamMemberCount: 3 },
    team: {
      teamMemberCount: 3,
      representative: { _id: "owner", fullName: "Student Owner", profileUrl: "/academics/owner", institutionName: "FPT University", programName: "CS", researchInterests: ["AI"], skills: ["Python"], expertiseAreas: [], featuredWorks: [], publicLinks: [], affiliationVerified: true, provenance: ["VERIFIED_AFFILIATION"] },
      sharedMembersCount: 1,
      sharedMembers: [{ _id: "m1", fullName: "Consented Member", profileUrl: "/academics/m1", projectRole: "MEMBER", institutionName: "FPT University", skills: ["PyTorch"], researchInterests: ["CV"], affiliationVerified: false, provenance: "SELF_DECLARED" }],
      privacyRedactedCount: 1,
    },
    competencies: { researchMethods: [], technicalSkills: [], researchTools: [], experienceHighlights: [], integrityNotice: "" },
    whyThisLecturer: { message: "Please guide our medical imaging evaluation protocol." },
    expectations: { supportAreas: [] },
    accessPreview: { mentorRole: "UNASSIGNED", preset: "ADVISOR", permissionCount: 0, permissions: [], sharedResourceSummary: [], beforeAcceptNotice: "", afterAcceptNotice: "" },
  });

  await mount();
  await valid();
  expect(document.querySelectorAll("textarea")).toHaveLength(2);
  expect(document.querySelector('[data-testid="composer-team-sharing"]')).toBeNull();
  expect(document.body.textContent).toContain("team-introduction.pdf");

  // Open live recipient preview dialog with team academic profiles and optional attachment visible
  await click("Preview invitation");
  await tick();
  const previewInput = mocks.previewDossier.mock.calls[0]?.[1];
  expect(previewInput.dossier.shareRepresentativeProfile).toBe(true);
  expect(previewInput.dossier.shareTeamOverview).toBe(true);
  expect(previewInput.dossier).not.toHaveProperty("teamOverviewNote");
  expect(previewInput.dossier.expectations.supportAreas).toEqual([]);
  const previewDialog = document.querySelector('[data-testid="invitation-composer-preview-dialog"]')!;
  expect(previewDialog).not.toBeNull();
  expect(previewDialog.textContent).toContain("Consented Member");
  expect(previewDialog.textContent).not.toContain("Private Member");
  expect(previewDialog.textContent).toContain("team-introduction.pdf");
  expect(previewDialog.querySelector('a[href="/academics/m1"]')).not.toBeNull();
  expect(previewDialog.querySelector('a[href="/academics/owner"]')).not.toBeNull();
  await submit();
  expect(mocks.request.mock.calls[0]?.[4].attachmentIds).toEqual(["saved-file"]);
  expect(mocks.request.mock.calls[0]?.[4].dossier.shareRepresentativeProfile).toBe(true);
  expect(mocks.request.mock.calls[0]?.[4].dossier.shareTeamOverview).toBe(true);

  // Removing the attachment and unchecking team profiles updates the sent payload cleanly
  const removeButton = document.querySelector<HTMLButtonElement>('button[aria-label="Remove attachment: team-introduction.pdf"]')!;
  await act(async () => { removeButton.click(); });
  const checkbox = [...document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].find(el => el.parentElement?.textContent?.includes("Include team academic profiles"))!;
  await act(async () => { checkbox.click(); });
  await tick();
  await submit();
  expect(mocks.request.mock.calls[1]?.[4].attachmentIds).toEqual([]);
  expect(mocks.request.mock.calls[1]?.[4].dossier.shareRepresentativeProfile).toBe(false);
  expect(mocks.request.mock.calls[1]?.[4].dossier.shareTeamOverview).toBe(false);
});

it("uploads a PDF attachment in the invitation form and sends its attachmentId on submit", async () => {
  const uploaded = { id: "pdf-1", fileName: "research-proposal.pdf", mimeType: "application/pdf", byteSize: 4096 };
  mocks.uploadAttachment.mockResolvedValueOnce(uploaded);
  await mount();
  await valid();

  const fileInput = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  expect(fileInput).not.toBeNull();
  const pdf = new File(["%PDF-1.4"], "research-proposal.pdf", { type: "application/pdf" });
  await act(async () => {
    Object.defineProperty(fileInput, "files", { value: [pdf], configurable: true });
    fileInput.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await tick();

  expect(mocks.uploadAttachment).toHaveBeenCalledWith("project", "PROJECT_TO_LECTURER", pdf);
  expect(document.body.textContent).toContain("research-proposal.pdf");

  await submit();
  expect(mocks.request.mock.calls[0]?.[4].attachmentIds).toEqual(["pdf-1"]);
});

it("rejects copied scope-confirmation instructions in summary and invitation message", async () => {
  await mount();
  await fill(0, "Nội dung muốn giảng viên xác nhận (tùy chọn)\nChọn nội dung nhóm muốn xin góp ý.");
  await fill(1, "Our team is researching… Your expertise in… fits our direction. We would appreciate support with…");
  await submit();
  expect(document.getElementById("invite-summary-error")).not.toBeNull();
  expect(document.getElementById("invite-message-error")).not.toBeNull();
  expect(mocks.request).not.toHaveBeenCalled();
});

it("highlights an outdated overview-only draft and syncs both summary and discovery needs in one click", async () => {
  const scopeId = `specific-${"c".repeat(64)}`;
  const latestSummary = "Our team studies AI-assisted programming feedback with instructor moderation.";
  const context = {
    ...project,
    senderDisplayName: "Student Owner",
    memberCount: 3,
    token: "b".repeat(64),
    detailsToken: "f".repeat(64),
    details: {
      supportTypes: ["RESEARCH_METHODOLOGY"],
      sharedNeeds: [{ scopeId, title: "Validate experimental methodology", description: "Review control group setup" }],
    },
  };
  mocks.draft.mockResolvedValue({
    message: "We would love your feedback on our research.",
    dossier: { researchSummary: "Old outdated summary from an earlier draft.", shareProjectDetails: true, expectations: { supportAreas: [] } },
    attachments: [],
    mentorRole: "UNASSIGNED",
    version: 2,
  });
  mocks.settings.mockResolvedValue({
    ...project,
    summary: latestSummary,
    version: 5,
    invitationContext: context,
  });

  await mount();

  // Before explicit sync, older draft stays intact (no silent expansion) and banner explains the mismatch
  expect(document.querySelector<HTMLTextAreaElement>("#invite-summary")?.value).toBe("Old outdated summary from an earlier draft.");
  expect(document.querySelector('[data-testid="invitation-outdated-draft-banner"]')).not.toBeNull();
  expect(document.body.textContent).not.toContain("Include needs from current profile");
  expect(document.body.textContent).not.toContain("Validate experimental methodology");

  // Clicking the single sync button updates both summary and discovery needs atomically
  await click("Sync with latest discovery profile");
  expect(document.querySelector<HTMLTextAreaElement>("#invite-summary")?.value).toBe(latestSummary);
  expect(document.body.textContent).toContain("Validate experimental methodology");
  expect(document.querySelector('[data-testid="invitation-outdated-draft-banner"]')).toBeNull();

  await submit();
  expect(mocks.request.mock.calls[0]?.[4]).toMatchObject({
    expectedPreviewToken: "f".repeat(64),
    dossier: {
      researchSummary: latestSummary,
      shareProjectDetails: true,
      discoveryProfileToken: "f".repeat(64),
      sharedNeedScopeIds: [scopeId],
      expectations: { supportAreas: ["RESEARCH_METHODOLOGY"] },
    },
  });
});
