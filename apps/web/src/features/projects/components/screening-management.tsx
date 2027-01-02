import { useId, useState } from "react";
import { Check, User, Users } from "lucide-react";
import type { ScreeningBoard, ScreeningSettings, ScreeningPhase, ScreeningTeamWorkflowGuidance, WorkspacePerson } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { useI18n } from "@/i18n";
import { screeningApi } from "../api/screening.api";
import { useUnsavedWorkspace, canLeaveWorkspace } from "./workspace-common";
import { ScreeningError, useScreeningCommand } from "./screening-common";

export const screeningWorkflowLabels = {
  SIMPLE: "One stage, one reviewer",
  INDEPENDENT: "One stage, two independent reviewers",
  TWO_STAGE: "Two stages, two independent reviewers per stage",
  COLLABORATIVE: "Legacy collaborative workflow",
};

type ScreeningWorkflow = keyof typeof screeningWorkflowLabels;

const WORKFLOW_CARD_OPTIONS: Array<{
  id: "SIMPLE" | "INDEPENDENT";
  icon: typeof User;
  shortTitle: string;
  fit: string;
}> = [
  {
    id: "SIMPLE",
    icon: User,
    shortTitle: "One reviewer",
    fit: "For individual work or a quick literature review.",
  },
  {
    id: "INDEPENDENT",
    icon: Users,
    shortTitle: "Two independent reviewers",
    fit: "Reviews stay hidden until both are submitted. Disagreements open a discussion.",
  },
];

export function screeningWorkflow(settings: Pick<ScreeningSettings, "reviewMode" | "screeningMode">): ScreeningWorkflow {
  return settings.reviewMode === "INDEPENDENT" && settings.screeningMode === "TWO_STAGE"
    ? "TWO_STAGE"
    : settings.reviewMode;
}

const lines = (text: string) => text.split("\n").map(s => s.trim()).filter(Boolean);

function snapshotFromSettings(s: ScreeningSettings) {
  return JSON.stringify({
    screeningMode: "SINGLE_STAGE",
    reviewMode: s.reviewMode,
    blindReview: s.reviewMode === "INDEPENDENT" ? true : s.blindReview,
    resolutionPolicy: s.reviewMode === "INDEPENDENT" ? "CONSENSUS" : s.resolutionPolicy,
    requiredReviewers: s.requiredReviewers,
    consensusPolicy: s.consensusPolicy,
    consensusWindowHours: s.consensusWindowHours ?? 48,
    adjudicationReminderHours: s.adjudicationReminderHours ?? 72,
    adjudicationReassignHours: s.adjudicationReassignHours ?? 168,
    preferredAdjudicatorId: s.preferredAdjudicatorId ?? "",
    adjudicationCoordinatorIds: s.adjudicationCoordinatorIds ?? [],
    authorizedAdjudicatorIds: s.authorizedAdjudicatorIds ?? [],
    allowConservativeFullText: s.allowConservativeFullText ?? false,
    inclusionCriteria: lines(s.inclusionCriteria.join("\n")),
    exclusionCriteria: lines(s.exclusionCriteria.join("\n")),
    researchQuestions: lines(s.researchQuestions.join("\n")),
  });
}

