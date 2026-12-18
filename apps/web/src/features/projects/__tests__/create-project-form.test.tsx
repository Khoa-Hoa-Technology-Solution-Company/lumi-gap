// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { CreateProjectForm, suggestResearchField } from "../components/create-project-form";

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  inviteMember: vi.fn(),
  searchMentors: vi.fn(),
  requestMentor: vi.fn(),
  toastSuccess: vi.fn(),
  toastWarning: vi.fn(),
  close: vi.fn(),
  busy: vi.fn(),
  catalog: vi.fn(),
}));
vi.mock("@/i18n", () => ({ useI18n: () => ({ language: "en", t: (key: string) => key }) }));
vi.mock("@/services/api-client", () => ({ api: { get: (...args: unknown[]) => mocks.catalog(...args) } }));
vi.mock("@/stores/auth-store", () => ({ useAuthStore: (select: (state: { user: { id: string; email: string } }) => unknown) => select({ user: { id: "creator", email: "owner@example.com" } }) }));
vi.mock("../hooks/use-projects", () => ({ useCreateProject: () => ({ mutateAsync: mocks.create, isPending: false }) }));
vi.mock("../api/projects.api", () => ({ projectsApi: { inviteMember: mocks.inviteMember } }));
vi.mock("../api/academic-support.api", () => ({
  academicSupportApi: {
    searchMentors: mocks.searchMentors,
    request: mocks.requestMentor,
  },
}));
vi.mock("@/features/auth/api/auth.api", () => ({ authApi: { academicOnboardingOptions: async () => ({ researchAreas: ["Education", "Medicine", "Biology", "Economics"] }) } }));
vi.mock("sonner", () => ({ toast: { success: mocks.toastSuccess, warning: mocks.toastWarning } }));
let root: Root, container: HTMLDivElement, client: QueryClient;
const draftKey = "lumigap.project-create.v1.creator";
function Location() { const location = useLocation(); return <output>{location.pathname}{location.search}</output>; }
async function render(props: Partial<Parameters<typeof CreateProjectForm>[0]> = {}) {
  await act(async () => root.render(<QueryClientProvider client={client}><MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><Dialog open><DialogContent><CreateProjectForm onClose={mocks.close} onBusyChange={mocks.busy} {...props} /></DialogContent></Dialog><Location /></MemoryRouter></QueryClientProvider>));
}
async function fill(selector: string, value: string) {
  const input = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!;
  const proto = input.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => { Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });
}
async function selectField(value = "Software Engineering") {
  const select = document.querySelector<HTMLSelectElement>("#project-create-field")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(select, value);
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
async function fillStep1(
  title = "An initial idea",
  description = "Explore security vulnerabilities using LLMs",
  keywords = "LLM, Vulnerability Detection, Security",
  field = "Software Engineering",
) {
  await fill("#project-create-title", title);
  await selectField(field);
  await fill("#project-create-description", description);
  await fill("#project-create-keywords", keywords);
}
const submit = () => document.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); vi.resetAllMocks(); sessionStorage.clear();
  mocks.searchMentors.mockResolvedValue({ items: [], meta: { page: 1, pageSize: 5, total: 0, totalPages: 1 } });
  mocks.catalog.mockResolvedValue({ data: { data: [] } });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); client.clear(); container.remove(); vi.unstubAllGlobals(); });

async function createWithTeammate() {
  mocks.create.mockResolvedValue({ _id: "invitation-project" });
  await render(); await fillStep1();
  await act(async () => { submit(); });
  await act(async () => document.querySelector<HTMLInputElement>('input[name="teamMode"][value="TEAM"]')!.click());
  await fill("#project-wizard-invite-email", "teammate@example.com");
  await act(async () => [...document.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.includes("Add teammate"))!.click());
  await act(async () => { submit(); });
}

it("acknowledges an existing pending invitation on creation retry without a false delivery warning", async () => {
  mocks.inviteMember.mockRejectedValue({ response: { status: 409, data: { error: { code: "PROJECT_INVITATION_ALREADY_PENDING" } } } });
  await createWithTeammate();
  expect(mocks.toastWarning).not.toHaveBeenCalled();
  expect(mocks.toastSuccess).toHaveBeenCalled();
  expect(mocks.inviteMember).toHaveBeenCalledTimes(1);
});

it("keeps other conflicts actionable and identifies which recipient failed", async () => {
  mocks.inviteMember.mockRejectedValue({ response: { status: 409, data: { error: { code: "CONFLICT", message: "The selected account is unavailable" } } } });
  await createWithTeammate();
  expect(mocks.toastWarning).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ description: "teammate@example.com: The selected account is unavailable" }));
  expect(mocks.create).toHaveBeenCalledTimes(1);
});

