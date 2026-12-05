ALTER TABLE "review_requests"
  ADD COLUMN "formal_review_required" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "human_reviews"
  ADD COLUMN "mentor_action" VARCHAR(16),
  ADD COLUMN "feedback_only" BOOLEAN,
  ADD COLUMN "feedback_integrity_checks" JSONB NOT NULL DEFAULT '{}',
  ADD CONSTRAINT "human_reviews_mentor_action_check"
    CHECK ("mentor_action" IN ('CONTINUE', 'SELF_REVISE', 'RESUBMIT'));

ALTER TABLE "human_reviews" DROP CONSTRAINT "human_reviews_overall_assessment_check";
ALTER TABLE "human_reviews" ADD CONSTRAINT "human_reviews_overall_assessment_check"
  CHECK ("overall_assessment" IS NULL OR "overall_assessment" IN ('STRONG', 'MINOR_REVISION', 'MAJOR_REVISION', 'NOT_READY', 'COMPLETE'));

ALTER TABLE "review_revision_items"
  ADD COLUMN "integrity_check_key" VARCHAR(80);
