import { useEffect, useState, type ReactNode } from "react";
import {
  BookOpen, CalendarDays, Check, ChevronRight, CircleHelp, Copy, FileText, Globe2,
  ListChecks, Package, Target, Users, type LucideIcon,
} from "lucide-react";
import type { CreditRole, IProject, PublicResearchProject } from "@trend/shared-types";
import { Link, useLocation } from "react-router-dom";
import { toast } from "sonner";
import { AvatarImage, getUserInitials } from "@/components/ui/user-avatar";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { publicPortfolioPath } from "../utils/project-workspace-navigation";
import { PROJECT_STATUS_LABELS } from "../utils/project-directory";
import { formatCreditRole } from "./personal-contribution-helpers";
import {
  PublicationRow,
  ResearchOutputRow,
  ResearchTeamCounts,
  researchRoleLabel,
} from "./public-research-presentation";
import "./public-project-view.css";

function SectionTitle({ icon: Icon, children, count }: {
  icon: LucideIcon; children: ReactNode; count?: number;
}) {
  return (
    <h2 className="flex items-center gap-2 text-base font-semibold leading-snug tracking-tight">
      <Icon className="size-[17px] shrink-0 text-muted-foreground" aria-hidden />
      {children}
      {count !== undefined && (
        <span className="rounded-md bg-muted px-1.5 py-0.5 text-xs font-medium tabular-nums text-foreground-2">
          {count}
        </span>
      )}
    </h2>
  );
}

