import { Link, useLocation } from "react-router-dom";
import type { ContributionArtifactLink, ResolvedContributionArtifactRef, WorkContribution } from "@trend/shared-types";
import { useI18n } from "@/i18n";
import { WorkspaceArtifactLink, projectSectionHref } from "./workspace-common";
import { useWorkspaceResource } from "../hooks/use-workspace";
import { contributionsApi } from "../api/contributions.api";
import { mentorWorkspaceDestination } from "../utils/mentor-workspace-navigation";

export function ContributionWritingEvidenceLink({ projectId, evidence }: { projectId: string; evidence?: WorkContribution["writingEvidence"] }) {
  const { t } = useI18n();
  if (!evidence) return null;
  const params = new URLSearchParams({ snapshot: evidence.snapshotId });
  if (evidence.fileId) params.set("file", evidence.fileId);
  if (evidence.line) params.set("line", String(evidence.line));
  return <Link className="coord-inline-link" to={`/projects/${encodeURIComponent(projectId)}/manuscripts/${encodeURIComponent(evidence.manuscriptId)}?${params}`}>{t(evidence.fileId ? "Open saved source file" : "Open writing evidence version")}</Link>;
}

function ResearchReviewReference({ projectId, link }: { projectId: string; link: ContributionArtifactLink }) {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const resource = useWorkspaceResource(projectId, "research-artifact", () => contributionsApi.artifact(projectId, link), link);
  if (resource.isError) return <span>{t("Artifact unavailable or removed")}</span>;
  if (!resource.data) return <span>{t("Loading...")}</span>;
  if (resource.data.content) return <details><summary>{t("researchContribution.openEvidence")}</summary><strong>{resource.data.title}</strong><p className="contribution-prose">{resource.data.content}</p></details>;
  if (!resource.data.href) return <span>{t("Artifact unavailable or removed")}</span>;
  return <Link className="coord-inline-link" to={pathname==="/mentor-workspace"?mentorWorkspaceDestination(resource.data.href):resource.data.href}>{t("researchContribution.openEvidence")}</Link>;
}

export function ContributionArtifactReference({
  projectId,
  link,
  detail,
  compactLabel = false,
}: {
  projectId: string;
  link: ContributionArtifactLink | null;
  detail?: ResolvedContributionArtifactRef | null;
  compactLabel?: boolean;
}) {
  const { t } = useI18n();
  if (!link) return null;
  if (["SUBMISSION", "SUBMISSION_REVISION", "HUMAN_REVIEW", "SYNTHESIS", "RESEARCH_DECISION", "PROJECT_ACTIVITY", "MENTOR_FEEDBACK", "RESEARCH_OUTPUT_VERSION"].includes(link.kind)) return <ResearchReviewReference projectId={projectId} link={link} />;
  if (detail && !detail.available) {
    return (
      <span className="coord-chip coord-status-disputed" title={detail.label ?? t("Artifact unavailable or removed from project")}>
        {link.kind}: {t("Artifact unavailable or removed")}
      </span>
    );
  }
  return link.kind === "TASK" ? (
    <Link className="coord-inline-link" to={projectSectionHref(projectId, "tasks", { task: link.id })}>
      {t(compactLabel ? "researchContribution.openEvidence" : "Related task")}
    </Link>
  ) : (
    <WorkspaceArtifactLink
      projectId={projectId}
      link={link as import("@trend/shared-types").WorkspaceLink}
      label={compactLabel ? t("researchContribution.openEvidence") : undefined}
    />
  );
}
