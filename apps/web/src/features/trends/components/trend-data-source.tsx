import { AlertTriangle, Database, Info } from "lucide-react";
import type { TrendDataSource, TrendScopeNotice } from "@trend/shared-types";
import { useI18n } from "@/i18n";
import { ignoredFilterLabel } from "../trend-source";

/** Says where the numbers come from. Renders nothing when the backend does not
 *  report a source (older API responses). */
export function DataSourceBadge({ source, className = "" }: { source?: TrendDataSource; className?: string }) {
  const { t } = useI18n();
  if (!source) return null;
  const openalex = source === "openalex";
  const tone = openalex
    ? "bg-primary-soft text-foreground-2"
    : "bg-apricot-soft text-foreground";
  return (
    <span
      role={openalex ? undefined : "status"}
      title={openalex
        ? t("Counts come from OpenAlex aggregate queries over every indexed work, not from the local corpus.")
        : t("OpenAlex could not be reached, so these numbers come from the smaller local corpus and may be incomplete.")}
      className={`inline-flex items-center gap-1.5 rounded-pill px-2.5 py-1 text-xs font-medium select-none ${tone} ${className}`}
    >
      {openalex ? <Database className="h-3 w-3 shrink-0" /> : <AlertTriangle className="h-3 w-3 shrink-0" />}
      {openalex ? t("Data: OpenAlex (whole database)") : t("Data: local corpus (OpenAlex unavailable)")}
    </span>
  );
}

/** Lists the Data Scope filters the data source could not apply. */
export function ScopeNotice({ notice, className = "" }: { notice?: TrendScopeNotice; className?: string }) {
  const { t } = useI18n();
  const items = notice?.ignoredFilters ?? [];
  if (items.length === 0) return null;
  return (
    <div
      role="status"
      className={`flex items-start gap-2 rounded-xl bg-apricot-soft px-3 py-2.5 text-xs text-foreground ${className}`}
    >
      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
      <div className="space-y-1">
        <p className="font-medium">{t("These Data Scope filters are not applied to the OpenAlex counts:")}</p>
        <ul className="space-y-0.5 text-foreground-2">
          {items.map((item) => (
            <li key={`${item.filter}:${item.values.join("|")}`}>
              <strong>{t(ignoredFilterLabel(item.filter))}</strong>: {item.values.join(", ")} — {item.reason}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