function ResearchTeam({ research, guest }: { research: PublicResearchProject; guest: boolean }) {
  const { state } = useLocation();
  const source = guest ? publicPortfolioPath(state?.fromPortfolio) : undefined;
  const sourcePath = source?.split(/[?#]/)[0]?.replace(/\/$/, "");
  const total = research.teamCounts && Object.values(research.teamCounts).reduce((sum, count) => sum + count, 0);
  const { language } = useI18n();
  const vi = language === "vi";
  const groups = [
    {
      title: vi ? "Thành viên dự án" : "Project members",
      people: research.team.filter(person => person.role !== "MENTOR" && person.role !== "FORMER_MENTOR"),
    },
    {
      title: vi ? "Giảng viên hướng dẫn" : "Research mentors",
      people: research.team.filter(person => person.role === "MENTOR" || person.role === "FORMER_MENTOR"),
    },
  ].filter(group => group.people.length > 0);

  return (
    <aside className="public-project-team min-w-0 space-y-4 rounded-lg bg-surface-2 p-4">
      <div className="space-y-1.5">
        <SectionTitle icon={Users}>{vi ? "Nhóm nghiên cứu" : "Research team"}</SectionTitle>
        {research.teamCounts && <ResearchTeamCounts value={research.teamCounts} />}
      </div>
      {groups.map(group => (
        <div key={group.title} className="space-y-2">
          {groups.length > 1 && <h3 className="text-[13px] font-medium text-muted-foreground">{group.title}</h3>}
          <ul className="space-y-1">
            {group.people.map(person => (
              <li key={person.href}>
                <Link
                  to={source && sourcePath === person.href ? source : person.href}
                  className="group -mx-2 flex items-center gap-3 rounded-md px-2 py-2 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-full bg-primary-soft text-[13px] font-semibold text-primary" aria-hidden>
                    <AvatarImage src={person.avatarUrl} fallback={getUserInitials(guest ? person.name.replace(/\s*\([^)]*\)\s*$/, "") : person.name)} />
                  </span>
                  <span className="min-w-0 flex-1 space-y-0.5">
                    <span className="block text-sm font-semibold group-hover:text-primary">{person.name}</span>
                    <span className={guest ? "block text-[13px] font-medium text-foreground-2" : "block text-[13px] text-muted-foreground"}>
                      {[
                        guest && person.role === "MENTOR"
                          ? (vi ? "Cố vấn dự án" : "Project mentor")
                          : researchRoleLabel(person.role, language),
                        person.institution,
                      ].filter(Boolean).join(" · ")}
                    </span>
                    {person.creditRoles.length > 0 && (
                      <span className="block text-xs leading-relaxed text-foreground-2">
                        {person.creditRoles.map(role => formatCreditRole(role as CreditRole, language)).join(" · ")}
                      </span>
                    )}
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground group-hover:text-primary" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {total !== undefined && total > research.team.length && (() => {
        const hiddenCount = total - research.team.length;
        return (
          <p className="border-t border-border pt-3 text-xs leading-relaxed text-muted-foreground">
            {vi
              ? `Còn ${hiddenCount} người khác trong dự án chọn ẩn danh hoặc chưa công khai hồ sơ cá nhân.`
              : `${hiddenCount} other contributor${hiddenCount === 1 ? "" : "s"} chose to remain hidden or keep their personal profile private.`}
          </p>
        );
      })()}
    </aside>
  );
}

function ResearchList({ questions, items }: { questions?: boolean; items: string[] }) {
  const vi = useI18n().language === "vi";
  if (!items.length) return null;
  return (
    <section className="space-y-3">
      <SectionTitle icon={questions ? CircleHelp : Target}>
        {questions ? (vi ? "Câu hỏi nghiên cứu" : "Research questions") : (vi ? "Mục tiêu nghiên cứu" : "Research objectives")}
      </SectionTitle>
      <ol className="max-w-[72ch] space-y-2 text-sm leading-relaxed text-foreground-2">
        {items.map((item, index) => (
          <li key={index} className="flex items-baseline gap-3">
            <span className="shrink-0 font-mono text-xs font-medium tabular-nums text-muted-foreground">
              {questions ? `RQ${index + 1}` : String(index + 1).padStart(2, "0")}
            </span>
            <span className="min-w-0">{item}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function ResearchDetails({ research, guest }: { research: PublicResearchProject; guest: boolean }) {
  const vi = useI18n().language === "vi";
  const { hash } = useLocation();
  const { objectives, questions, outcomes, outputs, publications } = research;
  if (!objectives.length && !questions.length && !outcomes && !outputs.length && !publications.length) return null;

  return (
    <div className="min-w-0 space-y-6 border-t border-border pt-6">
      <ResearchList items={objectives} />
      <ResearchList items={questions} questions />
      {outcomes && (
        <section className="space-y-3">
          <SectionTitle icon={ListChecks}>{vi ? "Tổng kết kết quả" : "Research outcomes"}</SectionTitle>
          <p className="max-w-[72ch] whitespace-pre-wrap text-sm leading-relaxed text-foreground-2">{outcomes}</p>
        </section>
      )}
      {outputs.length > 0 && (
        <section
          id="research-outputs"
          data-linked={guest && hash === "#research-outputs" ? true : undefined}
          className="scroll-mt-24 space-y-3 border-t border-border pt-6 first:border-t-0 first:pt-0"
        >
          <SectionTitle icon={Package} count={outputs.length}>
            {guest ? (vi ? "Sản phẩm của dự án" : "Project outputs") : (vi ? "Sản phẩm nghiên cứu" : "Research outputs")}
          </SectionTitle>
          <div className="divide-y divide-border">
            {outputs.map(item => <ResearchOutputRow key={item.id} item={item} />)}
          </div>
        </section>
      )}
      {publications.length > 0 && (
        <section
          id="research-publications"
          data-linked={guest && hash === "#research-publications" ? true : undefined}
          className="scroll-mt-24 space-y-3 border-t border-border pt-6 first:border-t-0 first:pt-0"
        >
          <SectionTitle icon={BookOpen} count={publications.length}>
            {guest ? (vi ? "Công bố liên quan đến dự án" : "Related publications") : (vi ? "Công bố và tài liệu học thuật" : "Scholarly publications and related works")}
          </SectionTitle>
          <div className="divide-y divide-border">
            {publications.map(item => <PublicationRow key={item.id} item={item} />)}
          </div>
        </section>
      )}
    </div>
  );
}

export function PublicProjectView({ project, guest = false }: { project: IProject; guest?: boolean }) {
  const { t, language } = useI18n();
  const vi = language === "vi";
  const research = project.publicResearch;
  const { hash } = useLocation();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (hash === "#research-outputs" || hash === "#research-publications") {
      document.getElementById(hash.slice(1))?.scrollIntoView({ block: guest ? "start" : "nearest" });
    }
  }, [guest, hash, research]);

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
  const hasTeam = research && (research.team.length > 0 ||
    (research.teamCounts && Object.values(research.teamCounts).some(count => count > 0)));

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
    <article className="project-content-frame py-6 text-foreground [overflow-wrap:anywhere] sm:py-8" data-content-layout="contained" data-no-i18n>
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-6">
        <div className="min-w-0 flex-1 basis-64 space-y-2.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h1 className="min-w-0 font-display text-2xl font-semibold leading-tight tracking-tight">{project.title}</h1>
            <span className="project-status-tag" data-status={project.status}>
              {t(PROJECT_STATUS_LABELS[project.status] ?? project.status)}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] tabular-nums text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <Globe2 className="size-4 shrink-0" aria-hidden />
              {project.visibility === "PUBLIC_SUMMARY"
                ? t("Public project summary")
                : vi ? "Dự án nghiên cứu công khai" : "Public research project"}
            </span>
            {createdDateLabel && (
              <span className="inline-flex items-center gap-1.5">
                <CalendarDays className="size-4 shrink-0" aria-hidden />
                {vi ? "Ngày tạo" : "Created"} <time dateTime={project.createdAt}>{createdDateLabel}</time>
              </span>
            )}
            {completedDateLabel && (
              <span className="inline-flex items-center gap-1.5">
                <Check className="size-4 shrink-0" aria-hidden />
                {vi ? "Ngày hoàn thành" : "Completed on"} <time dateTime={research?.completedAt}>{completedDateLabel}</time>
              </span>
            )}
          </div>
        </div>
        <Button type="button" variant="outline" size="sm" className="sm:h-9" onClick={() => void copyShareLink()}>
          {copied ? <Check className="text-success" aria-hidden /> : <Copy aria-hidden />}
          <span aria-live="polite">
            {copied ? (vi ? "Đã sao chép" : "Copied") : (vi ? "Sao chép liên kết" : "Copy link")}
          </span>
        </Button>
      </header>

      <div className="public-project-body pt-6">
        <section className="min-w-0 space-y-5">
          <div className="space-y-2.5">
            <SectionTitle icon={FileText}>{vi ? "Giới thiệu dự án" : "About the project"}</SectionTitle>
            <p className="max-w-[72ch] whitespace-pre-wrap text-sm leading-relaxed text-foreground-2">
              {project.publicSummary?.trim() || (vi ? "Dự án chưa có phần giới thiệu công khai." : "No public introduction is available.")}
            </p>
          </div>
          {areas.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-[13px] font-medium text-muted-foreground">{vi ? "Lĩnh vực nghiên cứu" : "Research areas"}</h3>
              <ul className="flex flex-wrap gap-1.5">
                {areas.map(area => (
                  <li key={area} className="max-w-full rounded-md bg-muted px-2.5 py-1 text-[13px] font-medium text-foreground-2">{t(area)}</li>
                ))}
              </ul>
            </div>
          )}
          {!!research?.keywords.length && (
            <div className="space-y-1.5">
              <h3 className="text-[13px] font-medium text-muted-foreground">{vi ? "Từ khóa" : "Keywords"}</h3>
              <p className="max-w-[72ch] text-sm leading-relaxed text-foreground-2">{research.keywords.join(" · ")}</p>
            </div>
          )}
        </section>
        {hasTeam && <ResearchTeam research={research} guest={guest} />}
        {research && <ResearchDetails research={research} guest={guest} />}
      </div>
    </article>
  );
}
