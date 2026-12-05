import type { MentorReviewOutcome as Outcome, ReviewRevisionSeverity } from "@trend/shared-types";
import { useI18n } from "@/i18n";

const outcomes: Outcome[] = ["SEND_FEEDBACK", "REQUEST_RESUBMISSION", "INTERNAL_APPROVAL"];

export function MentorReviewOutcome({ value, disabled, canApprove, onChange, revisionSeverity = "MINOR_REVISION", onRevisionSeverityChange }: {
  value?: Outcome;
  disabled: boolean;
  canApprove: boolean;
  onChange: (outcome: Outcome) => void;
  revisionSeverity?: ReviewRevisionSeverity;
  onRevisionSeverityChange?: (severity: ReviewRevisionSeverity) => void;
}) {
  const { t } = useI18n();
  return (
    <fieldset id="review-decision-section" className="space-y-3 border-t pt-4" disabled={disabled}>
      <legend className="text-sm font-semibold">{t("reviewWorkspace.finalDecision")}</legend>
      <div className="grid gap-2">
        {outcomes.filter(outcome => canApprove || outcome !== "INTERNAL_APPROVAL").map(outcome => (
          <div key={outcome}>
            <label className="flex cursor-pointer items-start gap-2 text-sm">
              <input type="radio" name="mentor-review-outcome" value={outcome} checked={value === outcome}
                className="mt-0.5 accent-primary" onChange={() => onChange(outcome)} />
              <span className="min-w-0">
                <span className="block text-sm font-medium">{t("reviewWorkspace.outcome." + outcome)}</span>
                {value === outcome && <span className="block text-xs leading-5 text-muted-foreground">{t("reviewWorkspace.outcome." + outcome + "_HINT")}</span>}
              </span>
            </label>
            {outcome === "REQUEST_RESUBMISSION" && value === outcome && onRevisionSeverityChange && (
              <details className="ml-5 mt-2 space-y-2 text-sm">
                <summary className="cursor-pointer text-muted-foreground">{t("reviewWorkspace.resubmitOptions")}</summary>
                <label className="flex flex-wrap items-center gap-2">
                  {t("reviewWorkspace.revisionSeverity")}
                  <select className="h-9 rounded-md border bg-background px-2" value={revisionSeverity}
                    onChange={event => onRevisionSeverityChange(event.target.value as ReviewRevisionSeverity)}>
                    <option value="MINOR_REVISION">{t("reviewWorkspace.revisionSeverity.minor")}</option>
                    <option value="MAJOR_REVISION">{t("reviewWorkspace.revisionSeverity.major")}</option>
                  </select>
                </label>
              </details>
            )}
          </div>
        ))}
      </div>
    </fieldset>
  );
}
