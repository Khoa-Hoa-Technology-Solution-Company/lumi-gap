ALTER TABLE academic_profiles ADD COLUMN academic_restriction_case_id uuid;
CREATE TABLE academic_profile_reports (
  id uuid PRIMARY KEY, reporter_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category varchar(40) NOT NULL, claim_scope varchar(24) NOT NULL, claim_record_id uuid,
  verification_request_id uuid REFERENCES verification_evidence(id) ON DELETE SET NULL,
  snapshot jsonb NOT NULL, description varchar(3000) NOT NULL, evidence_links text[] NOT NULL DEFAULT '{}',
  status varchar(32) NOT NULL DEFAULT 'SUBMITTED', assigned_to_id uuid REFERENCES users(id) ON DELETE SET NULL,
  decision varchar(32), public_reason varchar(2000), version integer NOT NULL DEFAULT 1,
  created_at timestamptz(6) NOT NULL DEFAULT now(), updated_at timestamptz(6) NOT NULL DEFAULT now(),
  CHECK (reporter_id <> target_user_id), CHECK (version > 0),
  CHECK (status IN ('SUBMITTED','UNDER_REVIEW','AWAITING_CLARIFICATION','RESOLVED','DISMISSED')),
  CHECK (claim_scope IN ('PROFILE','POSITION','AFFILIATION','OUTPUT')),
  CHECK (category IN ('IMPERSONATION','FALSE_LECTURER_POSITION','INCORRECT_AFFILIATION','FRAUDULENT_CREDENTIALS','MISATTRIBUTED_OUTPUTS','OTHER'))
);
CREATE INDEX academic_profile_reports_status_created_at_idx ON academic_profile_reports(status, created_at);
CREATE INDEX academic_profile_reports_reporter_id_created_at_idx ON academic_profile_reports(reporter_id, created_at);
CREATE INDEX academic_profile_reports_target_user_id_category_status_idx ON academic_profile_reports(target_user_id,category,status);
-- Serialize creation by reporter/target locks in the service; enforce open duplicates in PostgreSQL too.
CREATE UNIQUE INDEX academic_profile_reports_open_duplicate ON academic_profile_reports(reporter_id,target_user_id,category,claim_scope,COALESCE(claim_record_id,'00000000-0000-0000-0000-000000000000'::uuid)) WHERE status IN ('SUBMITTED','UNDER_REVIEW','AWAITING_CLARIFICATION');
ALTER TABLE academic_profiles ADD CONSTRAINT academic_profiles_safety_case_fk FOREIGN KEY (academic_restriction_case_id) REFERENCES academic_profile_reports(id) ON DELETE RESTRICT;
CREATE TABLE academic_profile_report_events (
  id uuid PRIMARY KEY, report_id uuid NOT NULL REFERENCES academic_profile_reports(id) ON DELETE CASCADE,
  actor_id uuid NOT NULL REFERENCES users(id), kind varchar(32) NOT NULL, message varchar(3000) NOT NULL,
  evidence_links text[] NOT NULL DEFAULT '{}', internal_note varchar(2000), created_at timestamptz(6) NOT NULL DEFAULT now()
);
CREATE INDEX academic_profile_report_events_report_id_created_at_idx ON academic_profile_report_events(report_id,created_at);
CREATE TABLE academic_profile_appeals (
  id uuid PRIMARY KEY, report_id uuid NOT NULL REFERENCES academic_profile_reports(id) ON DELETE CASCADE,
  appellant_id uuid NOT NULL REFERENCES users(id), decision_version integer NOT NULL, reason varchar(3000) NOT NULL,
  evidence_links text[] NOT NULL DEFAULT '{}', status varchar(24) NOT NULL DEFAULT 'SUBMITTED',
  reviewed_by_id uuid REFERENCES users(id), decision_reason varchar(2000), sole_admin_reason varchar(1000),
  version integer NOT NULL DEFAULT 1, created_at timestamptz(6) NOT NULL DEFAULT now(), reviewed_at timestamptz(6),
  UNIQUE(report_id,decision_version), CHECK(status IN ('SUBMITTED','UPHELD','OVERTURNED'))
);
CREATE INDEX academic_profile_appeals_status_created_at_idx ON academic_profile_appeals(status,created_at);
