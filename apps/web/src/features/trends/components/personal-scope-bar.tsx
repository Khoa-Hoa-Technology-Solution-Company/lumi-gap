import { Link } from "react-router-dom";
import type { TrendListScope, TrendPersonalScope } from "@trend/shared-types";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useI18n } from "@/i18n";

export interface PersonalScopeBarProps {
  /** What the list shows now. */
  value: TrendListScope;
  onChange: (value: TrendListScope) => void;
  /** undefined while loading or when the request failed. */
  personal?: TrendPersonalScope;
}

/** Switch between the topics of the reader's academic profile and the whole IT scope, with what the choice covers. */
export function PersonalScopeBar({ value, onChange, personal }: PersonalScopeBarProps) {
  const { t } = useI18n();
  const status = personal?.status;
  // The server shows the whole scope when a profile cannot narrow it, so the switch must not claim otherwise.
  const cannotNarrow = status !== undefined && status !== "matched";
  const shown: TrendListScope = cannotNarrow ? "all" : value;
  const unmatched = personal?.unmatched.length ? t("Trends scope unmatched", { fields: personal.unmatched.join(", ") }) : null;

  const lines: string[] = [];
  if (status === "matched" && shown === "mine") {
    lines.push(t("Trends scope mine summary", { fields: personal!.fields.join(", ") }), t("Trends scope mine basis"));
    if (unmatched) lines.push(unmatched);
  } else if (status === "too_few") lines.push(t("Trends scope too few"));
  else if (status === "no_profile") lines.push(t("Trends scope no profile"));
  else if (status === "unavailable") lines.push(t("Trends scope unavailable"));
  const canEdit = lines.length > 0 && status !== "unavailable";

  return (
    <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4" data-no-i18n data-testid="trends-scope-bar">
      <SegmentedControl<TrendListScope>
        className="shrink-0 self-start"
        aria-label={t("Trends scope label")}
        value={shown}
        onValueChange={onChange}
        options={[
          { value: "mine", label: t("Trends scope mine"), disabled: cannotNarrow },
          { value: "all", label: t("Trends scope all") },
        ]}
      />
      {lines.length > 0 && (
        <p className="min-w-0 text-sm leading-relaxed text-muted-foreground" aria-live="polite">
          {lines.join(" ")}
          {canEdit && (
            <>
              {" "}
              <Link to="/profile" className="whitespace-nowrap font-medium text-primary underline-offset-4 hover:underline">{t("Trends scope edit fields")}</Link>
            </>
          )}
        </p>
      )}
    </div>
  );
}
