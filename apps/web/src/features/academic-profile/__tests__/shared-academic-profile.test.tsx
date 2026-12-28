// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AcademicProfile } from "@trend/shared-types";
import { AcademicProfileView } from "../components/academic-profile-view";
import { AcademicProfileInlineEditor } from "../components/academic-profile-inline-editor";
import { ResearchProjectCard } from "../components/research-project-card";
import { ProfilePage } from "@/pages/profile-overview";
import { PublicAcademicProfilePage } from "@/pages/academics/public-academic-profile";
import { ConfirmationDialog } from "@/components/confirmation-dialog";

const mocks = vi.hoisted(() => ({ save: vi.fn(), saveMentoring: vi.fn(), close: vi.fn(), options: vi.fn(), recognizedInstitution: undefined as { id: string; name: string; domain: string } | undefined }));
vi.mock("@/i18n", () => ({
  useI18n: () => ({
    t: (key: string, values?: Record<string, string | number>) => key.replace(/\{\{(\w+)\}\}/g, (token, name) => String(values?.[name] ?? token)),
    language: "en",
  }),
}));
vi.mock("../hooks/use-academic-profile", () => ({
  useAcademicAvatar: (url?: string) => url ?? null,
  useRemoveOrcidRecord: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateOrcidRecordVisibility: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useAcademicCover: () => null,
  useUpdateAcademicProfile: () => ({ mutateAsync: mocks.save, isPending: false }),
  useSetPublicHandle: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUploadAcademicCover: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useRemoveAcademicCover: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("../components/profile-avatar-dialog", () => ({ ProfileAvatarDialog: () => null }));
vi.mock("../components/student-affiliation-panel", () => ({ StudentAffiliationPanel: () => <p>Optional affiliation verification</p> }));
vi.mock("../components/position-verification-panel", () => ({
  PositionVerificationPanel: ({ open }: { open?: boolean }) => (
    <div>
      <p>Separate position verification</p>
      {open && <p>Position verification form open</p>}
    </div>
  ),
}));
vi.mock("../components/academic-identity-manager", () => ({
  AcademicIdentityManager: ({ profile }: { profile: AcademicProfile }) => (
    <div>
      {profile.academicIdentityLinks.map(link => (
        <p key={link.id}>{link.provider}</p>
      ))}
    </div>
  ),
}));
const defaultMentoringPref = {
  acceptingMentorships: true,
  canEnable: true,
  emailEnabled: true,
  locale: "en" as const,
  activeProjectCount: 0,
  maxActiveProjects: null,
  remainingSlots: null,
  externalGroupCount: null,
  supportTypes: [],
  preferredTopics: [],
  preferredRoles: [],
};
vi.mock("@/features/projects/components/mentoring-preferences", () => ({
  MentoringPreferencesPanel: () => <p>Synced mentoring preferences panel</p>,
  mentorshipError: () => "Could not complete this action. Please try again.",
  useMentoringPreferences: () => ({
    data: defaultMentoringPref,
    isLoading: false,
  }),
  useSaveMentoringPreferences: () => ({
    mutateAsync: mocks.saveMentoring,
    isPending: false,
  }),
}));
vi.mock("@/features/auth/api/auth.api", () => ({
  authApi: {
    academicOnboardingOptions: async () => ({
      recognizedInstitution: mocks.recognizedInstitution,
      institutions: [{ id: "11111111-1111-4111-8111-111111111111", name: "University of Melbourne" }],
      researchAreas: ["Education", "Software Engineering", "Artificial Intelligence"],
      programs: [],
    }),
  },
}));
vi.mock("../api/academic-profile.api", () => ({ academicProfileApi: { featuredWorkOptions: mocks.options } }));
vi.mock("@/features/auth", () => ({ useCurrentUser: () => ({ data: { user: { id: "student", primaryPosition: "STUDENT" } } }) }));
vi.mock("@/features/academic-profile", async () => ({
  AcademicProfileView: (await import("../components/academic-profile-view")).AcademicProfileView,
  useAcademicProfile: () => ({ data: profile() }),
  usePublicAcademicProfile: () => ({}),
  usePublicAcademicProfileByHandle: () => ({}),
}));

let root: Root;
let container: HTMLDivElement;
let client: QueryClient;

function profile(overrides: Partial<AcademicProfile> = {}): AcademicProfile {
  return {
    id: "profile",
    userId: "student",
    displayName: "Academic Student",
    points: 0,
    academicRole: "STUDENT",
    academicType: "student",
    primaryPosition: "STUDENT",
    positionCategory: "STUDENT",
    positionSource: "PREDEFINED",
    positionTitle: "Student",
    affiliation: {
      institutionName: "University of Melbourne",
      institutionId: "11111111-1111-4111-8111-111111111111",
      hostInstitution: false,
      programName: "Software Engineering",
      isCurrent: true,
      affiliationVerificationStatus: "NOT_SUBMITTED",
    },
    affiliationHistory: [],
    profileVisibility: "PUBLIC",
    discoverability: { allowCollaborationRequests: true, showInResearcherSearch: true },
    researchInterests: ["Automated Testing"],
    expertiseAreas: ["Software Engineering"],
    skills: [],
    researchMethods: [],
    researchKeywords: [],
    biography: "Researching reliable software.",
    academicIdentityLinks: [
      {
        id: "link",
        provider: "ORCID",
        verificationStatus: "UNVERIFIED",
        visibility: "PUBLIC",
        status: "SELF_DECLARED",
        connectionMethod: "MANUAL",
        createdAt: "2026-10-01",
        updatedAt: "2026-10-01",
      },
    ],
    externalIdentities: [],
    featuredWorks: [
      {
        kind: "PROJECT",
        source: "LUMIGAP",
        projectId: "project",
        canonical: true,
        title: "Research project contribution",
        href: "/projects/project",
      },
    ],
    portfolio: { projects: [], contributions: [] },
    supportAvailability: { enabled: false, types: [], preferredTopics: [] },
    reviewAvailability: { enabled: false, types: [], preferredTopics: [] },
    verificationStatus: "SELF_DECLARED",
    academicRoleVerificationStatus: "SELF_DECLARED",
    verification: { status: "SELF_DECLARED" },
    verificationEvidence: [],
    verificationRequests: [],
    profileHistory: [],
    privacy: { expertise: "PUBLIC", researchInterests: "PUBLIC", orcid: "PUBLIC" },
    createdAt: "2026-10-01",
    updatedAt: "2026-10-01",
    ...overrides,
  };
}

function RouteLocation() {
  const location = useLocation();
  return (
    <output data-testid="location">
      {location.pathname}
      {location.search}
    </output>
  );
}

async function render(element: React.ReactNode, initialEntry = "/profile") {
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[initialEntry]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          {element}
          <ConfirmationDialog />
          <RouteLocation />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 0));
  });
}

