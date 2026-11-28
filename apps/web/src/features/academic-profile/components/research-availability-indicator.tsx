import { useI18n } from "@/i18n";
import { resolveResearchAvailability } from "../utils/academic-identity-presentation";

export function ResearchAvailabilityIndicator({ role, collaboration, mentoring, review }: { role: string; collaboration: boolean; mentoring: boolean; review: boolean }) {
  const { t } = useI18n();
  const states = resolveResearchAvailability(role, { collaboration, mentoring, review });
  return <div aria-label={t("academicIdentity.availability")} className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs leading-5 text-muted-foreground sm:text-[13px]">
    {states.length ? states.slice(0, 2).map(state => <span key={state} className="inline-flex min-w-0 items-center gap-2"><span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-600 dark:bg-emerald-400" /><span>{t(`academicIdentity.availability.${state}`)}</span></span>) : <span>{t("academicIdentity.availability.closed")}</span>}
  </div>;
}
