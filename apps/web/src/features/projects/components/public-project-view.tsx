import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Compass, FileText, Globe2, ShieldCheck } from "lucide-react";
import type { IProject } from "@trend/shared-types";
import { Badge } from "@/components/ui/badge";
import { useI18n } from "@/i18n";
import "../research-plan.css";

const STATUS_LABELS: Record<IProject["status"], string> = {
  PLANNING: "Planning",
  ACTIVE: "Active",
  ON_HOLD: "On hold",
  COMPLETED: "Completed",
  ARCHIVED: "Archived",
};

export function PublicProjectView({ project }: { project: IProject }) {
  const { t, language } = useI18n();
  const summary = (project.publicSummary ?? project.description ?? "").trim();
  const readme = (project.publicReadme ?? "").trim();
  const showSeparateSummary = Boolean(summary) && (!readme || summary !== readme);
  const areas = project.researchAreas?.length
    ? project.researchAreas
    : project.researchField
      ? [project.researchField]
      : [];

  return (
    <div className="space-y-5" data-no-i18n>
      <section className="rounded-[10px] border border-border bg-[hsl(var(--content-bg))] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Badge variant="secondary" className="gap-1.5 font-medium">
            <Globe2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t("Public project summary")}</span>
          </Badge>
          <span className="project-status-tag" data-status={project.status}>
            {t(STATUS_LABELS[project.status] ?? project.status)}
          </span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">
            {t("Created")}: {new Date(project.createdAt).toLocaleDateString(language)}
          </span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">
            {t("Updated")}: {new Date(project.updatedAt).toLocaleDateString(language)}
          </span>
        </div>

        <div className="space-y-2">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground leading-snug break-words">
            {project.title}
          </h1>
          {showSeparateSummary ? (
            <p className="max-w-3xl whitespace-pre-wrap text-sm leading-6 text-foreground/90 [overflow-wrap:anywhere]">
              {summary}
            </p>
          ) : null}
        </div>

        {areas.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {areas.map(area => (
              <span key={area} className="project-detail-scope">
                <Compass className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{t(area)}</span>
              </span>
            ))}
          </div>
        ) : null}
      </section>

      {readme ? (
        <section className="project-about project-readme" aria-label={t("Project introduction")}>
          <header className="project-readme-toolbar">
            <span className="project-readme-filename">
              <FileText size={16} aria-hidden="true" />
              README.md
            </span>
          </header>
          <article className="project-readme-content about-project-story">
            <Markdown
              remarkPlugins={[remarkGfm]}
              components={{
                a: ({ href, children }) => (
                  <a
                    href={href}
                    rel="noopener noreferrer"
                    target={href?.startsWith("http") ? "_blank" : undefined}
                  >
                    {children}
                  </a>
                ),
                img: ({ src, alt }) =>
                  src ? <img src={src} alt={alt ?? ""} loading="lazy" referrerPolicy="no-referrer" /> : null,
                table: ({ children }) => (
                  <div className="project-readme-table">
                    <table>{children}</table>
                  </div>
                ),
              }}
            >
              {readme}
            </Markdown>
          </article>
        </section>
      ) : null}

      <div className="flex items-start gap-2.5 rounded-lg border border-border/80 bg-muted/30 px-4 py-3 text-xs leading-5 text-muted-foreground">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        <p>{t("Papers, member details, reports, candidate gaps, contributions and chat are available only to current project members.")}</p>
      </div>
    </div>
  );
}
