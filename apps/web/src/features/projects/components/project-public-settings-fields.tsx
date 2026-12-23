import { useId, useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { ArrowLeft, BookOpen, ChevronRight, Download, Loader2, Package } from "lucide-react";
import type { PublicProjectSettings } from "@trend/shared-types";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TabPanel, Tabs } from "@/components/ui/tabs";
import { useI18n } from "@/i18n";
import { researchOutcomesApi } from "../api/research-outcomes.api";
import { workspaceApi } from "../api/workspace.api";
import { useWorkspaceResource } from "../hooks/use-workspace";

export const defaultPublicSettings: PublicProjectSettings = {
  keywords: [], objectives: [], questions: [], outcomes: "", showTeamCounts: false, outputs: [], publications: [],
};

const researchTabs = [
  { value: "keywords", label: "projectPublic.keywords", prompt: "projectPublic.keywordsPrompt" },
  { value: "objectives", label: "projectPublic.objectives", prompt: "projectPublic.objectivesPrompt" },
  { value: "questions", label: "projectPublic.questions", prompt: "projectPublic.questionsPrompt" },
  { value: "outcomes", label: "projectPublic.outcomes", prompt: "projectPublic.outcomesPrompt" },
] as const;
type ResearchTab = (typeof researchTabs)[number]["value"];
type SharingTab = "outputs" | "publications";
type PublicSettingsPanel = "research" | "sharing";

interface PublicSettingsEditorProps {
  value: PublicProjectSettings;
  onChange: (value: PublicProjectSettings) => void;
  canEdit: boolean;
}

function PublicResearchEditor({
  projectId,
  projectKeywords = [],
  value,
  onChange,
  canEdit,
}: PublicSettingsEditorProps & { projectId: string; projectKeywords?: string[] }) {
  const { t, language } = useI18n();
  const vi = language === "vi";
  const id = useId();
  const [activeTab, setActiveTab] = useState<ResearchTab>("keywords");
  const [importing, setImporting] = useState(false);
  const tab = researchTabs.find(item => item.value === activeTab)!;
  const isSummary = activeTab === "outcomes";

  async function prefillFromPlan() {
    if (!canEdit || importing) return;
    setImporting(true);
    try {
      const plan = await workspaceApi.plan(projectId);
      const nextKeywords = value.keywords.length
        ? value.keywords
        : projectKeywords.map(k => k.trim().slice(0, 80)).filter(Boolean).slice(0, 10);
      const nextObjectives = value.objectives.length
        ? value.objectives
        : (plan.content.objectives ?? []).map(o => o.trim().slice(0, 300)).filter(Boolean).slice(0, 10);
      const nextQuestions = value.questions.length
        ? value.questions
        : (plan.content.questions ?? []).map(q => q.text.trim().slice(0, 300)).filter(Boolean).slice(0, 10);

      const added =
        (nextKeywords.length > value.keywords.length ? 1 : 0) +
        (nextObjectives.length > value.objectives.length ? 1 : 0) +
        (nextQuestions.length > value.questions.length ? 1 : 0);

      if (!added) {
        toast.info(
          vi
            ? "Các mục đang trống chưa có dữ liệu tương ứng trong Kế hoạch nghiên cứu."
            : "No additional keywords, objectives, or research questions found in the Research Plan.",
        );
        return;
      }

      onChange({
        ...value,
        keywords: nextKeywords,
        objectives: nextObjectives,
        questions: nextQuestions,
      });
      toast.success(
        vi
          ? "Đã điền sẵn từ Kế hoạch nghiên cứu. Hãy kiểm tra lại rồi bấm Lưu quyền riêng tư."
          : "Prefilled from the Research Plan. Review the text before saving.",
      );
    } catch {
      toast.error(vi ? "Không thể đọc Kế hoạch nghiên cứu lúc này." : "Could not load the Research Plan right now.");
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="space-y-4">
      {canEdit && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/30 px-3 py-2">
          <p className="text-xs text-muted-foreground">
            {vi
              ? "Điền nhanh từ khóa, mục tiêu và câu hỏi từ Kế hoạch nghiên cứu (chỉ lưu khi bạn xác nhận)."
              : "Prefill empty keywords, objectives, and questions from your Research Plan (saved only when you confirm)."}
          </p>
          <Button type="button" variant="outline" size="sm" className="h-7 shrink-0 gap-1.5 text-xs" disabled={importing} onClick={() => void prefillFromPlan()}>
            {importing ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Download className="h-3.5 w-3.5" aria-hidden="true" />}
            <span>{vi ? "Điền sẵn từ kế hoạch" : "Prefill from plan"}</span>
          </Button>
        </div>
      )}
      <Tabs idBase={id} label={t("projectPublic.researchTitle")} value={activeTab} onValueChange={setActiveTab}
        items={researchTabs.map(item => ({ value: item.value, label: t(item.label) }))} className="gap-4" />
      <TabPanel idBase={id} value={activeTab} className="space-y-4">
        <fieldset disabled={!canEdit} className="min-w-0 space-y-4">
          <div className="space-y-2">
            <Label htmlFor={id + "-text"}>{t(tab.label)}</Label>
            <textarea
              key={activeTab}
              id={id + "-text"}
              className="project-form-textarea min-h-28"
              rows={4}
              placeholder={t(tab.prompt)}
              aria-describedby={id + "-hint"}
              maxLength={isSummary ? 2000 : undefined}
              value={activeTab === "outcomes" ? value.outcomes : value[activeTab].join("\n")}
              onChange={event => {
                const text = event.target.value;
                if (activeTab === "outcomes") onChange({ ...value, outcomes: text });
                else onChange({ ...value, [activeTab]: text.split("\n").slice(0, 10).map(line => line.slice(0, activeTab === "keywords" ? 80 : 300)) });
              }}
            />
            <p id={id + "-hint"} className="text-xs text-muted-foreground">
              {isSummary ? t("projectPublic.outcomesHint") : t("projectPublic.linesHint")}
            </p>
          </div>
          <label className="flex min-h-11 items-center gap-2 border-t border-border/70 pt-2 text-sm">
            <input type="checkbox" checked={value.showTeamCounts} onChange={event => onChange({ ...value, showTeamCounts: event.target.checked })} />
            {t("projectPublic.teamCounts")}
          </label>
        </fieldset>
      </TabPanel>
    </div>
  );
}

