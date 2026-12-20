/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AcademicProfile, PublicAcademicProfile } from "@trend/shared-types";

const mocks = vi.hoisted(() => ({
  currentUserId: "user-1" as string | undefined,
  ownProfile: null as AcademicProfile | null,
  publicProfile: null as PublicAcademicProfile | null,
  viewPaths: [] as string[],
}));

vi.mock("@/i18n", () => ({
  useI18n: () => ({ t: (key: string) => key, language: "en" }),
}));

vi.mock("@/features/auth", () => ({
  useCurrentUser: () => ({
    data: mocks.currentUserId
      ? { user: { id: mocks.currentUserId, fullName: "Thanh Dinh", primaryPosition: "STUDENT", onboarding: { completed: true } } }
      : undefined,
    isLoading: false,
  }),
}));

vi.mock("@/features/academic-profile", () => ({
  useAcademicProfile: (enabled = true) => ({
    data: enabled ? mocks.ownProfile : undefined,
    isLoading: false,
    isFetching: false,
    error: null,
    refetch: vi.fn(),
  }),
  usePublicAcademicProfile: (userId: string) => ({
    data: userId && mocks.publicProfile?.userId === userId ? mocks.publicProfile : undefined,
    isLoading: false,
    error: null,
  }),
  usePublicAcademicProfileByHandle: (handle: string) => ({
    data: handle && mocks.publicProfile?.publicHandle === handle ? mocks.publicProfile : undefined,
    isLoading: false,
    error: null,
  }),
  AcademicProfileView: ({
    profile,
    editableProfile,
    editingSection,
  }: {
    profile: PublicAcademicProfile | AcademicProfile;
    editableProfile?: AcademicProfile;
    editingSection?: string | null;
  }) => {
    const location = useLocation();
    mocks.viewPaths.push(location.pathname);
    return (
      <div data-testid="profile-view" data-owner={editableProfile ? "true" : "false"} data-user-id={profile.userId} data-edit={editingSection}>
        <span>{profile.displayName}</span>
        <span data-testid="tab-param">{new URLSearchParams(location.search).get("tab") ?? "overview"}</span>
      </div>
    );
  },
}));

import { ProfilePage } from "@/pages/profile-overview";
import { PublicAcademicProfilePage } from "@/pages/academics/public-academic-profile";

function makeProfile(overrides: Partial<AcademicProfile> = {}): AcademicProfile {
  return {
    id: "ap-1",
    userId: "user-1",
    publicHandle: "thanh-dinh",
    displayName: "Thanh Dinh",
    profileVisibility: "PUBLIC",
    academicRole: "STUDENT",
    academicType: "student",
    verificationStatus: "SELF_DECLARED",
    affiliation: { institutionName: "FPT University" },
    expertiseAreas: [],
    externalIdentities: [],
    academicIdentityLinks: [],
    featuredWorks: [],
    discoverability: { allowCollaborationRequests: true },
    supportAvailability: { enabled: false, types: [], preferredTopics: [] },
    reviewAvailability: { enabled: false, types: [], preferredTopics: [] },
    ...overrides,
  } as AcademicProfile;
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

describe("Canonical shareable profile URLs", () => {
  let container: HTMLDivElement;
  let root: Root;
  let client: QueryClient;

  async function renderApp(initialEntry: string) {
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter
            initialEntries={[initialEntry]}
            future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
          >
            <Routes>
              <Route path="/profile" element={<ProfilePage />} />
              <Route path="/u/:handle" element={<PublicAcademicProfilePage />} />
              <Route path="/academics/:userId" element={<PublicAcademicProfilePage />} />
            </Routes>
            <RouteLocation />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 0));
    });
  }

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    mocks.currentUserId = "user-1";
    mocks.viewPaths = [];
    const base = makeProfile();
    mocks.ownProfile = base;
    mocks.publicProfile = base;
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    client.clear();
    container.remove();
    vi.unstubAllGlobals();
  });

  it("canonicalizes /profile?tab=portfolio to /u/:handle?tab=portfolio while keeping owner edit mode", async () => {
    await renderApp("/profile?tab=portfolio");
    expect(container.querySelector('[data-testid="location"]')?.textContent).toBe("/u/thanh-dinh?tab=portfolio");
    const view = container.querySelector('[data-testid="profile-view"]');
    expect(view?.getAttribute("data-owner")).toBe("true");
    expect(view?.getAttribute("data-user-id")).toBe("user-1");
    expect(container.querySelector('[data-testid="tab-param"]')?.textContent).toBe("portfolio");
  });

  it("falls back to /academics/:userId?tab=portfolio when the user has not set a publicHandle", async () => {
    const noHandle = makeProfile({ publicHandle: undefined });
    mocks.ownProfile = noHandle;
    mocks.publicProfile = noHandle;

    await renderApp("/profile?tab=portfolio");
    expect(container.querySelector('[data-testid="location"]')?.textContent).toBe("/academics/user-1?tab=portfolio");
    expect(container.querySelector('[data-testid="profile-view"]')?.getAttribute("data-owner")).toBe("true");
  });

  it.each(["/profile", "/academics/user-1"])("skips the intermediate editor at %s and preserves the research edit section", async path => {
    await renderApp(`${path}?edit=research`);
    expect(container.querySelector('[data-testid="location"]')?.textContent).toBe("/u/thanh-dinh?edit=research");
    expect(container.querySelector('[data-testid="profile-view"]')?.getAttribute("data-edit")).toBe("research");
    expect(mocks.viewPaths).not.toContain(path);
  });

  it("shows the sender's read-only profile on the portfolio tab when another user opens the shared link", async () => {
    mocks.currentUserId = "other-user-2";

    await renderApp("/u/thanh-dinh?tab=portfolio");
    expect(container.querySelector('[data-testid="location"]')?.textContent).toBe("/u/thanh-dinh?tab=portfolio");
    const view = container.querySelector('[data-testid="profile-view"]');
    expect(view?.getAttribute("data-owner")).toBe("false");
    expect(view?.getAttribute("data-user-id")).toBe("user-1");
    expect(container.querySelector('[data-testid="tab-param"]')?.textContent).toBe("portfolio");
  });

  it("keeps public preview read-only for the owner and links back to the canonical URL without preview=public", async () => {
    mocks.publicProfile = { ...makeProfile(), ownerPublicPreview: true };

    await renderApp("/u/thanh-dinh?preview=public&tab=portfolio");
    const view = container.querySelector('[data-testid="profile-view"]');
    expect(view?.getAttribute("data-owner")).toBe("false");
    const backLink = container.querySelector('a[href="/u/thanh-dinh?tab=portfolio"]');
    expect(backLink).not.toBeNull();
  });
});
