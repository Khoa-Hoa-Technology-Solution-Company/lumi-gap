import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  creditRoles,
  inferContributionCategoryFromRoles,
  type ContributionArtifactLink,
  type CreditRole,
  type GlobalPersonalContributionProjectSummary,
  type IntegrityCaseKind,
  type IntegrityTargetKind,
  type PersonalContributionExportScope,
  type PersonalContributionHistoryExport,
  type PersonalContributionRecord,
  type PersonalContributionRecordKind,
  type PersonalIntegrityCaseSummary,
} from "@trend/shared-types";
import {
  CheckCircle2,
  ChevronRight,
  Download,
  FileText,
  Filter,
  Info,
  Lock,
  Plus,
  Search,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { SectionErrorState } from "@/components/loading";
import { useI18n } from "@/i18n";
import { contributionsApi } from "../api/contributions.api";
import { CreditRolePicker } from "./credit-role-picker";
import { contributionDate } from "../utils/contribution-date";
import { ContributionDetailDrawer } from "./contribution-detail-drawer";
import {
  caseStatusLabel,
  formatCreditRole,
  formatShortCreditRole,
  formatShortDate,
  isConfirmedRecord,
  isWaitingConfirmationRecord,
  recordKindLabel,
  sourceKindLabel,
  statusMeta,
} from "./personal-contribution-helpers";
import "./personal-contribution-profile.css";

type StatusTab = "all" | "waiting" | "confirmed" | "pending" | "saved";
type GroupingMode = "chronological" | "project";

interface Props {
  scope: "project" | "global";
  projectId?: string;
  embedded?: boolean;
}

const RECORD_KIND_OPTIONS: PersonalContributionRecordKind[] = [
  "WORK_CONTRIBUTION",
  "ADVISOR_FEEDBACK",
  "ACADEMIC_REVIEW",
  "ADVISOR_AGREEMENT",
  "MANUSCRIPT_ATTRIBUTION",
  "SYSTEM_ACTIVITY",
];

function normalizeProjectHistory(history: PersonalContributionHistoryExport) {
  const items = history.unifiedRecords ?? [];
  const cases = history.integrityCases ?? [];
  const projects: GlobalPersonalContributionProjectSummary[] = [
    {
      projectId: history.projectId,
      title: history.projectTitle,
      membershipStatus: history.membershipStatus,
      projectStatus: history.projectStatus ?? "ACTIVE",
      projectDeleted: Boolean(history.projectDeleted),
      canViewWorkspace: Boolean(history.canViewWorkspace),
      canDeclareContribution: Boolean(history.canDeclareInProject),
      recordCount: items.length,
      pendingCount: items.filter(i => i.needsMyAction).length,
      publicationStatus: history.publicationOutcomes?.[0]?.status ?? null,
    },
  ];
  return {
    userId: history.userId,
    userName: history.userName,
    accountRestricted: Boolean(history.accountRestricted),
    orcid: undefined,
    summary: {
      recordedWorkCount: items.length,
      acknowledgedCount: items.filter(i => i.reconciliationState === "ACKNOWLEDGED").length,
      independentConfirmedCount: items.filter(isConfirmedRecord).length,
      waitingOnOthersCount: items.filter(isWaitingConfirmationRecord).length,
      needsMyResponseCount:
        items.filter(i => i.needsMyAction).length +
        cases.filter(c => !["RESOLVED", "CLOSED"].includes(c.status) && c.myRole === "RESPONDENT").length,
      projectCount: 1,
    },
    projects,
    items,
    cases,
    attributionLimitations: history.attributionLimitations ?? [],
    membershipStatus: history.membershipStatus,
    privacyRedacted: history.privacyRedacted,
    projectDeleted: Boolean(history.projectDeleted),
    integrityDigestSha256: history.integrityDigestSha256,
  };
}

export function PersonalContributionProfile({ scope, projectId, embedded = false }: Props) {
  const { language } = useI18n();
  const isVi = language === "vi";
  const queryClient = useQueryClient();

  // Single non-overlapping status tab strip + focused toolbar filters
  const [activeTab, setActiveTab] = useState<StatusTab>("all");
  const [grouping, setGrouping] = useState<GroupingMode>("chronological");
  const [selectedProjectFilter, setSelectedProjectFilter] = useState<string>("");
  const [recordKindFilter, setRecordKindFilter] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<string>("");
  const [sourceFilter, setSourceFilter] = useState<string>("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);

  // Drawers & dialogs
  const [selectedRecord, setSelectedRecord] = useState<PersonalContributionRecord | null>(null);
  const [declareOpen, setDeclareOpen] = useState(false);
  const [supplementSource, setSupplementSource] = useState<PersonalContributionRecord | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportScope, setExportScope] = useState<PersonalContributionExportScope>("FULL_HISTORY");
  const [exporting, setExporting] = useState(false);
  const [reviewRequestRecord, setReviewRequestRecord] = useState<PersonalContributionRecord | null>(null);
  const [caseResponseId, setCaseResponseId] = useState<string | null>(null);
  const [caseResponseText, setCaseResponseText] = useState("");

  // Declare / Supplement contribution form state
  const [declareProjectId, setDeclareProjectId] = useState(projectId ?? "");
  const [declareTitle, setDeclareTitle] = useState("");
  const [declareDescription, setDeclareDescription] = useState("");
  const [declareOutcome, setDeclareOutcome] = useState("");
  const [declareRoles, setDeclareRoles] = useState<CreditRole[]>([]);
  const [declareDate, setDeclareDate] = useState(contributionDate());
  const [declareEvidence, setDeclareEvidence] = useState("");
  const [declareEvidenceUrl, setDeclareEvidenceUrl] = useState("");
  const [declareEvidenceRefs, setDeclareEvidenceRefs] = useState<ContributionArtifactLink[]>([]);

  // Review Request (Integrity Case) form state
  const [caseKind, setCaseKind] = useState<IntegrityCaseKind>("CONTRIBUTION_DISPUTE");
  const [caseTitle, setCaseTitle] = useState("");
  const [caseDescription, setCaseDescription] = useState("");
  const [caseDesiredOutcome, setCaseDesiredOutcome] = useState("");

  const projectQuery = useQuery({
    queryKey: ["my-contribution-history", projectId],
    queryFn: () => contributionsApi.myHistory(projectId!),
    enabled: scope === "project" && Boolean(projectId),
  });

  const globalQuery = useQuery({
    queryKey: ["my-global-contributions"],
    queryFn: () => contributionsApi.myGlobal({ page: 1, pageSize: 50 }),
    enabled: scope === "global",
  });

  const activeQuery = scope === "project" ? projectQuery : globalQuery;

  const normalized = useMemo(() => {
    if (scope === "project") {
      if (!projectQuery.data) return null;
      return normalizeProjectHistory(projectQuery.data);
    }
    if (!globalQuery.data) return null;
    return {
      ...globalQuery.data,
      membershipStatus: undefined,
      privacyRedacted: false,
      projectDeleted: false,
    };
  }, [scope, projectQuery.data, globalQuery.data]);

  const declarableProjects = useMemo(
    () => (normalized?.projects ?? []).filter(p => p.canDeclareContribution),
    [normalized?.projects],
  );

  const tabCounts = useMemo(() => {
    const items = normalized?.items ?? [];
    const saved = items.filter(
      i =>
        isConfirmedRecord(i) ||
        i.reconciliationState === "HISTORICAL" ||
        i.projectDeleted ||
        ["LEFT", "REMOVED", "HISTORICAL"].includes(i.membershipStatus),
    ).length;
    return {
      all: items.length,
      waiting: items.filter(isWaitingConfirmationRecord).length,
      confirmed: items.filter(isConfirmedRecord).length,
      pending: items.filter(i => i.needsMyAction).length,
      saved,
    };
  }, [normalized?.items]);

  const visibleRecords = useMemo(() => {
    const items = normalized?.items ?? [];
    const q = searchQuery.trim().toLowerCase();
    const fromMs = dateFrom ? new Date(dateFrom).getTime() : null;
    const toMs = dateTo ? new Date(`${dateTo}T23:59:59`).getTime() : null;

    return items.filter(item => {
      if (scope === "global" && selectedProjectFilter && item.projectId !== selectedProjectFilter) {
        return false;
      }
      if (activeTab === "waiting" && !isWaitingConfirmationRecord(item)) return false;
      if (activeTab === "confirmed" && !isConfirmedRecord(item)) return false;
      if (activeTab === "pending" && !item.needsMyAction) return false;
      if (
        activeTab === "saved" &&
        !(
          isConfirmedRecord(item) ||
          item.reconciliationState === "HISTORICAL" ||
          item.projectDeleted ||
          ["LEFT", "REMOVED", "HISTORICAL"].includes(item.membershipStatus)
        )
      ) {
        return false;
      }
      if (recordKindFilter && item.recordKind !== recordKindFilter) return false;
      if (
        roleFilter &&
        !item.roles.includes(roleFilter as CreditRole) &&
        !item.suggestedRoles?.includes(roleFilter as CreditRole)
      ) {
        return false;
      }
      if (sourceFilter && item.sourceKind !== sourceFilter) return false;
      if (fromMs && !Number.isNaN(fromMs) && new Date(item.workDate).getTime() < fromMs) {
        return false;
      }
      if (toMs && !Number.isNaN(toMs) && new Date(item.workDate).getTime() > toMs) return false;
      if (q) {
        const hay = `${item.title} ${item.summary} ${item.outcome ?? ""} ${item.projectTitle} ${item.roles.join(" ")} ${(item.suggestedRoles ?? []).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    normalized?.items,
    scope,
    selectedProjectFilter,
    activeTab,
    recordKindFilter,
    roleFilter,
    sourceFilter,
    dateFrom,
    dateTo,
    searchQuery,
  ]);

  const groupedByProject = useMemo(() => {
    const map = new Map<string, { projectId: string; projectTitle: string; records: PersonalContributionRecord[] }>();
    for (const rec of visibleRecords) {
      const existing = map.get(rec.projectId);
      if (existing) {
        existing.records.push(rec);
      } else {
        map.set(rec.projectId, {
          projectId: rec.projectId,
          projectTitle: rec.projectTitle,
          records: [rec],
        });
      }
    }
    return [...map.values()];
  }, [visibleRecords]);

  const invalidateAll = async () => {
    await queryClient.invalidateQueries({ queryKey: ["my-global-contributions"] });
    if (projectId) {
      await queryClient.invalidateQueries({ queryKey: ["my-contribution-history", projectId] });
    }
  };

  const reviewWorkMutation = useMutation({
    mutationFn: (payload: {
      projectId: string;
      recordId: string;
      version: number;
      decision: string;
      note: string;
    }) =>
      contributionsApi.review(payload.projectId, payload.recordId, {
        expectedVersion: payload.version,
        decision: payload.decision,
        note: payload.note,
      }),
    onSuccess: async () => {
      toast.success(isVi ? "Đã ghi nhận phản hồi của bạn." : "Your response has been recorded.");
      setSelectedRecord(null);
      await invalidateAll();
    },
    onError: (err: Error) => {
      toast.error(
        err.message ||
          (isVi ? "Không thể gửi phản hồi lúc này." : "Could not record your response."),
      );
    },
  });

  const declareMutation = useMutation({
    mutationFn: async () => {
      const targetProjectId = scope === "project" ? projectId! : declareProjectId;
      if (!targetProjectId) {
        throw new Error(isVi ? "Vui lòng chọn dự án liên quan." : "Please select a project.");
      }
      if (!normalized?.userId) throw new Error("User unavailable");
      const externalEvidence = declareEvidenceUrl.trim()
        ? [
            {
              kind: "LINK" as const,
              url: declareEvidenceUrl.trim(),
              label: isVi ? "Minh chứng liên kết" : "Evidence link",
            },
          ]
        : [];
      return contributionsApi.save(targetProjectId, {
        title: declareTitle.trim(),
        description: declareDescription.trim(),
        category: inferContributionCategoryFromRoles(declareRoles),
        source: declareEvidenceRefs.length > 0 ? "WORKSPACE" : "MANUAL",
        workDate: `${declareDate}T00:00:00+07:00`,
        participants: [{ userId: normalized.userId, roles: declareRoles }],
        evidence: declareEvidence.trim(),
        outcome: declareOutcome.trim(),
        evidenceRefs: declareEvidenceRefs,
        externalEvidence,
        clientKey: crypto.randomUUID(),
      });
    },
    onSuccess: async () => {
      toast.success(
        isVi
          ? "Đã lưu đóng góp dưới dạng tự khai báo để nhóm đối soát."
          : "Contribution saved as self-declared for team confirmation.",
      );
      setDeclareOpen(false);
      setSupplementSource(null);
      setDeclareTitle("");
      setDeclareDescription("");
      setDeclareOutcome("");
      setDeclareRoles([]);
      setDeclareEvidence("");
      setDeclareEvidenceUrl("");
      setDeclareEvidenceRefs([]);
      await invalidateAll();
    },
    onError: (err: Error) => {
      toast.error(
        err.message ||
          (isVi ? "Không thể bổ sung đóng góp lúc này." : "Could not save contribution."),
      );
    },
  });

  const createCaseMutation = useMutation({
    mutationFn: async () => {
      if (!reviewRequestRecord) throw new Error("No target record");
      const targetKind: IntegrityTargetKind =
        reviewRequestRecord.recordKind === "WORK_CONTRIBUTION"
          ? "WORK_CONTRIBUTION"
          : reviewRequestRecord.recordKind === "MANUSCRIPT_ATTRIBUTION"
            ? "MANUSCRIPT_ATTRIBUTION"
            : "PROJECT";
      const fullDescription = caseDesiredOutcome.trim()
        ? `${caseDescription.trim()}\n\n${isVi ? "Kết quả mong muốn:" : "Requested outcome:"} ${caseDesiredOutcome.trim()}`
        : caseDescription.trim();
      return contributionsApi.createIntegrityCase(reviewRequestRecord.projectId, {
        kind: caseKind,
        targetKind,
        targetId: reviewRequestRecord.sourceRecordId,
        title: caseTitle.trim(),
        description: fullDescription,
        evidenceRefs: reviewRequestRecord.evidenceSources.slice(0, 10).map(e => ({
          kind: e.kind,
          id: e.id,
          label: e.label,
        })),
      });
    },
    onSuccess: async () => {
      toast.success(
        isVi
          ? "Đã gửi yêu cầu xem xét. Minh chứng hiện tại đã được bảo toàn."
          : "Review request submitted. Existing evidence has been preserved.",
      );
      setReviewRequestRecord(null);
      setCaseTitle("");
      setCaseDescription("");
      setCaseDesiredOutcome("");
      await invalidateAll();
    },
    onError: (err: Error) => {
      toast.error(
        err.message ||
          (isVi ? "Chưa thể gửi yêu cầu xem xét." : "Could not submit review request."),
      );
    },
  });

  const respondCaseMutation = useMutation({
    mutationFn: ({
      targetProjectId,
      caseId,
      note,
    }: {
      targetProjectId: string;
      caseId: string;
      note: string;
    }) => contributionsApi.respondIntegrityCase(targetProjectId, caseId, note),
    onSuccess: async () => {
      toast.success(isVi ? "Đã gửi giải trình bổ sung." : "Response recorded.");
      setCaseResponseId(null);
      setCaseResponseText("");
      await invalidateAll();
    },
    onError: (err: Error) => {
      toast.error(
        err.message || (isVi ? "Không thể gửi phản hồi." : "Could not add response."),
      );
    },
  });

  const handleOpenDeclare = () => {
    setSupplementSource(null);
    setDeclareProjectId(projectId ?? declarableProjects[0]?.projectId ?? "");
    setDeclareTitle("");
    setDeclareDescription("");
    setDeclareOutcome("");
    setDeclareRoles([]);
    setDeclareDate(contributionDate());
    setDeclareEvidence("");
    setDeclareEvidenceUrl("");
    setDeclareEvidenceRefs([]);
    setDeclareOpen(true);
  };

  const handleSupplementRecord = (sourceRecord: PersonalContributionRecord) => {
    setSelectedRecord(null);
    setSupplementSource(sourceRecord);
    setDeclareProjectId(sourceRecord.projectId);
    setDeclareTitle(sourceRecord.title);
    setDeclareDescription("");
    setDeclareOutcome(sourceRecord.outcome ?? "");
    setDeclareRoles(sourceRecord.suggestedRoles ?? sourceRecord.roles ?? []);
    setDeclareDate(contributionDate(sourceRecord.workDate));
    setDeclareEvidence(
      isVi
        ? `Bổ sung từ bản ghi gốc (${sourceRecord.title}, ${formatShortDate(sourceRecord.workDate, true)}).`
        : `Supplemented from original record (${sourceRecord.title}, ${formatShortDate(sourceRecord.workDate, false)}).`,
    );
    setDeclareEvidenceUrl("");
    setDeclareEvidenceRefs(
      sourceRecord.recordKind === "ADVISOR_FEEDBACK"
        ? [{ kind: "MENTOR_FEEDBACK", id: sourceRecord.sourceRecordId }]
        : [],
    );
    setDeclareOpen(true);
  };

  const handleOpenReviewRequest = (record: PersonalContributionRecord) => {
    setReviewRequestRecord(record);
    setCaseKind(
      record.recordKind === "MANUSCRIPT_ATTRIBUTION"
        ? "ATTRIBUTION_DISPUTE"
        : "CONTRIBUTION_DISPUTE",
    );
    setCaseTitle(
      isVi
        ? `Yêu cầu xem xét ghi nhận: ${record.title.slice(0, 120)}`
        : `Review request for record: ${record.title.slice(0, 120)}`,
    );
    setCaseDescription("");
    setCaseDesiredOutcome("");
  };

  const handleConfirmExport = async () => {
    setExporting(true);
    try {
      const payload =
        scope === "project" && projectId
          ? await contributionsApi.exportMyHistory(projectId)
          : await contributionsApi.exportMyGlobal({
              exportScope,
              ...(selectedProjectFilter ? { projectId: selectedProjectFilter } : {}),
            });
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download =
        scope === "project" && projectId
          ? `lumigap-contributions-${projectId.slice(0, 8)}.json`
          : exportScope === "CONFIRMED_ONLY"
            ? "lumigap-confirmed-contributions.json"
            : "lumigap-my-contributions.json";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.success(
        isVi
          ? "Đã xuất hồ sơ đóng góp cá nhân (kèm mã kiểm tra toàn vẹn SHA-256)."
          : "Personal contribution portfolio exported with SHA-256 integrity digest.",
      );
      setExportOpen(false);
    } catch {
      toast.error(
        isVi
          ? "Chưa thể xuất hồ sơ đóng góp. Vui lòng thử lại."
          : "Could not export contribution portfolio.",
      );
    } finally {
      setExporting(false);
    }
  };

  if (activeQuery.isLoading) {
    return (
      <div className="pcp-root" data-no-i18n aria-busy="true">
        <Skeleton className="h-12 w-full rounded-xl" />
        <Skeleton className="h-14 w-full rounded-xl" />
        <Skeleton className="h-56 w-full rounded-xl" />
      </div>
    );
  }

  if (activeQuery.isError || !normalized) {
    return (
      <div className="pcp-root" data-no-i18n>
        <SectionErrorState
          error={activeQuery.error}
          title={
            isVi
              ? "Chưa thể tải hồ sơ đóng góp. Vui lòng thử lại."
              : "Could not load contribution records. Please try again."
          }
          onRetry={() => void activeQuery.refetch()}
          retrying={activeQuery.isFetching}
        />
      </div>
    );
  }

  const confirmedSummaryCount =
    normalized.summary.independentConfirmedCount ?? normalized.summary.acknowledgedCount;
  const pendingSummaryCount = normalized.summary.needsMyResponseCount;
  const canAddContribution = declarableProjects.length > 0 && !normalized.accountRestricted;
  const hasActiveFilters = Boolean(
    searchQuery ||
      selectedProjectFilter ||
      recordKindFilter ||
      roleFilter ||
      sourceFilter ||
      dateFrom ||
      dateTo,
  );

  const statusTabs: Array<{ id: StatusTab; label: string; count: number; attention?: boolean }> = [
    { id: "all", label: isVi ? "Tất cả" : "All", count: tabCounts.all },
    { id: "waiting", label: isVi ? "Chờ xác nhận" : "Awaiting confirmation", count: tabCounts.waiting },
    { id: "confirmed", label: isVi ? "Đã xác nhận" : "Confirmed", count: tabCounts.confirmed },
    {
      id: "pending",
      label: isVi ? "Cần phản hồi" : "Needs response",
      count: tabCounts.pending,
      attention: tabCounts.pending > 0,
    },
    { id: "saved", label: isVi ? "Lưu trữ" : "Archive", count: tabCounts.saved },
  ];

  const renderRow = (record: PersonalContributionRecord) => {
    const st = statusMeta(record, language);
    const StIcon = st.Icon;
    const accessibleCount =
      record.accessibleEvidenceCount ??
      record.evidenceSources.filter(e => e.accessible).length;
    const totalEvidence = record.evidenceCount ?? record.evidenceSources.length;
    const rolePreview =
      record.roles.length > 0
        ? record.roles.slice(0, 2).map(formatShortCreditRole).join(", ") +
          (record.roles.length > 2 ? ` +${record.roles.length - 2}` : "")
        : record.suggestedRoles && record.suggestedRoles.length > 0
          ? `${isVi ? "Gợi ý: " : "Suggested: "}${record.suggestedRoles.slice(0, 2).map(formatShortCreditRole).join(", ")}`
          : null;

    return (
      <article key={record.id} className="pcp-row" role="listitem">
        <button
          type="button"
          className="pcp-row-trigger"
          onClick={() => setSelectedRecord(record)}
        >
          <div className="pcp-row-main">
            <div className="pcp-row-top">
              <span className="pcp-row-title">{record.title}</span>
              <span className="pcp-kind-label">{recordKindLabel(record.recordKind, isVi)}</span>
            </div>

            <div className="pcp-row-meta">
              {scope === "global" && grouping === "chronological" ? (
                <>
                  <span className="font-medium text-foreground/85">{record.projectTitle}</span>
                  <span aria-hidden="true">·</span>
                </>
              ) : null}
              <time className="tabular-nums" dateTime={record.workDate}>
                {formatShortDate(record.workDate, isVi)}
              </time>
              {totalEvidence > 0 ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    {record.evidenceAccessRestricted && accessibleCount < totalEvidence ? (
                      <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
                    ) : null}
                    {record.evidenceAccessRestricted && accessibleCount < totalEvidence
                      ? isVi
                        ? `${accessibleCount}/${totalEvidence} minh chứng`
                        : `${accessibleCount}/${totalEvidence} evidence`
                      : isVi
                        ? `${totalEvidence} minh chứng`
                        : `${totalEvidence} evidence`}
                  </span>
                </>
              ) : null}
              {rolePreview ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="truncate">{rolePreview}</span>
                </>
              ) : null}
            </div>
          </div>

          <div className="pcp-row-aside">
            <span className="pcp-status-pill" data-tone={st.tone}>
              <StIcon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{st.label}</span>
            </span>
            <ChevronRight className="pcp-row-chevron h-4 w-4" aria-hidden="true" />
          </div>
        </button>
      </article>
    );
  };

  return (
    <section
      className="pcp-root"
      data-no-i18n
      aria-label={isVi ? "Đóng góp của tôi" : "My contributions"}
    >
      {/* A. Compact Header */}
      <header className="pcp-header">
        <div className="pcp-header-copy">
          {embedded ? (
            <h2 className="pcp-title">
              {scope === "project"
                ? isVi
                  ? "Đóng góp của tôi trong dự án"
                  : "My contributions in this project"
                : isVi
                  ? "Đóng góp của tôi"
                  : "My contributions"}
            </h2>
          ) : (
            <h1 className="pcp-title">
              {scope === "project"
                ? isVi
                  ? "Đóng góp của tôi trong dự án"
                  : "My contributions in this project"
                : isVi
                  ? "Đóng góp của tôi"
                  : "My contributions"}
            </h1>
          )}
          <p className="pcp-subtitle">
            {isVi
              ? "Hồ sơ công lao và minh chứng nghiên cứu."
              : "Evidence-backed research contribution portfolio."}
          </p>
        </div>

        <div className="pcp-header-actions">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setExportScope("FULL_HISTORY");
              setExportOpen(true);
            }}
          >
            <Download className="mr-1.5 h-4 w-4" aria-hidden="true" />
            {isVi ? "Xuất hồ sơ" : "Export portfolio"}
          </Button>
          {canAddContribution ? (
            <Button type="button" size="sm" onClick={handleOpenDeclare}>
              <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
              {isVi ? "Bổ sung đóng góp" : "Add contribution"}
            </Button>
          ) : null}
        </div>
      </header>

      {/* Preservation context notice (only when project deleted / departed / restricted) */}
      {normalized.projectDeleted || normalized.accountRestricted || normalized.privacyRedacted ? (
        <div className="pcp-context-banner" role="status">
          <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-primary" aria-hidden="true" />
          <span>
            {normalized.projectDeleted
              ? isVi
                ? "Dự án này đã được đưa khỏi danh sách hoạt động, nhưng hồ sơ ghi nhận công lao cá nhân của bạn vẫn được bảo toàn."
                : "This project is no longer active, while your personal contribution record remains preserved."
              : normalized.accountRestricted
                ? isVi
                  ? "Tài khoản hiện đang ở chế độ hạn chế thao tác. Bạn vẫn có quyền xem và xuất hồ sơ công lao cá nhân của mình."
                  : "Your account currently has restricted actions, while read-only access to your personal contribution history remains available."
                : isVi
                  ? "Bạn có thể xem hồ sơ công lao của mình ngay cả khi không còn truy cập không gian làm việc. Một số tài liệu nội bộ của nhóm có thể không nằm trong phạm vi chia sẻ."
                  : "You can view your own contribution record even without active workspace access. Internal team files remain scoped to project permissions."}
          </span>
        </div>
      ) : null}

      {/* B. Compact Single-Bar Summary Strip (no oversized dashboard cards) */}
      <div
        className="pcp-summary-strip"
        aria-label={isVi ? "Tóm tắt hồ sơ đóng góp" : "Contribution summary"}
      >
        <div
          className="pcp-summary-metric"
          title={
            isVi
              ? "Toàn bộ bản ghi hoạt động, phản biện, góp ý hướng dẫn và đóng góp khai báo thuộc phạm vi của bạn."
              : "All recorded activities, reviews, advisory records, and declarations linked to you."
          }
        >
          <span className="pcp-summary-label">{isVi ? "Tổng bản ghi" : "Total records"}</span>
          <strong className="pcp-summary-value">{normalized.summary.recordedWorkCount}</strong>
        </div>

        <div
          className="pcp-summary-metric"
          title={
            isVi
              ? "Các đóng góp đã có xác nhận độc lập, đồng thuận thỏa thuận hướng dẫn hoặc xác nhận ghi nhận bản thảo (không tính hoạt động chỉ đánh dấu đã xử lý)."
              : "Contributions with independent peer confirmation, agreed mentoring terms, or verified attribution."
          }
        >
          <span className="pcp-summary-label">
            {isVi ? "Đóng góp đã xác nhận" : "Confirmed contributions"}
          </span>
          <strong className="pcp-summary-value">{confirmedSummaryCount}</strong>
        </div>

        <div
          className="pcp-summary-metric"
          data-attention={pendingSummaryCount > 0 ? "true" : undefined}
          title={
            isVi
              ? "Các bản ghi hoặc yêu cầu xem xét đang cần phản hồi trực tiếp từ bạn."
              : "Records or review requests currently awaiting your direct response."
          }
        >
          <span className="pcp-summary-label">
            {isVi ? "Mục cần bạn phản hồi" : "Needs your response"}
          </span>
          <strong className="pcp-summary-value">{pendingSummaryCount}</strong>
        </div>
      </div>

      {/* C. Clear Non-Overlapping Status Filter Tabs */}
      <div className="pcp-nav-row">
        <div
          className="pcp-tabs"
          role="tablist"
          aria-label={isVi ? "Lọc theo trạng thái ghi nhận" : "Filter by recognition status"}
        >
          {statusTabs.map(tab => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                className="pcp-tab"
                aria-selected={selected}
                data-active={selected ? "true" : undefined}
                onClick={() => setActiveTab(tab.id)}
              >
                <span>{tab.label}</span>
                <span
                  className="pcp-tab-count"
                  data-tone={tab.attention ? "warn" : undefined}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5">
          {scope === "global" && normalized.projects.length > 1 ? (
            <div className="pcp-group-toggle" role="group" aria-label={isVi ? "Cách nhóm danh sách" : "List grouping"}>
              <button
                type="button"
                className="pcp-group-btn"
                aria-pressed={grouping === "chronological"}
                onClick={() => setGrouping("chronological")}
              >
                {isVi ? "Theo thời gian" : "Chronological"}
              </button>
              <button
                type="button"
                className="pcp-group-btn"
                aria-pressed={grouping === "project"}
                onClick={() => setGrouping("project")}
              >
                {isVi ? "Theo dự án" : "By project"}
              </button>
            </div>
          ) : null}

          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 gap-1.5 text-xs text-muted-foreground"
            aria-expanded={showAdvancedFilters}
            onClick={() => setShowAdvancedFilters(v => !v)}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            {isVi ? "Bộ lọc nâng cao" : "More filters"}
          </Button>
        </div>
      </div>

      {/* D. Search & Non-Duplicated Filter Toolbar */}
      <div className="pcp-filters">
        <div className="pcp-filters-main">
          <div className="pcp-search-wrap">
            <Search className="pcp-search-icon h-4 w-4" aria-hidden="true" />
            <Input
              type="text"
              className="h-9 pcp-search-input text-sm"
              aria-label={isVi ? "Tìm công việc hoặc dự án" : "Search work or project"}
              placeholder={
                isVi
                  ? "Tìm theo tên công việc, dự án, kết quả hoặc vai trò…"
                  : "Search by work, project, outcome, or role…"
              }
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
            />
            {searchQuery ? (
              <button
                type="button"
                className="pcp-search-clear"
                aria-label={isVi ? "Xóa tìm kiếm" : "Clear search"}
                onClick={() => setSearchQuery("")}
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </div>

          {scope === "global" && normalized.projects.length > 0 ? (
            <select
              className="pcp-select"
              aria-label={isVi ? "Lọc theo dự án" : "Filter by project"}
              value={selectedProjectFilter}
              onChange={e => setSelectedProjectFilter(e.target.value)}
            >
              <option value="">
                {isVi
                  ? `Tất cả dự án (${normalized.projects.length})`
                  : `All projects (${normalized.projects.length})`}
              </option>
              {normalized.projects.map(proj => (
                <option key={proj.projectId} value={proj.projectId}>
                  {proj.title} ({proj.recordCount})
                </option>
              ))}
            </select>
          ) : null}

          <select
            className="pcp-select"
            aria-label={isVi ? "Lọc theo loại bản ghi" : "Filter by type"}
            value={recordKindFilter}
            onChange={e => setRecordKindFilter(e.target.value)}
          >
            <option value="">{isVi ? "Mọi loại bản ghi" : "All record types"}</option>
            {RECORD_KIND_OPTIONS.map(kind => (
              <option key={kind} value={kind}>
                {recordKindLabel(kind, isVi)}
              </option>
            ))}
          </select>
        </div>

        {showAdvancedFilters ? (
          <div className="pcp-filters-advanced">
            <select
              className="pcp-select w-full"
              aria-label={isVi ? "Vai trò đóng góp" : "CRediT role"}
              value={roleFilter}
              onChange={e => setRoleFilter(e.target.value)}
            >
              <option value="">{isVi ? "Tất cả vai trò CRediT" : "All CRediT roles"}</option>
              {creditRoles.map(role => (
                <option key={role} value={role}>
                  {formatCreditRole(role, language)}
                </option>
              ))}
            </select>

            <select
              className="pcp-select w-full"
              aria-label={isVi ? "Nguồn ghi nhận" : "Record source"}
              value={sourceFilter}
              onChange={e => setSourceFilter(e.target.value)}
            >
              <option value="">{isVi ? "Mọi nguồn ghi nhận" : "All sources"}</option>
              <option value="SYSTEM_RECORDED">
                {sourceKindLabel("SYSTEM_RECORDED", language)}
              </option>
              <option value="SELF_DECLARED">{sourceKindLabel("SELF_DECLARED", language)}</option>
              <option value="TEAM_DECLARED">{sourceKindLabel("TEAM_DECLARED", language)}</option>
              <option value="MENTOR_RECORDED">
                {sourceKindLabel("MENTOR_RECORDED", language)}
              </option>
            </select>

            <Input
              type="date"
              className="h-9 text-xs"
              aria-label={isVi ? "Từ ngày" : "From date"}
              value={dateFrom}
              onChange={e => setDateFrom(e.target.value)}
            />
            <Input
              type="date"
              className="h-9 text-xs"
              aria-label={isVi ? "Đến ngày" : "To date"}
              value={dateTo}
              onChange={e => setDateTo(e.target.value)}
            />
          </div>
        ) : null}
      </div>

      {/* E. Contribution List (chronological or grouped by project) */}
      {visibleRecords.length > 0 ? (
        grouping === "project" && scope === "global" ? (
          <div className="space-y-5">
            {groupedByProject.map(group => (
              <div key={group.projectId} className="space-y-2">
                <div className="flex items-baseline justify-between gap-2 px-1">
                  <h3 className="text-sm font-semibold text-foreground">{group.projectTitle}</h3>
                  <span className="text-xs tabular-nums text-muted-foreground">
                    {isVi
                      ? `${group.records.length} bản ghi`
                      : `${group.records.length} record(s)`}
                  </span>
                </div>
                <div className="pcp-list" role="list">
                  {group.records.map(renderRow)}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="pcp-list" role="list">
            {visibleRecords.map(renderRow)}
          </div>
        )
      ) : (
        <div className="pcp-empty">
          {activeTab === "pending" ? (
            <>
              <CheckCircle2 className="h-6 w-6 text-emerald-600/70" aria-hidden="true" />
              <h3>
                {isVi
                  ? "Hiện không có mục nào cần bạn phản hồi."
                  : "Nothing needs your response right now."}
              </h3>
              <p>
                {isVi
                  ? "Khi có đóng góp hoặc rà soát ghi nhận bản thảo chờ phản hồi từ bạn, mục đó sẽ xuất hiện tại đây."
                  : "When a contribution declaration or attribution review awaits your response, it will appear here."}
              </p>
            </>
          ) : hasActiveFilters || activeTab !== "all" ? (
            <>
              <Filter className="h-6 w-6 text-muted-foreground/50" aria-hidden="true" />
              <h3>
                {isVi
                  ? "Không có bản ghi nào phù hợp bộ lọc hiện tại."
                  : "No records match your current filters."}
              </h3>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setActiveTab("all");
                  setSearchQuery("");
                  setRecordKindFilter("");
                  setRoleFilter("");
                  setSourceFilter("");
                  setSelectedProjectFilter("");
                  setDateFrom("");
                  setDateTo("");
                }}
              >
                {isVi ? "Xóa bộ lọc" : "Clear filters"}
              </Button>
            </>
          ) : (
            <>
              <FileText className="h-6 w-6 text-muted-foreground/50" aria-hidden="true" />
              <h3>
                {scope === "project"
                  ? isVi
                    ? "Chưa có công việc được ghi nhận trong dự án này."
                    : "No work recorded in this project yet."
                  : isVi
                    ? "Hồ sơ công lao nghiên cứu của bạn sẽ xuất hiện tại đây khi có ghi nhận."
                    : "Your research contributions will appear here as they are recorded."}
              </h3>
              {canAddContribution ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-1"
                  onClick={handleOpenDeclare}
                >
                  <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
                  {isVi ? "Bổ sung đóng góp" : "Add contribution"}
                </Button>
              ) : null}
            </>
          )}
        </div>
      )}

      {/* Personal Review Requests / Integrity Cases Tracker */}
      {normalized.cases.length > 0 ? (
        <section
          className="pcp-cases-box"
          aria-label={isVi ? "Yêu cầu xem xét của tôi" : "My review requests"}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-foreground">
                {isVi ? "Yêu cầu xem xét liên quan đến bạn" : "Review requests involving you"}
              </h3>
              <p className="text-xs text-muted-foreground">
                {isVi
                  ? "Theo dõi trạng thái giải trình và kết quả xử lý. Vụ việc đang mở không phải kết luận sai phạm."
                  : "Track responses and outcomes. An open review request is never a misconduct verdict."}
              </p>
            </div>
            <Badge variant="secondary">{normalized.cases.length}</Badge>
          </div>

          <div className="divide-y rounded-xl border bg-background">
            {normalized.cases.map((item: PersonalIntegrityCaseSummary) => {
              const isOpenCase = !["RESOLVED", "CLOSED"].includes(item.status);
              const responding = caseResponseId === item.id;
              return (
                <div key={item.id} className="p-3.5 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-foreground">{item.title}</p>
                      <p className="text-muted-foreground">
                        {item.projectTitle} ·{" "}
                        {item.myRole === "REPORTER"
                          ? isVi
                            ? "Bạn đã gửi yêu cầu"
                            : "Submitted by you"
                          : isVi
                            ? "Bạn được mời giải trình"
                            : "Your response requested"}
                      </p>
                    </div>
                    <Badge variant="outline">{caseStatusLabel(item.status, language)}</Badge>
                  </div>
                  {item.resolutionSummary ? (
                    <p className="rounded-lg bg-muted/40 p-2.5 text-foreground/90">
                      {item.resolutionSummary}
                    </p>
                  ) : null}
                  {isOpenCase && !normalized.accountRestricted ? (
                    responding ? (
                      <div className="space-y-2 pt-1">
                        <textarea
                          className="min-h-[72px] w-full rounded-md border bg-background px-3 py-2 text-sm"
                          placeholder={
                            isVi
                              ? "Nhập thông tin giải trình hoặc bổ sung minh chứng…"
                              : "Provide your explanation or additional context…"
                          }
                          value={caseResponseText}
                          onChange={e => setCaseResponseText(e.target.value)}
                        />
                        <div className="flex justify-end gap-2">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setCaseResponseId(null)}
                          >
                            {isVi ? "Hủy" : "Cancel"}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            disabled={
                              caseResponseText.trim().length < 2 || respondCaseMutation.isPending
                            }
                            onClick={() =>
                              respondCaseMutation.mutate({
                                targetProjectId: item.projectId,
                                caseId: item.id,
                                note: caseResponseText.trim(),
                              })
                            }
                          >
                            <Send className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                            {isVi ? "Gửi giải trình" : "Submit response"}
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs"
                        onClick={() => {
                          setCaseResponseId(item.id);
                          setCaseResponseText("");
                        }}
                      >
                        {isVi ? "Bổ sung giải trình" : "Add explanation"}
                      </Button>
                    )
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Structured Contribution Detail Drawer */}
      <ContributionDetailDrawer
        record={selectedRecord}
        language={language}
        canSupplementProject={Boolean(
          selectedRecord &&
            declarableProjects.some(p => p.projectId === selectedRecord.projectId),
        )}
        reviewPending={reviewWorkMutation.isPending}
        onClose={() => setSelectedRecord(null)}
        onRespondWork={payload => reviewWorkMutation.mutate(payload)}
        onOpenReviewRequest={handleOpenReviewRequest}
        onSupplementRecord={handleSupplementRecord}
      />

      {/* Dialog: Declare / Supplement Contribution */}
      <Dialog
        open={declareOpen}
        onOpenChange={open => {
          setDeclareOpen(open);
          if (!open) setSupplementSource(null);
        }}
      >
        <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto" data-no-i18n>
          <DialogHeader>
            <DialogTitle>
              {supplementSource
                ? isVi
                  ? "Bổ sung đóng góp từ hoạt động đã ghi nhận"
                  : "Supplement recorded activity"
                : isVi
                  ? "Bổ sung đóng góp"
                  : "Add contribution"}
            </DialogTitle>
            <DialogDescription>
              {supplementSource
                ? isVi
                  ? "Tạo bản khai báo rõ ràng kèm kết quả và vai trò CRediT. Bản ghi hoạt động gốc vẫn được giữ nguyên bất biến."
                  : "Create a structured declaration with outcome and CRediT roles. The original recorded activity remains unmodified."
                : isVi
                  ? "Ghi nhận công việc nghiên cứu bạn đã thực hiện (kể cả công việc ngoài LumiGap). Bản ghi được lưu dưới dạng tự khai báo để nhóm đối soát."
                  : "Document research work you completed (including offline work). Saved as self-declared for team confirmation."}
            </DialogDescription>
          </DialogHeader>

          <form
            className="space-y-3.5"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              declareMutation.mutate();
            }}
          >
            {supplementSource ? (
              <div className="rounded-lg border bg-muted/30 p-3 text-xs text-muted-foreground space-y-1">
                <p className="font-medium text-foreground">
                  {isVi ? "Bản ghi nguồn tham chiếu: " : "Referenced source record: "}
                  {supplementSource.title}
                </p>
                <p>
                  {supplementSource.projectTitle} ·{" "}
                  {formatShortDate(supplementSource.workDate, isVi)}
                </p>
              </div>
            ) : null}

            {scope === "global" && !supplementSource ? (
              <div className="space-y-1.5">
                <Label htmlFor="pcp-declare-project">
                  {isVi ? "Dự án liên quan" : "Project"}
                </Label>
                <select
                  id="pcp-declare-project"
                  required
                  className="pcp-select w-full"
                  value={declareProjectId}
                  onChange={e => setDeclareProjectId(e.target.value)}
                >
                  <option value="">{isVi ? "Chọn dự án…" : "Select a project…"}</option>
                  {declarableProjects.map(proj => (
                    <option key={proj.projectId} value={proj.projectId}>
                      {proj.title}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="pcp-declare-title">
                {isVi ? "Tiêu đề công việc" : "Work title"}
              </Label>
              <Input
                id="pcp-declare-title"
                required
                minLength={3}
                maxLength={240}
                placeholder={
                  isVi
                    ? "VD: Thẩm định kịch bản thực nghiệm và tiêu chí đối chiếu"
                    : "e.g., Validated experimental protocol and baseline metrics"
                }
                value={declareTitle}
                onChange={e => setDeclareTitle(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pcp-declare-desc">
                {isVi ? "Mô tả công việc đã thực hiện" : "Description of work performed"}
              </Label>
              <textarea
                id="pcp-declare-desc"
                required
                minLength={20}
                maxLength={5000}
                rows={3}
                className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                placeholder={
                  isVi
                    ? "Nêu rõ bạn đã làm gì và vì sao công việc đó liên quan đến nghiên cứu (tối thiểu 20 ký tự)…"
                    : "Describe what you did and why it mattered to the study (at least 20 characters)…"
                }
                value={declareDescription}
                onChange={e => setDeclareDescription(e.target.value)}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="pcp-declare-outcome">
                  {isVi ? "Kết quả đầu ra" : "Reported outcome"}
                </Label>
                <Input
                  id="pcp-declare-outcome"
                  maxLength={500}
                  placeholder={
                    isVi
                      ? "VD: Chốt bộ 4 chỉ số đánh giá, hoàn thiện mục 3.2"
                      : "e.g., Finalized evaluation criteria, revised section 3.2"
                  }
                  value={declareOutcome}
                  onChange={e => setDeclareOutcome(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pcp-declare-date">
                  {isVi ? "Ngày thực hiện" : "Work date"}
                </Label>
                <Input
                  id="pcp-declare-date"
                  type="date"
                  required
                  max={contributionDate()}
                  value={declareDate}
                  onChange={e => setDeclareDate(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>{isVi ? "Vai trò CRediT đề xuất" : "Proposed CRediT roles"}</Label>
              <CreditRolePicker value={declareRoles} onChange={setDeclareRoles} />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pcp-declare-evidence">
                {isVi ? "Ghi chú minh chứng" : "Evidence notes"}
              </Label>
              <Input
                id="pcp-declare-evidence"
                maxLength={1000}
                placeholder={
                  isVi
                    ? "VD: Mục 3.2 bản thảo, biên bản họp tuần 6"
                    : "e.g., Manuscript section 3.2, week 6 meeting notes"
                }
                value={declareEvidence}
                onChange={e => setDeclareEvidence(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pcp-declare-url">
                {isVi ? "Liên kết minh chứng ngoài (tùy chọn)" : "External evidence URL (optional)"}
              </Label>
              <Input
                id="pcp-declare-url"
                type="url"
                placeholder="https://…"
                value={declareEvidenceUrl}
                onChange={e => setDeclareEvidenceUrl(e.target.value)}
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setDeclareOpen(false)}>
                {isVi ? "Hủy" : "Cancel"}
              </Button>
              <Button type="submit" disabled={declareMutation.isPending}>
                {declareMutation.isPending
                  ? isVi
                    ? "Đang lưu…"
                    : "Saving…"
                  : isVi
                    ? "Lưu đóng góp"
                    : "Save contribution"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog: Review Request (Integrity Case) */}
      <Dialog
        open={Boolean(reviewRequestRecord)}
        onOpenChange={open => !open && setReviewRequestRecord(null)}
      >
        <DialogContent className="max-w-lg" data-no-i18n>
          <DialogHeader>
            <DialogTitle>{isVi ? "Gửi yêu cầu xem xét" : "Submit a review request"}</DialogTitle>
            <DialogDescription>
              {isVi
                ? "Yêu cầu xem xét giúp làm rõ thông tin ghi nhận hoặc bảo toàn bằng chứng. Việc gửi yêu cầu không phải kết luận vi phạm hay chế tài tài khoản."
                : "Review requests help clarify attribution or preserve evidence. Filing one is never a misconduct verdict or account penalty."}
            </DialogDescription>
          </DialogHeader>

          <form
            className="space-y-3.5"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              createCaseMutation.mutate();
            }}
          >
            <div className="rounded-lg border bg-muted/30 p-3 text-xs text-muted-foreground space-y-1">
              <p className="font-medium text-foreground">{reviewRequestRecord?.projectTitle}</p>
              <p>{reviewRequestRecord?.title}</p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pcp-case-kind">{isVi ? "Vấn đề cần xem xét" : "Topic to review"}</Label>
              <select
                id="pcp-case-kind"
                className="pcp-select w-full"
                value={caseKind}
                onChange={e => setCaseKind(e.target.value as IntegrityCaseKind)}
              >
                <option value="CONTRIBUTION_DISPUTE">
                  {isVi ? "Thiếu hoặc sai thông tin đóng góp" : "Missing or inaccurate contribution"}
                </option>
                <option value="ATTRIBUTION_DISPUTE">
                  {isVi
                    ? "Rà soát quyền tác giả / ghi nhận bản thảo"
                    : "Authorship or manuscript attribution review"}
                </option>
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pcp-case-title">{isVi ? "Tiêu đề ngắn gọn" : "Summary title"}</Label>
              <Input
                id="pcp-case-title"
                required
                minLength={3}
                maxLength={200}
                value={caseTitle}
                onChange={e => setCaseTitle(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pcp-case-desc">
                {isVi ? "Mô tả chi tiết & minh chứng" : "Details & supporting evidence"}
              </Label>
              <textarea
                id="pcp-case-desc"
                required
                minLength={5}
                maxLength={5000}
                rows={4}
                className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                placeholder={
                  isVi
                    ? "Trình bày rõ công việc cần làm rõ, mốc thời gian và bằng chứng liên quan…"
                    : "Describe what needs clarification, timeline, and supporting evidence…"
                }
                value={caseDescription}
                onChange={e => setCaseDescription(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pcp-case-outcome">
                {isVi
                  ? "Kết quả bạn mong muốn (không bắt buộc)"
                  : "Desired outcome (optional)"}
              </Label>
              <Input
                id="pcp-case-outcome"
                maxLength={400}
                placeholder={
                  isVi
                    ? "VD: Cập nhật lại vai trò Methodology và lưu lịch sử xác nhận"
                    : "e.g., Update Methodology role and preserve confirmation record"
                }
                value={caseDesiredOutcome}
                onChange={e => setCaseDesiredOutcome(e.target.value)}
              />
            </div>

            <p className="text-xs text-muted-foreground leading-relaxed">
              {isVi
                ? "Lưu ý: LumiGap hỗ trợ bảo toàn bằng chứng và điều phối đối soát; quyết định học thuật cuối cùng thuộc cơ sở đào tạo/nghiên cứu có thẩm quyền."
                : "Note: LumiGap preserves timestamped evidence and coordinates clarification; formal academic rulings remain with the relevant institution."}
            </p>

            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setReviewRequestRecord(null)}
              >
                {isVi ? "Hủy" : "Cancel"}
              </Button>
              <Button type="submit" disabled={createCaseMutation.isPending}>
                {createCaseMutation.isPending
                  ? isVi
                    ? "Đang gửi…"
                    : "Submitting…"
                  : isVi
                    ? "Gửi yêu cầu xem xét"
                    : "Submit review request"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog: Transparent Export Preview with Scope Choice */}
      <Dialog open={exportOpen} onOpenChange={setExportOpen}>
        <DialogContent className="max-w-md" data-no-i18n>
          <DialogHeader>
            <DialogTitle>
              {isVi ? "Xuất hồ sơ đóng góp cá nhân" : "Export contribution portfolio"}
            </DialogTitle>
            <DialogDescription>
              {isVi
                ? "Chọn phạm vi dữ liệu trước khi tải tệp JSON kèm mã kiểm tra toàn vẹn."
                : "Choose the export scope before downloading your JSON portfolio."}
            </DialogDescription>
          </DialogHeader>

          {scope === "global" ? (
            <fieldset className="space-y-2">
              <legend className="text-xs font-medium text-muted-foreground">
                {isVi ? "Phạm vi xuất hồ sơ" : "Export scope"}
              </legend>
              <label className="pcp-export-option">
                <input
                  type="radio"
                  name="exportScope"
                  value="FULL_HISTORY"
                  checked={exportScope === "FULL_HISTORY"}
                  onChange={() => setExportScope("FULL_HISTORY")}
                />
                <div>
                  <span className="block text-sm font-medium text-foreground">
                    {isVi
                      ? `Toàn bộ lịch sử hoạt động & đóng góp (${normalized.summary.recordedWorkCount})`
                      : `Full personal activity & contribution history (${normalized.summary.recordedWorkCount})`}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {isVi
                      ? "Giữ nguyên nguồn ghi nhận, trạng thái đối soát và mức độ xác nhận của từng bản ghi."
                      : "Preserves each record's real source, recognition state, and evidence availability."}
                  </span>
                </div>
              </label>

              <label className="pcp-export-option">
                <input
                  type="radio"
                  name="exportScope"
                  value="CONFIRMED_ONLY"
                  checked={exportScope === "CONFIRMED_ONLY"}
                  onChange={() => setExportScope("CONFIRMED_ONLY")}
                />
                <div>
                  <span className="block text-sm font-medium text-foreground">
                    {isVi
                      ? `Chỉ các đóng góp đã xác nhận (${confirmedSummaryCount})`
                      : `Confirmed contribution portfolio only (${confirmedSummaryCount})`}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {isVi
                      ? "Loại trừ các mục tự khai báo chưa đối soát, đang chờ phản hồi hoặc hoạt động chưa xác nhận."
                      : "Excludes pending, self-declared, and unconfirmed activity records."}
                  </span>
                </div>
              </label>
            </fieldset>
          ) : null}

          <div className="space-y-1.5 rounded-lg border bg-muted/25 p-3.5 text-xs leading-relaxed text-muted-foreground">
            <p>
              {isVi
                ? "• Chỉ xuất siêu dữ liệu trong phạm vi quyền của bạn; không xuất tài liệu riêng tư chưa được chia sẻ."
                : "• Exports only metadata within your permission scope; private unshared files are never included."}
            </p>
            <p>
              {isVi
                ? "• Các bản ghi chờ xác nhận hoặc tự khai báo không bao giờ được gắn nhãn là đã xác nhận."
                : "• Pending or self-declared work is never labeled as confirmed."}
            </p>
            <p>
              {isVi
                ? "• Mã SHA-256 chỉ dùng để kiểm tra tính toàn vẹn tệp, không phải chứng nhận học thuật chính thức."
                : "• The SHA-256 digest verifies file integrity only; it is not an official academic certification."}
            </p>
          </div>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setExportOpen(false)}>
              {isVi ? "Đóng" : "Close"}
            </Button>
            <Button type="button" disabled={exporting} onClick={() => void handleConfirmExport()}>
              <Download className="mr-1.5 h-4 w-4" aria-hidden="true" />
              {exporting
                ? isVi
                  ? "Đang xuất…"
                  : "Exporting…"
                : isVi
                  ? "Tải tệp JSON"
                  : "Download JSON"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Honest attribution limitation disclosure */}
      {normalized.attributionLimitations.length > 0 ? (
        <details className="rounded-lg border border-border/60 bg-muted/15 px-3.5 py-2.5 text-xs text-muted-foreground">
          <summary className="cursor-pointer inline-flex items-center gap-1.5 font-medium text-foreground/80">
            <Info className="h-3.5 w-3.5" aria-hidden="true" />
            {isVi ? "Phạm vi dữ liệu và nguyên tắc ghi nhận" : "Data scope & attribution notes"}
          </summary>
          <ul className="mt-2 list-disc pl-5 space-y-1">
            {normalized.attributionLimitations.map((note, idx) => (
              <li key={idx}>{note}</li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