function PublicSharingEditor({ projectId, value, onChange, canEdit }: PublicSettingsEditorProps & { projectId: string }) {
  const { t } = useI18n();
  const id = useId();
  const [kind, setKind] = useState<SharingTab>("outputs");
  const [optionsId, setOptionsId] = useState<string | null>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const wasEditingOptions = useRef(false);
  const outputQuery = useWorkspaceResource(projectId, "research-output-list", () => researchOutcomesApi.listOutputs(projectId), null, kind === "outputs");
  const publicationQuery = useWorkspaceResource(projectId, "publication-attempts", () => researchOutcomesApi.listAttempts(projectId), null, kind === "publications");
  const outputs = (outputQuery.data ?? []).filter(item => !item.archived && item.accessLevel !== "PROJECT_PRIVATE" && item.currentVersion.versionId);
  const publications = (publicationQuery.data ?? []).filter(item => item.status === "PUBLISHED" && item.version && item.publishedTitle && (item.publicationUrl || item.doi));
  const output = kind === "outputs" ? outputs.find(item => item.id === optionsId) : undefined;
  const publication = kind === "publications" ? publications.find(item => item.id === optionsId) : undefined;
  const outputSelection = value.outputs.find(item => item.id === output?.id && item.versionId === output?.currentVersion.versionId);
  const publicationSelection = value.publications.find(item => item.id === publication?.id && item.version === publication?.version);
  const editingOptions = Boolean(outputSelection || publicationSelection);

  useLayoutEffect(() => {
    if (editingOptions) backButton.current?.focus({ preventScroll: true });
    else if (wasEditingOptions.current) list.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true });
    wasEditingOptions.current = editingOptions;
  }, [editingOptions]);

  if (outputSelection || publicationSelection) {
    const selection = outputSelection ?? publicationSelection!;
    return (
      <div className="space-y-4">
        <Button type="button" variant="ghost" size="sm" ref={backButton} onClick={() => setOptionsId(null)} className="-ml-2 px-2">
          <ArrowLeft aria-hidden="true" />
          {t("projectPublic.backToList")}
        </Button>
        <h3 className="break-words text-base font-semibold">{output?.title ?? publication?.publishedTitle}</h3>
        <fieldset disabled={!canEdit} className="min-w-0 space-y-4">
          {output && outputSelection && output.accessLevel === "EXTERNAL_PUBLIC" && (output.currentVersion.externalUrl || output.currentVersion.doi) && (
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" checked={outputSelection.exposure === "LINK"} onChange={event => onChange({
                ...value, outputs: value.outputs.map(row => row.id === output.id ? { ...row, exposure: event.target.checked ? "LINK" : "METADATA" } : row),
              })} />
              {t("projectPublic.externalLink")}
            </label>
          )}
          <div className="space-y-2">
            <Label htmlFor={id + "-date"}>{t("projectPublic.publishDate")}</Label>
            <Input id={id + "-date"} type="date" className="w-full max-w-52" value={selection.publishFrom ?? ""}
              onChange={event => {
                const publishFrom = event.target.value || undefined;
                if (outputSelection) onChange({ ...value, outputs: value.outputs.map(row => row.id === selection.id ? { ...row, publishFrom } : row) });
                else onChange({ ...value, publications: value.publications.map(row => row.id === selection.id ? { ...row, publishFrom } : row) });
              }} />
          </div>
          {outputSelection && (
            <div className="space-y-2">
              <Label htmlFor={id + "-description"}>{t("projectPublic.outputDescription")}</Label>
              <textarea id={id + "-description"} className="project-form-textarea" rows={3} maxLength={1000} value={outputSelection.description}
                onChange={event => onChange({ ...value, outputs: value.outputs.map(row => row.id === outputSelection.id ? { ...row, description: event.target.value } : row) })} />
            </div>
          )}
        </fieldset>
      </div>
    );
  }

  const visibleItems = kind === "outputs"
    ? outputs.map(item => {
        const versionId = item.currentVersion.versionId!;
        return {
          id: item.id,
          title: item.title,
          subtitle: item.currentVersion.versionLabel,
          checked: value.outputs.some(row => row.id === item.id && row.versionId === versionId),
          onToggle: (checked: boolean) => {
            const remaining = value.outputs.filter(row => row.id !== item.id);
            onChange({ ...value, outputs: checked ? [...remaining, { id: item.id, versionId, exposure: "METADATA", description: "" }] : remaining });
          },
        };
      })
    : publications.map(item => {
        const version = item.version!;
        return {
          id: item.id,
          title: item.publishedTitle,
          subtitle: item.venueName,
          checked: value.publications.some(row => row.id === item.id && row.version === version),
          onToggle: (checked: boolean) => {
            const remaining = value.publications.filter(row => row.id !== item.id);
            onChange({ ...value, publications: checked ? [...remaining, { id: item.id, version }] : remaining });
          },
        };
      });
  const query = kind === "outputs" ? outputQuery : publicationQuery;
  const outdated = !query.isSuccess ? [] : kind === "outputs"
    ? value.outputs.filter(row => !outputs.some(item => item.id === row.id && item.currentVersion.versionId === row.versionId))
    : value.publications.filter(row => !publications.some(item => item.id === row.id && item.version === row.version));

  return (
    <div ref={list} className="space-y-3">
      <Tabs idBase={id} label={t("projectPublic.sharingTitle")} value={kind} onValueChange={next => { setKind(next); setOptionsId(null); }}
        items={[
          { value: "outputs", label: t("projectPublic.outputs"), count: value.outputs.length },
          { value: "publications", label: t("projectPublic.publications"), count: value.publications.length },
        ]} />
      <TabPanel idBase={id} value={kind} className="space-y-2">
        {query.isError ? (
          <p role="alert" className="text-sm text-destructive">{t(kind === "outputs" ? "projectPublic.outputsError" : "projectPublic.publicationsError")}</p>
        ) : query.isLoading ? (
          <p role="status" className="text-sm text-muted-foreground">{t("Loading…")}</p>
        ) : !visibleItems.length ? (
          <p className="py-3 text-sm text-muted-foreground">{t(kind === "outputs" ? "projectPublic.outputsEmpty" : "projectPublic.publicationsEmpty")}</p>
        ) : (
          <ul className="divide-y divide-border/70">
            {visibleItems.map(item => (
              <li key={item.id} className="flex flex-wrap items-center gap-x-2 py-2">
                <label className="flex min-h-10 min-w-0 flex-1 basis-44 items-center gap-3">
                  <input type="checkbox" disabled={!canEdit} checked={item.checked} onChange={event => item.onToggle(event.target.checked)} />
                  <span className="min-w-0 break-words text-sm">
                    <span className="block font-medium">{item.title}</span>
                    {item.subtitle && <span className="text-xs text-muted-foreground">{item.subtitle}</span>}
                  </span>
                </label>
                {item.checked && <Button type="button" variant="ghost" size="sm" className="shrink-0" onClick={() => setOptionsId(item.id)}
                  aria-label={t("projectPublic.itemOptionsLabel", { title: item.title ?? "" })}>{t("projectPublic.itemOptions")}</Button>}
              </li>
            ))}
          </ul>
        )}
        {outdated.map(row => (
          <Button key={row.id} type="button" variant="link" size="sm" disabled={!canEdit} className="whitespace-normal px-0 text-left"
            onClick={() => {
              if (kind === "outputs") onChange({ ...value, outputs: value.outputs.filter(item => item.id !== row.id) });
              else onChange({ ...value, publications: value.publications.filter(item => item.id !== row.id) });
            }}>
            {t(kind === "outputs" ? "projectPublic.clearOutput" : "projectPublic.clearPublication")}
          </Button>
        ))}
      </TabPanel>
    </div>
  );
}

