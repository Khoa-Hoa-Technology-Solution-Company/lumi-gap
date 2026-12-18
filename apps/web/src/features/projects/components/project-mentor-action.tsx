import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";

/** Navigate to the canonical mentor conversation; never grant or copy artifact access. */
export function ProjectMentorAction({ projectId, artifact }: { projectId: string; artifact?: { kind: string; id: string } }) {
  const { t } = useI18n();
  const query = new URLSearchParams({ tab: "support", view: "mentors", guidance: "1", guidanceCompose: "1", ...(artifact ? { guidanceKind: artifact.kind, guidanceResource: artifact.id } : {}) });
  return <div className="my-3 flex flex-wrap items-center gap-x-3 gap-y-1" data-no-i18n>
    <Button asChild size="sm" variant="outline"><Link to={`/projects/${encodeURIComponent(projectId)}?${query}`}>{t("mentorGuidance.contextual")}</Link></Button>
    <p className="max-w-prose text-xs text-muted-foreground">{t("mentorGuidance.shareHint")}</p>
  </div>;
}
