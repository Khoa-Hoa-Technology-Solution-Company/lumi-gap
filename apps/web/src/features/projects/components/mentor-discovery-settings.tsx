import { useEffect, useId, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isMentorDiscoveryBrief, isMentorDiscoveryPlaceholder, resolveDiscoveryProfileStage, type MentorDiscoverySettings as Settings, type MentorResearchStage, type ResearchSupportType } from "@trend/shared-types";
import { AlertTriangle, ArrowLeft, ArrowRight, Check, Search, Plus } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/services/api-client";
import { ResearchNeedsPanel, type ResearchNeedsDraft } from "./research-needs-panel";
import { classificationInput, type ResearchCatalogOption } from "@/features/academic-profile/utils/research-classification";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/i18n";
import { academicSupportApi } from "../api/academic-support.api";
import { canLeaveWorkspace, useUnsavedWorkspace } from "./workspace-common";
import { defaultMentorPolicy } from "./mentor-access-workspace";
import { DiscoveryProfilePrivacyHint, hasSpecificMentorNeeds, MentorDiscoveryProfile } from "./mentor-discovery-profile";
import { ResearchTeamDossierSheet } from "./research-team-dossier-sheet";
import { mentorNeedsLabels, mentorStageLabels } from "./mentor-discovery-labels";
import { useAuthStore } from "@/stores/auth-store";
import { isProjectDetailQuery } from "../utils/project-workspace-navigation";

type EditorOptions = { onNeedsSaved?: () => void; startEditing?: boolean; onDone?: (findMentors?: boolean) => void; onEditingChange?: (editing: boolean) => void };
export function MentorDiscoverySettings({ projectId, ...options }: { projectId: string } & EditorOptions) {
  const { t } = useI18n();
  const userId = useAuthStore(s => s.user?.id);
  const settings = useQuery({
    queryKey: ["academic-support", userId, "discovery-settings", projectId],
    queryFn: () => academicSupportApi.settings(projectId),
    refetchOnWindowFocus: "always",
  });
  if (settings.isLoading) return <Skeleton className="h-16 w-full" />;
  if (!settings.data) return <div role="alert" className="space-y-2 text-sm"><p>{t("Could not load mentor discovery settings.")}</p><Button type="button" size="sm" variant="outline" onClick={() => void settings.refetch()}>{t("Try again")}</Button></div>;
  return <>{settings.isError && <p role="alert">{t("Could not load mentor discovery settings.")}</p>}<DiscoveryEditor key={`${userId}:${projectId}`} settings={settings.data} {...options} /></>;
}

const valueOf = (s: Settings) => {
  const profile = s.mentorshipProfile ?? {};
  return {
    researchNeeds: { needs: s.mentorshipProfile?.researchSupportNeeds ?? [], selectedChallenges: s.mentorshipProfile?.selectedChallenges ?? [] },
    supportTypes: s.supportTypes ?? [],
    summary: s.summary,
    expertise: s.expertise,
    researchAreas: s.researchAreas,
    sharedNodeIds: s.sharedResearchClassification?.nodeIds ?? [],
    mentoringNeeds: s.mentoringNeeds,
    mentorshipProfile: {
      discoveryTitle: profile.discoveryTitle ?? "",
      sharedCollaboration: profile.sharedCollaboration ?? "",
      supportUndecided: profile.supportUndecided ?? false,
      ongoingSupport: profile.ongoingSupport ?? false,
    },
  };
};

type Step = 0 | 1 | 2;
type SaveIntent = "draft" | "direct" | "finish" | "hide";
const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
const mainSupportTypes = ["RESEARCH_DIRECTION", "LITERATURE_REVIEW", "RESEARCH_METHODOLOGY", "DATA_ANALYSIS", "ACADEMIC_WRITING"] as const;

const fieldKey = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

