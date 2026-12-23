import { LecturerReviewWorkspace as ReviewDetail } from "@/features/academic-profile/components/lecturer-review-workspace";
import { AvatarImage, getUserInitials } from "@/components/ui/user-avatar";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  ExternalLink,
  ShieldCheck,
  Eye,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Clock,
  HelpCircle,
  ShieldAlert,
  Building2,
  Search,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/utils/cn";
import { useI18n } from "@/i18n";
import type {
  AdminAcademicVerificationItem,
} from "@trend/shared-types";
import {
  useAcademicVerificationDetails,
  useAcademicVerifications,
} from "@/features/academic-profile";

function canReviewLecturerRequest({ request, profile, accountActive }: AdminAcademicVerificationItem) {
  return accountActive !== false && request.type === "POSITION" && request.status === "PENDING"
    && (request.metadata?.academicRole === "LECTURER" || request.metadata?.primaryPosition === "LECTURER" || request.metadata?.positionCategory === "LECTURER" || profile.academicRole === "LECTURER");
}

const STATUS_FILTERS = [
  { value: "ALL", label: "All Requests", countKey: "ALL", color: "slate" },
  { value: "PENDING", label: "Pending", countKey: "PENDING", color: "amber" },
  { value: "NEEDS_MORE_INFORMATION", label: "Needs Info", countKey: "NEEDS_MORE_INFORMATION", color: "purple" },
  { value: "VERIFIED", label: "Verified", countKey: "VERIFIED", color: "emerald" },
  { value: "REJECTED", label: "Rejected", countKey: "REJECTED", color: "rose" },
  { value: "EXPIRED", label: "Expired", countKey: "EXPIRED", color: "zinc" },
  { value: "INVALIDATED", label: "Invalidated", countKey: "INVALIDATED", color: "zinc" },
] as const;

