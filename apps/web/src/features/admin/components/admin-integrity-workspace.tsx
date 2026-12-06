import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { IntegrityConclusionType } from "@trend/shared-types";
import { CheckCircle2, ExternalLink, Lock, RefreshCw, Scale, ShieldAlert, Unlock } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/i18n";
import { adminIntegrityApi } from "../api/admin-integrity.api";

const control =
  "w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const card = "rounded-xl border border-border bg-[hsl(var(--content-bg))] p-5";

const STATUS_OPTIONS = ["ALL", "REPORTED", "UNDER_REVIEW", "ESCALATED", "CONTAINED", "RESOLVED", "CLOSED"] as const;
const KIND_OPTIONS = ["ALL", "ATTRIBUTION_DISPUTE", "CONTRIBUTION_DISPUTE", "DATA_LEAK_INCIDENT"] as const;
const CONCLUSION_OPTIONS: IntegrityConclusionType[] = [
  "NO_VIOLATION",
  "REMEDIATION_REQUIRED",
  "WARNING",
  "TEMP_RESTRICTION",
  "SUSPEND_ACCOUNT",
  "DISABLE_ACCOUNT",
  "INSTITUTIONAL_REFERRAL",
];

function statusLabel(status: string, isVi: boolean): string {
  const map: Record<string, [string, string]> = {
    ALL: ["Tất cả trạng thái", "All statuses"],
    REPORTED: ["Mới tiếp nhận", "Reported"],
    CONTAINED: ["Đã khoanh vùng", "Contained"],
    UNDER_REVIEW: ["Đang điều tra", "Under review"],
    ESCALATED: ["Đã chuyển xử lý", "Escalated"],
    RESOLVED: ["Đã kết luận", "Resolved"],
    CLOSED: ["Đã đóng", "Closed"],
  };
  return (map[status] ?? [status, status])[isVi ? 0 : 1];
}

function conclusionLabel(conclusion: IntegrityConclusionType, isVi: boolean): string {
  const map: Record<IntegrityConclusionType, [string, string]> = {
    NO_VIOLATION: ["Không đủ căn cứ / Không vi phạm", "No violation found"],
    REMEDIATION_REQUIRED: ["Yêu cầu khắc phục / Đính chính", "Remediation required"],
    WARNING: ["Cảnh cáo", "Warning"],
    TEMP_RESTRICTION: ["Hạn chế quyền tạm thời", "Temporary restriction"],
    SUSPEND_ACCOUNT: ["Tạm khóa tài khoản", "Suspend account"],
    DISABLE_ACCOUNT: ["Vô hiệu hóa tài khoản", "Disable account"],
    INSTITUTIONAL_REFERRAL: ["Chuyển cơ sở đào tạo / nghiên cứu", "Institutional referral"],
  };
  return map[conclusion][isVi ? 0 : 1];
}

