CREATE TYPE "ReviewCriterionScopeStatus" AS ENUM ('OUTSIDE_SCOPE', 'INSUFFICIENT_EVIDENCE');

ALTER TABLE "review_responses"
ADD COLUMN "scope_status" "ReviewCriterionScopeStatus";
