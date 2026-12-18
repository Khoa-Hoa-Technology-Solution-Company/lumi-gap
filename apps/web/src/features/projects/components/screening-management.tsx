import { useState } from "react";
import type { ScreeningBoard, ScreeningSettings, ScreeningPhase, ScreeningTeamWorkflowGuidance, WorkspacePerson } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { screeningApi } from "../api/screening.api";
import { useUnsavedWorkspace, canLeaveWorkspace } from "./workspace-common";
import { ScreeningError, useScreeningCommand } from "./screening-common";

export function ScreeningSettingsForm({
  projectId,
  settings,
  teamGuidance,
  defaultOpenCriteria = false,
  onReturnToPaper,
}: {
  projectId: string;
  settings: ScreeningSettings;
  teamGuidance?: ScreeningTeamWorkflowGuidance;
  adjudicatorOptions?: Array<WorkspacePerson & { mentor: boolean }>;
  defaultOpenCriteria?: boolean;
  onReturnToPaper?: () => void;
}) {
  const [required, setRequired] = useState(settings.requiredReviewers), [policy, setPolicy] = useState(settings.consensusPolicy), [assisted, setAssisted] = useState(settings.aiAssisted);
  const [reviewMode, setReviewMode] = useState(settings.reviewMode), [blindReview, setBlindReview] = useState(settings.blindReview), [resolutionPolicy, setResolutionPolicy] = useState(settings.resolutionPolicy);
  const [authorized, setAuthorized] = useState(settings.authorizedAdjudicatorIds ?? []), [conservative, setConservative] = useState(settings.allowConservativeFullText ?? false);
  const [preferred, setPreferred] = useState(settings.preferredAdjudicatorId ?? ""), [coordinators, setCoordinators] = useState(settings.adjudicationCoordinatorIds ?? []), [hours, setHours] = useState(settings.consensusWindowHours ?? 48);
  const [stages, setStages] = useState<ScreeningPhase[]>(settings.stages ?? ["TITLE_ABSTRACT"]);
  const [screeningMode, setScreeningMode] = useState<"SINGLE_STAGE" | "TWO_STAGE">(settings.screeningMode ?? "SINGLE_STAGE");
  const [questions, setQuestions] = useState(settings.researchQuestions.join("\n")), [include, setInclude] = useState(settings.inclusionCriteria.join("\n")), [exclude, setExclude] = useState(settings.exclusionCriteria.join("\n"));
  const command = useScreeningCommand(projectId), [saved, setSaved] = useState(false), [replacedCount, setReplacedCount] = useState(0), [baseVersion, setBaseVersion] = useState(settings.version);
  const [applyToUnsubmitted, setApplyToUnsubmitted] = useState(true);
  const lines = (text: string) => text.split("\n").map(s => s.trim()).filter(Boolean);
  const [reminderHours, setReminderHours] = useState(settings.adjudicationReminderHours ?? 72), [reassignHours, setReassignHours] = useState(settings.adjudicationReassignHours ?? 168);
  const effectiveScreeningMode: "SINGLE_STAGE" | "TWO_STAGE" = reviewMode === "SIMPLE" ? "SINGLE_STAGE" : screeningMode;
  const effectiveWorkflowKind = effectiveScreeningMode === "TWO_STAGE" ? "SYSTEMATIC_REVIEW" as const : "TEAM_SCREENING" as const;
  const effectiveStages: ScreeningPhase[] = effectiveScreeningMode === "TWO_STAGE" ? ["TITLE_ABSTRACT", "FULL_TEXT"] : [stages[0] ?? "TITLE_ABSTRACT"];
  const workflowChanged =
    effectiveScreeningMode !== (settings.screeningMode ?? "SINGLE_STAGE") ||
    reviewMode !== settings.reviewMode ||
    required !== settings.requiredReviewers;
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
    blindReview: reviewMode === "INDEPENDENT" ? true : blindReview,
    resolutionPolicy: reviewMode === "INDEPENDENT" ? "CONSENSUS" : resolutionPolicy,
    expectedVersion: baseVersion,
    requiredReviewers: required,
    consensusPolicy: policy,
    aiAssisted: assisted,
    researchQuestions: lines(questions),
    inclusionCriteria: lines(include),
    exclusionCriteria: lines(exclude),
    stages: effectiveStages,
    ...(workflowChanged ? { applyToUnsubmittedRounds: applyToUnsubmitted } : {}),
  };
  const dirty = effectiveScreeningMode !== (settings.screeningMode ?? "SINGLE_STAGE") || reminderHours !== (settings.adjudicationReminderHours ?? 72) || reassignHours !== (settings.adjudicationReassignHours ?? 168) || preferred !== (settings.preferredAdjudicatorId ?? "") || hours !== (settings.consensusWindowHours ?? 48) || JSON.stringify(coordinators) !== JSON.stringify(settings.adjudicationCoordinatorIds ?? []) || JSON.stringify(authorized) !== JSON.stringify(settings.authorizedAdjudicatorIds ?? []) || conservative !== (settings.allowConservativeFullText ?? false) || JSON.stringify(effectiveStages) !== JSON.stringify(settings.stages ?? ["TITLE_ABSTRACT"]) || reviewMode !== settings.reviewMode || blindReview !== settings.blindReview || resolutionPolicy !== settings.resolutionPolicy || required !== settings.requiredReviewers || policy !== settings.consensusPolicy || assisted !== settings.aiAssisted || questions !== settings.researchQuestions.join("\n") || include !== settings.inclusionCriteria.join("\n") || exclude !== settings.exclusionCriteria.join("\n");
  useUnsavedWorkspace(dirty || command.isPending);

  const applyRecommendedMode = (target: "SIMPLE" | "INDEPENDENT") => {
    setReviewMode(target);
    setRequired(target === "SIMPLE" ? 1 : 2);
    setBlindReview(target === "INDEPENDENT");
    setResolutionPolicy("CONSENSUS");
    if (target === "SIMPLE") {
      setScreeningMode("SINGLE_STAGE");
      setStages(["TITLE_ABSTRACT"]);
    }
  };

  return <form className="screening-form" onSubmit={async e => { e.preventDefault(); setSaved(false); setReplacedCount(0); let version = baseVersion; let replaced = 0; if (await command.run(payload, async clientKey => { const result = await screeningApi.configure(projectId, { ...payload, clientKey }) as { version: number; replacedUnsubmittedCount?: number }; version = result.version; replaced = result.replacedUnsubmittedCount ?? 0; return result; })) { setSaved(true); setReplacedCount(replaced); setBaseVersion(version); } }}>
    <p>Cấu hình v{settings.version}. Thay đổi chỉ áp dụng cho vòng bắt đầu sau khi lưu; snapshot vòng cũ và phiếu đã gửi được bảo toàn. Mỗi tiêu chí hoặc câu hỏi nằm trên một dòng.</p>
    {teamGuidance?.mismatchKind && (
      <div role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs space-y-2">
        <p className="font-medium text-foreground">
          {teamGuidance.mismatchKind === "SOLO_WITH_TWO_REVIEWER_SETTINGS"
            ? `Dự án hiện chỉ có ${teamGuidance.eligibleReviewerCount} thành viên đủ điều kiện sàng lọc, nhưng cấu hình đang yêu cầu 2 reviewer độc lập.`
            : teamGuidance.mismatchKind === "TEAM_WITH_SIMPLE_SETTINGS"
              ? `Dự án hiện có ${teamGuidance.eligibleReviewerCount} thành viên đủ điều kiện sàng lọc, nhưng cấu hình đang ở chế độ Đơn giản (1 reviewer).`
              : `Tổng quan hệ thống (2 giai đoạn) giữ yêu cầu đúng 2 reviewer độc lập; hiện dự án mới có ${teamGuidance.eligibleReviewerCount} thành viên đủ điều kiện.`}
        </p>
        {teamGuidance.mismatchKind === "SOLO_WITH_TWO_REVIEWER_SETTINGS" && reviewMode !== "SIMPLE" && (
          <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => applyRecommendedMode("SIMPLE")}>
            Chọn đề xuất: Đơn giản (1 reviewer) cho vòng mới
          </Button>
        )}
        {teamGuidance.mismatchKind === "TEAM_WITH_SIMPLE_SETTINGS" && reviewMode !== "INDEPENDENT" && (
          <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => applyRecommendedMode("INDEPENDENT")}>
            Chọn đề xuất: Độc lập (2 reviewer) cho vòng mới
          </Button>
        )}
      </div>
    )}
    <fieldset disabled={command.isPending}><legend className="sr-only">Quy tắc cho vòng mới</legend>
    <label>Chế độ sàng lọc
      <select
        value={effectiveScreeningMode}
        onChange={e => {
          const mode = e.target.value as "SINGLE_STAGE" | "TWO_STAGE";
          setScreeningMode(mode);
          if (mode === "TWO_STAGE") {
            setReviewMode("INDEPENDENT");
            setRequired(2);
            setBlindReview(true);
            setResolutionPolicy("CONSENSUS");
            setStages(["TITLE_ABSTRACT", "FULL_TEXT"]);
          } else {
            setStages(["TITLE_ABSTRACT"]);
          }
        }}
      >
        <option value="SINGLE_STAGE">Sàng lọc một giai đoạn (Dự án thông thường)</option>
        <option value="TWO_STAGE">Tổng quan hệ thống hai giai đoạn: Tiêu đề / Tóm tắt → Toàn văn</option>
      </select>
      <small>{effectiveScreeningMode === "TWO_STAGE" ? "Tổng quan hệ thống luôn yêu cầu đúng 2 reviewer độc lập và cổng chuyển sang Toàn văn." : "Hỗ trợ Đơn giản (1 reviewer khi làm độc lập) hoặc Độc lập (2 reviewer khi nhóm từ 2 người trở lên)."}</small>
    </label>
    <label>Phương thức đánh giá
      <select
        value={reviewMode}
        disabled={effectiveScreeningMode === "TWO_STAGE"}
        onChange={e => {
          const mode = e.target.value as typeof reviewMode;
          setReviewMode(mode);
          setRequired(mode !== "INDEPENDENT" ? 1 : 2);
          setBlindReview(mode === "INDEPENDENT");
          if (mode === "COLLABORATIVE") setResolutionPolicy("ADJUDICATION");
          if (mode === "SIMPLE") {
            setScreeningMode("SINGLE_STAGE");
            setStages(["TITLE_ABSTRACT"]);
          }
        }}
      >
        {settings.reviewMode === "COLLABORATIVE" && <option value="COLLABORATIVE">Cộng tác, quy trình lịch sử</option>}
        <option value="SIMPLE">Đơn giản, một reviewer (không tính đồng thuận độc lập)</option>
        <option value="INDEPENDENT">Độc lập, đúng hai reviewer</option>
      </select>
    </label>
    <div className="screening-form-grid"><label>Số người đánh giá bắt buộc<input readOnly type="number" min={reviewMode !== "INDEPENDENT" ? 1 : 2} max={reviewMode !== "INDEPENDENT" ? 1 : 2} value={required} onChange={e => setRequired(Number(e.target.value))} required /></label>
      {reviewMode === "INDEPENDENT" && <p className="text-sm">Bất đồng: hai reviewer thảo luận và cập nhật phiếu; quá hạn chỉ là mốc tiến độ và hai người có thể thống nhất kết thúc nếu không đạt đồng thuận.</p>}</div>
    <label className="screening-check"><input type="checkbox" disabled={reviewMode !== "SIMPLE"} checked={reviewMode === "INDEPENDENT" || blindReview} onChange={e => setBlindReview(e.target.checked)} />Ẩn phiếu người khác đến khi tất cả reviewer hoàn thành</label>
    <p>{reviewMode === "INDEPENDENT" ? "Hai reviewer đánh giá độc lập với hai lựa chọn Phù hợp / Không phù hợp. Khi bất đồng, mỗi người cập nhật phiếu của mình; hệ thống chốt khi hai đánh giá hiện hành trùng nhau." : reviewMode === "SIMPLE" ? "Một reviewer gửi phiếu trực tiếp (không cần bước nhận lượt thủ công). Quyết định được ghi nhận tách biệt khỏi tỷ lệ đồng thuận độc lập và Cohen’s Kappa." : "Thành viên tự lưu ý kiến và trao đổi. Người phụ trách chọn bài ghi quyết định riêng, có lý do."}</p>
    {reviewMode === "INDEPENDENT" && <label>Thời hạn thảo luận tham khảo (giờ)<input type="number" min={1} max={336} value={hours} onChange={e => setHours(Number(e.target.value))} required /><small>Mốc tiến độ tính từ lúc phát hiện bất đồng; không tự chốt hoặc tự loại bài khi quá hạn.</small></label>}
    <details open={defaultOpenCriteria}><summary>Câu hỏi và tiêu chí của quy trình</summary>
    {settings.questionOptions?.length ? <ul>{settings.questionOptions.map((q, i) => <li key={q.id}>RQ{i + 1}: {q.text}</li>)}</ul> : <p>Liên kết RQ lấy từ kế hoạch nghiên cứu. Chưa có RQ vẫn có thể đánh giá bài.</p>}
    <label>Ghi chú câu hỏi cho quy trình (tùy chọn)<textarea value={questions} onChange={e => setQuestions(e.target.value)} rows={2} maxLength={30000} /></label>
    <label>Tiêu chí đưa vào<textarea value={include} onChange={e => setInclude(e.target.value)} rows={3} maxLength={15000} /></label>
    <label>Tiêu chí loại ra<textarea value={exclude} onChange={e => setExclude(e.target.value)} rows={3} maxLength={15000} /></label></details>
    <label className="screening-check"><input type="checkbox" checked={assisted} onChange={e => setAssisted(e.target.checked)} />Cho phép xem phân tích hỗ trợ đọc trước khi gửi phiếu</label>
    {workflowChanged && reviewMode !== "COLLABORATIVE" && (
      <label className="screening-check">
        <input
          type="checkbox"
          checked={applyToUnsubmitted}
          onChange={e => setApplyToUnsubmitted(e.target.checked)}
        />
        Áp dụng luôn cho các bài chưa có phiếu đánh giá (thay thế vòng 0 phiếu theo cấu hình mới, giữ nguyên bài đã có phiếu và lịch sử)
      </label>
    )}
    </fieldset>
    {settings.version !== baseVersion && <><p role="status">Cấu hình đã thay đổi. Bản nháp của bạn vẫn được giữ; tải cấu hình hiện tại trước khi lưu.</p><Button type="button" variant="outline" disabled={command.isPending} onClick={async () => { if (!(await canLeaveWorkspace())) return; setPreferred(settings.preferredAdjudicatorId ?? ""); setCoordinators(settings.adjudicationCoordinatorIds ?? []); setHours(settings.consensusWindowHours ?? 48); setReminderHours(settings.adjudicationReminderHours ?? 72); setReassignHours(settings.adjudicationReassignHours ?? 168); setAuthorized(settings.authorizedAdjudicatorIds ?? []); setConservative(settings.allowConservativeFullText ?? false); setScreeningMode(settings.screeningMode ?? "SINGLE_STAGE"); setStages(settings.stages ?? ["TITLE_ABSTRACT"]); setReviewMode(settings.reviewMode); setBlindReview(settings.blindReview); setResolutionPolicy(settings.resolutionPolicy); setRequired(settings.requiredReviewers); setPolicy(settings.consensusPolicy); setAssisted(settings.aiAssisted); setQuestions(settings.researchQuestions.join("\n")); setInclude(settings.inclusionCriteria.join("\n")); setExclude(settings.exclusionCriteria.join("\n")); setBaseVersion(settings.version); }}>Tải cấu hình hiện tại</Button></>}
    <ScreeningError error={command.error} />
    <div className="flex flex-wrap items-center gap-2">
      <Button disabled={command.isPending || settings.version !== baseVersion || (!dirty && settings.version > 0)}>Lưu cấu hình cho vòng mới</Button>
      {onReturnToPaper && (
        <Button type="button" variant="outline" onClick={onReturnToPaper}>
          ← Quay lại bài đang đọc
        </Button>
      )}
      {!dirty && settings.version > 0 && !saved && settings.version === baseVersion && (
        <span className="text-xs text-muted-foreground">Chưa có thay đổi mới để lưu.</span>
      )}
    </div>
    {saved && (
      <p role="status">
        {replacedCount > 0
          ? `Đã lưu cấu hình mới và cập nhật ${replacedCount} bài chưa có phiếu sang quy trình hiện hành (snapshot và phiếu lịch sử được giữ nguyên).`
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
