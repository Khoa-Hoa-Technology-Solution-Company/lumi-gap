// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MentorshipRequest } from "@trend/shared-types";
import { supervisorInvitationEn } from "@/i18n/locales/supervisor-invitation";
import { MentorshipInvitationViewer } from "../components/mentorship-invitation-viewer";
const mocks = vi.hoisted(() => ({ detail: vi.fn(), respond: vi.fn(), messagePage: vi.fn(), sendMessage: vi.fn(), actor: "owner" }));
vi.mock("../api/academic-support.api", () => ({ academicSupportApi: { requestDetail: mocks.detail, respond: mocks.respond, messagePage: mocks.messagePage, sendMessage: mocks.sendMessage } }));
vi.mock("@/stores/auth-store", () => ({ useAuthStore: Object.assign((select: any) => select({ user: { id: mocks.actor } }), { getState: () => ({ user: { id: mocks.actor } }) }) }));
vi.mock("@/i18n", () => ({
  useI18n: () => ({
    t: (key: string, values?: Record<string, unknown>) => {
      const template = (supervisorInvitationEn as Record<string, string>)[key] ?? key;
      return values ? template.replace(/\{\{(\w+)\}\}/g, (_, name) => String(values[name] ?? "")) : template;
    },
  }),
}));
const item: MentorshipRequest = {
  kind: "REQUEST", id: "request", projectId: "project", viewer: "SENDER", direction: "PROJECT_TO_LECTURER", status: "PENDING", mentorRole: "UNASSIGNED", createdAt: "2026-11-18T10:00:00Z", updatedAt: "2026-11-18T10:00:00Z",
  mentorUser: { _id: "mentor", fullName: "Lecturer recipient" }, requestedBy: { _id: "owner", fullName: "Frozen sender" },
  message: "Please guide our experimental design.", actions: { accept: false, decline: false, cancel: true, openProject: false, end: false },
  dossier: { version: 1, presentation: "BRIEF", senderDisplayName: "Frozen sender", generatedAt: "2026-11-18T10:00:00Z",
    project: { id: "project", title: "Frozen research project", abstract: "We compare two clinical models.", abstractApproved: true, researchAreas: ["Computer Science"], keywords: [], stage: "ACTIVE", teamMemberCount: 3,
      details: { description: "We study comparative clinical evaluation.", keywords: ["Study design"], topics: ["Evaluation methods"], researchApproach: "EMPIRICAL", researchStage: "DESIGN", mentoringNeeds: "Help refining the evaluation protocol." },
    },
    team: { teamMemberCount: 3, representative: null, sharedMembers: [], sharedMembersCount: 0, privacyRedactedCount: 2 }, competencies: { researchMethods: [], technicalSkills: [], researchTools: [], experienceHighlights: [], integrityNotice: "" },
    whyThisLecturer: { message: "Please guide our experimental design." }, expectations: { supportAreas: [] },
    accessPreview: { mentorRole: "UNASSIGNED", preset: "ADVISOR", permissions: [], permissionCount: 0, sharedResourceSummary: [], beforeAcceptNotice: "", afterAcceptNotice: "" },
  },
};
let root: Root, host: HTMLDivElement, client: QueryClient;
const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find(node => node.textContent === label);
async function tick() { await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); }); }
async function mount(initialTab?: "conversation") { await act(async () => root.render(<QueryClientProvider client={client}><MemoryRouter><MentorshipInvitationViewer projectId="project" requestId="request" initialTab={initialTab} onClose={vi.fn()} /></MemoryRouter></QueryClientProvider>)); await tick(); await tick(); }
beforeEach(() => { vi.resetAllMocks(); mocks.actor = "owner"; mocks.messagePage.mockResolvedValue({ items: [], total: 0, nextCursor: null, latestRequestId: "request" }); mocks.detail.mockResolvedValue(structuredClone(item)); mocks.respond.mockResolvedValue(item); mocks.messagePage.mockResolvedValue({ items: [], nextCursor: null, latestRequestId: "request" }); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } }); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); client.clear(); host.remove(); vi.unstubAllGlobals(); });

