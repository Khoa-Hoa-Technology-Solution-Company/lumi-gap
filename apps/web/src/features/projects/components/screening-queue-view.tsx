import { useEffect, useRef, useState } from "react";
import { useLatest } from "@/hooks/use-latest";
import { Search, BookOpen } from "lucide-react";
import { isAxiosError } from "axios";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Link } from "react-router-dom";
import type { ScreeningClaimNextResult, ScreeningPaperRow } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";
import { useResearchResource } from "../hooks/use-project-research";
import { screeningApi } from "../api/screening.api";
import { ScreeningError, ScreeningPager, useScreeningCommand } from "./screening-common";
import { ScreeningQueueCard } from "./screening-queue-card";
import { QueueAssignmentDialog } from "./queue-assignment-dialog";
import "../screening-queue.css";

export function ScreeningQueueView({ projectId, readOnly, onOpenPaper, onSequenceChange, onAddPaper }: {
  projectId: string; readOnly: boolean;
  onOpenPaper: (paperId: string, context?: { roundId: string; section: string }) => void;
  onSequenceChange?: (sequence: Array<{ paperId: string; roundId?: string; section?: string }>) => void;
  onAddPaper?: () => void;
}) {
  const { t } = useI18n();
  const actorId = useAuthStore(state => state.user?.id);
  const cache = useQueryClient(), command = useScreeningCommand(projectId), busy = useRef(false);
  const [page, setPage] = useState(1), [search, setSearch] = useState(""), [q, setQ] = useState("");
  const [slotFilter, setSlotFilter] = useState<"ALL" | "UNCLAIMED" | "LAST_SLOT">("ALL");
  const [assigning, setAssigning] = useState<ScreeningPaperRow | null>(null);
  const [claimingId, setClaimingId] = useState<string | null>(null), [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    const term = search.trim();
    if (term === q) return;
    const timer = window.setTimeout(() => { setQ(term); setPage(1); }, 250);
    return () => window.clearTimeout(timer);
  }, [search, q]);
  const boardQuery = useResearchResource(projectId, ["screening-queue", page, q, slotFilter],
    () => screeningApi.board(projectId, { filter: "QUEUE", includeAssignable: "1", page, pageSize: 12, q, slots: slotFilter }), true, () => !readOnly, 10000);
  const board = boardQuery.data;
  const available = board?.queueSummary?.available ?? board?.total ?? 0;
  const filtered = Boolean(q || slotFilter !== "ALL");
  useEffect(() => {
    if (board && board.page === page && !boardQuery.isFetching) {
      const last = Math.max(1, Math.ceil(board.total / board.pageSize));
      if (page > last) setPage(last);
    }
  }, [board, page, boardQuery.isFetching]);
  const canAssign = (paper: ScreeningPaperRow) => Boolean(!readOnly && board?.canManage && paper.round?.canAssignReviewers && paper.assignableReviewerIds?.length);
  const items = (board?.items ?? []).filter(p => p.round && p.round.active && !p.round.finalDecision && !p.round.legacyNeedsAudit && !p.round.reviewerIntakeClosed &&
    (canAssign(p) || (!p.round.myAssignmentId && (p.round.canClaim !== false || Boolean(p.round.claimBlockedReason)))) &&
    ["NOT_REVIEWED", "IN_REVIEW"].includes(p.round.status) && p.round.assigned < p.round.settings.requiredReviewers);
  const currentPaper = assigning && items.find(p => p.round?.id === assigning.round?.id && canAssign(p));
  const claimBlockedReason = items.find(p => p.round?.claimBlockedReason)?.round?.claimBlockedReason ?? null;
  const sequenceKey = items.map(item => `${item.paperId}:${item.round?.id ?? ""}`).join("|");
  const sequenceRef = useRef(onSequenceChange);
  sequenceRef.current = onSequenceChange;
  const itemsRef = useLatest(items);
  useEffect(() => {
    if (!sequenceKey) return;
    sequenceRef.current?.(
      itemsRef.current.map(item => ({
        paperId: item.paperId,
        roundId: item.round?.id,
        section: item.round?.canSoloAutoClaim ? "review" : "source",
      })),
    );
  }, [sequenceKey, itemsRef]);
  const claim = async (roundId?: string) => {
    if (busy.current || readOnly) return;
    busy.current = true; setClaimingId(roundId ?? "next"); setNotice(null);
    let result: ScreeningClaimNextResult | undefined, failure: unknown;
    try {
      const ok = await command.run({ action: roundId ? "claim" : "claim-next", roundId }, async clientKey => {
        try { result = roundId ? await screeningApi.claim(projectId, roundId, { clientKey }) : await screeningApi.claimNext(projectId, { clientKey }); return result; }
        catch (error) { failure = error; throw error; }
      });
      if (ok && result?.paperId && result.roundId) {
        toast.success(t("Review claimed. You have 24 hours plus a 12-hour grace period before the paper returns to the queue."));
        onOpenPaper(result.paperId, { roundId: result.roundId, section: "review" });
      } else {
        await cache.invalidateQueries({ queryKey: ["project-research", actorId, projectId] });
        if (ok) toast.info(t("No eligible papers remain in the queue."));
        else {
          const status = isAxiosError(failure) ? failure.response?.status : undefined;
          const serverMsg = isAxiosError(failure)
            ? (failure.response?.data as { message?: string; error?: { message?: string } } | undefined)?.error?.message
            ?? (failure.response?.data as { message?: string } | undefined)?.message
            : undefined;
          const message = status === 409 && serverMsg
            ? serverMsg
            : t(status === 409 ? "That slot was just taken. The queue has been refreshed; please choose another paper."
              : status === 403 || status === 404 ? "You cannot claim this paper. Your access or eligibility may have changed."
                : "Could not claim a review. Please try again.");
          setNotice(message); toast.error(message);
        }
      }
    } finally { busy.current = false; setClaimingId(null); }
  };
  const clearFilters = () => { setSearch(""); setQ(""); setSlotFilter("ALL"); setPage(1); };
  const isSoloSimple = board?.settings.reviewMode === "SIMPLE" && board.settings.requiredReviewers === 1;
  const filters = isSoloSimple
    ? ([{ value: "ALL", label: "All available", count: board?.queueSummary?.available }] as const)
    : ([
      { value: "ALL", label: "All available", count: board?.queueSummary?.available },
      { value: "UNCLAIMED", label: "No reviewers (0/2)", count: board?.queueSummary?.unclaimed },
      { value: "LAST_SLOT", label: "Last slot (1/2)", count: board?.queueSummary?.lastSlot },
    ] as const);
  return <section className="screening-queue-container" aria-label={t("Review queue")}>
    <header className="screening-queue-header">
      <div><div className="queue-heading"><h2>{t("Review queue")}</h2>{board && <span className="queue-count-badge">{t("{{count}} papers available", { count: available })}</span>}</div>
        <p className="queue-description">{t(isSoloSimple ? "Each paper uses one assessment in the current workflow." : "Papers awaiting a second review come first. Claim up to 5 papers at once. Each is due in 24 hours with a 12-hour grace period.")}</p></div>
      {!readOnly && (board?.queueSummary?.claimable ?? available) > 0 && <Button type="button" onClick={() => void claim()} disabled={command.isPending || claimingId !== null || Boolean(claimBlockedReason)} title={claimBlockedReason ?? t("Claim the next priority paper from the entire queue")}>{t(claimingId === "next" ? "Claiming…" : "Claim next paper")}</Button>}
    </header>
    {claimBlockedReason && <div role="status" className="queue-help border-amber-500/35 bg-amber-500/10 text-amber-900 dark:text-amber-200"><p>{claimBlockedReason}</p></div>}
    {board?.teamGuidance?.mismatchKind === "TEAM_WITH_SIMPLE_SETTINGS" && <div role="status" className="queue-help">
      <p>{t("This team has {{count}} eligible reviewers, but the saved workflow still uses one reviewer. Update the workflow to enable two independent assessments.", { count: board.teamGuidance.eligibleReviewerCount })}</p>
      {board.canManage && !readOnly && <Button asChild variant="outline" size="sm"><Link to={`/projects/${encodeURIComponent(projectId)}?tab=members&team=screening`}>{t("Configure independent assessment")}</Link></Button>}
    </div>}
    <div className="queue-toolbar">
      <div className="queue-search-input-wrap">
        <Search size={15} className="queue-search-icon" aria-hidden="true" />
        <Input type="search" maxLength={200} aria-label={t("Search title, author, DOI or keywords")} placeholder={t("Search title, author, DOI or keywords")} value={search} onChange={event => setSearch(event.target.value)} className="queue-search-input" />
      </div>
      {filters.length > 1 && (
        <div className="queue-slot-filters" role="group" aria-label={t("Filter reviewer slots")}>
          {filters.map(filter => (
            <button key={filter.value} type="button" aria-pressed={slotFilter === filter.value} onClick={() => { setSlotFilter(filter.value); setPage(1); }}>
              {t(filter.label)}{filter.count !== undefined && <span>{filter.count}</span>}
            </button>
          ))}
        </div>
      )}
      {filtered && <Button type="button" variant="ghost" size="sm" onClick={clearFilters}>{t("Clear filters")}</Button>}
    </div>
    <div className="queue-help"><p>{t("Claimed slots are not submitted reviews.")}</p><details><summary>{t("Who can review?")}</summary><p>{t("In teams with at least three eligible members, your proposed papers are reserved for two other reviewers unless an exception is recorded.")}</p></details></div>
    {notice && <p role="alert" className="queue-command-error">{notice}</p>}
    {boardQuery.isLoading ? <div role="status" aria-label={t("Loading review queue…")} className="queue-paper-grid">{[0, 1, 2].map(i => <div className="queue-card-skeleton" key={i}><Skeleton className="h-4 w-1/3" /><Skeleton className="h-7 w-full" /><Skeleton className="h-14 w-full" /><Skeleton className="h-8 w-1/2" /></div>)}</div>
      : boardQuery.isError ? <ScreeningError error={boardQuery.error} retry={() => void boardQuery.refetch()} />
        : items.length ? <div aria-busy={boardQuery.isFetching || search.trim() !== q}>
          {filtered && <p className="queue-results" role="status">{t("{{count}} matching papers", { count: board?.total ?? 0 })}</p>}
          <div className="queue-paper-grid">{items.map(p => <ScreeningQueueCard key={p.paperId} paper={p} disabled={command.isPending || claimingId !== null} claiming={claimingId === p.round!.id} readOnly={readOnly}
            onAssign={canAssign(p) ? () => setAssigning(p) : undefined}
            onPreview={() => {
              onSequenceChange?.(items.map(item => ({ paperId: item.paperId, roundId: item.round?.id, section: item.round?.canSoloAutoClaim ? "review" : "source" })));
              onOpenPaper(p.paperId, { roundId: p.round!.id, section: p.round?.canSoloAutoClaim ? "review" : "source" });
            }} onClaim={() => {
              if (p.round?.canSoloAutoClaim) {
                onSequenceChange?.(items.map(item => ({ paperId: item.paperId, roundId: item.round?.id, section: "review" })));
                onOpenPaper(p.paperId, { roundId: p.round!.id, section: "review" });
                return;
              }
              void claim(p.round!.id);
            }} />)}</div>
        </div> : <div className="queue-empty-state"><BookOpen size={28} aria-hidden="true" /><h3 className="queue-empty-title">{t(filtered ? "No papers match these filters" : "No review slots available")}</h3><p className="queue-empty-desc">{t(filtered ? "Try another keyword or clear the filters." : "Your claimed papers and submitted reviews are in My Work.")}</p>
          {filtered ? <Button type="button" variant="outline" onClick={clearFilters}>{t("Clear filters")}</Button> : onAddPaper && !readOnly && <Button type="button" size="sm" variant="outline" onClick={onAddPaper}>{t("Propose a paper")}</Button>}</div>}
    {board && !boardQuery.isError && (page > 1 || board.hasNext) && <ScreeningPager page={page} total={board.total} hasNext={board.hasNext} onPage={setPage} />}
    {assigning && board?.canManage && !readOnly && <QueueAssignmentDialog
      projectId={projectId} title={assigning.title} roundId={assigning.round!.id}
      remaining={currentPaper?.round ? currentPaper.round.settings.requiredReviewers - currentPaper.round.assigned : 0}
      reviewers={board.people.filter(person => currentPaper?.assignableReviewerIds?.includes(person.id))}
      onRefresh={() => void boardQuery.refetch()} onClose={() => setAssigning(null)}
    />}
  </section>;
}
