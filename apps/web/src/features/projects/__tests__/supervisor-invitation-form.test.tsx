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
const selectedSupportOptions = () => document.querySelectorAll('.supervisor-scope-option input:checked');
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
  expect(document.body.textContent).toContain("Student Owner"); expect(document.body.textContent).not.toContain("Compare reproducible protocols");
  const profile = document.querySelector<HTMLAnchorElement>('.supervisor-recipient a')!;
  expect(profile.getAttribute("href")).toBe("/academics/lecturer"); expect(profile.target).toBe("_blank");
  expect(mocks.saveSettings).not.toHaveBeenCalled(); expect(mocks.request).not.toHaveBeenCalled();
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
  expect(mocks.request.mock.calls[0]?.[4]).toMatchObject({ expectedPreviewToken: "d".repeat(64), dossier: { shareProjectDetails: true } });
});
it("requires two meaningful inputs and defaults to direct assignment with no selected support areas", async () => {
  await mount(); await fill(0, ""); await submit();
  for (const field of ["summary", "message"]) expect(document.getElementById(`invite-${field}-error`)).not.toBeNull();
  expect(selectedSupportOptions()).toHaveLength(0);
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

it("retains every field after a lost response and reuses the same idempotency key across remount and retry", async () => {
  mocks.request.mockRejectedValueOnce(new Error("Response lost")); await mount(); await valid();
  await submit();
  const first = mocks.request.mock.calls[0]!; expect(document.querySelectorAll("textarea")[1]!.value).toBe(first[2]); expect(mocks.close).not.toHaveBeenCalled();
  expect(first[4].access.permissions).toEqual(["OVERVIEW_VIEW", "MENTOR_CHAT", "TASKS_ASSIGN"]);
  mocks.list.mockResolvedValue({ positions: { PRIMARY: { status: "INVITING" }, SECONDARY: { status: "LOCKED" } } });
  await act(async () => root.unmount()); root = createRoot(host); await mount();
  expect(selectedSupportOptions()).toHaveLength(0);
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

it("accepts a short invitation without selecting support or adding an optional team overview", async () => {
  await mount(); expect(document.querySelectorAll("textarea")).toHaveLength(3);
  expect(document.querySelector("select")).toBeNull(); expect(document.querySelector('input[type="date"]')).toBeNull();
  expect(document.querySelector(".supervisor-optional")).toBeNull();
  expect(document.querySelector(".supervisor-privacy")).toBeNull();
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


it("shares only explicitly selected support areas for lecturer confirmation and recovers them with the draft", async () => {
  await mount();
  const options = [...document.querySelectorAll<HTMLInputElement>('.supervisor-scope-option input')];
  expect(options).toHaveLength(9);
  expect(options.every(option => !option.checked)).toBe(true);
  const label = [...document.querySelectorAll<HTMLLabelElement>('.supervisor-scope-option')].find(option => option.textContent === "Experiment design")!;
  await act(async () => label.querySelector('input')!.click());
  expect(mocks.request).not.toHaveBeenCalled();
  await valid();
  await act(async () => root.unmount()); root = createRoot(host); await mount();
  expect(selectedSupportOptions()).toHaveLength(1);
  await submit();
  expect(mocks.request.mock.calls[0]![4].dossier.expectations.supportAreas).toEqual(["EXPERIMENT_DESIGN"]);
});

async function toggleOther() {
  const label = [...document.querySelectorAll<HTMLLabelElement>('.supervisor-scope-option')].find(option => option.textContent === "Other")!;
  await act(async () => label.querySelector('input')!.click());
}

it("requires custom support only when Other is selected and restores it with the draft", async () => {
  await mount(); await valid(); await toggleOther();
  expect(document.getElementById("invite-customSupport")).not.toBeNull();
  await fill(2, "   "); await submit();
  expect(mocks.request).not.toHaveBeenCalled();
  expect(document.activeElement?.id).toBe("invite-customSupport");
  expect(document.getElementById("invite-customSupport-error")).not.toBeNull();
  await fill(2, "  Góp ý hồ sơ đạo đức nghiên cứu  ");
  await act(async () => root.unmount()); root = createRoot(host); await mount();
  expect(document.querySelector<HTMLTextAreaElement>("#invite-customSupport")!.value).toContain("đạo đức nghiên cứu");
  await submit();
  expect(mocks.request.mock.calls[0]![4].dossier.expectations.supportAreas).toEqual(["Góp ý hồ sơ đạo đức nghiên cứu"]);
});

it("excludes unchecked custom support while keeping its text for reselection", async () => {
  await mount(); await valid(); await toggleOther();
  await fill(2, "Góp ý hồ sơ đạo đức nghiên cứu");
  await toggleOther(); expect(document.getElementById("invite-customSupport")).toBeNull();
  await toggleOther(); expect(document.querySelector<HTMLTextAreaElement>("#invite-customSupport")!.value).toBe("Góp ý hồ sơ đạo đức nghiên cứu");
  await toggleOther(); await submit();
  expect(mocks.request.mock.calls[0]![4].dossier.expectations.supportAreas).toEqual([]);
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
  expect(selectedSupportOptions()).toHaveLength(2);
  expect(document.getElementById("invite-customSupport")?.textContent).toBe("Discuss research ethics");
  expect(mocks.request).not.toHaveBeenCalled(); await click("Use AI draft");
  expect(document.querySelectorAll("textarea")[1]!.value).toBe("New AI invitation for the same lecturer.");
  await click("Save draft"); expect(mocks.saveDraft).toHaveBeenLastCalledWith("project", "PROJECT_TO_LECTURER", expect.objectContaining({ recipientId: "lecturer", message: "New AI invitation for the same lecturer.", dossier: { researchSummary: "Our saved project brief.", expectations: { supportAreas: ["EXPERIMENT_DESIGN", "Discuss research ethics"] } } }));
});

it("restores a saved summary and support choices even when the invitation message is still empty", async () => {
  mocks.draft.mockResolvedValue({ message: "", dossier: { researchSummary: "An unfinished research brief.", expectations: { supportAreas: ["EXPERIMENT_DESIGN", "Discuss research ethics"] } }, attachments: [], mentorRole: "UNASSIGNED", version: 3 });
  await mount();
  expect(document.querySelector<HTMLTextAreaElement>("#invite-summary")!.value).toBe("An unfinished research brief.");
  expect(document.querySelector<HTMLTextAreaElement>("#invite-message")!.value).toBe("");
  expect(selectedSupportOptions()).toHaveLength(2);
  expect(document.querySelector<HTMLTextAreaElement>("#invite-customSupport")!.value).toBe("Discuss research ethics");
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

it("attaches eligible teammates by default and previews the recipient dossier without private profiles", async () => {
  const teamOverviewNote = "Our team has experience with Python and is dividing up evaluation and data collection.";
  mocks.settings.mockResolvedValue({
    ...project,
    version: 1,
    previewToken: "a".repeat(64),
    invitationDefaults: { summary, goal: "Compare protocols", keywords: ["Imaging"] },
    invitationSender: { fullName: "Student Owner" },
    invitationContext: { title: project.title, researchField: project.researchField, researchAreas: project.researchAreas, senderDisplayName: "Student Owner", memberCount: 3, token: "b".repeat(64) },
    memberConsentSummary: {
      totalMembers: 3,
      consentedCount: 1,
      members: [
        { userId: "owner", fullName: "Student Owner", role: "OWNER", consented: true, profileVisibility: "PUBLIC", effectiveVisibleToLecturers: true },
        { userId: "m1", fullName: "Consented Member", role: "MEMBER", consented: true, profileVisibility: "PUBLIC", effectiveVisibleToLecturers: true },
        { userId: "m2", fullName: "Private Member", role: "MEMBER", consented: false, profileVisibility: "PRIVATE", effectiveVisibleToLecturers: false },
      ],
    },
    dossierDefaults: {
      teamMemberCount: 3,
      shareableMemberCount: 1,
      representative: { _id: "owner", fullName: "Student Owner", institutionName: "FPT University", programName: "CS", researchInterests: ["AI"], skills: ["Python"], expertiseAreas: [], featuredWorks: [], publicLinks: [], affiliationVerified: true, provenance: ["VERIFIED_AFFILIATION"] },
      shareableMembers: [{ _id: "m1", fullName: "Consented Member", projectRole: "MEMBER", institutionName: "FPT University", skills: ["PyTorch"], researchInterests: ["CV"], affiliationVerified: false, provenance: "SELF_DECLARED" }],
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
      teamOverviewNote,
      representative: { _id: "owner", fullName: "Student Owner", institutionName: "FPT University", researchInterests: ["AI"], skills: ["Python"], expertiseAreas: [], featuredWorks: [], publicLinks: [], affiliationVerified: true, provenance: ["VERIFIED_AFFILIATION"] },
      sharedMembersCount: 1,
      sharedMembers: [{ _id: "m1", fullName: "Consented Member", projectRole: "MEMBER", skills: ["PyTorch"], researchInterests: [], affiliationVerified: false, provenance: "SELF_DECLARED" }],
      privacyRedactedCount: 1,
    },
    competencies: { researchMethods: [], technicalSkills: [], researchTools: [], experienceHighlights: [], integrityNotice: "" },
    whyThisLecturer: { message: "Please guide our medical imaging evaluation protocol." },
    expectations: { supportAreas: [] },
    accessPreview: { mentorRole: "UNASSIGNED", preset: "ADVISOR", permissionCount: 0, permissions: [], sharedResourceSummary: [], beforeAcceptNotice: "", afterAcceptNotice: "" },
  });

  await mount();
  await valid();
  await fill(2, teamOverviewNote);
  const teamSection = document.querySelector('[data-testid="composer-team-sharing"]')!;
  expect(teamSection).not.toBeNull();
  expect(teamSection.textContent).toContain("Consented Member");
  expect(teamSection.textContent).not.toContain("Private Member");
  expect(teamSection.textContent).not.toContain("Copy link to ask teammates");

  // Open live recipient preview dialog
  await click("Preview invitation");
  await tick();
  expect(mocks.previewDossier).toHaveBeenCalledWith("project", expect.objectContaining({
    dossier: expect.objectContaining({ teamOverviewNote, shareTeamOverview: true }),
  }));
  const previewDialog = document.querySelector('[data-testid="invitation-composer-preview-dialog"]')!;
  expect(previewDialog).not.toBeNull();
  expect(previewDialog.textContent).toContain("Student Owner");
  expect(previewDialog.textContent).toContain("Consented Member");
  expect(previewDialog.textContent).toContain(teamOverviewNote);
  expect(previewDialog.textContent).not.toContain("Private Member");

  // Turn off teammate sharing switch and submit
  const switches = [...teamSection.querySelectorAll<HTMLButtonElement>('button[role="switch"]')];
  expect(switches).toHaveLength(2);
  expect(switches.every(button => button.getAttribute("aria-checked") === "true")).toBe(true);
  await act(async () => switches[1]!.click());
  await submit();
  expect(mocks.request).toHaveBeenCalledWith(
    "project",
    "lecturer",
    "Please guide our medical imaging evaluation protocol.",
    expect.any(String),
    expect.objectContaining({
      dossier: expect.objectContaining({
        presentation: "BRIEF",
        shareRepresentativeProfile: true,
        shareTeamOverview: false,
        teamOverviewNote,
      }),
    }),
  );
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
