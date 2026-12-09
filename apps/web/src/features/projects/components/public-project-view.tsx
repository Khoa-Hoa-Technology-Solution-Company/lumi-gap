import { useEffect, useState } from "react";
import { CalendarDays, Check, Copy, Globe2 } from "lucide-react";
import type { CreditRole, IProject } from "@trend/shared-types";
import { Link, useLocation } from "react-router-dom";
import { toast } from "sonner";
import { AvatarImage } from "@/components/ui/user-avatar";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import {
  PublicationRow,
  ResearchOutputRow,
  ResearchTeamCounts,
  researchRoleLabel,
} from "./public-research-presentation";
import "../research-plan.css";
import { PROJECT_STATUS_LABELS } from "../utils/project-directory";
import { formatCreditRole } from "./personal-contribution-helpers";

export function PublicProjectView({ project }: { project: IProject }) {
  const { t, language } = useI18n();
  const vi = language === "vi";
  const research = project.publicResearch;
  const { hash } = useLocation();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (hash === "#research-outputs" || hash === "#research-publications") {
      document.getElementById(hash.slice(1))?.scrollIntoView({ block: "nearest" });
    }
  }, [hash, research]);

  const areas = project.researchAreas?.length
    ? project.researchAreas
    : project.researchField
      ? [project.researchField]
      : [];
  const date = new Intl.DateTimeFormat(language, { dateStyle: "medium" });
  const formatPublicDate = (value?: string | null) => {
    if (!value) return null;
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? date.format(new Date(parsed)) : null;
  };
  const createdDateLabel = formatPublicDate(project.createdAt);
  const completedDateLabel = formatPublicDate(research?.completedAt);
  const rosterGroups = research
    ? [
        {
          title: vi ? "Thành viên dự án" : "Project members",
          people: research.team.filter(
            person => person.role !== "MENTOR" && person.role !== "FORMER_MENTOR",
          ),
        },
        {
          title: vi ? "Giảng viên hướng dẫn" : "Research mentors",
          people: research.team.filter(
            person => person.role === "MENTOR" || person.role === "FORMER_MENTOR",
          ),
        },
      ]
    : [];

  const hasTeamSection = Boolean(research && (research.team.length > 0 || research.teamCounts));
  const hasObjectivesOrQuestions = Boolean(
    research && (research.objectives.length > 0 || research.questions.length > 0),
  );
  const hasMainSections = Boolean(
    hasObjectivesOrQuestions ||
      research?.outputs.length ||
      research?.publications.length ||
      research?.outcomes,
  );
  const hasSidebar = Boolean(research && (hasTeamSection || research.keywords.length > 0 || areas.length > 0));

  async function copyShareLink() {
    const shareUrl = `${window.location.origin}/projects/${encodeURIComponent(project._id)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      toast.success(vi ? "Đã sao chép đường dẫn dự án" : "Project link copied");
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      toast.error(vi ? "Không thể sao chép liên kết." : "Could not copy link.");
    }
  }

  return (
    <main className="mx-auto max-w-5xl py-4 sm:py-6 [overflow-wrap:anywhere]" data-no-i18n>
      <article className="overflow-hidden rounded-2xl border border-border/85 bg-card shadow-xs">
        {/* Editorial Hero Header */}
        <header className="border-b border-border/75 bg-muted/20 px-6 py-7 sm:px-9 sm:py-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5 font-medium text-primary">
                <Globe2 className="size-3.5" aria-hidden />
                <span>
                  {project.visibility === "PUBLIC_SUMMARY"
                    ? t("Public project summary")
                    : vi
                      ? "Dự án nghiên cứu công khai"
                      : "Public research project"}
                </span>
              </span>
              <span aria-hidden>·</span>
              <span className="project-status-tag" data-status={project.status}>
                {t(PROJECT_STATUS_LABELS[project.status] ?? project.status)}
              </span>
              {createdDateLabel && (
                <>
                  <span aria-hidden>·</span>
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <CalendarDays className="size-3.5" aria-hidden />
                    <time dateTime={project.createdAt}>{createdDateLabel}</time>
                    {completedDateLabel && research?.completedAt && (
                      <>
                        <span aria-hidden>–</span>
                        <time dateTime={research.completedAt}>
                          {completedDateLabel}
                        </time>
                      </>
                    )}
                  </span>
                </>
              )}
            </div>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 gap-1.5 px-2.5 text-xs text-muted-foreground hover:text-foreground"
              onClick={() => void copyShareLink()}
            >
              {copied ? (
                <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden />
              ) : (
                <Copy className="size-3.5" aria-hidden />
              )}
              <span>
                {copied
                  ? vi
                    ? "Đã sao chép"
                    : "Copied"
                  : vi
                    ? "Sao chép liên kết"
                    : "Copy link"}
              </span>
            </Button>
          </div>

          <h1 className="mt-3 font-display text-2xl font-semibold tracking-[-0.025em] text-foreground sm:text-[32px] sm:leading-[1.18]">
            {project.title}
          </h1>

          {project.publicSummary && (
            <p className="mt-3 max-w-3xl whitespace-pre-wrap text-[15px] leading-relaxed text-foreground/80">
              {project.publicSummary}
            </p>
          )}

          {areas.length > 0 && (
            <div className="mt-4 flex flex-wrap items-center gap-1.5">
              {areas.map(area => (
                <span
                  key={area}
                  className="rounded-md bg-muted/80 px-2.5 py-1 text-xs font-medium text-foreground/80"
                >
                  {t(area)}
                </span>
              ))}
            </div>
          )}
        </header>

        {/* Unified 2-Column Editorial Sheet */}
        {(hasMainSections || hasSidebar) && (
          <div className={hasSidebar ? "grid lg:grid-cols-12" : ""}>
            {/* Left Reading Column */}
            <div
              className={
                (hasSidebar ? "lg:col-span-8 " : "") +
                "min-w-0 divide-y divide-border/70 px-6 sm:px-9"
              }
            >
              {hasObjectivesOrQuestions && research && (
                <section className="py-6 sm:py-7 space-y-6">
                  {research.objectives.length > 0 && (
                    <div className="space-y-3">
                      <h2 className="text-sm font-semibold tracking-tight text-foreground">
                        {vi ? "Mục tiêu nghiên cứu" : "Research objectives"}
                      </h2>
                      <ol className="space-y-2.5 text-sm leading-relaxed text-foreground/90">
                        {research.objectives.map((item, index) => (
                          <li key={index} className="flex items-baseline gap-3">
                            <span className="w-5 shrink-0 font-mono text-xs font-medium tabular-nums text-muted-foreground">
                              {String(index + 1).padStart(2, "0")}
                            </span>
                            <span className="min-w-0 flex-1">{item}</span>
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}

                  {research.questions.length > 0 && (
                    <div className="space-y-3">
                      <h2 className="text-sm font-semibold tracking-tight text-foreground">
                        {vi ? "Câu hỏi nghiên cứu" : "Research questions"}
                      </h2>
                      <ol className="space-y-2.5 text-sm leading-relaxed text-foreground/90">
                        {research.questions.map((item, index) => (
                          <li key={index} className="flex items-baseline gap-3">
                            <span className="shrink-0 font-mono text-xs font-semibold text-primary">
                              RQ{index + 1}
                            </span>
                            <span className="min-w-0 flex-1">{item}</span>
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}
                </section>
              )}

              {research?.outputs.length ? (
                <section id="research-outputs" className="scroll-mt-24 py-6 sm:py-7 space-y-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <h2 className="text-sm font-semibold tracking-tight text-foreground">
                      {vi ? "Sản phẩm nghiên cứu" : "Research outputs"}
                    </h2>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {research.outputs.length}
                    </span>
                  </div>
                  <div className="divide-y divide-border/60">
                    {research.outputs.map(item => (
                      <ResearchOutputRow key={item.id} item={item} />
                    ))}
                  </div>
                </section>
              ) : null}

              {research?.publications.length ? (
                <section id="research-publications" className="scroll-mt-24 py-6 sm:py-7 space-y-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <h2 className="text-sm font-semibold tracking-tight text-foreground">
                      {vi
                        ? "Công bố và tài liệu học thuật"
                        : "Scholarly publications and related works"}
                    </h2>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {research.publications.length}
                    </span>
                  </div>
                  <div className="divide-y divide-border/60">
                    {research.publications.map(item => (
                      <PublicationRow key={item.id} item={item} />
                    ))}
                  </div>
                </section>
              ) : null}

              {research?.outcomes && (
                <section className="py-6 sm:py-7 space-y-2.5">
                  <h2 className="text-sm font-semibold tracking-tight text-foreground">
                    {vi ? "Tổng kết kết quả" : "Research outcomes"}
                  </h2>
                  <p className="max-w-prose whitespace-pre-wrap text-sm leading-relaxed text-foreground/90">
                    {research.outcomes}
                  </p>
                </section>
              )}

              {!hasMainSections && !project.publicSummary && (
                <section className="py-8 text-sm text-muted-foreground">
                  {vi
                    ? "Dự án hiện chỉ công khai thông tin giới thiệu cơ bản."
                    : "This project currently shares basic summary information."}
                </section>
              )}
            </div>

            {/* Right Quiet Rail */}
            {hasSidebar && research && (
              <aside className="min-w-0 divide-y divide-border/70 border-t border-border/75 bg-muted/15 px-6 sm:px-7 lg:col-span-4 lg:border-l lg:border-t-0">
                {hasTeamSection && (
                  <section className="py-6 sm:py-7 space-y-4">
                    <div className="space-y-1">
                      <h2 className="text-sm font-semibold tracking-tight text-foreground">
                        {vi ? "Nhóm nghiên cứu" : "Research team"}
                      </h2>
                      {research.teamCounts && <ResearchTeamCounts value={research.teamCounts} />}
                    </div>

                    {rosterGroups
                      .filter(group => group.people.length > 0)
                      .map(group => (
                        <div key={group.title} className="space-y-2">
                          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                            {group.title}
                          </h3>
                          <ul className="space-y-3">
                            {group.people.map(person => (
                              <li key={person.href} className="flex min-w-0 items-start gap-3">
                                <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/10 text-xs font-semibold text-primary">
                                  <AvatarImage
                                    src={person.avatarUrl}
                                    fallback={person.name.trim().slice(0, 1).toUpperCase()}
                                  />
                                </span>
                                <div className="min-w-0 flex-1">
                                  <Link
                                    to={person.href}
                                    className="block truncate text-sm font-medium text-foreground transition-colors hover:text-primary hover:underline underline-offset-4"
                                  >
                                    {person.name}
                                  </Link>
                                  <p className="text-xs text-muted-foreground">
                                    {researchRoleLabel(person.role, language)}
                                  </p>
                                  {person.creditRoles.length > 0 && (
                                    <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                                      {person.creditRoles
                                        .map(role => formatCreditRole(role as CreditRole, language))
                                        .join(" · ")}
                                    </p>
                                  )}
                                </div>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                  </section>
                )}

                {research.keywords.length > 0 && (
                  <section className="py-6 space-y-2.5">
                    <h2 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      {vi ? "Từ khóa" : "Keywords"}
                    </h2>
                    <div className="flex flex-wrap gap-1.5">
                      {research.keywords.map((keyword, index) => (
                        <span
                          key={`${keyword}-${index}`}
                          className="rounded-md bg-muted/80 px-2 py-0.5 text-xs text-foreground/80"
                        >
                          {keyword}
                        </span>
                      ))}
                    </div>
                  </section>
                )}

                <section className="py-6 space-y-2.5">
                  <h2 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {vi ? "Thông tin" : "Details"}
                  </h2>
                  <dl className="space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-muted-foreground">{vi ? "Trạng thái" : "Status"}</dt>
                      <dd className="font-medium text-foreground">
                        {t(PROJECT_STATUS_LABELS[project.status] ?? project.status)}
                      </dd>
                    </div>
                    {research.outputs.length > 0 && (
                      <div className="flex items-center justify-between gap-3">
                        <dt className="text-muted-foreground">
                          {vi ? "Sản phẩm công khai" : "Public outputs"}
                        </dt>
                        <dd className="font-medium tabular-nums text-foreground">
                          {research.outputs.length}
                        </dd>
                      </div>
                    )}
                    {research.publications.length > 0 && (
                      <div className="flex items-center justify-between gap-3">
                        <dt className="text-muted-foreground">
                          {vi ? "Công bố khoa học" : "Publications"}
                        </dt>
                        <dd className="font-medium tabular-nums text-foreground">
                          {research.publications.length}
                        </dd>
                      </div>
                    )}
                  </dl>
                </section>
              </aside>
            )}
          </div>
        )}
      </article>
    </main>
  );
}
