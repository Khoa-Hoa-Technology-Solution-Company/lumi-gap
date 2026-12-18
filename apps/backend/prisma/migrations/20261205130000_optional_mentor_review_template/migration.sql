ALTER TABLE "review_requests"
  ALTER COLUMN "template_version_id" DROP NOT NULL,
  ADD CONSTRAINT "review_requests_template_required_check"
    CHECK ("template_version_id" IS NOT NULL OR ("origin" = 'MENTOR_GUIDANCE' AND NOT "formal_review_required"));

ALTER TABLE "review_revision_items"
  ADD COLUMN "requires_action" BOOLEAN;