function VerificationStatusCell({ item }: { item: AdminAcademicVerificationItem }) {
  const { t, language } = useI18n();
  const isVi = language === "vi";
  const { request } = item;
  const statusConf = getStatusBadgeConfig(request.status);
  const StatusIcon = statusConf.icon;

  const evidenceSources = request.sources?.filter(source => source.slot !== 0) ?? [];
  const hasEvidence = evidenceSources.length > 0 && evidenceSources.every(source => source.status === "VALID");

  const assessment = request.metadata?.approvalAssessment as { applicantLinked?: boolean; currentLecturerClaimSupported?: boolean } | undefined;
  const hasOrgBinding = Boolean(
    (request.reviewChecklist?.institutionMatches && request.reviewChecklist?.institutionControlled) ||
    assessment?.currentLecturerClaimSupported ||
    request.status === "VERIFIED",
  );

  const hasIdentityMatch = Boolean(
    (request.reviewChecklist?.identityMatches && request.reviewChecklist?.identityBound) ||
    assessment?.applicantLinked ||
    request.status === "VERIFIED",
  );

  const isFinalVerified = request.status === "VERIFIED";
  const isPending = canReviewLecturerRequest(item);
  const isNeedsInfo = request.status === "NEEDS_MORE_INFORMATION";
  const isRejected = request.status === "REJECTED";

  const steps = [
    { label: "1. Đã gửi hồ sơ", done: true, color: "emerald" },
    { label: "2. Minh chứng hợp lệ", done: hasEvidence || isFinalVerified, color: (hasEvidence || isFinalVerified) ? "emerald" : "amber" },
    { label: "3. Xác thực email / tổ chức", done: hasOrgBinding || isFinalVerified, color: (hasOrgBinding || isFinalVerified) ? "emerald" : "amber" },
    { label: "4. Đối chiếu định danh nhân sự", done: hasIdentityMatch || isFinalVerified, color: (hasIdentityMatch || isFinalVerified) ? "emerald" : "amber" },
    {
      label: `5. Thẩm định: ${request.status}`,
      done: isFinalVerified,
      pending: isPending,
      needsInfo: isNeedsInfo,
      rejected: isRejected,
      color: isFinalVerified ? "emerald" : isPending ? "amber" : isNeedsInfo ? "purple" : isRejected ? "rose" : "slate",
    },
  ];

  const completedCount = steps.filter((s) => s.done).length;
  const summaryTitle = `Tiến trình thẩm định (${completedCount}/5):\n` +
    steps.map((s) => `• ${s.label} (${s.done ? "Hoàn tất" : s.pending ? "Đang chờ duyệt" : s.needsInfo ? "Cần bổ sung" : s.rejected ? "Từ chối" : "Chưa hoàn tất"})`).join("\n");

  return (
    <div className="flex flex-col items-start gap-1.5 whitespace-nowrap">
      {/* Sleek Modern Status Capsule */}
      <span
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold transition-all shadow-2xs whitespace-nowrap",
          request.status === "VERIFIED" && "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25",
          canReviewLecturerRequest(item) && "bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/25",
          request.status === "NEEDS_MORE_INFORMATION" && "bg-purple-500/12 text-purple-700 dark:text-purple-300 border border-purple-500/25",
          request.status === "REJECTED" && "bg-rose-500/12 text-rose-700 dark:text-rose-300 border border-rose-500/25",
          (request.status === "EXPIRED" || request.status === "INVALIDATED" || !request.status || request.status === "NOT_SUBMITTED") &&
            "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400 border border-slate-200 dark:border-slate-700",
        )}
      >
        <StatusIcon className="h-3.5 w-3.5 shrink-0" />
        <span className="whitespace-nowrap">{t(statusConf.label)}</span>
      </span>

      {/* 5-Step Micro Pipeline Stepper */}
      <div
        className="inline-flex items-center gap-1 rounded-full bg-slate-100/90 px-2 py-0.5 dark:bg-slate-800/80 cursor-help transition-all hover:bg-slate-200/90 dark:hover:bg-slate-700/80 border border-slate-200/50 dark:border-slate-700/50"
        title={summaryTitle}
      >
        {steps.map((step, idx) => (
          <span
            key={idx}
            className={cn(
              "h-1.5 rounded-full transition-all",
              step.color === "emerald" && "w-2.5 bg-emerald-500 shadow-2xs shadow-emerald-500/50",
              step.color === "amber" && (step.pending ? "w-2.5 bg-amber-400 animate-pulse ring-1 ring-amber-400/40" : "w-2.5 bg-amber-400"),
              step.color === "purple" && "w-2.5 bg-purple-500 ring-1 ring-purple-400/40",
              step.color === "rose" && "w-2.5 bg-rose-500",
              step.color === "slate" && "w-1.5 bg-slate-300 dark:bg-slate-600",
            )}
          />
        ))}
        <span className="ml-1 text-[10px] font-bold text-slate-500 dark:text-slate-400 tabular-nums">
          {completedCount}/5
        </span>
      </div>
      {request.status === "PENDING" && item.activeReview && (
        <span
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-medium",
            item.activeReview.isSelf
              ? "border-primary/25 bg-primary/10 text-primary"
              : "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300",
          )}
        >
          <span
            className={cn(
              "h-1.5 w-1.5 rounded-full",
              item.activeReview.isSelf ? "bg-primary" : "bg-amber-500 animate-pulse",
            )}
            aria-hidden="true"
          />
          <span>
            {item.activeReview.isSelf
              ? (isVi ? "Bạn đang xét duyệt" : "You are reviewing")
              : (isVi ? `Đang xét duyệt: ${item.activeReview.reviewerName}` : `Reviewing: ${item.activeReview.reviewerName}`)}
          </span>
        </span>
      )}
    </div>
  );
}