it("shows only the sender's status and withdrawal actions without mentor-oriented access text", async () => {
  await mount(); expect(document.body.textContent).toContain("Sent invitation"); expect(document.body.textContent).toContain("Lecturer recipient"); expect(document.body.textContent).toContain("Waiting for the lecturer's response");
  expect(document.body.textContent).not.toContain("If you accept"); expect(document.body.textContent).not.toContain("You will join");
  expect(button("Accept supervision")).toBeUndefined(); expect(button("Decline")).toBeUndefined(); expect(button("Withdraw")).toBeDefined(); expect(button("Open project")).toBeUndefined();
  expect(document.querySelector('[data-testid="invitation-summary-preview"]')?.textContent).toBe(item.dossier!.project.abstract);
  expect(document.querySelector('[data-testid="invitation-message-preview"]')?.textContent).toBe(item.message);
});
it.each(["SENDER", "RECIPIENT"] as const)("shows the saved brief's attachments to its %s", async viewer => {
  mocks.actor = viewer === "SENDER" ? "owner" : "mentor";
  mocks.detail.mockResolvedValue({ ...structuredClone(item), viewer, attachments: [{ id: "invitation-pdf", fileName: "frai-06-1169595.pdf", mimeType: "application/pdf", byteSize: 373432 }] });
  await mount();
  expect(document.body.textContent).toContain("frai-06-1169595.pdf");
  expect(document.querySelector('button[aria-label="Download attachment: frai-06-1169595.pdf"]')).not.toBeNull();
  expect(mocks.respond).not.toHaveBeenCalled();
});
it("gives the recipient the snapshot and explicit acceptance actions while keeping duplicate clicks single-flight", async () => {
  mocks.actor = "mentor"; const recipient = { ...item, viewer: "RECIPIENT", actions: { ...item.actions, accept: true, decline: true, cancel: false } };
  mocks.detail.mockResolvedValue(recipient); await mount(); expect(document.body.textContent).toContain("Supervision invitation"); expect(document.body.textContent).toContain("If you accept"); expect(button("Withdraw")).toBeUndefined();
  expect(document.body.textContent).not.toContain("Choices are saved when you accept");
  expect(button("Can support")).toBeUndefined(); expect(button("Needs discussion")).toBeUndefined(); expect(button("Outside scope")).toBeUndefined();
  for (const text of ["We study comparative clinical evaluation.", "Study design", "Evaluation methods", "Empirical research", "Designing the study", "Help refining the evaluation protocol."]) {
    expect(document.body.textContent).toContain(text);
  }
  let finish!: (value: unknown) => void; mocks.respond.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  await act(async () => { button("Accept supervision")!.click(); }); await tick();
  expect(mocks.respond).not.toHaveBeenCalled();
  expect(document.body.textContent).toContain("Confirm supervision acceptance?");
  await act(async () => { button("Confirm acceptance")!.click(); button("Confirm acceptance")!.click(); });
  expect(mocks.respond).toHaveBeenCalledTimes(1);
  expect(mocks.respond).toHaveBeenCalledWith(recipient, "accept", "");
  const accepted = { ...recipient, status: "ACCEPTED", actions: { ...recipient.actions, accept: false, decline: false, openProject: true } }; mocks.detail.mockResolvedValue(accepted);
  await act(async () => finish(accepted)); await tick(); expect(document.body.textContent).toContain("You are now supervising this project"); expect(button("Accept supervision")).toBeUndefined();
});
it("keeps project members read-only even when they can read the same snapshot", async () => {
  mocks.actor = "member"; mocks.detail.mockResolvedValue({ ...item, viewer: "TEAM", actions: { ...item.actions, cancel: false } }); await mount();
  expect(document.body.textContent).not.toContain("If you accept"); expect(button("Withdraw")).toBeUndefined(); expect(button("Accept supervision")).toBeUndefined(); expect(button("Decline")).toBeUndefined();
});
it.each(["ACCEPTED", "DECLINED", "CANCELED_BY_PROJECT"])("shows %s after reload without offering another action", async status => {
  mocks.detail.mockResolvedValue({ ...item, status }); await mount(); expect(document.body.textContent).toContain(status); expect(button("Withdraw")).toBeUndefined(); expect(button("Accept supervision")).toBeUndefined();
});
it("refuses an unauthorized detail response without showing cached snapshot text or action controls", async () => {
  mocks.actor = "outsider"; mocks.detail.mockRejectedValue({ response: { data: { error: { message: "Not authorized" } } } }); await mount();
  expect(document.body.textContent).toContain("Not authorized"); expect(document.body.textContent).not.toContain("Frozen research project"); expect(button("Withdraw")).toBeUndefined();
});
it("requires explicit confirmation before withdrawing a sender's pending request and displays the returned terminal status", async () => {
  const cancelled = { ...item, status: "CANCELED_BY_PROJECT", actions: { ...item.actions, cancel: false } }; mocks.respond.mockResolvedValue(cancelled); await mount(); mocks.detail.mockResolvedValue(cancelled);
  await act(async () => button("Withdraw")!.click()); await tick();
  expect(mocks.respond).not.toHaveBeenCalled();
  expect(document.body.textContent).toContain("Withdraw mentorship invitation?");
  await act(async () => button("Confirm withdrawal")!.click()); await tick();
  expect(mocks.respond).toHaveBeenCalledWith(expect.objectContaining({ id: "request" }), "cancel", ""); expect(document.body.textContent).toContain("CANCELED_BY_PROJECT");
});

