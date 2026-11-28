import type { MouseEventHandler } from "react";
import { Link } from "react-router-dom";
import type { ManuscriptFeedbackSummary } from "@trend/shared-types";
import { useI18n } from "@/i18n";

const feedbackLabels: Record<ManuscriptFeedbackSummary["status"], string> = {
  PENDING: "Mentor feedback pending",
  RESPONDED: "Mentor feedback received",
  RESOLVED: "Mentor feedback addressed",
  ENDED: "Mentor relationship ended",
};

export function ManuscriptFeedbackLink({ projectId, manuscriptId, feedback, onClick }: {
  projectId: string; manuscriptId: string; feedback: ManuscriptFeedbackSummary;
  onClick?: MouseEventHandler<HTMLAnchorElement>;
}) {
  const { t } = useI18n();
  return <Link className="writing-feedback-link" data-feedback-status={feedback.status} onClick={onClick} to={`/projects/${projectId}/manuscripts/${manuscriptId}?snapshot=${feedback.snapshotId}`}>
    <span className="writing-feedback-dot" aria-hidden="true" />
    <span>{t(feedbackLabels[feedback.status])}</span>
    <span className="writing-feedback-sep" aria-hidden="true">·</span>
    <span className="writing-feedback-snapshot">{feedback.snapshotLabel}</span>
  </Link>;
}