export function AdminAcademicVerificationsPage() {
  const { t, language } = useI18n();
  const isVi = language === "vi";
  const [params, setParams] = useSearchParams();
  const selectedId = params.get("requestId");
  function setSelectedId(id: string | null) {
    setParams(previous => { const next = new URLSearchParams(previous); if (id) next.set("requestId", id); else next.delete("requestId"); return next; }, { replace: true });
  }
  const [status, setStatus] = useState(params.get("status") || "ALL");
  const [verificationType, setVerificationType] = useState<"POSITION" | "AFFILIATION">(
    params.get("type") === "AFFILIATION" ? "AFFILIATION" : "POSITION",
  );
  const [sortOrder, setSortOrder] = useState<"desc" | "asc">("desc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [searchQuery, setSearchQuery] = useState(params.get("q") || "");
  const [debouncedSearch, setDebouncedSearch] = useState(searchQuery.trim());

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, status, verificationType, sortOrder, pageSize]);

  const { data, isLoading, isFetching, error, refetch } = useAcademicVerifications(
    status,
    page,
    pageSize,
    { search: debouncedSearch || undefined, verificationType, sortOrder },
  );
  const detail = useAcademicVerificationDetails(selectedId);

  const requests = data?.data ?? [];
  const statusCounts = data?.meta?.statusCounts ?? {};
  const totalItems = data?.meta?.total ?? 0;
  const totalPages = Math.max(1, data?.meta?.totalPages ?? Math.ceil(totalItems / pageSize));
  const startItem = totalItems === 0 ? 0 : (page - 1) * pageSize + 1;
  const endItem = Math.min(page * pageSize, totalItems);

  if (isLoading) {
    return <div className="h-64 animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-900" />;
  }

  if (error) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/20 dark:text-red-400">
        <p className="font-semibold">Could not load verification requests.</p>
        <p className="mt-1 text-xs">Please check your network connection or administrator permissions.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <header className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-blue-600">Trust Operations</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-950 dark:text-white">
            Lecturer Verification
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Review Lecturer position requests for formal mentorship and Lecturer-only academic review. Institution affiliation is self-declared or recognised from institutional email and is not reviewed here.
          </p>
        </div>
      </header>

      {/* Status Overview Metric Cards / Filter Bar */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
        {STATUS_FILTERS.map((filter) => {
          const isActive = status === filter.value;
          const count = statusCounts[filter.countKey] ?? (filter.value === "ALL" ? data?.meta?.total : undefined);
          return (
            <button
              key={filter.value}
              type="button"
              onClick={() => {
                setStatus(filter.value);
                setPage(1);
              }}
              className={cn(
                "group relative flex flex-col items-start justify-between rounded-xl border p-3 text-left transition-all",
                isActive
                  ? "border-primary bg-primary/10 shadow-xs ring-2 ring-ring dark:border-primary/30 dark:bg-primary/20"
                  : "border-slate-200/80 bg-white hover:border-slate-300 hover:bg-slate-50/50 dark:border-slate-800 dark:bg-slate-900/60 dark:hover:bg-slate-800/40",
              )}
            >
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {filter.label}
              </span>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span className={cn(
                  "text-lg font-black tracking-tight",
                  isActive ? "text-blue-600 dark:text-blue-400" : "text-slate-900 dark:text-white",
                )}>
                  {count !== undefined ? count : "—"}
                </span>
                <span className="text-[10px] text-slate-400">requests</span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Controls & Search Toolbar */}
      <div className="flex flex-col gap-3 rounded-xl border border-[hsl(var(--glass-border))] bg-[hsl(var(--content-bg))] p-3 shadow-2xs sm:flex-row sm:items-center sm:justify-between dark:border-white/10">
        <div className="relative flex-1 sm:max-w-md">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            placeholder="Search by name, email, institution, position..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="h-9 pl-9 pr-8 text-xs"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label={isVi ? "Loại xác minh" : "Verification type"}
            className="h-9 rounded-lg border border-slate-200 bg-background px-2.5 text-xs font-semibold text-slate-800 shadow-2xs dark:border-slate-700 dark:text-slate-200"
            value={verificationType}
            onChange={(e) => setVerificationType(e.target.value as "POSITION" | "AFFILIATION")}
          >
            <option value="POSITION">{isVi ? "Xác minh giảng viên theo yêu cầu" : "Requested Lecturer verification"}</option>
            <option value="AFFILIATION">{isVi ? "Lịch sử xác minh đơn vị" : "Affiliation history"}</option>
          </select>

          <select
            aria-label={isVi ? "Sắp xếp ngày gửi" : "Sort order"}
            className="h-9 rounded-lg border border-slate-200 bg-background px-2.5 text-xs font-semibold text-slate-800 shadow-2xs dark:border-slate-700 dark:text-slate-200"
            value={sortOrder}
            onChange={(e) => setSortOrder(e.target.value as "desc" | "asc")}
          >
            <option value="desc">{isVi ? "Mới nhất trước" : "Newest first"}</option>
            <option value="asc">{isVi ? "Cũ nhất trước" : "Oldest first"}</option>
          </select>

          <label className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
            <span>{isVi ? "Trạng thái:" : "Filter:"}</span>
            <select
              aria-label="Filter status"
              className="h-9 rounded-lg border border-slate-200 bg-background px-3 text-xs font-semibold text-slate-800 shadow-2xs dark:border-slate-700 dark:text-slate-200"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
            >
              {STATUS_FILTERS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label} ({statusCounts[item.countKey] ?? (item.value === "ALL" ? data?.meta?.total : 0) ?? 0})
                </option>
              ))}
            </select>
          </label>
          {isFetching && !isLoading ? (
            <span className="text-[11px] text-muted-foreground">{isVi ? "Đang lọc…" : "Filtering…"}</span>
          ) : null}
          <Button type="button" size="sm" variant="outline" className="h-9 text-xs" onClick={() => void refetch()} disabled={isFetching}>
            {isVi ? "Làm mới" : "Refresh"}
          </Button>
        </div>
      </div>

      {/* Privacy Notice Banner */}
      <div className="flex items-center gap-2.5 rounded-xl border border-amber-500/20 bg-amber-500/5 px-4 py-2 text-xs font-medium text-amber-900 dark:text-amber-300">
        <ShieldCheck className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
        <p>
          Evidence documents and applicant details are private. Access is audited and restricted to authorized administrators.
        </p>
      </div>

      {/* Main Table */}
      {requests.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 p-12 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900/30 dark:text-slate-400">
          <ShieldAlert className="mx-auto h-8 w-8 text-slate-400 opacity-60" />
          <p className="mt-2 font-semibold">No verification requests found</p>
          <p className="mt-0.5 text-xs text-slate-400">
            {searchQuery
              ? t('No requests match "{{query}}". Try clearing the search query.', { query: searchQuery })
              : t('There are currently no verification requests under status "{{status}}".', { status: t(status) })}
          </p>
          {status !== "ALL" && (
            <Button
              size="sm"
              variant="outline"
              className="mt-4"
              onClick={() => {
                setStatus("ALL");
                setSearchQuery("");
              }}
            >
              View All Statuses
            </Button>
          )}
        </div>
      ) : (
        <div className="w-full overflow-x-auto lg:overflow-x-visible rounded-2xl border border-[hsl(var(--glass-border))] bg-[hsl(var(--content-bg))] shadow-2xs dark:border-white/10">
          <table className="w-full text-left text-xs sm:text-sm">
            <colgroup>
              <col className="w-[24%]" />
              <col className="w-[18%]" />
              <col className="w-[18%]" />
              <col className="w-[18%]" />
              <col className="w-[12%]" />
              <col className="w-[10%]" />
            </colgroup>
            <thead className="border-b border-slate-200/80 bg-slate-50/75 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-900">
              <tr>
                <th className="px-4 py-3">Applicant & Role</th>
                <th className="px-4 py-3">Position & Claim</th>
                <th className="px-4 py-3">Institution</th>
                <th className="px-4 py-3">Method & Submitted</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {requests.map((item) => {
                const { profile, request, accountEmail } = item;
                const roleBadge = getRoleBadge(profile.academicRole);
                const instName = String(request.metadata?.institutionName || profile.affiliation?.institutionName || "Not provided");
                const claimText = request.type === "POSITION"
                  ? (request.targetValue || profile.positionTitle || "Position claim")
                  : (request.targetValue || profile.affiliation?.institutionName || "Affiliation claim");

                return (
                  <tr
                    key={request.id}
                    className="transition-colors hover:bg-slate-50/60 dark:hover:bg-slate-900/40"
                  >
                    {/* 1. Applicant & Role */}
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <a
                          href={profile.publicHandle ? `/u/${encodeURIComponent(profile.publicHandle)}` : `/academics/${encodeURIComponent(profile.userId)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-blue-600/10 text-xs font-bold text-blue-600 ring-1 ring-blue-500/20 hover:ring-blue-500/40 dark:bg-blue-500/20 dark:text-blue-400 transition-all"
                          title={t("View public academic profile")}
                        >
                          <AvatarImage src={profile.avatarUrl} fallback={getUserInitials(profile.displayName)} />
                        </a>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <a
                              href={profile.publicHandle ? `/u/${encodeURIComponent(profile.publicHandle)}` : `/academics/${encodeURIComponent(profile.userId)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-bold text-slate-900 hover:text-blue-600 dark:text-white dark:hover:text-blue-400 truncate max-w-[160px] inline-flex items-center gap-1 group"
                              title={profile.displayName}
                            >
                              <span className="truncate">{profile.displayName}</span>
                              <ExternalLink className="h-3 w-3 shrink-0 text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity" />
                            </a>
                            {roleBadge && (
                              <span className={cn("rounded px-1.5 py-0.2 text-[10px] font-bold uppercase tracking-wider", roleBadge.className)}>
                                {roleBadge.label}
                              </span>
                            )}
                          </div>
                          <span className="block truncate text-xs text-slate-500 dark:text-slate-400 max-w-[210px]" title={accountEmail || profile.affiliation?.institutionalEmail || ""}>
                            {accountEmail || profile.affiliation?.institutionalEmail || "No email available"}
                          </span>
                        </div>
                      </div>
                    </td>

                    {/* 2. Position & Claim */}
                    <td className="px-4 py-3">
                      <p className="font-bold text-slate-900 dark:text-slate-100 truncate max-w-[170px]" title={claimText}>
                        {claimText}
                      </p>
                      <span className={cn(
                        "inline-flex items-center mt-0.5 rounded px-1.5 py-0.2 text-[10px] font-semibold uppercase tracking-wider",
                        request.type === "POSITION"
                          ? "bg-purple-50 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300"
                          : "bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300"
                      )}>
                        {request.type === "POSITION" ? "Position" : "Affiliation"}
                      </span>
                    </td>

                    {/* 3. Institution */}
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5 text-slate-900 dark:text-slate-100">
                        <Building2 className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        <span className="font-semibold truncate max-w-[170px]" title={instName}>
                          {instName}
                        </span>
                      </div>
                      {profile.affiliation?.department && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[170px]" title={profile.affiliation.department}>
                          {profile.affiliation.department}
                        </p>
                      )}
                    </td>

                    {/* 4. Method & Submitted */}
                    <td className="px-4 py-3">
                      <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate max-w-[160px]" title={evidenceMethod(request.verificationMethod ?? request.evidenceType)}>
                        {evidenceMethod(request.verificationMethod ?? request.evidenceType)}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                        {new Date(request.submittedAt).toLocaleDateString()} · {new Date(request.submittedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                      </p>
                    </td>

                    {/* 5. Status Pill & Pipeline Micro Stepper */}
                    <td className="px-4 py-3 whitespace-nowrap">
                      <VerificationStatusCell item={item} />
                    </td>

                    {/* 6. Unified Action Button */}
                    <td className="px-4 py-3 text-right">
                      <Button
                        size="sm"
                        variant={canReviewLecturerRequest(item) ? "default" : "outline"}
                        onClick={() => setSelectedId(request.id)}
                        className={cn(
                          "h-8 rounded-lg px-3 text-xs font-bold shadow-2xs gap-1.5 transition-all",
                          canReviewLecturerRequest(item)
                            ? "bg-primary text-primary-foreground hover:bg-primary/90 shadow-primary/20"
                            : "border-slate-200/90 text-slate-700 hover:bg-slate-50 hover:text-primary dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800",
                        )}
                        title={canReviewLecturerRequest(item) ? "Thẩm định và xét duyệt hồ sơ" : "Xem chi tiết hồ sơ và ma trận xác minh"}
                      >
                        {canReviewLecturerRequest(item) ? (
                          <>
                            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                            <span>{language === "vi" ? "Thẩm định" : t("Review")}</span>
                          </>
                        ) : (
                          <>
                            <Eye className="h-3.5 w-3.5 shrink-0 text-slate-400 group-hover:text-blue-600" />
                            <span>{language === "vi" ? "Chi tiết" : t("Details")}</span>
                          </>
                        )}
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Pagination Controls - Always Visible */}
      <div className="flex flex-col gap-3 rounded-xl border border-[hsl(var(--glass-border))] bg-[hsl(var(--content-bg))] p-3.5 shadow-2xs sm:flex-row sm:items-center sm:justify-between dark:border-white/10">
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
          <span>
            {t("Showing")}{" "}
            <strong className="font-bold text-slate-900 dark:text-white">
              {startItem}–{endItem}
            </strong>{" "}
            {t("of")}{" "}
            <strong className="font-bold text-slate-900 dark:text-white">{totalItems}</strong>{" "}
            {t("requests")}
          </span>
          <div className="hidden h-4 w-px bg-slate-200 sm:block dark:bg-slate-700" />
          <label className="flex items-center gap-1.5 font-medium text-slate-600 dark:text-slate-300">
            <span>{t("Per page")}:</span>
            <select
              aria-label="Items per page"
              className="h-8 rounded-lg border border-slate-200 bg-background px-2 text-xs font-semibold text-slate-800 shadow-2xs dark:border-slate-700 dark:text-slate-200"
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
            >
              {[5, 10, 20, 50].map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            variant="outline"
            size="sm"
            className="h-8 px-2.5 text-xs font-semibold"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            {t("Previous")}
          </Button>

          {Array.from({ length: totalPages }, (_, i) => i + 1)
            .filter((p) => p === 1 || p === totalPages || Math.abs(p - page) <= 1)
            .reduce<Array<number | string>>((acc, p, idx, arr) => {
              if (idx > 0 && typeof arr[idx - 1] === "number" && (p as number) - (arr[idx - 1] as number) > 1) {
                acc.push("...");
              }
              acc.push(p);
              return acc;
            }, [])
            .map((item, idx) =>
              item === "..." ? (
                <span key={`ellipsis-${idx}`} className="px-1 text-xs text-slate-400">
                  …
                </span>
              ) : (
                <button
                  key={`page-${item}`}
                  type="button"
                  onClick={() => setPage(item as number)}
                  className={cn(
                    "flex h-8 min-w-8 items-center justify-center rounded-lg px-2 text-xs font-bold transition-colors",
                    page === item
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800",
                  )}
                >
                  {item}
                </button>
              ),
            )}

          <Button
            variant="outline"
            size="sm"
            className="h-8 px-2.5 text-xs font-semibold"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            {t("Next")}
          </Button>
        </div>
      </div>

      {/* Unified Verification Dossier & Review Dialog */}
      <Dialog
        open={Boolean(selectedId)}
        onOpenChange={(open) => {
          if (!open) setSelectedId(null);
        }}
      >
        <DialogContent
          aria-describedby={undefined}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            (event.currentTarget as HTMLElement | null)?.focus?.();
          }}
          className="flex h-[94dvh] max-h-[94dvh] w-[96vw] max-w-[1520px] flex-col overflow-hidden overscroll-contain rounded-xl border border-border bg-background p-0 shadow-2xl focus:outline-none max-sm:h-[100dvh] max-sm:max-h-[100dvh] max-sm:w-screen max-sm:max-w-none max-sm:rounded-none"
          overlayClassName="bg-slate-950/50 backdrop-blur-[2px]"
        >
          <DialogTitle className="sr-only">{t("Academic Verification Dossier")}</DialogTitle>
          {detail.isLoading ? (
            <div className="flex h-full items-center justify-center p-8">
              <div className="h-48 w-full max-w-md animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-900" />
            </div>
          ) : detail.error || !detail.data ? (
            <div className="flex h-full flex-col items-center justify-center p-8 text-center">
              <p role="alert" className="text-sm font-semibold text-red-600">
                Could not load this request.
              </p>
              <Button size="sm" variant="outline" className="mt-4" onClick={() => setSelectedId(null)}>
                Close
              </Button>
            </div>
          ) : (
            <ReviewDetail
              key={detail.data.request.id}
              item={detail.data}
              onDone={() => setSelectedId(null)}
              onInspectRequest={(id) => setSelectedId(id)}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

{/* ========================================================================= */}
{/* FULL STATUS COMPREHENSIVE MODAL & WORKFLOW COMPONENTS                      */}
{/* ========================================================================= */}

function evidenceMethod(value: string) {
  return (
    ({
      INSTITUTIONAL_EMAIL: "Institutional email",
      INSTITUTIONAL_PROFILE: "Institutional profile",
      DOCUMENT: "Supporting document",
      ORCID: "ORCID",
      EXTERNAL_ACADEMIC_PROFILE: "Academic profile",
      OTHER: "Other evidence",
      OTHER_INSTITUTION_SOURCE: "Other — custom institutional evidence",
      OFFICIAL_FACULTY_PROFILE: "Official faculty/staff profile",
      OFFICIAL_STAFF_DIRECTORY: "Official staff directory",
      DEPARTMENT_DIRECTORY: "Department/faculty directory",
      EMPLOYMENT_DOCUMENT: "Employment confirmation",
      APPOINTMENT_DOCUMENT: "Appointment letter",
      STAFF_ID: "Staff/Lecturer ID card",
      MANUAL_INSTITUTIONAL_EVIDENCE: "Manual institutional evidence",
      INSTITUTIONAL_EMAIL_AND_PROFILE: "Institutional email and official profile",
      INSTITUTION_ISSUED_PROFILE: "Institution-issued faculty/staff profile",
      TRUSTED_INSTITUTION_SOURCE: "Trusted institution source",
      ADMIN_REVIEW: "Admin review",
    } as Record<string, string>)[value] ?? value.replaceAll("_", " ")
  );
}

function getRoleBadge(role?: string | null) {
  switch (role) {
    case "LECTURER":
      return { label: "Lecturer", className: "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300" };
    case "RESEARCHER":
      return { label: "Researcher", className: "bg-blue-500/15 text-blue-700 dark:text-blue-300" };
    case "STUDENT":
      return { label: "Student", className: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" };
    default:
      return null;
  }
}

function getStatusBadgeConfig(status: string = "NOT_SUBMITTED") {
  switch (status.toUpperCase()) {
    case "VERIFIED":
    case "VALID":
      return {
        variant: "default" as const,
        className: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30",
        label: "Verified",
        icon: CheckCircle2,
      };
    case "PENDING":
    case "UNCHECKED":
      return {
        variant: "outline" as const,
        className: "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30",
        label: "Pending",
        icon: Clock,
      };
    case "NEEDS_MORE_INFORMATION":
      return {
        variant: "outline" as const,
        className: "bg-purple-500/15 text-purple-700 dark:text-purple-400 border-purple-500/30",
        label: "Needs Info",
        icon: AlertCircle,
      };
    case "REJECTED":
    case "INVALID":
      return {
        variant: "destructive" as const,
        className: "bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/30",
        label: "Rejected",
        icon: XCircle,
      };
    case "SELF_DECLARED":
      return {
        variant: "outline" as const,
        className: "bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30",
        label: "Self Declared",
        icon: HelpCircle,
      };
    case "INCONCLUSIVE":
      return {
        variant: "outline" as const,
        className: "bg-slate-500/15 text-slate-700 dark:text-slate-400 border-slate-500/30",
        label: "Inconclusive",
        icon: HelpCircle,
      };
    case "EXPIRED":
    case "INVALIDATED":
      return {
        variant: "outline" as const,
        className: "bg-zinc-500/15 text-zinc-700 dark:text-zinc-400 border-zinc-500/30",
        label: status.replaceAll("_", " "),
        icon: AlertCircle,
      };
    case "NOT_SUBMITTED":
    case "UNVERIFIED":
    default:
      return {
        variant: "outline" as const,
        className: "bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700",
        label: "Not Submitted",
        icon: ShieldAlert,
      };
  }
}