export function AdminIntegrityWorkspace() {
  const { language } = useI18n();
  const isVi = language === "vi";
  const qc = useQueryClient();

  const [status, setStatus] = useState<string>("ALL");
  const [kind, setKind] = useState<string>("ALL");
  const [search, setSearch] = useState("");
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);

  // Action states for selected dossier
  const [holdReason, setHoldReason] = useState("");
  const [responseNote, setResponseNote] = useState("");
  const [responseTargetIds, setResponseTargetIds] = useState<string[]>([]);

  const [conclusion, setConclusion] = useState<IntegrityConclusionType>("REMEDIATION_REQUIRED");
  const [resolutionSummary, setResolutionSummary] = useState("");
  const [releaseHoldOnResolve, setReleaseHoldOnResolve] = useState(false);
  const [sanctionUserId, setSanctionUserId] = useState("");
  const [sanctionDecision, setSanctionDecision] = useState<IntegrityConclusionType>("WARNING");
  const [sanctionReason, setSanctionReason] = useState("");
  const [pendingSanctions, setPendingSanctions] = useState<
    Array<{ userId: string; userName: string; decisionType: IntegrityConclusionType; reason: string }>
  >([]);

  const [appealNote, setAppealNote] = useState("");
  const [appealDecision, setAppealDecision] = useState<"UPHELD" | "OVERTURNED" | "MODIFIED">("UPHELD");
  const [restoreOnAppeal, setRestoreOnAppeal] = useState(false);

  const listQuery = useQuery({
    queryKey: ["admin", "integrity-cases", status, kind, search],
    queryFn: () => adminIntegrityApi.listCases({ status, kind, search: search.trim() || undefined }),
  });

  const dossierQuery = useQuery({
    queryKey: ["admin", "integrity-cases", "dossier", selectedCaseId],
    queryFn: () => adminIntegrityApi.getDossier(selectedCaseId!),
    enabled: Boolean(selectedCaseId),
  });

  const refreshAll = async () => {
    await qc.invalidateQueries({ queryKey: ["admin", "integrity-cases"] });
  };

  const holdMutation = useMutation({
    mutationFn: ({ active, reason }: { active: boolean; reason: string }) =>
      adminIntegrityApi.setHold(selectedCaseId!, { active, reason }),
    onSuccess: async () => {
      toast.success(isVi ? "Đã cập nhật trạng thái bảo toàn bằng chứng." : "Evidence hold updated.");
      setHoldReason("");
      await refreshAll();
    },
    onError: err => toast.error(err instanceof Error ? err.message : "Failed to update evidence hold"),
  });

  const requestResponseMutation = useMutation({
    mutationFn: () =>
      adminIntegrityApi.requestResponse(selectedCaseId!, {
        targetUserIds: responseTargetIds,
        note: responseNote.trim(),
      }),
    onSuccess: async () => {
      toast.success(isVi ? "Đã gửi yêu cầu giải trình tới các bên liên quan." : "Response request sent.");
      setResponseNote("");
      setResponseTargetIds([]);
      await refreshAll();
    },
    onError: err => toast.error(err instanceof Error ? err.message : "Failed to request response"),
  });

  const resolveMutation = useMutation({
    mutationFn: () =>
      adminIntegrityApi.resolveWithSanctions(selectedCaseId!, {
        conclusion,
        resolutionSummary: resolutionSummary.trim(),
        resultingStatus: "RESOLVED",
        releaseHold: releaseHoldOnResolve,
        sanctions: pendingSanctions.map(s => ({
          userId: s.userId,
          decisionType: s.decisionType,
          reason: s.reason,
        })),
      }),
    onSuccess: async () => {
      toast.success(isVi ? "Đã ghi nhận kết luận và chế tài (nếu có)." : "Investigation conclusion recorded.");
      setResolutionSummary("");
      setPendingSanctions([]);
      await refreshAll();
    },
    onError: err => toast.error(err instanceof Error ? err.message : "Failed to resolve case"),
  });

  const decideAppealMutation = useMutation({
    mutationFn: (appealId: string) =>
      adminIntegrityApi.decideAppeal(selectedCaseId!, appealId, {
        decision: appealDecision,
        decisionNote: appealNote.trim(),
        restoreAccount: restoreOnAppeal,
      }),
    onSuccess: async () => {
      toast.success(isVi ? "Đã ghi nhận quyết định phúc thẩm." : "Appeal decision recorded.");
      setAppealNote("");
      await refreshAll();
    },
    onError: err => toast.error(err instanceof Error ? err.message : "Failed to decide appeal"),
  });

  const dossier = dossierQuery.data;
  const activeCase = dossier?.caseView;

  return (
    <div className="space-y-6">
      <PageHeader
        title={isVi ? "Điều tra liêm chính nghiên cứu" : "Research Integrity Investigation"}
        description={
          isVi
            ? "Tiếp nhận báo cáo chiếm đoạt công lao, bỏ sót tác giả, bảo toàn bằng chứng, xử lý chế tài cá nhân và giải quyết khiếu nại."
            : "Investigate authorship and contribution reports, manage evidence holds, apply individual sanctions, and review appeals."
        }
      />

      {/* Filter bar */}
      <div className="flex flex-wrap items-center gap-2">
        <select
          className={`${control} w-auto min-w-44`}
          aria-label={isVi ? "Lọc trạng thái" : "Filter status"}
          value={status}
          onChange={e => setStatus(e.target.value)}
        >
          {STATUS_OPTIONS.map(s => (
            <option key={s} value={s}>
              {statusLabel(s, isVi)}
            </option>
          ))}
        </select>
        <select
          className={`${control} w-auto min-w-48`}
          aria-label={isVi ? "Lọc phân loại" : "Filter kind"}
          value={kind}
          onChange={e => setKind(e.target.value)}
        >
          {KIND_OPTIONS.map(k => (
            <option key={k} value={k}>
              {k === "ALL"
                ? isVi
                  ? "Tất cả loại vụ việc"
                  : "All case types"
                : k.replaceAll("_", " ")}
            </option>
          ))}
        </select>
        <Input
          className="max-w-xs"
          placeholder={isVi ? "Tìm theo tiêu đề hoặc dự án…" : "Search title or project…"}
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
        <Button
          className="ml-auto"
          size="sm"
          variant="outline"
          disabled={listQuery.isFetching}
          onClick={() => void listQuery.refetch()}
        >
          <RefreshCw className="mr-1.5 h-4 w-4" />
          {isVi ? "Làm mới" : "Refresh"}
        </Button>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(300px,380px)_1fr]">
        {/* Case List */}
        <section className="space-y-2">
          {listQuery.isPending ? (
            <p className={card}>{isVi ? "Đang tải danh sách vụ việc…" : "Loading cases…"}</p>
          ) : listQuery.isError ? (
            <p className={card}>{isVi ? "Không thể tải danh sách vụ việc." : "Could not load integrity cases."}</p>
          ) : (listQuery.data?.items.length ?? 0) === 0 ? (
            <div className={`${card} py-10 text-center text-sm text-muted-foreground`}>
              <CheckCircle2 className="mx-auto mb-2 h-5 w-5" />
              {isVi ? "Không có vụ việc nào trong bộ lọc này." : "No integrity cases match this filter."}
            </div>
          ) : (
            listQuery.data!.items.map(item => {
              const selected = item.id === selectedCaseId;
              const holdActive = Boolean(item.evidenceHold?.active);
              const pendingAppeal = (item.appeals ?? []).some(a => a.status === "PENDING");
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedCaseId(item.id)}
                  className={`w-full rounded-xl border p-4 text-left transition-colors ${
                    selected
                      ? "border-primary bg-primary/5"
                      : "border-border bg-[hsl(var(--content-bg))] hover:bg-muted/40"
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="outline">{statusLabel(item.status, isVi)}</Badge>
                    {holdActive ? (
                      <Badge variant="secondary" className="gap-1">
                        <Lock className="h-3 w-3" />
                        {isVi ? "Đang bảo toàn" : "Hold active"}
                      </Badge>
                    ) : null}
                    {pendingAppeal ? (
                      <Badge variant="destructive">{isVi ? "Có khiếu nại" : "Appeal pending"}</Badge>
                    ) : null}
                  </div>
                  <p className="mt-2 font-medium text-sm text-foreground">{item.title}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {item.projectTitle ?? item.projectId}
                    {item.projectDeleted ? (isVi ? " · Đã chuyển thùng rác" : " · In Trash") : ""}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {item.reporter.name}
                    {item.respondent ? ` → ${item.respondent.name}` : ""} ·{" "}
                    {new Date(item.createdAt).toLocaleDateString()}
                  </p>
                </button>
              );
            })
          )}
        </section>

        {/* Investigation Dossier */}
        <section className="space-y-4">
          {!selectedCaseId ? (
            <div className={`${card} py-12 text-center text-sm text-muted-foreground`}>
              <Scale className="mx-auto mb-2 h-6 w-6" />
              {isVi
                ? "Chọn một vụ việc ở cột bên trái để xem hồ sơ bằng chứng và xử lý."
                : "Select a case from the left to inspect evidence and take action."}
            </div>
          ) : dossierQuery.isPending ? (
            <p className={card}>{isVi ? "Đang tải hồ sơ điều tra…" : "Loading dossier…"}</p>
          ) : dossierQuery.isError || !dossier || !activeCase ? (
            <p className={card}>{isVi ? "Không thể tải hồ sơ vụ việc." : "Could not load case dossier."}</p>
          ) : (
            <>
              {/* Case Header & Hold Status */}
              <div className={`${card} space-y-3`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline">{statusLabel(activeCase.status, isVi)}</Badge>
                      <Badge variant="secondary">{activeCase.violationSubtype ?? activeCase.kind}</Badge>
                      {dossier.purgeHoldBlocked ? (
                        <Badge variant="secondary" className="gap-1">
                          <Lock className="h-3 w-3" />
                          {isVi ? "Chặn xóa vĩnh viễn dự án" : "Purge blocked by hold"}
                        </Badge>
                      ) : null}
                    </div>
                    <h2 className="mt-2 text-lg font-semibold text-foreground">{activeCase.title}</h2>
                    <p className="text-xs text-muted-foreground">
                      {isVi ? "Dự án:" : "Project:"} {dossier.project.title} ({dossier.project.status}) ·{" "}
                      {isVi ? "Người báo cáo:" : "Reporter:"} {activeCase.reporter.name}
                      {activeCase.respondent
                        ? ` · ${isVi ? "Người bị phản ánh:" : "Respondent:"} ${activeCase.respondent.name}`
                        : ""}
                    </p>
                  </div>
                </div>

                <p className="whitespace-pre-wrap text-sm text-foreground">{activeCase.description}</p>

                {activeCase.externalPublication ? (
                  <div className="rounded-lg border border-border bg-muted/30 p-3 text-xs space-y-1">
                    <p className="font-semibold text-foreground">
                      {isVi ? "Thông tin bài báo công bố bên ngoài" : "External Publication Details"}
                    </p>
                    {activeCase.externalPublication.title ? (
                      <p>{isVi ? "Tiêu đề:" : "Title:"} {activeCase.externalPublication.title}</p>
                    ) : null}
                    {activeCase.externalPublication.doi ? (
                      <p>DOI: {activeCase.externalPublication.doi}</p>
                    ) : null}
                    {activeCase.externalPublication.venue ? (
                      <p>{isVi ? "Nơi công bố:" : "Venue:"} {activeCase.externalPublication.venue}</p>
                    ) : null}
                    {activeCase.externalPublication.listedAuthors ? (
                      <p>{isVi ? "Tác giả ghi trên bài:" : "Listed authors:"} {activeCase.externalPublication.listedAuthors}</p>
                    ) : null}
                    {activeCase.externalPublication.url ? (
                      <a
                        href={activeCase.externalPublication.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-primary underline"
                      >
                        {activeCase.externalPublication.url}
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : null}
                  </div>
                ) : null}

                {/* Evidence Summary */}
                <div className="flex flex-wrap gap-3 border-t border-border pt-3 text-xs text-muted-foreground">
                  <span>{isVi ? "Đóng góp:" : "Contributions:"} <strong>{dossier.evidenceSummary.workContributions}</strong></span>
                  <span>{isVi ? "Góp ý mentor:" : "Mentor feedback:"} <strong>{dossier.evidenceSummary.mentorFeedbackCount}</strong></span>
                  <span>{isVi ? "Thỏa thuận mentor:" : "Agreements:"} <strong>{dossier.evidenceSummary.mentorAgreementCount}</strong></span>
                  <span>{isVi ? "Đối soát tác giả:" : "Attribution checks:"} <strong>{dossier.evidenceSummary.attributionCheckCount}</strong></span>
                  <span>{isVi ? "Sự kiện ledger:" : "Ledger events:"} <strong>{dossier.evidenceSummary.evidenceEventCount}</strong></span>
                </div>
              </div>

              {/* Participants */}
              <div className={`${card} space-y-2`}>
                <h3 className="text-sm font-semibold text-foreground">
                  {isVi ? "Các cá nhân liên quan trong dự án" : "Project Participants & Mentors"}
                </h3>
                <div className="divide-y divide-border text-xs">
                  {dossier.participants.map(p => (
                    <div key={p.userId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <div>
                        <span className="font-medium text-foreground">{p.name}</span>
                        {p.email ? <span className="ml-2 text-muted-foreground">{p.email}</span> : null}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Badge variant="outline">{p.projectRole}</Badge>
                        <Badge variant="secondary">{p.membershipStatus}</Badge>
                        <Badge variant={p.accountStatus === "ACTIVE" ? "outline" : "destructive"}>
                          {p.accountStatus}
                        </Badge>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Evidence Preservation Hold Controls */}
              <div className={`${card} space-y-3`}>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-foreground">
                    {isVi ? "Bảo toàn bằng chứng (Evidence Hold)" : "Evidence Preservation Hold"}
                  </h3>
                  <Badge variant={activeCase.evidenceHold?.active ? "secondary" : "outline"}>
                    {activeCase.evidenceHold?.active
                      ? isVi
                        ? "Đang bật"
                        : "Active"
                      : isVi
                        ? "Đã gỡ"
                        : "Inactive"}
                  </Badge>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Input
                    className="flex-1 min-w-52"
                    placeholder={isVi ? "Nhập lý do đặt hoặc gỡ bảo toàn bằng chứng…" : "Reason for placing or releasing hold…"}
                    value={holdReason}
                    onChange={e => setHoldReason(e.target.value)}
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={holdMutation.isPending || holdReason.trim().length < 5}
                    onClick={() =>
                      holdMutation.mutate({
                        active: !activeCase.evidenceHold?.active,
                        reason: holdReason.trim(),
                      })
                    }
                  >
                    {activeCase.evidenceHold?.active ? (
                      <>
                        <Unlock className="mr-1.5 h-3.5 w-3.5" />
                        {isVi ? "Gỡ bảo toàn" : "Release hold"}
                      </>
                    ) : (
                      <>
                        <Lock className="mr-1.5 h-3.5 w-3.5" />
                        {isVi ? "Đặt bảo toàn" : "Place hold"}
                      </>
                    )}
                  </Button>
                </div>
              </div>

              {/* Request Formal Response */}
              <div className={`${card} space-y-3`}>
                <h3 className="text-sm font-semibold text-foreground">
                  {isVi ? "Yêu cầu các bên giải trình" : "Request Formal Response"}
                </h3>
                <div className="flex flex-wrap gap-2">
                  {dossier.participants.map(p => {
                    const checked = responseTargetIds.includes(p.userId);
                    return (
                      <label
                        key={p.userId}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setResponseTargetIds(prev =>
                              checked ? prev.filter(id => id !== p.userId) : [...prev, p.userId],
                            )
                          }
                        />
                        {p.name}
                      </label>
                    );
                  })}
                </div>
                <textarea
                  className={control}
                  rows={2}
                  placeholder={isVi ? "Nội dung yêu cầu giải trình và bằng chứng cần cung cấp…" : "Specify questions and evidence requested…"}
                  value={responseNote}
                  onChange={e => setResponseNote(e.target.value)}
                />
                <Button
                  size="sm"
                  variant="outline"
                  disabled={
                    requestResponseMutation.isPending ||
                    responseTargetIds.length === 0 ||
                    responseNote.trim().length < 5
                  }
                  onClick={() => requestResponseMutation.mutate()}
                >
                  {isVi ? "Gửi yêu cầu giải trình" : "Send response request"}
                </Button>
              </div>

              {/* Record Conclusion & Per-Individual Sanctions */}
              <div className={`${card} space-y-3`}>
                <div className="flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4 text-muted-foreground" />
                  <h3 className="text-sm font-semibold text-foreground">
                    {isVi ? "Kết luận điều tra & Chế tài theo từng cá nhân" : "Conclusion & Individual Sanctions"}
                  </h3>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="space-y-1 text-xs">
                    <span className="font-medium text-foreground">{isVi ? "Kết luận vụ việc" : "Case conclusion"}</span>
                    <select
                      className={control}
                      value={conclusion}
                      onChange={e => setConclusion(e.target.value as IntegrityConclusionType)}
                    >
                      {CONCLUSION_OPTIONS.map(opt => (
                        <option key={opt} value={opt}>
                          {conclusionLabel(opt, isVi)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex items-center gap-2 pt-5 text-xs">
                    <input
                      type="checkbox"
                      checked={releaseHoldOnResolve}
                      onChange={e => setReleaseHoldOnResolve(e.target.checked)}
                    />
                    {isVi ? "Gỡ bảo toàn bằng chứng sau khi kết luận" : "Release evidence hold on resolution"}
                  </label>
                </div>

                {/* Add individual sanction row */}
                <div className="rounded-lg border border-border bg-muted/20 p-3 space-y-2">
                  <p className="text-xs font-medium text-foreground">
                    {isVi
                      ? "Áp dụng chế tài cho từng cá nhân cụ thể (không tự động khóa cả nhóm)"
                      : "Apply sanction to specific individual(s) (never whole-team auto-block)"}
                  </p>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <select
                      className={control}
                      value={sanctionUserId}
                      onChange={e => setSanctionUserId(e.target.value)}
                    >
                      <option value="">{isVi ? "Chọn cá nhân…" : "Select individual…"}</option>
                      {dossier.participants.map(p => (
                        <option key={p.userId} value={p.userId}>
                          {p.name} ({p.projectRole})
                        </option>
                      ))}
                    </select>
                    <select
                      className={control}
                      value={sanctionDecision}
                      onChange={e => setSanctionDecision(e.target.value as IntegrityConclusionType)}
                    >
                      {CONCLUSION_OPTIONS.filter(c => c !== "NO_VIOLATION").map(opt => (
                        <option key={opt} value={opt}>
                          {conclusionLabel(opt, isVi)}
                        </option>
                      ))}
                    </select>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={!sanctionUserId || sanctionReason.trim().length < 5}
                      onClick={() => {
                        const target = dossier.participants.find(p => p.userId === sanctionUserId);
                        if (!target) return;
                        setPendingSanctions(prev => [
                          ...prev,
                          {
                            userId: target.userId,
                            userName: target.name,
                            decisionType: sanctionDecision,
                            reason: sanctionReason.trim(),
                          },
                        ]);
                        setSanctionUserId("");
                        setSanctionReason("");
                      }}
                    >
                      {isVi ? "Thêm chế tài" : "Add sanction"}
                    </Button>
                  </div>
                  <Input
                    placeholder={isVi ? "Lý do chế tài riêng cho cá nhân này…" : "Individual accountability rationale…"}
                    value={sanctionReason}
                    onChange={e => setSanctionReason(e.target.value)}
                  />
                  {pendingSanctions.length > 0 ? (
                    <ul className="space-y-1 pt-1 text-xs">
                      {pendingSanctions.map((s, idx) => (
                        <li
                          key={`${s.userId}-${idx}`}
                          className="flex items-center justify-between rounded border border-border bg-background px-2.5 py-1.5"
                        >
                          <span>
                            <strong>{s.userName}</strong> · {conclusionLabel(s.decisionType, isVi)} — {s.reason}
                          </span>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => setPendingSanctions(prev => prev.filter((_, i) => i !== idx))}
                          >
                            {isVi ? "Bỏ" : "Remove"}
                          </Button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>

                <textarea
                  className={control}
                  rows={3}
                  placeholder={isVi ? "Tóm tắt kết luận dựa trên bằng chứng…" : "Evidence-based resolution summary…"}
                  value={resolutionSummary}
                  onChange={e => setResolutionSummary(e.target.value)}
                />
                <Button
                  size="sm"
                  disabled={resolveMutation.isPending || resolutionSummary.trim().length < 5}
                  onClick={() => resolveMutation.mutate()}
                >
                  {isVi ? "Ghi nhận kết luận" : "Record conclusion"}
                </Button>
              </div>

              {/* Appeals Section */}
              {(activeCase.appeals?.length ?? 0) > 0 ? (
                <div className={`${card} space-y-3`}>
                  <h3 className="text-sm font-semibold text-foreground">
                    {isVi ? "Khiếu nại / Phúc thẩm" : "Appeals"}
                  </h3>
                  {activeCase.appeals!.map(appeal => (
                    <div key={appeal.id} className="rounded-lg border border-border p-3 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-foreground">
                          {appeal.appellantName ?? appeal.appellantId}
                        </span>
                        <Badge variant={appeal.status === "PENDING" ? "destructive" : "outline"}>
                          {appeal.status}
                        </Badge>
                      </div>
                      <p className="whitespace-pre-wrap text-foreground">{appeal.reason}</p>
                      {appeal.newEvidence ? (
                        <p className="text-muted-foreground">
                          {isVi ? "Bằng chứng bổ sung:" : "New evidence:"} {appeal.newEvidence}
                        </p>
                      ) : null}
                      {appeal.status === "PENDING" ? (
                        <div className="space-y-2 border-t border-border pt-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <select
                              className={`${control} w-auto`}
                              value={appealDecision}
                              onChange={e =>
                                setAppealDecision(e.target.value as "UPHELD" | "OVERTURNED" | "MODIFIED")
                              }
                            >
                              <option value="UPHELD">{isVi ? "Giữ nguyên quyết định" : "Uphold"}</option>
                              <option value="OVERTURNED">{isVi ? "Hủy bỏ chế tài" : "Overturn"}</option>
                              <option value="MODIFIED">{isVi ? "Điều chỉnh quyết định" : "Modify"}</option>
                            </select>
                            <label className="inline-flex items-center gap-1.5">
                              <input
                                type="checkbox"
                                checked={restoreOnAppeal}
                                onChange={e => setRestoreOnAppeal(e.target.checked)}
                              />
                              {isVi
                                ? "Khôi phục tài khoản (nếu không còn chế tài khác)"
                                : "Restore account (if no other active sanctions)"}
                            </label>
                          </div>
                          <textarea
                            className={control}
                            rows={2}
                            placeholder={isVi ? "Lý do quyết định phúc thẩm…" : "Appeal decision rationale…"}
                            value={appealNote}
                            onChange={e => setAppealNote(e.target.value)}
                          />
                          <Button
                            size="sm"
                            disabled={decideAppealMutation.isPending || appealNote.trim().length < 5}
                            onClick={() => decideAppealMutation.mutate(appeal.id)}
                          >
                            {isVi ? "Lưu quyết định phúc thẩm" : "Save appeal decision"}
                          </Button>
                        </div>
                      ) : (
                        <p className="text-muted-foreground">
                          {isVi ? "Kết quả:" : "Outcome:"} {appeal.decisionNote}
                          {appeal.accountRestored
                            ? isVi
                              ? " · Đã khôi phục tài khoản"
                              : " · Account restored"
                            : ""}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              ) : null}

              {/* Chronological Events */}
              <div className={`${card} space-y-2`}>
                <h3 className="text-sm font-semibold text-foreground">
                  {isVi ? "Lịch sử xử lý (Append-only)" : "Case Timeline"}
                </h3>
                <ul className="divide-y divide-border text-xs">
                  {activeCase.events.map(ev => (
                    <li key={ev.id} className="py-2">
                      <div className="flex items-center justify-between gap-2 text-muted-foreground">
                        <span className="font-medium text-foreground">
                          {ev.actor.name} · {ev.action}
                        </span>
                        <span>{new Date(ev.createdAt).toLocaleString()}</span>
                      </div>
                      {ev.note ? <p className="mt-1 whitespace-pre-wrap text-foreground">{ev.note}</p> : null}
                    </li>
                  ))}
                </ul>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