async function fill(element: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function click(text: string) {
  const button = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(
    item => item.textContent?.trim() === text,
  );
  expect(button, `Expected button "${text}"`).toBeDefined();
  await act(async () => button!.click());
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.clearAllMocks();
  mocks.recognizedInstitution = undefined;
  mocks.save.mockResolvedValue(profile());
  mocks.options.mockResolvedValue([
    { kind: "PROJECT", projectId: "project-2", source: "LUMIGAP", canonical: true, title: "Permitted project", visibility: "RESTRICTED" },
  ]);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  client.clear();
  container.remove();
  vi.unstubAllGlobals();
});

describe("shared academic profile presentation and editing", () => {
  it("uses an in-app popup to discard an editor draft and keeps edits on cancellation", async () => {
    await render(<AcademicProfileInlineEditor section="academic" profile={profile()} onClose={mocks.close} />);
    const input = [...container.querySelectorAll("label")].find(label => label.textContent?.includes("Program / Major"))!.querySelector<HTMLInputElement>("input")!;
    await fill(input, "Unsaved research program");
    await click("Cancel");
    let popup = document.querySelector('[role="alertdialog"]')!;
    expect(popup.textContent).toContain("Discard unsaved changes?");
    expect(mocks.close).not.toHaveBeenCalled();
    expect(document.activeElement?.textContent).toBe("Keep editing");
    await click("Keep editing");
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    expect(input.value).toBe("Unsaved research program");
    await click("Cancel");
    popup = document.querySelector('[role="alertdialog"]')!;
    await act(async () => [...popup.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent === "Discard changes")!.click());
    expect(mocks.close).toHaveBeenCalledTimes(1);
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("guards the parent editor's X button and lets Escape cancel only the discard popup", async () => {
    const own = profile();
    await render(<AcademicProfileView profile={own} editableProfile={own} editingSection="academic" onEdit={vi.fn()} onCloseEdit={mocks.close} />);
    await act(async () => { await vi.dynamicImportSettled(); });
    const editor = document.querySelector('[role="dialog"]')!;
    const input = [...editor.querySelectorAll("label")].find(label => label.textContent?.includes("Program / Major"))!.querySelector<HTMLInputElement>("input")!;
    await fill(input, "Preserve this program");
    const close = [...editor.querySelectorAll<HTMLButtonElement>("button")].find(b => b.querySelector('.sr-only')?.textContent === "Close")!;
    await act(async () => close.click());
    expect(document.querySelector('[role="alertdialog"]')).not.toBeNull();
    await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    expect(mocks.close).not.toHaveBeenCalled();
    expect(input.value).toBe("Preserve this program");
    await act(async () => close.click());
    await click("Discard changes");
    expect(mocks.close).toHaveBeenCalledTimes(1);
  });
  it("gives a student an email-scoped header tick without a default verification matrix", async () => {
    const student = profile({
      institutionalEmailVerification: { institutionId: "fpt", institutionName: "FPT University" },
      academicIdentityLinks: [{ id: "orcid", provider: "ORCID", identifier: "0000-0002-1825-0097", profileUrl: "https://orcid.org/0000-0002-1825-0097", connectionMethod: "OAUTH", status: "CONNECTED", verificationStatus: "PROVIDER_CONNECTED", visibility: "PRIVATE", createdAt: "2026-01-01", updatedAt: "2026-01-01" }],
    });
    await render(<AcademicProfileView profile={student} editableProfile={student} />, "/profile?tab=academic");
    const badge = container.querySelector<HTMLButtonElement>('header button[aria-label="academicIdentity.verification"]')!;
    expect(badge).not.toBeNull();
    expect(container.textContent).not.toContain("profileRedesign.academic.verificationMatrix");
    expect(container.querySelector("details[open]")).toBeNull();
    expect(container.textContent).toContain("identity.email.verified");
    await act(async () => badge.click());
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("academicIdentity.scope.email");
    expect(dialog.textContent).toContain("academicIdentity.emailDisclaimer");
    expect(dialog.textContent).not.toContain("academicIdentity.scope.position");
    expect(dialog.textContent).not.toContain("academicIdentity.scope.affiliation");
  });
  it("renders 4 main tabs, removes vanity counters, and shows normalized expertise without duplicates", async () => {
    await render(
      <AcademicProfileView
        profile={profile({
          academicRole: "LECTURER",
          positionTitle: "Lecturer",
          expertiseAreas: ["An ninh mạng", "Kỹ nghệ phần mềm", "Secure Coding", "Thiết kế thí nghiệm", "Research Methods"],
          researchInterests: ["An ninh mạng", "Kỹ nghệ phần mềm"],
          skills: ["Secure Coding", "Thiết kế thí nghiệm", "Research Methods"],
          researchKeywords: ["An ninh mạng", "Kỹ nghệ phần mềm"],
        })}
      />,
    );

    const tabs = Array.from(container.querySelectorAll("[role='tab']")).map(el => el.textContent?.trim());
    expect(tabs).toHaveLength(4);
    expect(container.querySelector("header")?.textContent).not.toContain("Scholarly IDs");
    expect(container.textContent).not.toMatch(/h-index|Citations|Reputation Score/);

    // Each expertise term appears ONCE in the research section (zero cross-section duplication!)
    const expertiseSection = Array.from(container.querySelectorAll("section")).find(s =>
      s.textContent?.includes("profileRedesign.expertiseTitle"),
    )!;
    expect((expertiseSection.textContent?.match(/An ninh mạng/g) ?? []).length).toBe(1);
    expect((expertiseSection.textContent?.match(/Secure Coding/g) ?? []).length).toBe(1);
    expect((expertiseSection.textContent?.match(/Thiết kế thí nghiệm/g) ?? []).length).toBe(1);
  });

  it("omits empty optional sections on another user's public profile", async () => {
    await render(
      <AcademicProfileView
        profile={profile({
          biography: "",
          expertiseAreas: [],
          researchInterests: [],
          featuredWorks: [],
          academicIdentityLinks: [],
        })}
      />,
    );
    expect(container.querySelectorAll("h2")).toHaveLength(0);
    expect(container.textContent).not.toContain("Add work");
  });

  it.each(["RESEARCHER", "LECTURER"] as const)("shows current position rather than student major for %s", async role => {
    await render(
      <AcademicProfileView
        profile={profile({
          academicRole: role,
          academicType: role === "LECTURER" ? "lecturer" : "researcher",
          positionTitle: role === "LECTURER" ? "Senior Lecturer" : "Research Engineer",
        })}
      />,
    );
    expect(container.querySelector("header")?.textContent).toContain(role === "LECTURER" ? "Senior Lecturer" : "Research Engineer");
    expect(container.querySelector("header")?.textContent).not.toContain("Software Engineering");
    if (role === "LECTURER") expect(container.querySelector('header button[aria-label="academicIdentity.verification"]')).toBeNull();
  });

  it.each([
    [false, "VERIFIED"],
    [true, "PENDING"],
    [true, "VERIFIED"],
  ] as const)("renders only the verified affiliation scope for host=%s and status=%s", async (host, status) => {
    await render(
      <AcademicProfileView
        profile={profile({
          affiliation: {
            institutionName: host ? "FPT University" : "Other university",
            hostInstitution: host,
            isCurrent: true,
            affiliationVerificationStatus: status,
          },
        })}
      />,
    );
    const badge = container.querySelector('header button[aria-label="academicIdentity.verification"]');
    expect(Boolean(badge)).toBe(status === "VERIFIED");
    if (badge) {
      await act(async () => { (badge as HTMLButtonElement).click(); });
      expect(document.querySelector('[role="dialog"]')?.textContent).toContain(host ? "FPT University" : "Other university");
      expect(document.querySelector('[role="dialog"]')?.textContent).not.toContain("academicIdentity.scope.position");
    }
  });

  it("displays Lecturer position verification separately from affiliation and marks Demo accounts clearly", async () => {
    await render(
      <AcademicProfileView
        profile={profile({
          displayName: "TS. Phạm Bảo Ngọc (Demo)",
          publicHandle: "demo.mentor.security",
          academicRole: "LECTURER",
          academicRoleVerificationStatus: "VERIFIED",
          verificationStatuses: {
            position: "VERIFIED",
            affiliation: "NOT_SUBMITTED",
            identity: "NOT_SUBMITTED",
            email: "NOT_SUBMITTED",
            orcid: "NOT_SUBMITTED",
          },
        })}
      />,
    );
    expect(container.textContent).toContain("profileRedesign.demoBadge");
    const badge = container.querySelector('header button[aria-label="academicIdentity.verification"]') as HTMLButtonElement;
    expect(badge).not.toBeNull();
    await act(async () => { badge.click(); });
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("academicIdentity.scope.position");
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("academicIdentity.demo");
  });

  it("preserves legacy deep links (?tab=affiliation, ?tab=identities) by mapping to Academic Profile tab", async () => {
    await render(
      <Routes>
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/academics/:userId" element={<PublicAcademicProfilePage />} />
      </Routes>,
      "/profile?tab=affiliation&from=directory",
    );
    expect(container.textContent).toContain("identity.profile.education");
    expect(container.textContent).toContain("ORCID");
    expect(container.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toBe("profileRedesign.tab.academic");
  });

  it("switches embedded profile tabs without changing the account settings URL", async () => {
    const own = profile();
    await render(<AcademicProfileView profile={own} editableProfile={own} embedded />, "/settings/profile?tab=academic");
    await click("profileRedesign.tab.academic");
    expect(container.textContent).toContain("ORCID");
    expect(container.querySelector('[data-testid="location"]')?.textContent).toBe("/settings/profile?tab=academic");
  });

  it("hides private settings and academic review availability for a self-declared Lecturer", async () => {
    await render(
      <AcademicProfileView
        profile={profile({
          academicRole: "LECTURER",
          reviewAvailability: { enabled: true, types: ["RESEARCH_PAPER"], preferredTopics: [] },
        })}
      />,
      "/u/lecturer?tab=collaboration",
    );
    expect(container.textContent).not.toContain("profileRedesign.collab.privacyCardTitle");
    expect(container.textContent).not.toContain("Verify your Lecturer status");
    expect(container.textContent).not.toContain("Open for assigned academic reviews");
    expect(container.querySelector('header a[href="/settings/verification/lecturer"]')).toBeNull();
  });

  it("shows the mentor application entry on an unverified Demo Lecturer's overview", async () => {
    const own = profile({ displayName: "TS. Phạm Bảo Ngọc (Demo)", academicRole: "LECTURER" });
    await render(<AcademicProfileView profile={own} editableProfile={own} />);
    const apply = container.querySelector('header a[href="/settings/verification/lecturer"]');
    expect(apply?.textContent).toContain("identity.mentor.apply");
    expect(container.querySelector('header a[href="/mentor-workspace"]')).toBeNull();
  });

  it.each([
    ["NOT_SUBMITTED", "Become a Mentor"],
    ["NEEDS_MORE_INFORMATION", "Supplement verification"],
    ["REJECTED", "Reapply for mentoring"],
  ] as const)("keeps overview calm and links to Lecturer verification from the Collaboration tab for %s", async (status, action) => {
    const own = profile({
      academicRole: "LECTURER",
      verificationStatuses: { position: status, affiliation: "VERIFIED", email: "VERIFIED", identity: "NOT_SUBMITTED", orcid: "NOT_SUBMITTED" },
    });
    await render(<AcademicProfileView profile={own} editableProfile={own} />, "/profile?tab=collaboration");
    expect(container.textContent).not.toContain("Verify your Lecturer status");
    const link = Array.from(container.querySelectorAll("a")).find(item => item.textContent?.trim() === action);
    expect(link?.getAttribute("href")).toBe("/settings/verification/lecturer");
  });

  it("shows separated Publications, Projects, and Contributions in Tab 3 (Portfolio)", async () => {
    const own = profile({
      portfolio: {
        projects: [
          {
            projectId: "proj-1",
            title: "Secure Static Analysis Study",
            role: "MENTOR",
            status: "ACTIVE",
            visibility: "PUBLIC",
            href: "/projects/proj-1",
          },
        ],
        contributions: [
          {
            id: "c-1",
            projectId: "proj-1",
            projectTitle: "Secure Static Analysis Study",
            title: "Methodology guidance",
            description: "Reviewed experimental protocol",
            roles: ["Methodology", "Supervision"],
            category: "EXECUTION_VALIDATION",
            workDate: "2026-10-15T00:00:00Z",
            visibility: "PUBLIC",
          },
        ],
      },
    });
    await render(<AcademicProfileView profile={own} editableProfile={own} />, "/profile?tab=portfolio");
    expect(container.textContent).toContain("Secure Static Analysis Study");
    expect(container.textContent).toContain("Mentor");
    expect(container.textContent).toContain("Methodology guidance");
  });

  it("lets a mentor pick support areas directly from Academic Profile expertise inside the Mentoring settings drawer", async () => {
    const own = profile({
      academicRole: "LECTURER",
      academicRoleVerificationStatus: "VERIFIED",
      verificationStatuses: { position: "VERIFIED", affiliation: "VERIFIED", email: "VERIFIED", identity: "NOT_SUBMITTED", orcid: "NOT_SUBMITTED" },
      expertiseAreas: ["An ninh mạng"],
      skills: ["Secure Coding"],
      researchMethods: ["Thiết kế thí nghiệm"],
      supportAvailability: { enabled: true, types: [], preferredTopics: [] },
    });
    await render(<AcademicProfileView profile={own} editableProfile={own} />, "/profile?tab=collaboration");
    expect(container.textContent).toContain("Mentoring settings");
    await click("Mentoring settings");
    const clickInDoc = async (label: string) => {
      const btn = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(b => b.textContent?.includes(label));
      expect(btn).toBeTruthy();
      await act(async () => btn!.click());
    };
    await clickInDoc("An ninh mạng");
    await clickInDoc("Secure Coding");
    await clickInDoc("Save settings");
    expect(mocks.saveMentoring).toHaveBeenCalledWith(
      expect.objectContaining({
        preferredTopics: ["An ninh mạng", "Secure Coding"],
      }),
    );
  });

  it("prefills an empty profile institution from recognition while allowing correction", async () => {
    mocks.recognizedInstitution = { id: "11111111-1111-4111-8111-111111111111", name: "University of Melbourne", domain: "unimelb.edu.au" };
    const own = profile({ affiliation: { ...profile().affiliation, institutionId: undefined, institutionName: "" } });
    await render(<AcademicProfileInlineEditor section="academic" profile={own} onClose={mocks.close} />);
    const input = () => [...container.querySelectorAll("label")].find(label => label.textContent?.includes("Institution / organization"))!.querySelector<HTMLInputElement>("input")!;
    await vi.waitFor(() => expect(input().value).toBe("University of Melbourne"));
    await fill(input(), "My corrected institute");
    await click("Save changes");
    expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ affiliation: expect.objectContaining({ institutionName: "My corrected institute" }) }));
  });
  it("keeps the chosen institution when the profile editor receives a different recognized institution", async () => {
    mocks.recognizedInstitution = { id: "22222222-2222-4222-8222-222222222222", name: "Recognized university", domain: "recognized.edu" };
    await render(<AcademicProfileInlineEditor section="academic" profile={profile()} onClose={mocks.close} />);
    const input = [...container.querySelectorAll("label")].find(label => label.textContent?.includes("Institution / organization"))!.querySelector<HTMLInputElement>("input")!;
    expect(input.value).toBe("University of Melbourne");
    await fill(input, "");
    expect(input.value).toBe("");
  });
  it("edits Student program without a Current Position input", async () => {
    await render(<AcademicProfileInlineEditor section="academic" profile={profile()} onClose={mocks.close} />);
    const label = Array.from(container.querySelectorAll("label")).find(item => item.textContent?.includes("Program / Major"))!;
    expect(label.querySelector<HTMLInputElement>("input")?.value).toBe("Software Engineering");
    expect(container.textContent).not.toContain("Current Position");
    await fill(label.querySelector("input")!, "Computer Science");
    await click("Save changes");
    expect(mocks.save).toHaveBeenCalledWith(
      expect.objectContaining({ academicRole: "STUDENT", affiliation: expect.objectContaining({ programName: "Computer Science" }) }),
    );
    expect(mocks.save.mock.calls[0]![0]).not.toHaveProperty("positionTitle");
  });

  it("uses normalized 3-group tag inputs and auto-derives keywords without CSV inputs", async () => {
    await render(<AcademicProfileInlineEditor section="research" profile={profile()} onClose={mocks.close} />);
    await click("Education");
    await click("Save changes");
    expect(mocks.save).toHaveBeenCalledWith(
      expect.objectContaining({
        expertiseAreas: ["Software Engineering", "Automated Testing", "Education"],
        researchInterests: ["Software Engineering", "Automated Testing", "Education"],
        researchKeywords: ["Software Engineering", "Automated Testing", "Education"],
      }),
    );
    expect(container.textContent).not.toContain("Separate topics with commas.");
  });

  it("selects accessible project references without manually entering database IDs", async () => {
    await render(<AcademicProfileInlineEditor section="works" profile={profile({ featuredWorks: [] })} onClose={mocks.close} />);
    const option = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(item =>
      item.textContent?.startsWith("Permitted project"),
    )!;
    await act(async () => option.click());
    await click("Save changes");
    expect(mocks.save).toHaveBeenCalledWith({
      featuredWorks: [{ kind: "PROJECT", projectId: "project-2", source: "LUMIGAP" }],
    });
  });

  it("distinguishes project visibility from sharing consent on a private profile", async () => {
    const own = profile({
      profileVisibility: "PRIVATE",
      portfolio: {
        projects: [
          { projectId: "one", title: "Planning study", role: "OWNER", status: "PLANNING", visibility: "PRIVATE" },
          {
            projectId: "two", title: "Shared study", role: "MEMBER", status: "ACTIVE", visibility: "PUBLIC_SUMMARY",
            workspaceResults: { publications: 1, outputs: 3 }, personalContributionCount: 2,
            canShareParticipation: true, sharingParticipation: true, href: "/projects/two",
          },
        ],
        contributions: [],
      },
    });
    await render(<AcademicProfileView profile={own} editableProfile={own} />, "/profile?tab=portfolio");
    const filters = container.querySelectorAll<HTMLButtonElement>('[aria-label="Filter projects by visibility"] button');
    expect(filters).toHaveLength(3);
    await act(async () => filters[1]!.click());
    expect(filters[1]?.getAttribute("aria-pressed")).toBe("true");
    expect(container.textContent).not.toContain("Planning study");
    expect(container.textContent).toContain("Sharing enabled · Private profile");
    expect(container.querySelector('a[href="/projects/two?tab=outcomes"]')?.textContent).toContain("3 Outputs");
    expect(container.textContent).toContain("2 confirmed records");
    const settings = container.querySelector("article details");
    expect(settings?.hasAttribute("open")).toBe(false);
    await act(async () => settings!.querySelector("summary")!.click());
    expect(settings?.querySelector("button")?.textContent).toBe("Revoke profile sharing");
    await act(async () => filters[2]!.click());
    expect(container.textContent).toContain("Planning study");
    expect(container.querySelector("article details")).toBeNull();
    expect(container.textContent).not.toContain("Shared study");
  });

  it("keeps owner controls out of the visitor view and links to public results", async () => {
    await render(<ResearchProjectCard owner={false} project={{
      projectId: "public", title: "Public research", role: "MENTOR", status: "COMPLETED", visibility: "PUBLIC",
      publicProjectHref: "/projects/public?preview=public", projectOutputCount: 1, canShareParticipation: true,
    }} />);
    expect(container.querySelector('a[href="/projects/public?preview=public#research-outputs"]')).toBeTruthy();
    expect(container.querySelector("details, button, a[href*='contributionProjectId']")).toBeNull();
    expect(container.textContent).toContain("Public project results");
  });

  it("shows the owner how many results visitors can see alongside internal results", async () => {
    await render(<ResearchProjectCard owner project={{
      projectId: "public", title: "Public research", role: "OWNER", status: "PLANNING", visibility: "PUBLIC",
      href: "/projects/public", publicProjectHref: "/projects/public?preview=public",
      workspaceResults: { publications: 0, outputs: 1 }, projectPublicationCount: 0, projectOutputCount: 0,
      projectResultsPreview: { publications: [], outputs: ["Final report"] },
    }} />);
    expect(container.textContent).toContain("Final report");
    expect(container.textContent).toContain("Visitors see 0 publications · 0 outputs");
    expect(container.querySelector('a[href="/projects/public?preview=public"]')?.textContent).toBe("View as visitor");
  });

  it("renders clickable profile links for project members and mentors while keeping private profiles unlinked", async () => {
    await render(
      <ResearchProjectCard
        owner
        profileVisibility="PUBLIC"
        project={{
          projectId: "project-1",
          title: "Federated Learning Study",
          role: "OWNER",
          status: "ACTIVE",
          visibility: "PRIVATE",
          href: "/projects/project-1",
          canManageProjectVisibility: true,
          canShareParticipation: true,
          members: [
            { name: "Thanh Dinh", href: "/u/thanh-dinh", role: "OWNER" },
            { name: "Minh Anh", href: "/academics/member-2", role: "MEMBER" },
            { name: "Private Teammate", role: "MEMBER" },
          ],
          mentors: [
            { name: "Dr. Lan", href: "/u/dr-lan" },
          ],
        }}
      />,
    );
    expect(container.querySelector('a[href="/u/thanh-dinh"]')?.textContent).toBe("Thanh Dinh");
    expect(container.querySelector('a[href="/academics/member-2"]')?.textContent).toBe("Minh Anh");
    expect(container.querySelector('a[href="/u/dr-lan"]')?.textContent).toBe("Dr. Lan");
    expect(container.textContent).toContain("Private Teammate");
    expect([...container.querySelectorAll("a")].some(link => link.textContent === "Private Teammate")).toBe(false);
    expect(container.textContent).not.toContain("Sharing settings");
    expect(container.textContent).not.toContain("Project privacy");
    expect(container.querySelector('a[href*="section=privacy"]')).toBeNull();
  });
});
