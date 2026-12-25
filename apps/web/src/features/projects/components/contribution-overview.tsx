import { useMemo, useState } from "react";
import { creditRoleMetadata, creditRoles, inferContributionCategoryFromRoles, type ContributionCategoryKey, type CreditRole } from "@trend/shared-types";
import { ArrowUpRight, FileText, Plus, ShieldCheck } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/ui/user-avatar";
import { useI18n } from "@/i18n";
import { contributionsApi } from "../api/contributions.api";
import { useWorkspaceResource } from "../hooks/use-workspace";
import { projectSectionHref, WorkspaceError, WorkspaceLoading } from "./workspace-common";

type OverviewViewMode = "cards" | "matrix";

const ROLE_CATEGORY_TONE: Record<ContributionCategoryKey, string> = {
  CONCEPTUALIZATION_METHODOLOGY:
    "border-y-blue-500/15 border-r-blue-500/15 border-l-2 border-l-blue-500 bg-blue-500/[0.08] text-blue-900 hover:bg-blue-500/[0.14] dark:text-blue-200",
  LITERATURE_DATA:
    "border-y-teal-500/15 border-r-teal-500/15 border-l-2 border-l-teal-500 bg-teal-500/[0.08] text-teal-900 hover:bg-teal-500/[0.14] dark:text-teal-200",
  EXECUTION_VALIDATION:
    "border-y-amber-500/20 border-r-amber-500/20 border-l-2 border-l-amber-500 bg-amber-500/[0.09] text-amber-950 hover:bg-amber-500/[0.15] dark:text-amber-200",
  WRITING_REVISION:
    "border-y-sky-500/15 border-r-sky-500/15 border-l-2 border-l-sky-500 bg-sky-500/[0.08] text-sky-900 hover:bg-sky-500/[0.14] dark:text-sky-200",
};

const PENDING_ROLE_TONE =
  "border-dashed border-border bg-muted/35 text-muted-foreground hover:border-amber-500/45 hover:bg-amber-500/[0.06] hover:text-foreground";

function roleChipTone(role: CreditRole, confirmed: boolean): string {
  if (!confirmed) return PENDING_ROLE_TONE;
  return ROLE_CATEGORY_TONE[inferContributionCategoryFromRoles([role])];
}

