import { researchContextText } from "@trend/shared-types";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import type { IProject, ResearchApproach, ResearchClassificationInput, UpdateProjectRequest } from "@trend/shared-types";
import { normalizeResearchTerm } from "@trend/shared-types";
import { ArrowUpRight } from "lucide-react";
import { toast } from "sonner";
import { authApi } from "@/features/auth/api/auth.api";
import { ResearchClassificationFields } from "@/features/academic-profile/components/research-classification-fields";
import { classificationInput } from "@/features/academic-profile/utils/research-classification";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/i18n";
import { useSetPublicParticipation, useUpdateProject } from "../hooks/use-projects";
import {
  DEFAULT_MAX_KEYWORD_LENGTH,
  DEFAULT_MAX_KEYWORDS,
  KeywordTagInput,
  mergeKeywordTerms,
  splitKeywordTerms,
} from "./keyword-tag-input";
import { RESEARCH_APPROACHES } from "./project-research-fields";
import { ResearchAreaSelect } from "./research-area-select";
import { defaultPublicSettings, ProjectPublicSettingsFields } from "./project-public-settings-fields";
import { canLeaveWorkspace, projectSectionHref, useUnsavedWorkspace } from "./workspace-common";

const toClassificationInput = (p: IProject): ResearchClassificationInput => classificationInput({
  nodeIds: p.researchClassification?.nodeIds ?? (p.researchClassification?.nodes ?? []).map(node => node.id),
  keywordIds: p.researchClassification?.keywordIds ?? (p.researchClassification?.keywords ?? []).map(keyword => keyword.id),
  skillIds: p.researchClassification?.skillIds ?? [],
});

const generalValue = (p: IProject) => ({
  title: p.title,
  description: p.description ?? "",
  areas: p.researchAreas?.length ? p.researchAreas : (p.researchField ? [p.researchField] : []),
  keywords: p.keywords ?? [],
  classification: toClassificationInput(p),
});
const privacyValue = (p: IProject) => ({ visibility: p.visibility, summary: p.publicSummary ?? "", publicSettings: p.publicSettings ?? defaultPublicSettings });
const isPublic = (visibility: string) => ["PUBLIC", "PUBLIC_SUMMARY"].includes(visibility);

// Refetches may update a clean form. A dirty form keeps its original version and input until explicitly reloaded.
export function useSettingsDraft<T>(project: IProject, value: (project: IProject) => T) {
  const [baseline, setBaseline] = useState(project), [draft, setDraft] = useState(() => value(project));
  const dirty = JSON.stringify(draft) !== JSON.stringify(value(baseline));
  const latest = (project.version ?? 0) > (baseline.version ?? 0);
  useUnsavedWorkspace(dirty);
  useEffect(() => { if (!dirty && latest) { setBaseline(project); setDraft(value(project)); } }, [project, dirty, latest, value]);
  const accept = (saved: IProject) => { setBaseline(saved); setDraft(value(saved)); };
  return { baseline, draft, setDraft, dirty, latest, accept, reload: async () => { if (!dirty || (await canLeaveWorkspace())) accept(project); } };
}

export function ChangedNotice({ visible, reload }: { visible: boolean; reload: () => void }) {
  const { t } = useI18n();
  return visible ? (
    <div role="status" className="space-y-2 rounded-lg border bg-muted/40 p-3 text-sm">
      <p>{t("A newer version is available. Your draft has been kept.")}</p>
      <Button type="button" size="sm" variant="outline" onClick={reload}>{t("Load latest version")}</Button>
    </div>
  ) : null;
}

export function settingsSaveError(failure: unknown) {
  return (failure as { response?: { status?: number } }).response?.status === 409
    ? "Project settings changed. Refresh before saving again."
    : "Could not save project settings. Your changes are still here.";
}

