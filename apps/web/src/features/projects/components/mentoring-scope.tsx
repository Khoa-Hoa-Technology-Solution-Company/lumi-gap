import { MENTOR_SUPPORT_AREAS, type NeedScopeConfirmation, type NeedScopeConfirmationResponse, type SharedResearchNeed } from "@trend/shared-types";
import { useI18n } from "@/i18n";

export const mentoringScopeResponses = ["CAN_SUPPORT", "NEEDS_DISCUSSION", "OUTSIDE_SCOPE"] as const;
const labels: Record<NeedScopeConfirmationResponse, { vi: string; en: string }> = {
  CAN_SUPPORT: { vi: "Có thể hỗ trợ", en: "Can support" },
  NEEDS_DISCUSSION: { vi: "Cần trao đổi thêm", en: "Needs discussion" },
  OUTSIDE_SCOPE: { vi: "Ngoài phạm vi", en: "Outside scope" },
};

export function MentoringScopeSelect({ title, description, value, onChange }: {
  title: string;
  description?: string;
  value?: NeedScopeConfirmationResponse;
  onChange: (response: NeedScopeConfirmationResponse | undefined) => void;
}) {
  const { language } = useI18n();
  const vi = language === "vi";
  return <label className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 py-2.5 text-sm">
    <span className="min-w-0 flex-1 basis-48">
      <span className="block font-medium">{title}</span>
      {description && description !== title && <span className="block text-xs leading-5 text-muted-foreground">{description}</span>}
    </span>
    <select className="h-8 max-w-full rounded-md border border-input bg-background px-2 text-xs" value={value ?? ""}
      onChange={event => onChange(mentoringScopeResponses.find(response => response === event.target.value))}>
      <option value="">{vi ? "Chưa phản hồi" : "No response"}</option>
      {mentoringScopeResponses.map(response => <option key={response} value={response}>{labels[response][vi ? "vi" : "en"]}</option>)}
    </select>
  </label>;
}

export function MentoringScopeSummary({ answers = [], sharedNeeds = [], sharedSupportAreas = [], agreedSupportAreas = [] }: {
  answers?: NeedScopeConfirmation[];
  sharedNeeds?: SharedResearchNeed[];
  sharedSupportAreas?: string[];
  agreedSupportAreas?: string[];
}) {
  const { language, t } = useI18n();
  const vi = language === "vi";
  const scopeId = (area: string) => `support-${area.toLowerCase()}`;
  const areaLabel = (area: string) => MENTOR_SUPPORT_AREAS.some(option => option.id === area) ? t(`supervisor.support.${area}`) : area;
  const areaById = new Map(sharedSupportAreas.map(area => [scopeId(area), area]));
  const items = new Map<string, { title: string; response?: NeedScopeConfirmationResponse }>(
    sharedSupportAreas.map(area => [scopeId(area), { title: areaLabel(area) }]),
  );
  for (const need of sharedNeeds) items.set(need.scopeId, { title: need.title });
  for (const area of agreedSupportAreas) items.set(scopeId(area), { title: areaLabel(area), response: "CAN_SUPPORT" });
  for (const answer of answers) {
    const area = areaById.get(answer.needId);
    items.set(answer.needId, { title: area ? areaLabel(area) : answer.needTitle, response: answer.response });
  }
  if (!items.size) return null;
  return <ul className="space-y-1 text-xs leading-5" data-no-i18n>
    {[...items].map(([id, item]) => <li key={id}><span className="font-medium">{item.title}</span> · {item.response ? labels[item.response][vi ? "vi" : "en"] : vi ? "Chưa thống nhất" : "Not agreed"}</li>)}
  </ul>;
}
