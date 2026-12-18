// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MainLayout } from "../MainLayout";
import { useAuthStore } from "@/stores/auth-store";

vi.mock("@/i18n", () => ({
  useI18n: () => ({ t: (key: string) => key, language: "en" }),
  LanguageSwitcher: () => null,
}));
vi.mock("@/features/auth", () => ({
  resolvePostAuthPath: (_user: unknown, path: string) => path,
  useCurrentUser: () => ({ data: undefined, isLoading: false, isFetching: false, isPlaceholderData: false }),
  useLogout: () => ({ mutate: vi.fn() }),
}));
vi.mock("@/components/route-transition", () => ({ RouteTransition: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/features/credits", () => ({ useCreditBalance: () => ({ data: undefined }) }));
vi.mock("@/features/bookmarks", () => ({ useBookmarks: () => ({ data: undefined }) }));
vi.mock("@/features/notifications", () => ({ useNotifications: () => ({ data: undefined, isLoading: false }) }));

const FORUM_TEXT = "Discussions across the platform";
const COMMUNITIES_TEXT = "Groups by research direction";

let root: Root;
let container: HTMLDivElement;

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

async function render(path: string) {
  await act(async () => {
    root.render(<MemoryRouter initialEntries={[path]}><Routes><Route element={<MainLayout />}><Route path="*" element={<Where />} /></Route></Routes></MemoryRouter>);
  });
}

const sidebarNav = () => container.querySelector("aside nav[aria-label='Primary navigation']")!;
const sidebarSection = (title: string) => Array.from(sidebarNav().children).find((section) => section.querySelector("p")?.textContent === title)!;
const where = () => container.querySelector("[data-testid='where']")!.textContent;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  localStorage.clear();
});

describe("Sidebar navigation", () => {
  it("lists the Community group with exactly Research Forum and Research Communities", async () => {
    await render("/home");
    const links = Array.from(sidebarSection("Community").querySelectorAll("a"));
    expect(links.map((link) => link.getAttribute("href"))).toEqual(["/forum", "/communities"]);
    // The desktop sidebar keeps rows on one line; descriptions appear in the mobile drawer.
    expect(links.map((link) => link.textContent)).toEqual(["Research Forum", "Research Communities"]);
    for (const link of links) expect(link.querySelector("svg")!.getAttribute("aria-hidden")).toBe("true");
  });

  it("groups the research pages under Explore and Workspace", async () => {
    await render("/home");
    expect(Array.from(sidebarSection("Explore").querySelectorAll("a")).map((link) => link.getAttribute("href")))
      .toEqual(["/trends", "/research-gaps", "/research-briefs", "/research-gap/discover", "/conferences", "/docs"]);
    expect(Array.from(sidebarSection("Workspace").querySelectorAll("a")).map((link) => link.getAttribute("href")))
      .toEqual(["/reports", "/projects", "/bookmarks"]);
  });

  it("marks only the matching item as current on forum, activity and community pages", async () => {
    const cases: Array<[string, string | null]> = [["/forum", "/forum"], ["/u/x/activity", "/forum"], ["/communities", "/communities"], ["/communities/data-science", "/communities"], ["/trends", "/trends"], ["/trends/llm", "/trends"]];
    for (const [path, activeHref] of cases) {
      await render(path);
      const current = Array.from(sidebarNav().querySelectorAll("a[aria-current='page']")).map((link) => link.getAttribute("href"));
      expect(current, path).toEqual(activeHref ? [activeHref] : []);
      act(() => root.unmount());
      root = createRoot(container);
    }
  });

  it("shows a Group / Page breadcrumb in the top bar", async () => {
    await render("/trends");
    const crumbs = container.querySelector("header nav[aria-label='Breadcrumb']")!;
    expect(crumbs.textContent).toBe("ExploreTrends");
    expect(crumbs.querySelector("[aria-current='page']")!.textContent).toBe("Trends");
  });

  it.each(["/u/member?tab=portfolio", "/academics/mentor?tab=portfolio#results"])(
    "returns guests to the exact portfolio at %s without workspace controls", async source => {
      await act(async () => root.render(
        <MemoryRouter initialEntries={[{ pathname: "/projects/study", search: "?preview=public", hash: "#research-outputs", state: { fromPortfolio: source } }]}>
          <Routes><Route element={<MainLayout />}><Route path="*" element={<Where />} /></Route></Routes>
        </MemoryRouter>,
      ));
      expect(container.querySelector("#app-sidebar, [aria-label='Breadcrumb'], [aria-label='Toggle Menu']")).toBeNull();
      const link = container.querySelector<HTMLAnchorElement>(`header a[href="${source}"]`)!;
      expect(link.textContent).toBe("Back to profile");
      await act(async () => link.click());
      expect(where()).toBe(source.split("?")[0]);
    },
  );

  it.each([undefined, "//outside.example", "/u/..", "/u/%2e%2e", "/projects", "/u/someone/activity"])(
    "keeps direct guest visits public without guessing a return profile for %s", async source => {
      await act(async () => root.render(
        <MemoryRouter initialEntries={[{ pathname: "/projects/study", state: { fromPortfolio: source } }]}>
          <Routes><Route element={<MainLayout />}><Route path="*" element={<Where />} /></Route></Routes>
        </MemoryRouter>,
      ));
      expect(container.querySelector("#app-sidebar")).toBeNull();
      expect(Array.from(container.querySelectorAll("header a"), a => a.getAttribute("href"))).toEqual(["/", "/login", "/register"]);
    },
  );

  it("retains the workspace for signed-in public previews", async () => {
    useAuthStore.setState({ tokens: { accessToken: "fixture", refreshToken: "fixture", accessTokenExpiresAt: new Date(Date.now() + 60_000).toISOString() } });
    try {
      await render("/projects/study?preview=public");
      expect(sidebarNav()).not.toBeNull();
      expect(container.querySelector("header nav[aria-label='Breadcrumb']")).not.toBeNull();
    } finally {
      act(() => useAuthStore.getState().clear());
    }
  });

  it("the mobile drawer lists both community items with descriptions, and navigating closes it", async () => {
    await render("/home");
    expect(container.querySelector("#primary-navigation-menu")).toBeNull();
    await act(async () => container.querySelector<HTMLButtonElement>("button[aria-label='Toggle Menu']")!.click());
    const menu = container.querySelector("#primary-navigation-menu")!;
    const forum = menu.querySelector<HTMLAnchorElement>("a[href='/forum']")!;
    const communities = menu.querySelector<HTMLAnchorElement>("a[href='/communities']")!;
    expect(forum.textContent).toBe(`Research Forum${FORUM_TEXT}`);
    expect(communities.textContent).toBe(`Research Communities${COMMUNITIES_TEXT}`);
    await act(async () => communities.click());
    expect(where()).toBe("/communities");
    expect(container.querySelector("#primary-navigation-menu")).toBeNull();
  });

  it("on /communities only the Communities entry of the mobile drawer is current", async () => {
    await render("/communities");
    await act(async () => container.querySelector<HTMLButtonElement>("button[aria-label='Toggle Menu']")!.click());
    const menu = container.querySelector("#primary-navigation-menu")!;
    expect(menu.querySelector("a[href='/communities']")!.getAttribute("aria-current")).toBe("page");
    expect(menu.querySelector("a[href='/forum']")!.getAttribute("aria-current")).toBeNull();
  });
});

describe("Collapsible sidebar", () => {
  const sidebar = () => container.querySelector<HTMLElement>("aside#app-sidebar")!;
  const toggle = () => sidebar().querySelector<HTMLButtonElement>("button[aria-controls='app-sidebar']")!;

  it("folds to the icon rail and back, and remembers the choice", async () => {
    await render("/trends");
    expect(sidebar().dataset.collapsed).toBeUndefined();
    expect(toggle().getAttribute("aria-label")).toBe("Collapse sidebar");
    await act(async () => toggle().click());
    expect(sidebar().dataset.collapsed).toBe("true");
    expect(toggle().getAttribute("aria-label")).toBe("Expand sidebar");
    expect(container.querySelector(".lumi-app-shell")!.classList.contains("lumi-app-shell--rail")).toBe(true);
    expect(localStorage.getItem("lumigap.appSidebar.collapsed")).toBe("true");
    // Links keep their names for screen readers while only the icons show.
    expect(sidebarNav().querySelector("a[href='/trends']")!.textContent).toBe("Trends");

    act(() => root.unmount());
    root = createRoot(container);
    await render("/trends");
    expect(sidebar().dataset.collapsed).toBe("true");
  });

  it("uses the rail on pages with their own sidebar and peeks over them without changing the preference", async () => {
    await render("/settings/profile");
    expect(sidebar().dataset.collapsed).toBe("true");
    await act(async () => toggle().click());
    expect(sidebar().dataset.collapsed).toBeUndefined();
    expect(sidebar().dataset.overlay).toBe("true");
    // The page keeps the rail offset underneath the floating sidebar.
    expect(container.querySelector(".lumi-app-shell")!.classList.contains("lumi-app-shell--rail")).toBe(true);
    expect(localStorage.getItem("lumigap.appSidebar.collapsed")).toBeNull();

    await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    expect(sidebar().dataset.collapsed).toBe("true");
    expect(sidebar().dataset.overlay).toBeUndefined();
  });

  it("closes the peek when navigating", async () => {
    await render("/docs");
    await act(async () => toggle().click());
    expect(sidebar().dataset.overlay).toBe("true");
    await act(async () => sidebarNav().querySelector<HTMLAnchorElement>("a[href='/projects']")!.click());
    expect(where()).toBe("/projects");
    expect(sidebar().dataset.overlay).toBeUndefined();
    expect(sidebar().dataset.collapsed).toBe("true");
  });
});
