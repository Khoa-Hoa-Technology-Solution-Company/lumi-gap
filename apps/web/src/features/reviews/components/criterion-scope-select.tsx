import type { ReviewCriterionScopeStatus } from "@trend/shared-types";
import { useId } from "react";
import { useI18n } from "@/i18n";

const scopeStatuses = ["OUTSIDE_SCOPE", "INSUFFICIENT_EVIDENCE"] as const;

export function CriterionScopeSelect({ value, disabled, onChange }: {
  value?: ReviewCriterionScopeStatus;
  disabled: boolean;
  onChange: (value: ReviewCriterionScopeStatus | undefined) => void;
}) {
  const { t } = useI18n();
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-xs font-medium text-foreground">{t("reviewWorkspace.scopedRubric.criterionScope")}</label>
      <select
        id={id}
        className="block min-h-9 w-full rounded-md border bg-background px-2 text-sm font-normal"
        value={value ?? ""}
        disabled={disabled}
        onChange={event => onChange(scopeStatuses.find(status => status === event.target.value))}
      >
        <option value="">{t("reviewWorkspace.scopedRubric.withinScope")}</option>
        {scopeStatuses.map(status => (
          <option key={status} value={status}>{t(`reviewWorkspace.scopedRubric.${status}`)}</option>
        ))}
      </select>
    </div>
  );
}
