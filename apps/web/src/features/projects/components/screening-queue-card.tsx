import { ArrowRight, UserPlus } from "lucide-react";
import type { ScreeningPaperRow } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { WorkPaperCard } from "./screening-paper-card";

export function ScreeningQueueCard({ paper, disabled, claiming, readOnly, onPreview, onClaim, onAssign }: {
  paper: ScreeningPaperRow; disabled: boolean; claiming: boolean; readOnly: boolean;
  onPreview: () => void; onClaim: () => void; onAssign?: () => void;
}) {
  const { t } = useI18n();
  const round = paper.round;
  if (!round) return null;
  const required = round.settings.requiredReviewers, occupied = round.assigned, submitted = round.completed;
  const remaining = Math.max(0, required - occupied);
  const awaitingSecond = required === 2 && submitted === 1;
  return <WorkPaperCard paper={{ paperId: paper.paperId, roundId: round.id, title: paper.title, publicationYear: paper.publicationYear || null,
    authors: paper.authors, journalName: paper.journalName, roundNumber: round.number, phase: round.phase, hiddenReviews: true,
    completed: submitted, required }} status={t(awaitingSecond ? "Awaiting a second review" : occupied ? "Last reviewer slot" : onAssign && !round.canClaim ? "Awaiting assignment" : "Available for review")}
    roundLabel={t("Round {{number}} · {{phase}}", { number: round.number, phase: t(round.phase === "FULL_TEXT" ? "Full text" : "Title & abstract") })}
    progressLabel={t("{{count}}/{{required}} reviews submitted", { count: submitted, required })}
    tone={awaitingSecond ? "attention" : "neutral"} onOpen={onPreview} actions={<>
      <Button type="button" size="sm" variant="ghost" className="queue-preview-button" onClick={onPreview} title={t("Preview without claiming a slot")}>{t("Preview")}</Button>
      {!readOnly && onAssign && <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={onAssign} aria-haspopup="dialog"><UserPlus aria-hidden="true" />{t("Assign review")}</Button>}
      {!readOnly && !round.myAssignmentId && (round.canClaim !== false || round.claimBlockedReason) && <Button className="queue-claim-button" type="button" size="sm" variant="outline" disabled={disabled || remaining === 0 || round.canClaim === false || Boolean(round.claimBlockedReason)} onClick={onClaim}>{round.canSoloAutoClaim ? t("Review now") : t(claiming ? "Claiming…" : "Claim review")}<ArrowRight size={13} aria-hidden="true" /></Button>}
    </>}>
    <p className="text-xs text-muted-foreground">{t(round.settings.reviewMode === "SIMPLE" ? "Single-reviewer assessment" : "Independent assessment")}</p>
    {paper.doi && <p className="queue-doi">DOI: {paper.doi}</p>}
    {paper.abstractText && <p className="queue-abstract-preview">{paper.abstractText}</p>}
    {paper.proposalReason && <p className="queue-proposal-reason"><strong>{t("Proposal reason")}: </strong>{paper.proposalReason}</p>}
    <div className="queue-slot-summary"><strong>{t("{{count}}/{{required}} slots occupied", { count: occupied, required })}</strong><span>{t("{{count}} slots remaining", { count: remaining })}</span></div>
  </WorkPaperCard>;
}