it("validates step 1 fields without defaulting to Artificial Intelligence, keeps keywords separate from researchAreas, and creates project", async () => {
  mocks.create.mockResolvedValue({ _id: "created" }); await render();
  expect(document.body.textContent).toContain("Step 1/2");
  expect(document.querySelector<HTMLSelectElement>("#project-create-field")?.value).toBe("");
  expect(document.querySelector('input[name="visibility"]')).toBeNull();
  expect(document.body.textContent).not.toContain("Public summary");
  await act(async () => { submit(); });
  expect(mocks.create).not.toHaveBeenCalled();
  expect(document.querySelector("#project-title-error")?.textContent).toBe("Enter a project title.");
  expect(document.querySelector("#project-field-error")?.textContent).toBe("Select a primary research area.");
  expect(document.querySelector("#project-description-error")?.textContent).toBe("Enter your initial research idea.");
  expect(document.querySelector("#project-keywords-error")?.textContent).toBeUndefined();

  await fillStep1();
  await act(async () => { submit(); });
  expect(mocks.create).not.toHaveBeenCalled();
  expect(document.body.textContent).toContain("Step 2/2");
  expect(document.body.textContent).toContain("Configuration summary");

  await act(async () => { submit(); });
  expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({
    title: "An initial idea",
    description: "Explore security vulnerabilities using LLMs",
    researchField: "Software Engineering",
    researchAreas: ["Software Engineering"],
    keywords: ["LLM", "Vulnerability Detection", "Security"],
    visibility: "PRIVATE",
    researchApproach: "EXPLORATORY",
  }));
  expect(container.querySelector("output")?.textContent).toBe("/projects/created?tab=papers&welcome=1");
  expect(sessionStorage.getItem(draftKey)).toBeNull();
});

it("handles multiline keyword paste cleanly without merging words or polluting researchAreas", async () => {
  mocks.create.mockResolvedValue({ _id: "pasted" }); await render();
  await fill("#project-create-title", "LumiGap 2");
  await selectField("Software Engineering");
  await fill("#project-create-description", "Research literature synthesis with LLMs");
  const kwInput = document.querySelector<HTMLInputElement>("#project-create-keywords")!;
  await act(async () => {
    const pasteEvent = new Event("paste", { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(pasteEvent, "clipboardData", {
      value: { getData: () => "LLM\nLiterature Review\nResearch Gap" },
    });
    kwInput.dispatchEvent(pasteEvent);
  });
  await act(async () => { submit(); });
  await act(async () => { submit(); });
  expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({
    researchField: "Software Engineering",
    researchAreas: ["Software Engineering"],
    keywords: ["LLM", "Literature Review", "Research Gap"],
  }));
});

it("locks repeated clicks while the creation response is pending", async () => {
  let finish!: (value: { _id: string }) => void;
  mocks.create.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  await render(); await fillStep1("One project");
  await act(async () => { submit(); });
  await act(async () => { submit(); submit(); });
  expect(mocks.create).toHaveBeenCalledTimes(1);
  expect(mocks.busy).toHaveBeenLastCalledWith(true);
  await act(async () => finish({ _id: "one" }));
  expect(mocks.busy).toHaveBeenLastCalledWith(false);
});

it.each([false, true])("restores an older public draft as private (submitted: %s)", async submitted => {
  const idempotencyKey = crypto.randomUUID();
  sessionStorage.setItem(draftKey, JSON.stringify({ title: "Saved idea", description: "Saved objective", visibility: "PUBLIC", researchAreas: ["Education"], researchApproach: "UNDECIDED", idempotencyKey, submitted }));
  mocks.create.mockResolvedValue({ _id: "private-project" });
  await render();
  expect(document.querySelector<HTMLInputElement>("#project-create-title")?.value).toBe("Saved idea");
  await fill("#project-create-keywords", "Evidence synthesis");
  await act(async () => { submit(); });
  await act(async () => { submit(); });
  expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ title: "Saved idea", description: "Saved objective", researchField: "Education", researchAreas: ["Education"], visibility: "PRIVATE", idempotencyKey }));
});

it("recovers the same request after a lost response and a form remount", async () => {
  mocks.create.mockRejectedValueOnce(new Error("Connection lost")).mockResolvedValueOnce({ _id: "recovered" });
  await render(); await fillStep1("Retained idea");
  await act(async () => { submit(); });
  await act(async () => { submit(); });
  const original = mocks.create.mock.calls[0]![0];
  await act(async () => root.unmount()); root = createRoot(container); await render();
  expect(document.body.textContent).toContain("Step 2/2");
  expect(document.querySelector<HTMLFieldSetElement>("form > fieldset")?.disabled).toBe(true);
  await act(async () => { submit(); });
  expect(mocks.create.mock.calls[1]![0]).toEqual(original);
  expect(container.querySelector("output")?.textContent).toContain("/projects/recovered?");
});

