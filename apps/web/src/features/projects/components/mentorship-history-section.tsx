import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  mentorRoleLabelKeys,
  type AcademicPageMeta,
  type MentorRelationship,
  type MentorshipHistoryCategory,
  type MentorshipRequest,
  type MentorshipRequestStatus,
} from "@trend/shared-types";
import { ArrowRight, History, Search, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { academicSupportApi } from "../api/academic-support.api";
import { MentorshipInvitationViewer } from "./mentorship-invitation-viewer";

const HISTORY_CATEGORIES: readonly MentorshipHistoryCategory[] = ["all", "requests", "relationships"];
const HISTORY_OUTCOMES: readonly MentorshipRequestStatus[] = [
  "ACCEPTED",
  "DECLINED",
  "CANCELLED",
  "EXPIRED",
  "CLOSED_CAPACITY_REACHED",
  "SUPERSEDED",
];

function formatDateShort(iso: string | undefined, language: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(language === "vi" ? "vi-VN" : "en-GB", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function outcomeBadgeTone(status: MentorshipRequestStatus): string {
  if (status === "ACCEPTED") {
    return "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
  }
  if (status === "DECLINED") {
    return "border-rose-500/25 bg-rose-500/10 text-rose-700 dark:text-rose-300";
  }
  return "border-border bg-muted/60 text-muted-foreground";
}

function outcomeLabel(status: MentorshipRequestStatus, isVi: boolean, t: (k: string) => string): string {
  switch (status) {
    case "ACCEPTED":
      return isVi ? "Đã chấp thuận" : "Accepted";
    case "DECLINED":
      return isVi ? "Đã từ chối" : "Declined";
    case "CANCELLED":
    case "CANCELED_BY_PROJECT":
      return isVi ? "Đã thu hồi" : "Withdrawn";
    case "EXPIRED":
      return isVi ? "Hết hạn" : "Expired";
    case "CLOSED_CAPACITY_REACHED":
      return isVi ? "Đã đóng do không còn vị trí" : "Closed — position unavailable";
    case "SUPERSEDED":
      return isVi ? "Đã thay thế phiên bản" : "Superseded";
    default:
      return t(status);
  }
}

function directionLabel(direction: "PROJECT_TO_LECTURER" | "LECTURER_TO_PROJECT", isVi: boolean): string {
  return direction === "LECTURER_TO_PROJECT"
    ? (isVi ? "Đề nghị từ giảng viên" : "Lecturer proposal")
    : (isVi ? "Lời mời từ nhóm" : "Team invitation");
}

function roleLabel(role: string | undefined, isVi: boolean, t: (k: string) => string): string {
  if (role === "PRIMARY") return isVi ? "Cố vấn chính" : "Primary mentor";
  if (role === "SECONDARY") return isVi ? "Cố vấn phụ" : "Secondary mentor";
  if (!role || role === "UNASSIGNED") return isVi ? "Cố vấn chưa phân vai" : "Unassigned mentor";
  return t(mentorRoleLabelKeys[role as keyof typeof mentorRoleLabelKeys] ?? role);
}

function relationshipSummaryLine(
  req: MentorshipRequest,
  isVi: boolean,
  language: string,
  t: (k: string) => string,
): { text: string; tone: "active" | "warn" | "ended" | "neutral" } | null {
  if (req.status !== "ACCEPTED") return null;
  const rel = req.currentRelationship;
  if (!rel) {
    return {
      text: isVi ? "Quan hệ hiện tại: Chưa xác định được trạng thái" : "Current relationship: Status unavailable",
      tone: "neutral",
    };
  }
  const roleChanged = Boolean(rel.mentorRole && req.mentorRole && rel.mentorRole !== req.mentorRole);
  const currentRoleSuffix = roleChanged
    ? (isVi ? ` · Vai trò hiện tại: ${roleLabel(rel.mentorRole, true, t)}` : ` · Current role: ${roleLabel(rel.mentorRole, false, t)}`)
    : "";

  if (rel.status === "ENDED") {
    const endDate = formatDateShort(rel.endedAt, language);
    return {
      text: isVi
        ? `Quan hệ hiện tại: Đã kết thúc${endDate ? ` (${endDate})` : ""}${currentRoleSuffix}`
        : `Current relationship: Ended${endDate ? ` (${endDate})` : ""}${currentRoleSuffix}`,
      tone: "ended",
    };
  }
  if (!rel.accessEffective) {
    const accessNote = rel.accessRevokedAt
      ? (isVi ? "Quyền truy cập đã bị thu hồi" : "Access revoked")
      : rel.accessExpiresAt && new Date(rel.accessExpiresAt) <= new Date()
        ? (isVi ? "Quyền truy cập đã hết hạn" : "Access expired")
        : (isVi ? "Quyền truy cập tạm giới hạn" : "Access restricted");
    return {
      text: isVi
        ? `Quan hệ hiện tại: Đang hướng dẫn · ${accessNote}${currentRoleSuffix}`
        : `Current relationship: Active · ${accessNote}${currentRoleSuffix}`,
      tone: "warn",
    };
  }
  return {
    text: isVi
      ? `Quan hệ hiện tại: Đang hướng dẫn${currentRoleSuffix}`
      : `Current relationship: Active${currentRoleSuffix}`,
    tone: "active",
  };
}

function HistoryPager({ meta, onPage }: { meta?: AcademicPageMeta; onPage: (page: number) => void }) {
  const { t, language } = useI18n();
  const isVi = language === "vi";
  if (!meta || meta.totalPages < 2) return null;
  const from = (meta.page - 1) * meta.pageSize + 1;
  const to = Math.min(meta.total, meta.page * meta.pageSize);
  return (
    <nav aria-label={t("Pagination")} className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-3 text-xs text-muted-foreground">
      <span>
        {isVi
          ? `Hiển thị ${from}–${to} trên tổng số ${meta.total} hồ sơ`
          : `Showing ${from}–${to} of ${meta.total} records`}
      </span>
      <div className="flex items-center gap-2">
        <Button size="sm" variant="outline" className="h-8 px-2.5 text-xs" disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)}>
          {t("Previous")}
        </Button>
        <span className="tabular-nums font-medium text-foreground">
          {meta.page} / {meta.totalPages}
        </span>
        <Button size="sm" variant="outline" className="h-8 px-2.5 text-xs" disabled={meta.page >= meta.totalPages} onClick={() => onPage(meta.page + 1)}>
          {t("Next")}
        </Button>
      </div>
    </nav>
  );
}

export function MentorshipHistorySection({ lecturer }: { lecturer: boolean }) {
  const { t, language } = useI18n();
  const isVi = language === "vi";
  const userId = useAuthStore(s => s.user?.id);
  const [params, setParams] = useSearchParams();

  // Synchronize filter state with URL parameters so returning from detail preserves filters & page
  const rawCat = params.get("hCat");
  const category: MentorshipHistoryCategory =
    rawCat && (HISTORY_CATEGORIES as readonly string[]).includes(rawCat)
      ? (rawCat as MentorshipHistoryCategory)
      : "all";
  const rawOutcome = params.get("hOutcome");
  const outcome: MentorshipRequestStatus | "" =
    rawOutcome && (HISTORY_OUTCOMES as readonly string[]).includes(rawOutcome)
      ? (rawOutcome as MentorshipRequestStatus)
      : "";
  const rawDir = params.get("hDir");
  const direction: "PROJECT_TO_LECTURER" | "LECTURER_TO_PROJECT" | "" =
    rawDir === "PROJECT_TO_LECTURER" || rawDir === "LECTURER_TO_PROJECT" ? rawDir : "";
  const rawPage = Number(params.get("hPage"));
  const page = Number.isInteger(rawPage) && rawPage > 0 && rawPage <= 10000 ? rawPage : 1;
  const urlQ = (params.get("hQ") ?? "").slice(0, 160);

  const [searchInput, setSearchInput] = useState(urlQ);
  const debouncedQ = useDebouncedValue(searchInput.trim(), 300);
  const [selectedRecord, setSelectedRecord] = useState<{ projectId: string; requestId: string }>();

  const updateParams = (patch: {
    hCat?: MentorshipHistoryCategory;
    hOutcome?: MentorshipRequestStatus | "";
    hDir?: "PROJECT_TO_LECTURER" | "LECTURER_TO_PROJECT" | "";
    hQ?: string;
    hPage?: number;
  }) => {
    setParams(
      current => {
        const next = new URLSearchParams(current);
        if (patch.hCat !== undefined) {
          if (patch.hCat === "all") next.delete("hCat");
          else next.set("hCat", patch.hCat);
        }
        if (patch.hOutcome !== undefined) {
          if (!patch.hOutcome) next.delete("hOutcome");
          else next.set("hOutcome", patch.hOutcome);
        }
        if (patch.hDir !== undefined) {
          if (!patch.hDir) next.delete("hDir");
          else next.set("hDir", patch.hDir);
        }
        if (patch.hQ !== undefined) {
          if (!patch.hQ) next.delete("hQ");
          else next.set("hQ", patch.hQ.slice(0, 160));
        }
        if (patch.hPage !== undefined) {
          if (patch.hPage <= 1) next.delete("hPage");
          else next.set("hPage", String(patch.hPage));
        }
        return next;
      },
      { replace: true },
    );
  };

  const queryParams = useMemo(
    () => ({
      view: "history" as const,
      page,
      pageSize: 10,
      historyCategory: category,
      ...(outcome && category !== "relationships" ? { historyOutcome: outcome } : {}),
      ...(direction ? { historyDirection: direction } : {}),
      ...(debouncedQ ? { q: debouncedQ } : {}),
    }),
    [page, category, outcome, direction, debouncedQ],
  );

  const query = useQuery({
    queryKey: ["academic-support", userId, "mine", "history", queryParams],
    queryFn: () => academicSupportApi.mine(queryParams),
    enabled: Boolean(userId),
    staleTime: 20_000,
    placeholderData: keepPreviousData,
  });

  const hasFilters = Boolean(searchInput.trim() || outcome || direction || category !== "all");
  const clearFilters = () => {
    setSearchInput("");
    updateParams({ hCat: "all", hOutcome: "", hDir: "", hQ: "", hPage: 1 });
  };

  const data = query.isError ? undefined : query.data;
  const counts = data?.historyCounts;
  const activeMeta = category === "relationships" ? data?.relationshipMeta : data?.requestMeta;
  const requestRows: MentorshipRequest[] = category === "relationships" ? [] : (data?.requests ?? []);
  const relationshipRows: MentorRelationship[] = category === "relationships" ? (data?.relationships ?? []) : [];
  const totalShown = category === "relationships" ? relationshipRows.length : requestRows.length;

  return (
    <section className="space-y-4" aria-label={isVi ? "Lịch sử hướng dẫn" : "Mentoring History"}>
      <div className="academic-section-heading">
        <div>
          <h2>{isVi ? "Lịch sử hướng dẫn" : "Mentoring History"}</h2>
          <p>
            {isVi
              ? "Theo dõi kết quả lời mời, đề nghị và các quan hệ hướng dẫn đã được ghi nhận."
              : "Track recorded invitation outcomes, proposals, and mentoring relationships."}
          </p>
        </div>
      </div>

      {/* Category tabs & filters */}
      <div className="space-y-3 rounded-xl border border-border/80 bg-card/70 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label={isVi ? "Phân loại hồ sơ lịch sử" : "History categories"}>
            {([
              { id: "all" as const, vi: "Tất cả", en: "All", count: counts?.all },
              { id: "requests" as const, vi: "Lời mời & đề nghị", en: "Invitations & proposals", count: counts?.requests },
              { id: "relationships" as const, vi: "Quan hệ đã kết thúc", en: "Ended relationships", count: counts?.relationships },
            ]).map(tab => {
              const active = category === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => updateParams({ hCat: tab.id, hOutcome: tab.id === "relationships" ? "" : outcome, hPage: 1 })}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? "border-primary/40 bg-primary/10 text-primary"
                      : "border-border/70 bg-background text-muted-foreground hover:bg-muted/50 hover:text-foreground"
                  }`}
                >
                  <span>{isVi ? tab.vi : tab.en}</span>
                  {tab.count !== undefined ? (
                    <span className={`rounded-full px-1.5 py-0.5 text-[10.5px] tabular-nums ${active ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground"}`}>
                      {tab.count}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          {hasFilters ? (
            <Button type="button" size="sm" variant="ghost" className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground" onClick={clearFilters}>
              <X size={13} aria-hidden="true" />
              <span>{isVi ? "Xóa bộ lọc" : "Clear filters"}</span>
            </Button>
          ) : null}
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
          <div className={category !== "relationships" ? "relative sm:col-span-6" : "relative sm:col-span-9"}>
            <Search size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              type="search"
              maxLength={160}
              className="h-9 pl-8 pr-8 text-xs sm:text-sm"
              aria-label={isVi ? "Tìm kiếm trong lịch sử hướng dẫn" : "Search mentoring history"}
              placeholder={isVi ? "Tìm theo tên dự án, chủ đề hoặc người tham gia…" : "Search by project, topic, or participant…"}
              value={searchInput}
              onChange={e => {
                const val = e.target.value;
                setSearchInput(val);
                updateParams({ hQ: val.trim(), hPage: 1 });
              }}
            />
            {searchInput ? (
              <button
                type="button"
                aria-label={t("Clear search")}
                onClick={() => {
                  setSearchInput("");
                  updateParams({ hQ: "", hPage: 1 });
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
              >
                <X size={14} aria-hidden="true" />
              </button>
            ) : null}
          </div>

          {category !== "relationships" ? (
            <div className="sm:col-span-3">
              <select
                aria-label={isVi ? "Lọc theo kết quả lời mời" : "Filter by invitation outcome"}
                value={outcome}
                onChange={e => updateParams({ hOutcome: e.target.value as MentorshipRequestStatus | "", hPage: 1 })}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs font-medium text-foreground"
              >
                <option value="">{isVi ? "Tất cả kết quả" : "All outcomes"}</option>
                <option value="ACCEPTED">{isVi ? "Đã chấp thuận" : "Accepted"}</option>
                <option value="DECLINED">{isVi ? "Đã từ chối" : "Declined"}</option>
                <option value="CANCELLED">{isVi ? "Đã thu hồi" : "Withdrawn"}</option>
                <option value="EXPIRED">{isVi ? "Hết hạn" : "Expired"}</option>
                <option value="CLOSED_CAPACITY_REACHED">{isVi ? "Đã đóng vị trí" : "Position closed"}</option>
                <option value="SUPERSEDED">{isVi ? "Đã thay thế phiên bản" : "Superseded"}</option>
              </select>
            </div>
          ) : null}

          <div className="sm:col-span-3">
            <select
              aria-label={isVi ? "Lọc theo chiều kết nối" : "Filter by direction"}
              value={direction}
              onChange={e => updateParams({ hDir: e.target.value as "PROJECT_TO_LECTURER" | "LECTURER_TO_PROJECT" | "", hPage: 1 })}
              className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs font-medium text-foreground"
            >
              <option value="">{isVi ? "Tất cả hình thức" : "All directions"}</option>
              <option value="PROJECT_TO_LECTURER">{isVi ? "Lời mời từ nhóm" : "Team invitation"}</option>
              <option value="LECTURER_TO_PROJECT">{isVi ? "Đề nghị từ giảng viên" : "Lecturer proposal"}</option>
            </select>
          </div>
        </div>
      </div>

      {/* Results status line */}
      {!query.isLoading && !query.isError && activeMeta && activeMeta.total > 0 ? (
        <div className="flex items-center justify-between text-xs text-muted-foreground" role="status" aria-live="polite">
          <span>
            {isVi
              ? `${activeMeta.total} hồ sơ được ghi nhận`
              : `${activeMeta.total} recorded ${activeMeta.total === 1 ? "item" : "items"}`}
          </span>
          {query.isFetching ? <span>{isVi ? "Đang cập nhật…" : "Updating…"}</span> : null}
        </div>
      ) : null}

      {/* Content states */}
      {query.isLoading ? (
        <div role="status" aria-label={t("Loading…")} className="space-y-2.5">
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
        </div>
      ) : query.isError ? (
        <div role="alert" className="academic-empty-card">
          <p className="text-sm font-medium text-foreground">{t("Unable to load mentorship requests.")}</p>
          <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
            {t("Try again")}
          </Button>
        </div>
      ) : totalShown === 0 ? (
        <div className="academic-empty-card" role="status">
          <span className="academic-empty-icon" aria-hidden="true">
            <History size={22} />
          </span>
          <h3 className="text-sm font-semibold text-foreground">
            {hasFilters
              ? (isVi ? "Không có hồ sơ phù hợp với bộ lọc" : "No matching history records")
              : category === "relationships"
                ? (isVi ? "Chưa có quan hệ hướng dẫn nào kết thúc" : "No ended mentoring relationships yet")
                : (isVi ? "Chưa có lịch sử hướng dẫn" : "No mentorship history yet")}
          </h3>
          <p className="max-w-md text-xs leading-5 text-muted-foreground">
            {hasFilters
              ? (isVi ? "Thử thay đổi từ khóa hoặc xóa bộ lọc để xem toàn bộ lịch sử đã ghi nhận." : "Try adjusting your search or clearing filters to view all recorded history.")
              : (isVi ? "Các lời mời đã xử lý và quan hệ hướng dẫn đã kết thúc sẽ được lưu trữ tại đây." : "Completed invitations and ended mentoring relationships will appear here.")}
          </p>
          {hasFilters ? (
            <Button variant="outline" size="sm" onClick={clearFilters}>
              {isVi ? "Xóa bộ lọc" : "Clear filters"}
            </Button>
          ) : null}
        </div>
      ) : category === "relationships" ? (
        <ul className="divide-y divide-border/80 overflow-hidden rounded-xl border border-border/80 bg-card" aria-busy={query.isFetching}>
          {relationshipRows.map(rel => {
            const startDate = formatDateShort(rel.startedAt, language);
            const endDate = formatDateShort(rel.endedAt, language);
            const title = rel.project?.title ?? t("Research project");
            const participant = lecturer
              ? (rel.project?.teamMemberCount ? (isVi ? `Nhóm ${rel.project.teamMemberCount} thành viên` : `Team of ${rel.project.teamMemberCount}`) : undefined)
              : rel.mentorUser.fullName;

            return (
              <li key={`rel-${rel.id}`} className="flex flex-col gap-3 px-4 py-3.5 transition-colors hover:bg-muted/20 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="break-words text-sm font-semibold leading-snug text-foreground sm:text-[15px]">
                      {title}
                    </h3>
                    <Badge variant="outline" className="h-5 border-border bg-muted/60 px-2 text-[11px] font-medium text-muted-foreground">
                      {isVi ? "Quan hệ đã kết thúc" : "Ended relationship"}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {[
                      participant,
                      roleLabel(rel.mentorRole, isVi, t),
                      startDate && endDate
                        ? (isVi ? `Từ ${startDate} đến ${endDate}` : `${startDate} – ${endDate}`)
                        : endDate
                          ? (isVi ? `Kết thúc ${endDate}` : `Ended ${endDate}`)
                          : undefined,
                    ].filter(Boolean).join(" · ")}
                  </p>
                  {rel.endReason ? (
                    <p className="line-clamp-1 text-xs text-muted-foreground/90">
                      {isVi ? "Lý do: " : "Reason: "}{rel.endReason}
                    </p>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 gap-1.5 text-xs"
                    onClick={() => setSelectedRecord({ projectId: rel.projectId, requestId: rel.sourceRequestId })}
                  >
                    <span>{isVi ? "Xem hồ sơ" : "View record"}</span>
                    <ArrowRight size={13} aria-hidden="true" />
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <ul className="divide-y divide-border/80 overflow-hidden rounded-xl border border-border/80 bg-card" aria-busy={query.isFetching}>
          {requestRows.map(req => {
            const isMentorSide = req.mentorUser._id === userId;
            const title = req.project?.title ?? t("Research project");
            const teamSize = req.dossier?.team.teamMemberCount ?? req.project?.teamMemberCount;
            const participantLine = isMentorSide
              ? [
                  req.requestedBy.fullName,
                  teamSize ? (isVi ? `Nhóm ${teamSize} thành viên` : `Team of ${teamSize}`) : undefined,
                ].filter(Boolean).join(" · ")
              : [
                  req.mentorUser.fullName,
                  req.mentorUser.institutionName,
                ].filter(Boolean).join(" · ");
            const relevantDate = formatDateShort(req.respondedAt ?? req.createdAt, language);
            const relSummary = relationshipSummaryLine(req, isVi, language, t);

            return (
              <li key={`req-${req.id}`} className="flex flex-col gap-3 px-4 py-3.5 transition-colors hover:bg-muted/20 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="break-words text-sm font-semibold leading-snug text-foreground sm:text-[15px]">
                      {title}
                    </h3>
                    <Badge variant="outline" className={`h-5 px-2 text-[11px] font-medium ${outcomeBadgeTone(req.status)}`}>
                      {outcomeLabel(req.status, isVi, t)}
                    </Badge>
                  </div>

                  {participantLine ? (
                    <p className="text-xs text-foreground/85 [overflow-wrap:anywhere]">{participantLine}</p>
                  ) : null}

                  <p className="text-xs text-muted-foreground">
                    {[
                      directionLabel(req.direction, isVi),
                      roleLabel(req.mentorRole, isVi, t),
                      relevantDate,
                    ].filter(Boolean).join(" · ")}
                  </p>

                  {relSummary ? (
                    <p
                      className={`text-xs font-medium ${
                        relSummary.tone === "active"
                          ? "text-emerald-700 dark:text-emerald-400"
                          : relSummary.tone === "warn"
                            ? "text-amber-700 dark:text-amber-300"
                            : "text-muted-foreground"
                      }`}
                    >
                      {relSummary.text}
                    </p>
                  ) : null}
                </div>

                <div className="flex shrink-0 items-center">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 gap-1.5 text-xs"
                    onClick={() => setSelectedRecord({ projectId: req.projectId, requestId: req.id })}
                  >
                    <span>{isVi ? "Xem hồ sơ" : "View record"}</span>
                    <ArrowRight size={13} aria-hidden="true" />
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <HistoryPager meta={activeMeta} onPage={nextPage => updateParams({ hPage: nextPage })} />

      {selectedRecord ? (
        <MentorshipInvitationViewer
          projectId={selectedRecord.projectId}
          requestId={selectedRecord.requestId}
          defaultMode="history"
          onClose={() => setSelectedRecord(undefined)}
        />
      ) : null}
    </section>
  );
}
