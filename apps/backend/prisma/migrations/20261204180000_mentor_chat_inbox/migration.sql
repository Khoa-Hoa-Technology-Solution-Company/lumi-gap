BEGIN;

CREATE TABLE mentor_chat_reads (
  access_id uuid NOT NULL,
  project_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message_id uuid NOT NULL,
  message_created_at timestamptz NOT NULL,
  PRIMARY KEY (access_id, user_id),
  FOREIGN KEY (message_id, access_id, project_id) REFERENCES mentor_feedback(id, access_id, project_id)
);

CREATE INDEX mentor_access_inbox_idx ON mentor_access(mentor_user_id) WHERE revoked_at IS NULL;
CREATE INDEX mentor_feedback_chat_order_idx ON mentor_feedback(access_id, created_at DESC, id DESC)
  WHERE share_id IS NULL AND kind = 'MESSAGE';
CREATE INDEX mentor_access_events_guidance_feedback_idx ON mentor_access_events(access_id, project_id, (details->>'feedbackId'))
  WHERE type = 'FEEDBACK_CREATED' AND (details ? 'guidance' OR details ? 'guidanceRootId');

-- Start existing mentors at the most recent ordinary message in each conversation.
INSERT INTO mentor_chat_reads (access_id, project_id, user_id, message_id, message_created_at)
SELECT a.id, a.project_id, a.mentor_user_id, latest.id, latest.created_at
FROM mentor_access a
CROSS JOIN LATERAL (
  SELECT f.id, f.created_at
  FROM mentor_feedback f
  WHERE f.access_id = a.id AND f.project_id = a.project_id
    AND f.share_id IS NULL AND f.kind = 'MESSAGE'
    AND NOT EXISTS (
      SELECT 1 FROM mentor_access_events e
      WHERE e.access_id = f.access_id AND e.project_id = f.project_id
        AND e.type = 'FEEDBACK_CREATED' AND e.details->>'feedbackId' = f.id::text
        AND (e.details ? 'guidance' OR e.details ? 'guidanceRootId')
    )
  ORDER BY f.created_at DESC, f.id DESC
  LIMIT 1
) latest;

COMMIT;
