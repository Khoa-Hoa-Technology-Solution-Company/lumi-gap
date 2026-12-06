import { Prisma } from "../../generated/prisma/client.js";

// Queries using these predicates alias mentor_feedback as f. Older chat rows
// without a FEEDBACK_CREATED event are still ordinary messages.
export const plainMentorFeedback = Prisma.sql`NOT EXISTS (
  SELECT 1 FROM mentor_access_events e
  WHERE e.access_id = f.access_id AND e.project_id = f.project_id
    AND e.type = 'FEEDBACK_CREATED' AND e.details->>'feedbackId' = f.id::text
    AND (e.details ? 'guidance' OR e.details ? 'guidanceRootId')
)`;
export const mentorChatMessage = Prisma.sql`f.share_id IS NULL AND f.kind = 'MESSAGE' AND ${plainMentorFeedback}`;