function MentorTopicSearch({ selected, areas, selectedAreas, onSelect, onArea }: {
  selected: string[];
  areas: Map<string, string>;
  selectedAreas: string[];
  onSelect: (option: ResearchCatalogOption) => void;
  onArea: (name: string) => void;
}) {
  const { language, t } = useI18n();
  const vi = language === "vi";
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const id = useId();
  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(search.trim()), 350);
    return () => window.clearTimeout(timer);
  }, [search]);
  const pending = search.trim() !== query;
  const options = useQuery({
    queryKey: ["research-catalog", "mentor-discovery", query],
    enabled: open && !pending,
    staleTime: 300_000,
    retry: false,
    queryFn: async ({ signal }) => {
      const levels = query ? ["field", "subfield", "topic"] : ["field"];
      const lists = await Promise.all(levels.map(async level =>
        (await api.get<{ data: ResearchCatalogOption[] }>("/research-catalog", { params: { level, q: query }, signal })).data.data,
      ));
      return [...new Map(lists.flat().map(item => [item.id, item])).values()];
    },
  });
  const label = vi ? "Tìm thêm lĩnh vực hoặc chủ đề" : "Find more fields or topics";
  const choices = options.data?.filter(option => !selected.includes(option.id)
    && !selectedAreas.some(area => fieldKey(area) === fieldKey(option.name))) ?? [];
  return <div className="space-y-2" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }}>
    <div className="relative">
      <Search aria-hidden="true" size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
      <Input type="search" className="pl-9" aria-label={label} placeholder={label} autoComplete="off" maxLength={120}
        aria-controls={open ? id : undefined} value={search} onFocus={() => setOpen(true)} onClick={() => setOpen(true)}
        onChange={event => { setSearch(event.target.value); setOpen(true); }}
        onKeyDown={event => {
          if (event.key === "Enter") event.preventDefault();
          if (event.key === "Escape" && open) { event.preventDefault(); event.stopPropagation(); setOpen(false); }
        }} />
    </div>
    {open && <div id={id} role="group" aria-label={label} className="max-h-48 overflow-y-auto rounded-md border bg-background text-sm">
      {pending || options.isPending ? <p role="status" className="p-3">{t("Loading catalogue…")}</p>
        : options.isError ? <div role="alert" className="flex items-center gap-2 px-3 py-2">
          {vi ? "Chưa tải được danh mục." : "Could not load the catalogue."}
          <Button type="button" size="sm" variant="outline" onClick={() => void options.refetch()}>{t("Try again")}</Button>
        </div>
        : !choices.length ? <p role="status" className="p-3 text-muted-foreground">{vi ? "Không có mục mới phù hợp. Thử từ khóa khác." : "No new matches. Try a different term."}</p>
        : choices.map(option => {
          const area = areas.get(fieldKey(option.name));
          const context = vi ? option.contextVi || option.context : option.context;
          return <button key={option.id} type="button" disabled={area ? selectedAreas.length >= 10 : selected.length >= 20}
            className="flex w-full items-center justify-between gap-2 border-b px-3 py-2 text-left last:border-0 hover:bg-muted focus-visible:bg-muted disabled:opacity-50"
            onMouseDown={event => event.preventDefault()}
            onClick={() => {
              if (area) onArea(area);
              else onSelect(option);
              setSearch(""); setQuery(""); setOpen(false);
            }}>
            <span className="min-w-0 [overflow-wrap:anywhere]">{vi ? option.labelVi || option.name : option.name}
              {context && <span className="block text-xs text-muted-foreground">{context}</span>}
            </span>
            <Plus aria-hidden="true" size={16} className="shrink-0" />
          </button>;
        })}
    </div>}
    {selected.length >= 20 && <p role="status" className="text-xs text-muted-foreground">{vi ? "Đã chọn 20 chủ đề. Bỏ chọn một mục để thêm chủ đề khác." : "20 topics selected. Deselect one to add another."}</p>}
  </div>;
}

const hasProfile = (settings: Settings) => Boolean(
  settings.mentorshipProfile?.sharedCollaboration || settings.mentorshipProfile?.discoveryTitle || settings.summary || settings.mentorshipProfile?.guidedResearchStage || settings.mentorshipProfile?.supportUndecided ||
  settings.mentorshipProfile?.ongoingSupport || settings.supportTypes?.length || settings.mentoringNeeds ||
  settings.researchAreas?.length || settings.expertise?.length || settings.methodologies?.length ||
  settings.sharedResearchClassification?.nodeIds.length || settings.sharedResearchClassification?.keywordIds.length ||
  settings.sharedResearchClassification?.skillIds.length,
);