it("requires explicit confirmation before declining a recipient's pending invitation and forwards optional decline note", async () => {
  mocks.actor = "mentor";
  const recipient = { ...item, viewer: "RECIPIENT" as const, actions: { ...item.actions, accept: true, decline: true, cancel: false } };
  const declined = { ...recipient, status: "DECLINED" as const, actions: { ...recipient.actions, accept: false, decline: false } };
  mocks.detail.mockResolvedValue(recipient);
  mocks.respond.mockResolvedValue(declined);
  await mount();

  await act(async () => button("Decline")!.click());
  await tick();
  expect(mocks.respond).not.toHaveBeenCalled();
  expect(document.body.textContent).toContain("Decline mentorship invitation?");

  const textarea = document.getElementById("decline-invitation-note") as HTMLTextAreaElement;
  expect(textarea).not.toBeNull();
  const valueSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  await act(async () => {
    valueSetter.call(textarea, "Currently at mentoring capacity this term.");
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await tick();

  mocks.detail.mockResolvedValue(declined);
  await act(async () => button("Confirm decline")!.click());
  await tick();

  expect(mocks.respond).toHaveBeenCalledTimes(1);
  expect(mocks.respond).toHaveBeenCalledWith(
    expect.objectContaining({ id: "request" }),
    "decline",
    "Currently at mentoring capacity this term.",
  );
  expect(document.body.textContent).toContain("DECLINED");
});


it.each(["EXPERIMENT_DESIGN", "Góp ý hồ sơ đạo đức nghiên cứu"].flatMap(support => ["CAN_SUPPORT", "NEEDS_DISCUSSION"].map(response => ({ support, response }))))("saves $response for $support only through explicit lecturer acceptance", async ({ support, response }) => {
  mocks.actor = "mentor";
  const recipient = structuredClone(item);
  recipient.viewer = "RECIPIENT";
  recipient.actions = { ...item.actions, accept: true, decline: true, cancel: false };
  recipient.dossier!.expectations.supportAreas = [support];
  mocks.detail.mockResolvedValue(recipient);
  await mount();
  expect(document.body.textContent).toContain("Choices are saved when you accept");
  expect(document.body.textContent).not.toContain(`supervisor.support.${support}`);
  if (support !== "EXPERIMENT_DESIGN") expect(document.body.textContent).toContain(support);
  const label = { CAN_SUPPORT: "Can support", NEEDS_DISCUSSION: "Needs discussion" }[response]!;
  await act(async () => button(label)!.click());
  expect(mocks.respond).not.toHaveBeenCalled();
  await act(async () => button("Accept supervision")!.click());
  await tick();
  expect(mocks.respond).not.toHaveBeenCalled();
  expect(document.body.textContent).toContain("Selected support scope (1/1)");
  const confirmBtn = button("Confirm acceptance")!;
  expect(confirmBtn.disabled).toBe(false);
  await act(async () => confirmBtn.click());
  await tick();
  expect(mocks.respond).toHaveBeenCalledWith(expect.objectContaining({ id: "request" }), "accept", "", [expect.objectContaining({ needId: `support-${support.toLowerCase()}`, response })]);
});

it("saves OUTSIDE_SCOPE alongside a supported item when all scope items are answered", async () => {
  mocks.actor = "mentor";
  const recipient = structuredClone(item);
  recipient.viewer = "RECIPIENT";
  recipient.actions = { ...item.actions, accept: true, decline: true, cancel: false };
  recipient.dossier!.expectations.supportAreas = ["EXPERIMENT_DESIGN", "Góp ý hồ sơ đạo đức nghiên cứu"];
  mocks.detail.mockResolvedValue(recipient);
  await mount();

  const canSupportButtons = [...document.querySelectorAll<HTMLButtonElement>("button")].filter(b => b.textContent === "Can support");
  const outsideScopeButtons = [...document.querySelectorAll<HTMLButtonElement>("button")].filter(b => b.textContent === "Outside scope");
  await act(async () => canSupportButtons[0]!.click());
  await act(async () => outsideScopeButtons[1]!.click());
  await act(async () => button("Accept supervision")!.click());
  await tick();

  expect(document.body.textContent).toContain("Selected support scope (2/2)");
  const confirmBtn = button("Confirm acceptance")!;
  expect(confirmBtn.disabled).toBe(false);
  await act(async () => confirmBtn.click());
  await tick();
  expect(mocks.respond).toHaveBeenCalledWith(expect.objectContaining({ id: "request" }), "accept", "", [
    expect.objectContaining({ needId: "support-experiment_design", response: "CAN_SUPPORT" }),
    expect.objectContaining({ needId: "support-góp ý hồ sơ đạo đức nghiên cứu", response: "OUTSIDE_SCOPE" }),
  ]);
});

it("blocks acceptance when scope items are unanswered or all marked outside scope", async () => {
  mocks.actor = "mentor";
  const recipient = structuredClone(item);
  recipient.viewer = "RECIPIENT";
  recipient.actions = { ...item.actions, accept: true, decline: true, cancel: false };
  recipient.dossier!.expectations.supportAreas = ["EXPERIMENT_DESIGN", "DATA_ANALYSIS"];
  mocks.detail.mockResolvedValue(recipient);
  await mount();

  // 0/2 selected -> blocked
  await act(async () => button("Accept supervision")!.click());
  await tick();
  expect(document.body.textContent).toContain("No support scope items selected yet (0/2)");
  expect(button("Confirm acceptance")!.disabled).toBe(true);
  await act(async () => button("Confirm acceptance")!.click());
  expect(mocks.respond).not.toHaveBeenCalled();

  await act(async () => button("Go back to select scope")!.click());
  await tick();

  // 1/2 selected -> still blocked
  const outsideButtons = [...document.querySelectorAll<HTMLButtonElement>("button")].filter(b => b.textContent === "Outside scope");
  await act(async () => outsideButtons[0]!.click());
  await act(async () => button("Accept supervision")!.click());
  await tick();
  expect(document.body.textContent).toContain("You have selected 1/2 support scope items (1 remaining)");
  expect(button("Confirm acceptance")!.disabled).toBe(true);

  await act(async () => button("Go back to select scope")!.click());
  await tick();

  // 2/2 all OUTSIDE_SCOPE -> blocked
  await act(async () => outsideButtons[1]!.click());
  await act(async () => button("Accept supervision")!.click());
  await tick();
  expect(document.body.textContent).toContain("All 2 support scope items are marked “Outside scope”");
  expect(button("Confirm acceptance")!.disabled).toBe(true);
  expect(mocks.respond).not.toHaveBeenCalled();
});

it("navigates four invitation workspace tabs, displays consented team profiles with factual skills only, and prefills private clarification from Team CTA", async () => {
  mocks.actor = "mentor";
  const rich = structuredClone(item);
  rich.viewer = "RECIPIENT";
  rich.actions = { ...item.actions, accept: true, decline: true, cancel: false, clarify: true };
  rich.dossier!.expectations.supportAreas = ["RESEARCH_METHODOLOGY"];
  rich.dossier!.team = {
    teamMemberCount: 3,
    teamOverviewNote: "The team runs ablation studies and maintains the data pipeline.",
    representative: {
      _id: "owner",
      fullName: "Nguyen Minh Anh",
      profileUrl: "/academics/owner",
      institutionName: "FPT University",
      programName: "Software Engineering",
      academicYearLabel: "K18",
      headline: "NLP undergraduate researcher",
      researchInterests: ["RAG", "Clinical NLP"],
      skills: ["Python", "PyTorch"],
      expertiseAreas: ["Evaluation"],
      featuredWorks: [{ id: "w1", kind: "PAPER", title: "Grounded Vietnamese QA", year: 2026, provenance: "PUBLIC_WORK" }],
      publicLinks: [{ provider: "ORCID", label: "ORCID", profileUrl: "https://orcid.org/0000-0002-1825-0097", verified: true }],
      affiliationVerified: true,
      provenance: ["VERIFIED_AFFILIATION", "PUBLIC_WORK"],
    },
    sharedMembersCount: 1,
    sharedMembers: [
      {
        _id: "member-1",
        fullName: "Tran Gia Huy",
        profileUrl: "/academics/member-1",
        projectRole: "MEMBER",
        roleNote: "Data pipeline",
        institutionName: "FPT University",
        programName: "Artificial Intelligence",
        skills: ["PostgreSQL", "FastAPI"],
        researchInterests: ["Information Retrieval"],
        affiliationVerified: false,
        provenance: "SELF_DECLARED",
      },
    ],
    privacyRedactedCount: 1,
    sharedSkillSummary: ["Python", "PyTorch", "Evaluation", "PostgreSQL", "FastAPI"],
    sharedRoleSummary: [{ role: "OWNER", count: 1 }, { role: "MEMBER", count: 1 }],
  };
  mocks.detail.mockResolvedValue(rich);
  await mount();

  const tabs = [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  expect(tabs).toHaveLength(4);
  expect(tabs[0]!.getAttribute("aria-selected")).toBe("true");

  const overview = document.getElementById("miv-panel-overview")!;
  expect(overview.textContent).toContain("The team runs ablation studies and maintains the data pipeline.");
  const viewTeam = [...overview.querySelectorAll("button")].find(element => element.textContent === "View team profile")!;
  await act(async () => viewTeam.click());
  await tick();
  const teamPanel = document.getElementById("miv-panel-profile")!;
  expect(teamPanel.hidden).toBe(false);
  expect(teamPanel.textContent).toContain("Nguyen Minh Anh");
  expect(teamPanel.textContent).toContain("Tran Gia Huy");
  expect(teamPanel.textContent).toContain("Data pipeline");
  expect(teamPanel.textContent).toContain("Grounded Vietnamese QA");
  expect(teamPanel.querySelector('a[href="/academics/owner"]')).not.toBeNull();
  expect(teamPanel.querySelector('a[href="/academics/member-1"]')).not.toBeNull();
  expect(teamPanel.querySelector('[data-testid="unshared-members-notice"]')).toBeNull();

  // Click CTA "Ask team for more details" -> switches to Discussion tab with editable prefill
  const askBtn = [...teamPanel.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.includes("Ask team for more details"))!;
  await act(async () => askBtn.click());
  await tick();
  expect(tabs[2]!.getAttribute("aria-selected")).toBe("true");
  const textarea = document.querySelector<HTMLTextAreaElement>('[data-testid="clarification-textarea"]')!;
  expect(textarea.value).toContain("research objective");

  // Scope option can be toggled back off (unanswered != declined)
  const canSupportBtn = button("Can support")!;
  await act(async () => canSupportBtn.click());
  expect(canSupportBtn.getAttribute("aria-pressed")).toBe("true");
  await act(async () => canSupportBtn.click());
  expect(canSupportBtn.getAttribute("aria-pressed")).toBe("false");
});

it("displays Not provided when legacy brief contains only copied instruction text", async () => {
  mocks.actor = "mentor";
  const dirty = structuredClone(item);
  dirty.viewer = "RECIPIENT";
  dirty.actions = { ...item.actions, accept: true, decline: true, cancel: false, clarify: true };
  dirty.dossier!.project.abstract = "Mô tả ngắn ý tưởng của bạn. Chưa cần xác định khoảng trống hoặc phương pháp nghiên cứu.";
  mocks.detail.mockResolvedValue(dirty);
  await mount();
  expect(document.querySelector('[data-testid="invitation-summary-preview"]')?.textContent).toBe("Not provided");
  expect(document.body.textContent).toContain("Request details");
});

it("opens four workspace tabs without an inline conversation in the overview", async () => {
  await mount();
  expect([...document.querySelectorAll('[role="tab"]')].map(tab => tab.textContent)).toEqual(["Overview", "Team profile", "Conversation", "History"]);
  expect(document.querySelector<HTMLDivElement>("#miv-panel-conversation")!.hidden).toBe(true);
  expect(mocks.messagePage).not.toHaveBeenCalled();
  await act(async () => button("Conversation")!.click()); await tick();
  expect(document.querySelector<HTMLDivElement>("#miv-panel-conversation")!.hidden).toBe(false);
  expect(mocks.messagePage).toHaveBeenCalledWith("project", "request", undefined);
  expect(button("Withdraw")).toBeDefined();
});
it("supports a direct conversation link without treating totals as unread", async () => {
  await mount("conversation"); expect(document.querySelector('#miv-tab-conversation')?.getAttribute("aria-selected")).toBe("true");
  expect(document.querySelector('#miv-tab-conversation')?.textContent).toBe("Conversation");
});

it("shows conversation message count and an overview reply reminder when the counterpart sent the latest message", async () => {
  mocks.detail.mockResolvedValue({
    ...item,
    clarificationMessages: [
      {
        id: "msg-1",
        requestId: "request",
        authorId: "lecturer",
        authorName: "Dr. Lecturer",
        authorRole: "LECTURER",
        body: "Could you share your target dataset size before I accept?",
        createdAt: "2026-12-22T10:00:00.000Z",
      },
    ],
  });
  await mount();

  expect(document.querySelector('#miv-tab-conversation')?.textContent?.replace(/\s+/g, " ").trim()).toBe("Conversation (1)");
  const reminder = document.querySelector('[data-testid="miv-conversation-reminder"]')!;
  expect(reminder).not.toBeNull();
  expect(reminder.textContent).toContain("Dr. Lecturer");
  expect(reminder.textContent).toContain("Could you share your target dataset size");

  await act(async () => { button("View & reply")!.click(); });
  await tick();
  expect(document.querySelector('#miv-tab-conversation')?.getAttribute("aria-selected")).toBe("true");
});