export function ProjectGeneralSettings({ project }: { project: IProject }) {
  const { t, language } = useI18n();
  const state = useSettingsDraft(project, generalValue);
  const update = useUpdateProject(project._id);
  const lock = useRef(false);
  const { draft, setDraft, baseline } = state;
  const [keywordsInput, setKeywordsInput] = useState("");
  const [error, setError] = useState("");
  const [classificationOpen, setClassificationOpen] = useState(() => Boolean(draft.classification.nodeIds.length || draft.classification.keywordIds.length));
  const writable = project.accessRole === "OWNER" && project.status !== "ARCHIVED";
  const taxonomy = useQuery({
    queryKey: ["academic-profile", "research-taxonomy"],
    queryFn: () => authApi.academicOnboardingOptions(),
    staleTime: 300_000,
  });
  const approachKey: ResearchApproach = project.researchApproach ?? "UNDECIDED";
  const approachLabel = RESEARCH_APPROACHES[approachKey] ?? RESEARCH_APPROACHES.UNDECIDED;
  const hasChanges = state.dirty || Boolean(keywordsInput.trim());

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!writable || lock.current || !hasChanges) return;
    if (!draft.title.trim() || draft.title.trim().length > 100) {
      setError(t("Enter a project title."));
      return;
    }
    const original = generalValue(baseline);
    if (
      JSON.stringify(draft.areas) !== JSON.stringify(original.areas) &&
      (draft.areas.length < 1 || draft.areas.length > 3 || draft.areas.some(area => !area.trim() || area.length > 120) || new Set(draft.areas.map(normalizeResearchTerm)).size !== draft.areas.length)
    ) {
      setError(t("Select one primary research area and up to two distinct related areas."));
      return;
    }
    if (draft.description !== original.description && draft.description.trim() && !researchContextText(draft.description)) { setError(t("Enter your initial research idea.")); return; }
    if (draft.description !== original.description && draft.description.trim().length > 5000) {
      setError(t("Keep the description under 5000 characters."));
      return;
    }
    let nextKeywords = draft.keywords;
    if (keywordsInput.trim()) {
      const merged = mergeKeywordTerms(draft.keywords, splitKeywordTerms(keywordsInput), {
        max: DEFAULT_MAX_KEYWORDS,
        maxLength: DEFAULT_MAX_KEYWORD_LENGTH,
        language,
      });
      if (merged.error) {
        setError(merged.error);
        return;
      }
      nextKeywords = merged.next;
    }
    const patch: UpdateProjectRequest = { expectedVersion: baseline.version };
    if (draft.title !== original.title) patch.title = draft.title.trim();
    if (draft.description !== original.description) patch.description = draft.description;
    if (JSON.stringify(draft.areas) !== JSON.stringify(original.areas)) patch.researchAreas = draft.areas;
    if (JSON.stringify(nextKeywords) !== JSON.stringify(original.keywords)) patch.keywords = nextKeywords;
    if (JSON.stringify(draft.classification) !== JSON.stringify(original.classification)) {
      patch.researchClassification = draft.classification;
    }
    if (Object.keys(patch).length <= 1) {
      setKeywordsInput("");
      return;
    }
    lock.current = true;
    setError("");
    try {
      const saved = await update.mutateAsync(patch);
      state.accept(saved);
      setKeywordsInput("");
      toast.success(t("Project settings saved"));
    } catch (failure) {
      setError(t(settingsSaveError(failure)));
    } finally {
      lock.current = false;
    }
  }

  return (
    <form
      onSubmit={save}
      className="rounded-[10px] border border-border bg-[hsl(var(--content-bg))] p-5 sm:p-6 space-y-5"
      aria-labelledby="project-general-heading"
    >
      <div className="space-y-1">
        <h3 id="project-general-heading" className="text-base font-semibold text-foreground">
          {t("General information")}
        </h3>
        <p className="text-sm text-muted-foreground">
          {t("Summarize the research problem or goal. Detailed objectives and methodology belong in the Research Plan.")}
        </p>
      </div>

      <ChangedNotice visible={state.latest} reload={state.reload} />

      <fieldset disabled={!writable || update.isPending} className="min-w-0 space-y-5">
        <div className="space-y-1.5">
          <Label htmlFor="project-settings-title">{t("Project name")} *</Label>
          <Input
            id="project-settings-title"
            value={draft.title}
            maxLength={100}
            required
            onChange={event => setDraft({ ...draft, title: event.target.value })}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="project-settings-description">{t("Short description")}</Label>
          <textarea
            id="project-settings-description"
            rows={3}
            className="project-form-textarea"
            value={draft.description}
            maxLength={Math.max(5000, baseline.description?.length ?? 0)}
            onChange={event => setDraft({ ...draft, description: event.target.value })}
          />
        </div>

        <div className="space-y-1">
          <ResearchAreaSelect
            values={draft.areas}
            label="Research areas (up to 3)"
            showPrimaryBadge
            required
            onChange={areas => setDraft({ ...draft, areas })}
            options={taxonomy.data?.researchAreas}
          />
          <p className="text-xs text-muted-foreground">
            {t("First selected area is the primary research area. Keywords are managed separately below.")}
          </p>
        </div>

        <div className="space-y-1">
          <KeywordTagInput
            id="project-settings-keywords"
            label={t("Research keywords")}
            disabled={!writable || update.isPending}
            values={draft.keywords}
            draftInput={keywordsInput}
            onChange={keywords => {
              setDraft({ ...draft, keywords });
              if (error) setError("");
            }}
            onDraftInputChange={value => {
              setKeywordsInput(value);
              if (error) setError("");
            }}
          />
          <p className="text-xs text-muted-foreground">
            {t("Keywords help organize literature discovery and never overwrite your Research Plan search strategy.")}
          </p>
        </div>

        <details className="rounded-lg border border-border bg-muted/20 px-4 py-3" open={classificationOpen} onToggle={event => setClassificationOpen(event.currentTarget.open)}>
          <summary className="cursor-pointer text-sm font-medium text-foreground">
            {t("Academic classification (optional)")}
          </summary>
          <div className="pt-3">
            {classificationOpen && <ResearchClassificationFields
              mode="project"
              value={draft.classification}
              onChange={classification => setDraft({ ...draft, classification })}
            />}
          </div>
        </details>
      </fieldset>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/30 px-3.5 py-2.5 text-sm">
        <div className="space-y-0.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-muted-foreground">{t("Research approach")}:</span>
            <Badge variant="secondary" className="font-medium">{t(approachLabel)}</Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            {t("Research approach is managed in your Research Plan.")}
          </p>
        </div>
        <Link
          className="inline-flex items-center gap-1 text-xs font-medium text-primary underline-offset-4 hover:underline shrink-0"
          to={projectSectionHref(project._id, "plan")}
        >
          <span>{t("Open Research Plan")}</span>
          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

      {writable ? (
        <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-border/60">
          {hasChanges ? (
            <Button
              type="button"
              variant="outline"
              disabled={update.isPending}
              onClick={() => {
                setDraft(generalValue(baseline));
                setKeywordsInput("");
                setError("");
              }}
            >
              {t("Discard changes")}
            </Button>
          ) : null}
          <Button type="submit" disabled={!hasChanges || update.isPending}>
            {t(update.isPending ? "Saving…" : "Save changes")}
          </Button>
        </div>
      ) : null}
    </form>
  );
}