export function ProjectPublicSettingsFields({ projectId, projectKeywords, value, onChange, canEdit }: PublicSettingsEditorProps & { projectId: string; projectKeywords?: string[] }) {
  const { t } = useI18n();
  const [panel, setPanel] = useState<PublicSettingsPanel>("research");
  const [isOpen, setIsOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const selectedCount = value.outputs.length + value.publications.length;
  const isResearch = panel === "research";
  const title = t(isResearch ? "projectPublic.researchTitle" : "projectPublic.sharingTitle");
  const entries = [
    { key: "research", label: t("projectPublic.researchTitle"), detail: t("projectPublic.researchDescription"), icon: BookOpen },
    { key: "sharing", label: t("projectPublic.sharingTitle"), detail: selectedCount ? t("{{count}} selected", { count: selectedCount }) : t("projectPublic.sharingEmpty"), icon: Package },
  ] as const;

  function openEditor(event: MouseEvent<HTMLButtonElement>, next: PublicSettingsPanel) {
    trigger.current = event.currentTarget;
    setPanel(next);
    setIsOpen(true);
  }

  return (
    <div className="divide-y divide-border/70 border-y border-border/70" data-no-i18n>
      {entries.map(({ key, label, detail, icon: Icon }) => (
        <button key={key} type="button" aria-haspopup="dialog" onClick={event => openEditor(event, key)}
          className="group flex w-full items-center gap-3 rounded-md px-2 py-3 text-left hover:bg-muted/40 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
          <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium text-foreground">{label}</span>
            <span className="mt-0.5 block text-xs text-muted-foreground">{detail}</span>
          </span>
          <ChevronRight className="size-4 shrink-0 text-muted-foreground group-hover:text-foreground" aria-hidden="true" />
        </button>
      ))}
      <Dialog open={isOpen} onOpenChange={setIsOpen}>
        <DialogContent closeLabel={t("Close")} className="max-w-xl" data-no-i18n
          onCloseAutoFocus={event => { event.preventDefault(); trigger.current?.focus({ preventScroll: true }); }}>
          <DialogHeader className="pr-8">
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{t(isResearch ? "projectPublic.researchIntro" : "projectPublic.sharingIntro")}</DialogDescription>
          </DialogHeader>
          {isResearch ? <PublicResearchEditor projectId={projectId} projectKeywords={projectKeywords} value={value} onChange={onChange} canEdit={canEdit} />
            : <PublicSharingEditor projectId={projectId} value={value} onChange={onChange} canEdit={canEdit} />}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
            {canEdit && <p className="text-xs text-muted-foreground">{t("projectPublic.saveHint")}</p>}
            <Button type="button" className="ml-auto" onClick={() => setIsOpen(false)}>{t("projectPublic.done")}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
