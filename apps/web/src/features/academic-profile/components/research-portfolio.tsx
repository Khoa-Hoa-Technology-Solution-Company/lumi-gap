import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, Eye, FolderOpen, History, Package, UserCheck, type LucideIcon } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import type { AcademicProfileVisibility, CreditRole, ProfilePortfolio } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";
import { PublicationRow, ResearchOutputRow } from "@/features/projects/components/public-research-presentation";
import { ResearchProjectCard } from "./research-project-card";
import { formatCreditRole } from "@/features/projects/components/personal-contribution-helpers";
import { academicProfileApi } from "../api/academic-profile.api";

function PortfolioSection({ icon: Icon, title, count, action, children, empty }: {
  icon: LucideIcon; title: string; count?: number; action?: ReactNode; children: ReactNode; empty?: string;
}) {
  return <section className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5">
      <h2 className="flex items-center gap-2 font-display text-lg font-semibold tracking-tight">
        <Icon aria-hidden className="size-[18px] shrink-0 text-muted-foreground" />
        {title}
        {count !== undefined && <span className="rounded-md border border-border bg-card px-1.5 font-sans text-xs font-medium tabular-nums text-foreground-2">{count}</span>}
      </h2>
      {action}
    </div>
    {empty && <p className="rounded-lg border border-dashed border-border-strong bg-card/60 px-4 py-3 text-sm text-muted-foreground">{empty}</p>}
    <div className="divide-y divide-border/60 empty:hidden">{children}</div>
  </section>;
}

