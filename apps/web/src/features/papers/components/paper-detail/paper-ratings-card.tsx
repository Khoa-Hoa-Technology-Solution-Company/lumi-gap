import { confirmAction } from "@/services/confirmation";
import { useEffect, useState } from "react";
import { Star, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { QualityView, UserRatingDetail } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { api } from "@/services/api-client";
import { useI18n } from "@/i18n";

export function getReviewFormDraft(myRating?: QualityView["myRating"]): {
  stars: number;
  comment: string;
} {
  return {
    stars: myRating?.stars ?? 0,
    comment: myRating?.comment ?? "",
  };
}

export interface PaperRatingsCardProps {
  paperId: string;
  currentUser?: { id: string; role?: string } | null;
  ratingView?: QualityView | null;
  ratingLoading?: boolean;
  ratingError?: string | null;
  onRefresh?: () => void | Promise<void>;
}

export function PaperRatingsCard({
  paperId,
  currentUser,
  ratingView,
  ratingLoading,
  ratingError,
  onRefresh,
}: PaperRatingsCardProps) {
  const { t } = useI18n();
  const [showReviewForm, setShowReviewForm] = useState(false);
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [deletingReviewId, setDeletingReviewId] = useState<string | null>(null);
  const myRating = ratingView?.myRating;
  const reviews = ratingView?.allRatings ?? [];
  const averageRating = ratingView?.ratingSummary?.avg;

  const savedDraft = getReviewFormDraft(myRating);
  useEffect(() => {
    setStars(savedDraft.stars);
    setComment(savedDraft.comment);
  }, [savedDraft.stars, savedDraft.comment]);

  const handleSubmittingReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      toast.error(t("Please sign in to leave a review."));
      return;
    }
    if (stars < 1 || stars > 5) {
      toast.error(t("Please choose a rating from 1 to 5 stars."));
      return;
    }
    setSubmitting(true);
    try {
      await api.post(`/quality/rate`, {
        targetKind: "paper",
        targetId: paperId,
        stars,
        comment,
      });
      toast.success(myRating ? t("Review updated successfully.") : t("Review submitted successfully."));
      setShowReviewForm(false);
      await onRefresh?.();
    } catch (err) {
      console.error(err);
      toast.error(t("Failed to submit review."));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteReview = async (ratingId: string) => {
    if (!(await confirmAction({ kind: "delete", description: "Delete your review?" }))) return;

    setDeletingReviewId(ratingId);
    try {
      await api.delete(`/quality/rate/${ratingId}`);
      toast.success(t("Review deleted successfully."));
      setShowReviewForm(false);
      await onRefresh?.();
    } catch (err) {
      console.error(err);
      toast.error(t("Failed to delete review."));
    } finally {
      setDeletingReviewId(null);
    }
  };

  const canReview = Boolean(currentUser && currentUser.role !== "admin");

  return (
    <Panel as="section" aria-labelledby="paper-ratings-title">
      <PanelHeader
        level={3}
        title={<span id="paper-ratings-title">{t("Ratings & reviews")}</span>}
        description={t("Community feedback")}
        actions={averageRating !== undefined && averageRating > 0 ? (
          <div className="flex items-center gap-1 font-mono text-xs font-medium text-apricot">
            <Star className="h-3.5 w-3.5 fill-current" />
            <span>{averageRating.toFixed(1)} / 5</span>
          </div>
        ) : undefined}
      />
      <PanelBody className="space-y-3">
        {ratingLoading && <p className="text-xs italic text-muted-foreground">{t("Loading reviews...")}</p>}

        {ratingError && <p className="text-xs text-destructive">{ratingError}</p>}

        {!ratingLoading && !ratingError && (
          <>
            {reviews.length > 0 ? (
              <div className="max-h-48 space-y-2 overflow-y-auto pr-1">
                {reviews.map((r: UserRatingDetail, idx: number) => (
                  <div key={r.id || idx} className="space-y-1 rounded-lg bg-surface-2 p-2.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-foreground">{r.user?.fullName || t("Researcher")}</span>
                      <div className="flex items-center gap-1 text-apricot">
                        <Star className="h-3 w-3 fill-current" />
                        <span className="font-mono text-[11px] text-foreground-2">{r.stars}</span>
                        {r.user?.id === currentUser?.id && (
                          <button
                            type="button"
                            onClick={() => handleDeleteReview(r.id)}
                            disabled={deletingReviewId === r.id}
                            className="ml-1 rounded p-1 text-destructive transition-colors hover:bg-destructive/10 disabled:cursor-not-allowed disabled:opacity-50"
                            aria-label={t("Delete your review")}
                            title={t("Delete your review")}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                    {r.comment && <p className="text-[11px] leading-snug text-foreground-2">{r.comment}</p>}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs italic text-muted-foreground">
                {t("No community reviews yet. Be the first to rate this work.")}
              </p>
            )}

            {canReview ? (
              !showReviewForm ? (
                <Button variant="outline" size="sm" onClick={() => setShowReviewForm(true)} className="w-full">
                  {myRating ? t("Edit your review") : t("Write a review")}
                </Button>
              ) : (
                <form onSubmit={handleSubmittingReview} className="space-y-2 border-t border-border pt-3">
                  <div className="flex items-center gap-2 text-xs">
                    <label htmlFor="paper-review-stars" className="font-medium">{t("Rating:")}</label>
                    <select
                      id="paper-review-stars"
                      value={stars}
                      onChange={(e) => setStars(Number(e.target.value))}
                      className="rounded-md border border-border bg-card px-2 py-1 text-xs"
                    >
                      <option value={0} disabled>{t("Select a rating")}</option>
                      {[5, 4, 3, 2, 1].map((s) => (
                        <option key={s} value={s}>{t("{{count}} Stars", { count: s })}</option>
                      ))}
                    </select>
                  </div>
                  <textarea
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    placeholder={t("Share your thoughts on this paper...")}
                    aria-label={t("Share your thoughts on this paper...")}
                    rows={2}
                    className="w-full rounded-md border border-border bg-card p-2 text-xs focus:outline-none focus:ring-2 focus:ring-ring/50"
                  />
                  <div className="flex justify-end gap-2">
                    <Button type="button" variant="ghost" size="sm" onClick={() => setShowReviewForm(false)}>
                      {t("Cancel")}
                    </Button>
                    <Button type="submit" size="sm" disabled={submitting}>
                      {submitting ? t("Submitting...") : t("Submit")}
                    </Button>
                  </div>
                </form>
              )
            ) : (
              <p className="text-center text-[11px] text-muted-foreground">{t("Sign in to rate or review this paper.")}</p>
            )}
          </>
        )}
      </PanelBody>
    </Panel>
  );
}