/** Preview the draft introduction before it is published. */
export function ProjectPublicPreview({ project, summary }: { project: IProject; summary: string }) {
  const { t, language } = useI18n();
  const status = { PLANNING: "Planning", ACTIVE: "Active", ON_HOLD: "On hold", COMPLETED: "Completed", ARCHIVED: "Archived" };
  return (
    <section
      aria-label={t("Public preview")}
      className="min-w-0 space-y-2 rounded-lg border bg-muted/30 p-4 text-sm [overflow-wrap:anywhere]"
    >
      <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("Public preview")}</h4>
      <p className="font-semibold">{project.title}</p>
      <p className="whitespace-pre-wrap">{summary || t("No public description yet.")}</p>
      <p className="text-muted-foreground">
        {(project.researchAreas ?? (project.researchField ? [project.researchField] : [])).map(area => t(area)).join(" · ") || t("No research areas selected")}
      </p>
      <p>{t("Project status")}: {t(status[project.status])}</p>
      <p className="text-xs text-muted-foreground">
        {t("Created")} {new Date(project.createdAt).toLocaleDateString(language)}
      </p>
    </section>
  );
}

export function ProjectPrivacySettings({ project }: { project: IProject }) {
  const { t, language } = useI18n();
  const state = useSettingsDraft(project, privacyValue);
  const update = useUpdateProject(project._id);
  const setParticipation = useSetPublicParticipation();
  const lock = useRef(false);
  const { draft, setDraft, baseline } = state;
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [showOnProfile, setShowOnProfile] = useState(true);
  const [myParticipationOverride, setMyParticipationOverride] = useState<boolean | null>(null);
  const myVisible = myParticipationOverride ?? (project.myPublicParticipation !== false);
  const archived = project.status === "ARCHIVED";

  async function toggleMyParticipation() {
    const next = !myVisible;
    try {
      await setParticipation.mutateAsync({ id: project._id, allowed: next });
      setMyParticipationOverride(next);
      toast.success(
        next
          ? (vi ? "Đã hiển thị lại tên bạn trên trang công khai dự án." : "Your name is now shown on this public project page.")
          : (vi ? "Đã ẩn tên bạn khỏi trang công khai dự án." : "Your name is now hidden from this public project page."),
      );
    } catch (failure) {
      toast.error(t(settingsSaveError(failure)));
    }
  }
  const writable = project.accessRole === "OWNER" && (!archived || isPublic(project.visibility));
  const publicDraft = isPublic(draft.visibility);
  const visibilityChoice = publicDraft ? draft.visibility : "PRIVATE";
  const publishing = publicDraft && draft.visibility !== baseline.visibility;
  const vi = language === "vi";
  const generalDescription = researchContextText(project.description)?.trim() ?? "";
  const usingGeneralDescription = Boolean(generalDescription) && draft.summary.trim() === generalDescription;

  async function save() {
    if (!writable || lock.current || !state.dirty) return;
    if (publicDraft && !draft.summary.trim()) {
      setError(t("Write a public description before publishing."));
      return;
    }
    const patch: UpdateProjectRequest = { expectedVersion: baseline.version };
    if (draft.visibility !== baseline.visibility) patch.visibility = draft.visibility;
    if (draft.summary !== (baseline.publicSummary ?? "")) patch.publicSummary = draft.summary.trim();
    if (JSON.stringify(draft.publicSettings) !== JSON.stringify(privacyValue(baseline).publicSettings)) {
      const clean = (items: string[]) => items.map(item => item.trim()).filter(Boolean);
      patch.publicSettings = {
        ...draft.publicSettings, keywords: clean(draft.publicSettings.keywords), objectives: clean(draft.publicSettings.objectives),
        questions: clean(draft.publicSettings.questions), outcomes: draft.publicSettings.outcomes.trim(),
      };
    }
    lock.current = true;
    setError("");
    try {
      const saved = await update.mutateAsync(patch);
      if (publishing && showOnProfile) {
        try {
          await setParticipation.mutateAsync({ id: project._id, allowed: true });
        } catch {
          // Project visibility was saved; owner can also toggle profile display from Portfolio.
        }
      }
      state.accept(saved);
      setConfirm(false);
      toast.success(t("Privacy settings saved"));
    } catch (failure) {
      const status = (failure as { response?: { status?: number } }).response?.status;
      setError(status === 400 && patch.publicSettings
        ? (vi ? "Kiểm tra lại lựa chọn sản phẩm, công bố hoặc ngày hiển thị rồi lưu lại." : "Check the selected outputs, publications or release dates and save again.")
        : t(settingsSaveError(failure)));
      setConfirm(false);
    } finally {
      lock.current = false;
    }
  }

  return (
    <form
      className="rounded-[10px] border border-border bg-[hsl(var(--content-bg))] p-5 sm:p-6 space-y-5"
      aria-labelledby="project-privacy-heading"
      onSubmit={event => {
        event.preventDefault();
        if (!writable || !state.dirty) return;
        if (publicDraft && !draft.summary.trim()) {
          setError(t("Write a public description before publishing."));
          return;
        }
        if (publishing) setConfirm(true);
        else void save();
      }}
    >
      <div className="space-y-1">
        <h3 id="project-privacy-heading" className="text-base font-semibold text-foreground">
          {t("Privacy")}
        </h3>
        <p className="text-sm text-muted-foreground">
          {vi ? "Chọn thông tin xuất hiện trên trang giới thiệu dự án." : "Choose what appears on the public project page."}
        </p>
      </div>

      <ChangedNotice visible={state.latest} reload={state.reload} />

      <fieldset disabled={!writable || update.isPending} className="min-w-0 space-y-4">
        <legend className="text-sm font-medium text-foreground">{t("Project visibility")}</legend>
        <div className="space-y-2 pt-1">
          <div className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-muted/35 p-1">
            {(["PRIVATE", "PUBLIC_SUMMARY", "PUBLIC"] as const).map(value => (
              <label key={value}
                className="relative flex min-h-11 min-w-0 cursor-pointer items-center justify-center rounded-md border border-transparent px-1 py-1.5 text-center text-[13px] font-medium leading-tight text-muted-foreground hover:bg-card/70 has-[:checked]:border-border has-[:checked]:bg-card has-[:checked]:text-foreground has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring has-[:disabled]:cursor-default has-[:disabled]:opacity-60 sm:text-sm">
                <input type="radio" name="project-visibility" className="sr-only" checked={visibilityChoice === value}
                  disabled={archived && value !== "PRIVATE"} aria-describedby="project-visibility-help"
                  onChange={() => {
                    setError("");
                    setDraft(current => ({ ...current, visibility: value }));
                  }} />
                <span>{value === "PUBLIC_SUMMARY" ? (vi ? "Công khai tóm tắt" : "Public summary") : t(value === "PUBLIC" ? "Public" : "Private")}</span>
              </label>
            ))}
          </div>
          <p id="project-visibility-help" className="text-xs leading-5 text-muted-foreground">
            {visibilityChoice === "PRIVATE" ? (vi ? "Chỉ người có quyền mới xem được dự án." : "Only authorized people can see the project.")
              : visibilityChoice === "PUBLIC_SUMMARY" ? (vi ? "Hiện tiêu đề, mô tả công khai, lĩnh vực và trạng thái." : "Show the title, public description, fields and status.")
                : (vi ? "Hiện thêm nội dung bạn chọn bên dưới." : "Include the public details you select below.")}
          </p>
        </div>

        {publicDraft ? (
          <div className="space-y-4 pt-1">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label htmlFor="project-public-summary">{t("Public description")}</Label>
                {generalDescription && !archived ? (
                  usingGeneralDescription ? (
                    <span className="text-xs text-muted-foreground">{t("Using short description")}</span>
                  ) : (
                    <button
                      type="button"
                      className="text-xs font-medium text-primary hover:underline"
                      onClick={() => {
                        setError("");
                        setDraft(current => ({ ...current, summary: generalDescription }));
                      }}
                    >
                      {t("Use short description")}
                    </button>
                  )
                ) : null}
              </div>
              <textarea
                id="project-public-summary"
                disabled={archived}
                className="project-form-textarea"
                rows={3}
                value={draft.summary}
                maxLength={2000}
                required
                aria-describedby="public-summary-help"
                onChange={event => setDraft({ ...draft, summary: event.target.value })}
              />
              <p id="public-summary-help" className="text-xs text-muted-foreground">
                {t("This text appears on the project introduction page.")}
              </p>
            </div>
          </div>
        ) : null}
      </fieldset>

      {draft.visibility === "PUBLIC" && !archived && (
        <ProjectPublicSettingsFields projectId={project._id} projectKeywords={project.keywords} value={draft.publicSettings} canEdit={writable && !update.isPending}
          onChange={publicSettings => { setError(""); setDraft(current => ({ ...current, publicSettings })); }} />
      )}
      {publicDraft && isPublic(project.visibility) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm">
          <Link to={"/projects/" + project._id + "?preview=public"} className="font-medium text-primary hover:underline">
            {vi ? "Xem trang công khai đã lưu" : "View saved public page"}
          </Link>
          <Link to="/profile?tab=portfolio" className="text-muted-foreground hover:text-foreground hover:underline">
            {vi ? "Quản lý hiển thị trên hồ sơ cá nhân" : "Manage display on your profile"}
          </Link>
        </div>
      )}
      {isPublic(project.visibility) && project.accessRole && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/80 bg-muted/25 px-3.5 py-3">
          <div className="min-w-0 flex-1 space-y-0.5">
            <p className="text-sm font-medium text-foreground">
              {vi ? "Hiển thị tên bạn trên trang công khai dự án" : "Show your name on this public project page"}
            </p>
            <p className="text-xs leading-5 text-muted-foreground">
              {vi
                ? "Khi hồ sơ học thuật ở chế độ Công khai, tên bạn mặc định xuất hiện trong danh sách nhóm nghiên cứu. Bạn có thể ẩn tên bất cứ lúc nào."
                : "When your academic profile is public, your name appears in the project team by default. You can hide it anytime."}
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant={myVisible ? "outline" : "default"}
            disabled={setParticipation.isPending}
            onClick={() => void toggleMyParticipation()}
          >
            {myVisible
              ? (vi ? "Ẩn tên tôi" : "Hide my name")
              : (vi ? "Hiển thị lại tên tôi" : "Show my name")}
          </Button>
        </div>
      )}

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

      {writable ? (
        <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-border/60">
          {state.dirty ? (
            <Button
              type="button"
              variant="outline"
              disabled={update.isPending}
              onClick={() => {
                setDraft(privacyValue(baseline));
                setError("");
              }}
            >
              {t("Discard changes")}
            </Button>
          ) : null}
          <Button type="submit" disabled={!state.dirty || update.isPending}>
            {t(update.isPending ? "Saving…" : "Save privacy")}
          </Button>
        </div>
      ) : null}

      <Dialog open={confirm} onOpenChange={open => { if (!update.isPending) setConfirm(open); }}>
        <DialogContent closeLabel={t("Close")} data-no-i18n>
          <DialogHeader>
            <DialogTitle>{t("Publish project introduction?")}</DialogTitle>
            <DialogDescription>
              {t("Anyone with the project link can view this introduction. Internal research remains private.")}
            </DialogDescription>
          </DialogHeader>
          <ProjectPublicPreview project={project} summary={draft.summary} />
          <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border/80 bg-muted/20 px-3 py-2.5 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
              checked={showOnProfile}
              onChange={event => setShowOnProfile(event.target.checked)}
            />
            <span className="leading-snug text-foreground">
              {vi
                ? "Đồng thời hiển thị dự án này trên hồ sơ học thuật công khai của tôi"
                : "Also show this project on my public academic profile"}
            </span>
          </label>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={update.isPending} onClick={() => setConfirm(false)}>
              {t("Cancel")}
            </Button>
            <Button type="button" disabled={update.isPending} onClick={() => void save()}>
              {t(update.isPending ? "Saving…" : "Confirm publication")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </form>
  );
}
