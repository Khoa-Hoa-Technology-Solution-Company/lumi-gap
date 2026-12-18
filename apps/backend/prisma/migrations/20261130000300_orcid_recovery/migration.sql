BEGIN;
CREATE TABLE orcid_recovery_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 destination_user_id uuid NOT NULL REFERENCES users(id),
 source_user_id uuid NOT NULL REFERENCES users(id),
 -- Historical identity id deliberately survives disconnection/deletion of that link.
 source_identity_id uuid NOT NULL,
 orcid varchar(19) NOT NULL CHECK (orcid ~ '^[0-9]{4}-[0-9]{4}-[0-9]{4}-[0-9]{3}[0-9X]$'),
 environment varchar(16) NOT NULL CHECK (environment IN ('SANDBOX','PRODUCTION')),
 status varchar(16) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED','CANCELLED','EXPIRED','COMPLETED')),
 version integer NOT NULL DEFAULT 1 CHECK (version > 0),
 submission_key uuid NOT NULL, submission_hash varchar(64) NOT NULL,
 ownership_evidence text NOT NULL, oauth_verified_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL,
 approval_basis varchar(32) CHECK (approval_basis IN ('OLD_ACCOUNT_CONTROL','ADMIN_REVIEW')),
 reviewed_by_id uuid REFERENCES users(id), reviewed_at timestamptz,
 verification_reference text, reason_code varchar(40), disputed_at timestamptz, completed_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK (source_user_id <> destination_user_id),
 CHECK (status NOT IN ('APPROVED','COMPLETED') OR
   (approval_basis IS NOT NULL AND reviewed_by_id IS NOT NULL AND reviewed_at IS NOT NULL
    AND (status='COMPLETED' OR disputed_at IS NULL))),
 UNIQUE(destination_user_id,submission_key)
);
CREATE INDEX orcid_recovery_requests_destination_user_id_created_at_idx ON orcid_recovery_requests(destination_user_id,created_at);
CREATE INDEX orcid_recovery_requests_source_user_id_created_at_idx ON orcid_recovery_requests(source_user_id,created_at);
CREATE INDEX orcid_recovery_requests_status_created_at_idx ON orcid_recovery_requests(status,created_at);
CREATE UNIQUE INDEX orcid_recovery_requests_pending_pair ON orcid_recovery_requests(destination_user_id,orcid,environment)
 WHERE status IN ('PENDING','APPROVED');
-- Existing authenticated ORCID uniqueness is intentionally unchanged.
COMMIT;
