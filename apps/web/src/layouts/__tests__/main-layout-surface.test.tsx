import { renderToStaticMarkup } from "react-dom/server";
import { StaticRouter } from "react-router-dom/server";
import { describe, expect, it, vi } from "vitest";
import { MainLayout } from "../MainLayout";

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

function render(path: string) {
  return renderToStaticMarkup(<StaticRouter location={path}><MainLayout /></StaticRouter>);
}

/** The current sidebar link(s) in the server-rendered shell. */
function currentLinks(markup: string) {
  const sidebar = markup.match(/<aside[\s\S]*?<\/aside>/)?.[0] ?? "";
  return [...sidebar.matchAll(/<a[^>]*aria-current="page"[^>]*href="([^"]+)"|<a[^>]*href="([^"]+)"[^>]*aria-current="page"/g)].map((match) => match[1] ?? match[2]);
}

describe("Community area shell", () => {
  it("shares one surface between forum and communities, without the forum-only chrome on communities", () => {
    const forum = render("/forum");
    expect(forum).toContain("lumi-surface");
    expect(forum).toContain("forum-app-shell");
    expect(forum).toContain("forum-app-header");
    expect(forum).not.toContain("<footer");

    const community = render("/communities/data-science");
    expect(community).toContain("lumi-surface");
    expect(community).not.toContain("forum-app-shell");
    expect(community).not.toContain("forum-app-header");
    expect(community).toContain("lumi-app-content mx-auto");
    expect(community).toContain("<footer");
    expect(community).not.toContain("bg-slate-50");
  });

  it("leaves pages outside the Community area on their own background", () => {
    for (const path of ["/trends", "/docs", "/lecturers", "/communities-archive"]) {
      const markup = render(path);
      expect(markup, path).not.toContain("lumi-surface");
      expect(markup, path).toContain("lumi-glass-canvas");
    }
  });

  it("highlights the matching Community item on forum and community pages only", () => {
    for (const path of ["/forum", "/forum/categories", "/u/x/activity"]) expect(currentLinks(render(path)), path).toEqual(["/forum"]);
    for (const path of ["/communities", "/communities/new", "/communities/data-science"]) expect(currentLinks(render(path)), path).toEqual(["/communities"]);
    expect(currentLinks(render("/trends"))).toEqual(["/trends"]);
  });

  it("restyles the footer only on community pages", () => {
    const footer = (path: string) => render(path).match(/<footer class="[^"]*"/)?.[0] ?? "";
    expect(footer("/communities")).toContain("font-sans");
    expect(footer("/communities")).toContain("dark:bg-[var(--lumi-surface)]");
    expect(footer("/communities")).not.toContain("lumi-app-footer");
    for (const path of ["/trends", "/docs", "/lecturers"]) {
      expect(footer(path), path).toContain("lumi-app-footer");
      expect(footer(path), path).not.toContain("font-sans");
      expect(footer(path), path).not.toContain("--lumi-surface");
    }
  });

  it("links the footer only to pages that exist", () => {
    const footer = render("/trends").match(/<footer[\s\S]*<\/footer>/)?.[0] ?? "";
    expect(footer).toContain('href="/docs"');
    expect(footer).not.toMatch(/href="#"/);
  });
});