it("blocks self-invite and duplicates, preserves step 1 on back, keeps project if invites fail, and prepares the shared lecturer invitation form", async () => {
  mocks.create.mockResolvedValue({ _id: "team-proj", title: "Team study" });
  mocks.inviteMember.mockRejectedValueOnce(new Error("Delivery error")).mockResolvedValueOnce(undefined);
  mocks.searchMentors.mockResolvedValue({
    items: [{
      _id: "mentor-1",
      fullName: "Dr. Nguyen",
      institutionName: "FPT University",
      positionTitle: "Lecturer",
      academicRole: "LECTURER",
      verifiedLecturer: true,
      acceptingMentorships: true,
      expertiseAreas: ["Artificial Intelligence"],
      researchInterests: [],
      matchedTerms: ["Artificial Intelligence"],
      sameInstitution: true,
    }],
    meta: { page: 1, pageSize: 5, total: 1, totalPages: 1 },
  });
  mocks.requestMentor.mockResolvedValue({ id: "req-1", status: "PENDING" });

  await render();
  await fillStep1("Team study");
  await act(async () => { submit(); });

  // Verify summary displays Step 1 title & field before finishing, and Back retains data.
  expect(document.body.textContent).toContain("Team study");
  expect(document.body.textContent).toContain("Software Engineering");
  const backButton = [...document.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent === "Back")!;
  await act(async () => { backButton.click(); });
  expect(document.querySelector<HTMLInputElement>("#project-create-title")?.value).toBe("Team study");
  expect(document.body.textContent).toContain("LLM");
  expect(document.body.textContent).toContain("Vulnerability Detection");
  expect(document.body.textContent).toContain("Security");
  await act(async () => { submit(); });

  // Team mode: block self-invite, accept valid teammate, block duplicate, notice consent requirement.
  const teamRadio = document.querySelector<HTMLInputElement>('input[name="teamMode"][value="TEAM"]')!;
  await act(async () => { teamRadio.click(); });
  expect(document.body.textContent).toContain("Invited teammates join as Members only after accepting their invitation.");

  const addButton = () => [...document.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.includes("Add teammate"))!;
  await fill("#project-wizard-invite-email", "owner@example.com");
  await act(async () => { addButton().click(); });
  expect(document.body.textContent).toContain("You cannot invite yourself to a project.");

  await fill("#project-wizard-invite-email", "teammate@example.com");
  await act(async () => { addButton().click(); });
  await fill("#project-wizard-invite-email", "teammate@example.com");
  await act(async () => { addButton().click(); });
  expect(document.body.textContent).toContain("This email has already been added.");

  await fill("#project-wizard-invite-email", "second@example.com");
  await act(async () => { addButton().click(); });
  expect(document.body.textContent).toContain("1 Owner + {{count}} invitations");

  // Find supervisor & select verified lecturer
  const mentorRadio = document.querySelector<HTMLInputElement>('input[name="mentorMode"][value="FIND"]')!;
  await act(async () => { mentorRadio.click(); });
  await act(async () => { await new Promise(r => setTimeout(r, 10)); });
  expect(document.body.textContent).toContain("Dr. Nguyen");
  const selectMentor = [...document.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent === "Select")!;
  await act(async () => { selectMentor.click(); });
  expect(document.body.textContent).toContain("Dr. Nguyen (Selected)");

  await act(async () => { submit(); });
  expect(mocks.inviteMember).toHaveBeenCalledWith("team-proj", { email: "teammate@example.com" });
  expect(mocks.inviteMember).toHaveBeenCalledWith("team-proj", { email: "second@example.com" });
  expect(mocks.requestMentor).not.toHaveBeenCalled();
  expect(JSON.parse(sessionStorage.getItem("lumigap-supervisor-invite:creator:team-proj:mentor-1")!)).toMatchObject({ summary: "Explore security vulnerabilities using LLMs", support: [], reason: "" });
  expect(mocks.toastWarning).toHaveBeenCalled();
  expect(mocks.toastSuccess).toHaveBeenCalled();
  expect(container.querySelector("output")?.textContent).toBe("/projects/team-proj?tab=support&inviteMentor=mentor-1");
});

it("navigates to academic support when choosing supervisor setup without selecting a lecturer in step 2", async () => {
  mocks.create.mockResolvedValue({ _id: "support-proj", title: "Mentor later" });
  await render();
  await fillStep1("Mentor later");
  await act(async () => { submit(); });
  const mentorRadio = document.querySelector<HTMLInputElement>('input[name="mentorMode"][value="FIND"]')!;
  await act(async () => { mentorRadio.click(); });
  await act(async () => { submit(); });
  expect(container.querySelector("output")?.textContent).toBe("/projects/support-proj?tab=support");
});

