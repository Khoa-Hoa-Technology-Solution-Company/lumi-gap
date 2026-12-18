import { useId, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { feedbackRequiresAction, isFeedbackItemComplete, scientificIntegrityChecks, type RequiredRevisionInput } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/i18n";
import { localizeIntegrityTitle } from "@/features/reviews/system-rubric-i18n";

const priorities = ["MAJOR", "MINOR", "SUGGESTION"] as const;

export function ReviewFeedbackItems({ items, disabled, criteria, getPage, onChange, onOpenCriterion, scope, canSetAction = false, startEditingIndex, canEditQuotation = false, takeCriterionComment, newItemsRequireAction = false, compactEditor = false }: {
  items: RequiredRevisionInput[];
  disabled: boolean;
  criteria: Array<{ key: string; title: string }>;
  getPage?: () => number | undefined;
  onChange: (update: (items: RequiredRevisionInput[]) => RequiredRevisionInput[]) => void;
  onOpenCriterion?: (key: string) => void;
  scope?: Pick<RequiredRevisionInput, "criterionKey" | "integrityCheckKey">;
  canSetAction?: boolean;
  startEditingIndex?: number;
  canEditQuotation?: boolean;
  takeCriterionComment?: () => string;
  newItemsRequireAction?: boolean;
  compactEditor?: boolean;
}) {
  const { t, language } = useI18n();
  const groupId = useId();
  const visibleItems = items.map((item, index) => ({ item, index })).filter(({ item }) =>
    (!scope?.criterionKey || item.criterionKey === scope.criterionKey)
    && (!scope?.integrityCheckKey || item.integrityCheckKey === scope.integrityCheckKey),
  );
  const [editing, setEditing] = useState<number | null>(() =>
    startEditingIndex ?? visibleItems.find(({ item }) => !item.description.trim())?.index ?? null,
  );

  function updateItem(index: number, patch: Partial<RequiredRevisionInput>) {
    onChange(current => current.map((item, position) => position === index ? { ...item, ...patch } : item));
  }

  function removeItem(index: number) {
    onChange(current => current.filter((_, position) => position !== index));
    setEditing(current => current === index ? null : current !== null && current > index ? current - 1 : current);
  }

  return (
    <section id={scope ? undefined : "review-feedback-items"} className="space-y-3" aria-labelledby={groupId} tabIndex={scope ? undefined : -1}>
      <div className="flex items-center justify-between gap-3">
        <h2 id={groupId} className="text-sm font-semibold">{t("reviewWorkspace.feedbackFirst.issuesTitle")}</h2>
        {!disabled && (
          <Button type="button" variant="outline" size="sm" disabled={items.length >= 30 || (editing !== null && !items[editing]?.description.trim())} onClick={() => {
            setEditing(items.length);
            onChange(current => [...current, { description: "", priority: "MINOR", requiresAction: canSetAction ? newItemsRequireAction : undefined, ...scope }]);
          }}>
            <Plus size={14} aria-hidden="true" className="mr-1" />
            {t("reviewWorkspace.feedbackFirst.addIssue")}
          </Button>
        )}
      </div>
      {visibleItems.length === 0 && !scope && <p className="text-sm text-muted-foreground">{t("reviewWorkspace.feedbackFirst.emptyIssues")}</p>}
      {visibleItems.map(({ item, index }) => {
        const criterion = criteria.find(row => row.key === item.criterionKey);
        const check = scientificIntegrityChecks.find(row => row.key === item.integrityCheckKey);
        const active = !disabled && editing === index;
        const priorityField = (
          <label className={compactEditor ? "flex flex-wrap items-center gap-2 text-sm" : "block space-y-1 text-sm"}>
            <span>{t(compactEditor ? "reviewWorkspace.feedbackItemPriority" : "reviewWorkspace.feedbackFirst.severityLabel")}</span>
            <select value={item.priority} onChange={event => updateItem(index, {
              priority: event.target.value as RequiredRevisionInput["priority"],
              ...(canSetAction ? { requiresAction: feedbackRequiresAction(item) } : {}),
            })} className={compactEditor ? "h-9 rounded-md border bg-background px-2" : "block h-9 w-full rounded-md border bg-background px-2"}>
              {priorities.map(priority => <option key={priority} value={priority}>{t(`reviewWorkspace.feedbackItemSeverity.${priority}`)}</option>)}
            </select>
          </label>
        );
        return (
          <div key={index} className="space-y-2 border-t pt-3">
            {active ? (
              <>
                <label className="block space-y-1 text-sm">
                  <span>{t(compactEditor && newItemsRequireAction ? "Required change" : "reviewWorkspace.feedbackFirst.itemContent")}</span>
                  <textarea autoFocus maxLength={5000} value={item.description} onChange={event => updateItem(index, { description: event.target.value })} className="min-h-20 w-full rounded-md border bg-background px-3 py-2 focus-visible:ring-2 focus-visible:ring-ring" />
                </label>
                {takeCriterionComment && !item.description.trim() && (
                  <button type="button" className="rw-text-action"
                    onClick={() => updateItem(index, { description: takeCriterionComment() })}>
                    {t("reviewWorkspace.moveCriterionComment")}
                  </button>
                )}
                {compactEditor ? priorityField : <details className="space-y-2 text-sm">
                  <summary className="cursor-pointer font-medium text-muted-foreground">{t("reviewWorkspace.feedbackEvidence")}</summary>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {priorityField}
                    <label className="block space-y-1 text-sm">
                      <span>{t("reviewWorkspace.feedbackFirst.locatorLabel")}</span>
                      <Input value={item.locator ?? ""} maxLength={500} onChange={event => updateItem(index, { locator: event.target.value })} placeholder={t("reviewWorkspace.feedbackFirst.locatorPlaceholder")} />
                    </label>
                  </div>
                  {getPage && <Button type="button" size="sm" variant="outline" onClick={() => {
                    const page = getPage();
                    if (page) updateItem(index, { locator: t("reviewWorkspace.feedbackFirst.currentPage", { page }) });
                  }}>{t("reviewWorkspace.feedbackFirst.useCurrentPage")}</Button>}
                  {canSetAction && (
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={feedbackRequiresAction(item)} onChange={event => updateItem(index, { requiresAction: event.target.checked })} />
                      {t("reviewWorkspace.feedbackFirst.requiresAction")}
                    </label>
                  )}
                  {!scope && criteria.length > 0 && (
                    <label className="block space-y-1">
                      <span>{t("reviewWorkspace.feedbackFirst.criterionLabel")}</span>
                      <select value={item.criterionKey ?? ""} className="block h-9 w-full rounded-md border bg-background px-2" onChange={event => updateItem(index, { criterionKey: event.target.value || undefined })}>
                        <option value="">{t("reviewWorkspace.revisions.allCriteriaOption")}</option>
                        {criteria.map(row => <option key={row.key} value={row.key}>{row.title}</option>)}
                      </select>
                    </label>
                  )}
                  {canEditQuotation ? (
                    <label className="block space-y-1">
                      <span>{t("Exact quoted excerpt (optional)")}</span>
                      <Input value={item.quotation ?? ""} maxLength={5000} onChange={event => updateItem(index, { quotation: event.target.value })} />
                    </label>
                  ) : item.quotation ? <blockquote className="whitespace-pre-wrap break-words text-muted-foreground">{item.quotation}</blockquote> : null}
                </details>}
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" size="sm" variant="ghost" disabled={!isFeedbackItemComplete(item)} onClick={() => setEditing(null)}>{t("Done")}</Button>
                  <Button type="button" size="icon" variant="ghost" aria-label={t("reviewWorkspace.feedbackFirst.removeItem")} onClick={() => removeItem(index)}><Trash2 size={14} /></Button>
                </div>
              </>
            ) : (
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 text-sm">
                  <p className="text-xs text-muted-foreground">
                    {[t(`reviewWorkspace.feedbackItemSeverity.${item.priority}`), item.locator, criterion?.title, check && localizeIntegrityTitle(check.title, language)].filter(Boolean).join(" · ")}
                  </p>
                  <p className="mt-1 whitespace-pre-wrap break-words">{item.description}</p>
                  {canSetAction && <p className="mt-1 text-xs text-muted-foreground">{t(feedbackRequiresAction(item) ? "reviewWorkspace.feedbackFirst.requiresAction" : "reviewWorkspace.feedbackFirst.feedbackOnlyItem")}</p>}
                </div>
                <div className="flex flex-wrap justify-end gap-1">
                  {criterion && onOpenCriterion && <Button type="button" size="sm" variant="ghost" onClick={() => onOpenCriterion(criterion.key)}>
                    {t("reviewWorkspace.summary.jumpToCriterion")}
                  </Button>}
                  {!disabled && <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(index)}>{t("Edit")}</Button>}
                  {!disabled && <Button type="button" size="icon" variant="ghost" aria-label={t("reviewWorkspace.feedbackFirst.removeItem")} onClick={() => removeItem(index)}><Trash2 size={14} /></Button>}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}