function DiscoveryEditor({ settings, startEditing = false, onDone, onEditingChange, onNeedsSaved }: { settings: Settings } & EditorOptions) {
  const { t, language } = useI18n(), cache = useQueryClient(), lock = useRef(false);
  const isVi = language === "vi";
  const text = (vi: string, en: string) => isVi ? vi : en;
  const localized = (label: { vi: string; en: string }) => isVi ? label.vi : label.en;
  const userId = useAuthStore(s => s.user?.id);
  const editorId = useId();
  const [baseline, setBaseline] = useState(settings);
  const [draft, setDraft] = useState(() => valueOf(settings));
  const [editing, setEditing] = useState(startEditing || !hasProfile(settings));
  const [step, setStep] = useState<Step>(0);
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [editTitle, setEditTitle] = useState(false);
  const [editingNeeds, setEditingNeeds] = useState(false);
  const [addedTopics, setAddedTopics] = useState<ResearchCatalogOption[]>([]);
  const teamPreview = useQuery({
    queryKey: ["academic-support", userId, "team-dossier", "owner-preview", settings.id],
    queryFn: () => academicSupportApi.previewTeamDossier(settings.id),
    enabled: Boolean(userId && (!editing || step === 2)), retry: false, staleTime: 0, refetchOnWindowFocus: true, refetchInterval: 30_000,
  });
  useEffect(() => { onEditingChange?.(editing); return () => onEditingChange?.(false); }, [editing, onEditingChange]);
  const saved = valueOf(baseline);
  const dirty = !same(draft, saved);
  const needsChanged = !same(draft.researchNeeds, saved.researchNeeds);
  const profileChanges = Object.fromEntries(Object.entries(draft.mentorshipProfile).filter(([key, value]) =>
    !same(value, saved.mentorshipProfile[key as keyof typeof saved.mentorshipProfile]),
  ));
  const latest = settings.version > baseline.version;
  useUnsavedWorkspace(dirty);
  // Keep the preview live on clean refetches, while retaining a dirty draft's version.
  if (!dirty && !editingNeeds && latest) {
    setBaseline(settings);
    setDraft(valueOf(settings));
  }

  const seeking = baseline.discovery === "SEEKING_MENTOR";
  const savedCanPublish = isMentorDiscoveryBrief(saved.summary);
  const existingPolicy = baseline.mentorshipProfile?.prospectiveAccess;
  const policy = seeking && existingPolicy && (!existingPolicy.expiresAt || new Date(existingPolicy.expiresAt) > new Date())
    ? existingPolicy
    : undefined;
  const canPublish = isMentorDiscoveryBrief(draft.summary);
  const activateProposalPolicy = canPublish && !policy;

  const save = useMutation({
    mutationFn: (intent: SaveIntent) => {
      const defaultPolicy = defaultMentorPolicy();
      const mentorshipProfile = {
        ...profileChanges,
        ...(intent === "finish" && activateProposalPolicy
          ? { prospectiveAccess: { preset: defaultPolicy.preset, permissions: defaultPolicy.permissions, expiresAt: defaultPolicy.expiresAt } }
          : {}),
      };
      return academicSupportApi.saveSettings(settings.id, {
        ...(needsChanged ? { researchNeeds: draft.researchNeeds } : {}),
        supportTypes: draft.supportTypes,
        discovery: intent === "finish" && canPublish ? "SEEKING_MENTOR" : "CLOSED",
        summary: draft.summary.trim(),
        expertise: draft.expertise,
        researchAreas: draft.researchAreas,
        ...(!same(draft.sharedNodeIds, saved.sharedNodeIds) ? {
          researchClassification: { ...classificationInput(baseline.sharedResearchClassification ?? undefined), nodeIds: draft.sharedNodeIds },
        } : {}),
        mentoringNeeds: draft.mentoringNeeds,
        ...(Object.keys(mentorshipProfile).length ? { mentorshipProfile } : {}),
        expectedVersion: baseline.version,
      });
    },
    onSuccess: (result, intent) => {
      if (needsChanged) onNeedsSaved?.();
      setAddedTopics([]);
      setBaseline(result);
      setDraft(valueOf(result));
      cache.setQueryData(["academic-support", userId, "discovery-settings", settings.id], result);
      void cache.invalidateQueries({ predicate: query => isProjectDetailQuery(query, settings.id) });
      for (const key of [["academic-support"], ["projects"]]) void cache.invalidateQueries({ queryKey: key });
      const publishedNow = intent === "finish" && result.discovery === "SEEKING_MENTOR";
      const savedHiddenDraft = intent === "finish" && result.discovery !== "SEEKING_MENTOR";
      const confirmation = {
        draft: text("Đã lưu nháp hồ sơ (chưa hiển thị với giảng viên)", "Profile draft saved (hidden from lecturers)"),
        direct: text("Đã lưu hồ sơ để mời trực tiếp", "Profile saved for direct invitations"),
        hide: text("Đã ẩn hồ sơ tìm cố vấn", "Mentor discovery profile hidden"),
        finish: publishedNow
          ? (!seeking
              ? text("Đã hiển thị hồ sơ tìm cố vấn", "Mentor discovery profile published")
              : t("Mentor preferences saved"))
          : text(
              "Đã lưu nháp — hồ sơ vẫn đang ẩn khỏi giảng viên vì phần giới thiệu chưa đạt yêu cầu.",
              "Saved as draft — profile stays hidden from lecturers until you add a meaningful introduction.",
            ),
      };
      if (savedHiddenDraft && typeof toast.warning === "function") {
        toast.warning(confirmation[intent]);
      } else {
        toast.success(confirmation[intent]);
      }
      if (intent === "hide") setEditing(false);
      if (intent === "finish" || intent === "direct") {
        setEditing(false);
        onDone?.(intent === "direct" || publishedNow);
      }
    },
  });
  const saveProfile = async (intent: SaveIntent) => {
    if (lock.current || latest || (seeking && (intent === "draft" || intent === "direct" || (intent === "finish" && !canPublish)))) return;
    if (!dirty && intent === "finish" && seeking && !activateProposalPolicy) {
      setEditing(false);
      onDone?.(true);
      return;
    }
    lock.current = true;
    try { await save.mutateAsync(intent); } catch { /* Keep the draft for retry. */ } finally { lock.current = false; }
  };

  const goTo = (next: Step) => {
    setStep(next);
    requestAnimationFrame(() => {
      stepHeading.current?.closest('[role="dialog"]')?.scrollTo?.(0, 0);
      stepHeading.current?.focus({ preventScroll: true });
    });
  };

  const conflict = (save.error as { response?: { status?: number } } | null)?.response?.status === 409;
  const readyToSave = !seeking || canPublish;
  const finishLabel = seeking
    ? text("Lưu thay đổi", "Save changes")
    : canPublish
      ? text("Lưu và mở tìm cố vấn", "Save and open mentor discovery")
      : text("Lưu nháp (chưa hiển thị)", "Save draft (stay hidden)");
  const projectField = baseline.projectResearchField;
  const projectAreaMap = new Map<string, string>();
  for (const name of [projectField, ...(baseline.projectResearchAreas ?? [])]) {
    if (name?.trim() && name.length <= 120 && !projectAreaMap.has(fieldKey(name))) projectAreaMap.set(fieldKey(name), name);
  }
  const projectAreaOptions = [...projectAreaMap.values()];
  const areas = new Map<string, string>();
  for (const name of [...saved.researchAreas, ...projectAreaOptions]) {
    if (name?.trim() && name.length <= 120 && !areas.has(fieldKey(name))) areas.set(fieldKey(name), name);
  }
  const nodes = new Map<string, Pick<ResearchCatalogOption, "id" | "name" | "labelVi">>([baseline.sharedResearchClassification, baseline.researchClassification].flatMap(classification =>
    classification?.nodes.filter(node => classification.nodeIds.includes(node.id)).map(node => [node.id, node] as const) ?? [],
  ));
  for (const option of addedTopics) nodes.set(option.id, option);
  const topicOptions = [...nodes.values()].filter(node => !areas.has(fieldKey(node.name)) || saved.sharedNodeIds.includes(node.id));
  const topicOptionIdSet = new Set(topicOptions.map(node => node.id));
  const projectTopicIds = (baseline.researchClassification?.nodeIds ?? []).filter(id => topicOptionIdSet.has(id));
  const canSelectProjectDefaults =
    (draft.researchAreas.length < 10 && projectAreaOptions.some(name => !draft.researchAreas.some(area => fieldKey(area) === fieldKey(name))))
    || (draft.sharedNodeIds.length < 20 && projectTopicIds.some(id => !draft.sharedNodeIds.includes(id)));
  const selectProjectDefaults = () => setDraft(prev => {
    const existingKeys = new Set(prev.researchAreas.map(fieldKey));
    const nextAreas = [...prev.researchAreas];
    for (const name of projectAreaOptions) {
      const key = fieldKey(name);
      if (existingKeys.has(key) || nextAreas.length >= 10) continue;
      existingKeys.add(key);
      nextAreas.push(name);
    }
    const nextNodeIds = [...prev.sharedNodeIds];
    for (const id of projectTopicIds) {
      if (nextNodeIds.includes(id) || nextNodeIds.length >= 20) continue;
      nextNodeIds.push(id);
    }
    return { ...prev, researchAreas: nextAreas, sharedNodeIds: nextNodeIds };
  });
  const currentStage = resolveDiscoveryProfileStage(baseline.projectResearchStage, baseline.mentorshipProfile?.guidedResearchStage);
  const selectableTypes = [...new Set([...mainSupportTypes, ...saved.supportTypes, ...draft.supportTypes])];
  const previousProgress = baseline.mentorshipProfile?.progressSummary;
  const currentNeeds = draft.mentoringNeeds.trim();
  const previousNotes = [...new Set([previousProgress?.challenges?.trim(), previousProgress?.feedbackNeeded?.trim()])]
    .filter(note => note && !currentNeeds.includes(note));
  const needsWithPreviousNotes = [currentNeeds, ...previousNotes].filter(Boolean).join("\n\n");
  const canReusePreviousNotes = previousNotes.length > 0 && needsWithPreviousNotes.length <= 2000;
  const steps = [text("Giới thiệu", "Introduction"), text("Nhu cầu", "Support needs"), text("Xem lại", "Review")];
  const stageLabel = (stage?: MentorResearchStage) => stage ? localized(mentorStageLabels[stage]) : text("Chưa xác định giai đoạn", "Stage not set");
  const choice = "flex min-h-11 cursor-pointer items-start gap-2.5 rounded-md border border-border px-3 py-2.5 text-sm leading-5 transition-colors hover:bg-muted/50 has-[:checked]:border-primary/60 has-[:checked]:bg-primary/5 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring";

  const updateProfile = (patch: Partial<ReturnType<typeof valueOf>["mentorshipProfile"]>) =>
    setDraft(prev => ({ ...prev, mentorshipProfile: { ...prev.mentorshipProfile, ...patch } }));

  const toggleNeed = (need: ResearchSupportType, checked: boolean) => setDraft(prev => ({
    ...prev,
    supportTypes: checked ? [...new Set([...prev.supportTypes, need])] : prev.supportTypes.filter(value => value !== need),
  }));

  const profile = editing ? draft.mentorshipProfile : saved.mentorshipProfile;
  const visible = editing ? draft : saved;
  const profileTitle = profile.discoveryTitle.trim() || baseline.title;
  const titleNeedsAttention = isMentorDiscoveryPlaceholder(profileTitle);
  const fieldForTitle = draft.researchAreas[0] || projectField;
  const suggestedTitle = fieldForTitle
    ? text(`Tìm cố vấn về ${fieldForTitle}`, `Looking for a mentor in ${fieldForTitle}`)
    : text("Nhóm tìm cố vấn nghiên cứu", "Research team looking for a mentor");
  const needsWarning = draft.mentoringNeeds.trim() && isMentorDiscoveryPlaceholder(draft.mentoringNeeds)
    ? text("Ghi chú hỗ trợ có vẻ là nội dung thử hoặc bị lặp và sẽ được ẩn trên hồ sơ.", "The support note looks like test or repeated text and will be hidden on the profile.")
    : "";
  const introductionWarning = !draft.summary.trim()
    ? text(
        "Thêm vài câu giới thiệu (ít nhất 10 ký tự có nghĩa) để giảng viên có thể tìm thấy nhóm trong mục Khám phá.",
        "Add a short introduction (at least 10 meaningful characters) so lecturers can discover your team.",
      )
    : isMentorDiscoveryPlaceholder(draft.summary)
      ? text(
          "Phần giới thiệu đang là nội dung thử, chỉ gồm số hoặc bị lặp nên hồ sơ chưa thể hiển thị với giảng viên. Hãy viết ngắn gọn bằng chữ về điều nhóm quan tâm.",
          "The introduction looks like test, numeric-only, or repeated text, so this profile cannot be shown to lecturers yet. Write a brief sentence describing your topic.",
        )
      : !canPublish
        ? text(
            "Viết ít nhất 10 ký tự có nghĩa (tối thiểu 2 từ và có chữ cái) để bật hiển thị tìm cố vấn.",
            "Write at least 10 meaningful characters (at least 2 words with letters) to open mentor discovery.",
          )
        : "";
  const ownProfilePrivate = settings.memberConsentSummary?.members.find(member => member.role === "OWNER")?.profileVisibility === "PRIVATE";
  const authorizedTeam = teamPreview.isError ? undefined : teamPreview.data?.team;
  const sharedProfile = {
    title: baseline.title,
    discoveryTitle: profile.discoveryTitle.trim(),
    summary: visible.summary,
    researchAreas: visible.researchAreas,
    sharedCollaboration: profile.sharedCollaboration.trim(),
    researchClassification: {
      nodeIds: visible.sharedNodeIds, nodes: [...nodes.values()],
    },
    guidedResearchStage: currentStage,
    teamMemberCount: authorizedTeam?.teamMemberCount ?? settings.teamMemberCount ?? settings.memberConsentSummary?.totalMembers,
    members: authorizedTeam?.consentedMembers,
    supportTypes: visible.supportTypes,
    mentoringNeeds: visible.mentoringNeeds,
    supportUndecided: profile.supportUndecided,
    ongoingSupport: profile.ongoingSupport,
    sharedNeeds: visible.researchNeeds.needs.filter(need => need.status === "CONFIRMED" && need.sharedWithMentors === true),
  };

  return (
    <section className="mentor-preferences mx-auto w-full min-w-0 max-w-[46rem] space-y-4" aria-label={text("Hồ sơ tìm cố vấn", "Mentor discovery profile")} data-no-i18n>
      {!editing && <div className="flex flex-wrap items-center justify-between gap-2">
        <Badge variant={seeking ? "secondary" : "outline"}>{seeking ? text("Giảng viên có thể tìm thấy nhóm", "Visible in lecturer discovery") : text("Đang ẩn khỏi khám phá", "Hidden from lecturer discovery")}</Badge>
        <Button type="button" size="sm" variant="outline" onClick={() => { setEditing(true); goTo(0); }}>{text("Chỉnh sửa hồ sơ", "Edit profile")}</Button>
      </div>}

      {!editing ? (
        <>
          {!seeking && (
            <div
              role="status"
              className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs leading-5 text-amber-950 dark:text-amber-200"
            >
              <div className="flex min-w-0 flex-1 items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                <p>
                  {savedCanPublish
                    ? text(
                        "Hồ sơ hiện đang ẩn nên giảng viên chưa thấy dự án này trong mục Khám phá. Bật hiển thị khi nhóm đã sẵn sàng.",
                        "This profile is currently hidden from lecturer discovery. Publish it whenever your team is ready.",
                      )
                    : text(
                        "Hồ sơ đang ở chế độ ẩn và giảng viên chưa thể tìm thấy vì phần giới thiệu chưa đạt yêu cầu (cần ít nhất 10 ký tự có chữ có nghĩa, không chỉ gồm số hoặc ký tự lặp).",
                        "This profile is hidden from lecturer discovery because the introduction does not meet publishing requirements (at least 10 meaningful characters with letters, not numeric-only or repeated filler).",
                      )}
                </p>
              </div>
              {savedCanPublish ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={save.isPending || latest}
                  onClick={() => void saveProfile("finish")}
                >
                  {text("Mở tìm cố vấn", "Open mentor discovery")}
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => { setEditing(true); goTo(0); }}
                >
                  {text("Sửa để bật hiển thị", "Edit to publish")}
                </Button>
              )}
            </div>
          )}
          <MentorDiscoveryProfile profile={sharedProfile} />
          {ownProfilePrivate && <DiscoveryProfilePrivacyHint />}
          <div className="flex flex-wrap gap-2 border-t pt-4">
            <Button type="button" onClick={() => onDone?.(true)}>{text("Tìm cố vấn", "Find mentors")}</Button>
            <Button type="button" variant="outline" onClick={() => setPreviewOpen(true)}>{text("Xem hồ sơ giảng viên thấy", "Preview lecturer view")}</Button>
            {seeking && <Button type="button" variant="outline" disabled={save.isPending || latest} onClick={() => void saveProfile("hide")}>{text("Ẩn hồ sơ", "Hide profile")}</Button>}
          </div>
        </>
      ) : editingNeeds ? (
        <ResearchNeedsPanel inline canManage projectId={settings.id} isSeeking={seeking} discoveryMode={baseline.discovery}
          draft={draft.researchNeeds}
          onApply={(researchNeeds: ResearchNeedsDraft) => {
            setDraft(prev => ({ ...prev, researchNeeds }));
            setEditingNeeds(false);
            goTo(1);
          }}
          onClose={() => { setEditingNeeds(false); goTo(1); }}
        />
      ) : (
        <form className="space-y-5" onSubmit={event => {
          event.preventDefault();
          if (step === 2 && readyToSave) void saveProfile("finish");
        }}>
          <ol className="grid grid-cols-3 gap-2" aria-label={text("Tiến trình thiết lập", "Setup progress")}>
            {steps.map((label, index) => <li key={label} aria-current={step === index ? "step" : undefined} className={"border-b-2 pb-2 text-xs font-medium " + (step === index ? "border-primary text-foreground" : "border-border text-muted-foreground")}>
              {index + 1}. {label}
            </li>)}
          </ol>

          {latest && <div role="status" className="space-y-2 rounded-md border p-3 text-sm"><p>{t("A newer version is available. Your draft has been kept.")}</p>
            <Button size="sm" type="button" variant="outline" onClick={async () => {
              if (await canLeaveWorkspace()) { setBaseline(settings); setDraft(valueOf(settings)); setAddedTopics([]); save.reset(); }
            }}>{t("Load latest version")}</Button>
          </div>}

          <fieldset disabled={save.isPending} className="min-w-0 space-y-4">
            {step === 0 && <>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 space-y-1">
                  <h3 ref={stepHeading} tabIndex={-1} className="text-lg font-semibold tracking-tight">{text("Giới thiệu nhóm", "Team introduction")}</h3>
                  <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{baseline.title} · {stageLabel(currentStage)}</p>
                </div>
                {seeking && !dirty && <Button type="button" variant="ghost" size="sm" disabled={latest} onClick={() => void saveProfile("hide")}>{text("Ẩn hồ sơ", "Hide profile")}</Button>}
              </div>
              {(editTitle || titleNeedsAttention || profile.discoveryTitle) && <div className="space-y-1.5">
                <Label htmlFor={editorId + "-title"}>{text("Tiêu đề giới thiệu nghiên cứu", "Research profile title")}</Label>
                <Input id={editorId + "-title"} maxLength={120} value={draft.mentorshipProfile.discoveryTitle} placeholder={baseline.title}
                  onChange={event => updateProfile({ discoveryTitle: event.target.value })} />
                {titleNeedsAttention && <div className="space-y-2 text-xs text-muted-foreground">
                  <p>{text("Bạn có thể dùng tiêu đề rõ hơn cho hồ sơ tìm cố vấn.", "You can use a clearer title for mentor discovery.")}</p>
                  <Button type="button" size="sm" variant="outline" className="h-auto whitespace-normal text-left"
                    onClick={() => updateProfile({ discoveryTitle: suggestedTitle.slice(0, 120).trimEnd() })}
                  >{text("Dùng tiêu đề gợi ý", "Use suggested title")} · {suggestedTitle}</Button>
                </div>}
              </div>}
              <div className="space-y-2">
                <Label htmlFor={editorId + "-summary"}>{text("Nhóm đang nghiên cứu gì?", "What is your team researching?")}</Label>
                <textarea id={editorId + "-summary"} aria-describedby={editorId + "-summary-help"} className="min-h-20 w-full resize-y rounded-md border border-input bg-background p-3 text-sm leading-6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" rows={3} maxLength={2000} value={draft.summary} onChange={event => setDraft({ ...draft, summary: event.target.value })} placeholder={text("Ví dụ: Nhóm em quan tâm đến AI hỗ trợ học tập và muốn tìm cách bắt đầu.", "For example: We are curious about AI for learning and want help getting started.")} />
                <p id={editorId + "-summary-help"} className="text-xs leading-5 text-muted-foreground">{text("Viết 1–2 câu để giảng viên hiểu đề tài của nhóm.", "Introduce your research to lecturers in one or two sentences.")}</p>
                {draft.summary.trim() && introductionWarning && (
                  <div
                    role="status"
                    className="flex items-start gap-2 rounded-md border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs leading-5 text-amber-950 dark:text-amber-200"
                  >
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                    <p>{introductionWarning}</p>
                  </div>
                )}
                <fieldset className="min-w-0 space-y-2 pt-1">
                  <legend className="text-sm font-medium">{text("Lĩnh vực và chủ đề chia sẻ", "Shared fields and topics")}</legend>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs leading-5 text-muted-foreground">{text("Giảng viên chỉ thấy những mục có dấu chọn.", "Only checked items are shared with lecturers.")}</p>
                    {canSelectProjectDefaults && (
                      <Button type="button" size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={selectProjectDefaults}>
                        {text("Chọn tất cả từ dự án", "Select all from project")}
                      </Button>
                    )}
                  </div>
                  <MentorTopicSearch
                    selected={draft.sharedNodeIds}
                    areas={areas}
                    selectedAreas={draft.researchAreas}
                    onArea={name => setDraft(prev => ({ ...prev, researchAreas: [...prev.researchAreas, name] }))}
                    onSelect={option => {
                      setAddedTopics(prev => [...prev.filter(item => item.id !== option.id), option]);
                      setDraft(prev => ({ ...prev, sharedNodeIds: [...new Set([...prev.sharedNodeIds, option.id])] }));
                    }}
                  />
                  <div className="flex flex-wrap gap-2">
                    {[...areas].map(([key, name]) => {
                      const selected = draft.researchAreas.some(area => fieldKey(area) === key);
                      return <Button key={key} type="button" size="sm" variant={selected ? "secondary" : "outline"}
                        className="h-auto min-h-9 max-w-full whitespace-normal text-left [overflow-wrap:anywhere]" aria-pressed={selected}
                        disabled={!selected && draft.researchAreas.length >= 10}
                        onClick={() => setDraft(prev => ({ ...prev, researchAreas: selected ? prev.researchAreas.filter(area => fieldKey(area) !== key) : [...prev.researchAreas, name] }))}>
                        {selected && <Check aria-hidden="true" />}{name}
                      </Button>;
                    })}
                    {topicOptions.map(node => {
                      const selected = draft.sharedNodeIds.includes(node.id);
                      return <Button key={node.id} type="button" size="sm" variant={selected ? "secondary" : "outline"}
                        className="h-auto min-h-9 max-w-full whitespace-normal text-left [overflow-wrap:anywhere]" aria-pressed={selected}
                        disabled={!selected && draft.sharedNodeIds.length >= 20}
                        onClick={() => setDraft(prev => ({ ...prev, sharedNodeIds: selected ? prev.sharedNodeIds.filter(id => id !== node.id) : [...prev.sharedNodeIds, node.id] }))}>
                        {selected && <Check aria-hidden="true" />}{isVi ? node.labelVi || node.name : node.name}
                      </Button>;
                    })}
                  </div>
                </fieldset>
                {(!currentStage || currentStage === "DISCOVERY") && !draft.summary.trim() && <div className="space-y-2 rounded-md bg-muted/50 p-3 text-sm">
                  <p className="font-medium">{text("Câu mở đầu gợi ý", "Suggested introduction")}</p>
                  <p>{text("Nhóm em chưa có đề tài cụ thể và muốn được hướng dẫn cách chọn một hướng nghiên cứu để bắt đầu.", "Our team does not have a topic yet and would like help choosing a research direction to get started.")}</p>
                  <Button type="button" variant="outline" size="sm" onClick={() => setDraft({ ...draft, summary: text("Nhóm em chưa có đề tài cụ thể và muốn được hướng dẫn cách chọn một hướng nghiên cứu để bắt đầu.", "Our team does not have a topic yet and would like help choosing a research direction to get started.") })}>{text("Dùng gợi ý", "Use suggestion")}</Button>
                </div>}
              </div>
            </>}

            {step === 1 && (() => {
              const hasSharedNeeds = Boolean(sharedProfile.sharedNeeds?.length);
              const hasGeneralSelections = draft.supportTypes.length > 0 || profile.ongoingSupport || profile.supportUndecided;
              const generalCheckboxes = (
                <fieldset className="grid gap-2 sm:grid-cols-2">
                  <legend className="mb-2 text-sm text-muted-foreground">
                    {hasSharedNeeds
                      ? text("Chỉ chọn thêm nếu nhóm cần hỗ trợ rộng hơn ngoài các mục cụ thể ở trên.", "Only select extra areas if you need broader support beyond the specific needs above.")
                      : text("Chọn những việc phù hợp với nhóm.", "Choose the options that fit your team.")}
                  </legend>
                  {selectableTypes.map(need => <label className={choice} key={need}>
                    <input className="mt-0.5 accent-primary" type="checkbox" checked={draft.supportTypes.includes(need)} onChange={event => toggleNeed(need, event.target.checked)} />{localized(mentorNeedsLabels[need])}
                  </label>)}
                  <label className={choice}><input className="mt-0.5 accent-primary" type="checkbox" checked={profile.ongoingSupport} onChange={event => updateProfile({ ongoingSupport: event.target.checked })} />{text("Đồng hành cùng nhóm trong quá trình nghiên cứu", "Stay with the team throughout the research")}</label>
                  <label className={choice + " sm:col-span-2"}><input className="mt-0.5 accent-primary" type="checkbox" checked={profile.supportUndecided} onChange={event => updateProfile({ supportUndecided: event.target.checked })} />{hasSpecificMentorNeeds(sharedProfile) ? text("Mong được cố vấn định hướng thêm", "We would also welcome help finding a direction") : text("Chưa xác định nhu cầu cụ thể, mong được cố vấn định hướng thêm", "We are still defining our needs and would welcome help finding a direction")}</label>
                </fieldset>
              );

              return <>
                <h3 ref={stepHeading} tabIndex={-1} className="text-xl font-semibold tracking-tight">{text("Nhóm muốn cố vấn giúp gì?", "What would you like a mentor to help with?")}</h3>
                {hasSharedNeeds ? (
                  <div className="space-y-2 rounded-lg border border-border/80 bg-muted/35 px-3.5 py-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-medium text-foreground">{text("Nhu cầu đã chọn chia sẻ", "Needs approved for sharing")}</p>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-xs text-primary hover:text-primary"
                        onClick={event => { event.currentTarget.closest('[role="dialog"]')?.scrollTo?.(0, 0); setEditingNeeds(true); }}
                      >
                        {text("Chỉnh sửa", "Edit")}
                      </Button>
                    </div>
                    <ul className="list-disc space-y-1 pl-4 leading-5 text-foreground/90 [overflow-wrap:anywhere]">
                      {sharedProfile.sharedNeeds?.map(need => <li key={need.id}>{need.title}</li>)}
                    </ul>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {generalCheckboxes}
                    <Button type="button" size="sm" variant="outline" className="h-auto whitespace-normal text-left" onClick={event => { event.currentTarget.closest('[role="dialog"]')?.scrollTo?.(0, 0); setEditingNeeds(true); }}>
                      <Plus aria-hidden="true" />{text("Phân tích & thêm nhu cầu cụ thể", "Analyze & add specific needs")}
                    </Button>
                  </div>
                )}

                {hasSharedNeeds && (
                  <details className="rounded-lg border border-border/70 px-3.5 py-2.5" open={hasGeneralSelections}>
                    <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">
                      {text("Thêm nhóm hỗ trợ chung (tùy chọn)", "Add general support areas (optional)")}
                    </summary>
                    <div className="pt-3">{generalCheckboxes}</div>
                  </details>
                )}

                <div className="space-y-2"><Label htmlFor={editorId + "-needs"}>{text("Ghi chú bổ sung cho cố vấn (tùy chọn)", "Additional notes for mentors (optional)")}</Label>
                  <textarea id={editorId + "-needs"} className="w-full rounded-md border border-input bg-background p-3 text-sm leading-6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" rows={3} maxLength={2000} placeholder={text("Nhóm đang gặp khó khăn gì, muốn giảng viên góp ý phần nào, hoặc mong muốn tần suất trao đổi ra sao?", "What is your team struggling with, what feedback are you seeking, or how often would you like to meet?")} value={draft.mentoringNeeds} onChange={event => setDraft({ ...draft, mentoringNeeds: event.target.value })} />
                  {needsWarning && <p className="text-xs text-muted-foreground">{needsWarning}</p>}
                  {canReusePreviousNotes && <Button type="button" size="sm" variant="outline"
                    onClick={() => setDraft(prev => ({ ...prev, mentoringNeeds: needsWithPreviousNotes }))}
                  >{text("Thêm ghi chú hỗ trợ đã lưu", "Add saved support notes")}</Button>}
                </div>
                {saved.mentorshipProfile.sharedCollaboration && (
                  <div className="space-y-2">
                    <Label htmlFor={editorId + "-collaboration"}>{text("Hình thức & tần suất trao đổi (tùy chọn)", "Preferred meeting format & frequency (optional)")}</Label>
                    <Input id={editorId + "-collaboration"} maxLength={200} value={profile.sharedCollaboration}
                      placeholder={text("Ví dụ: trao đổi trực tuyến 2 buổi mỗi tháng", "For example: two online meetings per month")}
                      onChange={event => updateProfile({ sharedCollaboration: event.target.value })} />
                  </div>
                )}
              </>;
            })()}

            {step === 2 && <>
              <h3 ref={stepHeading} tabIndex={-1} className="text-xl font-semibold tracking-tight">{text("Xem lại hồ sơ tìm cố vấn", "Review your mentor discovery profile")}</h3>
              <MentorDiscoveryProfile
                profile={sharedProfile}
                onEditTitle={() => { setEditTitle(true); goTo(0); }}
                onEditIntroduction={() => goTo(0)}
                onEditNeeds={() => goTo(1)}
              />
              {ownProfilePrivate && <DiscoveryProfilePrivacyHint />}
              {!canPublish ? (
                <div
                  role="alert"
                  className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-3 text-xs leading-5 text-amber-950 dark:text-amber-200"
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="font-semibold">
                        {text("Hồ sơ chưa thể hiển thị với giảng viên", "Profile cannot be published to lecturers yet")}
                      </p>
                      <p>{introductionWarning}</p>
                      {!seeking && (
                        <p className="text-amber-900/90 dark:text-amber-200/90">
                          {text(
                            "Nếu lưu lúc này, hồ sơ chỉ được lưu nháp ở chế độ ẩn và sẽ không xuất hiện trong mục Khám phá của giảng viên.",
                            "Saving now will keep this profile as a hidden draft and it will not appear in lecturer discovery.",
                          )}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="pl-6">
                    <Button type="button" size="sm" variant="outline" onClick={() => goTo(0)}>
                      {text("Quay lại sửa giới thiệu", "Edit introduction")}
                    </Button>
                  </div>
                </div>
              ) : !seeking ? (
                <div
                  role="status"
                  className="flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs leading-5 text-emerald-950 dark:text-emerald-200"
                >
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <p>
                    {text(
                      "Hồ sơ đã đạt yêu cầu. Sau khi bấm \"Lưu và mở tìm cố vấn\", dự án sẽ hiển thị trong mục Khám phá của giảng viên đã xác minh.",
                      "Your profile is ready. Clicking \"Save and open mentor discovery\" will make this project visible to verified lecturers in Discover.",
                    )}
                  </p>
                </div>
              ) : null}
              {needsWarning && <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <p>{needsWarning}</p>
                <Button type="button" size="sm" variant="ghost" onClick={() => goTo(1)}>{text("Sửa ghi chú", "Edit note")}</Button>
              </div>}
              {teamPreview.isPending && <p role="status" className="text-xs text-muted-foreground">
                {text("Đang tải hồ sơ học thuật đã chia sẻ…", "Loading shared academic profiles…")}
              </p>}
              {teamPreview.isError && <div role="status" className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                {text("Chưa tải được hồ sơ học thuật đã chia sẻ.", "Shared academic profiles could not be loaded.")}
                <Button type="button" size="sm" variant="ghost" onClick={() => void teamPreview.refetch()}>{t("Try again")}</Button>
              </div>}
              <p className="border-t border-border/70 pt-3 text-xs leading-5 text-muted-foreground">
                {text("Chỉ giảng viên đã xác minh xem được hồ sơ khi mở tìm cố vấn. Tài nguyên nội bộ của dự án vẫn riêng tư.", "Only verified lecturers can view the published profile. Internal project resources stay private.")}
              </p>
            </>}
          </fieldset>

          <div className="mentor-setup-actions sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-2 border-t border-border bg-card pb-2 pt-3">
            <div className="flex flex-wrap gap-1">
              {step > 0 && <Button type="button" size="sm" variant="ghost" disabled={save.isPending} onClick={() => goTo(step === 2 ? 1 : 0)}><ArrowLeft aria-hidden="true" />{text("Quay lại", "Back")}</Button>}
              {dirty && !seeking && (step < 2 || canPublish) && <Button type="button" size="sm" variant="outline" disabled={save.isPending || latest} onClick={() => void saveProfile("draft")}>{text("Lưu nháp", "Save draft")}</Button>}
              <Button type="button" size="sm" className={step > 0 ? "hidden sm:inline-flex" : undefined} variant="ghost" disabled={save.isPending} onClick={async () => {
                if (await canLeaveWorkspace()) { setDraft(valueOf(baseline)); setEditing(false); save.reset(); onDone?.(); }
              }}>{t("Cancel")}</Button>
            </div>
            {step === 2 && !seeking && canPublish && <Button type="button" variant="outline" disabled={save.isPending || latest} onClick={() => void saveProfile("direct")}>{text("Lưu để mời trực tiếp", "Save for direct invitations")}</Button>}
            {step < 2 ? <Button key="next" className="ml-auto" type="button" disabled={save.isPending} onClick={event => { event.preventDefault(); goTo(step === 0 ? 1 : 2); }}>{text("Tiếp tục", "Continue")}<ArrowRight aria-hidden="true" /></Button>
              : <Button key="save" type="submit" variant={canPublish || seeking ? "default" : "secondary"} disabled={save.isPending || latest || !readyToSave}>{save.isPending ? t("Saving…") : finishLabel}</Button>}
          </div>
        </form>
      )}

      {save.error && <p role="alert" className="text-sm text-destructive">{t(conflict ? "Project settings changed. Refresh before saving again." : "Could not save discovery settings")}</p>}

      {previewOpen && <ResearchTeamDossierSheet projectId={settings.id} mode="owner-preview" onClose={() => setPreviewOpen(false)} />}
    </section>
  );
}