it("discards malformed stored input and does not forward unknown stored properties", async () => {
  sessionStorage.setItem(draftKey, JSON.stringify({ step: 1, title: "Invalid storage", idempotencyKey: crypto.randomUUID(), visibility: "PUBLIC", researchApproach: {}, ownerId: "forged" }));
  await render();
  expect(document.querySelector<HTMLInputElement>("#project-create-title")?.value).toBe("");
  expect(document.querySelector('input[name="visibility"]')).toBeNull();
});

it("reuses the creation wizard for an idea without overwriting the ordinary project draft or sending invitations", async () => {
  sessionStorage.setItem(draftKey, JSON.stringify({ title: "Existing ordinary draft", description: "Keep this draft", researchAreas: [], idempotencyKey: crypto.randomUUID() }));
  const onCreated = vi.fn(); mocks.create.mockResolvedValue({ _id: "created" });
  await render({ initialIdea: { id: "source-gap", title: "A bounded opportunity", description: "An idea still needing evidence review" }, onCreated });
  expect(document.querySelector<HTMLInputElement>("#project-create-title")?.value).toBe("A bounded opportunity");
  expect(document.querySelector<HTMLTextAreaElement>("#project-create-description")?.value).toContain("needing evidence review");
  await fillStep1("A bounded opportunity", "An idea still needing evidence review", "Coastal Evidence", "Education");
  await act(async () => { submit(); }); await act(async () => { submit(); });
  expect(onCreated).toHaveBeenCalledWith({ _id: "created" });
  expect(mocks.inviteMember).not.toHaveBeenCalled(); expect(mocks.requestMentor).not.toHaveBeenCalled();
  expect(sessionStorage.getItem(draftKey)).toContain("Existing ordinary draft");
});

it("restores canonical IDs from a draft without merging them into research areas or free-text keywords", async () => {
  await render(); await fillStep1();
  const saved = JSON.parse(sessionStorage.getItem(draftKey)!);
  const classification = { nodeIds: ["00000000-0000-4000-8000-000000000001"], keywordIds: ["00000000-0000-4000-8000-000000000002"], skillIds: [] };
  await act(async () => root.unmount()); root = createRoot(container);
  sessionStorage.setItem(draftKey, JSON.stringify({ ...saved, researchClassification: classification }));
  mocks.create.mockResolvedValue({ _id: "restored-classification" });
  await render(); await act(async () => { submit(); }); await act(async () => { submit(); });
  expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ researchAreas: ["Software Engineering"], keywords: ["LLM", "Vulnerability Detection", "Security"], researchClassification: classification }));
});

it("keeps excess legacy draft areas until the user explicitly removes them", async () => {
  sessionStorage.setItem(draftKey, JSON.stringify({ title: "Legacy draft", description: "Existing research idea", researchAreas: ["Education", "Medicine", "Biology", "Economics"], idempotencyKey: crypto.randomUUID() }));
  await render(); await act(async () => { submit(); });
  expect(document.querySelector<HTMLInputElement>("#project-create-title")?.value).toBe("Legacy draft");
  expect(mocks.create).not.toHaveBeenCalled();
  expect(document.querySelector('[aria-label="Remove Economics"]')).not.toBeNull();
  expect(document.body.textContent).toContain("Select one primary research area");
  await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Remove Economics"]')!.click());
  mocks.create.mockResolvedValue({ _id: "reduced-draft" });
  await act(async () => { submit(); }); await act(async () => { submit(); });
  expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ researchAreas: ["Education", "Medicine", "Biology"] }));
});

it.each(["Mô tả ngắn ý tưởng của bạn. Chưa cần xác định khoảng trống hoặc phương pháp nghiên cứu.", "Briefly describe your idea. You do not need to identify a research gap or methodology yet."])("does not submit form instructions as a project description: %s", async description => {
  await render(); await fillStep1("Water quality research", description);
  await act(async () => { submit(); });
  expect(document.getElementById("project-description-error")?.textContent).toBe("Enter your initial research idea.");
  expect(mocks.create).not.toHaveBeenCalled();
});

describe("suggestResearchField", () => {
  it("starts an idea's project in the field its wording points to, falling back to Computer Science", () => {
    expect(suggestResearchField("Security vulnerabilities in federated LLM protocols")).toBe("Cybersecurity");
    expect(suggestResearchField("Federated learning for clinical LLM alignment")).toBe("Artificial Intelligence");
    expect(suggestResearchField("Học máy cho dữ liệu y tế")).toBe("Artificial Intelligence");
    expect(suggestResearchField("He said the protocol was slow")).toBe("Computer Science");
  });
});
