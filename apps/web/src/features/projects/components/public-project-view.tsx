import { Globe2 } from "lucide-react";
import type { CreditRole, IProject } from "@trend/shared-types";
import { Link, useLocation } from "react-router-dom";
import { useEffect, type ReactNode } from "react";
import { AvatarImage } from "@/components/ui/user-avatar";
import { useI18n } from "@/i18n";
import { PublicationRow, ResearchOutputRow, ResearchTeamCounts, researchRoleLabel } from "./public-research-presentation";
import "../research-plan.css";

import { PROJECT_STATUS_LABELS } from "../utils/project-directory";
import { formatCreditRole } from "./personal-contribution-helpers";

function ResearchSection({ title, children, id }: { title: string; children: ReactNode; id?: string }) {
  return <section id={id} className="scroll-mt-20 space-y-3 border-t border-border/70 pt-5"><h2 className="text-base font-semibold">{title}</h2>{children}</section>;
}

export function PublicProjectView({ project }: { project: IProject }) {
  const { t, language } = useI18n();
  const vi = language === "vi";
  const research = project.publicResearch;
  const { hash } = useLocation();
  useEffect(() => {
    if (hash === "#research-outputs" || hash === "#research-publications") {
      document.getElementById(hash.slice(1))?.scrollIntoView({ block: "start" });
    }
  }, [hash, research]);
  const areas = project.researchAreas?.length ? project.researchAreas : project.researchField ? [project.researchField] : [];
  const date = new Intl.DateTimeFormat(language, { dateStyle: "medium" });
  const createdDate = project.createdAt ? new Date(project.createdAt) : null;
  const completedDate = research?.completedAt ? new Date(research.completedAt) : null;
  const rosterGroups = research ? [
    { title: vi ? "Thành viên dự án" : "Project members", people: research.team.filter(person => person.role !== "MENTOR" && person.role !== "FORMER_MENTOR") },
    { title: vi ? "Giảng viên hướng dẫn" : "Research mentors", people: research.team.filter(person => person.role === "MENTOR" || person.role === "FORMER_MENTOR") },
  ] : [];
  return (
    <main className="mx-auto max-w-3xl space-y-6 py-4 sm:py-7 [overflow-wrap:anywhere]" data-no-i18n>
      <header className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Globe2 className="size-4" aria-hidden />
          <span>{project.visibility === "PUBLIC_SUMMARY" ? t("Public project summary") : vi ? "Dự án nghiên cứu công khai" : "Public research project"}</span>
          <span className="project-status-tag" data-status={project.status}>{t(PROJECT_STATUS_LABELS[project.status] ?? project.status)}</span>
          {createdDate && !Number.isNaN(createdDate.getTime()) && (
            <time dateTime={project.createdAt}>{date.format(createdDate)}</time>
          )}
          {completedDate && !Number.isNaN(completedDate.getTime()) && (
            <><span aria-hidden>–</span><time dateTime={research!.completedAt!}>{date.format(completedDate)}</time></>
          )}
        </div>
        <h1 className="font-display text-2xl font-semibold tracking-tight sm:text-3xl">{project.title}</h1>
        {areas.length > 0 && <p className="text-sm text-muted-foreground">{areas.map(area => t(area)).join(" · ")}</p>}
      </header>

      <ResearchSection title={vi ? "Tổng quan nghiên cứu" : "Research overview"}>
        <p className="whitespace-pre-wrap text-sm leading-6">{project.publicSummary}</p>
        {research?.keywords.length ? <p className="text-sm text-muted-foreground">{research.keywords.join(" · ")}</p> : null}
        {research?.objectives.length ? <div className="space-y-1"><h3 className="text-sm font-medium">{vi ? "Mục tiêu nghiên cứu" : "Research objectives"}</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm">{research.objectives.map((item, index) => <li key={index}>{item}</li>)}</ul></div> : null}
        {research?.questions.length ? <div className="space-y-1"><h3 className="text-sm font-medium">{vi ? "Câu hỏi nghiên cứu" : "Research questions"}</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm">{research.questions.map((item, index) => <li key={index}>{item}</li>)}</ul></div> : null}
      </ResearchSection>
      {research && (research.team.length > 0 || research.teamCounts) && <ResearchSection title={vi ? "Nhóm nghiên cứu" : "Research team"}>
        {research.teamCounts && <ResearchTeamCounts value={research.teamCounts} />}
        {rosterGroups.filter(group => group.people.length > 0).map(group => <div key={group.title} className="space-y-1">
          <h3 className="text-sm font-medium">{group.title}</h3>
          <ul className="grid gap-3 sm:grid-cols-2">{group.people.map(person => (
          <li key={person.href} className="flex min-w-0 items-start gap-3 py-2">
            <span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted text-xs">
              <AvatarImage src={person.avatarUrl} fallback={person.name.trim().slice(0, 1)} />
            </span>
            <div className="min-w-0">
              <Link to={person.href} className="text-sm font-medium underline-offset-4 hover:underline">{person.name}</Link>
              <p className="text-xs text-muted-foreground">{researchRoleLabel(person.role, language)}</p>
              {person.creditRoles.length > 0 && <p className="mt-1 text-xs text-muted-foreground">{person.creditRoles.map(role => formatCreditRole(role as CreditRole, language)).join(" · ")}</p>}
            </div>
          </li>
        ))}</ul>
        </div>)}
      </ResearchSection>}
      {research?.outputs.length ? <ResearchSection id="research-outputs" title={vi ? "Sản phẩm nghiên cứu" : "Research outputs"}>
        <div className="divide-y divide-border/60">{research.outputs.map(item => <ResearchOutputRow key={item.id} item={item} />)}</div>
      </ResearchSection> : null}
      {research?.publications.length ? <ResearchSection id="research-publications" title={vi ? "Công bố và tài liệu học thuật" : "Scholarly publications and related works"}>
        <div className="divide-y divide-border/60">{research.publications.map(item => <PublicationRow key={item.id} item={item} />)}</div>
      </ResearchSection> : null}
      {research?.outcomes && <ResearchSection title={vi ? "Tổng kết kết quả" : "Research outcomes"}>
        <p className="whitespace-pre-wrap text-sm leading-6">{research.outcomes}</p>
      </ResearchSection>}
    </main>
  );
}