export function ContributionOverviewPanel({
  projectId,
  readOnly = false,
  onOpenWork,
  onCreateContribution,
}: {
  projectId: string;
  readOnly?: boolean;
  onOpenWork?: () => void;
  onCreateContribution?: () => void;
}) {
  const { t, language } = useI18n();
  const isVi = language === "vi";
  const [viewMode, setViewMode] = useState<OverviewViewMode>("cards");
  const [showAll14Roles, setShowAll14Roles] = useState(false);

  const query = useWorkspaceResource(projectId, "contribution-overview", () => contributionsApi.overview(projectId));
  const people = useMemo(() => query.data?.people ?? [], [query.data]);
  const manuscriptAuthorships = useMemo(() => query.data?.manuscriptAuthorships ?? [], [query.data]);

  const stats = useMemo(() => {
    const distinctRoles = new Set<CreditRole>();
    let totalRoleEntries = 0;
    let confirmedRoleEntries = 0;
    for (const person of people) {
      const confirmedSet = new Set(person.independentlyAcknowledgedRoles);
      for (const role of person.declaredRoles) {
        distinctRoles.add(role);
        totalRoleEntries++;
        if (confirmedSet.has(role)) confirmedRoleEntries++;
      }
    }
    return {
      distinctRoles,
      totalRoleEntries,
      confirmedRoleEntries,
    };
  }, [people]);

  const matrixRoles = useMemo(() => {
    if (showAll14Roles) return [...creditRoles];
    return creditRoles.filter(role => stats.distinctRoles.has(role));
  }, [showAll14Roles, stats.distinctRoles]);

  if (query.isLoading) return <WorkspaceLoading />;
  if (query.isError) return <WorkspaceError error={query.error} retry={() => void query.refetch()} />;

  return (
    <section className="space-y-3.5" aria-label={t("Credit recognition")}>
      {/* Flat Header */}
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <h3 className="text-[15px] font-semibold tracking-tight text-foreground">
            {t("Research contribution overview")}
          </h3>
          <p className="text-xs text-muted-foreground tabular-nums">
            {people.length > 0
              ? isVi
                ? `${people.length} người đóng góp · ${stats.distinctRoles.size}/${creditRoles.length} vai trò CRediT · ${stats.confirmedRoleEntries}/${stats.totalRoleEntries} đã xác nhận độc lập`
                : `${people.length} contributors · ${stats.distinctRoles.size}/${creditRoles.length} CRediT roles · ${stats.confirmedRoleEntries}/${stats.totalRoleEntries} independently confirmed`
              : isVi
                ? "Tổng hợp vai trò CRediT từ các bản khai đã gửi — không tự tính từ nhật ký hệ thống."
                : "CRediT roles from submitted declarations — never auto-inferred from activity logs."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {people.length > 0 && (
            <div
              role="group"
              aria-label={isVi ? "Chế độ hiển thị CRediT" : "CRediT view mode"}
              className="inline-flex items-center gap-0.5 rounded-lg border border-border bg-[var(--pw-sidebar,hsl(var(--muted)/0.55))] p-0.5"
            >
              <button
                type="button"
                aria-pressed={viewMode === "cards"}
                onClick={() => setViewMode("cards")}
                className={`h-7 rounded-md px-2.5 text-xs font-medium transition-colors ${
                  viewMode === "cards"
                    ? "bg-background text-foreground shadow-2xs ring-1 ring-border/70"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {isVi ? "Theo người" : "By person"}
              </button>
              <button
                type="button"
                aria-pressed={viewMode === "matrix"}
                onClick={() => setViewMode("matrix")}
                className={`h-7 rounded-md px-2.5 text-xs font-medium transition-colors ${
                  viewMode === "matrix"
                    ? "bg-background text-foreground shadow-2xs ring-1 ring-border/70"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {isVi ? "Ma trận" : "Matrix"}
              </button>
            </div>
          )}

          {!readOnly && onCreateContribution && (
            <Button type="button" size="sm" variant="outline" className="h-8 gap-1.5 text-xs bg-background" onClick={onCreateContribution}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              {isVi ? "Khai báo vai trò" : "Declare role"}
            </Button>
          )}
        </div>
      </header>

      {!people.length ? (
        <div className="rounded-lg border border-dashed border-border px-5 py-8 text-center space-y-2">
          <p className="text-sm font-medium text-foreground">{t("No declared research roles yet.")}</p>
          <p className="mx-auto max-w-lg text-xs leading-relaxed text-muted-foreground">{t("contributionFlow.noRolesHint")}</p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
            {!readOnly && onCreateContribution && (
              <Button type="button" size="sm" className="h-8 gap-1.5 text-xs" onClick={onCreateContribution}>
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                {t("contributionFlow.create")}
              </Button>
            )}
            {onOpenWork && (
              <Button type="button" size="sm" variant="outline" className="h-8 text-xs" onClick={onOpenWork}>
                {isVi ? "Xem nhật ký ở tab Đóng góp" : "View activity in Contributions"}
              </Button>
            )}
          </div>
        </div>
      ) : (
        <>
          {viewMode === "cards" ? (
            /* Clean 2-Column Contributor Cards — zero checkmark icons, zero progress bars */
            <ul className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
              {people.map(person => {
                const confirmedSet = new Set(person.independentlyAcknowledgedRoles);
                const confirmedRoles = person.declaredRoles.filter(role => confirmedSet.has(role));
                const pendingRoles = person.declaredRoles.filter(role => !confirmedSet.has(role));
                const totalRoles = person.declaredRoles.length;
                const allConfirmed = totalRoles > 0 && pendingRoles.length === 0;

                return (
                  <li
                    key={person.userId}
                    className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4 transition-colors hover:border-[var(--pw-border-strong,hsl(var(--border)))]"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <UserAvatar
                          src={person.avatarUrl}
                          name={person.name}
                          className="h-8 w-8 rounded-full border-primary/15 bg-primary/[0.08] text-xs text-primary"
                        />
                        <div className="min-w-0">
                          <h4 className="truncate text-sm font-semibold text-foreground" title={person.name}>
                            {person.name}
                          </h4>
                          <p className="text-[11.5px] text-muted-foreground tabular-nums">
                            {totalRoles === 0
                              ? (isVi ? "Chưa gắn vai trò CRediT" : "No CRediT roles yet")
                              : isVi
                                ? `${totalRoles} vai trò CRediT`
                                : `${totalRoles} CRediT roles`}
                          </p>
                        </div>
                      </div>

                      {totalRoles > 0 && (
                        <span className="inline-flex shrink-0 items-center gap-1.5 text-xs tabular-nums text-muted-foreground whitespace-nowrap">
                          <span
                            aria-hidden="true"
                            className={`h-1.5 w-1.5 rounded-full ${allConfirmed ? "bg-emerald-500" : "bg-amber-500"}`}
                          />
                          <span className={allConfirmed ? "text-foreground/85" : "text-amber-800 dark:text-amber-300"}>
                            {isVi ? `${confirmedRoles.length}/${totalRoles} xác nhận` : `${confirmedRoles.length}/${totalRoles} confirmed`}
                          </span>
                        </span>
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-2.5">
                      {totalRoles === 0 ? (
                        <p className="rounded-md border border-dashed border-border bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
                          {isVi
                            ? "Đã có bản khai đóng góp nhưng chưa gắn vai trò CRediT."
                            : "Has submitted declarations without CRediT roles yet."}
                        </p>
                      ) : (
                        <>
                          {confirmedRoles.length > 0 && (
                            <ul className="flex flex-wrap gap-1.5">
                              {confirmedRoles.map(role => {
                                const metadata = creditRoleMetadata[role];
                                const label = isVi ? metadata.nameVi : metadata.name;
                                const statusLabel = t("contributionFlow.independent");
                                return (
                                  <li key={role}>
                                    <Link
                                      to={projectSectionHref(projectId, "contributions", {
                                        contributionTab: "declarations",
                                        memberId: person.userId,
                                        creditRole: role,
                                      })}
                                      title={`${label} (${metadata.name}) — ${statusLabel}`}
                                      aria-label={`${t("contributionFlow.roleWork", { role: label })} (${statusLabel})`}
                                      className={`inline-flex items-center rounded-[4px] border px-2.5 py-1 text-xs font-medium transition-colors ${roleChipTone(role, true)}`}
                                    >
                                      {label}
                                    </Link>
                                  </li>
                                );
                              })}
                            </ul>
                          )}

                          {pendingRoles.length > 0 && (
                            <div className="space-y-1.5">
                              <span className="block text-[11px] font-medium text-muted-foreground">
                                {isVi ? "Chờ xác nhận độc lập" : "Awaiting confirmation"}
                              </span>
                              <ul className="flex flex-wrap gap-1.5">
                                {pendingRoles.map(role => {
                                  const metadata = creditRoleMetadata[role];
                                  const label = isVi ? metadata.nameVi : metadata.name;
                                  const statusLabel = t("contributionFlow.declared");
                                  return (
                                    <li key={role}>
                                      <Link
                                        to={projectSectionHref(projectId, "contributions", {
                                          contributionTab: "declarations",
                                          memberId: person.userId,
                                          creditRole: role,
                                        })}
                                        title={`${label} (${metadata.name}) — ${statusLabel}`}
                                        aria-label={`${t("contributionFlow.roleWork", { role: label })} (${statusLabel})`}
                                        className={`inline-flex items-center rounded-[4px] border px-2.5 py-1 text-xs font-medium transition-colors ${roleChipTone(role, false)}`}
                                      >
                                        {label}
                                      </Link>
                                    </li>
                                  );
                                })}
                              </ul>
                            </div>
                          )}
                        </>
                      )}
                    </div>

                    <div className="mt-auto flex items-center justify-end border-t border-border/60 pt-2.5">
                      <Link
                        to={projectSectionHref(projectId, "contributions", {
                          contributionTab: "declarations",
                          memberId: person.userId,
                        })}
                        className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-primary"
                      >
                        <span>{isVi ? "Xem bản khai" : "View declarations"}</span>
                        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            /* Minimalist Swiss Dot Matrix — solid dot = confirmed, hollow ring = pending */
            <div className="border-y border-border">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[600px] border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-border/80 text-[11px] text-muted-foreground">
                      <th className="sticky left-0 z-10 bg-[hsl(var(--content-bg))] py-2.5 pr-4 text-left font-medium w-[240px]">
                        {isVi ? "Vai trò CRediT" : "CRediT role"}
                      </th>
                      {people.map(person => (
                        <th key={person.userId} className="px-3 py-2.5 text-center font-medium text-foreground min-w-[130px]">
                          <Link
                            to={projectSectionHref(projectId, "contributions", { contributionTab: "declarations", memberId: person.userId })}
                            className="inline-block max-w-[190px] truncate hover:text-primary hover:underline"
                            title={person.name}
                          >
                            {person.name}
                          </Link>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {matrixRoles.map(role => {
                      const metadata = creditRoleMetadata[role];
                      return (
                        <tr key={role} className="transition-colors hover:bg-muted/30">
                          <td className="sticky left-0 z-10 bg-[hsl(var(--content-bg))] py-2.5 pr-4 align-middle">
                            <span className="font-medium text-foreground">
                              {isVi ? metadata.nameVi : metadata.name}
                            </span>
                            {isVi && (
                              <span className="ml-1.5 text-[11px] text-muted-foreground">{metadata.name}</span>
                            )}
                          </td>
                          {people.map(person => {
                            const hasRole = person.declaredRoles.includes(role);
                            const confirmed = person.independentlyAcknowledgedRoles.includes(role);
                            const label = isVi ? metadata.nameVi : metadata.name;
                            const statusLabel = t(confirmed ? "contributionFlow.independent" : "contributionFlow.declared");
                            return (
                              <td key={person.userId} className="px-3 py-2.5 text-center align-middle">
                                {hasRole ? (
                                  <Link
                                    to={projectSectionHref(projectId, "contributions", { contributionTab: "declarations", memberId: person.userId, creditRole: role })}
                                    title={`${person.name} · ${label} — ${statusLabel}`}
                                    aria-label={`${person.name}: ${t("contributionFlow.roleWork", { role: label })} (${statusLabel})`}
                                    className="inline-flex h-6 w-6 items-center justify-center rounded-md transition-colors hover:bg-muted"
                                  >
                                    <span
                                      aria-hidden="true"
                                      className={
                                        confirmed
                                          ? "h-2.5 w-2.5 rounded-full bg-foreground"
                                          : "h-2.5 w-2.5 rounded-full border-[1.75px] border-amber-600 dark:border-amber-400 bg-transparent"
                                      }
                                    />
                                  </Link>
                                ) : (
                                  <span className="text-muted-foreground/25 select-none" aria-hidden="true">–</span>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 py-2 text-[11.5px] text-muted-foreground">
                <div className="flex flex-wrap items-center gap-4">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-foreground" aria-hidden="true" />
                    <span>{t("contributionFlow.independent")}</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full border-[1.5px] border-amber-600 dark:border-amber-400" aria-hidden="true" />
                    <span>{isVi ? "Chờ xác nhận" : t("contributionFlow.declared")}</span>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAll14Roles(v => !v)}
                  className="font-medium text-primary hover:underline underline-offset-2 shrink-0"
                >
                  {showAll14Roles
                    ? (isVi ? "Chỉ hiện vai trò đã khai báo" : "Show declared roles only")
                    : (isVi ? "Hiện đủ 14 vai trò CRediT" : "Show all 14 CRediT roles")}
                </button>
              </div>
            </div>
          )}

          {!readOnly && (
            <p className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>
                {isVi
                  ? "Thành viên chưa có tên ở trên là do chưa gửi bản khai CRediT (thao tác tự động không tự tạo vai trò)."
                  : "Members missing above have not submitted a CRediT declaration yet (automatic workspace actions do not auto-assign roles)."}
              </span>
              {onOpenWork && (
                <button type="button" className="shrink-0 font-medium text-primary hover:underline underline-offset-2" onClick={onOpenWork}>
                  {isVi ? "Bổ sung từ tab Đóng góp →" : "Supplement from Contributions →"}
                </button>
              )}
            </p>
          )}
        </>
      )}

      {manuscriptAuthorships.length > 0 && (
        <div className="space-y-3 border-t border-border/80 pt-5">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div className="space-y-0.5">
              <h3 className="flex items-center gap-1.5 text-[15px] font-semibold tracking-tight text-foreground">
                <ShieldCheck className="h-4 w-4 text-primary" aria-hidden="true" />
                <span>{isVi ? "Quyền tác giả & vai trò CRediT theo bản thảo" : "Manuscript authorship & CRediT"}</span>
              </h3>
              <p className="text-xs text-muted-foreground">
                {isVi
                  ? "Thứ tự tác giả và vai trò CRediT đã khai báo trực tiếp trên từng bản thảo (độc lập với đóng góp công việc chung của dự án)."
                  : "Declared author order and CRediT roles per manuscript (separate from project-wide work contributions)."}
              </p>
            </div>
          </div>

          <ul className="space-y-3">
            {manuscriptAuthorships.map(item => {
              const verified = item.status === "VERIFIED";
              const disputed = item.status === "DISPUTED";
              const confirmedCount = item.authors.filter(a => a.confirmed).length;
              return (
                <li
                  key={item.checkId}
                  className="rounded-lg border border-border bg-card p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2.5">
                    <div className="flex min-w-0 items-center gap-2">
                      <FileText className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <span className="truncate text-sm font-semibold text-foreground" title={item.manuscriptTitle}>
                        {item.manuscriptTitle}
                      </span>
                      <span className="shrink-0 rounded border border-border bg-muted/50 px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground tabular-nums">
                        v{item.sourceVersion} · #{item.version}
                      </span>
                      <span
                        className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                          verified
                            ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                            : disputed
                              ? "border-destructive/30 bg-destructive/10 text-destructive"
                              : "border-amber-500/25 bg-amber-500/10 text-amber-800 dark:text-amber-300"
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`h-1.5 w-1.5 rounded-full ${
                            verified ? "bg-emerald-500" : disputed ? "bg-destructive" : "bg-amber-500"
                          }`}
                        />
                        {verified
                          ? (isVi ? "Đã xác nhận tác giả" : "Authorship verified")
                          : disputed
                            ? (isVi ? "Có phản hồi cần xử lý" : "Needs review")
                            : (isVi
                                ? `Chờ xác nhận (${confirmedCount}/${item.authors.length})`
                                : `Pending (${confirmedCount}/${item.authors.length})`)}
                      </span>
                    </div>

                    <Link
                      to={`/projects/${encodeURIComponent(projectId)}/manuscripts/${encodeURIComponent(item.manuscriptId)}/integrity?snapshot=${encodeURIComponent(item.snapshotId)}&panel=authors`}
                      className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-primary hover:underline underline-offset-2"
                    >
                      <span>{isVi ? "Xem bản khai báo" : "View declaration"}</span>
                      <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </div>

                  <ol className="divide-y divide-border/60">
                    {item.authors.map(author => (
                      <li
                        key={author.userId}
                        className="flex flex-col gap-2 py-2.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="w-4 shrink-0 text-xs font-semibold text-muted-foreground tabular-nums">
                            {author.order}.
                          </span>
                          <UserAvatar
                            src={author.avatarUrl}
                            name={author.name}
                            className="h-7 w-7 rounded-full border-primary/15 bg-primary/[0.08] text-[11px] text-primary"
                          />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate text-sm font-medium text-foreground">{author.name}</span>
                              {author.corresponding && (
                                <span className="rounded border border-primary/25 bg-primary/[0.08] px-1.5 py-0.5 text-[10.5px] font-medium text-primary">
                                  {isVi ? "Tác giả liên hệ" : "Corresponding"}
                                </span>
                              )}
                            </div>
                            <span className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
                              <span
                                aria-hidden="true"
                                className={`h-1.5 w-1.5 rounded-full ${author.confirmed ? "bg-emerald-500" : "bg-amber-500"}`}
                              />
                              {author.confirmed
                                ? (isVi ? "Đã xác nhận" : "Confirmed")
                                : (isVi ? "Chờ xác nhận" : "Pending confirmation")}
                            </span>
                          </div>
                        </div>

                        <ul className="flex flex-wrap gap-1.5 pl-6 sm:justify-end sm:pl-0">
                          {author.creditRoles.map(role => {
                            const metadata = creditRoleMetadata[role];
                            const label = isVi ? metadata.nameVi : metadata.name;
                            return (
                              <li
                                key={role}
                                title={`${label} (${metadata.name})`}
                                className={`inline-flex items-center rounded-[4px] border px-2 py-0.5 text-[11.5px] font-medium ${roleChipTone(role, author.confirmed)}`}
                              >
                                {label}
                              </li>
                            );
                          })}
                        </ul>
                      </li>
                    ))}
                  </ol>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