export function ResearchPortfolio({ portfolio: initial, userId, owner, profileVisibility, previewHref }: {
  portfolio?: ProfilePortfolio; userId: string; owner: boolean; profileVisibility?: AcademicProfileVisibility; previewHref?: string;
}) {
  const { language } = useI18n();
  const vi = language === "vi";
  const [page, setPage] = useState(1);
  const [projectFilter, setProjectFilter] = useState<"ALL" | "PUBLIC" | "PRIVATE">("ALL");
  const [search] = useSearchParams();
  const preview = search.get("preview") === "public" ? "public" : undefined;
  const actor = useAuthStore(state => state.user?.id ?? "guest");
  const pageQuery = useQuery({
    queryKey: ["academic-profile", "portfolio", userId, preview, owner, actor, page],
    queryFn: async () => (await (owner ? academicProfileApi.portfolioPage(page)
      : academicProfileApi.publicProfile(userId, { preview, portfolioPage: page }))).portfolio ?? null,
    enabled: page > 1, staleTime: 0, gcTime: 0, refetchOnMount: "always",
  });
  const portfolio = page === 1 ? initial : pageQuery.isError ? undefined : pageQuery.data;
  const counts = portfolio?.counts ?? initial?.counts;
  const pageSize = portfolio?.pageSize ?? initial?.pageSize ?? 15;
  const lastPage = Math.max(1, Math.ceil(Math.max(...Object.values(counts ?? {}), portfolio?.publicationReferenceCount ?? initial?.publicationReferenceCount ?? 0) / pageSize));
  const date = new Intl.DateTimeFormat(language, { month: "2-digit", year: "numeric" });
  const empty = (count: number | undefined, text: string) => !count && page === 1 ? text : undefined;

  return <div className="w-full min-w-0 space-y-6 [overflow-wrap:anywhere]">
    {owner && <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-border pb-4">
      <Link to="/profile?tab=contributions" className="inline-flex min-h-10 items-center gap-2 text-sm font-medium text-primary hover:underline sm:min-h-8">
        <History className="size-4" aria-hidden />
        {vi ? "Hồ sơ đóng góp riêng" : "Private contribution history"}
      </Link>
      {previewHref && <Button asChild size="sm" variant="outline"><Link to={previewHref}>
        <Eye aria-hidden />
        {vi ? "Xem như khách truy cập" : "Preview as a visitor"}
      </Link></Button>}
    </div>}
    {page > 1 && !portfolio && <p role={pageQuery.isError ? "alert" : "status"} className="text-sm text-muted-foreground">
      {pageQuery.isError ? (vi ? "Không tải được trang hồ sơ này." : "Could not load this portfolio page.") : (vi ? "Đang tải hồ sơ nghiên cứu…" : "Loading research portfolio…")}
    </p>}
    {portfolio && <>
      {(page === 1 || portfolio.publications?.length || portfolio.publicationReferences?.length) ? <PortfolioSection
        icon={BookOpen}
        title={vi ? "Công bố khoa học" : "Scholarly publications"} count={counts?.publications}
        empty={empty(counts?.publications, vi ? "Chưa có công bố liên kết với hồ sơ." : "No publications linked to this profile.")}>
        {portfolio.publications?.map(item => <PublicationRow key={item.id} item={item} />)}
        {portfolio.publicationReferences?.length ? <div className="pt-3">
          <h3 className="text-sm font-medium">{vi ? "Bản tiền ấn phẩm và tài liệu khác" : "Preprints and other works"}</h3>
          <div className="divide-y divide-border/60">{portfolio.publicationReferences.map(item => <PublicationRow key={item.id} item={item} />)}</div>
        </div> : null}
      </PortfolioSection> : null}
      {(page === 1 || portfolio.projects.length > 0) && (() => {
        const publicCount = portfolio.projects.filter(project => project.visibility !== "PRIVATE").length;
        const privateCount = portfolio.projects.filter(project => project.visibility === "PRIVATE").length;
        const visibleProjects = owner && projectFilter !== "ALL"
          ? portfolio.projects.filter(project =>
              projectFilter === "PUBLIC" ? project.visibility !== "PRIVATE" : project.visibility === "PRIVATE",
            )
          : portfolio.projects;
        return (
          <PortfolioSection
            icon={FolderOpen}
            title={vi ? "Dự án nghiên cứu" : "Research projects"}
            count={counts?.projects}
            action={
              owner && portfolio.projects.length > 0 ? (
                <div
                  role="group"
                  aria-label={vi ? "Lọc dự án theo chế độ hiển thị" : "Filter projects by visibility"}
                  className="flex w-full items-center rounded-lg border border-border bg-muted p-1 text-xs min-[360px]:text-[13px] sm:w-auto"
                >
                  {([
                    ["ALL", vi ? "Tất cả" : "All", portfolio.projects.length],
                    ["PUBLIC", vi ? "Công khai" : "Public", publicCount],
                    ["PRIVATE", vi ? "Riêng tư" : "Private", privateCount],
                  ] as const).map(([key, label, num]) => (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={projectFilter === key}
                      onClick={() => setProjectFilter(key)}
                      className={
                        "inline-flex min-h-10 flex-auto items-center justify-center gap-1 rounded-md px-1 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring min-[360px]:gap-1.5 min-[360px]:px-2 sm:min-h-8 sm:px-3 " +
                        (projectFilter === key
                          ? "bg-card text-primary shadow-xs ring-1 ring-border"
                          : "text-foreground-2 hover:bg-card/60 hover:text-foreground")
                      }
                    >
                      {label} <span className="text-xs tabular-nums">{num}</span>
                    </button>
                  ))}
                </div>
              ) : undefined
            }
            empty={
              !visibleProjects.length
                ? portfolio.projects.length > 0
                  ? projectFilter === "PUBLIC"
                    ? (vi ? "Chưa có dự án công khai nào." : "No public projects yet.")
                    : (vi ? "Không có dự án riêng tư nào." : "No private projects.")
                  : empty(counts?.projects ?? portfolio.projects.length, vi ? "Chưa có dự án hiển thị." : "No projects to show.")
                : undefined
            }
          >
            <div className="space-y-4">
              {visibleProjects.map(project => (
                <ResearchProjectCard
                  key={project.projectId}
                  project={project}
                  owner={owner}
                  profileVisibility={profileVisibility}
                />
              ))}
            </div>
          </PortfolioSection>
        );
      })()}
      {(page === 1 || !!portfolio.outputs?.length) && <PortfolioSection
        icon={Package}
        title={vi ? "Sản phẩm nghiên cứu" : "Research outputs"} count={counts?.outputs}
        empty={empty(counts?.outputs, vi ? "Chưa có sản phẩm gắn với đóng góp đã xác nhận." : "No outputs with confirmed contributions.")}>
        {portfolio.outputs?.map(item => <div key={item.id}>
          <ResearchOutputRow item={item} />
          <p className="pb-3 text-sm text-muted-foreground">{item.projectHref ? <Link className="hover:underline" to={item.projectHref}>{item.projectTitle}</Link> : item.projectTitle}</p>
        </div>)}
      </PortfolioSection>}
      {(page === 1 || portfolio.contributions.length > 0) && <PortfolioSection
        icon={UserCheck}
        title={vi ? "Đóng góp đã xác nhận" : "Confirmed contributions"} count={counts?.contributions}
        empty={empty(counts?.contributions ?? portfolio.contributions.length, vi ? "Chưa có hồ sơ đóng góp hiển thị." : "No confirmed contributions to show.")}>
        {portfolio.contributions.map(item => <article className="space-y-1 py-3.5" key={item.id}>
          <h3 className="font-medium">{item.title || item.projectTitle}</h3>
          {item.description && <p className="whitespace-pre-wrap text-sm">{item.description}</p>}
          <p className="text-sm text-muted-foreground">{[item.title && item.projectTitle, ...item.roles.map(role => formatCreditRole(role as CreditRole, language)), date.format(new Date(item.workDate))].filter(Boolean).join(" · ")}</p>
        </article>)}
      </PortfolioSection>}
    </>}
    {lastPage > 1 && <nav className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-4" aria-label={vi ? "Phân trang hồ sơ nghiên cứu" : "Portfolio pagination"}>
      <Button type="button" variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>{vi ? "Trang trước" : "Previous page"}</Button>
      <span className="text-sm text-muted-foreground" aria-live="polite">{page} / {lastPage}</span>
      <Button type="button" variant="outline" size="sm" disabled={page >= lastPage} onClick={() => setPage(page + 1)}>{vi ? "Trang sau" : "Next page"}</Button>
    </nav>}
  </div>;
}
