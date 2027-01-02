import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeft, Lock } from "lucide-react";

import { PageHeader } from "@/components/page-header";
import { PersonalContributionProfile } from "@/features/projects/components/personal-contribution-profile";
import { useI18n } from "@/i18n";

export function PersonalContributionsPage() {
  const { t } = useI18n();
  const [searchParams] = useSearchParams();
  const projectId = searchParams.get("projectId")?.trim() || undefined;

  return (
    <div className="mx-auto w-full max-w-5xl min-w-0 pb-12">
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-medium text-muted-foreground">
        <Link to="/projects" className="inline-flex items-center gap-1.5 hover:text-foreground">
          <ArrowLeft aria-hidden className="size-3.5" />
          <span>{t("contributions.backToProjects")}</span>
        </Link>
        <Link to="/profile?tab=contributions" className="hover:text-foreground">
          {t("contributions.openInProfile")}
        </Link>
        {projectId && (
          <Link to="/academics/contributions" className="text-primary hover:underline">
            {t("contributions.viewAllProjects")}
          </Link>
        )}
      </div>

      <PageHeader
        title="contributions.personalPageTitle"
        description="contributions.personalPageDescription"
      />

      <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-border/80 bg-muted/30 px-4 py-3 text-xs text-muted-foreground">
        <Lock className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
        <span>{t("contributions.personalPrivacyNote")}</span>
      </div>

      <PersonalContributionProfile
        key={projectId ?? "global"}
        scope={projectId ? "project" : "global"}
        projectId={projectId}
        embedded
      />
    </div>
  );
}
