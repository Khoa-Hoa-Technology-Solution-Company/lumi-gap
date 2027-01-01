import type { OverallAcademicAssessment } from "@trend/shared-types";
import { useI18n } from "@/i18n";

const outcomes = [
  { value: "COMMENT", label: "comment" },
  { value: "COMPLETE", label: "complete" },
  { value: "CHANGES", label: "changes" },
  { value: "APPROVE", label: "approve" },
] as const;

export function MentorReviewOutcome({ commentOnly, assessment, disabled, allowCommentOnly = true, allowApproval = true, onChange }: {
  commentOnly: boolean;
  assessment?: OverallAcademicAssessment;
  disabled: boolean;
  allowCommentOnly?: boolean;
  allowApproval?: boolean;
  onChange: (commentOnly: boolean, assessment?: OverallAcademicAssessment) => void;
}) {
  const { t } = useI18n();
  const selected = commentOnly ? "COMMENT" : assessment === "STRONG" ? "APPROVE" : assessment === "COMPLETE" ? "COMPLETE" : assessment ? "CHANGES" : "";
  return (
    <fieldset className="space-y-2" disabled={disabled}>
      <legend className="text-sm font-semibold">{t("mentorWorkspace.outcome")}</legend>
      {outcomes.filter(option => (allowCommentOnly || option.value !== "COMMENT") && (allowApproval || option.value !== "APPROVE")).map(option => (
        <div key={option.value} className="space-y-1">
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input type="radio" name="mentor-feedback-outcome" value={option.value} checked={selected === option.value}
              className="accent-primary"
              onChange={() => onChange(option.value === "COMMENT", option.value === "APPROVE" ? "STRONG" : option.value === "CHANGES" ? "MINOR_REVISION" : option.value === "COMPLETE" ? "COMPLETE" : undefined)} />
            {t("mentorWorkspace.outcome." + option.label)}
          </label>
        </div>
      ))}
    </fieldset>
  );
}