export function ScreeningSettingsForm({
  projectId,
  settings,
  teamGuidance,
  defaultOpenCriteria: _defaultOpenCriteria = false,
  hideIntro = false,
  onReturnToPaper,
}: {
  projectId: string;
  settings: ScreeningSettings;
  teamGuidance?: ScreeningTeamWorkflowGuidance;
  adjudicatorOptions?: Array<WorkspacePerson & { mentor: boolean }>;
  defaultOpenCriteria?: boolean;
  hideIntro?: boolean;
  onReturnToPaper?: () => void;
}) {
  const { t } = useI18n();
  const workflowHintId = useId();
  const [required, setRequired] = useState(settings.requiredReviewers), [policy, setPolicy] = useState(settings.consensusPolicy);
  const [reviewMode, setReviewMode] = useState(settings.reviewMode), [blindReview, setBlindReview] = useState(settings.blindReview), [resolutionPolicy, setResolutionPolicy] = useState(settings.resolutionPolicy);
  const [authorized, setAuthorized] = useState(settings.authorizedAdjudicatorIds ?? []), [conservative, setConservative] = useState(settings.allowConservativeFullText ?? false);
  const [preferred, setPreferred] = useState(settings.preferredAdjudicatorId ?? ""), [coordinators, setCoordinators] = useState(settings.adjudicationCoordinatorIds ?? []), [hours, setHours] = useState(settings.consensusWindowHours ?? 48);
  const [stages, setStages] = useState<ScreeningPhase[]>(["TITLE_ABSTRACT"]);
  const [questions, setQuestions] = useState(settings.researchQuestions.join("\n")), [include, setInclude] = useState(settings.inclusionCriteria.join("\n")), [exclude, setExclude] = useState(settings.exclusionCriteria.join("\n"));
  const command = useScreeningCommand(projectId), [saved, setSaved] = useState(false), [replacedCount, setReplacedCount] = useState(0), [updatedCriteriaCount, setUpdatedCriteriaCount] = useState(0), [baseVersion, setBaseVersion] = useState(settings.version);
  const [savedBaseline, setSavedBaseline] = useState(() => snapshotFromSettings(settings));
  const [reminderHours, setReminderHours] = useState(settings.adjudicationReminderHours ?? 72), [reassignHours, setReassignHours] = useState(settings.adjudicationReassignHours ?? 168);
  const effectiveScreeningMode = "SINGLE_STAGE" as const;
  const effectiveWorkflowKind = "TEAM_SCREENING" as const;
  const effectiveStages: ScreeningPhase[] = [stages[0] ?? "TITLE_ABSTRACT"];
  const effectiveBlindReview = reviewMode === "INDEPENDENT" ? true : blindReview;
  const effectiveResolutionPolicy = reviewMode === "INDEPENDENT" ? "CONSENSUS" : resolutionPolicy;
  const normalizedInclude = lines(include);
  const normalizedExclude = lines(exclude);
  const normalizedQuestions = lines(questions);
  const workflowChanged =
    (settings.screeningMode ?? "SINGLE_STAGE") !== "SINGLE_STAGE" ||
    reviewMode !== settings.reviewMode ||
    required !== settings.requiredReviewers;
  const criteriaChanged =
    JSON.stringify(normalizedInclude) !== JSON.stringify(lines(settings.inclusionCriteria.join("\n"))) ||
    JSON.stringify(normalizedExclude) !== JSON.stringify(lines(settings.exclusionCriteria.join("\n"))) ||
    JSON.stringify(normalizedQuestions) !== JSON.stringify(lines(settings.researchQuestions.join("\n")));
  const canSyncUnsubmitted = (workflowChanged || criteriaChanged) && reviewMode !== "COLLABORATIVE";
  const payload = {
    workflowKind: effectiveWorkflowKind,
    consensusWindowHours: hours,
    adjudicationReminderHours: reminderHours,
    adjudicationReassignHours: reassignHours,
    preferredAdjudicatorId: preferred || null,
    adjudicationCoordinatorIds: coordinators,
    statementWindowHours: hours,
    authorizedAdjudicatorIds: authorized,
    allowConservativeFullText: conservative,
    ...(reviewMode !== "COLLABORATIVE" ? { screeningMode: effectiveScreeningMode } : {}),
    reviewMode,
    blindReview: effectiveBlindReview,
    resolutionPolicy: effectiveResolutionPolicy,
    expectedVersion: baseVersion,
    requiredReviewers: required,
    consensusPolicy: policy,
    aiAssisted: settings.aiAssisted,
    researchQuestions: normalizedQuestions,
    inclusionCriteria: normalizedInclude,
    exclusionCriteria: normalizedExclude,
    stages: effectiveStages,
    ...(canSyncUnsubmitted ? { applyToUnsubmittedRounds: true } : {}),
  };
  const currentSnapshot = JSON.stringify({
    screeningMode: effectiveScreeningMode,
    reviewMode,
    blindReview: effectiveBlindReview,
    resolutionPolicy: effectiveResolutionPolicy,
    requiredReviewers: required,
    consensusPolicy: policy,
    consensusWindowHours: hours,
    adjudicationReminderHours: reminderHours,
    adjudicationReassignHours: reassignHours,
    preferredAdjudicatorId: preferred,
    adjudicationCoordinatorIds: coordinators,
    authorizedAdjudicatorIds: authorized,
    allowConservativeFullText: conservative,
    inclusionCriteria: normalizedInclude,
    exclusionCriteria: normalizedExclude,
    researchQuestions: normalizedQuestions,
  });
  const dirty = currentSnapshot !== savedBaseline;
  const hasRemoteConflict = settings.version > baseVersion;
  useUnsavedWorkspace(dirty || command.isPending);

  const workflow = screeningWorkflow({ reviewMode, screeningMode: effectiveScreeningMode });
  const selectWorkflow = (option: ScreeningWorkflow) => {
    const mode = option === "TWO_STAGE" ? "INDEPENDENT" : option;
    setReviewMode(mode);
    setRequired(mode === "INDEPENDENT" ? 2 : 1);
    setBlindReview(mode === "INDEPENDENT");
    setStages(["TITLE_ABSTRACT"]);
    if (mode === "COLLABORATIVE") setResolutionPolicy("ADJUDICATION");
  };
  const applyRecommendedMode = (target: "SIMPLE" | "INDEPENDENT") => {
    selectWorkflow(target);
    setResolutionPolicy("CONSENSUS");
  };

  return <form className="screening-form !mt-0 !gap-3.5" onSubmit={async e => {
    e.preventDefault();
    setSaved(false);
    setReplacedCount(0);
    setUpdatedCriteriaCount(0);
    let version = baseVersion;
    let replaced = 0;
    let updatedCriteria = 0;
    if (await command.run(payload, async clientKey => {
      const result = await screeningApi.configure(projectId, { ...payload, clientKey }) as { version: number; replacedUnsubmittedCount?: number; updatedCriteriaCount?: number };
      version = result.version;
      replaced = result.replacedUnsubmittedCount ?? 0;
      updatedCriteria = result.updatedCriteriaCount ?? 0;
      return result;
    })) {
      setSaved(true);
      setReplacedCount(replaced);
      setUpdatedCriteriaCount(updatedCriteria);
      setBaseVersion(version);
      setBlindReview(effectiveBlindReview);
      setResolutionPolicy(effectiveResolutionPolicy);
      setInclude(normalizedInclude.join("\n"));
      setExclude(normalizedExclude.join("\n"));
      setQuestions(normalizedQuestions.join("\n"));
      setSavedBaseline(currentSnapshot);
    }
  }}>
    {!hideIntro && (
      <p className="text-xs text-muted-foreground">{t("Saved changes set the rules for new rounds. Rounds with submitted reviews keep their original rules and history.")}</p>
    )}
    {teamGuidance?.mismatchKind && !workflowChanged && (
      <div role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs space-y-2">
        <p className="font-medium text-foreground">
          {t(teamGuidance.mismatchKind === "SOLO_WITH_TWO_REVIEWER_SETTINGS"
            ? "Eligible reviewers: {{count}}. The saved workflow requires two independent reviewers."
            : teamGuidance.mismatchKind === "TEAM_WITH_SIMPLE_SETTINGS"
              ? "There are {{count}} eligible team members. The saved workflow uses one reviewer."
              : "Two-stage screening requires two independent reviewers. Eligible members: {{count}}.",
            { count: teamGuidance.eligibleReviewerCount },
          )}
        </p>
        {teamGuidance.mismatchKind === "SOLO_WITH_TWO_REVIEWER_SETTINGS" && reviewMode !== "SIMPLE" && (
          <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => applyRecommendedMode("SIMPLE")}>
            {t("Use one reviewer for new rounds")}
          </Button>
        )}
        {teamGuidance.mismatchKind === "TEAM_WITH_SIMPLE_SETTINGS" && reviewMode !== "INDEPENDENT" && (
          <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => applyRecommendedMode("INDEPENDENT")}>
            {t("Use two independent reviewers for new rounds")}
          </Button>
        )}
      </div>
    )}
    <fieldset className="grid-cols-[minmax(0,1fr)]" disabled={command.isPending}>
      <legend className="sr-only">{t("Rules for new rounds")}</legend>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-foreground">{t("Review workflow")}</span>
          {teamGuidance && (
            <span className="text-xs text-muted-foreground tabular-nums">
              {teamGuidance.eligibleReviewerCount} {t(teamGuidance.eligibleReviewerCount === 1 ? "eligible reviewer" : "eligible reviewers")}
            </span>
          )}
        </div>

        {settings.reviewMode === "COLLABORATIVE" && (
          <label className="min-w-0 max-w-md">
            {t("Review workflow")}
            <select className="w-full min-w-0" aria-describedby={workflowHintId} value={workflow} onChange={event => selectWorkflow(event.target.value as ScreeningWorkflow)}>
              <option value="COLLABORATIVE">{t(screeningWorkflowLabels.COLLABORATIVE)}</option>
              <option value="SIMPLE">{t(screeningWorkflowLabels.SIMPLE)}</option>
              <option value="INDEPENDENT">{t(screeningWorkflowLabels.INDEPENDENT)}</option>
            </select>
          </label>
        )}

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="group" aria-label={t("Review workflow")} aria-describedby={workflowHintId}>
          {WORKFLOW_CARD_OPTIONS.map(({ id, icon: Icon, shortTitle, fit }) => {
            const selected = reviewMode === id;
            const recommended = teamGuidance?.recommendedReviewMode === id;
            return (
              <button
                key={id}
                type="button"
                data-workflow={id}
                aria-pressed={selected}
                disabled={command.isPending}
                data-selected={selected ? "true" : "false"}
                onClick={() => { if (!selected) selectWorkflow(id); }}
                className="screening-workflow-card"
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-foreground">
                    <Icon className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />
                    <span>{t(shortTitle)}</span>
                  </span>
                  {selected ? (
                    <Check className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />
                  ) : recommended ? (
                    <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary shrink-0">
                      {t("Recommended for this team")}
                    </span>
                  ) : null}
                </div>
                <span className="text-[11.5px] text-muted-foreground leading-snug">{t(fit)}</span>
              </button>
            );
          })}
        </div>

        <p id={workflowHintId} className="sr-only">
          {t(workflow === "INDEPENDENT"
              ? "Two people assess the paper separately in one stage. Each review stays hidden until both are submitted."
              : workflow === "SIMPLE"
                ? "One person opens the paper and submits a review directly."
                : "Review and record the decision according to the existing collaborative rules.")}
        </p>
      </div>

      {workflowChanged && reviewMode === "INDEPENDENT" && teamGuidance && teamGuidance.eligibleReviewerCount < 2 && (
        <p role="status" className="rounded-md border border-warning/30 bg-warning/10 p-2.5 text-xs">
          {t("There are {{count}} eligible reviewers. This workflow needs two before a round can be completed.", { count: teamGuidance.eligibleReviewerCount })}
        </p>
      )}

      {reviewMode === "INDEPENDENT" && (() => {
        const clampedHours = Math.min(336, Math.max(1, Number.isFinite(hours) ? hours : 48));
        const remindBefore = Math.min(6, Math.max(1, Math.round(clampedHours / 4)));
        return (
          <label className="screening-inline-field rounded-lg border border-border bg-muted/20 px-3.5 py-2.5">
            <span className="min-w-0 flex-1 space-y-1">
              <span className="block text-[13px] font-medium text-foreground">Thời hạn thảo luận tham khảo</span>
              <span className="block text-[11.5px] leading-snug text-muted-foreground">
                Khi 2 người bất đồng · nhắc trước hạn ~{remindBefore}g · quá {clampedHours}g chỉ báo trễ, không tự khóa hay loại bài.
              </span>
              <span className="block text-[11.5px] leading-snug text-muted-foreground">
                Hạn nhận bài từ hàng đợi cố định: <strong className="font-medium text-foreground/85">24g + 12g trễ hạn</strong> (gia hạn tối đa <strong className="font-medium text-foreground/85">1 lần +24g</strong>).
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5 shrink-0">
              <input className="w-20 text-center tabular-nums" type="number" min={1} max={336} value={hours} onChange={e => setHours(Number(e.target.value))} required />
              <span className="text-xs text-muted-foreground">giờ</span>
            </span>
          </label>
        );
      })()}

      <div className="border-t border-border pt-3 space-y-2.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h4 className="!m-0 text-xs font-semibold text-foreground">{t("Review criteria and research questions")}</h4>
          <span className="text-[11.5px] text-muted-foreground">{t("Enter one criterion or question per line.")}</span>
        </div>
        <div className="screening-form-grid">
          <label>Tiêu chí đưa vào
            <textarea
              value={include}
              onChange={e => setInclude(e.target.value)}
              rows={2}
              maxLength={15000}
              placeholder="VD: Nghiên cứu thực nghiệm từ 2020–2026"
            />
          </label>
          <label>Tiêu chí loại ra
            <textarea
              value={exclude}
              onChange={e => setExclude(e.target.value)}
              rows={2}
              maxLength={15000}
              placeholder="VD: Không có toàn văn hoặc chưa bình duyệt"
            />
          </label>
        </div>
        {settings.questionOptions?.length ? (
          <div className="rounded-lg border border-border bg-muted/35 p-2.5 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
              <span className="font-medium text-foreground">Câu hỏi nghiên cứu từ Kế hoạch nghiên cứu ({settings.questionOptions.length})</span>
              <span className="text-[11px] text-muted-foreground">Nguồn chuẩn cho tag RQ khi sàng lọc &amp; lọc Thư viện</span>
            </div>
            <ul className="space-y-1 text-xs text-muted-foreground">
              {settings.questionOptions.map((qItem, idx) => (
                <li key={qItem.id} className="flex items-baseline gap-1.5 leading-snug">
                  <strong className="shrink-0 font-mono text-[11px] text-primary">RQ{idx + 1}</strong>
                  <span className="min-w-0 break-words">{qItem.text}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <label>Ghi chú câu hỏi cho quy trình (tùy chọn)
          <textarea
            name="researchQuestions"
            value={questions}
            onChange={e => setQuestions(e.target.value)}
            rows={2}
            maxLength={30000}
            placeholder="VD: Ghi chú thêm cách đối chiếu câu hỏi khi sàng lọc (không tạo thêm tag RQ)"
          />
        </label>
      </div>
    </fieldset>
    {hasRemoteConflict && <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 p-3 text-xs"><p role="status" className="flex-1">Cấu hình đã thay đổi. Bản nháp của bạn vẫn được giữ; tải cấu hình hiện tại trước khi lưu.</p><Button type="button" size="sm" variant="outline" disabled={command.isPending} onClick={async () => { if (!(await canLeaveWorkspace())) return; setPreferred(settings.preferredAdjudicatorId ?? ""); setCoordinators(settings.adjudicationCoordinatorIds ?? []); setHours(settings.consensusWindowHours ?? 48); setReminderHours(settings.adjudicationReminderHours ?? 72); setReassignHours(settings.adjudicationReassignHours ?? 168); setAuthorized(settings.authorizedAdjudicatorIds ?? []); setConservative(settings.allowConservativeFullText ?? false); setStages(["TITLE_ABSTRACT"]); setReviewMode(settings.reviewMode); setBlindReview(settings.blindReview); setResolutionPolicy(settings.resolutionPolicy); setRequired(settings.requiredReviewers); setPolicy(settings.consensusPolicy); setQuestions(settings.researchQuestions.join("\n")); setInclude(settings.inclusionCriteria.join("\n")); setExclude(settings.exclusionCriteria.join("\n")); setBaseVersion(settings.version); setSavedBaseline(snapshotFromSettings(settings)); }}>Tải cấu hình hiện tại</Button></div>}
    <ScreeningError error={command.error} />
    <div className="flex flex-wrap items-center gap-2 pt-1">
      <Button disabled={command.isPending || hasRemoteConflict || (!dirty && settings.version > 0)}>Lưu cấu hình cho vòng mới</Button>
      {onReturnToPaper && (
        <Button type="button" variant="outline" onClick={onReturnToPaper}>
          ← Quay lại bài đang đọc
        </Button>
      )}
      {!dirty && settings.version > 0 && !saved && !hasRemoteConflict && (
        <span className="text-xs text-muted-foreground">Chưa có thay đổi mới để lưu.</span>
      )}
    </div>
    {saved && (
      <p role="status" className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-300">
        {replacedCount > 0 && updatedCriteriaCount > 0
          ? `Đã lưu cấu hình mới, thay thế ${replacedCount} bài và cập nhật tiêu chí cho ${updatedCriteriaCount} bài chưa có phiếu (vòng đã có phiếu giữ nguyên lịch sử).`
          : replacedCount > 0
            ? `Đã lưu cấu hình mới và cập nhật ${replacedCount} bài chưa có phiếu sang quy trình hiện hành (snapshot và phiếu lịch sử được giữ nguyên).`
            : updatedCriteriaCount > 0
              ? `Đã lưu cấu hình mới và đồng bộ tiêu chí cho ${updatedCriteriaCount} bài chưa có phiếu (các vòng đã có phiếu giữ nguyên snapshot).`
              : "Đã lưu cấu hình cho vòng mới (snapshot và phiếu lịch sử được giữ nguyên)."}
      </p>
    )}
  </form>;
}

export function ScreeningAssignmentDialog({ projectId, board, roundIds, onClose }: { projectId: string; board: ScreeningBoard; roundIds: string[]; onClose: () => void }) {
  const closed = board.items.some(p => p.round && roundIds.includes(p.round.id) && p.round.reviewerIntakeClosed);
  const [mode, setMode] = useState<"AUTO" | "MANUAL">("AUTO"), [people, setPeople] = useState<string[]>([]), [due, setDue] = useState("");
  const command = useScreeningCommand(projectId); useUnsavedWorkspace(people.length > 0 || Boolean(due) || command.isPending);
  return <Dialog open onOpenChange={async open => { if (!open && !command.isPending && await canLeaveWorkspace()) onClose(); }}><DialogContent className="screening-workspace" closeLabel="Đóng" data-no-i18n><DialogTitle>Phân công {roundIds.length} bài báo</DialogTitle><DialogDescription>Chỉ phân công thành viên đang hoạt động. Phiếu đã gửi được giữ nguyên.</DialogDescription>
    <form className="screening-form" onSubmit={async e => { e.preventDefault(); const payload = { roundIds, mode, reviewerIds: people, dueAt: due ? new Date(due).toISOString() : null }; if (await command.run(payload, clientKey => screeningApi.assign(projectId, { ...payload, clientKey }))) { setPeople([]); setDue(""); onClose(); } }}>
      <label>Cách phân công<select disabled={command.isPending} value={mode} onChange={e => setMode(e.target.value as typeof mode)}><option value="AUTO">Tự động cân bằng số phiếu đang chờ</option><option value="MANUAL">Chọn người đánh giá</option></select></label>
      {mode === "MANUAL" && <fieldset disabled={command.isPending}><legend>Người đánh giá</legend>{board.people.map(p => <label className="screening-check" key={p.id}><input type="checkbox" checked={people.includes(p.id)} onChange={e => setPeople(old => e.target.checked ? [...old, p.id] : old.filter(id => id !== p.id))} />{p.name}</label>)}</fieldset>}
      <label>Hạn gửi phiếu (không bắt buộc)<input disabled={command.isPending} type="datetime-local" value={due} onChange={e => setDue(e.target.value)} /></label>
      <p>Tự động giữ phân công còn hợp lệ, ưu tiên người không đề xuất bài rồi cân bằng số phiếu chờ. Nhóm ít người vẫn có thể phân công người đề xuất; lựa chọn thủ công luôn được hỗ trợ. Số người cần theo cấu hình đã lưu của từng vòng.</p>
      {closed && <p role="status">Có vòng đã đủ phiếu và khóa danh sách reviewer. Bỏ chọn vòng đó trước khi phân công; hai reviewer thảo luận và cập nhật phiếu của mình.</p>}
      <ScreeningError error={command.error} /><Button disabled={closed || command.isPending || (mode === "MANUAL" && people.length < 1)}>{command.isPending ? "Đang phân công…" : "Xác nhận phân công"}</Button>
    </form></DialogContent></Dialog>;
}
