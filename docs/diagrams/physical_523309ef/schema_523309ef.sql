--
-- PostgreSQL database dump
--

\restrict ZRrQCPPhqqeBp0XXSxxWS38A2y2m92ptAKSNGdsNSJZ1qhwTaOA9cHdYgrjG8fc

-- Dumped from database version 16.12 (Debian 16.12-1.pgdg12+1)
-- Dumped by pg_dump version 16.12 (Debian 16.12-1.pgdg12+1)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: pg_trgm; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;


--
-- Name: EXTENSION pg_trgm; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON EXTENSION pg_trgm IS 'text similarity measurement and index searching based on trigrams';


--
-- Name: unaccent; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA public;


--
-- Name: EXTENSION unaccent; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON EXTENSION unaccent IS 'text search dictionary that removes accents';


--
-- Name: vector; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA public;


--
-- Name: EXTENSION vector; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON EXTENSION vector IS 'vector data type and ivfflat and hnsw access methods';


--
-- Name: ProjectTaskPriority; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."ProjectTaskPriority" AS ENUM (
    'LOW',
    'MEDIUM',
    'HIGH',
    'URGENT'
);


--
-- Name: bump_contribution_evaluation_version(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.bump_contribution_evaluation_version() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE pid uuid; row_data jsonb;
BEGIN
  row_data := CASE WHEN TG_OP='DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
  IF TG_TABLE_NAME='contribution_participants' THEN
    SELECT project_id INTO pid FROM project_contribution_proposals WHERE id=(row_data->>'proposal_id')::uuid;
  ELSE pid := (row_data->>'project_id')::uuid;
  END IF;
  IF pid IS NOT NULL AND EXISTS(SELECT 1 FROM projects WHERE id=pid) THEN
    INSERT INTO contribution_evaluation_states(project_id,version) VALUES(pid,1)
    ON CONFLICT(project_id) DO UPDATE SET version=contribution_evaluation_states.version+1;
  END IF;
  RETURN NULL;
END $$;


--
-- Name: capture_project_membership_period(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.capture_project_membership_period() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
 IF TG_OP='DELETE' THEN
   UPDATE project_membership_periods SET left_at=GREATEST(now(),joined_at) WHERE project_id=OLD.project_id AND user_id=OLD.user_id AND left_at IS NULL;
   RETURN OLD;
 END IF;
 IF TG_OP='UPDATE' AND (NEW.project_id<>OLD.project_id OR NEW.user_id<>OLD.user_id) THEN RAISE EXCEPTION 'Membership identity is immutable'; END IF;
 IF TG_OP='INSERT' OR (TG_OP='UPDATE' AND OLD.status<>'ACTIVE' AND NEW.status='ACTIVE') THEN
   IF NEW.status='ACTIVE' THEN INSERT INTO project_membership_periods(project_id,user_id,joined_at,provenance) VALUES(NEW.project_id,NEW.user_id,CASE WHEN TG_OP='INSERT' THEN NEW.joined_at ELSE now() END,'RECORDED') ON CONFLICT(project_id,user_id) WHERE left_at IS NULL DO NOTHING; END IF;
 ELSIF OLD.status='ACTIVE' AND NEW.status<>'ACTIVE' THEN
   UPDATE project_membership_periods SET left_at=GREATEST(now(),joined_at) WHERE project_id=NEW.project_id AND user_id=NEW.user_id AND left_at IS NULL;
 END IF;
 RETURN NEW;
END $$;


--
-- Name: check_mentor_assignment_position(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.check_mentor_assignment_position() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
 IF TG_OP='UPDATE' AND (NEW.project_id<>OLD.project_id OR NEW.mentor_user_id<>OLD.mentor_user_id OR NEW.source_request_id<>OLD.source_request_id) THEN
  RAISE EXCEPTION 'Mentorship consent identity is immutable' USING ERRCODE='23514';
 END IF;
 IF NEW.status='ACTIVE' AND (TG_OP='INSERT' OR OLD.status IS DISTINCT FROM NEW.status OR OLD.mentor_role IS DISTINCT FROM NEW.mentor_role) THEN
  PERFORM id FROM projects WHERE id=NEW.project_id FOR UPDATE;
  IF NOT EXISTS(SELECT 1 FROM mentorship_requests q WHERE q.id=NEW.source_request_id AND q.project_id=NEW.project_id
    AND q.mentor_user_id=NEW.mentor_user_id AND q.status='ACCEPTED'
    AND (TG_OP='UPDATE' OR NEW.mentor_role='UNASSIGNED' OR q.mentor_role=NEW.mentor_role)) THEN
   RAISE EXCEPTION 'Active assignment requires matching accepted consent' USING ERRCODE='23514';
  END IF;
  IF (SELECT count(*) FROM mentor_relationships WHERE project_id=NEW.project_id AND status='ACTIVE' AND id<>NEW.id)>=2 THEN
   RAISE EXCEPTION 'At most two active mentors' USING ERRCODE='23514';
  END IF;
  IF NEW.mentor_role<>'UNASSIGNED' AND EXISTS(SELECT 1 FROM mentorship_requests WHERE project_id=NEW.project_id AND mentor_role=NEW.mentor_role AND status='PENDING') THEN
   RAISE EXCEPTION 'Review historical competing invitations before assigning this role' USING ERRCODE='23514';
  END IF;
 END IF;
 RETURN NEW;
END $$;


--
-- Name: check_project_owner_membership(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.check_project_owner_membership() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE target UUID;
DECLARE targets UUID[];
BEGIN
  IF TG_TABLE_NAME = 'projects' THEN targets := ARRAY[NEW.id];
  ELSIF TG_OP = 'DELETE' THEN targets := ARRAY[OLD.project_id];
  ELSIF TG_OP = 'UPDATE' THEN targets := ARRAY[OLD.project_id, NEW.project_id];
  ELSE targets := ARRAY[NEW.project_id];
  END IF;
  FOREACH target IN ARRAY targets LOOP
    IF EXISTS(SELECT 1 FROM projects p WHERE p.id = target AND NOT EXISTS (
      SELECT 1 FROM project_members m WHERE m.project_id = p.id AND m.user_id = p.owner_id
        AND m.role = 'OWNER' AND m.status = 'ACTIVE'
    )) THEN RAISE EXCEPTION 'Project requires an active canonical owner' USING ERRCODE = '23514'; END IF;
  END LOOP;
  RETURN NULL;
END $$;


--
-- Name: clear_disabled_account_evidence(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.clear_disabled_account_evidence() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF (NEW.account_status <> 'ACTIVE' OR NOT NEW.is_active) AND (OLD.account_status = 'ACTIVE' AND OLD.is_active) THEN
    INSERT INTO verification_evidence_deletions(storage_key,user_id)
      SELECT evidence_storage_key,user_id FROM verification_evidence WHERE user_id = NEW.id AND evidence_storage_key IS NOT NULL ON CONFLICT DO NOTHING;
    UPDATE verification_evidence SET evidence_storage_key=NULL,evidence_file_name=NULL,evidence_mime_type=NULL,evidence_size_bytes=NULL,
      status=CASE WHEN status IN ('PENDING','NEEDS_MORE_INFORMATION') THEN 'INVALIDATED' ELSE status END,
      reviewed_at=CASE WHEN status IN ('PENDING','NEEDS_MORE_INFORMATION') THEN now() ELSE reviewed_at END
      WHERE user_id=NEW.id;
  END IF;
  RETURN NEW;
END $$;


--
-- Name: clear_disabled_account_evidence_entry_notes(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.clear_disabled_account_evidence_entry_notes() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF (NEW.account_status <> 'ACTIVE' OR NOT NEW.is_active) AND (OLD.account_status = 'ACTIVE' AND OLD.is_active) THEN
    UPDATE verification_evidence_sources SET additional_explanation=NULL,mime_type=NULL
    WHERE request_id IN (SELECT id FROM verification_evidence WHERE user_id=NEW.id);
  END IF;
  RETURN NEW;
END $$;


--
-- Name: clear_disabled_account_source_evidence(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.clear_disabled_account_source_evidence() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF (NEW.account_status <> 'ACTIVE' OR NOT NEW.is_active) AND (OLD.account_status = 'ACTIVE' AND OLD.is_active) THEN
    INSERT INTO verification_evidence_deletions(storage_key,user_id)
    SELECT s.storage_key,NEW.id FROM verification_evidence_sources s JOIN verification_evidence v ON v.id=s.request_id
    WHERE v.user_id=NEW.id AND s.storage_key IS NOT NULL ON CONFLICT(storage_key) DO NOTHING;
    UPDATE verification_evidence_sources SET storage_key=NULL,file_name=NULL,size_bytes=NULL,reviewer_note=NULL
    WHERE request_id IN (SELECT id FROM verification_evidence WHERE user_id=NEW.id);
  END IF;
  RETURN NEW;
END $$;


--
-- Name: enforce_allocation_lifecycle_boundary(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.enforce_allocation_lifecycle_boundary() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
 IF TG_OP='INSERT' THEN
   IF NEW.status<>'DRAFT' OR NEW.submitted_at IS NOT NULL OR NEW.finalized_at IS NOT NULL THEN
     RAISE EXCEPTION 'New allocation revisions must be unsubmitted drafts';
   END IF;
 ELSIF OLD.status='DRAFT' AND NEW.status NOT IN ('DRAFT','AWAITING_APPROVAL') THEN
   RAISE EXCEPTION 'Drafts must enter the approval workflow';
 END IF;
 IF NEW.status='DRAFT' AND (NEW.submitted_at IS NOT NULL OR NEW.finalized_at IS NOT NULL) THEN
   RAISE EXCEPTION 'Drafts cannot carry submission or finalization evidence';
 END IF;
 IF NEW.status<>'DRAFT' AND NEW.submitted_at IS NULL THEN
   RAISE EXCEPTION 'Allocation lifecycle requires submission evidence';
 END IF;
 IF (NEW.status IN ('FINALIZED','SUPERSEDED')) IS DISTINCT FROM (NEW.finalized_at IS NOT NULL) THEN
   RAISE EXCEPTION 'Finalization evidence must match allocation status';
 END IF;
 RETURN NEW;
END $$;


--
-- Name: enforce_screening_slot_capacity(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.enforce_screening_slot_capacity() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE r screening_rounds%ROWTYPE; target_count int; occupied int;
BEGIN
  IF NOT NEW.active THEN RETURN NEW; END IF;
  SELECT * INTO r FROM screening_rounds WHERE id = NEW.round_id FOR UPDATE;
  IF COALESCE((r.settings->>'workflowVersion')::int, 0) < 6 OR r.settings->>'reviewMode' = 'COLLABORATIVE' THEN RETURN NEW; END IF;
  target_count := (r.settings->>'requiredReviewers')::int;
  IF target_count IS NULL OR (r.settings->>'reviewMode' = 'SIMPLE' AND target_count <> 1)
    OR (r.settings->>'reviewMode' <> 'SIMPLE' AND target_count <> 2) THEN
    RAISE EXCEPTION 'Invalid ordinary reviewer capacity' USING ERRCODE = '23514';
  END IF;
  SELECT count(*) INTO occupied FROM screening_assignments a
    WHERE a.round_id = NEW.round_id AND a.id <> NEW.id AND a.active
      AND (a.submitted_at IS NOT NULL OR a.due_at IS NULL OR a.due_at > clock_timestamp());
  IF (NEW.submitted_at IS NOT NULL OR NEW.due_at IS NULL OR NEW.due_at > clock_timestamp()) AND occupied >= target_count THEN
    RAISE EXCEPTION 'Ordinary reviewer slots are full' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;


--
-- Name: forum_posts_research_community_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.forum_posts_research_community_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF NEW."research_community_id" IS NOT NULL AND EXISTS (
    SELECT 1 FROM "communities" WHERE "id" = NEW."research_community_id" AND "is_forum_category"
  ) THEN
    RAISE EXCEPTION 'forum_posts.research_community_id must reference a research community, not a forum category'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;


--
-- Name: guard_mentor_candidate(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.guard_mentor_candidate() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE pid uuid;
BEGIN
 SELECT project_id INTO pid FROM mentor_invitation_plans WHERE id=NEW.plan_id;
 PERFORM id FROM projects WHERE id=pid FOR UPDATE;
 IF TG_OP='UPDATE' AND (OLD.plan_id<>NEW.plan_id OR OLD.mentor_user_id<>NEW.mentor_user_id OR
   (OLD.status='INVITED' AND (NEW.mentor_role<>OLD.mentor_role OR NEW.status NOT IN (OLD.status,'REMOVED') OR NEW.priority<>OLD.priority))) THEN
  RAISE EXCEPTION 'Sent candidate identity and role are immutable' USING ERRCODE='23514';
 END IF;
 IF NEW.status<>'REMOVED' AND (SELECT count(*) FROM mentor_candidates WHERE plan_id=NEW.plan_id AND status<>'REMOVED' AND id<>NEW.id)>=4 THEN
  RAISE EXCEPTION 'At most four distinct candidates per plan' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;


--
-- Name: guard_mentor_reservation(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.guard_mentor_reservation() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
  terms_confirmation_allowed BOOLEAN := false;
BEGIN
  PERFORM id FROM projects WHERE id = NEW.project_id FOR UPDATE;
  IF TG_OP = 'UPDATE' AND NEW.terms_snapshot IS DISTINCT FROM OLD.terms_snapshot THEN
    IF OLD.status = 'PENDING' AND NEW.status = 'ACCEPTED'
      AND OLD.direction = 'PROJECT_TO_LECTURER'
      AND jsonb_typeof(NEW.terms_snapshot) = 'object'
      AND NOT COALESCE(OLD.terms_snapshot ? 'needConfirmations', false)
      AND jsonb_typeof(NEW.terms_snapshot->'needConfirmations') = 'array'
    THEN
      IF jsonb_array_length(NEW.terms_snapshot->'needConfirmations') BETWEEN 1 AND 16
        AND NOT EXISTS (
          SELECT 1 FROM jsonb_array_elements(NEW.terms_snapshot->'needConfirmations') c
          WHERE jsonb_typeof(c) IS DISTINCT FROM 'object'
            OR jsonb_typeof(c->'needId') IS DISTINCT FROM 'string'
            OR char_length(btrim(c->>'needId')) NOT BETWEEN 1 AND 200
            OR jsonb_typeof(c->'needTitle') IS DISTINCT FROM 'string'
            OR char_length(btrim(c->>'needTitle')) NOT BETWEEN 1 AND 160
            OR COALESCE(c->>'response', '') NOT IN ('CAN_SUPPORT', 'NEEDS_DISCUSSION', 'OUTSIDE_SCOPE')
        )
        AND (SELECT count(DISTINCT c->>'needId') FROM jsonb_array_elements(NEW.terms_snapshot->'needConfirmations') c)
          = jsonb_array_length(NEW.terms_snapshot->'needConfirmations')
      THEN
        IF OLD.terms_snapshot IS NULL OR OLD.terms_snapshot = 'null'::jsonb THEN
          terms_confirmation_allowed :=
            NEW.terms_snapshot->>'proposalKind' = 'INVITATION'
            AND NEW.terms_snapshot->'supportAreas' = '[]'::jsonb
            AND NEW.terms_snapshot->>'consentActorId' = NEW.mentor_user_id::text
            AND (NEW.terms_snapshot->>'consentConfirmedAt')::timestamptz = NEW.responded_at
            AND NEW.terms_snapshot - ARRAY['proposalKind', 'supportAreas', 'consentActorId', 'consentConfirmedAt', 'needConfirmations'] = '{}'::jsonb;
        ELSE
          terms_confirmation_allowed := NEW.terms_snapshot - 'needConfirmations' = OLD.terms_snapshot;
        END IF;
      END IF;
    END IF;
  END IF;
  IF TG_OP = 'UPDATE' AND (
    NEW.project_id <> OLD.project_id OR NEW.mentor_user_id <> OLD.mentor_user_id OR
    NEW.mentor_role <> OLD.mentor_role OR NEW.requested_by <> OLD.requested_by OR
    NEW.direction <> OLD.direction OR NEW.message IS DISTINCT FROM OLD.message OR
    NEW.invitation_snapshot IS DISTINCT FROM OLD.invitation_snapshot OR
    (NEW.terms_snapshot IS DISTINCT FROM OLD.terms_snapshot AND NOT COALESCE(terms_confirmation_allowed, false)) OR
    NEW.proposal_version <> OLD.proposal_version OR NEW.previous_request_id IS DISTINCT FROM OLD.previous_request_id OR
    NEW.candidate_id IS DISTINCT FROM OLD.candidate_id OR NEW.reservation_enforced <> OLD.reservation_enforced
  ) THEN
    RAISE EXCEPTION 'Sent invitation content and role are immutable' USING ERRCODE = '23514';
  END IF;
  IF NEW.status = 'PENDING' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status) THEN
    IF NEW.candidate_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM mentor_candidates c JOIN mentor_invitation_plans p ON p.id = c.plan_id
      WHERE c.id = NEW.candidate_id AND p.project_id = NEW.project_id AND p.status = 'ACTIVE'
        AND c.mentor_user_id = NEW.mentor_user_id AND (NEW.mentor_role = 'UNASSIGNED' OR c.mentor_role = NEW.mentor_role) AND c.status = 'PLANNED'
    ) THEN
      RAISE EXCEPTION 'Candidate must match this project and lecturer' USING ERRCODE = '23514';
    END IF;
    IF NEW.mentor_role <> 'UNASSIGNED' AND (
      NOT NEW.reservation_enforced OR
      EXISTS (SELECT 1 FROM mentorship_requests WHERE project_id = NEW.project_id AND mentor_role = NEW.mentor_role AND status = 'PENDING' AND id <> NEW.id) OR
      EXISTS (SELECT 1 FROM mentor_relationships WHERE project_id = NEW.project_id AND mentor_role = NEW.mentor_role AND status = 'ACTIVE')
    ) THEN
      RAISE EXCEPTION 'Mentor role is already reserved or assigned' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;


--
-- Name: immutable_allocation_revision(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.immutable_allocation_revision() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (
      SELECT 1 FROM "allocation_periods" ap
      JOIN "projects" p ON p.id = ap.project_id
      WHERE ap.id = OLD.period_id
        AND p.deleted_at IS NOT NULL
        AND p.purge_at IS NOT NULL
        AND p.purge_at <= now()
    ) THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'Allocation revisions cannot be deleted';
  END IF;
  IF OLD.submitted_at IS NOT NULL THEN
    IF (to_jsonb(NEW)-ARRAY['status','finalized_at','finalized_by_id']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','finalized_at','finalized_by_id']) THEN
      RAISE EXCEPTION 'Submitted allocation payload is immutable';
    END IF;
    IF OLD.finalized_by_id IS NOT NULL AND NEW.finalized_by_id IS DISTINCT FROM OLD.finalized_by_id THEN
      RAISE EXCEPTION 'Submitted allocation payload is immutable';
    END IF;
    IF OLD.status IN ('FINALIZED', 'SUPERSEDED', 'DISPUTED') AND NEW.status <> OLD.status THEN
      IF NOT (OLD.status = 'FINALIZED' AND NEW.status = 'SUPERSEDED') THEN
        RAISE EXCEPTION 'Terminal allocation revision status cannot transition';
      END IF;
    END IF;
    IF OLD.status = 'AWAITING_APPROVAL' AND NEW.status NOT IN ('AWAITING_APPROVAL', 'DISPUTED', 'FINALIZED') THEN
      RAISE EXCEPTION 'Submitted allocation revision cannot revert to draft';
    END IF;
  END IF;
  IF NEW.status <> 'DRAFT' AND NEW.submitted_at IS NULL THEN
    RAISE EXCEPTION 'Submitted allocation revision requires submitted_at';
  END IF;
  IF NEW.status = 'FINALIZED' AND NEW.finalized_at IS NULL THEN
    RAISE EXCEPTION 'Finalized allocation revision requires finalized_at';
  END IF;
  IF NEW.status <> 'FINALIZED' AND NEW.status <> 'SUPERSEDED' AND (NEW.finalized_at IS NOT NULL OR NEW.finalized_by_id IS NOT NULL) THEN
    RAISE EXCEPTION 'Unfinalized allocation revision cannot set finalized_at';
  END IF;
  RETURN NEW;
END $$;


--
-- Name: immutable_contribution_history(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.immutable_contribution_history() RETURNS trigger
    LANGUAGE plpgsql
    AS $$ BEGIN RAISE EXCEPTION 'Review and revision history is append only'; END $$;


--
-- Name: immutable_unaccent(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.immutable_unaccent(text) RETURNS text
    LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
    AS $_$ SELECT public.unaccent('public.unaccent'::regdictionary, $1) $_$;


--
-- Name: invalidate_disabled_account_staged_evidence(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.invalidate_disabled_account_staged_evidence() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF (NEW.account_status <> 'ACTIVE' OR NOT NEW.is_active) THEN
    UPDATE verification_evidence_deletions SET not_before = CURRENT_TIMESTAMP
    WHERE storage_key IN (SELECT storage_key FROM verification_evidence_uploads WHERE user_id=NEW.id AND consumed_at IS NULL);
    DELETE FROM verification_evidence_uploads WHERE user_id=NEW.id;
    UPDATE verification_evidence SET metadata=metadata-'identityBindingReference'-'identityBindingMethod'
    WHERE user_id=NEW.id;
  END IF;
  RETURN NEW;
END $$;


--
-- Name: invalidate_paper_knowledge(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.invalidate_paper_knowledge() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF ROW(NEW.title, NEW.abstract_text, NEW.pdf_path, NEW.open_access_url, NEW.uploaded_at)
     IS DISTINCT FROM ROW(OLD.title, OLD.abstract_text, OLD.pdf_path, OLD.open_access_url, OLD.uploaded_at) THEN
    NEW.ai_analysis := NULL;
    UPDATE paper_documents SET status = 'queued', indexing_token = NULL, updated_at = NOW(), error_message = NULL WHERE paper_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;


--
-- Name: lumigap_text_array_to_string(text[], text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.lumigap_text_array_to_string(values_to_join text[], separator text) RETURNS text
    LANGUAGE sql IMMUTABLE PARALLEL SAFE
    RETURN array_to_string(values_to_join, separator);


--
-- Name: manuscript_append_only(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.manuscript_append_only() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF TG_TABLE_NAME = 'manuscript_snapshots' AND EXISTS (
      SELECT 1 FROM "projects" p
      WHERE p.id = OLD.project_id
        AND p.deleted_at IS NOT NULL
        AND p.purge_at IS NOT NULL
        AND p.purge_at <= now()
    ) THEN
      RETURN OLD;
    ELSIF TG_TABLE_NAME = 'manuscript_snapshot_assets' AND EXISTS (
      SELECT 1 FROM "manuscript_snapshots" ms
      JOIN "projects" p ON p.id = ms.project_id
      WHERE ms.id = OLD.snapshot_id
        AND p.deleted_at IS NOT NULL
        AND p.purge_at IS NOT NULL
        AND p.purge_at <= now()
    ) THEN
      RETURN OLD;
    ELSIF TG_TABLE_NAME = 'manuscript_updates' AND EXISTS (
      SELECT 1 FROM "manuscript_files" mf
      JOIN "draft_workspaces" dw ON dw.id = mf.workspace_id
      JOIN "projects" p ON p.id = dw.project_id
      WHERE mf.id = OLD.file_id
        AND p.deleted_at IS NOT NULL
        AND p.purge_at IS NOT NULL
        AND p.purge_at <= now()
    ) THEN
      RETURN OLD;
    END IF;
  END IF;
  RAISE EXCEPTION 'Manuscript history is append-only';
END $$;


--
-- Name: manuscript_file_identity_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.manuscript_file_identity_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF NEW.id <> OLD.id OR NEW.workspace_id <> OLD.workspace_id OR NEW.kind <> OLD.kind THEN
    RAISE EXCEPTION 'Manuscript file identity is immutable';
  END IF;
  RETURN NEW;
END $$;


--
-- Name: manuscript_live_main_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.manuscript_live_main_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF EXISTS(SELECT 1 FROM draft_workspaces WHERE main_file_id=OLD.id) AND
     (TG_OP='DELETE' OR NEW.deleted_at IS NOT NULL OR NEW.path NOT LIKE '%.tex') THEN
    RAISE EXCEPTION 'Set another main LaTeX file before removing this source';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;


--
-- Name: manuscript_main_file_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.manuscript_main_file_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF NEW.main_file_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM manuscript_files f WHERE f.id=NEW.main_file_id AND f.workspace_id=NEW.id AND f.kind='TEXT' AND f.deleted_at IS NULL AND f.path LIKE '%.tex') THEN
    RAISE EXCEPTION 'Main file must be a live LaTeX file of this manuscript';
  END IF;
  RETURN NEW;
END $$;


--
-- Name: prevent_audit_row_mutation(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.prevent_audit_row_mutation() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF TG_TABLE_NAME = 'audit_logs'
     AND TG_OP = 'UPDATE'
     AND OLD.user_id IS NOT NULL
     AND NEW.user_id IS NULL
     AND NOT EXISTS (SELECT 1 FROM "users" WHERE "id" = OLD.user_id)
     AND (to_jsonb(OLD) - ARRAY['user_id', 'updated_at']) IS NOT DISTINCT FROM (to_jsonb(NEW) - ARRAY['user_id', 'updated_at']) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Audit and activity rows cannot be modified in place';
END $$;


--
-- Name: protect_allocation_share(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.protect_allocation_share() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
 IF TG_OP<>'INSERT' AND EXISTS(SELECT 1 FROM allocation_revisions WHERE id=OLD.revision_id AND submitted_at IS NOT NULL) THEN RAISE EXCEPTION 'Submitted shares are immutable'; END IF;
 IF TG_OP<>'DELETE' AND EXISTS(SELECT 1 FROM allocation_revisions WHERE id=NEW.revision_id AND submitted_at IS NOT NULL) THEN RAISE EXCEPTION 'Submitted shares are immutable'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;


--
-- Name: protect_analysis_set_delete(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.protect_analysis_set_delete() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF OLD.entity_kind = 'ANALYSIS_SET' THEN
    IF EXISTS (
      SELECT 1 FROM "projects" p
      WHERE p.id = OLD.project_id
        AND p.deleted_at IS NOT NULL
        AND p.purge_at IS NOT NULL
        AND p.purge_at <= now()
    ) THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'Analysis sets are immutable';
  END IF;
  RETURN OLD;
END $$;


--
-- Name: protect_completed_writing_report(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.protect_completed_writing_report() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF TG_OP = 'DELETE' AND EXISTS (
    SELECT 1 FROM "projects" p
    WHERE p.id = OLD.project_id
      AND p.deleted_at IS NOT NULL
      AND p.purge_at IS NOT NULL
      AND p.purge_at <= now()
  ) THEN
    RETURN OLD;
  END IF;
  IF OLD.status = 'COMPLETED' THEN
    RAISE EXCEPTION 'Completed writing reports are immutable';
  END IF;
  RETURN NEW;
END $$;


--
-- Name: protect_manuscript_attribution_records(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.protect_manuscript_attribution_records() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF TG_OP = 'DELETE' AND EXISTS (
    SELECT 1 FROM "projects" p
    WHERE p.id = OLD.project_id
      AND p.deleted_at IS NOT NULL
      AND p.purge_at IS NOT NULL
      AND p.purge_at <= now()
  ) THEN
    RETURN OLD;
  END IF;
  IF TG_OP = 'DELETE' OR TG_TABLE_NAME = 'manuscript_attribution_decisions' THEN
    RAISE EXCEPTION 'Manuscript attribution history is append-only';
  END IF;
  IF (to_jsonb(OLD) - ARRAY['status', 'verified_at']) IS DISTINCT FROM (to_jsonb(NEW) - ARRAY['status', 'verified_at']) THEN
    RAISE EXCEPTION 'Manuscript attribution snapshot payload is immutable';
  END IF;
  RETURN NEW;
END $$;


--
-- Name: protect_manuscript_integrity_record(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.protect_manuscript_integrity_record() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN RAISE EXCEPTION 'Integrity accountability records are append-only; use the privacy retention process'; END $$;


--
-- Name: protect_mentor_access_history(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.protect_mentor_access_history() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF TG_OP = 'DELETE' AND EXISTS (
    SELECT 1 FROM "projects" p
    WHERE p.id = OLD.project_id
      AND p.deleted_at IS NOT NULL
      AND p.purge_at IS NOT NULL
      AND p.purge_at <= now()
  ) THEN
    RETURN OLD;
  END IF;
  IF TG_OP = 'DELETE' OR TG_TABLE_NAME = 'mentor_access_events' THEN
    RAISE EXCEPTION 'Mentor history must be retained';
  END IF;
  IF TG_TABLE_NAME = 'mentor_resource_shares' THEN
    IF (to_jsonb(OLD) - ARRAY['revoked_at','access_mode']) IS DISTINCT FROM (to_jsonb(NEW) - ARRAY['revoked_at','access_mode']) THEN
      RAISE EXCEPTION 'Published content is immutable';
    END IF;
  ELSIF TG_TABLE_NAME = 'mentor_feedback' THEN
    IF (to_jsonb(OLD) - ARRAY['status','version','handled_by_id','handled_at','response','resulting_revision_ref'])
       IS DISTINCT FROM (to_jsonb(NEW) - ARRAY['status','version','handled_by_id','handled_at','response','resulting_revision_ref']) THEN
      RAISE EXCEPTION 'Feedback content is immutable';
    END IF;
  ELSIF TG_TABLE_NAME = 'mentor_agreements' THEN
    IF OLD.status <> 'PROPOSED' OR (to_jsonb(OLD) - ARRAY['status','responded_by_id','responded_at'])
       IS DISTINCT FROM (to_jsonb(NEW) - ARRAY['status','responded_by_id','responded_at']) THEN
      RAISE EXCEPTION 'Agreement proposal is immutable';
    END IF;
  END IF;
  RETURN NEW;
END $$;


--
-- Name: protect_mentorship_application_history(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.protect_mentorship_application_history() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
 RAISE EXCEPTION 'Mentorship application history must be retained';
END $$;


--
-- Name: protect_research_evidence_ledger(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.protect_research_evidence_ledger() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF TG_OP = 'DELETE' AND EXISTS (
    SELECT 1 FROM "projects" p
    WHERE p.id = OLD.project_id
      AND p.deleted_at IS NOT NULL
      AND p.purge_at IS NOT NULL
      AND p.purge_at <= now()
  ) THEN
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE'
     AND OLD.actor_id IS NOT NULL
     AND NEW.actor_id IS NULL
     AND NOT EXISTS (SELECT 1 FROM "users" WHERE "id" = OLD.actor_id)
     AND (to_jsonb(OLD) - 'actor_id') IS NOT DISTINCT FROM (to_jsonb(NEW) - 'actor_id') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Research evidence ledger is append-only';
END $$;


--
-- Name: protect_research_integrity_records(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.protect_research_integrity_records() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF TG_OP = 'DELETE' AND EXISTS (
    SELECT 1 FROM "projects" p
    WHERE p.id = OLD.project_id
      AND p.deleted_at IS NOT NULL
      AND p.purge_at IS NOT NULL
      AND p.purge_at <= now()
  ) THEN
    RETURN OLD;
  END IF;
  IF TG_OP = 'DELETE' OR TG_TABLE_NAME = 'research_integrity_events' THEN
    RAISE EXCEPTION 'Research integrity history is append-only';
  END IF;
  IF (to_jsonb(OLD) - ARRAY['status', 'preserved_snapshot', 'containment_actions', 'escalated_at', 'resolved_at', 'resolved_by_id', 'resolution_summary', 'updated_at'])
     IS DISTINCT FROM (to_jsonb(NEW) - ARRAY['status', 'preserved_snapshot', 'containment_actions', 'escalated_at', 'resolved_at', 'resolved_by_id', 'resolution_summary', 'updated_at']) THEN
    RAISE EXCEPTION 'Integrity case core allegation fields are immutable';
  END IF;
  RETURN NEW;
END $$;


--
-- Name: protect_screening_ai_result(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.protect_screening_ai_result() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN IF OLD.status='COMPLETED' THEN RAISE EXCEPTION 'Completed AI screening suggestions are immutable'; END IF; RETURN NEW; END $$;


--
-- Name: protect_screening_record(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.protect_screening_record() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF TG_OP = 'DELETE' AND EXISTS (
    SELECT 1 FROM "projects" p
    WHERE p.id = OLD.project_id
      AND p.deleted_at IS NOT NULL
      AND p.purge_at IS NOT NULL
      AND p.purge_at <= now()
  ) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Screening history is append-only';
END $$;


--
-- Name: protect_workspace_revision_update(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.protect_workspace_revision_update() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN RAISE EXCEPTION 'Workspace revisions are immutable; append a new revision' USING ERRCODE='23514'; END;
$$;


--
-- Name: queue_verification_evidence_deletion(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.queue_verification_evidence_deletion() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF OLD.evidence_storage_key IS NOT NULL THEN
    INSERT INTO verification_evidence_deletions(storage_key,user_id) VALUES (OLD.evidence_storage_key,OLD.user_id) ON CONFLICT DO NOTHING;
  END IF;
  RETURN OLD;
END $$;


--
-- Name: queue_verification_request_sources(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.queue_verification_request_sources() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  INSERT INTO verification_evidence_deletions(storage_key,user_id)
  SELECT storage_key,OLD.user_id FROM verification_evidence_sources WHERE request_id=OLD.id AND storage_key IS NOT NULL
  ON CONFLICT(storage_key) DO NOTHING;
  RETURN OLD;
END $$;


--
-- Name: queue_verification_source_deletion(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.queue_verification_source_deletion() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF OLD.storage_key IS NOT NULL THEN
    INSERT INTO verification_evidence_deletions(storage_key,user_id)
    SELECT OLD.storage_key,v.user_id FROM verification_evidence v WHERE v.id=OLD.request_id
    ON CONFLICT(storage_key) DO NOTHING;
  END IF;
  RETURN OLD;
END $$;


--
-- Name: validate_allocation_consensus(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.validate_allocation_consensus() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE shares_count integer; roster_count integer;
BEGIN
 IF NEW.status IN ('AWAITING_APPROVAL','FINALIZED') THEN
   SELECT count(*) INTO shares_count FROM allocation_shares WHERE revision_id=NEW.id;
   roster_count=jsonb_array_length(NEW.roster);
   IF roster_count=0 OR shares_count<>roster_count OR (SELECT count(DISTINCT p->>'id') FROM jsonb_array_elements(NEW.roster) p)<>roster_count THEN RAISE EXCEPTION 'Allocation roster is incomplete'; END IF;
   IF EXISTS(SELECT 1 FROM jsonb_array_elements(NEW.roster) p WHERE NOT EXISTS(SELECT 1 FROM allocation_shares s WHERE s.revision_id=NEW.id AND s.user_id::text=p->>'id')) THEN RAISE EXCEPTION 'Allocation roster/share mismatch'; END IF;
   IF (SELECT coalesce(sum(basis_points),0) FROM allocation_shares WHERE revision_id=NEW.id)<>10000 THEN RAISE EXCEPTION 'Allocation shares must total 10000'; END IF;
   IF length(trim(NEW.rationale))<20 OR NEW.submitted_at IS NULL THEN RAISE EXCEPTION 'Allocation requires submission and rationale'; END IF;
   IF EXISTS(SELECT 1 FROM allocation_shares WHERE revision_id=NEW.id AND basis_points=0 AND length(trim(rationale))<10) THEN RAISE EXCEPTION 'Zero shares require rationale'; END IF;
 END IF;
 IF NEW.status='FINALIZED' AND OLD.status<>'FINALIZED' THEN
   IF OLD.status<>'AWAITING_APPROVAL' OR NEW.finalized_at IS NULL OR (SELECT count(*) FROM allocation_approvals WHERE revision_id=NEW.id AND decision='APPROVE')<>roster_count OR EXISTS(SELECT 1 FROM allocation_approvals WHERE revision_id=NEW.id AND decision<>'APPROVE') THEN RAISE EXCEPTION 'Unanimous exact-revision consent is required'; END IF;
 END IF;
 RETURN NEW;
END $$;


--
-- Name: validate_allocation_decision(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.validate_allocation_decision() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM allocation_revisions r WHERE r.id=NEW.revision_id AND r.status='AWAITING_APPROVAL' AND r.submitted_at IS NOT NULL) THEN RAISE EXCEPTION 'Only awaiting revisions accept decisions'; END IF;
 RETURN NEW;
END $$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: _prisma_migrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public._prisma_migrations (
    id character varying(36) NOT NULL,
    checksum character varying(64) NOT NULL,
    finished_at timestamp with time zone,
    migration_name character varying(255) NOT NULL,
    logs text,
    rolled_back_at timestamp with time zone,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    applied_steps_count integer DEFAULT 0 NOT NULL
);


--
-- Name: academic_email_verification_challenges; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.academic_email_verification_challenges (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    user_id uuid NOT NULL,
    email character varying(320) NOT NULL,
    code_hash text NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    max_attempts integer DEFAULT 5 NOT NULL,
    expires_at timestamp(6) with time zone NOT NULL,
    consumed_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    sent_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: academic_external_identities; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.academic_external_identities (
    id uuid NOT NULL,
    profile_id uuid NOT NULL,
    provider character varying(40) NOT NULL,
    external_id character varying(200),
    profile_url text,
    status character varying(24) DEFAULT 'UNVERIFIED'::character varying NOT NULL,
    source character varying(24) DEFAULT 'SELF_ASSERTED'::character varying NOT NULL,
    linked_at timestamp(6) with time zone,
    verified_at timestamp(6) with time zone,
    "position" integer DEFAULT 0 NOT NULL
);


--
-- Name: academic_featured_works; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.academic_featured_works (
    id uuid NOT NULL,
    profile_id uuid NOT NULL,
    paper_id uuid,
    doi text,
    title text,
    year integer,
    source character varying(24) NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    kind character varying(32) DEFAULT 'PAPER'::character varying NOT NULL,
    project_id uuid,
    submission_id uuid,
    report_id uuid,
    gap_id uuid,
    CONSTRAINT academic_featured_work_target_check CHECK ((num_nonnulls(paper_id, project_id, submission_id, report_id, gap_id) <= 1))
);


--
-- Name: academic_identity_links; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.academic_identity_links (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    provider character varying(32) NOT NULL,
    label character varying(120),
    identifier character varying(255),
    profile_url text,
    connection_method character varying(24) DEFAULT 'MANUAL'::character varying NOT NULL,
    status character varying(24) DEFAULT 'SELF_DECLARED'::character varying NOT NULL,
    visibility character varying(24) DEFAULT 'PUBLIC'::character varying NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    verification_status character varying(24) DEFAULT 'UNVERIFIED'::character varying NOT NULL,
    CONSTRAINT academic_identity_links_connected_identifier_required CHECK ((((verification_status)::text <> 'PROVIDER_CONNECTED'::text) OR (identifier IS NOT NULL))),
    CONSTRAINT academic_identity_links_connection_method_check CHECK (((connection_method)::text = ANY ((ARRAY['MANUAL'::character varying, 'OAUTH'::character varying, 'SYSTEM'::character varying, 'ADMIN'::character varying])::text[]))),
    CONSTRAINT academic_identity_links_provider_check CHECK (((provider)::text = ANY ((ARRAY['ORCID'::character varying, 'OPENALEX'::character varying, 'GOOGLE_SCHOLAR'::character varying, 'SEMANTIC_SCHOLAR'::character varying, 'OTHER'::character varying])::text[]))),
    CONSTRAINT academic_identity_links_provider_connection_check CHECK ((((verification_status)::text <> 'PROVIDER_CONNECTED'::text) OR (((provider)::text = 'ORCID'::text) AND ((connection_method)::text = 'OAUTH'::text) AND ((status)::text = ANY ((ARRAY['CONNECTED'::character varying, 'LINKED'::character varying])::text[]))))),
    CONSTRAINT academic_identity_links_status_check CHECK (((status)::text = ANY ((ARRAY['SELF_DECLARED'::character varying, 'CONNECTED'::character varying, 'LINKED'::character varying, 'INVALID'::character varying])::text[]))),
    CONSTRAINT academic_identity_links_value_check CHECK (((identifier IS NOT NULL) OR (profile_url IS NOT NULL))),
    CONSTRAINT academic_identity_links_verification_status_check CHECK (((verification_status)::text = ANY ((ARRAY['UNVERIFIED'::character varying, 'PROVIDER_CONNECTED'::character varying])::text[]))),
    CONSTRAINT academic_identity_links_visibility_check CHECK (((visibility)::text = ANY ((ARRAY['PUBLIC'::character varying, 'REGISTERED_USERS'::character varying, 'PRIVATE'::character varying])::text[])))
);


--
-- Name: academic_profile_appeals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.academic_profile_appeals (
    id uuid NOT NULL,
    report_id uuid NOT NULL,
    appellant_id uuid NOT NULL,
    decision_version integer NOT NULL,
    reason character varying(3000) NOT NULL,
    evidence_links text[] DEFAULT '{}'::text[] NOT NULL,
    status character varying(24) DEFAULT 'SUBMITTED'::character varying NOT NULL,
    reviewed_by_id uuid,
    decision_reason character varying(2000),
    sole_admin_reason character varying(1000),
    version integer DEFAULT 1 NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    reviewed_at timestamp(6) with time zone,
    CONSTRAINT academic_profile_appeals_status_check CHECK (((status)::text = ANY ((ARRAY['SUBMITTED'::character varying, 'UPHELD'::character varying, 'OVERTURNED'::character varying])::text[])))
);


--
-- Name: academic_profile_handles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.academic_profile_handles (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    handle character varying(40) NOT NULL,
    user_id uuid NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL
);


--
-- Name: academic_profile_report_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.academic_profile_report_events (
    id uuid NOT NULL,
    report_id uuid NOT NULL,
    actor_id uuid NOT NULL,
    kind character varying(32) NOT NULL,
    message character varying(3000) NOT NULL,
    evidence_links text[] DEFAULT '{}'::text[] NOT NULL,
    internal_note character varying(2000),
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL
);


--
-- Name: academic_profile_reports; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.academic_profile_reports (
    id uuid NOT NULL,
    reporter_id uuid NOT NULL,
    target_user_id uuid NOT NULL,
    category character varying(40) NOT NULL,
    claim_scope character varying(24) NOT NULL,
    claim_record_id uuid,
    verification_request_id uuid,
    snapshot jsonb NOT NULL,
    description character varying(3000) NOT NULL,
    evidence_links text[] DEFAULT '{}'::text[] NOT NULL,
    status character varying(32) DEFAULT 'SUBMITTED'::character varying NOT NULL,
    assigned_to_id uuid,
    decision character varying(32),
    public_reason character varying(2000),
    version integer DEFAULT 1 NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    adverse_decision character varying(32),
    decision_version integer,
    claim_fingerprint character(64),
    CONSTRAINT academic_profile_reports_category_check CHECK (((category)::text = ANY ((ARRAY['IMPERSONATION'::character varying, 'FALSE_LECTURER_POSITION'::character varying, 'INCORRECT_AFFILIATION'::character varying, 'FRAUDULENT_CREDENTIALS'::character varying, 'MISATTRIBUTED_OUTPUTS'::character varying, 'OTHER'::character varying])::text[]))),
    CONSTRAINT academic_profile_reports_check CHECK ((reporter_id <> target_user_id)),
    CONSTRAINT academic_profile_reports_claim_scope_check CHECK (((claim_scope)::text = ANY ((ARRAY['PROFILE'::character varying, 'POSITION'::character varying, 'AFFILIATION'::character varying, 'OUTPUT'::character varying])::text[]))),
    CONSTRAINT academic_profile_reports_status_check CHECK (((status)::text = ANY ((ARRAY['SUBMITTED'::character varying, 'UNDER_REVIEW'::character varying, 'AWAITING_CLARIFICATION'::character varying, 'RESOLVED'::character varying, 'DISMISSED'::character varying])::text[]))),
    CONSTRAINT academic_profile_reports_version_check CHECK ((version > 0))
);


--
-- Name: academic_profiles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.academic_profiles (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    user_id uuid NOT NULL,
    public_handle character varying(40),
    cover_storage_key character varying(160),
    cover_updated_at timestamp(6) with time zone,
    profile_visibility character varying(24) DEFAULT 'PUBLIC'::character varying NOT NULL,
    headline character varying(180),
    biography text,
    academic_title character varying(80),
    affiliation_ror_id character varying(64),
    affiliation_department character varying(200),
    affiliation_position character varying(160),
    affiliation_start_year integer,
    institutional_email character varying(320),
    institutional_email_verified_at timestamp(6) with time zone,
    expertise_areas text[] DEFAULT ARRAY[]::text[],
    skills text[] DEFAULT ARRAY[]::text[],
    research_keywords text[] DEFAULT ARRAY[]::text[],
    support_availability jsonb DEFAULT '{}'::jsonb NOT NULL,
    review_availability jsonb DEFAULT '{}'::jsonb NOT NULL,
    verification_status character varying(32) DEFAULT 'SELF_DECLARED'::character varying NOT NULL,
    verification_requested_at timestamp(6) with time zone,
    verified_at timestamp(6) with time zone,
    verified_by_id uuid,
    rejected_at timestamp(6) with time zone,
    rejected_by_id uuid,
    rejection_reason text,
    verification_method character varying(120),
    verification_note text,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    primary_position character varying(40),
    identity_status character varying(24) DEFAULT 'NOT_SUBMITTED'::character varying NOT NULL,
    email_status character varying(24) DEFAULT 'NOT_SUBMITTED'::character varying NOT NULL,
    affiliation_status character varying(24) DEFAULT 'NOT_SUBMITTED'::character varying NOT NULL,
    position_status character varying(24) DEFAULT 'NOT_SUBMITTED'::character varying NOT NULL,
    orcid_status character varying(24) DEFAULT 'NOT_SUBMITTED'::character varying NOT NULL,
    onboarding_completed_at timestamp(6) with time zone,
    avatar_storage_key character varying(180),
    avatar_mime_type character varying(64),
    avatar_size_bytes integer,
    avatar_width integer,
    avatar_height integer,
    avatar_updated_at timestamp(6) with time zone,
    cover_mime_type character varying(64),
    cover_size_bytes integer,
    cover_width integer,
    cover_height integer,
    privacy_settings jsonb DEFAULT '{}'::jsonb NOT NULL,
    position_title character varying(160),
    position_category character varying(32) DEFAULT 'UNCLASSIFIED'::character varying NOT NULL,
    position_source character varying(24) DEFAULT 'PREDEFINED'::character varying NOT NULL,
    show_in_researcher_search boolean DEFAULT true NOT NULL,
    allow_collaboration_requests boolean DEFAULT true NOT NULL,
    academic_role character varying(24),
    role_verification_status character varying(24) DEFAULT 'SELF_DECLARED'::character varying NOT NULL,
    role_verification_method character varying(48),
    role_verified_at timestamp(6) with time zone,
    role_verified_by_id uuid,
    mentorship_email_enabled boolean DEFAULT true NOT NULL,
    notification_locale character varying(8) DEFAULT 'en'::character varying NOT NULL,
    research_specializations text[] DEFAULT ARRAY[]::text[] NOT NULL,
    research_classification jsonb DEFAULT '{}'::jsonb NOT NULL,
    academic_restriction_case_id uuid,
    CONSTRAINT academic_profiles_academic_role_check CHECK (((academic_role IS NULL) OR ((academic_role)::text = ANY ((ARRAY['STUDENT'::character varying, 'RESEARCHER'::character varying, 'LECTURER'::character varying])::text[])))),
    CONSTRAINT academic_profiles_affiliation_status_check CHECK (((affiliation_status)::text = ANY ((ARRAY['NOT_SUBMITTED'::character varying, 'UNVERIFIED'::character varying, 'PENDING'::character varying, 'NEEDS_MORE_INFORMATION'::character varying, 'VERIFIED'::character varying, 'REJECTED'::character varying, 'EXPIRED'::character varying, 'INVALIDATED'::character varying])::text[]))),
    CONSTRAINT academic_profiles_avatar_dimensions_check CHECK ((((avatar_width IS NULL) OR (avatar_width > 0)) AND ((avatar_height IS NULL) OR (avatar_height > 0)) AND ((avatar_size_bytes IS NULL) OR (avatar_size_bytes > 0)))),
    CONSTRAINT academic_profiles_cover_dimensions_check CHECK ((((cover_width IS NULL) OR (cover_width > 0)) AND ((cover_height IS NULL) OR (cover_height > 0)) AND ((cover_size_bytes IS NULL) OR (cover_size_bytes > 0)))),
    CONSTRAINT academic_profiles_email_status_check CHECK (((email_status)::text = ANY ((ARRAY['NOT_SUBMITTED'::character varying, 'PENDING'::character varying, 'VERIFIED'::character varying, 'REJECTED'::character varying, 'EXPIRED'::character varying, 'INVALIDATED'::character varying])::text[]))),
    CONSTRAINT academic_profiles_identity_status_check CHECK (((identity_status)::text = ANY ((ARRAY['NOT_SUBMITTED'::character varying, 'PENDING'::character varying, 'VERIFIED'::character varying, 'REJECTED'::character varying, 'EXPIRED'::character varying, 'INVALIDATED'::character varying])::text[]))),
    CONSTRAINT academic_profiles_notification_locale_check CHECK (((notification_locale)::text = ANY ((ARRAY['en'::character varying, 'vi'::character varying])::text[]))),
    CONSTRAINT academic_profiles_orcid_status_check CHECK (((orcid_status)::text = ANY ((ARRAY['NOT_SUBMITTED'::character varying, 'PENDING'::character varying, 'VERIFIED'::character varying, 'REJECTED'::character varying, 'EXPIRED'::character varying, 'INVALIDATED'::character varying])::text[]))),
    CONSTRAINT academic_profiles_position_category_check CHECK (((position_category)::text = ANY ((ARRAY['STUDENT'::character varying, 'LECTURER'::character varying, 'RESEARCH_STAFF'::character varying, 'UNCLASSIFIED'::character varying])::text[]))),
    CONSTRAINT academic_profiles_position_source_check CHECK (((position_source)::text = ANY ((ARRAY['PREDEFINED'::character varying, 'CUSTOM'::character varying])::text[]))),
    CONSTRAINT academic_profiles_position_status_check CHECK (((position_status)::text = ANY ((ARRAY['NOT_SUBMITTED'::character varying, 'UNVERIFIED'::character varying, 'PENDING'::character varying, 'NEEDS_MORE_INFORMATION'::character varying, 'VERIFIED'::character varying, 'REJECTED'::character varying, 'EXPIRED'::character varying, 'INVALIDATED'::character varying])::text[]))),
    CONSTRAINT academic_profiles_primary_position_check CHECK (((primary_position IS NULL) OR ((primary_position)::text = ANY ((ARRAY['STUDENT'::character varying, 'LECTURER'::character varying, 'RESEARCH_STAFF'::character varying, 'INDUSTRY_PRACTITIONER'::character varying, 'OTHER'::character varying])::text[])))),
    CONSTRAINT academic_profiles_role_verification_status_check CHECK (((role_verification_status)::text = ANY ((ARRAY['SELF_DECLARED'::character varying, 'PENDING'::character varying, 'VERIFIED'::character varying, 'REJECTED'::character varying, 'EXPIRED'::character varying, 'INVALIDATED'::character varying])::text[]))),
    CONSTRAINT academic_profiles_verification_status_check CHECK (((verification_status)::text = ANY ((ARRAY['SELF_DECLARED'::character varying, 'PENDING'::character varying, 'VERIFIED'::character varying, 'REJECTED'::character varying])::text[]))),
    CONSTRAINT academic_profiles_visibility_check CHECK (((profile_visibility)::text = ANY ((ARRAY['PUBLIC'::character varying, 'MEMBERS_ONLY'::character varying, 'PRIVATE'::character varying])::text[]))),
    CONSTRAINT academic_research_classification_object CHECK ((jsonb_typeof(research_classification) = 'object'::text))
);


--
-- Name: academic_programs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.academic_programs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    institution_id uuid NOT NULL,
    campus_id uuid,
    code character varying(64),
    name character varying(200) NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: academic_verification_evidence; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.academic_verification_evidence (
    id uuid NOT NULL,
    profile_id uuid NOT NULL,
    type character varying(64) NOT NULL,
    value text,
    status character varying(24) NOT NULL,
    source character varying(24) NOT NULL,
    created_at timestamp(6) with time zone NOT NULL,
    validated_at timestamp(6) with time zone
);


--
-- Name: affiliations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.affiliations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    institution_name character varying(200) NOT NULL,
    institution_domain character varying(255),
    ror_id character varying(64),
    department character varying(200),
    academic_title character varying(120),
    verification_status character varying(24) DEFAULT 'NOT_SUBMITTED'::character varying NOT NULL,
    verification_source character varying(48) DEFAULT 'SELF_DECLARED'::character varying NOT NULL,
    is_primary boolean DEFAULT true NOT NULL,
    valid_from date,
    valid_until date,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    position_title character varying(160),
    position_category character varying(32) DEFAULT 'UNCLASSIFIED'::character varying NOT NULL,
    position_source character varying(24) DEFAULT 'PREDEFINED'::character varying NOT NULL,
    position_status character varying(24) DEFAULT 'NOT_SUBMITTED'::character varying NOT NULL,
    institution_id uuid NOT NULL,
    campus_id uuid,
    program_id uuid,
    verification_method character varying(48),
    verified_at timestamp(6) with time zone,
    verified_by_id uuid,
    student_code character varying(80),
    cohort character varying(80),
    is_current boolean DEFAULT true NOT NULL,
    start_date date,
    end_date date,
    CONSTRAINT affiliations_position_category_check CHECK (((position_category)::text = ANY ((ARRAY['STUDENT'::character varying, 'LECTURER'::character varying, 'RESEARCH_STAFF'::character varying, 'UNCLASSIFIED'::character varying])::text[]))),
    CONSTRAINT affiliations_position_source_check CHECK (((position_source)::text = ANY ((ARRAY['PREDEFINED'::character varying, 'CUSTOM'::character varying])::text[]))),
    CONSTRAINT affiliations_position_status_check CHECK (((position_status)::text = ANY ((ARRAY['NOT_SUBMITTED'::character varying, 'UNVERIFIED'::character varying, 'PENDING'::character varying, 'NEEDS_MORE_INFORMATION'::character varying, 'VERIFIED'::character varying, 'REJECTED'::character varying, 'EXPIRED'::character varying, 'INVALIDATED'::character varying])::text[]))),
    CONSTRAINT affiliations_status_check CHECK (((verification_status)::text = ANY ((ARRAY['NOT_SUBMITTED'::character varying, 'UNVERIFIED'::character varying, 'PENDING'::character varying, 'NEEDS_MORE_INFORMATION'::character varying, 'VERIFIED'::character varying, 'REJECTED'::character varying, 'EXPIRED'::character varying, 'INVALIDATED'::character varying])::text[]))),
    CONSTRAINT affiliations_verification_method_check CHECK (((verification_method IS NULL) OR ((verification_method)::text = ANY ((ARRAY['FEID'::character varying, 'INSTITUTIONAL_EMAIL'::character varying, 'TRUSTED_IDENTITY_PROVIDER'::character varying, 'MANUAL_REVIEW'::character varying, 'MANUAL_DOCUMENT_REVIEW'::character varying])::text[]))))
);


--
-- Name: agent_actions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_actions (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    conversation_id uuid NOT NULL,
    tool_name character varying(64) NOT NULL,
    args jsonb NOT NULL,
    summary character varying(500) NOT NULL,
    status character varying(16) DEFAULT 'PENDING'::character varying NOT NULL,
    result jsonb,
    expires_at timestamp(6) with time zone NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    resolved_at timestamp(6) with time zone,
    CONSTRAINT agent_actions_status_check CHECK (((status)::text = ANY ((ARRAY['PENDING'::character varying, 'CONFIRMED'::character varying, 'REJECTED'::character varying, 'FAILED'::character varying, 'EXPIRED'::character varying])::text[])))
);


--
-- Name: agent_ai_connections; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_ai_connections (
    id uuid NOT NULL,
    name character varying(100) NOT NULL,
    provider character varying(24) NOT NULL,
    base_url text NOT NULL,
    encrypted_key text,
    model text NOT NULL,
    is_active boolean DEFAULT false NOT NULL,
    created_by_id uuid,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    CONSTRAINT agent_ai_connections_provider_check CHECK (((provider)::text = ANY ((ARRAY['gemini'::character varying, 'openai-compatible'::character varying])::text[])))
);


--
-- Name: agent_conversations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_conversations (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    title character varying(200) NOT NULL,
    last_message_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: agent_memories; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_memories (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    kind character varying(16) NOT NULL,
    content character varying(500) NOT NULL,
    content_hash character varying(64) NOT NULL,
    source character varying(16) NOT NULL,
    importance smallint DEFAULT 3 NOT NULL,
    embedding public.vector(768),
    last_used_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    CONSTRAINT agent_memories_importance_check CHECK (((importance >= 1) AND (importance <= 5))),
    CONSTRAINT agent_memories_kind_check CHECK (((kind)::text = ANY ((ARRAY['fact'::character varying, 'preference'::character varying, 'habit'::character varying, 'goal'::character varying])::text[]))),
    CONSTRAINT agent_memories_source_check CHECK (((source)::text = ANY ((ARRAY['auto'::character varying, 'explicit'::character varying])::text[])))
);


--
-- Name: agent_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_messages (
    id uuid NOT NULL,
    conversation_id uuid NOT NULL,
    user_id uuid NOT NULL,
    role character varying(16) NOT NULL,
    content text NOT NULL,
    client_key uuid,
    metadata jsonb,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT agent_messages_role_check CHECK (((role)::text = ANY ((ARRAY['user'::character varying, 'assistant'::character varying])::text[])))
);


--
-- Name: agent_rules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_rules (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    content character varying(500) NOT NULL,
    is_enabled boolean DEFAULT true NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL
);


--
-- Name: agent_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_settings (
    user_id uuid NOT NULL,
    memory_enabled boolean DEFAULT true NOT NULL,
    custom_instructions text,
    habits jsonb DEFAULT '{}'::jsonb NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    persona character varying(20) DEFAULT 'assistant'::character varying NOT NULL,
    CONSTRAINT agent_settings_custom_instructions_length CHECK (((custom_instructions IS NULL) OR (char_length(custom_instructions) <= 2000))),
    CONSTRAINT agent_settings_persona_check CHECK (((persona)::text = ANY ((ARRAY['assistant'::character varying, 'peer'::character varying, 'expert'::character varying])::text[])))
);


--
-- Name: ai_pre_reviews; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_pre_reviews (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    submission_id uuid NOT NULL,
    requested_by_id uuid NOT NULL,
    provider character varying(80),
    model character varying(160),
    status character varying(24) DEFAULT 'QUEUED'::character varying NOT NULL,
    summary text,
    goal_alignment jsonb,
    rq_coverage jsonb DEFAULT '[]'::jsonb NOT NULL,
    unsupported_claims jsonb DEFAULT '[]'::jsonb NOT NULL,
    citation_issues text[] DEFAULT ARRAY[]::text[],
    contribution_comparison text,
    review_focus_areas text[] DEFAULT ARRAY[]::text[],
    limitations text[] DEFAULT ARRAY[]::text[],
    raw_structured_output jsonb,
    error_message text,
    completed_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL
);


--
-- Name: ai_run_evidence; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_run_evidence (
    run_id uuid NOT NULL,
    evidence_id uuid NOT NULL,
    "position" integer NOT NULL
);


--
-- Name: ai_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_runs (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    owner_id uuid NOT NULL,
    project_id uuid,
    workspace_id uuid,
    job_type character varying(32) NOT NULL,
    prompt text,
    status character varying(24) DEFAULT 'queued'::character varying NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    max_attempts integer DEFAULT 3 NOT NULL,
    queue_job_id text,
    cost_usd numeric(18,8),
    latency_ms integer,
    result_summary text,
    error_code character varying(120),
    error_message text,
    started_at timestamp(6) with time zone,
    completed_at timestamp(6) with time zone,
    cancel_requested_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL
);


--
-- Name: allocation_approvals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.allocation_approvals (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    revision_id uuid NOT NULL,
    user_id uuid NOT NULL,
    decision character varying(16) NOT NULL,
    explanation text DEFAULT ''::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT allocation_approvals_check CHECK ((((decision)::text <> 'DISPUTE'::text) OR (length(TRIM(BOTH FROM explanation)) >= 10))),
    CONSTRAINT allocation_approvals_decision_check CHECK (((decision)::text = ANY ((ARRAY['APPROVE'::character varying, 'DISPUTE'::character varying])::text[])))
);


--
-- Name: allocation_periods; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.allocation_periods (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    title character varying(240) NOT NULL,
    description text NOT NULL,
    scope character varying(500) NOT NULL,
    period_start timestamp with time zone NOT NULL,
    period_end timestamp with time zone NOT NULL,
    policy_version character varying(48) DEFAULT 'CORE_TEAM_UNANIMOUS_V1'::character varying NOT NULL,
    created_by_id uuid NOT NULL,
    client_key uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT allocation_periods_check CHECK ((period_end >= period_start)),
    CONSTRAINT allocation_periods_policy_version_check CHECK (((policy_version)::text = 'CORE_TEAM_UNANIMOUS_V1'::text))
);


--
-- Name: allocation_revisions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.allocation_revisions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    period_id uuid NOT NULL,
    project_id uuid NOT NULL,
    revision integer NOT NULL,
    draft_version integer DEFAULT 1 NOT NULL,
    status character varying(24) DEFAULT 'DRAFT'::character varying NOT NULL,
    rationale text DEFAULT ''::text NOT NULL,
    roster jsonb NOT NULL,
    evidence_summary jsonb DEFAULT '[]'::jsonb NOT NULL,
    created_by_id uuid NOT NULL,
    client_key uuid NOT NULL,
    submitted_at timestamp with time zone,
    finalized_at timestamp with time zone,
    self_acknowledged boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    evaluation_snapshot_id uuid,
    evaluation_reference jsonb,
    matrix jsonb,
    finalized_by_id uuid,
    CONSTRAINT allocation_revisions_draft_version_check CHECK ((draft_version > 0)),
    CONSTRAINT allocation_revisions_revision_check CHECK ((revision > 0)),
    CONSTRAINT allocation_revisions_status_check CHECK (((status)::text = ANY ((ARRAY['DRAFT'::character varying, 'AWAITING_APPROVAL'::character varying, 'DISPUTED'::character varying, 'FINALIZED'::character varying, 'SUPERSEDED'::character varying])::text[])))
);


--
-- Name: allocation_shares; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.allocation_shares (
    revision_id uuid NOT NULL,
    user_id uuid NOT NULL,
    basis_points integer NOT NULL,
    rationale text DEFAULT ''::text NOT NULL,
    CONSTRAINT allocation_shares_basis_points_check CHECK (((basis_points >= 0) AND (basis_points <= 10000)))
);


--
-- Name: api_providers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.api_providers (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    provider_name text NOT NULL,
    base_url text NOT NULL,
    provider_kind character varying(32) DEFAULT 'academic-api'::character varying NOT NULL,
    provider_status character varying(16) DEFAULT 'disabled'::character varying NOT NULL,
    rate_limit_per_min integer DEFAULT 60 NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL
);


--
-- Name: api_sync_configs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.api_sync_configs (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    provider_id uuid NOT NULL,
    created_by_id uuid,
    config_name text NOT NULL,
    search_text text NOT NULL,
    from_publication_year integer,
    to_publication_year integer,
    schedule_cron text,
    config_status character varying(16) DEFAULT 'enabled'::character varying NOT NULL,
    last_run_at timestamp(6) with time zone,
    next_run_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL
);


--
-- Name: api_sync_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.api_sync_runs (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    sync_config_id uuid,
    provider_id uuid NOT NULL,
    run_status character varying(16) DEFAULT 'running'::character varying NOT NULL,
    search_text text,
    started_at timestamp(6) with time zone NOT NULL,
    finished_at timestamp(6) with time zone,
    total_fetched integer DEFAULT 0 NOT NULL,
    total_inserted integer DEFAULT 0 NOT NULL,
    total_updated integer DEFAULT 0 NOT NULL,
    total_duplicates integer DEFAULT 0 NOT NULL,
    error_message text,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL
);


--
-- Name: audit_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.audit_logs (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    user_id uuid,
    action_name text NOT NULL,
    target_table_name text,
    target_record_id text,
    details jsonb,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL
);


--
-- Name: author_affiliations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.author_affiliations (
    id uuid NOT NULL,
    author_id uuid NOT NULL,
    name text NOT NULL,
    country text,
    ror text,
    "position" integer DEFAULT 0 NOT NULL
);


--
-- Name: authors; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.authors (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    openalex_id text,
    orcid text,
    scholar_id text,
    display_name text NOT NULL,
    h_index integer,
    cited_by_count integer DEFAULT 0 NOT NULL,
    works_count integer DEFAULT 0 NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL
);


--
-- Name: bookmarks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.bookmarks (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    user_id uuid NOT NULL,
    paper_id uuid,
    report_id uuid,
    note character varying(500),
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    CONSTRAINT bookmarks_exactly_one_target_check CHECK ((num_nonnulls(paper_id, report_id) = 1))
);


--
-- Name: calibration_questions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.calibration_questions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    calibration_id uuid NOT NULL,
    question text NOT NULL,
    facets jsonb DEFAULT '{}'::jsonb NOT NULL,
    witness_doi text NOT NULL,
    witness_quote text,
    label_source character varying(24) NOT NULL,
    label_source_ref text,
    result character varying(16) DEFAULT 'PENDING'::character varying NOT NULL,
    closure_check_id uuid,
    created_by_id uuid NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT calibration_questions_label_source_check CHECK (((label_source)::text = ANY ((ARRAY['EXPERT_VALIDATION'::character varying, 'SURVEY'::character varying])::text[]))),
    CONSTRAINT calibration_questions_result_check CHECK (((result)::text = ANY ((ARRAY['PENDING'::character varying, 'FOUND'::character varying, 'MISSED'::character varying])::text[])))
);


--
-- Name: campuses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.campuses (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    institution_id uuid NOT NULL,
    code character varying(40),
    name character varying(160) NOT NULL,
    city character varying(120),
    country character varying(120),
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: closure_calibrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.closure_calibrations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name character varying(200) NOT NULL,
    domain character varying(200) NOT NULL,
    judge_kind character varying(16) NOT NULL,
    protocol_version character varying(32) NOT NULL,
    status character varying(16) DEFAULT 'DRAFT'::character varying NOT NULL,
    delta double precision NOT NULL,
    n integer DEFAULT 0 NOT NULL,
    misses integer DEFAULT 0 NOT NULL,
    eps_hat double precision,
    created_by_id uuid NOT NULL,
    computed_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    mode character varying(16) DEFAULT 'TRANSFER'::character varying NOT NULL,
    CONSTRAINT closure_calibrations_judge_kind_check CHECK (((judge_kind)::text = ANY ((ARRAY['AI'::character varying, 'HUMAN'::character varying])::text[]))),
    CONSTRAINT closure_calibrations_mode_check CHECK (((mode)::text = ANY ((ARRAY['IN_SITU'::character varying, 'TRANSFER'::character varying])::text[]))),
    CONSTRAINT closure_calibrations_status_check CHECK (((status)::text = ANY ((ARRAY['DRAFT'::character varying, 'RUNNING'::character varying, 'COMPUTED'::character varying])::text[])))
);


--
-- Name: communities; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.communities (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    name character varying(120) NOT NULL,
    slug character varying(120) NOT NULL,
    description text DEFAULT ''::text NOT NULL,
    research_topics text[] DEFAULT ARRAY[]::text[],
    visibility character varying(16) DEFAULT 'public'::character varying NOT NULL,
    rules text[] DEFAULT ARRAY[]::text[],
    owner_id uuid NOT NULL,
    member_count integer DEFAULT 0 NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    search_document tsvector GENERATED ALWAYS AS (((setweight(to_tsvector('simple'::regconfig, (COALESCE(name, ''::character varying))::text), 'A'::"char") || setweight(to_tsvector('simple'::regconfig, COALESCE(description, ''::text)), 'B'::"char")) || setweight(to_tsvector('simple'::regconfig, public.lumigap_text_array_to_string(research_topics, ' '::text)), 'B'::"char"))) STORED,
    research_field character varying(160),
    icon character varying(40),
    status character varying(16) DEFAULT 'ACTIVE'::character varying NOT NULL,
    thread_count integer DEFAULT 0 NOT NULL,
    review_note text,
    reviewed_by_id uuid,
    reviewed_at timestamp(6) with time zone,
    embedding public.vector(768),
    embedding_model text,
    embedding_version text,
    embedding_dimensions integer,
    embedding_updated_at timestamp(6) with time zone,
    is_forum_category boolean DEFAULT false NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    CONSTRAINT communities_research_public_check CHECK ((is_forum_category OR ((visibility)::text = 'public'::text))),
    CONSTRAINT communities_status_check CHECK (((status)::text = ANY ((ARRAY['ACTIVE'::character varying, 'ARCHIVED'::character varying, 'PENDING_APPROVAL'::character varying, 'REJECTED'::character varying])::text[]))),
    CONSTRAINT forum_category_public CHECK (((NOT is_forum_category) OR ((visibility)::text = 'public'::text)))
);


--
-- Name: community_memberships; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.community_memberships (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    community_id uuid NOT NULL,
    user_id uuid NOT NULL,
    role character varying(16) DEFAULT 'member'::character varying NOT NULL,
    status character varying(16) DEFAULT 'active'::character varying NOT NULL,
    joined_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    assigned_by_id uuid,
    assigned_at timestamp(6) with time zone,
    revoked_at timestamp(6) with time zone,
    CONSTRAINT community_memberships_role_check CHECK (((role)::text = ANY ((ARRAY['owner'::character varying, 'moderator'::character varying, 'member'::character varying])::text[]))),
    CONSTRAINT community_memberships_status_check CHECK (((status)::text = ANY ((ARRAY['pending'::character varying, 'active'::character varying, 'declined'::character varying, 'banned'::character varying])::text[])))
);


--
-- Name: community_post_images; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.community_post_images (
    id uuid NOT NULL,
    mime_type character varying(32) NOT NULL,
    data bytea NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT community_post_images_mime_type_check CHECK (((mime_type)::text = ANY ((ARRAY['image/png'::character varying, 'image/jpeg'::character varying, 'image/webp'::character varying])::text[])))
);


--
-- Name: community_post_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.community_post_runs (
    id uuid NOT NULL,
    schedule_id uuid NOT NULL,
    status character varying(16) DEFAULT 'QUEUED'::character varying NOT NULL,
    trigger character varying(16) DEFAULT 'SCHEDULE'::character varying NOT NULL,
    post_id uuid,
    title character varying(240),
    image_id uuid,
    source_keys text[] DEFAULT ARRAY[]::text[] NOT NULL,
    message text,
    started_at timestamp(6) with time zone,
    finished_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT community_post_runs_status_check CHECK (((status)::text = ANY ((ARRAY['QUEUED'::character varying, 'RUNNING'::character varying, 'PUBLISHED'::character varying, 'SKIPPED'::character varying, 'FAILED'::character varying])::text[]))),
    CONSTRAINT community_post_runs_trigger_check CHECK (((trigger)::text = ANY ((ARRAY['SCHEDULE'::character varying, 'MANUAL'::character varying])::text[])))
);


--
-- Name: community_post_schedules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.community_post_schedules (
    id uuid NOT NULL,
    name character varying(120) NOT NULL,
    category_id uuid NOT NULL,
    research_community_id uuid,
    author_id uuid NOT NULL,
    times text[] DEFAULT ARRAY[]::text[] NOT NULL,
    days_of_week integer[] DEFAULT ARRAY[]::integer[] NOT NULL,
    timezone character varying(64) DEFAULT 'Asia/Ho_Chi_Minh'::character varying NOT NULL,
    topics text[] DEFAULT ARRAY[]::text[] NOT NULL,
    use_lumigap boolean DEFAULT true NOT NULL,
    rss_feeds text[] DEFAULT ARRAY[]::text[] NOT NULL,
    generate_image boolean DEFAULT true NOT NULL,
    language character varying(8) DEFAULT 'vi'::character varying NOT NULL,
    instructions text,
    enabled boolean DEFAULT true NOT NULL,
    next_run_at timestamp(6) with time zone,
    last_run_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    image_model text,
    CONSTRAINT community_post_schedules_image_model_check CHECK (((image_model IS NULL) OR (char_length(image_model) <= 120))),
    CONSTRAINT community_post_schedules_instructions_length CHECK (((instructions IS NULL) OR (char_length(instructions) <= 1000))),
    CONSTRAINT community_post_schedules_language_check CHECK (((language)::text = ANY ((ARRAY['vi'::character varying, 'en'::character varying])::text[])))
);


--
-- Name: conferences; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.conferences (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    slug character varying(120) NOT NULL,
    acronym character varying(40) NOT NULL,
    name character varying(300) NOT NULL,
    edition integer,
    website_url text,
    cfp_url text,
    city character varying(120),
    country character varying(120),
    format character varying(16) DEFAULT 'IN_PERSON'::character varying NOT NULL,
    research_areas text[] DEFAULT ARRAY[]::text[] NOT NULL,
    topics text[] DEFAULT ARRAY[]::text[] NOT NULL,
    paper_types text[] DEFAULT ARRAY[]::text[] NOT NULL,
    page_limit character varying(200),
    core_rank character varying(4),
    rank_source character varying(40),
    scopus_indexed boolean DEFAULT false NOT NULL,
    indexing text[] DEFAULT ARRAY[]::text[] NOT NULL,
    publisher character varying(120),
    abstract_deadline timestamp(6) with time zone,
    submission_deadline timestamp(6) with time zone NOT NULL,
    notification_date date,
    camera_ready_date date,
    event_start_date date,
    event_end_date date,
    dates_confirmed boolean DEFAULT false NOT NULL,
    source_note text,
    last_verified_at timestamp(6) with time zone,
    status character varying(16) DEFAULT 'PUBLISHED'::character varying NOT NULL,
    created_by_id uuid,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    ccf_rank character varying(2),
    source character varying(16) DEFAULT 'MANUAL'::character varying NOT NULL,
    external_id character varying(80),
    admin_edited_at timestamp(6) with time zone,
    last_synced_at timestamp(6) with time zone,
    CONSTRAINT conferences_abstract_before_paper_check CHECK (((abstract_deadline IS NULL) OR (abstract_deadline <= submission_deadline))),
    CONSTRAINT conferences_ccf_rank_check CHECK (((ccf_rank IS NULL) OR ((ccf_rank)::text = ANY ((ARRAY['A'::character varying, 'B'::character varying, 'C'::character varying])::text[])))),
    CONSTRAINT conferences_core_rank_check CHECK (((core_rank IS NULL) OR ((core_rank)::text = ANY ((ARRAY['A*'::character varying, 'A'::character varying, 'B'::character varying, 'C'::character varying])::text[])))),
    CONSTRAINT conferences_format_check CHECK (((format)::text = ANY ((ARRAY['IN_PERSON'::character varying, 'HYBRID'::character varying, 'VIRTUAL'::character varying])::text[]))),
    CONSTRAINT conferences_indexing_check CHECK ((indexing <@ ARRAY['SCOPUS'::text, 'WOS'::text, 'EI'::text, 'IEEE_XPLORE'::text, 'ACM_DL'::text, 'DBLP'::text, 'SPRINGER'::text])),
    CONSTRAINT conferences_paper_types_check CHECK ((paper_types <@ ARRAY['FULL'::text, 'SHORT'::text, 'POSTER'::text, 'DEMO'::text, 'WORKSHOP'::text, 'DOCTORAL'::text, 'INDUSTRY'::text])),
    CONSTRAINT conferences_source_check CHECK (((source)::text = ANY ((ARRAY['MANUAL'::character varying, 'STARTER'::character varying, 'CCFDDL'::character varying])::text[]))),
    CONSTRAINT conferences_status_check CHECK (((status)::text = ANY ((ARRAY['DRAFT'::character varying, 'PUBLISHED'::character varying, 'ARCHIVED'::character varying])::text[])))
);


--
-- Name: contribution_evaluation_decisions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.contribution_evaluation_decisions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    evaluation_id uuid NOT NULL,
    user_id uuid NOT NULL,
    kind character varying(24) NOT NULL,
    decision character varying(16) NOT NULL,
    note text DEFAULT ''::text NOT NULL,
    payload_hash character(64) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT contribution_evaluation_decisions_check CHECK ((((kind)::text <> 'CHALLENGE'::text) OR ((decision)::text = 'DISPUTE'::text))),
    CONSTRAINT contribution_evaluation_decisions_check1 CHECK ((((decision)::text <> 'DISPUTE'::text) OR (length(TRIM(BOTH FROM note)) >= 10))),
    CONSTRAINT contribution_evaluation_decisions_decision_check CHECK (((decision)::text = ANY ((ARRAY['APPROVE'::character varying, 'DISPUTE'::character varying])::text[]))),
    CONSTRAINT contribution_evaluation_decisions_kind_check CHECK (((kind)::text = ANY ((ARRAY['PARTICIPANT'::character varying, 'WEIGHT'::character varying, 'CHALLENGE'::character varying, 'RESOLUTION'::character varying])::text[]))),
    CONSTRAINT contribution_evaluation_resolution_check CHECK ((((kind)::text <> 'RESOLUTION'::text) OR (((decision)::text = 'APPROVE'::text) AND (length(TRIM(BOTH FROM note)) >= 10))))
);


--
-- Name: contribution_evaluation_rules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.contribution_evaluation_rules (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    version integer NOT NULL,
    title character varying(240) NOT NULL,
    rationale text NOT NULL,
    default_weight integer DEFAULT 1 NOT NULL,
    max_weight integer DEFAULT 100 NOT NULL,
    created_by_id uuid NOT NULL,
    client_key uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT contribution_evaluation_rules_check CHECK (((default_weight >= 1) AND ((max_weight >= default_weight) AND (max_weight <= 100)))),
    CONSTRAINT contribution_evaluation_rules_version_check CHECK ((version > 0))
);


--
-- Name: contribution_evaluation_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.contribution_evaluation_runs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    period_id uuid NOT NULL,
    rule_id uuid NOT NULL,
    actor_id uuid NOT NULL,
    client_key uuid NOT NULL,
    status character varying(16) DEFAULT 'QUEUED'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT contribution_evaluation_runs_status_check CHECK (((status)::text = ANY ((ARRAY['QUEUED'::character varying, 'COMPLETED'::character varying, 'FAILED'::character varying])::text[])))
);


--
-- Name: contribution_evaluation_snapshots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.contribution_evaluation_snapshots (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    period_id uuid NOT NULL,
    rule_id uuid NOT NULL,
    run_id uuid NOT NULL,
    input_hash character(64) NOT NULL,
    input_version bigint NOT NULL,
    payload jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: contribution_evaluation_states; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.contribution_evaluation_states (
    project_id uuid NOT NULL,
    version bigint DEFAULT 0 NOT NULL
);


--
-- Name: contribution_outcome_evaluations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.contribution_outcome_evaluations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    outcome_id uuid NOT NULL,
    rule_id uuid NOT NULL,
    version integer NOT NULL,
    payload jsonb NOT NULL,
    payload_hash character(64) NOT NULL,
    created_by_id uuid NOT NULL,
    client_key uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT contribution_outcome_evaluations_payload_hash_check CHECK ((payload_hash ~ '^[a-f0-9]{64}$'::text)),
    CONSTRAINT contribution_outcome_evaluations_version_check CHECK ((version > 0))
);


--
-- Name: contribution_outcome_sources; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.contribution_outcome_sources (
    contribution_id uuid NOT NULL,
    project_id uuid NOT NULL,
    outcome_id uuid NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: contribution_outcomes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.contribution_outcomes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    key character varying(100) NOT NULL,
    created_by_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT contribution_outcomes_key_check CHECK (((key)::text ~ '^[A-Z0-9][A-Z0-9_-]{1,99}$'::text))
);


--
-- Name: contribution_participants; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.contribution_participants (
    proposal_id uuid NOT NULL,
    user_id uuid NOT NULL,
    roles text[] DEFAULT '{}'::text[] NOT NULL,
    participation jsonb DEFAULT '{}'::jsonb NOT NULL
);


--
-- Name: contribution_reviews; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.contribution_reviews (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    proposal_id uuid NOT NULL,
    version integer NOT NULL,
    user_id uuid NOT NULL,
    decision character varying(24) NOT NULL,
    note text DEFAULT ''::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT contribution_reviews_decision_check CHECK (((decision)::text = ANY ((ARRAY['ACKNOWLEDGE'::character varying, 'ACCEPT'::character varying, 'NEEDS_CHANGES'::character varying, 'DISPUTE'::character varying, 'INSUFFICIENT_INFORMATION'::character varying])::text[]))),
    CONSTRAINT contribution_reviews_version_check CHECK ((version > 0))
);


--
-- Name: copyright_claims; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.copyright_claims (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    claimant_name character varying(200) NOT NULL,
    claimant_email character varying(320) NOT NULL,
    claimant_organization character varying(240),
    target_type character varying(16) NOT NULL,
    target_id uuid NOT NULL,
    copyrighted_work_description text NOT NULL,
    ownership_basis text NOT NULL,
    original_source_url text,
    details text NOT NULL,
    source_report_id uuid,
    status character varying(32) DEFAULT 'PENDING_EMAIL_VERIFICATION'::character varying NOT NULL,
    assigned_to uuid,
    email_verification_token_hash text,
    email_verification_expires_at timestamp(6) with time zone,
    email_verified_at timestamp(6) with time zone,
    submitted_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    resolved_at timestamp(6) with time zone,
    resolution_note text,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: corpus_papers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.corpus_papers (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    corpus_id uuid NOT NULL,
    paper_id uuid NOT NULL,
    included boolean DEFAULT true NOT NULL,
    exclusion_reason text,
    evidence jsonb DEFAULT '{}'::jsonb NOT NULL,
    added_by_id uuid NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL
);


--
-- Name: corpus_validation_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.corpus_validation_runs (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    campaign_id uuid NOT NULL,
    state character varying(16) DEFAULT 'queued'::character varying NOT NULL,
    overall_status character varying(24),
    decision character varying(32),
    validator_version text NOT NULL,
    snapshot_committed_pages integer NOT NULL,
    idempotency_key text NOT NULL,
    active_key text,
    execution_token text,
    metrics jsonb,
    checks jsonb DEFAULT '[]'::jsonb NOT NULL,
    failure_reason text,
    requested_at timestamp(6) with time zone NOT NULL,
    started_at timestamp(6) with time zone,
    completed_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL
);


--
-- Name: coverage_check_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.coverage_check_items (
    coverage_check_id uuid NOT NULL,
    doi text NOT NULL,
    "position" integer NOT NULL,
    title text,
    found_local boolean NOT NULL,
    found_openalex boolean NOT NULL,
    paper_id uuid,
    openalex_id text
);


--
-- Name: coverage_checks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.coverage_checks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    topic character varying(300) NOT NULL,
    normalized_topic character varying(300) NOT NULL,
    project_id uuid,
    reference_source text NOT NULL,
    m integer NOT NULL,
    x integer NOT NULL,
    delta double precision NOT NULL,
    p_hat double precision NOT NULL,
    created_by_id uuid NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT coverage_checks_counts_check CHECK (((m > 0) AND (x >= 0) AND (x <= m)))
);


--
-- Name: credit_transactions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.credit_transactions (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    user_id uuid NOT NULL,
    type character varying(16) NOT NULL,
    action character varying(64) NOT NULL,
    amount integer NOT NULL,
    balance_after integer NOT NULL,
    target_kind character varying(32),
    target_legacy_mongo_id character varying(24),
    target_uuid uuid,
    idempotency_key text NOT NULL,
    status character varying(16) DEFAULT 'applied'::character varying NOT NULL,
    refunded_transaction_id uuid,
    metadata jsonb,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    CONSTRAINT credit_transactions_amount_check CHECK ((amount >= 0)),
    CONSTRAINT credit_transactions_type_check CHECK (((type)::text = ANY ((ARRAY['charge'::character varying, 'refund'::character varying, 'reward'::character varying])::text[])))
);


--
-- Name: data_migration_checkpoints; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.data_migration_checkpoints (
    id uuid NOT NULL,
    run_id uuid NOT NULL,
    source_collection character varying(120) NOT NULL,
    phase character varying(40) DEFAULT 'records'::character varying NOT NULL,
    last_source_id character varying(64),
    scanned_count integer DEFAULT 0 NOT NULL,
    migrated_count integer DEFAULT 0 NOT NULL,
    failed_count integer DEFAULT 0 NOT NULL,
    is_complete boolean DEFAULT false NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    CONSTRAINT data_migration_checkpoints_counts_check CHECK (((scanned_count >= 0) AND (migrated_count >= 0) AND (failed_count >= 0)))
);


--
-- Name: data_migration_failures; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.data_migration_failures (
    id uuid NOT NULL,
    run_id uuid NOT NULL,
    source_collection character varying(120) NOT NULL,
    source_id character varying(64) NOT NULL,
    phase character varying(40) NOT NULL,
    error_code character varying(80),
    error_message text NOT NULL,
    safe_context jsonb,
    attempt_count integer DEFAULT 1 NOT NULL,
    resolved_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    CONSTRAINT data_migration_failures_attempt_count_check CHECK ((attempt_count > 0))
);


--
-- Name: data_migration_id_maps; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.data_migration_id_maps (
    id uuid NOT NULL,
    source_collection character varying(120) NOT NULL,
    source_id character varying(64) NOT NULL,
    target_table character varying(120) NOT NULL,
    target_id uuid NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: data_migration_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.data_migration_runs (
    id uuid NOT NULL,
    migration_key character varying(120) NOT NULL,
    source_database character varying(160) NOT NULL,
    source_fingerprint character varying(128),
    status character varying(24) DEFAULT 'running'::character varying NOT NULL,
    stats jsonb DEFAULT '{}'::jsonb NOT NULL,
    started_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    completed_at timestamp(6) with time zone,
    last_error text,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    CONSTRAINT data_migration_runs_status_check CHECK (((status)::text = ANY ((ARRAY['running'::character varying, 'completed'::character varying, 'failed'::character varying])::text[])))
);


--
-- Name: device_tokens; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.device_tokens (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    user_id uuid NOT NULL,
    token text NOT NULL,
    platform character varying(16) NOT NULL,
    device_name character varying(120),
    last_seen_at timestamp(6) with time zone NOT NULL,
    disabled_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    locale character varying(8),
    CONSTRAINT device_tokens_locale_check CHECK (((locale IS NULL) OR ((locale)::text = ANY ((ARRAY['en'::character varying, 'vi'::character varying])::text[]))))
);


--
-- Name: draft_workspace_members; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.draft_workspace_members (
    workspace_id uuid NOT NULL,
    user_id uuid NOT NULL
);


--
-- Name: draft_workspaces; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.draft_workspaces (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    project_id uuid NOT NULL,
    name character varying(160) NOT NULL,
    created_by_id uuid NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    writing_mode character varying(16) DEFAULT 'LEGACY'::character varying NOT NULL,
    document_type character varying(32) DEFAULT 'RESEARCH_PAPER'::character varying NOT NULL,
    template character varying(32) DEFAULT 'ARTICLE'::character varying NOT NULL,
    description text DEFAULT ''::text NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    main_file_id uuid,
    archived_at timestamp with time zone,
    client_key uuid,
    research_link jsonb,
    compiler_engine character varying(16),
    compiler_release character varying(4),
    compiler_revision integer DEFAULT 1 NOT NULL,
    deleted_at timestamp(6) with time zone,
    document_type_label character varying(80),
    template_metadata jsonb,
    CONSTRAINT draft_workspaces_compiler_revision_check CHECK ((compiler_revision > 0)),
    CONSTRAINT manuscript_compiler_engine CHECK (((compiler_engine IS NULL) OR ((compiler_engine)::text = ANY ((ARRAY['pdflatex'::character varying, 'xelatex'::character varying, 'lualatex'::character varying])::text[])))),
    CONSTRAINT manuscript_compiler_release CHECK (((compiler_release IS NULL) OR ((compiler_release)::text = ANY ((ARRAY['2022'::character varying, '2025'::character varying])::text[])))),
    CONSTRAINT manuscript_custom_type_label_check CHECK (((document_type_label IS NULL) OR (((document_type)::text = 'OTHER'::text) AND ((length(btrim((document_type_label)::text)) >= 1) AND (length(btrim((document_type_label)::text)) <= 80))))),
    CONSTRAINT manuscript_mode_check CHECK (((writing_mode)::text = ANY ((ARRAY['LEGACY'::character varying, 'LATEX'::character varying])::text[]))),
    CONSTRAINT manuscript_type_check CHECK (((document_type)::text = ANY ((ARRAY['RESEARCH_PAPER'::character varying, 'RESEARCH_PROPOSAL'::character varying, 'THESIS'::character varying, 'TECHNICAL_REPORT'::character varying, 'PRESENTATION'::character varying, 'OTHER'::character varying])::text[]))),
    CONSTRAINT manuscript_version_check CHECK ((version > 0))
);


--
-- Name: email_verification_tokens; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.email_verification_tokens (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    token_hash text NOT NULL,
    expires_at timestamp(6) with time zone NOT NULL,
    consumed_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    user_email_id uuid,
    email character varying(320),
    purpose character varying(40) DEFAULT 'PRIMARY_EMAIL_VERIFICATION'::character varying NOT NULL,
    delivery_state character varying(24) DEFAULT 'SENT'::character varying NOT NULL,
    invalidated_at timestamp(6) with time zone
);


--
-- Name: external_review_invitations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.external_review_invitations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    token_hash character varying(128) NOT NULL,
    reviewer_email character varying(320) NOT NULL,
    invited_user_id uuid,
    requester_id uuid NOT NULL,
    submission_id uuid NOT NULL,
    project_id uuid NOT NULL,
    template_version_id uuid NOT NULL,
    artifact_revision_id uuid NOT NULL,
    status character varying(24) DEFAULT 'PENDING'::character varying NOT NULL,
    message text,
    due_at timestamp(6) with time zone,
    expires_at timestamp(6) with time zone NOT NULL,
    responded_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT external_review_invitations_status_check CHECK (((status)::text = ANY ((ARRAY['PENDING'::character varying, 'ACCEPTED'::character varying, 'DECLINED'::character varying, 'CANCELLED'::character varying, 'EXPIRED'::character varying])::text[])))
);


--
-- Name: forum_comment_revisions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.forum_comment_revisions (
    id uuid NOT NULL,
    comment_id uuid NOT NULL,
    revision integer NOT NULL,
    body text NOT NULL,
    edited_by_id uuid NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: forum_comments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.forum_comments (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    post_id uuid NOT NULL,
    author_id uuid NOT NULL,
    parent_comment_id uuid,
    body text NOT NULL,
    status character varying(16) DEFAULT 'active'::character varying NOT NULL,
    score integer DEFAULT 0 NOT NULL,
    vote_score integer DEFAULT 0 NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    edited_at timestamp(6) with time zone,
    post_number integer NOT NULL,
    visibility_status character varying(16) DEFAULT 'ACTIVE'::character varying NOT NULL,
    is_locked boolean DEFAULT false NOT NULL,
    moderation_version integer DEFAULT 0 NOT NULL,
    auto_hide_exempt_at timestamp(6) with time zone,
    CONSTRAINT forum_comments_post_number_check CHECK ((post_number >= 2))
);


--
-- Name: forum_content_reports; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.forum_content_reports (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    reporter_id uuid NOT NULL,
    post_id uuid,
    comment_id uuid,
    community_id uuid,
    reason character varying(32) NOT NULL,
    description text,
    status character varying(16) DEFAULT 'open'::character varying NOT NULL,
    reviewed_by_id uuid,
    reviewed_at timestamp(6) with time zone,
    moderation_note text,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    target_type character varying(16) DEFAULT 'THREAD'::character varying NOT NULL,
    target_id uuid,
    assigned_to_id uuid,
    assigned_at timestamp(6) with time zone,
    claim_expires_at timestamp(6) with time zone,
    reported_revision_id uuid,
    content_snapshot jsonb,
    version integer DEFAULT 0 NOT NULL,
    resolved_at timestamp(6) with time zone,
    resolution_note text,
    escalated_at timestamp(6) with time zone,
    research_community_id uuid,
    CONSTRAINT forum_content_reports_canonical_target_check CHECK (((((target_id IS NULL) AND (num_nonnulls(post_id, comment_id) = 1)) OR ((target_id IS NOT NULL) AND ((((target_type)::text = 'THREAD'::text) AND (post_id IS NOT NULL) AND (target_id = post_id) AND (comment_id IS NULL)) OR (((target_type)::text = 'RESPONSE'::text) AND (comment_id IS NOT NULL) AND (target_id = comment_id))))) IS TRUE))
);


--
-- Name: forum_moderation_actions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.forum_moderation_actions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    actor_id uuid,
    community_id uuid,
    post_id uuid,
    comment_id uuid,
    report_id uuid,
    action character varying(40) NOT NULL,
    reason text,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    target_type character varying(16),
    target_id uuid,
    user_id uuid,
    source_appeal_id uuid,
    policy_rule_code character varying(80),
    policy_version character varying(40),
    previous_state jsonb,
    CONSTRAINT forum_moderation_actions_canonical_target_check CHECK (((((target_type IS NULL) AND (target_id IS NULL) AND (num_nonnulls(post_id, comment_id, report_id) = 1)) OR (((target_type)::text = 'THREAD'::text) AND (target_id IS NOT NULL) AND (post_id IS NOT NULL) AND (target_id = post_id) AND (comment_id IS NULL)) OR (((target_type)::text = 'RESPONSE'::text) AND (target_id IS NOT NULL) AND (comment_id IS NOT NULL) AND (target_id = comment_id))) IS TRUE))
);


--
-- Name: forum_post_daily_views; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.forum_post_daily_views (
    post_id uuid NOT NULL,
    day date NOT NULL,
    count integer DEFAULT 0 NOT NULL,
    CONSTRAINT forum_post_daily_views_count_check CHECK ((count >= 0))
);


--
-- Name: forum_post_gaps; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.forum_post_gaps (
    post_id uuid NOT NULL,
    gap_id uuid NOT NULL
);


--
-- Name: forum_post_papers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.forum_post_papers (
    post_id uuid NOT NULL,
    paper_id uuid NOT NULL,
    "position" integer NOT NULL
);


--
-- Name: forum_post_projects; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.forum_post_projects (
    post_id uuid NOT NULL,
    project_id uuid NOT NULL
);


--
-- Name: forum_post_revisions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.forum_post_revisions (
    id uuid NOT NULL,
    post_id uuid NOT NULL,
    revision integer NOT NULL,
    title character varying(240) NOT NULL,
    body text NOT NULL,
    tags text[] DEFAULT ARRAY[]::text[] NOT NULL,
    edited_by_id uuid NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: forum_post_tags; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.forum_post_tags (
    post_id uuid NOT NULL,
    tag_id uuid NOT NULL
);


--
-- Name: forum_post_views; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.forum_post_views (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    post_id uuid NOT NULL,
    viewer_key character varying(160) NOT NULL,
    viewed_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: forum_posts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.forum_posts (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    author_id uuid NOT NULL,
    community_id uuid,
    research_gap_id uuid,
    linked_paper_id uuid,
    linked_research_gap_id uuid,
    linked_project_id uuid,
    type character varying(32) DEFAULT 'DISCUSSION'::character varying NOT NULL,
    title character varying(240) NOT NULL,
    body text NOT NULL,
    tags text[] DEFAULT ARRAY[]::text[],
    status character varying(16) DEFAULT 'active'::character varying NOT NULL,
    accepted_comment_id uuid,
    score integer DEFAULT 0 NOT NULL,
    vote_score integer DEFAULT 0 NOT NULL,
    comment_count integer DEFAULT 0 NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    is_pinned boolean DEFAULT false NOT NULL,
    pinned_at timestamp(6) with time zone,
    edited_at timestamp(6) with time zone,
    last_activity_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    view_count integer DEFAULT 0 NOT NULL,
    public_slug character varying(280),
    public_slug_aliases text[] DEFAULT ARRAY[]::text[] NOT NULL,
    views_tracked_since timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    visibility_status character varying(16) DEFAULT 'ACTIVE'::character varying NOT NULL,
    is_locked boolean DEFAULT false NOT NULL,
    moderation_version integer DEFAULT 0 NOT NULL,
    research_community_id uuid,
    auto_hide_exempt_at timestamp(6) with time zone,
    body_hash character varying(64),
    topic_keys text[] DEFAULT '{}'::text[] NOT NULL,
    derived_topic_keys text[] DEFAULT '{}'::text[] NOT NULL,
    derived_topic_weights real[] DEFAULT '{}'::real[] NOT NULL,
    CONSTRAINT forum_posts_type_check CHECK (((type)::text = ANY ((ARRAY['QUESTION'::character varying, 'DISCUSSION'::character varying, 'PAPER_DISCUSSION'::character varying, 'RESEARCH_GAP_DISCUSSION'::character varying])::text[])))
);


--
-- Name: forum_reactions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.forum_reactions (
    id uuid NOT NULL,
    target_type character varying(16) NOT NULL,
    target_id uuid NOT NULL,
    user_id uuid NOT NULL,
    reaction character varying(24) NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: forum_references; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.forum_references (
    id uuid NOT NULL,
    post_id uuid,
    comment_id uuid,
    paper_id uuid,
    doi text,
    url text,
    title text,
    verified boolean DEFAULT false NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    authors text[] DEFAULT ARRAY[]::text[] NOT NULL,
    year integer,
    created_by_id uuid,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT forum_references_exactly_one_owner_check CHECK ((num_nonnulls(post_id, comment_id) = 1))
);


--
-- Name: forum_restrictions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.forum_restrictions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    scope character varying(16) NOT NULL,
    community_id uuid,
    restriction_type character varying(24) NOT NULL,
    reason text NOT NULL,
    starts_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    expires_at timestamp(6) with time zone,
    created_by uuid NOT NULL,
    revoked_at timestamp(6) with time zone,
    revoked_by uuid,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: forum_tags; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.forum_tags (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name character varying(80) NOT NULL,
    slug character varying(80) NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: forum_thread_follows; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.forum_thread_follows (
    post_id uuid NOT NULL,
    user_id uuid NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    notification_level character varying(16) DEFAULT 'WATCHING'::character varying NOT NULL,
    CONSTRAINT forum_thread_notification_level_check CHECK (((notification_level)::text = ANY ((ARRAY['WATCHING'::character varying, 'TRACKING'::character varying, 'NORMAL'::character varying, 'MUTED'::character varying])::text[])))
);


--
-- Name: forum_votes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.forum_votes (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    post_id uuid,
    comment_id uuid,
    user_id uuid NOT NULL,
    value integer NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    CONSTRAINT forum_votes_exactly_one_target_check CHECK ((num_nonnulls(post_id, comment_id) = 1)),
    CONSTRAINT forum_votes_value_check CHECK ((value = ANY (ARRAY['-1'::integer, 1])))
);


--
-- Name: gap_analyses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.gap_analyses (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    user_id uuid NOT NULL,
    project_id uuid,
    topic text NOT NULL,
    year_from integer,
    year_to integer,
    evidence_mode character varying(16) DEFAULT 'auto'::character varying NOT NULL,
    status character varying(24) DEFAULT 'queued'::character varying NOT NULL,
    error_message text,
    prompt_version text DEFAULT ''::text NOT NULL,
    model_version text DEFAULT ''::text NOT NULL,
    credit_transaction_id uuid,
    credit_cost integer,
    credit_action text,
    credit_refunded_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    evidence_snapshot jsonb DEFAULT '[]'::jsonb NOT NULL
);


--
-- Name: gap_analysis_papers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.gap_analysis_papers (
    analysis_id uuid NOT NULL,
    paper_id uuid NOT NULL,
    "position" integer NOT NULL
);


--
-- Name: gap_closure_checks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.gap_closure_checks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    target_kind character varying(24) NOT NULL,
    target_id uuid NOT NULL,
    protocol_version character varying(32) NOT NULL,
    status character varying(16) DEFAULT 'QUEUED'::character varying NOT NULL,
    question text NOT NULL,
    facets jsonb DEFAULT '{}'::jsonb NOT NULL,
    queries jsonb DEFAULT '[]'::jsonb NOT NULL,
    year_from integer,
    year_to integer,
    judge_kind character varying(16),
    coverage_check_id uuid,
    calibration_id uuid,
    delta double precision,
    eps_hat double precision,
    p_hat double precision,
    bound double precision,
    max_false_novelty double precision,
    decision character varying(24),
    decision_reasons jsonb DEFAULT '[]'::jsonb NOT NULL,
    witness_document_id uuid,
    corroborated boolean DEFAULT false NOT NULL,
    error_message text,
    created_by_id uuid NOT NULL,
    decided_by_id uuid,
    decided_at timestamp(6) with time zone,
    credit_transaction_id uuid,
    credit_cost integer,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    bound_mode character varying(16),
    CONSTRAINT gap_closure_checks_bound_mode_check CHECK (((bound_mode IS NULL) OR ((bound_mode)::text = ANY ((ARRAY['IN_SITU'::character varying, 'TRANSFER'::character varying])::text[])))),
    CONSTRAINT gap_closure_checks_decision_check CHECK (((decision IS NULL) OR ((decision)::text = ANY ((ARRAY['CLOSED'::character varying, 'OPEN_CERTIFIED'::character varying, 'ABSTAIN'::character varying])::text[])))),
    CONSTRAINT gap_closure_checks_status_check CHECK (((status)::text = ANY ((ARRAY['QUEUED'::character varying, 'SEARCHING'::character varying, 'SCREENING'::character varying, 'DECIDED'::character varying, 'FAILED'::character varying])::text[]))),
    CONSTRAINT gap_closure_checks_target_kind_check CHECK (((target_kind)::text = ANY ((ARRAY['GAP'::character varying, 'CALIBRATION_QUESTION'::character varying])::text[])))
);


--
-- Name: gap_closure_documents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.gap_closure_documents (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    check_id uuid NOT NULL,
    dedupe_key text NOT NULL,
    paper_id uuid,
    openalex_id text,
    doi text,
    title text NOT NULL,
    abstract_text text,
    publication_year integer,
    retrieved_from character varying(16) NOT NULL,
    query_index integer NOT NULL,
    rank integer NOT NULL,
    ai_label character varying(16),
    ai_quote text,
    ai_facets jsonb,
    ai_quote_verified boolean DEFAULT false NOT NULL,
    human_label character varying(16),
    human_quote text,
    human_facets jsonb,
    reviewer_id uuid,
    reviewed_at timestamp(6) with time zone,
    second_label character varying(16),
    second_reviewer_id uuid,
    second_reviewed_at timestamp(6) with time zone,
    limitation_statement boolean DEFAULT false NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT gap_closure_documents_ai_label_check CHECK (((ai_label IS NULL) OR ((ai_label)::text = ANY ((ARRAY['ANSWERS'::character varying, 'PARTIAL'::character varying, 'UNRELATED'::character varying])::text[])))),
    CONSTRAINT gap_closure_documents_human_label_check CHECK (((human_label IS NULL) OR ((human_label)::text = ANY ((ARRAY['ANSWERS'::character varying, 'PARTIAL'::character varying, 'UNRELATED'::character varying])::text[])))),
    CONSTRAINT gap_closure_documents_retrieved_from_check CHECK (((retrieved_from)::text = ANY ((ARRAY['LOCAL'::character varying, 'OPENALEX'::character varying])::text[]))),
    CONSTRAINT gap_closure_documents_second_label_check CHECK (((second_label IS NULL) OR ((second_label)::text = ANY ((ARRAY['ANSWERS'::character varying, 'PARTIAL'::character varying, 'UNRELATED'::character varying])::text[]))))
);


--
-- Name: gap_direction_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.gap_direction_items (
    id uuid NOT NULL,
    directions_id uuid NOT NULL,
    title text NOT NULL,
    rationale text DEFAULT ''::text NOT NULL,
    suggested_approach text DEFAULT ''::text NOT NULL,
    "position" integer NOT NULL
);


--
-- Name: gap_direction_papers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.gap_direction_papers (
    direction_id uuid NOT NULL,
    paper_id uuid NOT NULL,
    "position" integer NOT NULL
);


--
-- Name: gap_directions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.gap_directions (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    gap_id uuid NOT NULL,
    model text DEFAULT ''::text NOT NULL,
    prompt_version text DEFAULT ''::text NOT NULL,
    evidence_hash text DEFAULT ''::text NOT NULL,
    credit_transaction_id uuid,
    credit_cost integer,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL
);


--
-- Name: gap_evidence_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.gap_evidence_records (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    gap_id uuid NOT NULL,
    paper_id uuid NOT NULL,
    evidence_kind character varying(16) NOT NULL,
    evidence_type character varying(120) DEFAULT 'LEGACY'::character varying NOT NULL,
    excerpt text,
    explanation text NOT NULL,
    added_by_id uuid NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    source_location text,
    project_paper_id uuid,
    corpus_paper_id uuid,
    forum_reference_id uuid,
    forum_post_id uuid,
    forum_comment_id uuid,
    evidence_item_id uuid,
    evidence_revision_id uuid,
    CONSTRAINT gap_evidence_revision_pair CHECK (((evidence_item_id IS NULL) = (evidence_revision_id IS NULL)))
);


--
-- Name: gap_validations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.gap_validations (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    gap_id uuid NOT NULL,
    reviewer_id uuid NOT NULL,
    action character varying(32) NOT NULL,
    comment text NOT NULL,
    suggested_changes text,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    gap_version integer DEFAULT 1 NOT NULL,
    CONSTRAINT gap_validations_gap_version_check CHECK ((gap_version > 0))
);


--
-- Name: github_connections; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.github_connections (
    user_id uuid NOT NULL,
    github_user_id character varying(32),
    login character varying(100),
    encrypted_access_token text,
    encrypted_refresh_token text,
    expires_at timestamp(6) with time zone,
    refresh_expires_at timestamp(6) with time zone,
    revision integer DEFAULT 0 NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT github_connections_revision_check CHECK ((revision >= 0)),
    CONSTRAINT github_token_size CHECK (((length(encrypted_access_token) <= 8192) AND (length(encrypted_refresh_token) <= 8192)))
);


--
-- Name: human_reviews; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.human_reviews (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    assignment_id uuid NOT NULL,
    reviewer_id uuid NOT NULL,
    submission_id uuid NOT NULL,
    revision_id uuid NOT NULL,
    template_id uuid,
    status character varying(16) DEFAULT 'DRAFT'::character varying NOT NULL,
    overall_comment text,
    recommendation character varying(24),
    submitted_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    round_number integer DEFAULT 1 NOT NULL,
    template_version_id uuid,
    key_strengths text,
    key_concerns text,
    overall_assessment character varying(24),
    weighted_score double precision,
    reviewer_academic_role character varying(24),
    integrity_checks jsonb DEFAULT '{}'::jsonb NOT NULL,
    client_key uuid,
    submission_hash character(64),
    mentor_action character varying(16),
    feedback_only boolean,
    feedback_integrity_checks jsonb DEFAULT '{}'::jsonb NOT NULL,
    CONSTRAINT human_reviews_integrity_checks_object CHECK ((jsonb_typeof(integrity_checks) = 'object'::text)),
    CONSTRAINT human_reviews_mentor_action_check CHECK (((mentor_action)::text = ANY ((ARRAY['CONTINUE'::character varying, 'SELF_REVISE'::character varying, 'RESUBMIT'::character varying])::text[]))),
    CONSTRAINT human_reviews_overall_assessment_check CHECK (((overall_assessment IS NULL) OR ((overall_assessment)::text = ANY ((ARRAY['STRONG'::character varying, 'MINOR_REVISION'::character varying, 'MAJOR_REVISION'::character varying, 'NOT_READY'::character varying, 'COMPLETE'::character varying])::text[]))))
);


--
-- Name: ingest_dead_letters; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ingest_dead_letters (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    campaign_id uuid NOT NULL,
    partition_id uuid,
    attempt_id uuid,
    state character varying(16) DEFAULT 'open'::character varying NOT NULL,
    reason_code text NOT NULL,
    source_identity text,
    request_fingerprint text,
    payload_hash text,
    details jsonb,
    resolution_note text,
    resolved_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL
);


--
-- Name: institution_domains; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.institution_domains (
    id uuid NOT NULL,
    institution_id uuid NOT NULL,
    domain character varying(255) NOT NULL,
    trusted boolean DEFAULT true NOT NULL,
    status character varying(24) DEFAULT 'ACTIVE'::character varying NOT NULL,
    verification_method character varying(48) DEFAULT 'INSTITUTIONAL_EMAIL'::character varying NOT NULL,
    type character varying(16) DEFAULT 'EMAIL'::character varying NOT NULL,
    allow_subdomains boolean DEFAULT false NOT NULL,
    verified_at timestamp with time zone,
    CONSTRAINT institution_domains_method_check CHECK (((verification_method)::text = ANY ((ARRAY['FEID'::character varying, 'INSTITUTIONAL_EMAIL'::character varying, 'TRUSTED_IDENTITY_PROVIDER'::character varying, 'MANUAL_REVIEW'::character varying, 'ADMIN_REVIEW'::character varying])::text[]))),
    CONSTRAINT institution_domains_status_check CHECK (((status)::text = ANY ((ARRAY['ACTIVE'::character varying, 'INACTIVE'::character varying])::text[]))),
    CONSTRAINT institution_domains_type_check CHECK (((type)::text = ANY ((ARRAY['EMAIL'::character varying, 'WEBSITE'::character varying, 'BOTH'::character varying])::text[])))
);


--
-- Name: institutions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.institutions (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    name character varying(200) NOT NULL,
    ror_id character varying(64),
    verification_policy jsonb DEFAULT '{}'::jsonb NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    slug character varying(160) NOT NULL,
    host_institution boolean DEFAULT false NOT NULL,
    status character varying(24) DEFAULT 'ACTIVE'::character varying NOT NULL,
    CONSTRAINT institutions_status_check CHECK (((status)::text = ANY ((ARRAY['ACTIVE'::character varying, 'INACTIVE'::character varying])::text[])))
);


--
-- Name: journal_issns; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.journal_issns (
    id uuid NOT NULL,
    journal_id uuid NOT NULL,
    issn character varying(32) NOT NULL
);


--
-- Name: journals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.journals (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    openalex_id text,
    eissn text,
    crossref_id text,
    name text NOT NULL,
    publisher text,
    country text,
    type character varying(32) DEFAULT 'journal'::character varying NOT NULL,
    is_open_access boolean DEFAULT false NOT NULL,
    homepage_url text,
    works_count integer DEFAULT 0 NOT NULL,
    cited_by_count integer DEFAULT 0 NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL
);


--
-- Name: keywords; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.keywords (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    legacy_mongo_id character varying(24),
    keyword_name text NOT NULL,
    normalized_name text NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    aliases text[] DEFAULT ARRAY[]::text[] NOT NULL,
    status character varying(16) DEFAULT 'active'::character varying NOT NULL,
    merged_into_id uuid,
    paper_count integer DEFAULT 0 NOT NULL,
    openalex_id character varying(300),
    synced_at timestamp(6) with time zone,
    source_version character varying(120),
    CONSTRAINT keywords_merge_check CHECK ((((status)::text = 'merged'::text) = (merged_into_id IS NOT NULL))),
    CONSTRAINT keywords_merge_self_check CHECK (((merged_into_id IS NULL) OR (merged_into_id <> id))),
    CONSTRAINT keywords_paper_count_check CHECK ((paper_count >= 0)),
    CONSTRAINT keywords_status_check CHECK (((status)::text = ANY ((ARRAY['active'::character varying, 'hidden'::character varying, 'merged'::character varying])::text[])))
);


--
-- Name: knowledge_entities; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.knowledge_entities (
    id uuid NOT NULL,
    kind character varying(32) NOT NULL,
    normalized_name text NOT NULL,
    name text NOT NULL
);


--
-- Name: knowledge_relations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.knowledge_relations (
    id uuid NOT NULL,
    chunk_id uuid NOT NULL,
    entity_id uuid NOT NULL,
    kind character varying(32) NOT NULL,
    quote text NOT NULL
);


--
-- Name: literature_corpora; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.literature_corpora (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    owner_id uuid NOT NULL,
    project_id uuid,
    name character varying(200) NOT NULL,
    topic character varying(300) NOT NULL,
    research_goal text,
    domain text,
    keywords text[] DEFAULT ARRAY[]::text[],
    picoc jsonb DEFAULT '{}'::jsonb NOT NULL,
    search_strategy text,
    status character varying(16) DEFAULT 'DRAFT'::character varying NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL
);


--
-- Name: manuscript_ai_acceptances; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.manuscript_ai_acceptances (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    workspace_id uuid NOT NULL,
    run_id uuid NOT NULL,
    accepted_by_id uuid NOT NULL,
    file_id uuid NOT NULL,
    sequence integer NOT NULL,
    source_version integer NOT NULL,
    source_checksum character(64) NOT NULL,
    proposal_checksum character(64) NOT NULL,
    client_key uuid NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT manuscript_ai_acceptances_sequence_check CHECK ((sequence >= 0)),
    CONSTRAINT manuscript_ai_acceptances_source_version_check CHECK ((source_version > 0))
);


--
-- Name: manuscript_attribution_checks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.manuscript_attribution_checks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    workspace_id uuid NOT NULL,
    snapshot_id uuid NOT NULL,
    version integer NOT NULL,
    status character varying(24) DEFAULT 'PENDING_CONFIRMATION'::character varying NOT NULL,
    proposed_authors jsonb DEFAULT '[]'::jsonb NOT NULL,
    acknowledgements jsonb DEFAULT '[]'::jsonb NOT NULL,
    acknowledgement_text text DEFAULT ''::text NOT NULL,
    omitted_contributors jsonb DEFAULT '[]'::jsonb NOT NULL,
    snapshot_digest_sha256 character(64) NOT NULL,
    created_by_id uuid NOT NULL,
    verified_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    publication_policy jsonb DEFAULT '{}'::jsonb NOT NULL,
    CONSTRAINT manuscript_attribution_checks_status_check CHECK (((status)::text = ANY ((ARRAY['PENDING_CONFIRMATION'::character varying, 'DISPUTED'::character varying, 'VERIFIED'::character varying, 'SUPERSEDED'::character varying])::text[]))),
    CONSTRAINT manuscript_attribution_checks_version_check CHECK ((version > 0))
);


--
-- Name: manuscript_attribution_decisions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.manuscript_attribution_decisions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    check_id uuid NOT NULL,
    project_id uuid NOT NULL,
    user_id uuid NOT NULL,
    participant_kind character varying(24) NOT NULL,
    decision character varying(16) NOT NULL,
    note text DEFAULT ''::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT manuscript_attribution_decisions_decision_check CHECK (((decision)::text = ANY ((ARRAY['CONFIRM'::character varying, 'CLARIFY'::character varying, 'DISPUTE'::character varying])::text[]))),
    CONSTRAINT manuscript_attribution_decisions_participant_kind_check CHECK (((participant_kind)::text = ANY ((ARRAY['AUTHOR'::character varying, 'ACKNOWLEDGED'::character varying, 'CONTRIBUTOR'::character varying, 'ADVISOR'::character varying])::text[])))
);


--
-- Name: manuscript_compilations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.manuscript_compilations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    snapshot_id uuid NOT NULL,
    requested_by_id uuid NOT NULL,
    status character varying(24) DEFAULT 'BLOCKED'::character varying NOT NULL,
    diagnostics text DEFAULT ''::text NOT NULL,
    pdf_data bytea,
    checksum character(64),
    toolchain character varying(200),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    completed_at timestamp with time zone,
    synctex_data bytea,
    tex_live_version character varying(4) DEFAULT '2022'::character varying NOT NULL,
    CONSTRAINT manuscript_compilation_tex_live_version CHECK (((tex_live_version)::text = ANY ((ARRAY['2022'::character varying, '2025'::character varying])::text[]))),
    CONSTRAINT manuscript_compilations_check CHECK ((((status)::text <> 'SUCCESS'::text) OR ((pdf_data IS NOT NULL) AND (checksum IS NOT NULL) AND (toolchain IS NOT NULL)))),
    CONSTRAINT manuscript_compilations_pdf_data_check CHECK (((pdf_data IS NULL) OR (octet_length(pdf_data) <= 26214400))),
    CONSTRAINT manuscript_compilations_status_check CHECK (((status)::text = ANY ((ARRAY['BLOCKED'::character varying, 'QUEUED'::character varying, 'COMPILING'::character varying, 'SUCCESS'::character varying, 'FAILED'::character varying, 'TIMED_OUT'::character varying])::text[]))),
    CONSTRAINT manuscript_synctex_size CHECK (((synctex_data IS NULL) OR (octet_length(synctex_data) <= 2000000)))
);


--
-- Name: manuscript_files; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.manuscript_files (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    path character varying(240) NOT NULL,
    kind character varying(16) NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    sequence integer DEFAULT 0 NOT NULL,
    crdt_state bytea,
    asset_data bytea,
    mime_type character varying(80),
    size_bytes integer DEFAULT 0 NOT NULL,
    checksum character(64),
    deleted_at timestamp with time zone,
    created_by_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    writing_baseline jsonb,
    CONSTRAINT manuscript_file_path_check CHECK (((path)::text !~ '(^/|\\|(^|/)\.\.?(/|$)|[[:cntrl:]])'::text)),
    CONSTRAINT manuscript_file_payload_check CHECK (((((kind)::text = 'TEXT'::text) AND (crdt_state IS NOT NULL) AND (asset_data IS NULL)) OR (((kind)::text = 'ASSET'::text) AND (crdt_state IS NULL) AND (asset_data IS NOT NULL)) OR (((kind)::text = 'FOLDER'::text) AND (crdt_state IS NULL) AND (asset_data IS NULL)))),
    CONSTRAINT manuscript_files_kind_check CHECK (((kind)::text = ANY ((ARRAY['TEXT'::character varying, 'ASSET'::character varying, 'FOLDER'::character varying])::text[]))),
    CONSTRAINT manuscript_files_sequence_check CHECK ((sequence >= 0)),
    CONSTRAINT manuscript_files_size_bytes_check CHECK (((size_bytes >= 0) AND (size_bytes <= 5242880))),
    CONSTRAINT manuscript_files_version_check CHECK ((version > 0))
);


--
-- Name: manuscript_integrity_acknowledgements; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.manuscript_integrity_acknowledgements (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    record_id uuid NOT NULL,
    user_id uuid NOT NULL,
    evidence_digest character(64) NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: manuscript_integrity_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.manuscript_integrity_records (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    workspace_id uuid NOT NULL,
    snapshot_id uuid NOT NULL,
    kind character varying(32) NOT NULL,
    version integer NOT NULL,
    content jsonb NOT NULL,
    evidence_digest character(64) NOT NULL,
    checksum character(64) NOT NULL,
    created_by_id uuid NOT NULL,
    client_key uuid NOT NULL,
    command_hash character(64) NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT manuscript_integrity_records_kind_check CHECK (((kind)::text = ANY ((ARRAY['CITATION_AUDIT'::character varying, 'AI_DECLARATION'::character varying, 'RIGHTS_DECLARATION'::character varying, 'POLICY'::character varying, 'READINESS_REPORT'::character varying])::text[]))),
    CONSTRAINT manuscript_integrity_records_version_check CHECK ((version > 0))
);


--
-- Name: manuscript_remote_bindings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.manuscript_remote_bindings (
    workspace_id uuid NOT NULL,
    repository character varying(201) NOT NULL,
    branch character varying(200) NOT NULL,
    head character(40) NOT NULL,
    baseline jsonb NOT NULL,
    revision integer DEFAULT 1 NOT NULL,
    updated_by_id uuid NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT manuscript_remote_bindings_revision_check CHECK ((revision > 0))
);


--
-- Name: manuscript_snapshot_assets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.manuscript_snapshot_assets (
    snapshot_id uuid NOT NULL,
    file_id uuid NOT NULL,
    data bytea NOT NULL,
    CONSTRAINT manuscript_snapshot_assets_data_check CHECK ((octet_length(data) <= 5242880))
);


--
-- Name: manuscript_snapshots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.manuscript_snapshots (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    project_id uuid NOT NULL,
    label character varying(160) NOT NULL,
    source_version integer NOT NULL,
    manifest jsonb NOT NULL,
    checksum character(64) NOT NULL,
    created_by_id uuid NOT NULL,
    client_key uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    collaboration_state jsonb,
    writing_state jsonb,
    CONSTRAINT manuscript_snapshots_source_version_check CHECK ((source_version > 0))
);


--
-- Name: manuscript_suggestions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.manuscript_suggestions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    file_id uuid NOT NULL,
    author_id uuid NOT NULL,
    client_key uuid NOT NULL,
    original text NOT NULL,
    replacement text NOT NULL,
    note character varying(2000) DEFAULT ''::character varying NOT NULL,
    anchor jsonb NOT NULL,
    source_sequence integer NOT NULL,
    status character varying(16) DEFAULT 'PENDING'::character varying NOT NULL,
    resolved_by_id uuid,
    resolved_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    revision integer DEFAULT 1 NOT NULL,
    CONSTRAINT manuscript_suggestion_resolution CHECK (((((status)::text = 'PENDING'::text) AND (resolved_by_id IS NULL) AND (resolved_at IS NULL)) OR (((status)::text <> 'PENDING'::text) AND (resolved_by_id IS NOT NULL) AND (resolved_at IS NOT NULL)))),
    CONSTRAINT manuscript_suggestions_original_check CHECK ((octet_length(original) <= 400000)),
    CONSTRAINT manuscript_suggestions_replacement_check CHECK ((octet_length(replacement) <= 400000)),
    CONSTRAINT manuscript_suggestions_revision_positive CHECK ((revision > 0)),
    CONSTRAINT manuscript_suggestions_source_sequence_check CHECK ((source_sequence >= 0)),
    CONSTRAINT manuscript_suggestions_status_check CHECK (((status)::text = ANY ((ARRAY['PENDING'::character varying, 'ACCEPTED'::character varying, 'REJECTED'::character varying])::text[])))
);


--
-- Name: manuscript_updates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.manuscript_updates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    file_id uuid NOT NULL,
    actor_id uuid NOT NULL,
    client_session_id uuid NOT NULL,
    client_sequence integer NOT NULL,
    server_sequence integer NOT NULL,
    update bytea NOT NULL,
    checksum character(64) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    writing_spans jsonb,
    CONSTRAINT manuscript_updates_client_sequence_check CHECK ((client_sequence > 0)),
    CONSTRAINT manuscript_updates_server_sequence_check CHECK ((server_sequence >= 0)),
    CONSTRAINT manuscript_updates_update_check CHECK ((octet_length(update) <= 2097152))
);


--
-- Name: manuscript_writing_reports; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.manuscript_writing_reports (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    workspace_id uuid NOT NULL,
    snapshot_id uuid NOT NULL,
    actor_id uuid NOT NULL,
    status character varying(16) DEFAULT 'QUEUED'::character varying NOT NULL,
    result jsonb,
    input_hash character(64),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    calculated_at timestamp with time zone,
    CONSTRAINT manuscript_writing_reports_check CHECK ((((status)::text <> 'COMPLETED'::text) OR ((result IS NOT NULL) AND (input_hash IS NOT NULL) AND (calculated_at IS NOT NULL)))),
    CONSTRAINT manuscript_writing_reports_status_check CHECK (((status)::text = ANY ((ARRAY['QUEUED'::character varying, 'COMPLETED'::character varying, 'FAILED'::character varying])::text[])))
);


--
-- Name: mcp_tool_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mcp_tool_runs (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    report_id uuid,
    user_id uuid,
    tool_name text NOT NULL,
    input jsonb,
    output jsonb,
    duration_ms integer,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL
);


--
-- Name: mentor_access; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mentor_access (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    request_id uuid NOT NULL,
    relationship_id uuid,
    mentor_user_id uuid NOT NULL,
    preset character varying(16) DEFAULT 'ADVISOR'::character varying NOT NULL,
    permissions text[] DEFAULT '{}'::text[] NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    expires_at timestamp with time zone,
    revoked_at timestamp with time zone,
    configured_by_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT mentor_access_preset_check CHECK (((preset)::text = ANY ((ARRAY['OBSERVER'::character varying, 'ADVISOR'::character varying, 'REVIEWER'::character varying])::text[]))),
    CONSTRAINT mentor_access_version_check CHECK ((version > 0))
);


--
-- Name: mentor_access_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mentor_access_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    access_id uuid NOT NULL,
    actor_id uuid NOT NULL,
    type character varying(32) NOT NULL,
    details jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: mentor_agreements; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mentor_agreements (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    access_id uuid NOT NULL,
    proposed_by_id uuid NOT NULL,
    credit_roles text[] NOT NULL,
    acknowledgement text NOT NULL,
    note text DEFAULT ''::text NOT NULL,
    status character varying(16) DEFAULT 'PROPOSED'::character varying NOT NULL,
    responded_by_id uuid,
    responded_at timestamp with time zone,
    client_key uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT mentor_agreements_acknowledgement_check CHECK (((length(TRIM(BOTH FROM acknowledgement)) >= 3) AND (length(TRIM(BOTH FROM acknowledgement)) <= 3000))),
    CONSTRAINT mentor_agreements_status_check CHECK (((status)::text = ANY ((ARRAY['PROPOSED'::character varying, 'ACCEPTED'::character varying, 'REJECTED'::character varying, 'WITHDRAWN'::character varying])::text[])))
);


--
-- Name: mentor_candidates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mentor_candidates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    plan_id uuid NOT NULL,
    mentor_user_id uuid NOT NULL,
    mentor_role character varying(16) NOT NULL,
    priority integer NOT NULL,
    status character varying(16) DEFAULT 'PLANNED'::character varying NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    CONSTRAINT mentor_candidates_mentor_role_check CHECK (((mentor_role)::text = ANY ((ARRAY['UNASSIGNED'::character varying, 'PRIMARY'::character varying, 'SECONDARY'::character varying])::text[]))),
    CONSTRAINT mentor_candidates_priority_check CHECK ((priority > 0)),
    CONSTRAINT mentor_candidates_status_check CHECK (((status)::text = ANY ((ARRAY['PLANNED'::character varying, 'INVITED'::character varying, 'REMOVED'::character varying])::text[])))
);


--
-- Name: mentor_feedback; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mentor_feedback (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    access_id uuid NOT NULL,
    share_id uuid,
    reply_to_id uuid,
    author_id uuid NOT NULL,
    kind character varying(16) NOT NULL,
    body text NOT NULL,
    credit_roles text[] DEFAULT '{}'::text[] NOT NULL,
    status character varying(16) DEFAULT 'PENDING'::character varying NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    handled_by_id uuid,
    handled_at timestamp with time zone,
    response text DEFAULT ''::text NOT NULL,
    client_key uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    resulting_revision_ref character varying(120),
    CONSTRAINT mentor_feedback_body_check CHECK (((length(TRIM(BOTH FROM body)) >= 1) AND (length(TRIM(BOTH FROM body)) <= 5000))),
    CONSTRAINT mentor_feedback_kind_check CHECK (((kind)::text = ANY ((ARRAY['MESSAGE'::character varying, 'COMMENT'::character varying, 'SUGGESTION'::character varying, 'REVIEW'::character varying])::text[]))),
    CONSTRAINT mentor_feedback_status_check CHECK (((status)::text = ANY ((ARRAY['PENDING'::character varying, 'ACCEPTED'::character varying, 'REJECTED'::character varying, 'RESOLVED'::character varying])::text[]))),
    CONSTRAINT mentor_feedback_version_check CHECK ((version > 0))
);


--
-- Name: mentor_invitation_plans; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mentor_invitation_plans (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    created_by_id uuid NOT NULL,
    status character varying(16) DEFAULT 'ACTIVE'::character varying NOT NULL,
    parallel_invitations boolean DEFAULT false NOT NULL,
    closed_roles text[] DEFAULT '{}'::text[] NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    CONSTRAINT mentor_invitation_plans_closed_roles_check CHECK ((closed_roles <@ ARRAY['PRIMARY'::text, 'SECONDARY'::text])),
    CONSTRAINT mentor_invitation_plans_status_check CHECK (((status)::text = ANY ((ARRAY['ACTIVE'::character varying, 'CLOSED'::character varying])::text[]))),
    CONSTRAINT mentor_invitation_plans_version_check CHECK ((version > 0))
);


--
-- Name: mentor_relationships; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mentor_relationships (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    mentor_user_id uuid NOT NULL,
    status character varying(24) DEFAULT 'ACTIVE'::character varying NOT NULL,
    ended_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    ended_by_id uuid,
    source_request_id uuid NOT NULL,
    started_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    end_reason character varying(1000),
    mentor_role character varying(16) DEFAULT 'UNASSIGNED'::character varying NOT NULL,
    CONSTRAINT mentor_relationships_role_check CHECK (((mentor_role)::text = ANY ((ARRAY['UNASSIGNED'::character varying, 'PRIMARY'::character varying, 'SECONDARY'::character varying])::text[]))),
    CONSTRAINT mentor_relationships_status_check CHECK (((status)::text = ANY ((ARRAY['ACTIVE'::character varying, 'ENDED'::character varying])::text[])))
);


--
-- Name: mentor_resource_shares; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mentor_resource_shares (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    access_id uuid NOT NULL,
    kind character varying(24) NOT NULL,
    resource_id uuid NOT NULL,
    section_key character varying(64) DEFAULT ''::character varying NOT NULL,
    title character varying(240) NOT NULL,
    content text NOT NULL,
    shared_by_id uuid NOT NULL,
    revoked_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    access_mode character varying(16),
    source_file_id uuid,
    message character varying(2000),
    CONSTRAINT mentor_resource_shares_access_mode_check CHECK (((access_mode IS NULL) OR (((kind)::text = 'PAPER'::text) AND ((section_key)::text = ''::text) AND ((access_mode)::text = ANY ((ARRAY['VIEW'::character varying, 'COMMENT'::character varying])::text[]))))),
    CONSTRAINT mentor_resource_shares_check CHECK ((((kind)::text <> 'MANUSCRIPT'::text) OR (length(TRIM(BOTH FROM section_key)) > 0))),
    CONSTRAINT mentor_resource_shares_content_check CHECK (((length(content) >= 1) AND (length(content) <= 50000))),
    CONSTRAINT mentor_resource_shares_kind_check CHECK (((kind)::text = ANY ((ARRAY['OVERVIEW'::character varying, 'PAPER'::character varying, 'GAP'::character varying, 'TASK'::character varying, 'MILESTONE'::character varying, 'MANUSCRIPT'::character varying, 'SUBMISSION'::character varying, 'CONTRIBUTION'::character varying])::text[]))),
    CONSTRAINT mentor_resource_shares_title_check CHECK ((length(TRIM(BOTH FROM title)) > 0))
);


--
-- Name: mentor_suggestions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mentor_suggestions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    mentor_user_id uuid NOT NULL,
    suggested_by uuid NOT NULL,
    message character varying(1000) NOT NULL,
    status character varying(24) DEFAULT 'PENDING'::character varying NOT NULL,
    request_id uuid,
    resolved_by uuid,
    resolved_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT mentor_suggestions_message_check CHECK ((length(btrim((message)::text)) > 0)),
    CONSTRAINT mentor_suggestions_status_check CHECK (((status)::text = ANY ((ARRAY['PENDING'::character varying, 'INVITED'::character varying, 'DISMISSED'::character varying])::text[])))
);


--
-- Name: mentorship_application_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mentorship_application_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    application_id uuid NOT NULL,
    actor_id uuid NOT NULL,
    type character varying(32) NOT NULL,
    details jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    client_key uuid,
    command_hash character varying(64)
);


--
-- Name: mentorship_application_notes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mentorship_application_notes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    application_id uuid NOT NULL,
    author_id uuid NOT NULL,
    body character varying(2000) NOT NULL,
    client_key uuid NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: mentorship_applications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mentorship_applications (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    lecturer_id uuid NOT NULL,
    mentor_role character varying(16) DEFAULT 'UNASSIGNED'::character varying NOT NULL,
    message character varying(2000) NOT NULL,
    areas text[] DEFAULT ARRAY[]::text[] NOT NULL,
    methodologies text[] DEFAULT ARRAY[]::text[] NOT NULL,
    capabilities text[] DEFAULT ARRAY[]::text[] NOT NULL,
    availability character varying(1000) NOT NULL,
    status character varying(24) DEFAULT 'APPLIED'::character varying NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    submission_key uuid NOT NULL,
    submission_hash character varying(64) NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT mentorship_application_status CHECK (((status)::text = ANY ((ARRAY['APPLIED'::character varying, 'SHORTLISTED'::character varying, 'INVITED'::character varying, 'ACCEPTED'::character varying, 'DECLINED'::character varying, 'WITHDRAWN'::character varying, 'CLOSED'::character varying])::text[]))),
    CONSTRAINT mentorship_application_version CHECK ((version > 0)),
    CONSTRAINT mentorship_applications_mentor_role_check CHECK (((mentor_role)::text = ANY ((ARRAY['UNASSIGNED'::character varying, 'PRIMARY'::character varying, 'SECONDARY'::character varying])::text[])))
);


--
-- Name: mentorship_attachments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mentorship_attachments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    uploaded_by_id uuid NOT NULL,
    file_name character varying(180) NOT NULL,
    mime_type character varying(100) NOT NULL,
    byte_size integer NOT NULL,
    sha256 character varying(64) NOT NULL,
    content bytea NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    CONSTRAINT mentorship_attachments_byte_size_check CHECK (((byte_size > 0) AND (byte_size <= 5242880))),
    CONSTRAINT mentorship_attachments_check CHECK ((octet_length(content) = byte_size)),
    CONSTRAINT mentorship_attachments_mime_type_check CHECK (((mime_type)::text = ANY ((ARRAY['application/pdf'::character varying, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'::character varying, 'image/jpeg'::character varying, 'image/png'::character varying, 'image/webp'::character varying])::text[])))
);


--
-- Name: mentorship_drafts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mentorship_drafts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    user_id uuid NOT NULL,
    direction character varying(32) NOT NULL,
    mentor_role character varying(16) DEFAULT 'UNASSIGNED'::character varying NOT NULL,
    message text DEFAULT ''::text NOT NULL,
    attachment_ids uuid[] DEFAULT ARRAY[]::uuid[] NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    recipient_key character varying(36) DEFAULT ''::character varying NOT NULL,
    dossier jsonb,
    CONSTRAINT mentorship_drafts_attachment_ids_check CHECK ((cardinality(attachment_ids) <= 5)),
    CONSTRAINT mentorship_drafts_direction_check CHECK (((direction)::text = ANY ((ARRAY['PROJECT_TO_LECTURER'::character varying, 'LECTURER_TO_PROJECT'::character varying])::text[]))),
    CONSTRAINT mentorship_drafts_mentor_role_check CHECK (((mentor_role)::text = ANY ((ARRAY['UNASSIGNED'::character varying, 'PRIMARY'::character varying, 'SECONDARY'::character varying])::text[]))),
    CONSTRAINT mentorship_drafts_message_check CHECK ((length(message) <= 1000))
);


--
-- Name: mentorship_request_attachments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mentorship_request_attachments (
    request_id uuid NOT NULL,
    attachment_id uuid NOT NULL
);


--
-- Name: mentorship_request_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mentorship_request_messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    request_id uuid NOT NULL,
    project_id uuid NOT NULL,
    author_id uuid NOT NULL,
    body character varying(2000) NOT NULL,
    client_key uuid NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    CONSTRAINT mentorship_request_messages_body_check CHECK ((char_length(btrim((body)::text)) >= 1))
);


--
-- Name: mentorship_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mentorship_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    mentor_user_id uuid NOT NULL,
    requested_by uuid NOT NULL,
    direction character varying(32) DEFAULT 'PROJECT_TO_LECTURER'::character varying NOT NULL,
    status character varying(24) DEFAULT 'PENDING'::character varying NOT NULL,
    message text,
    response_note text,
    close_reason character varying(48),
    idempotency_key character varying(80),
    responded_at timestamp(6) with time zone,
    expires_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    mentor_role character varying(16) DEFAULT 'UNASSIGNED'::character varying NOT NULL,
    invitation_snapshot jsonb,
    reservation_enforced boolean DEFAULT true NOT NULL,
    candidate_id uuid,
    application_id uuid,
    proposal_version integer DEFAULT 1 NOT NULL,
    previous_request_id uuid,
    terms_snapshot jsonb,
    CONSTRAINT mentorship_requests_direction_check CHECK (((direction)::text = ANY ((ARRAY['PROJECT_TO_LECTURER'::character varying, 'LECTURER_TO_PROJECT'::character varying])::text[]))),
    CONSTRAINT mentorship_requests_proposal_version_check CHECK ((proposal_version >= 1)),
    CONSTRAINT mentorship_requests_role_check CHECK (((mentor_role)::text = ANY ((ARRAY['UNASSIGNED'::character varying, 'PRIMARY'::character varying, 'SECONDARY'::character varying])::text[]))),
    CONSTRAINT mentorship_requests_status_check CHECK (((status)::text = ANY ((ARRAY['PENDING'::character varying, 'ACCEPTED'::character varying, 'DECLINED'::character varying, 'CANCELLED'::character varying, 'CANCELED_BY_PROJECT'::character varying, 'EXPIRED'::character varying, 'CLOSED_CAPACITY_REACHED'::character varying, 'SUPERSEDED'::character varying])::text[])))
);


--
-- Name: moderation_appeals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.moderation_appeals (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    moderation_action_id uuid NOT NULL,
    appellant_id uuid NOT NULL,
    reason text NOT NULL,
    status character varying(24) DEFAULT 'SUBMITTED'::character varying NOT NULL,
    submitted_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    submit_deadline_at timestamp(6) with time zone NOT NULL,
    reviewed_by uuid,
    reviewed_at timestamp(6) with time zone,
    decision_reason text,
    sole_admin_exception boolean DEFAULT false NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: notification_reads; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notification_reads (
    notification_id uuid NOT NULL,
    user_id uuid NOT NULL,
    read_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: notifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notifications (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    user_id uuid,
    role character varying(32),
    title text NOT NULL,
    message text NOT NULL,
    type text NOT NULL,
    paper_id uuid,
    target_kind character varying(32),
    target_legacy_mongo_id character varying(24),
    target_uuid uuid,
    is_read boolean DEFAULT false NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    event_key character varying(200),
    email_payload jsonb,
    email_status character varying(24),
    email_claimed_at timestamp(6) with time zone,
    email_sent_at timestamp(6) with time zone,
    dispatched_at timestamp(6) with time zone,
    push_sent_at timestamp(6) with time zone,
    message_key character varying(80),
    message_params jsonb,
    CONSTRAINT notifications_email_status_check CHECK (((email_status)::text = ANY ((ARRAY['PENDING'::character varying, 'SENDING'::character varying, 'SENT'::character varying, 'FAILED'::character varying, 'SKIPPED'::character varying, 'UNCERTAIN'::character varying])::text[])))
);


--
-- Name: oauth_accounts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.oauth_accounts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    provider character varying(32) NOT NULL,
    provider_account_id character varying(255) NOT NULL,
    email character varying(320),
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: openalex_ingest_campaigns; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.openalex_ingest_campaigns (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    campaign_key text NOT NULL,
    provider_name text DEFAULT 'openalex'::text NOT NULL,
    campaign_kind character varying(16) NOT NULL,
    state character varying(40) DEFAULT 'draft'::character varying NOT NULL,
    target_unique_works integer NOT NULL,
    manifest jsonb NOT NULL,
    progress jsonb DEFAULT '{}'::jsonb NOT NULL,
    started_at timestamp(6) with time zone,
    completed_at timestamp(6) with time zone,
    failure_reason text,
    completion_note text,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    target_tag_id uuid
);


--
-- Name: openalex_ingest_page_attempts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.openalex_ingest_page_attempts (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    campaign_id uuid NOT NULL,
    partition_id uuid NOT NULL,
    idempotency_key text NOT NULL,
    cursor_before text,
    cursor_after text,
    request_fingerprint text NOT NULL,
    response_hash text,
    state character varying(24) DEFAULT 'started'::character varying NOT NULL,
    expected_result_count integer DEFAULT 0 NOT NULL,
    accepted_count integer DEFAULT 0 NOT NULL,
    rejected_count integer DEFAULT 0 NOT NULL,
    conflict_count integer DEFAULT 0 NOT NULL,
    error_message text,
    committed_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL
);


--
-- Name: openalex_ingest_partitions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.openalex_ingest_partitions (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    campaign_id uuid NOT NULL,
    partition_key text NOT NULL,
    cohort_id text NOT NULL,
    stratum_key text NOT NULL,
    filter_expression text NOT NULL,
    planned_population integer NOT NULL,
    target_count integer NOT NULL,
    selection_method character varying(24) NOT NULL,
    seed integer,
    state character varying(24) DEFAULT 'planned'::character varying NOT NULL,
    checkpoint_cursor text,
    accepted_count integer DEFAULT 0 NOT NULL,
    committed_attempts integer DEFAULT 0 NOT NULL,
    checkpoint_version integer DEFAULT 0 NOT NULL,
    lease_owner_id text,
    lease_expires_at timestamp(6) with time zone,
    lease_heartbeat_at timestamp(6) with time zone,
    last_error text,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL
);


--
-- Name: openalex_refresh_watermarks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.openalex_refresh_watermarks (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    refresh_policy_key text NOT NULL,
    provider_name text DEFAULT 'openalex'::text NOT NULL,
    last_successful_at timestamp(6) with time zone,
    source_updated_since timestamp(6) with time zone,
    overlap_hours integer DEFAULT 72 NOT NULL,
    last_campaign_id uuid,
    state character varying(16) DEFAULT 'idle'::character varying NOT NULL,
    failure_reason text,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL
);


--
-- Name: orcid_imported_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.orcid_imported_records (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    identity_link_id uuid,
    orcid character varying(32) NOT NULL,
    environment character varying(16) DEFAULT 'PRODUCTION'::character varying NOT NULL,
    record_type character varying(24) NOT NULL,
    source_key character varying(180) NOT NULL,
    put_code character varying(64),
    title character varying(500),
    subtitle character varying(500),
    organization_name character varying(240),
    department_name character varying(240),
    role_title character varying(240),
    publication_year integer,
    start_year integer,
    end_year integer,
    work_type character varying(80),
    is_preprint boolean DEFAULT false NOT NULL,
    journal_title character varying(300),
    doi character varying(200),
    external_ids jsonb DEFAULT '[]'::jsonb NOT NULL,
    url character varying(500),
    source_name character varying(240),
    source_client_id character varying(120),
    assertion_origin character varying(32) DEFAULT 'ORCID_RECORD_HOLDER'::character varying NOT NULL,
    reconciliation_status character varying(32) DEFAULT 'IMPORTED_FROM_ORCID'::character varying NOT NULL,
    matched_paper_id uuid,
    matched_openalex_id character varying(64),
    reconciliation_note character varying(400),
    visibility character varying(24) DEFAULT 'PRIVATE'::character varying NOT NULL,
    withdrawn_at timestamp(6) with time zone,
    removed_by_user_at timestamp(6) with time zone,
    last_seen_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    imported_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    start_month integer,
    end_month integer
);


--
-- Name: orcid_recovery_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.orcid_recovery_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    destination_user_id uuid NOT NULL,
    source_user_id uuid NOT NULL,
    source_identity_id uuid NOT NULL,
    orcid character varying(19) NOT NULL,
    environment character varying(16) NOT NULL,
    status character varying(16) DEFAULT 'PENDING'::character varying NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    submission_key uuid NOT NULL,
    submission_hash character varying(64) NOT NULL,
    ownership_evidence text NOT NULL,
    oauth_verified_at timestamp with time zone NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    approval_basis character varying(32),
    reviewed_by_id uuid,
    reviewed_at timestamp with time zone,
    verification_reference text,
    reason_code character varying(40),
    disputed_at timestamp with time zone,
    completed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT orcid_recovery_requests_approval_basis_check CHECK (((approval_basis)::text = ANY ((ARRAY['OLD_ACCOUNT_CONTROL'::character varying, 'ADMIN_REVIEW'::character varying])::text[]))),
    CONSTRAINT orcid_recovery_requests_check CHECK ((source_user_id <> destination_user_id)),
    CONSTRAINT orcid_recovery_requests_check1 CHECK ((((status)::text <> ALL ((ARRAY['APPROVED'::character varying, 'COMPLETED'::character varying])::text[])) OR ((approval_basis IS NOT NULL) AND (reviewed_by_id IS NOT NULL) AND (reviewed_at IS NOT NULL) AND (((status)::text = 'COMPLETED'::text) OR (disputed_at IS NULL))))),
    CONSTRAINT orcid_recovery_requests_environment_check CHECK (((environment)::text = ANY ((ARRAY['SANDBOX'::character varying, 'PRODUCTION'::character varying])::text[]))),
    CONSTRAINT orcid_recovery_requests_orcid_check CHECK (((orcid)::text ~ '^[0-9]{4}-[0-9]{4}-[0-9]{4}-[0-9]{3}[0-9X]$'::text)),
    CONSTRAINT orcid_recovery_requests_status_check CHECK (((status)::text = ANY ((ARRAY['PENDING'::character varying, 'APPROVED'::character varying, 'REJECTED'::character varying, 'CANCELLED'::character varying, 'EXPIRED'::character varying, 'COMPLETED'::character varying])::text[]))),
    CONSTRAINT orcid_recovery_requests_version_check CHECK ((version > 0))
);


--
-- Name: orcid_sync_states; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.orcid_sync_states (
    user_id uuid NOT NULL,
    identity_link_id uuid,
    orcid character varying(32),
    environment character varying(16) DEFAULT 'PRODUCTION'::character varying NOT NULL,
    status character varying(24) DEFAULT 'NEVER_SYNCED'::character varying NOT NULL,
    last_synced_at timestamp(6) with time zone,
    last_attempted_at timestamp(6) with time zone,
    last_error_code character varying(64),
    last_error_summary character varying(240),
    imported_works_count integer DEFAULT 0 NOT NULL,
    imported_education_count integer DEFAULT 0 NOT NULL,
    imported_employment_count integer DEFAULT 0 NOT NULL,
    imported_keywords_count integer DEFAULT 0 NOT NULL,
    withdrawn_count integer DEFAULT 0 NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: paper_authors; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.paper_authors (
    paper_id uuid NOT NULL,
    author_id uuid,
    display_name text NOT NULL,
    "position" integer NOT NULL,
    is_corresponding boolean DEFAULT false NOT NULL
);


--
-- Name: paper_chunks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.paper_chunks (
    id uuid NOT NULL,
    document_id uuid NOT NULL,
    "position" integer NOT NULL,
    page_number integer,
    text text NOT NULL,
    content_hash character varying(64) NOT NULL,
    embedding public.vector(768),
    CONSTRAINT paper_chunks_page_number_check CHECK ((page_number > 0)),
    CONSTRAINT paper_chunks_position_check CHECK (("position" >= 0))
);


--
-- Name: paper_cohort_memberships; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.paper_cohort_memberships (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    paper_id uuid NOT NULL,
    cohort_id text NOT NULL,
    campaign_id uuid NOT NULL,
    stratum_key text NOT NULL,
    sampling_weight double precision,
    selection_method character varying(32) NOT NULL,
    policy_version text NOT NULL,
    reason character varying(32) NOT NULL,
    source_population integer,
    selected_at timestamp(6) with time zone NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL
);


--
-- Name: paper_documents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.paper_documents (
    id uuid NOT NULL,
    paper_id uuid NOT NULL,
    status character varying(24) DEFAULT 'queued'::character varying NOT NULL,
    source_kind character varying(24) DEFAULT 'abstract'::character varying NOT NULL,
    source_hash character varying(64) NOT NULL,
    content_hash character varying(64),
    index_version text,
    indexing_token uuid,
    page_count integer DEFAULT 0 NOT NULL,
    warnings text[] DEFAULT '{}'::text[] NOT NULL,
    error_message text,
    indexed_at timestamp with time zone,
    updated_at timestamp with time zone NOT NULL,
    CONSTRAINT paper_documents_page_count_check CHECK ((page_count >= 0)),
    CONSTRAINT paper_documents_source_kind_check CHECK (((source_kind)::text = ANY ((ARRAY['abstract'::character varying, 'uploaded_pdf'::character varying, 'open_access_pdf'::character varying])::text[]))),
    CONSTRAINT paper_documents_status_check CHECK (((status)::text = ANY ((ARRAY['queued'::character varying, 'processing'::character varying, 'ready'::character varying, 'failed'::character varying])::text[])))
);


--
-- Name: paper_downloads; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.paper_downloads (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    paper_id uuid NOT NULL,
    user_id uuid NOT NULL,
    cost integer DEFAULT 0 NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL
);


--
-- Name: paper_format_checks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.paper_format_checks (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    user_id uuid NOT NULL,
    file_name text NOT NULL,
    preset text NOT NULL,
    passed boolean NOT NULL,
    summary text DEFAULT ''::text NOT NULL,
    measurements jsonb DEFAULT '{}'::jsonb NOT NULL,
    report_markdown text DEFAULT ''::text NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL
);


--
-- Name: paper_identities; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.paper_identities (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    provider character varying(32) NOT NULL,
    normalized_value text NOT NULL,
    paper_id uuid NOT NULL,
    first_seen_campaign_id uuid,
    last_verified_at timestamp(6) with time zone NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL
);


--
-- Name: paper_keywords; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.paper_keywords (
    paper_id uuid NOT NULL,
    keyword_id uuid,
    keyword_name text NOT NULL,
    detected_by character varying(24) DEFAULT 'openalex'::character varying NOT NULL,
    confidence double precision,
    "position" integer NOT NULL
);


--
-- Name: paper_quality_checks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.paper_quality_checks (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    paper_id uuid NOT NULL,
    has_title boolean DEFAULT false NOT NULL,
    has_abstract boolean DEFAULT false NOT NULL,
    has_doi boolean DEFAULT false NOT NULL,
    has_journal boolean DEFAULT false NOT NULL,
    has_publication_year boolean DEFAULT false NOT NULL,
    has_authors boolean DEFAULT false NOT NULL,
    has_open_access_url boolean DEFAULT false NOT NULL,
    quality_score double precision DEFAULT 0 NOT NULL,
    check_status character varying(16) DEFAULT 'fail'::character varying NOT NULL,
    checked_at timestamp(6) with time zone NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    CONSTRAINT paper_quality_checks_score_check CHECK (((quality_score >= (0)::double precision) AND (quality_score <= (1)::double precision)))
);


--
-- Name: paper_reviews; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.paper_reviews (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    user_id uuid NOT NULL,
    paper_id uuid,
    file_name text NOT NULL,
    file_size integer DEFAULT 0 NOT NULL,
    strictness character varying(16) DEFAULT 'balanced'::character varying NOT NULL,
    model text NOT NULL,
    status character varying(24) DEFAULT 'pending'::character varying NOT NULL,
    recommendation text DEFAULT 'Borderline'::text NOT NULL,
    scores jsonb DEFAULT '{}'::jsonb NOT NULL,
    profile jsonb DEFAULT '{}'::jsonb NOT NULL,
    bilingual_review jsonb DEFAULT '{}'::jsonb NOT NULL,
    report_markdown text,
    artifacts_dir text,
    error_message text,
    credits_charged integer DEFAULT 0 NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    analysis jsonb DEFAULT '{}'::jsonb NOT NULL
);


--
-- Name: paper_source_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.paper_source_records (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    paper_id uuid NOT NULL,
    provider_id uuid NOT NULL,
    external_record_id text,
    raw_metadata jsonb,
    metadata_hash text,
    fetched_at timestamp(6) with time zone NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL
);


--
-- Name: paper_tags; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.paper_tags (
    paper_id uuid NOT NULL,
    tag_id uuid NOT NULL,
    source character varying(16) NOT NULL,
    confidence double precision,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT paper_tags_confidence_check CHECK (((confidence IS NULL) OR ((confidence >= (0)::double precision) AND (confidence <= (1)::double precision)))),
    CONSTRAINT paper_tags_source_check CHECK (((source)::text = ANY ((ARRAY['rule'::character varying, 'embedding'::character varying, 'manual'::character varying, 'blocked'::character varying])::text[])))
);


--
-- Name: paper_topics; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.paper_topics (
    paper_id uuid NOT NULL,
    topic_id uuid,
    openalex_topic_id text,
    topic_name text NOT NULL,
    detected_by character varying(24) DEFAULT 'openalex'::character varying NOT NULL,
    confidence double precision,
    is_primary boolean DEFAULT false NOT NULL,
    subfield_id text,
    subfield_name text,
    field_id text,
    field_name text,
    domain_id text,
    domain_name text,
    "position" integer NOT NULL
);


--
-- Name: paper_translations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.paper_translations (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    paper_id uuid NOT NULL,
    source_language character varying(24) NOT NULL,
    target_language character varying(24) NOT NULL,
    source_text_hash text NOT NULL,
    translated_title text NOT NULL,
    translated_abstract text DEFAULT ''::text NOT NULL,
    provider text NOT NULL,
    provider_version text NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL
);


--
-- Name: papers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.papers (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    doi text,
    openalex_id text,
    semantic_scholar_id text,
    arxiv_id text,
    pubmed_id text,
    title text NOT NULL,
    abstract_text text,
    journal_id uuid,
    journal_name text,
    publication_year integer NOT NULL,
    publication_date date,
    paper_kind character varying(32) DEFAULT 'article'::character varying NOT NULL,
    language character varying(16) DEFAULT 'und'::character varying NOT NULL,
    open_access_status character varying(24) DEFAULT 'unknown'::character varying NOT NULL,
    open_access_url text,
    paper_link text,
    license_name text,
    citation_count integer DEFAULT 0 NOT NULL,
    fwci double precision,
    citation_normalized_percentile jsonb,
    related_works_count integer DEFAULT 0 NOT NULL,
    primary_provider character varying(32) NOT NULL,
    pdf_path text,
    requested_by_id uuid,
    uploaded_by_id uuid,
    uploaded_at timestamp(6) with time zone,
    upload_rewarded_at timestamp(6) with time zone,
    rejection_reason text,
    paper_status character varying(40) DEFAULT 'pending'::character varying NOT NULL,
    data_status character varying(24) DEFAULT 'draft'::character varying NOT NULL,
    data_quality_score double precision DEFAULT 0 NOT NULL,
    is_ai_analyzable boolean DEFAULT false NOT NULL,
    metadata_score double precision DEFAULT 0 NOT NULL,
    source_score double precision DEFAULT 0 NOT NULL,
    duplicate_score double precision DEFAULT 0 NOT NULL,
    relevance_score double precision DEFAULT 0 NOT NULL,
    prestige_score double precision DEFAULT 0 NOT NULL,
    utility_score double precision DEFAULT 0 NOT NULL,
    quality_score double precision DEFAULT 0 NOT NULL,
    quality_tier integer DEFAULT 0 NOT NULL,
    quality_tier_name text DEFAULT 'Invalid'::text NOT NULL,
    download_cost integer,
    upload_credit_reward integer DEFAULT 0 NOT NULL,
    average_rating double precision DEFAULT 0 NOT NULL,
    total_ratings integer DEFAULT 0 NOT NULL,
    download_count integer DEFAULT 0 NOT NULL,
    view_count integer DEFAULT 0 NOT NULL,
    embedding public.vector(768),
    embedding_model text,
    embedding_version text,
    embedding_dimensions integer,
    embedding_updated_at timestamp(6) with time zone,
    referenced_works text[] DEFAULT ARRAY[]::text[],
    related_works text[] DEFAULT ARRAY[]::text[],
    ai_score jsonb,
    ai_analysis jsonb,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    search_document tsvector GENERATED ALWAYS AS ((setweight(to_tsvector('simple'::regconfig, COALESCE(title, ''::text)), 'A'::"char") || setweight(to_tsvector('simple'::regconfig, COALESCE(abstract_text, ''::text)), 'B'::"char"))) STORED,
    ingest_source character varying(32),
    ingest_source_detail text,
    CONSTRAINT papers_data_status_check CHECK (((data_status)::text = ANY ((ARRAY['draft'::character varying, 'active'::character varying, 'low-quality'::character varying, 'archived'::character varying])::text[]))),
    CONSTRAINT papers_embedding_dimensions_check CHECK (((embedding IS NULL) OR (public.vector_dims(embedding) = 768))),
    CONSTRAINT papers_kind_check CHECK (((paper_kind)::text = ANY ((ARRAY['article'::character varying, 'proceedings'::character varying, 'preprint'::character varying, 'review'::character varying, 'book-chapter'::character varying, 'other'::character varying])::text[]))),
    CONSTRAINT papers_open_access_status_check CHECK (((open_access_status)::text = ANY ((ARRAY['gold'::character varying, 'green'::character varying, 'hybrid'::character varying, 'bronze'::character varying, 'closed'::character varying, 'unknown'::character varying])::text[]))),
    CONSTRAINT papers_provider_check CHECK (((primary_provider)::text = ANY ((ARRAY['openalex'::character varying, 'semanticscholar'::character varying, 'crossref'::character varying, 'arxiv'::character varying, 'user'::character varying])::text[]))),
    CONSTRAINT papers_status_check CHECK (((paper_status)::text = ANY ((ARRAY['pending'::character varying, 'not-downloaded'::character varying, 'downloaded'::character varying, 'rejected'::character varying, 'pending-requester-acceptance'::character varying])::text[])))
);


--
-- Name: password_reset_tokens; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.password_reset_tokens (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    token_hash text NOT NULL,
    expires_at timestamp(6) with time zone NOT NULL,
    consumed_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: payment_orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payment_orders (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    order_code bigint NOT NULL,
    user_id uuid NOT NULL,
    amount integer NOT NULL,
    credits integer NOT NULL,
    status character varying(16) DEFAULT 'pending'::character varying NOT NULL,
    payment_link_id text,
    checkout_url text,
    qr_code text,
    paid_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL
);


--
-- Name: plan_revisions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.plan_revisions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    plan_id uuid NOT NULL,
    version integer NOT NULL,
    snapshot jsonb NOT NULL,
    changed_by_id uuid,
    change_summary character varying(500),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT plan_revisions_version_check CHECK ((version > 0))
);


--
-- Name: plan_shares; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.plan_shares (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    revision_id uuid NOT NULL,
    relationship_id uuid NOT NULL,
    shared_by_id uuid NOT NULL,
    revoked_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: platform_ai_connections; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.platform_ai_connections (
    id uuid NOT NULL,
    name character varying(100) NOT NULL,
    provider character varying(24) NOT NULL,
    base_url text NOT NULL,
    encrypted_key text,
    fast_model text NOT NULL,
    deep_model text NOT NULL,
    is_active boolean DEFAULT false NOT NULL,
    created_by_id uuid,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    CONSTRAINT platform_ai_connections_provider_check CHECK (((provider)::text = ANY ((ARRAY['gemini'::character varying, 'openai-compatible'::character varying])::text[])))
);


--
-- Name: platform_api_keys; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.platform_api_keys (
    id uuid NOT NULL,
    provider character varying(32) NOT NULL,
    label character varying(100) NOT NULL,
    encrypted_key text NOT NULL,
    key_hint character varying(8) NOT NULL,
    priority integer DEFAULT 100 NOT NULL,
    is_enabled boolean DEFAULT true NOT NULL,
    cooldown_until timestamp(6) with time zone,
    invalid_at timestamp(6) with time zone,
    last_error text,
    last_error_at timestamp(6) with time zone,
    last_used_at timestamp(6) with time zone,
    success_count bigint DEFAULT 0 NOT NULL,
    failure_count integer DEFAULT 0 NOT NULL,
    created_by_id uuid,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    purpose character varying(16) DEFAULT 'ALL'::character varying NOT NULL,
    base_url character varying(500),
    model character varying(200),
    CONSTRAINT platform_api_keys_endpoint_check CHECK ((((provider)::text <> 'OPENAI_COMPATIBLE'::text) OR ((base_url IS NOT NULL) AND (model IS NOT NULL)))),
    CONSTRAINT platform_api_keys_provider_check CHECK (((provider)::text = ANY ((ARRAY['GEMINI'::character varying, 'OPENALEX'::character varying, 'OPENAI_COMPATIBLE'::character varying])::text[]))),
    CONSTRAINT platform_api_keys_purpose_check CHECK ((((purpose)::text = ANY ((ARRAY['ALL'::character varying, 'GENERATE'::character varying, 'EMBED'::character varying])::text[])) OR (((purpose)::text = 'KNOWLEDGE_EMBED'::text) AND ((provider)::text = 'GEMINI'::text))))
);


--
-- Name: platform_embedding_connections; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.platform_embedding_connections (
    id uuid NOT NULL,
    name character varying(100) NOT NULL,
    base_url text NOT NULL,
    encrypted_key text,
    model text NOT NULL,
    verified_similarity double precision,
    is_active boolean DEFAULT false NOT NULL,
    created_by_id uuid,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL
);


--
-- Name: project_activities; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_activities (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    actor_id uuid,
    type character varying(48) NOT NULL,
    entity_kind character varying(32),
    entity_id character varying(64),
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    source_module character varying(32),
    artifact_version integer,
    idempotency_key character varying(160)
);


--
-- Name: project_chat_citations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_chat_citations (
    message_id uuid NOT NULL,
    paper_id uuid NOT NULL,
    "position" integer NOT NULL,
    citation_number integer,
    source_kind character varying(24),
    excerpt text,
    page_number integer,
    chunk_id uuid
);


--
-- Name: project_chat_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_chat_messages (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    project_id uuid NOT NULL,
    user_id uuid NOT NULL,
    scope character varying(16) DEFAULT 'private'::character varying NOT NULL,
    role character varying(16) NOT NULL,
    content text NOT NULL,
    credit_transaction_id uuid,
    credit_cost integer,
    is_pinned boolean DEFAULT false NOT NULL,
    pinned_at timestamp(6) with time zone,
    pinned_by_id uuid,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    client_key uuid,
    retrieval_meta jsonb
);


--
-- Name: project_contribution_history; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_contribution_history (
    id uuid NOT NULL,
    proposal_id uuid NOT NULL,
    action character varying(24) NOT NULL,
    actor_id uuid NOT NULL,
    note text,
    created_at timestamp(6) with time zone NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    snapshot jsonb DEFAULT '{}'::jsonb NOT NULL
);


--
-- Name: project_contribution_proposals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_contribution_proposals (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    project_id uuid NOT NULL,
    contributor_id uuid NOT NULL,
    roles text[] DEFAULT ARRAY[]::text[],
    description text NOT NULL,
    evidence text,
    visibility character varying(16) DEFAULT 'PUBLIC'::character varying NOT NULL,
    status character varying(32) DEFAULT 'PENDING_CONFIRMATION'::character varying NOT NULL,
    confirmation_required_from character varying(16) NOT NULL,
    proposed_by_id uuid NOT NULL,
    confirmed_by_id uuid,
    confirmed_at timestamp(6) with time zone,
    rejected_by_id uuid,
    rejected_at timestamp(6) with time zone,
    rejection_reason text,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    title character varying(240) DEFAULT ''::character varying NOT NULL,
    source character varying(24) DEFAULT 'LEGACY'::character varying NOT NULL,
    work_date timestamp with time zone DEFAULT now() NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    client_key uuid,
    evidence_refs jsonb DEFAULT '[]'::jsonb NOT NULL,
    category character varying(40) DEFAULT 'EXECUTION_VALIDATION'::character varying NOT NULL,
    outcome text DEFAULT ''::text NOT NULL,
    milestone_id uuid,
    external_evidence jsonb DEFAULT '[]'::jsonb NOT NULL,
    CONSTRAINT project_contribution_proposals_category_check CHECK (((category)::text = ANY ((ARRAY['CONCEPTUALIZATION_METHODOLOGY'::character varying, 'LITERATURE_DATA'::character varying, 'EXECUTION_VALIDATION'::character varying, 'WRITING_REVISION'::character varying])::text[])))
);


--
-- Name: project_decisions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_decisions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    decision character varying(500) NOT NULL,
    context text DEFAULT ''::text NOT NULL,
    alternatives text DEFAULT ''::text NOT NULL,
    rationale text NOT NULL,
    target_kind character varying(32),
    target_id uuid,
    thread_id uuid,
    recorded_by_id uuid NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT project_decisions_check CHECK (((target_kind IS NULL) = (target_id IS NULL))),
    CONSTRAINT project_decisions_decision_check CHECK ((length(btrim((decision)::text)) > 0)),
    CONSTRAINT project_decisions_rationale_check CHECK ((length(btrim(rationale)) > 0)),
    CONSTRAINT project_decisions_version_check CHECK ((version > 0))
);


--
-- Name: project_discussions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_discussions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    title character varying(240) NOT NULL,
    body text NOT NULL,
    category character varying(32) DEFAULT 'GENERAL'::character varying NOT NULL,
    status character varying(16) DEFAULT 'OPEN'::character varying NOT NULL,
    conclusion text DEFAULT ''::text NOT NULL,
    author_id uuid NOT NULL,
    target_kind character varying(32),
    target_id uuid,
    mentor_relationship_id uuid,
    client_key uuid NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    context jsonb DEFAULT '{}'::jsonb NOT NULL,
    CONSTRAINT project_discussions_category_check CHECK (((category)::text = ANY ((ARRAY['GENERAL'::character varying, 'RESEARCH_QUESTION'::character varying, 'EVIDENCE'::character varying, 'DECISION_NEEDED'::character varying, 'MENTOR_QUESTION'::character varying])::text[]))),
    CONSTRAINT project_discussions_check CHECK (((target_kind IS NULL) = (target_id IS NULL))),
    CONSTRAINT project_discussions_check2 CHECK ((((status)::text <> 'RESOLVED'::text) OR (length(btrim(conclusion)) > 0))),
    CONSTRAINT project_discussions_mentor_target_check CHECK (((mentor_relationship_id IS NULL) OR (((category)::text = 'MENTOR_QUESTION'::text) AND ((target_kind)::text = ANY ((ARRAY['PLAN_REVISION'::character varying, 'MANUSCRIPT_SNAPSHOT'::character varying])::text[]))))),
    CONSTRAINT project_discussions_status_check CHECK (((status)::text = ANY ((ARRAY['OPEN'::character varying, 'RESOLVED'::character varying])::text[]))),
    CONSTRAINT project_discussions_title_check CHECK ((length(btrim((title)::text)) > 0)),
    CONSTRAINT project_discussions_version_check CHECK ((version > 0))
);


--
-- Name: project_evidence_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_evidence_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    paper_id uuid NOT NULL,
    claim text NOT NULL,
    quotation text DEFAULT ''::text NOT NULL,
    locator text DEFAULT ''::text NOT NULL,
    context text DEFAULT ''::text NOT NULL,
    methodology text DEFAULT ''::text NOT NULL,
    population text DEFAULT ''::text NOT NULL,
    results text DEFAULT ''::text NOT NULL,
    limitations text DEFAULT ''::text NOT NULL,
    themes text[] DEFAULT '{}'::text[] NOT NULL,
    origin character varying(24) NOT NULL,
    review_state character varying(16) DEFAULT 'PENDING'::character varying NOT NULL,
    review_rationale text DEFAULT ''::text NOT NULL,
    reviewed_by_id uuid,
    reviewed_at timestamp(6) with time zone,
    extracted_by_id uuid NOT NULL,
    source_snapshot jsonb DEFAULT '{}'::jsonb NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    client_key uuid NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    criteria_values jsonb DEFAULT '{}'::jsonb NOT NULL,
    CONSTRAINT project_evidence_criteria_values_object CHECK ((jsonb_typeof(criteria_values) = 'object'::text)),
    CONSTRAINT project_evidence_items_check CHECK (((((review_state)::text = 'PENDING'::text) AND (reviewed_by_id IS NULL) AND (reviewed_at IS NULL)) OR (((review_state)::text <> 'PENDING'::text) AND (reviewed_by_id IS NOT NULL) AND (reviewed_at IS NOT NULL) AND (length(TRIM(BOTH FROM review_rationale)) > 0)))),
    CONSTRAINT project_evidence_items_origin_check CHECK (((origin)::text = ANY ((ARRAY['HUMAN'::character varying, 'AI_SUGGESTED'::character varying])::text[]))),
    CONSTRAINT project_evidence_items_review_state_check CHECK (((review_state)::text = ANY ((ARRAY['PENDING'::character varying, 'ACCEPTED'::character varying, 'REJECTED'::character varying])::text[]))),
    CONSTRAINT project_evidence_items_version_check CHECK ((version > 0))
);


--
-- Name: project_feasibility_assessments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_feasibility_assessments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    target_kind character varying(16) NOT NULL,
    target_id uuid NOT NULL,
    target_version integer NOT NULL,
    assessor_id uuid NOT NULL,
    data_availability smallint NOT NULL,
    expertise smallint NOT NULL,
    resources smallint NOT NULL,
    timeline smallint NOT NULL,
    risk smallint NOT NULL,
    notes text DEFAULT ''::text NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    CONSTRAINT project_feasibility_assessments_check CHECK (((LEAST(data_availability, expertise, resources, timeline, risk) > 2) OR (length(TRIM(BOTH FROM notes)) > 0))),
    CONSTRAINT project_feasibility_assessments_data_availability_check CHECK (((data_availability >= 1) AND (data_availability <= 5))),
    CONSTRAINT project_feasibility_assessments_expertise_check CHECK (((expertise >= 1) AND (expertise <= 5))),
    CONSTRAINT project_feasibility_assessments_notes_check CHECK ((length(notes) <= 4000)),
    CONSTRAINT project_feasibility_assessments_resources_check CHECK (((resources >= 1) AND (resources <= 5))),
    CONSTRAINT project_feasibility_assessments_risk_check CHECK (((risk >= 1) AND (risk <= 5))),
    CONSTRAINT project_feasibility_assessments_target_kind_check CHECK (((target_kind)::text = ANY ((ARRAY['LIMITATION'::character varying, 'GAP'::character varying])::text[]))),
    CONSTRAINT project_feasibility_assessments_target_version_check CHECK ((target_version > 0)),
    CONSTRAINT project_feasibility_assessments_timeline_check CHECK (((timeline >= 1) AND (timeline <= 5))),
    CONSTRAINT project_feasibility_assessments_version_check CHECK ((version > 0))
);


--
-- Name: project_invitations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_invitations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    invited_user_id uuid,
    email character varying(320) NOT NULL,
    message character varying(1000),
    invited_by_id uuid NOT NULL,
    status character varying(24) DEFAULT 'PENDING'::character varying NOT NULL,
    expires_at timestamp(6) with time zone NOT NULL,
    responded_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    token_hash character varying(128),
    purpose character varying(48) DEFAULT 'PROJECT_MEMBERSHIP'::character varying NOT NULL,
    last_sent_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT project_invitations_purpose_check CHECK (((purpose)::text = 'PROJECT_MEMBERSHIP'::text)),
    CONSTRAINT project_invitations_status_check CHECK (((status)::text = ANY ((ARRAY['PENDING'::character varying, 'ACCEPTED'::character varying, 'DECLINED'::character varying, 'CANCELLED'::character varying, 'EXPIRED'::character varying])::text[])))
);


--
-- Name: project_limitation_sources; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_limitation_sources (
    limitation_id uuid NOT NULL,
    project_id uuid NOT NULL,
    evidence_item_id uuid NOT NULL,
    added_by_id uuid NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL
);


--
-- Name: project_limitations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_limitations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    statement text NOT NULL,
    category character varying(24) NOT NULL,
    status character varying(16) DEFAULT 'OPEN'::character varying NOT NULL,
    status_rationale text DEFAULT ''::text NOT NULL,
    gap_id uuid,
    created_by_id uuid NOT NULL,
    client_key uuid NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    CONSTRAINT project_limitations_category_check CHECK (((category)::text = ANY ((ARRAY['DATA'::character varying, 'METHOD'::character varying, 'CONTEXT'::character varying, 'OUTCOME'::character varying, 'TEMPORAL'::character varying, 'OTHER'::character varying])::text[]))),
    CONSTRAINT project_limitations_check CHECK ((((status)::text <> 'DISMISSED'::text) OR (length(TRIM(BOTH FROM status_rationale)) > 0))),
    CONSTRAINT project_limitations_statement_check CHECK (((length(TRIM(BOTH FROM statement)) >= 3) AND (length(TRIM(BOTH FROM statement)) <= 2000))),
    CONSTRAINT project_limitations_status_check CHECK (((status)::text = ANY ((ARRAY['OPEN'::character varying, 'PROMOTED'::character varying, 'DISMISSED'::character varying])::text[]))),
    CONSTRAINT project_limitations_version_check CHECK ((version > 0))
);


--
-- Name: project_matrix_criteria; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_matrix_criteria (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    label character varying(80) NOT NULL,
    description character varying(500) DEFAULT ''::character varying NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    created_by_id uuid NOT NULL,
    archived_at timestamp(6) with time zone,
    version integer DEFAULT 1 NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    CONSTRAINT project_matrix_criteria_label_check CHECK ((length(TRIM(BOTH FROM label)) > 0)),
    CONSTRAINT project_matrix_criteria_position_check CHECK (("position" >= 0)),
    CONSTRAINT project_matrix_criteria_version_check CHECK ((version > 0))
);


--
-- Name: project_members; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_members (
    id uuid NOT NULL,
    project_id uuid NOT NULL,
    user_id uuid NOT NULL,
    role character varying(24) DEFAULT 'MEMBER'::character varying NOT NULL,
    status character varying(24) DEFAULT 'ACTIVE'::character varying NOT NULL,
    joined_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    mentorship_profile_shared boolean DEFAULT false NOT NULL,
    mentorship_role_note character varying(200),
    mentorship_consent_updated_at timestamp(6) with time zone,
    CONSTRAINT project_members_role_check CHECK (((role)::text = ANY ((ARRAY['OWNER'::character varying, 'MEMBER'::character varying])::text[]))),
    CONSTRAINT project_members_status_check CHECK (((status)::text = ANY ((ARRAY['ACTIVE'::character varying, 'REMOVED'::character varying, 'LEFT'::character varying])::text[])))
);


--
-- Name: project_membership_periods; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_membership_periods (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    user_id uuid NOT NULL,
    joined_at timestamp with time zone NOT NULL,
    left_at timestamp with time zone,
    provenance character varying(32) NOT NULL,
    CONSTRAINT project_membership_periods_check CHECK (((left_at IS NULL) OR (left_at >= joined_at)))
);


--
-- Name: project_milestones; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_milestones (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    title character varying(240) NOT NULL,
    description text DEFAULT ''::text NOT NULL,
    due_at timestamp with time zone,
    status character varying(24) DEFAULT 'PLANNED'::character varying NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    created_by_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT project_milestones_status_check CHECK (((status)::text = ANY ((ARRAY['PLANNED'::character varying, 'COMPLETE'::character varying])::text[]))),
    CONSTRAINT project_milestones_title_check CHECK ((length(btrim((title)::text)) > 0)),
    CONSTRAINT project_milestones_version_check CHECK ((version > 0))
);


--
-- Name: project_paper_files; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_paper_files (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    paper_id uuid NOT NULL,
    uploaded_by_id uuid NOT NULL,
    content bytea NOT NULL,
    sha256 character varying(64) NOT NULL,
    byte_size integer NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    CONSTRAINT project_paper_files_byte_size_check CHECK (((byte_size > 0) AND (byte_size <= 10485760))),
    CONSTRAINT project_paper_files_check CHECK ((octet_length(content) = byte_size))
);


--
-- Name: project_papers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_papers (
    id uuid NOT NULL,
    project_id uuid NOT NULL,
    paper_id uuid NOT NULL,
    added_by_id uuid,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    screening_status character varying(24) DEFAULT 'UNDECIDED'::character varying NOT NULL,
    reading_status character varying(24) DEFAULT 'NOT_STARTED'::character varying NOT NULL,
    inclusion_reason text,
    exclusion_reason text,
    notes text,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    exclusion_note text,
    screened_by_id uuid,
    screened_at timestamp(6) with time zone,
    tags text[] DEFAULT '{}'::text[] NOT NULL,
    collection_name character varying(120),
    import_source character varying(24) DEFAULT 'LIBRARY'::character varying NOT NULL,
    source_reference character varying(1000),
    proposal_reason text DEFAULT ''::text NOT NULL,
    CONSTRAINT project_papers_reading_status_check CHECK (((reading_status)::text = ANY ((ARRAY['NOT_STARTED'::character varying, 'READING'::character varying, 'REVIEWED'::character varying])::text[]))),
    CONSTRAINT project_papers_screening_status_check CHECK (((screening_status)::text = ANY ((ARRAY['UNDECIDED'::character varying, 'INCLUDED'::character varying, 'EXCLUDED'::character varying, 'MAYBE'::character varying])::text[])))
);


--
-- Name: project_screening_decisions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_screening_decisions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    paper_id uuid NOT NULL,
    reviewer_id uuid NOT NULL,
    phase character varying(24) DEFAULT 'TITLE_ABSTRACT'::character varying NOT NULL,
    decision character varying(24) DEFAULT 'UNDECIDED'::character varying NOT NULL,
    reason text DEFAULT ''::text NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    assigned boolean DEFAULT true NOT NULL,
    CONSTRAINT project_screening_decisions_check CHECK ((((decision)::text <> 'EXCLUDED'::text) OR (length(TRIM(BOTH FROM reason)) > 0))),
    CONSTRAINT project_screening_decisions_decision_check CHECK (((decision)::text = ANY ((ARRAY['UNDECIDED'::character varying, 'INCLUDED'::character varying, 'EXCLUDED'::character varying, 'MAYBE'::character varying])::text[]))),
    CONSTRAINT project_screening_decisions_phase_check CHECK (((phase)::text = ANY ((ARRAY['TITLE_ABSTRACT'::character varying, 'FULL_TEXT'::character varying])::text[]))),
    CONSTRAINT project_screening_decisions_version_check CHECK ((version > 0))
);


--
-- Name: project_tasks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_tasks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    title character varying(240) NOT NULL,
    description text DEFAULT ''::text NOT NULL,
    status character varying(24) DEFAULT 'TODO'::character varying NOT NULL,
    blocked_reason text DEFAULT ''::text NOT NULL,
    assignee_id uuid,
    created_by_id uuid NOT NULL,
    milestone_id uuid,
    due_at timestamp with time zone,
    completed_at timestamp with time zone,
    target_kind character varying(32),
    target_id uuid,
    client_key uuid NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    deleted_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    priority public."ProjectTaskPriority" DEFAULT 'MEDIUM'::public."ProjectTaskPriority" NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    parent_task_id uuid,
    checklist jsonb DEFAULT '[]'::jsonb NOT NULL,
    completed_by_id uuid,
    CONSTRAINT project_tasks_check CHECK ((((status)::text <> 'BLOCKED'::text) OR (length(btrim(blocked_reason)) > 0))),
    CONSTRAINT project_tasks_check1 CHECK ((((status)::text = 'DONE'::text) = (completed_at IS NOT NULL))),
    CONSTRAINT project_tasks_check2 CHECK (((target_kind IS NULL) = (target_id IS NULL))),
    CONSTRAINT project_tasks_checklist_check CHECK (((jsonb_typeof(checklist) = 'array'::text) AND (jsonb_array_length(checklist) <= 50))),
    CONSTRAINT project_tasks_not_own_parent CHECK ((parent_task_id IS DISTINCT FROM id)),
    CONSTRAINT project_tasks_status_check CHECK (((status)::text = ANY ((ARRAY['TODO'::character varying, 'IN_PROGRESS'::character varying, 'BLOCKED'::character varying, 'DONE'::character varying])::text[]))),
    CONSTRAINT project_tasks_title_check CHECK ((length(btrim((title)::text)) > 0)),
    CONSTRAINT project_tasks_version_check CHECK ((version > 0))
);


--
-- Name: project_team_message_reads; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_team_message_reads (
    message_id uuid NOT NULL,
    user_id uuid NOT NULL,
    read_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: project_team_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_team_messages (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    project_id uuid NOT NULL,
    sender_id uuid NOT NULL,
    content text NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL,
    deleted_at timestamp(6) with time zone,
    deleted_by_id uuid,
    delete_reason text,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    thread_id uuid,
    reply_to_id uuid,
    client_key uuid
);


--
-- Name: project_trend_snapshots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_trend_snapshots (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    created_by_id uuid NOT NULL,
    topic character varying(300) NOT NULL,
    openalex_topic_id character varying(64),
    year_from integer NOT NULL,
    year_to integer NOT NULL,
    verdict character varying(24) NOT NULL,
    data_source character varying(16) NOT NULL,
    total_papers integer NOT NULL,
    statistics jsonb NOT NULL,
    note character varying(1000),
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT project_trend_snapshots_total_papers_check CHECK ((total_papers >= 0)),
    CONSTRAINT project_trend_snapshots_years_check CHECK ((year_from <= year_to))
);


--
-- Name: project_workspace_comments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_workspace_comments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    target_kind character varying(32) NOT NULL,
    target_id uuid NOT NULL,
    author_id uuid NOT NULL,
    body text NOT NULL,
    client_key uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT project_workspace_comments_body_check CHECK (((length(btrim(body)) >= 1) AND (length(btrim(body)) <= 10000))),
    CONSTRAINT project_workspace_comments_target_kind_check CHECK (((target_kind)::text = ANY ((ARRAY['TASK'::character varying, 'PLAN_REVISION'::character varying])::text[])))
);


--
-- Name: project_workspace_revisions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_workspace_revisions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    entity_kind character varying(32) NOT NULL,
    entity_id uuid NOT NULL,
    version integer NOT NULL,
    snapshot jsonb NOT NULL,
    actor_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT project_workspace_revisions_entity_kind_check CHECK (((entity_kind)::text = ANY ((ARRAY['TASK'::character varying, 'MILESTONE'::character varying, 'DISCUSSION'::character varying, 'DECISION'::character varying, 'EXTRACTION'::character varying, 'SCREENING_VOTE'::character varying, 'GAP'::character varying, 'MANUSCRIPT'::character varying, 'PLAN_DRAFT'::character varying, 'SYNTHESIS'::character varying, 'GAP_ANALYSIS_INPUT'::character varying, 'ANALYSIS_SET'::character varying, 'MATRIX_CRITERION'::character varying, 'LIMITATION'::character varying, 'FEASIBILITY'::character varying])::text[]))),
    CONSTRAINT project_workspace_revisions_version_check CHECK ((version > 0))
);


--
-- Name: projects; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.projects (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    title character varying(100) NOT NULL,
    description text,
    owner_id uuid NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    research_field character varying(200),
    status character varying(24) DEFAULT 'PLANNING'::character varying NOT NULL,
    visibility character varying(24) DEFAULT 'PRIVATE'::character varying NOT NULL,
    archived_at timestamp(6) with time zone,
    inclusion_criteria text[] DEFAULT ARRAY[]::text[] NOT NULL,
    exclusion_criteria text[] DEFAULT ARRAY[]::text[] NOT NULL,
    mentorship_discovery character varying(24) DEFAULT 'CLOSED'::character varying NOT NULL,
    mentorship_summary character varying(2000),
    mentorship_expertise text[] DEFAULT ARRAY[]::text[] NOT NULL,
    research_areas text[] DEFAULT '{}'::text[] NOT NULL,
    public_summary character varying(2000),
    created_by_id uuid,
    creation_key character varying(128),
    creation_request_hash character varying(64),
    version integer DEFAULT 1 NOT NULL,
    research_stage character varying(32),
    screening_mode character varying(24) DEFAULT 'EXPLORATORY'::character varying NOT NULL,
    screening_blinded boolean DEFAULT false NOT NULL,
    task_board_version integer DEFAULT 1 NOT NULL,
    mentorship_research_areas text[] DEFAULT ARRAY[]::text[] NOT NULL,
    mentorship_needs character varying(2000) DEFAULT ''::character varying NOT NULL,
    export_policy character varying(24) DEFAULT 'ALL_MEMBERS'::character varying NOT NULL,
    ai_data_policy character varying(24) DEFAULT 'ALLOW_PERSONAL_AI'::character varying NOT NULL,
    external_lookup_policy character varying(24) DEFAULT 'ALLOW_PUBLIC_INDEX'::character varying NOT NULL,
    mentorship_methodologies text[] DEFAULT ARRAY[]::text[] NOT NULL,
    research_classification jsonb DEFAULT '{}'::jsonb NOT NULL,
    mentorship_classification jsonb DEFAULT '{}'::jsonb NOT NULL,
    mentorship_support_types text[] DEFAULT ARRAY[]::text[] NOT NULL,
    deleted_at timestamp(6) with time zone,
    deleted_by_id uuid,
    purge_at timestamp(6) with time zone,
    mentorship_profile jsonb DEFAULT '{}'::jsonb NOT NULL,
    research_keywords text[] DEFAULT ARRAY[]::text[] NOT NULL,
    CONSTRAINT project_research_classification_object CHECK ((jsonb_typeof(research_classification) = 'object'::text)),
    CONSTRAINT project_screening_mode_check CHECK (((screening_mode)::text = ANY ((ARRAY['EXPLORATORY'::character varying, 'INDEPENDENT'::character varying])::text[]))),
    CONSTRAINT projects_ai_data_policy_check CHECK (((ai_data_policy)::text = ANY ((ARRAY['ALLOW_PERSONAL_AI'::character varying, 'PLATFORM_AI_ONLY'::character varying, 'DISABLED'::character varying])::text[]))),
    CONSTRAINT projects_export_policy_check CHECK (((export_policy)::text = ANY ((ARRAY['ALL_MEMBERS'::character varying, 'OWNER_ONLY'::character varying])::text[]))),
    CONSTRAINT projects_external_lookup_policy_check CHECK (((external_lookup_policy)::text = ANY ((ARRAY['ALLOW_PUBLIC_INDEX'::character varying, 'LOCAL_CORPUS_ONLY'::character varying])::text[]))),
    CONSTRAINT projects_mentorship_discovery_check CHECK (((mentorship_discovery)::text = ANY ((ARRAY['CLOSED'::character varying, 'SEEKING_MENTOR'::character varying])::text[]))),
    CONSTRAINT projects_research_areas_check CHECK ((cardinality(research_areas) <= 3)),
    CONSTRAINT projects_research_stage_check CHECK (((research_stage IS NULL) OR ((research_stage)::text = ANY ((ARRAY['DISCOVERY'::character varying, 'SCREENING'::character varying, 'EXTRACTION'::character varying, 'GAP_VALIDATION'::character varying, 'DESIGN'::character varying, 'WRITING'::character varying, 'REVIEW'::character varying])::text[])))),
    CONSTRAINT projects_status_check CHECK (((status)::text = ANY ((ARRAY['PLANNING'::character varying, 'ACTIVE'::character varying, 'ON_HOLD'::character varying, 'COMPLETED'::character varying, 'ARCHIVED'::character varying])::text[]))),
    CONSTRAINT projects_task_board_version_check CHECK ((task_board_version > 0)),
    CONSTRAINT projects_trash_retention_check CHECK ((((deleted_at IS NULL) AND (purge_at IS NULL)) OR ((deleted_at IS NOT NULL) AND (purge_at IS NOT NULL) AND (purge_at >= deleted_at)))),
    CONSTRAINT projects_version_check CHECK ((version > 0)),
    CONSTRAINT projects_visibility_check CHECK (((visibility)::text = ANY ((ARRAY['PRIVATE'::character varying, 'PUBLIC'::character varying, 'INVITE_ONLY'::character varying, 'PUBLIC_SUMMARY'::character varying])::text[])))
);


--
-- Name: quality_evaluations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.quality_evaluations (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    paper_id uuid,
    report_id uuid,
    gap_id uuid,
    relevance integer,
    groundedness integer,
    completeness integer,
    overall double precision,
    rationale text DEFAULT ''::text NOT NULL,
    model text DEFAULT ''::text NOT NULL,
    prompt_version text DEFAULT ''::text NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    assessment jsonb,
    input_fingerprint character varying(64),
    CONSTRAINT quality_evaluations_exactly_one_target_check CHECK ((num_nonnulls(paper_id, report_id, gap_id) = 1)),
    CONSTRAINT quality_evaluations_scores_check CHECK (((relevance >= 1) AND (relevance <= 5) AND ((groundedness >= 1) AND (groundedness <= 5)) AND ((completeness >= 1) AND (completeness <= 5)) AND ((overall >= (1)::double precision) AND (overall <= (5)::double precision))))
);


--
-- Name: quality_project_assessments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.quality_project_assessments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    paper_id uuid NOT NULL,
    assessment jsonb NOT NULL,
    input_fingerprint character varying(64) NOT NULL,
    model text DEFAULT ''::text NOT NULL,
    prompt_version character varying(64) NOT NULL,
    language character varying(8) DEFAULT 'en'::character varying NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    CONSTRAINT quality_project_assessments_language_check CHECK (((language)::text = ANY ((ARRAY['en'::character varying, 'vi'::character varying])::text[])))
);


--
-- Name: rag_queries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.rag_queries (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    report_id uuid NOT NULL,
    user_id uuid NOT NULL,
    query_text text NOT NULL,
    top_k integer NOT NULL,
    year_from integer,
    year_to integer,
    embedding_ms integer DEFAULT 0 NOT NULL,
    search_ms integer DEFAULT 0 NOT NULL,
    llm_ms integer DEFAULT 0 NOT NULL,
    cache_hit boolean DEFAULT false NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL
);


--
-- Name: rag_query_results; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.rag_query_results (
    query_id uuid NOT NULL,
    paper_id uuid NOT NULL,
    score double precision NOT NULL,
    rank integer NOT NULL
);


--
-- Name: recruitment_applications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.recruitment_applications (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    opening_id uuid NOT NULL,
    project_id uuid NOT NULL,
    applicant_id uuid NOT NULL,
    cover_letter text NOT NULL,
    skills text[] DEFAULT ARRAY[]::text[],
    status character varying(24) DEFAULT 'submitted'::character varying NOT NULL,
    decided_by_id uuid,
    decided_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL
);


--
-- Name: recruitment_openings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.recruitment_openings (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    project_id uuid NOT NULL,
    created_by_id uuid NOT NULL,
    title character varying(180) NOT NULL,
    description text NOT NULL,
    requirements text[] DEFAULT ARRAY[]::text[],
    capacity integer DEFAULT 1 NOT NULL,
    accepted_count integer DEFAULT 0 NOT NULL,
    status character varying(16) DEFAULT 'open'::character varying NOT NULL,
    closes_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL
);


--
-- Name: refresh_tokens; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.refresh_tokens (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    user_id uuid NOT NULL,
    token_hash text NOT NULL,
    user_agent text,
    ip_address character varying(64),
    expires_at timestamp(6) with time zone NOT NULL,
    revoked_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    family_id uuid NOT NULL,
    rotated_to_id uuid,
    revocation_reason character varying(64),
    last_used_at timestamp(6) with time zone
);


--
-- Name: report_papers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.report_papers (
    report_id uuid NOT NULL,
    paper_id uuid NOT NULL,
    kind character varying(16) NOT NULL,
    "position" integer NOT NULL
);


--
-- Name: reports; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.reports (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    user_id uuid NOT NULL,
    project_id uuid,
    topic text,
    query text NOT NULL,
    status character varying(24) DEFAULT 'queued'::character varying NOT NULL,
    markdown text,
    research_gap_snapshots jsonb DEFAULT '[]'::jsonb NOT NULL,
    model_version text DEFAULT ''::text NOT NULL,
    prompt_version text DEFAULT ''::text NOT NULL,
    cache_key text,
    year_from integer,
    year_to integer,
    scope_filters jsonb DEFAULT '{}'::jsonb NOT NULL,
    language character varying(8) DEFAULT 'auto'::character varying NOT NULL,
    deep_analysis boolean DEFAULT false NOT NULL,
    fast boolean DEFAULT false NOT NULL,
    error_message text,
    completed_at timestamp(6) with time zone,
    credit_transaction_id uuid,
    credit_cost integer,
    credit_action text,
    credit_refunded_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    title character varying(240),
    artifact_type character varying(32) DEFAULT 'GENERAL_REPORT'::character varying NOT NULL,
    artifact_status character varying(24) DEFAULT 'DRAFT'::character varying NOT NULL,
    is_ai_generated boolean DEFAULT true NOT NULL,
    evidence_snapshot jsonb DEFAULT '[]'::jsonb NOT NULL,
    grounding_checks jsonb,
    CONSTRAINT reports_artifact_status_check CHECK (((artifact_status)::text = ANY ((ARRAY['DRAFT'::character varying, 'REVIEWING'::character varying, 'FINAL'::character varying, 'ARCHIVED'::character varying])::text[]))),
    CONSTRAINT reports_artifact_type_check CHECK (((artifact_type)::text = ANY ((ARRAY['LITERATURE_REVIEW'::character varying, 'EVIDENCE_SYNTHESIS'::character varying, 'GAP_ANALYSIS'::character varying, 'RESEARCH_PROPOSAL'::character varying, 'RESEARCH_PLAN'::character varying, 'GENERAL_REPORT'::character varying])::text[])))
);


--
-- Name: research_contributions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.research_contributions (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    contributor_id uuid NOT NULL,
    project_id uuid,
    submission_id uuid,
    contribution_type character varying(48) NOT NULL,
    description text,
    evidence text,
    provenance character varying(32) NOT NULL,
    verification_status character varying(32) NOT NULL,
    visibility character varying(16) DEFAULT 'PUBLIC'::character varying NOT NULL,
    verified_by_id uuid,
    verified_at timestamp(6) with time zone,
    source_review_assignment_id uuid,
    source_project_contribution_id uuid,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL
);


--
-- Name: research_evidence_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.research_evidence_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    actor_id uuid,
    event_type character varying(48) NOT NULL,
    resource_kind character varying(32) NOT NULL,
    resource_id character varying(120),
    artifact_version character varying(80),
    previous_version_ref character varying(120),
    current_version_ref character varying(120),
    checksum_sha256 character(64),
    reason text,
    visibility character varying(24) DEFAULT 'PROJECT_TEAM'::character varying NOT NULL,
    retention_class character varying(32) DEFAULT 'RESEARCH_EVIDENCE'::character varying NOT NULL,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT research_evidence_events_retention_class_check CHECK (((retention_class)::text = ANY ((ARRAY['RESEARCH_EVIDENCE'::character varying, 'SECURITY_AUDIT'::character varying, 'ATTRIBUTION_RECORD'::character varying])::text[]))),
    CONSTRAINT research_evidence_events_visibility_check CHECK (((visibility)::text = ANY ((ARRAY['PROJECT_TEAM'::character varying, 'OWNER_ADMIN'::character varying, 'CONTRIBUTOR_SCOPED'::character varying])::text[])))
);


--
-- Name: research_gap_papers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.research_gap_papers (
    gap_id uuid NOT NULL,
    paper_id uuid NOT NULL,
    kind character varying(16) NOT NULL,
    "position" integer NOT NULL
);


--
-- Name: research_gaps; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.research_gaps (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    topic text NOT NULL,
    normalized_topic text NOT NULL,
    title character varying(200) NOT NULL,
    description text NOT NULL,
    rationale text NOT NULL,
    gap_type character varying(64) DEFAULT 'OTHER'::character varying NOT NULL,
    scope text,
    established_knowledge text,
    observed_limitation text,
    missing_evidence text,
    significance_explanation text,
    suggested_research_question text,
    validation_status character varying(32) DEFAULT 'CANDIDATE'::character varying NOT NULL,
    gap_confidence character varying(16) DEFAULT 'LOW'::character varying NOT NULL,
    research_priority character varying(16) DEFAULT 'MODERATE'::character varying NOT NULL,
    origin character varying(24) DEFAULT 'AI_ASSISTED'::character varying NOT NULL,
    confidence double precision DEFAULT 0.5 NOT NULL,
    probe jsonb,
    intersection_count integer,
    parent_counts jsonb,
    parent_trend jsonb,
    evidence_confidence double precision,
    source character varying(16) NOT NULL,
    source_report_id uuid,
    analysis_id uuid,
    user_id uuid NOT NULL,
    project_id uuid,
    corpus_id uuid,
    status character varying(16) DEFAULT 'active'::character varying NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    forum_shareable boolean DEFAULT false NOT NULL,
    evidence_scope_size integer,
    project_evidence jsonb,
    version integer DEFAULT 1 NOT NULL,
    assessment_status character varying(32) DEFAULT 'PROPOSED'::character varying NOT NULL,
    assessment_rationale text DEFAULT ''::text NOT NULL,
    assumptions text DEFAULT ''::text NOT NULL,
    closure_status character varying(24) DEFAULT 'NOT_CHECKED'::character varying NOT NULL,
    question_facets jsonb,
    latest_closure_check_id uuid,
    global_evidence jsonb,
    refinement jsonb,
    CONSTRAINT gap_assessment_check CHECK (((assessment_status)::text = ANY ((ARRAY['PROPOSED'::character varying, 'IN_REVIEW'::character varying, 'NEEDS_MORE_EVIDENCE'::character varying, 'TEAM_SUPPORTED'::character varying, 'REJECTED'::character varying])::text[]))),
    CONSTRAINT research_gaps_version_check CHECK ((version > 0))
);


--
-- Name: research_integrity_cases; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.research_integrity_cases (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    kind character varying(32) NOT NULL,
    status character varying(24) DEFAULT 'REPORTED'::character varying NOT NULL,
    reporter_id uuid NOT NULL,
    respondent_user_id uuid,
    target_kind character varying(32) NOT NULL,
    target_id character varying(120),
    title character varying(200) NOT NULL,
    description text NOT NULL,
    evidence_refs jsonb DEFAULT '[]'::jsonb NOT NULL,
    preserved_snapshot jsonb,
    containment_actions jsonb DEFAULT '[]'::jsonb NOT NULL,
    escalated_at timestamp with time zone,
    resolved_at timestamp with time zone,
    resolved_by_id uuid,
    resolution_summary text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT research_integrity_cases_description_check CHECK ((length(TRIM(BOTH FROM description)) > 0)),
    CONSTRAINT research_integrity_cases_kind_check CHECK (((kind)::text = ANY ((ARRAY['CONTRIBUTION_DISPUTE'::character varying, 'ATTRIBUTION_DISPUTE'::character varying, 'DATA_LEAK_INCIDENT'::character varying])::text[]))),
    CONSTRAINT research_integrity_cases_status_check CHECK (((status)::text = ANY ((ARRAY['REPORTED'::character varying, 'CONTAINED'::character varying, 'UNDER_REVIEW'::character varying, 'ESCALATED'::character varying, 'RESOLVED'::character varying, 'CLOSED'::character varying])::text[]))),
    CONSTRAINT research_integrity_cases_target_kind_check CHECK (((target_kind)::text = ANY ((ARRAY['WORK_CONTRIBUTION'::character varying, 'ALLOCATION_REVISION'::character varying, 'MANUSCRIPT_ATTRIBUTION'::character varying, 'MANUSCRIPT'::character varying, 'PAPER_FILE'::character varying, 'MENTOR_SHARE'::character varying, 'PROJECT'::character varying])::text[]))),
    CONSTRAINT research_integrity_cases_title_check CHECK ((length(TRIM(BOTH FROM title)) > 0))
);


--
-- Name: research_integrity_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.research_integrity_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    case_id uuid NOT NULL,
    project_id uuid NOT NULL,
    actor_id uuid NOT NULL,
    action character varying(32) NOT NULL,
    note text DEFAULT ''::text NOT NULL,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT research_integrity_events_action_check CHECK (((action)::text = ANY ((ARRAY['REPORTED'::character varying, 'RESPONSE_ADDED'::character varying, 'EVIDENCE_PRESERVED'::character varying, 'CONTAINMENT_APPLIED'::character varying, 'ESCALATED'::character varying, 'STATUS_CHANGED'::character varying, 'RESOLVED'::character varying])::text[])))
);


--
-- Name: research_plans; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.research_plans (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    approach character varying(32) DEFAULT 'UNDECIDED'::character varying NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    problem text DEFAULT ''::text NOT NULL,
    objectives text[] DEFAULT '{}'::text[] NOT NULL,
    questions jsonb DEFAULT '[]'::jsonb NOT NULL,
    scope text DEFAULT ''::text NOT NULL,
    methodology text DEFAULT ''::text NOT NULL,
    search_strategy text DEFAULT ''::text NOT NULL,
    deliverables text[] DEFAULT '{}'::text[] NOT NULL,
    updated_by_id uuid,
    CONSTRAINT research_plans_approach_check CHECK (((approach)::text = ANY ((ARRAY['EXPLORATORY'::character varying, 'LITERATURE_REVIEW'::character varying, 'EMPIRICAL'::character varying, 'UNDECIDED'::character varying])::text[]))),
    CONSTRAINT research_plans_version_check CHECK ((version > 0))
);


--
-- Name: research_topics; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.research_topics (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    legacy_mongo_id character varying(24),
    parent_topic_id uuid,
    topic_name text NOT NULL,
    description text,
    research_field text,
    openalex_id text,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    level character varying(16) DEFAULT 'topic'::character varying NOT NULL,
    aliases text[] DEFAULT ARRAY[]::text[] NOT NULL,
    openalex_keywords text[] DEFAULT ARRAY[]::text[] NOT NULL,
    works_count integer DEFAULT 0 NOT NULL,
    paper_count integer DEFAULT 0 NOT NULL,
    status character varying(16) DEFAULT 'active'::character varying NOT NULL,
    synced_at timestamp(6) with time zone,
    source_version character varying(120),
    label_vi character varying(300),
    CONSTRAINT research_topics_counts_check CHECK (((works_count >= 0) AND (paper_count >= 0))),
    CONSTRAINT research_topics_level_check CHECK (((level)::text = ANY ((ARRAY['domain'::character varying, 'field'::character varying, 'subfield'::character varying, 'topic'::character varying])::text[]))),
    CONSTRAINT research_topics_status_check CHECK (((status)::text = ANY ((ARRAY['active'::character varying, 'hidden'::character varying])::text[])))
);


--
-- Name: review_conflicts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.review_conflicts (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    submission_id uuid NOT NULL,
    reviewer_id uuid NOT NULL,
    status character varying(24) NOT NULL,
    reason text,
    detected_by character varying(16) NOT NULL,
    resolved_by_id uuid,
    resolved_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL
);


--
-- Name: review_criteria; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.review_criteria (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    template_id uuid NOT NULL,
    key character varying(80) NOT NULL,
    label character varying(160) NOT NULL,
    description text,
    weight double precision,
    "order" integer NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    version_id uuid NOT NULL,
    required boolean DEFAULT true NOT NULL,
    allow_not_applicable boolean DEFAULT false NOT NULL
);


--
-- Name: review_criterion_levels; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.review_criterion_levels (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    criterion_id uuid NOT NULL,
    label character varying(120) NOT NULL,
    description text,
    score integer NOT NULL,
    "position" integer NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: review_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.review_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    submission_id uuid NOT NULL,
    project_id uuid NOT NULL,
    requester_id uuid NOT NULL,
    template_version_id uuid,
    artifact_revision_id uuid NOT NULL,
    status character varying(24) DEFAULT 'REQUESTED'::character varying NOT NULL,
    message text,
    due_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    completed_at timestamp(6) with time zone,
    origin character varying(32) DEFAULT 'DIRECT_INVITATION'::character varying NOT NULL,
    responded_at timestamp(6) with time zone,
    expires_at timestamp(6) with time zone,
    formal_review_required boolean DEFAULT false NOT NULL,
    CONSTRAINT review_request_origin_check CHECK (((origin)::text = ANY ((ARRAY['DIRECT_INVITATION'::character varying, 'OPEN_OPPORTUNITY'::character varying, 'EXTERNAL_INVITATION'::character varying, 'MANAGER_ASSIGNMENT'::character varying, 'MENTOR_GUIDANCE'::character varying])::text[]))),
    CONSTRAINT review_requests_status_check CHECK (((status)::text = ANY ((ARRAY['REQUESTED'::character varying, 'ACCEPTED'::character varying, 'IN_REVIEW'::character varying, 'SUBMITTED'::character varying, 'REVISION_REQUESTED'::character varying, 'RESUBMITTED'::character varying, 'COMPLETED'::character varying, 'DECLINED'::character varying, 'CANCELLED'::character varying, 'EXPIRED'::character varying])::text[]))),
    CONSTRAINT review_requests_template_required_check CHECK (((template_version_id IS NOT NULL) OR (((origin)::text = 'MENTOR_GUIDANCE'::text) AND (NOT formal_review_required))))
);


--
-- Name: review_responses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.review_responses (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    review_id uuid NOT NULL,
    criterion_key character varying(80) NOT NULL,
    comment text NOT NULL,
    evidence text,
    rating integer,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    assessment character varying(32),
    performance_level_id uuid,
    score double precision,
    not_applicable boolean DEFAULT false NOT NULL,
    CONSTRAINT review_responses_assessment_check CHECK (((assessment IS NULL) OR ((assessment)::text = ANY ((ARRAY['MAJOR_ISSUES'::character varying, 'NEEDS_IMPROVEMENT'::character varying, 'ADEQUATE'::character varying, 'STRONG'::character varying, 'NOT_APPLICABLE'::character varying])::text[]))))
);


--
-- Name: review_revision_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.review_revision_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    review_id uuid NOT NULL,
    "position" integer NOT NULL,
    priority character varying(16) DEFAULT 'MAJOR'::character varying NOT NULL,
    description text NOT NULL,
    status character varying(16) DEFAULT 'OPEN'::character varying NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    criterion_key character varying(80),
    locator character varying(500),
    quotation text,
    integrity_check_key character varying(80),
    requires_action boolean,
    CONSTRAINT review_revision_items_priority_check CHECK (((priority)::text = ANY ((ARRAY['MINOR'::character varying, 'MAJOR'::character varying])::text[]))),
    CONSTRAINT review_revision_items_status_check CHECK (((status)::text = ANY ((ARRAY['OPEN'::character varying, 'ADDRESSED'::character varying, 'ACCEPTED'::character varying, 'REOPENED'::character varying])::text[])))
);


--
-- Name: review_revision_responses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.review_revision_responses (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    revision_item_id uuid NOT NULL,
    submission_revision_id uuid NOT NULL,
    response_text text NOT NULL,
    status character varying(16) DEFAULT 'ADDRESSED'::character varying NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT review_revision_responses_status_check CHECK (((status)::text = ANY ((ARRAY['DRAFT'::character varying, 'ADDRESSED'::character varying, 'ACCEPTED'::character varying, 'REOPENED'::character varying])::text[])))
);


--
-- Name: review_template_versions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.review_template_versions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    template_id uuid NOT NULL,
    version_number integer NOT NULL,
    review_mode character varying(32) NOT NULL,
    description text,
    guidelines text[] DEFAULT ARRAY[]::text[] NOT NULL,
    status character varying(16) DEFAULT 'DRAFT'::character varying NOT NULL,
    created_by_id uuid,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    published_at timestamp(6) with time zone,
    CONSTRAINT review_template_versions_mode_check CHECK (((review_mode)::text = ANY ((ARRAY['GUIDED_FEEDBACK'::character varying, 'STRUCTURED_REVIEW'::character varying, 'RUBRIC_ASSESSMENT'::character varying])::text[]))),
    CONSTRAINT review_template_versions_status_check CHECK (((status)::text = ANY ((ARRAY['DRAFT'::character varying, 'PUBLISHED'::character varying])::text[])))
);


--
-- Name: review_templates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.review_templates (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    name character varying(200) NOT NULL,
    description text,
    submission_type text,
    active boolean DEFAULT true NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    source character varying(16) DEFAULT 'SYSTEM'::character varying NOT NULL,
    owner_id uuid,
    project_id uuid,
    artifact_type character varying(40),
    status character varying(16) DEFAULT 'PUBLISHED'::character varying NOT NULL,
    active_version_id uuid,
    CONSTRAINT review_templates_source_check CHECK (((source)::text = ANY ((ARRAY['SYSTEM'::character varying, 'PERSONAL'::character varying, 'PROJECT'::character varying])::text[]))),
    CONSTRAINT review_templates_status_check CHECK (((status)::text = ANY ((ARRAY['DRAFT'::character varying, 'PUBLISHED'::character varying, 'ARCHIVED'::character varying])::text[])))
);


--
-- Name: reviewer_assignments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.reviewer_assignments (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    submission_id uuid NOT NULL,
    reviewer_id uuid NOT NULL,
    assigned_by_id uuid NOT NULL,
    anonymous_code text NOT NULL,
    status character varying(24) DEFAULT 'assigned'::character varying NOT NULL,
    decision character varying(24),
    review_text text,
    due_at timestamp(6) with time zone,
    completed_at timestamp(6) with time zone,
    conflict_checks jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    review_request_id uuid,
    artifact_revision_id uuid,
    mentor_access_id uuid
);


--
-- Name: screening_adjudication_cases; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.screening_adjudication_cases (
    id uuid NOT NULL,
    project_id uuid NOT NULL,
    round_id uuid NOT NULL,
    active boolean DEFAULT true NOT NULL,
    status character varying(32) DEFAULT 'COLLECTING'::character varying NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    packet_version integer DEFAULT 1 NOT NULL,
    packet jsonb NOT NULL,
    reviewer_ids uuid[] NOT NULL,
    requested_by_ids uuid[] NOT NULL,
    deadline timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    completed_at timestamp with time zone,
    locked_at timestamp with time zone,
    final_decision_id uuid,
    CONSTRAINT screening_adjudication_cases_check CHECK ((active = ((status)::text <> ALL ((ARRAY['COMPLETED'::character varying, 'NEEDS_MORE_INFO'::character varying, 'CANCELLED_AS_RESOLVED'::character varying, 'CANCELLED_REOPENED'::character varying])::text[])))),
    CONSTRAINT screening_adjudication_cases_packet_version_check CHECK ((packet_version > 0)),
    CONSTRAINT screening_adjudication_cases_reviewer_ids_check CHECK (((cardinality(reviewer_ids) = 2) AND (reviewer_ids[1] <> reviewer_ids[2]))),
    CONSTRAINT screening_adjudication_cases_status_check CHECK (((status)::text = ANY ((ARRAY['COLLECTING'::character varying, 'WAITING_ASSIGNMENT'::character varying, 'ASSIGNED'::character varying, 'INVITED'::character varying, 'ACCEPTED'::character varying, 'IN_PROGRESS'::character varying, 'COI_REVIEW'::character varying, 'COMPLETED'::character varying, 'NEEDS_MORE_INFO'::character varying, 'CANCELLED_AS_RESOLVED'::character varying, 'CANCELLED_REOPENED'::character varying])::text[]))),
    CONSTRAINT screening_adjudication_cases_version_check CHECK ((version > 0))
);


--
-- Name: screening_adjudication_conflicts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.screening_adjudication_conflicts (
    id uuid NOT NULL,
    project_id uuid NOT NULL,
    case_id uuid NOT NULL,
    invitation_id uuid NOT NULL,
    reported_by_id uuid NOT NULL,
    reason text NOT NULL,
    resolved_by_id uuid,
    resolution text,
    upheld boolean,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    resolved_at timestamp with time zone
);


--
-- Name: screening_adjudication_invitations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.screening_adjudication_invitations (
    id uuid NOT NULL,
    project_id uuid NOT NULL,
    case_id uuid NOT NULL,
    user_id uuid NOT NULL,
    role character varying(32) NOT NULL,
    status character varying(16) DEFAULT 'SENT'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    responded_at timestamp with time zone,
    response_reason text,
    CONSTRAINT screening_adjudication_invitations_status_check CHECK (((status)::text = ANY ((ARRAY['ASSIGNED'::character varying, 'SENT'::character varying, 'ACCEPTED'::character varying, 'DECLINED'::character varying, 'REVOKED'::character varying])::text[])))
);


--
-- Name: screening_adjudication_statements; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.screening_adjudication_statements (
    id uuid NOT NULL,
    project_id uuid NOT NULL,
    case_id uuid NOT NULL,
    reviewer_id uuid NOT NULL,
    packet_version integer NOT NULL,
    revision integer NOT NULL,
    use_existing boolean NOT NULL,
    text text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT screening_adjudication_statements_revision_check CHECK ((revision > 0))
);


--
-- Name: screening_ai_suggestions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.screening_ai_suggestions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    round_id uuid NOT NULL,
    actor_id uuid NOT NULL,
    client_key uuid NOT NULL,
    status character varying(16) DEFAULT 'QUEUED'::character varying NOT NULL,
    input jsonb NOT NULL,
    input_hash character varying(64) NOT NULL,
    result jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    generated_at timestamp with time zone,
    CONSTRAINT screening_ai_suggestions_check CHECK ((((status)::text <> 'COMPLETED'::text) OR ((result IS NOT NULL) AND (generated_at IS NOT NULL)))),
    CONSTRAINT screening_ai_suggestions_status_check CHECK (((status)::text = ANY ((ARRAY['QUEUED'::character varying, 'COMPLETED'::character varying, 'FAILED'::character varying])::text[])))
);


--
-- Name: screening_assignments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.screening_assignments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    round_id uuid NOT NULL,
    reviewer_id uuid NOT NULL,
    active boolean DEFAULT true NOT NULL,
    revision integer DEFAULT 1 NOT NULL,
    submitted_at timestamp with time zone,
    due_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT screening_assignments_revision_check CHECK ((revision > 0))
);


--
-- Name: screening_audit; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.screening_audit (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    round_id uuid,
    actor_id uuid NOT NULL,
    type character varying(48) NOT NULL,
    details jsonb DEFAULT '{}'::jsonb NOT NULL,
    client_key uuid,
    request_hash character varying(64),
    result jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: screening_final_decisions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.screening_final_decisions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    round_id uuid NOT NULL,
    round_version integer NOT NULL,
    decision character varying(24) NOT NULL,
    source character varying(16) NOT NULL,
    reason text NOT NULL,
    resolver_id uuid,
    review_ids uuid[] NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    resolution_type character varying(32),
    exclusion_reason character varying(500),
    source_material text,
    CONSTRAINT screening_final_decisions_decision_check CHECK (((decision)::text = ANY ((ARRAY['INCLUDED'::character varying, 'EXCLUDED'::character varying, 'BACKGROUND'::character varying, 'NEEDS_MORE_INFO'::character varying, 'CLOSED_UNRESOLVED'::character varying])::text[]))),
    CONSTRAINT screening_final_decisions_reason_check CHECK ((length(TRIM(BOTH FROM reason)) >= 3)),
    CONSTRAINT screening_final_decisions_source_check CHECK (((source)::text = ANY ((ARRAY['CONSENSUS'::character varying, 'MANUAL'::character varying])::text[]))),
    CONSTRAINT screening_resolution_type_check CHECK (((resolution_type IS NULL) OR ((resolution_type)::text = ANY ((ARRAY['AGREEMENT_FROM_REVIEWS'::character varying, 'CONSENSUS_AFTER_DISCUSSION'::character varying, 'ADJUDICATION'::character varying, 'CONSENSUS_NOT_REACHED'::character varying])::text[]))))
);


--
-- Name: screening_legacy_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.screening_legacy_records (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    paper_id uuid NOT NULL,
    snapshot jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: screening_obligation_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.screening_obligation_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    obligation_id uuid NOT NULL,
    status character varying(24) NOT NULL,
    reason text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT screening_obligation_events_status_check CHECK (((status)::text = ANY ((ARRAY['TODO'::character varying, 'IN_PROGRESS'::character varying, 'BLOCKED'::character varying, 'DONE'::character varying, 'EXPIRED'::character varying, 'CANCELLED'::character varying, 'REPLACED'::character varying])::text[])))
);


--
-- Name: screening_obligations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.screening_obligations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    paper_id uuid NOT NULL,
    round_id uuid NOT NULL,
    assignee_id uuid NOT NULL,
    action_type character varying(24) NOT NULL,
    workflow_instance_id character varying(160) NOT NULL,
    status character varying(24) DEFAULT 'TODO'::character varying NOT NULL,
    reason text DEFAULT ''::text NOT NULL,
    due_at timestamp with time zone,
    ended_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT screening_obligations_action_type_check CHECK (((action_type)::text = ANY ((ARRAY['REVIEW'::character varying, 'DISCUSSION'::character varying, 'CONSENSUS'::character varying, 'STATEMENT'::character varying, 'ADJUDICATION'::character varying, 'COORDINATION'::character varying, 'FULLTEXT'::character varying, 'INFORMATION'::character varying])::text[]))),
    CONSTRAINT screening_obligations_check CHECK (((ended_at IS NOT NULL) = ((status)::text = ANY ((ARRAY['DONE'::character varying, 'EXPIRED'::character varying, 'CANCELLED'::character varying, 'REPLACED'::character varying])::text[])))),
    CONSTRAINT screening_obligations_status_check CHECK (((status)::text = ANY ((ARRAY['TODO'::character varying, 'IN_PROGRESS'::character varying, 'BLOCKED'::character varying, 'DONE'::character varying, 'EXPIRED'::character varying, 'CANCELLED'::character varying, 'REPLACED'::character varying])::text[])))
);


--
-- Name: screening_reviews; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.screening_reviews (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    assignment_id uuid NOT NULL,
    revision integer NOT NULL,
    decision character varying(16) NOT NULL,
    exclusion_reason character varying(500) DEFAULT ''::character varying NOT NULL,
    comment text DEFAULT ''::text NOT NULL,
    submitted_at timestamp with time zone DEFAULT now() NOT NULL,
    scope character varying(24),
    full_text_reference text,
    research_questions jsonb DEFAULT '[]'::jsonb NOT NULL,
    CONSTRAINT screening_reviews_decision_check CHECK (((decision)::text = ANY ((ARRAY['INCLUDE'::character varying, 'EXCLUDE'::character varying, 'UNSURE'::character varying])::text[]))),
    CONSTRAINT screening_reviews_full_text_context_check CHECK ((((scope)::text IS DISTINCT FROM 'FULL_TEXT'::text) OR ((full_text_reference IS NOT NULL) AND (length(TRIM(BOTH FROM full_text_reference)) >= 10)))),
    CONSTRAINT screening_reviews_questions_shape_check CHECK ((jsonb_typeof(research_questions) = 'array'::text)),
    CONSTRAINT screening_reviews_revision_check CHECK ((revision > 0)),
    CONSTRAINT screening_reviews_scope_check CHECK (((scope IS NULL) OR ((scope)::text = ANY ((ARRAY['TITLE_ABSTRACT'::character varying, 'FULL_TEXT'::character varying])::text[]))))
);


--
-- Name: screening_rounds; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.screening_rounds (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    paper_id uuid NOT NULL,
    number integer NOT NULL,
    phase character varying(24) NOT NULL,
    active boolean DEFAULT true NOT NULL,
    settings jsonb NOT NULL,
    status character varying(24) DEFAULT 'NOT_REVIEWED'::character varying NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    unblinded_at timestamp with time zone,
    independence_compromised boolean DEFAULT false NOT NULL,
    created_by_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    finalizer_id uuid,
    legacy_needs_audit boolean DEFAULT false NOT NULL,
    consensus_started_at timestamp with time zone,
    consensus_deadline timestamp with time zone,
    CONSTRAINT screening_consensus_deadline_check CHECK ((((consensus_started_at IS NULL) AND (consensus_deadline IS NULL)) OR ((consensus_started_at IS NOT NULL) AND (consensus_deadline > consensus_started_at)))),
    CONSTRAINT screening_rounds_number_check CHECK ((number > 0)),
    CONSTRAINT screening_rounds_phase_check CHECK (((phase)::text = ANY ((ARRAY['TITLE_ABSTRACT'::character varying, 'FULL_TEXT'::character varying])::text[]))),
    CONSTRAINT screening_rounds_status_check CHECK (((status)::text = ANY ((ARRAY['NOT_REVIEWED'::character varying, 'IN_REVIEW'::character varying, 'NEEDS_RESOLUTION'::character varying, 'NEEDS_MORE_INFO'::character varying, 'ADJUDICATING'::character varying, 'AWAITING_FINALIZATION'::character varying, 'INCLUDED'::character varying, 'EXCLUDED'::character varying, 'BACKGROUND'::character varying, 'WAITING_FULLTEXT'::character varying, 'CONSENSUS_REQUIRED'::character varying, 'CONSENSUS_IN_PROGRESS'::character varying, 'CLOSED_UNRESOLVED'::character varying])::text[]))),
    CONSTRAINT screening_rounds_version_check CHECK ((version > 0))
);


--
-- Name: screening_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.screening_settings (
    project_id uuid NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    required_reviewers integer DEFAULT 2 NOT NULL,
    consensus_policy character varying(24) DEFAULT 'UNANIMOUS'::character varying NOT NULL,
    ai_assisted boolean DEFAULT false NOT NULL,
    inclusion_criteria text[] DEFAULT '{}'::text[] NOT NULL,
    exclusion_criteria text[] DEFAULT '{}'::text[] NOT NULL,
    research_questions text[] DEFAULT '{}'::text[] NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    review_mode character varying(24) DEFAULT 'INDEPENDENT'::character varying NOT NULL,
    blind_review boolean DEFAULT true NOT NULL,
    resolution_policy character varying(24) DEFAULT 'CONSENSUS'::character varying NOT NULL,
    stages text[] DEFAULT '{}'::text[] NOT NULL,
    authorized_adjudicator_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    allow_conservative_full_text boolean DEFAULT false NOT NULL,
    discovery_goal_enabled boolean DEFAULT false NOT NULL,
    discovery_goal_target integer DEFAULT 2 NOT NULL,
    discovery_goal_period character varying(16) DEFAULT 'WEEK'::character varying NOT NULL,
    discovery_goal_paused boolean DEFAULT false NOT NULL,
    preferred_adjudicator_id uuid,
    adjudication_coordinator_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    statement_window_hours integer DEFAULT 48 NOT NULL,
    adjudication_reminder_hours integer DEFAULT 72 NOT NULL,
    adjudication_reassign_hours integer DEFAULT 168 NOT NULL,
    screening_mode character varying(24),
    consensus_window_hours integer DEFAULT 48 NOT NULL,
    CONSTRAINT screening_settings_adjudication_reassign_hours_check CHECK (((adjudication_reassign_hours >= 48) AND (adjudication_reassign_hours <= 4320))),
    CONSTRAINT screening_settings_adjudication_reminder_hours_check CHECK (((adjudication_reminder_hours >= 24) AND (adjudication_reminder_hours <= 2160))),
    CONSTRAINT screening_settings_consensus_policy_check CHECK (((consensus_policy)::text = ANY ((ARRAY['UNANIMOUS'::character varying, 'STRICT_MAJORITY'::character varying])::text[]))),
    CONSTRAINT screening_settings_consensus_window_hours_check CHECK (((consensus_window_hours >= 1) AND (consensus_window_hours <= 336))),
    CONSTRAINT screening_settings_mode_count_check CHECK (((((review_mode)::text = 'COLLABORATIVE'::text) AND (required_reviewers = 1) AND (NOT blind_review) AND ((resolution_policy)::text = 'ADJUDICATION'::text)) OR (((review_mode)::text = 'SIMPLE'::text) AND (required_reviewers = 1)) OR (((review_mode)::text = 'INDEPENDENT'::text) AND (required_reviewers >= 2)))),
    CONSTRAINT screening_settings_required_reviewers_check CHECK (((required_reviewers >= 1) AND (required_reviewers <= 10))),
    CONSTRAINT screening_settings_resolution_policy_check CHECK (((resolution_policy)::text = ANY ((ARRAY['CONSENSUS'::character varying, 'ADJUDICATION'::character varying])::text[]))),
    CONSTRAINT screening_settings_review_mode_check CHECK (((review_mode)::text = ANY ((ARRAY['COLLABORATIVE'::character varying, 'SIMPLE'::character varying, 'INDEPENDENT'::character varying])::text[]))),
    CONSTRAINT screening_settings_stage_mode_check CHECK (((screening_mode IS NULL) OR ((screening_mode)::text = ANY ((ARRAY['SINGLE_STAGE'::character varying, 'TWO_STAGE'::character varying])::text[])))),
    CONSTRAINT screening_settings_stages_check CHECK ((stages <@ ARRAY['TITLE_ABSTRACT'::text, 'FULL_TEXT'::text])),
    CONSTRAINT screening_settings_statement_window_hours_check CHECK (((statement_window_hours >= 1) AND (statement_window_hours <= 336))),
    CONSTRAINT screening_settings_version_check CHECK ((version > 0))
);


--
-- Name: search_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.search_logs (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    user_id uuid,
    query text NOT NULL,
    mode character varying(32) NOT NULL,
    result_count integer NOT NULL,
    duration_ms integer NOT NULL,
    filters jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL
);


--
-- Name: section_revisions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.section_revisions (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    workspace_id uuid NOT NULL,
    section_id uuid NOT NULL,
    version integer NOT NULL,
    title character varying(240) NOT NULL,
    content text NOT NULL,
    "order" integer NOT NULL,
    changed_by_id uuid NOT NULL,
    change_summary text,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: submission_authors; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.submission_authors (
    submission_id uuid NOT NULL,
    user_id uuid NOT NULL,
    "position" integer NOT NULL
);


--
-- Name: submission_declared_conflicts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.submission_declared_conflicts (
    submission_id uuid NOT NULL,
    user_id uuid NOT NULL
);


--
-- Name: submission_revisions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.submission_revisions (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    submission_id uuid NOT NULL,
    revision_number integer NOT NULL,
    uploaded_by_id uuid NOT NULL,
    response_to_review text,
    storage_uri text,
    checksum_sha256 character(64),
    size_bytes integer DEFAULT 0 NOT NULL,
    original_file_name character varying(255),
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    content_snapshot text,
    content_type character varying(16) DEFAULT 'PDF'::character varying NOT NULL,
    source_revision_id uuid,
    manuscript_snapshot_id uuid,
    attribution_check_id uuid,
    integrity_report_id uuid,
    review_scope jsonb DEFAULT '{"mode": "FULL"}'::jsonb NOT NULL,
    CONSTRAINT submission_revisions_checksum_check CHECK ((checksum_sha256 ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT submission_revisions_content_type_check CHECK (((content_type)::text = ANY ((ARRAY['PDF'::character varying, 'MARKDOWN'::character varying, 'LATEX'::character varying])::text[]))),
    CONSTRAINT submission_revisions_excerpt_boundary CHECK ((((review_scope ->> 'mode'::text) <> 'EXCERPT'::text) OR (((content_type)::text = 'PDF'::text) AND (manuscript_snapshot_id IS NULL) AND (content_snapshot IS NULL)))),
    CONSTRAINT submission_revisions_size_check CHECK (((size_bytes >= 1) AND (size_bytes <= 10485760)))
);


--
-- Name: submissions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.submissions (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    project_id uuid NOT NULL,
    created_by_id uuid NOT NULL,
    title character varying(300) NOT NULL,
    abstract_text text,
    submission_type character varying(40),
    research_field character varying(200),
    research_goal text,
    research_questions text[] DEFAULT ARRAY[]::text[],
    claimed_research_gap text,
    claimed_contribution text,
    methodology text,
    scope text,
    keywords text[] DEFAULT ARRAY[]::text[],
    expected_review_workload character varying(160),
    status character varying(32) DEFAULT 'submitted'::character varying NOT NULL,
    current_revision_number integer DEFAULT 1 NOT NULL,
    current_revision_id uuid,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    source_report_id uuid,
    open_for_review boolean DEFAULT false NOT NULL,
    source_manuscript_id uuid,
    review_source_manuscript_id uuid,
    review_scope_key character(64),
    CONSTRAINT submissions_excerpt_source_scope CHECK (((review_scope_key IS NULL) OR ((source_manuscript_id IS NULL) AND (review_source_manuscript_id IS NOT NULL))))
);


--
-- Name: tag_rules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tag_rules (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tag_id uuid NOT NULL,
    rule_kind character varying(16) NOT NULL,
    effect character varying(16) DEFAULT 'include'::character varying NOT NULL,
    research_topic_id uuid,
    keyword_id uuid,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT tag_rules_effect_check CHECK (((effect)::text = ANY ((ARRAY['include'::character varying, 'exclude'::character varying])::text[]))),
    CONSTRAINT tag_rules_target_check CHECK (((((rule_kind)::text = 'topic'::text) AND (research_topic_id IS NOT NULL) AND (keyword_id IS NULL)) OR (((rule_kind)::text = 'keyword'::text) AND (keyword_id IS NOT NULL) AND (research_topic_id IS NULL))))
);


--
-- Name: tag_suggestions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tag_suggestions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    target_key character varying(80) NOT NULL,
    kind character varying(16) NOT NULL,
    research_topic_id uuid,
    keyword_id uuid,
    name character varying(200) NOT NULL,
    status character varying(16) DEFAULT 'pending'::character varying NOT NULL,
    paper_count integer DEFAULT 0 NOT NULL,
    uncovered_count integer DEFAULT 0 NOT NULL,
    recent_count integer DEFAULT 0 NOT NULL,
    prior_count integer DEFAULT 0 NOT NULL,
    growth_rate double precision DEFAULT 0 NOT NULL,
    score double precision DEFAULT 0 NOT NULL,
    overlap_tag_id uuid,
    overlap_share double precision,
    created_tag_id uuid,
    decided_by_id uuid,
    decided_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT tag_suggestions_kind_check CHECK (((kind)::text = ANY ((ARRAY['topic'::character varying, 'subfield'::character varying, 'keyword'::character varying])::text[]))),
    CONSTRAINT tag_suggestions_status_check CHECK (((status)::text = ANY ((ARRAY['pending'::character varying, 'accepted'::character varying, 'dismissed'::character varying])::text[]))),
    CONSTRAINT tag_suggestions_target_check CHECK (((((kind)::text = ANY ((ARRAY['topic'::character varying, 'subfield'::character varying])::text[])) AND (research_topic_id IS NOT NULL) AND (keyword_id IS NULL)) OR (((kind)::text = 'keyword'::text) AND (keyword_id IS NOT NULL) AND (research_topic_id IS NULL))))
);


--
-- Name: tags; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tags (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    slug character varying(120) NOT NULL,
    name character varying(200) NOT NULL,
    description text,
    status character varying(16) DEFAULT 'active'::character varying NOT NULL,
    color character varying(16),
    paper_count integer DEFAULT 0 NOT NULL,
    created_by_id uuid,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT tags_paper_count_check CHECK ((paper_count >= 0)),
    CONSTRAINT tags_slug_check CHECK (((slug)::text ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text)),
    CONSTRAINT tags_status_check CHECK (((status)::text = ANY ((ARRAY['active'::character varying, 'archived'::character varying])::text[])))
);


--
-- Name: topic_backfill_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.topic_backfill_runs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    target_kind character varying(16) NOT NULL,
    target_id uuid NOT NULL,
    target_name text NOT NULL,
    state character varying(16) DEFAULT 'queued'::character varying NOT NULL,
    trigger character varying(16) NOT NULL,
    requested_by_id uuid,
    max_new_papers integer NOT NULL,
    paper_count_before integer DEFAULT 0 NOT NULL,
    fetched_count integer DEFAULT 0 NOT NULL,
    inserted_count integer DEFAULT 0 NOT NULL,
    skipped_count integer DEFAULT 0 NOT NULL,
    rejected_count integer DEFAULT 0 NOT NULL,
    pages_fetched integer DEFAULT 0 NOT NULL,
    error_message text,
    started_at timestamp(6) with time zone,
    finished_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT topic_backfill_runs_budget_check CHECK ((max_new_papers > 0)),
    CONSTRAINT topic_backfill_runs_state_check CHECK (((state)::text = ANY ((ARRAY['queued'::character varying, 'running'::character varying, 'completed'::character varying, 'failed'::character varying])::text[]))),
    CONSTRAINT topic_backfill_runs_target_kind_check CHECK (((target_kind)::text = ANY ((ARRAY['topic'::character varying, 'subfield'::character varying, 'keyword'::character varying, 'tag'::character varying])::text[]))),
    CONSTRAINT topic_backfill_runs_trigger_check CHECK (((trigger)::text = ANY ((ARRAY['admin'::character varying, 'search'::character varying])::text[])))
);


--
-- Name: topic_watches; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.topic_watches (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    target_kind character varying(16) NOT NULL,
    target_id uuid NOT NULL,
    target_name text NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    phase character varying(16) DEFAULT 'backlog'::character varying NOT NULL,
    daily_max_new_papers integer,
    backlog_target_papers integer NOT NULL,
    backlog_inserted integer DEFAULT 0 NOT NULL,
    query_fingerprint text,
    query_index integer DEFAULT 0 NOT NULL,
    cursor text,
    window_from date,
    window_started_on date,
    last_window_completed_on date,
    quota_day date,
    inserted_on_quota_day integer DEFAULT 0 NOT NULL,
    total_inserted integer DEFAULT 0 NOT NULL,
    total_skipped integer DEFAULT 0 NOT NULL,
    last_run_at timestamp(6) with time zone,
    last_error text,
    created_by_id uuid,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT topic_watches_backlog_target_check CHECK ((backlog_target_papers >= 0)),
    CONSTRAINT topic_watches_daily_max_check CHECK (((daily_max_new_papers IS NULL) OR (daily_max_new_papers > 0))),
    CONSTRAINT topic_watches_phase_check CHECK (((phase)::text = ANY ((ARRAY['backlog'::character varying, 'tracking'::character varying])::text[]))),
    CONSTRAINT topic_watches_target_kind_check CHECK (((target_kind)::text = ANY ((ARRAY['topic'::character varying, 'subfield'::character varying, 'keyword'::character varying, 'tag'::character varying])::text[])))
);


--
-- Name: trend_explanations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.trend_explanations (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    user_id uuid NOT NULL,
    topic text,
    language character varying(8) NOT NULL,
    year_from integer NOT NULL,
    year_to integer NOT NULL,
    scope_hash text NOT NULL,
    scope_label text NOT NULL,
    scope_filters jsonb DEFAULT '{}'::jsonb NOT NULL,
    explanation jsonb NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL
);


--
-- Name: trend_topic_follows; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.trend_topic_follows (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    topic character varying(300) NOT NULL,
    topic_key character varying(300) NOT NULL,
    openalex_topic_id character varying(64),
    note character varying(500),
    last_verdict character varying(24),
    last_data_source character varying(16),
    last_checked_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT trend_topic_follows_topic_key_check CHECK (((topic_key)::text = lower(btrim((topic)::text))))
);


--
-- Name: user_ai_connections; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_ai_connections (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    name character varying(100) NOT NULL,
    provider character varying(24) NOT NULL,
    base_url text NOT NULL,
    encrypted_key text,
    model text NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL
);


--
-- Name: user_ai_preferences; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_ai_preferences (
    user_id uuid NOT NULL,
    connection_id uuid
);


--
-- Name: user_capabilities; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_capabilities (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    capability character varying(48) NOT NULL,
    status character varying(24) DEFAULT 'ACTIVE'::character varying NOT NULL,
    source character varying(48) NOT NULL,
    granted_by_id uuid,
    granted_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    expires_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT user_capabilities_name_check CHECK (((capability)::text = ANY ((ARRAY['BASIC_RESEARCH'::character varying, 'RESEARCH_SUPPORT'::character varying, 'STRUCTURED_REVIEW'::character varying, 'GAP_VALIDATION'::character varying, 'CREATE_RESEARCH_PROJECT'::character varying, 'APPROVE_ACADEMIC_CONTRIBUTION'::character varying, 'MENTOR_PROJECT'::character varying, 'REVIEW_ARTIFACT'::character varying, 'MANAGE_SYSTEM'::character varying])::text[]))),
    CONSTRAINT user_capabilities_status_check CHECK (((status)::text = ANY ((ARRAY['ACTIVE'::character varying, 'REVOKED'::character varying, 'EXPIRED'::character varying])::text[])))
);


--
-- Name: user_display_name_changes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_display_name_changes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    changed_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: user_emails; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_emails (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    normalized_email character varying(320) NOT NULL,
    is_primary boolean DEFAULT false NOT NULL,
    purpose character varying(32) DEFAULT 'ACCOUNT'::character varying NOT NULL,
    verified_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT user_emails_purpose_check CHECK (((purpose)::text = ANY ((ARRAY['ACCOUNT'::character varying, 'INSTITUTIONAL'::character varying, 'CONTACT'::character varying])::text[])))
);


--
-- Name: user_ratings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_ratings (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    user_id uuid NOT NULL,
    paper_id uuid,
    report_id uuid,
    gap_id uuid,
    stars integer NOT NULL,
    comment text,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    CONSTRAINT user_ratings_exactly_one_target_check CHECK ((num_nonnulls(paper_id, report_id, gap_id) = 1)),
    CONSTRAINT user_ratings_stars_check CHECK (((stars >= 1) AND (stars <= 5)))
);


--
-- Name: user_topic_follows; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_topic_follows (
    user_id uuid NOT NULL,
    topic_key character varying(120) NOT NULL,
    label character varying(200) NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL
);


--
-- Name: user_topic_mutes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_topic_mutes (
    user_id uuid NOT NULL,
    topic_key character varying(120) NOT NULL,
    label character varying(200) NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL
);


--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    email character varying(320) NOT NULL,
    password_hash text,
    google_id text,
    full_name character varying(300) NOT NULL,
    role character varying(32) DEFAULT 'user'::character varying NOT NULL,
    academic_profile_type character varying(32),
    avatar_url text,
    institution text,
    research_interests text[] DEFAULT ARRAY[]::text[],
    is_active boolean DEFAULT true NOT NULL,
    points integer DEFAULT 0 NOT NULL,
    credits integer DEFAULT 0 NOT NULL,
    penalty_points integer DEFAULT 0 NOT NULL,
    personal_gemini_key text,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL,
    system_role character varying(32) DEFAULT 'USER'::character varying NOT NULL,
    account_status character varying(24) DEFAULT 'ACTIVE'::character varying NOT NULL,
    email_verified_at timestamp(6) with time zone,
    last_login_at timestamp(6) with time zone,
    onboarding_completed_at timestamp(6) with time zone,
    account_status_reason character varying(500),
    account_status_changed_at timestamp(6) with time zone,
    account_status_changed_by_id uuid,
    admission_basis character varying(32) DEFAULT 'LEGACY'::character varying NOT NULL,
    admission_source_id uuid,
    admitted_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    welcome_email_sent_at timestamp(6) with time zone,
    CONSTRAINT users_academic_profile_type_check CHECK (((academic_profile_type IS NULL) OR ((academic_profile_type)::text = ANY ((ARRAY['student'::character varying, 'researcher'::character varying, 'lecturer'::character varying])::text[])))),
    CONSTRAINT users_account_status_check CHECK (((account_status)::text = ANY ((ARRAY['ACTIVE'::character varying, 'SUSPENDED'::character varying, 'DISABLED'::character varying])::text[]))),
    CONSTRAINT users_admission_basis_check CHECK (((admission_basis)::text = ANY ((ARRAY['LEGACY'::character varying, 'HOST_INSTITUTION'::character varying, 'INVITATION'::character varying, 'ADMIN'::character varying, 'PERSONAL_EMAIL'::character varying])::text[]))),
    CONSTRAINT users_nonnegative_balances_check CHECK (((credits >= 0) AND (penalty_points >= 0))),
    CONSTRAINT users_role_check CHECK (((role)::text = ANY ((ARRAY['user'::character varying, 'student'::character varying, 'lecturer'::character varying, 'researcher'::character varying, 'reviewer'::character varying, 'moderator'::character varying, 'admin'::character varying])::text[]))),
    CONSTRAINT users_system_role_check CHECK (((system_role)::text = ANY ((ARRAY['USER'::character varying, 'ADMIN'::character varying])::text[])))
);


--
-- Name: verification_evidence; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.verification_evidence (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    academic_profile_id uuid,
    verification_type character varying(40) NOT NULL,
    source_type character varying(48) NOT NULL,
    source_reference character varying(500),
    status character varying(24) DEFAULT 'PENDING'::character varying NOT NULL,
    reviewed_by_id uuid,
    reviewed_at timestamp(6) with time zone,
    submitted_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    expires_at timestamp(6) with time zone,
    rejection_reason text,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    evidence_storage_key character varying(240),
    evidence_file_name character varying(180),
    evidence_mime_type character varying(80),
    evidence_size_bytes integer,
    superseded_at timestamp(6) with time zone,
    verification_method character varying(48),
    institution_id uuid,
    submission_key uuid,
    submission_hash character varying(64),
    previous_request_id uuid,
    revision integer DEFAULT 1 NOT NULL,
    invalidated_at timestamp with time zone,
    CONSTRAINT verification_evidence_revision_check CHECK ((revision > 0)),
    CONSTRAINT verification_evidence_status_check CHECK (((status)::text = ANY ((ARRAY['NOT_SUBMITTED'::character varying, 'UNVERIFIED'::character varying, 'PENDING'::character varying, 'NEEDS_MORE_INFORMATION'::character varying, 'VERIFIED'::character varying, 'REJECTED'::character varying, 'EXPIRED'::character varying, 'INVALIDATED'::character varying])::text[]))),
    CONSTRAINT verification_evidence_verification_method_check CHECK (((verification_method)::text = ANY ((ARRAY['INSTITUTIONAL_EMAIL_AND_PROFILE'::character varying, 'MANUAL_INSTITUTIONAL_EVIDENCE'::character varying, 'TRUSTED_INSTITUTION_SOURCE'::character varying])::text[])))
);


--
-- Name: verification_evidence_deletions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.verification_evidence_deletions (
    storage_key character varying(240) NOT NULL,
    user_id uuid NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    not_before timestamp(6) with time zone DEFAULT now() NOT NULL
);


--
-- Name: verification_evidence_sources; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.verification_evidence_sources (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    request_id uuid NOT NULL,
    slot integer NOT NULL,
    type character varying(48) NOT NULL,
    email_identity_id uuid,
    reference text,
    storage_key character varying(240),
    file_name character varying(180),
    size_bytes integer,
    status character varying(24) DEFAULT 'UNCHECKED'::character varying NOT NULL,
    checked_by_id uuid,
    checked_at timestamp with time zone,
    reviewer_note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    source_kind character varying(16),
    custom_evidence_name character varying(200),
    additional_explanation character varying(1000),
    mime_type character varying(80),
    url_trust_status character varying(32),
    updated_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    previous_source_id uuid,
    CONSTRAINT lecturer_evidence_source_kind CHECK (((source_kind IS NULL) OR ((source_kind)::text = ANY ((ARRAY['EMAIL'::character varying, 'URL'::character varying, 'DOCUMENT'::character varying])::text[])))),
    CONSTRAINT lecturer_evidence_url_trust CHECK (((url_trust_status IS NULL) OR ((url_trust_status)::text = ANY ((ARRAY['REGISTRY_APPROVED'::character varying, 'PENDING_ADMIN_VALIDATION'::character varying, 'ADMIN_VALIDATED'::character varying])::text[])))),
    CONSTRAINT verification_evidence_sources_slot_check CHECK (((slot >= 0) AND (slot <= 6))),
    CONSTRAINT verification_evidence_sources_status_check CHECK (((status)::text = ANY ((ARRAY['UNCHECKED'::character varying, 'VALID'::character varying, 'INVALID'::character varying, 'INCONCLUSIVE'::character varying])::text[]))),
    CONSTRAINT verification_evidence_sources_type_check CHECK (((type)::text = ANY ((ARRAY['INSTITUTIONAL_EMAIL'::character varying, 'OFFICIAL_FACULTY_PROFILE'::character varying, 'OFFICIAL_STAFF_DIRECTORY'::character varying, 'DEPARTMENT_DIRECTORY'::character varying, 'INSTITUTION_ISSUED_PROFILE'::character varying, 'EMPLOYMENT_DOCUMENT'::character varying, 'APPOINTMENT_DOCUMENT'::character varying, 'STAFF_ID'::character varying, 'OTHER_INSTITUTION_SOURCE'::character varying])::text[])))
);


--
-- Name: verification_evidence_uploads; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.verification_evidence_uploads (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    institution_id uuid NOT NULL,
    position_title character varying(160) NOT NULL,
    storage_key character varying(240) NOT NULL,
    file_name character varying(180) NOT NULL,
    mime_type character varying(80) NOT NULL,
    size_bytes integer NOT NULL,
    content_hash character varying(64) NOT NULL,
    expires_at timestamp(6) with time zone NOT NULL,
    consumed_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT verification_evidence_uploads_size_bytes_check CHECK ((size_bytes > 0))
);


--
-- Name: workspace_comments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.workspace_comments (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    workspace_id uuid NOT NULL,
    section_id uuid NOT NULL,
    author_id uuid NOT NULL,
    body text NOT NULL,
    section_version integer NOT NULL,
    status character varying(16) DEFAULT 'open'::character varying NOT NULL,
    resolved_by_id uuid,
    resolved_at timestamp(6) with time zone,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL
);


--
-- Name: workspace_sections; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.workspace_sections (
    id uuid NOT NULL,
    legacy_mongo_id character varying(24),
    workspace_id uuid NOT NULL,
    title character varying(240) NOT NULL,
    content text DEFAULT ''::text NOT NULL,
    "order" integer NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    created_by_id uuid NOT NULL,
    updated_by_id uuid NOT NULL,
    created_at timestamp(6) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp(6) with time zone NOT NULL
);


--
-- Name: _prisma_migrations _prisma_migrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public._prisma_migrations
    ADD CONSTRAINT _prisma_migrations_pkey PRIMARY KEY (id);


--
-- Name: academic_email_verification_challenges academic_email_verification_challenges_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_email_verification_challenges
    ADD CONSTRAINT academic_email_verification_challenges_pkey PRIMARY KEY (id);


--
-- Name: academic_external_identities academic_external_identities_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_external_identities
    ADD CONSTRAINT academic_external_identities_pkey PRIMARY KEY (id);


--
-- Name: academic_featured_works academic_featured_works_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_featured_works
    ADD CONSTRAINT academic_featured_works_pkey PRIMARY KEY (id);


--
-- Name: academic_identity_links academic_identity_links_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_identity_links
    ADD CONSTRAINT academic_identity_links_pkey PRIMARY KEY (id);


--
-- Name: academic_profile_appeals academic_profile_appeals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_profile_appeals
    ADD CONSTRAINT academic_profile_appeals_pkey PRIMARY KEY (id);


--
-- Name: academic_profile_appeals academic_profile_appeals_report_id_decision_version_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_profile_appeals
    ADD CONSTRAINT academic_profile_appeals_report_id_decision_version_key UNIQUE (report_id, decision_version);


--
-- Name: academic_profile_handles academic_profile_handles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_profile_handles
    ADD CONSTRAINT academic_profile_handles_pkey PRIMARY KEY (id);


--
-- Name: academic_profile_report_events academic_profile_report_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_profile_report_events
    ADD CONSTRAINT academic_profile_report_events_pkey PRIMARY KEY (id);


--
-- Name: academic_profile_reports academic_profile_reports_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_profile_reports
    ADD CONSTRAINT academic_profile_reports_pkey PRIMARY KEY (id);


--
-- Name: academic_profiles academic_profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_profiles
    ADD CONSTRAINT academic_profiles_pkey PRIMARY KEY (id);


--
-- Name: academic_programs academic_programs_institution_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_programs
    ADD CONSTRAINT academic_programs_institution_name_key UNIQUE (institution_id, name);


--
-- Name: academic_programs academic_programs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_programs
    ADD CONSTRAINT academic_programs_pkey PRIMARY KEY (id);


--
-- Name: academic_verification_evidence academic_verification_evidence_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_verification_evidence
    ADD CONSTRAINT academic_verification_evidence_pkey PRIMARY KEY (id);


--
-- Name: affiliations affiliations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.affiliations
    ADD CONSTRAINT affiliations_pkey PRIMARY KEY (id);


--
-- Name: agent_actions agent_actions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_actions
    ADD CONSTRAINT agent_actions_pkey PRIMARY KEY (id);


--
-- Name: agent_ai_connections agent_ai_connections_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_ai_connections
    ADD CONSTRAINT agent_ai_connections_pkey PRIMARY KEY (id);


--
-- Name: agent_conversations agent_conversations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_conversations
    ADD CONSTRAINT agent_conversations_pkey PRIMARY KEY (id);


--
-- Name: agent_memories agent_memories_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_memories
    ADD CONSTRAINT agent_memories_pkey PRIMARY KEY (id);


--
-- Name: agent_messages agent_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_messages
    ADD CONSTRAINT agent_messages_pkey PRIMARY KEY (id);


--
-- Name: agent_rules agent_rules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_rules
    ADD CONSTRAINT agent_rules_pkey PRIMARY KEY (id);


--
-- Name: agent_settings agent_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_settings
    ADD CONSTRAINT agent_settings_pkey PRIMARY KEY (user_id);


--
-- Name: ai_pre_reviews ai_pre_reviews_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_pre_reviews
    ADD CONSTRAINT ai_pre_reviews_pkey PRIMARY KEY (id);


--
-- Name: ai_run_evidence ai_run_evidence_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_run_evidence
    ADD CONSTRAINT ai_run_evidence_pkey PRIMARY KEY (run_id, evidence_id);


--
-- Name: ai_runs ai_runs_integrity_owner_scope; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_runs
    ADD CONSTRAINT ai_runs_integrity_owner_scope UNIQUE (id, project_id, workspace_id, owner_id);


--
-- Name: ai_runs ai_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_runs
    ADD CONSTRAINT ai_runs_pkey PRIMARY KEY (id);


--
-- Name: allocation_approvals allocation_approvals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.allocation_approvals
    ADD CONSTRAINT allocation_approvals_pkey PRIMARY KEY (id);


--
-- Name: allocation_approvals allocation_approvals_revision_id_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.allocation_approvals
    ADD CONSTRAINT allocation_approvals_revision_id_user_id_key UNIQUE (revision_id, user_id);


--
-- Name: allocation_periods allocation_periods_id_project_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.allocation_periods
    ADD CONSTRAINT allocation_periods_id_project_id_key UNIQUE (id, project_id);


--
-- Name: allocation_periods allocation_periods_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.allocation_periods
    ADD CONSTRAINT allocation_periods_pkey PRIMARY KEY (id);


--
-- Name: allocation_periods allocation_periods_project_id_client_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.allocation_periods
    ADD CONSTRAINT allocation_periods_project_id_client_key_key UNIQUE (project_id, client_key);


--
-- Name: allocation_revisions allocation_revisions_id_project_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.allocation_revisions
    ADD CONSTRAINT allocation_revisions_id_project_id_key UNIQUE (id, project_id);


--
-- Name: allocation_revisions allocation_revisions_period_id_client_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.allocation_revisions
    ADD CONSTRAINT allocation_revisions_period_id_client_key_key UNIQUE (period_id, client_key);


--
-- Name: allocation_revisions allocation_revisions_period_id_revision_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.allocation_revisions
    ADD CONSTRAINT allocation_revisions_period_id_revision_key UNIQUE (period_id, revision);


--
-- Name: allocation_revisions allocation_revisions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.allocation_revisions
    ADD CONSTRAINT allocation_revisions_pkey PRIMARY KEY (id);


--
-- Name: allocation_shares allocation_shares_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.allocation_shares
    ADD CONSTRAINT allocation_shares_pkey PRIMARY KEY (revision_id, user_id);


--
-- Name: api_providers api_providers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.api_providers
    ADD CONSTRAINT api_providers_pkey PRIMARY KEY (id);


--
-- Name: api_sync_configs api_sync_configs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.api_sync_configs
    ADD CONSTRAINT api_sync_configs_pkey PRIMARY KEY (id);


--
-- Name: api_sync_runs api_sync_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.api_sync_runs
    ADD CONSTRAINT api_sync_runs_pkey PRIMARY KEY (id);


--
-- Name: audit_logs audit_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_logs
    ADD CONSTRAINT audit_logs_pkey PRIMARY KEY (id);


--
-- Name: author_affiliations author_affiliations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.author_affiliations
    ADD CONSTRAINT author_affiliations_pkey PRIMARY KEY (id);


--
-- Name: authors authors_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.authors
    ADD CONSTRAINT authors_pkey PRIMARY KEY (id);


--
-- Name: bookmarks bookmarks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bookmarks
    ADD CONSTRAINT bookmarks_pkey PRIMARY KEY (id);


--
-- Name: calibration_questions calibration_questions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calibration_questions
    ADD CONSTRAINT calibration_questions_pkey PRIMARY KEY (id);


--
-- Name: campuses campuses_institution_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.campuses
    ADD CONSTRAINT campuses_institution_name_key UNIQUE (institution_id, name);


--
-- Name: campuses campuses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.campuses
    ADD CONSTRAINT campuses_pkey PRIMARY KEY (id);


--
-- Name: closure_calibrations closure_calibrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.closure_calibrations
    ADD CONSTRAINT closure_calibrations_pkey PRIMARY KEY (id);


--
-- Name: communities communities_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.communities
    ADD CONSTRAINT communities_pkey PRIMARY KEY (id);


--
-- Name: community_memberships community_memberships_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.community_memberships
    ADD CONSTRAINT community_memberships_pkey PRIMARY KEY (id);


--
-- Name: community_post_images community_post_images_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.community_post_images
    ADD CONSTRAINT community_post_images_pkey PRIMARY KEY (id);


--
-- Name: community_post_runs community_post_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.community_post_runs
    ADD CONSTRAINT community_post_runs_pkey PRIMARY KEY (id);


--
-- Name: community_post_schedules community_post_schedules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.community_post_schedules
    ADD CONSTRAINT community_post_schedules_pkey PRIMARY KEY (id);


--
-- Name: conferences conferences_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conferences
    ADD CONSTRAINT conferences_pkey PRIMARY KEY (id);


--
-- Name: contribution_evaluation_decisions contribution_evaluation_decision_evaluation_id_user_id_kind_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_evaluation_decisions
    ADD CONSTRAINT contribution_evaluation_decision_evaluation_id_user_id_kind_key UNIQUE (evaluation_id, user_id, kind);


--
-- Name: contribution_evaluation_decisions contribution_evaluation_decisions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_evaluation_decisions
    ADD CONSTRAINT contribution_evaluation_decisions_pkey PRIMARY KEY (id);


--
-- Name: contribution_evaluation_rules contribution_evaluation_rules_id_project_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_evaluation_rules
    ADD CONSTRAINT contribution_evaluation_rules_id_project_id_key UNIQUE (id, project_id);


--
-- Name: contribution_evaluation_rules contribution_evaluation_rules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_evaluation_rules
    ADD CONSTRAINT contribution_evaluation_rules_pkey PRIMARY KEY (id);


--
-- Name: contribution_evaluation_rules contribution_evaluation_rules_project_id_client_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_evaluation_rules
    ADD CONSTRAINT contribution_evaluation_rules_project_id_client_key_key UNIQUE (project_id, client_key);


--
-- Name: contribution_evaluation_rules contribution_evaluation_rules_project_id_version_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_evaluation_rules
    ADD CONSTRAINT contribution_evaluation_rules_project_id_version_key UNIQUE (project_id, version);


--
-- Name: contribution_evaluation_runs contribution_evaluation_runs_id_project_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_evaluation_runs
    ADD CONSTRAINT contribution_evaluation_runs_id_project_id_key UNIQUE (id, project_id);


--
-- Name: contribution_evaluation_runs contribution_evaluation_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_evaluation_runs
    ADD CONSTRAINT contribution_evaluation_runs_pkey PRIMARY KEY (id);


--
-- Name: contribution_evaluation_runs contribution_evaluation_runs_project_id_client_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_evaluation_runs
    ADD CONSTRAINT contribution_evaluation_runs_project_id_client_key_key UNIQUE (project_id, client_key);


--
-- Name: contribution_evaluation_snapshots contribution_evaluation_snapshots_id_project_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_evaluation_snapshots
    ADD CONSTRAINT contribution_evaluation_snapshots_id_project_id_key UNIQUE (id, project_id);


--
-- Name: contribution_evaluation_snapshots contribution_evaluation_snapshots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_evaluation_snapshots
    ADD CONSTRAINT contribution_evaluation_snapshots_pkey PRIMARY KEY (id);


--
-- Name: contribution_evaluation_snapshots contribution_evaluation_snapshots_run_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_evaluation_snapshots
    ADD CONSTRAINT contribution_evaluation_snapshots_run_id_key UNIQUE (run_id);


--
-- Name: contribution_evaluation_states contribution_evaluation_states_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_evaluation_states
    ADD CONSTRAINT contribution_evaluation_states_pkey PRIMARY KEY (project_id);


--
-- Name: contribution_outcome_evaluations contribution_outcome_evaluations_id_project_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_outcome_evaluations
    ADD CONSTRAINT contribution_outcome_evaluations_id_project_id_key UNIQUE (id, project_id);


--
-- Name: contribution_outcome_evaluations contribution_outcome_evaluations_outcome_id_version_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_outcome_evaluations
    ADD CONSTRAINT contribution_outcome_evaluations_outcome_id_version_key UNIQUE (outcome_id, version);


--
-- Name: contribution_outcome_evaluations contribution_outcome_evaluations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_outcome_evaluations
    ADD CONSTRAINT contribution_outcome_evaluations_pkey PRIMARY KEY (id);


--
-- Name: contribution_outcome_evaluations contribution_outcome_evaluations_project_id_client_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_outcome_evaluations
    ADD CONSTRAINT contribution_outcome_evaluations_project_id_client_key_key UNIQUE (project_id, client_key);


--
-- Name: contribution_outcome_sources contribution_outcome_sources_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_outcome_sources
    ADD CONSTRAINT contribution_outcome_sources_pkey PRIMARY KEY (contribution_id);


--
-- Name: contribution_outcomes contribution_outcomes_id_project_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_outcomes
    ADD CONSTRAINT contribution_outcomes_id_project_id_key UNIQUE (id, project_id);


--
-- Name: contribution_outcomes contribution_outcomes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_outcomes
    ADD CONSTRAINT contribution_outcomes_pkey PRIMARY KEY (id);


--
-- Name: contribution_outcomes contribution_outcomes_project_id_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_outcomes
    ADD CONSTRAINT contribution_outcomes_project_id_key_key UNIQUE (project_id, key);


--
-- Name: contribution_participants contribution_participants_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_participants
    ADD CONSTRAINT contribution_participants_pkey PRIMARY KEY (proposal_id, user_id);


--
-- Name: contribution_reviews contribution_reviews_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_reviews
    ADD CONSTRAINT contribution_reviews_pkey PRIMARY KEY (id);


--
-- Name: contribution_reviews contribution_reviews_response_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_reviews
    ADD CONSTRAINT contribution_reviews_response_key UNIQUE (proposal_id, version, user_id, decision);


--
-- Name: copyright_claims copyright_claims_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.copyright_claims
    ADD CONSTRAINT copyright_claims_pkey PRIMARY KEY (id);


--
-- Name: corpus_papers corpus_papers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.corpus_papers
    ADD CONSTRAINT corpus_papers_pkey PRIMARY KEY (id);


--
-- Name: corpus_validation_runs corpus_validation_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.corpus_validation_runs
    ADD CONSTRAINT corpus_validation_runs_pkey PRIMARY KEY (id);


--
-- Name: coverage_check_items coverage_check_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.coverage_check_items
    ADD CONSTRAINT coverage_check_items_pkey PRIMARY KEY (coverage_check_id, doi);


--
-- Name: coverage_checks coverage_checks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.coverage_checks
    ADD CONSTRAINT coverage_checks_pkey PRIMARY KEY (id);


--
-- Name: credit_transactions credit_transactions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.credit_transactions
    ADD CONSTRAINT credit_transactions_pkey PRIMARY KEY (id);


--
-- Name: data_migration_checkpoints data_migration_checkpoints_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.data_migration_checkpoints
    ADD CONSTRAINT data_migration_checkpoints_pkey PRIMARY KEY (id);


--
-- Name: data_migration_failures data_migration_failures_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.data_migration_failures
    ADD CONSTRAINT data_migration_failures_pkey PRIMARY KEY (id);


--
-- Name: data_migration_id_maps data_migration_id_maps_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.data_migration_id_maps
    ADD CONSTRAINT data_migration_id_maps_pkey PRIMARY KEY (id);


--
-- Name: data_migration_runs data_migration_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.data_migration_runs
    ADD CONSTRAINT data_migration_runs_pkey PRIMARY KEY (id);


--
-- Name: device_tokens device_tokens_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.device_tokens
    ADD CONSTRAINT device_tokens_pkey PRIMARY KEY (id);


--
-- Name: draft_workspace_members draft_workspace_members_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.draft_workspace_members
    ADD CONSTRAINT draft_workspace_members_pkey PRIMARY KEY (workspace_id, user_id);


--
-- Name: draft_workspaces draft_workspaces_integrity_scope; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.draft_workspaces
    ADD CONSTRAINT draft_workspaces_integrity_scope UNIQUE (id, project_id);


--
-- Name: draft_workspaces draft_workspaces_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.draft_workspaces
    ADD CONSTRAINT draft_workspaces_pkey PRIMARY KEY (id);


--
-- Name: email_verification_tokens email_verification_tokens_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_verification_tokens
    ADD CONSTRAINT email_verification_tokens_hash_key UNIQUE (token_hash);


--
-- Name: email_verification_tokens email_verification_tokens_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_verification_tokens
    ADD CONSTRAINT email_verification_tokens_pkey PRIMARY KEY (id);


--
-- Name: external_review_invitations external_review_invitations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.external_review_invitations
    ADD CONSTRAINT external_review_invitations_pkey PRIMARY KEY (id);


--
-- Name: forum_comment_revisions forum_comment_revisions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_comment_revisions
    ADD CONSTRAINT forum_comment_revisions_pkey PRIMARY KEY (id);


--
-- Name: forum_comments forum_comments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_comments
    ADD CONSTRAINT forum_comments_pkey PRIMARY KEY (id);


--
-- Name: forum_content_reports forum_content_reports_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_content_reports
    ADD CONSTRAINT forum_content_reports_pkey PRIMARY KEY (id);


--
-- Name: forum_moderation_actions forum_moderation_actions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_moderation_actions
    ADD CONSTRAINT forum_moderation_actions_pkey PRIMARY KEY (id);


--
-- Name: forum_post_daily_views forum_post_daily_views_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_post_daily_views
    ADD CONSTRAINT forum_post_daily_views_pkey PRIMARY KEY (post_id, day);


--
-- Name: forum_post_gaps forum_post_gaps_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_post_gaps
    ADD CONSTRAINT forum_post_gaps_pkey PRIMARY KEY (post_id, gap_id);


--
-- Name: forum_post_papers forum_post_papers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_post_papers
    ADD CONSTRAINT forum_post_papers_pkey PRIMARY KEY (post_id, paper_id);


--
-- Name: forum_post_projects forum_post_projects_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_post_projects
    ADD CONSTRAINT forum_post_projects_pkey PRIMARY KEY (post_id, project_id);


--
-- Name: forum_post_revisions forum_post_revisions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_post_revisions
    ADD CONSTRAINT forum_post_revisions_pkey PRIMARY KEY (id);


--
-- Name: forum_post_tags forum_post_tags_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_post_tags
    ADD CONSTRAINT forum_post_tags_pkey PRIMARY KEY (post_id, tag_id);


--
-- Name: forum_post_views forum_post_views_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_post_views
    ADD CONSTRAINT forum_post_views_pkey PRIMARY KEY (id);


--
-- Name: forum_posts forum_posts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_posts
    ADD CONSTRAINT forum_posts_pkey PRIMARY KEY (id);


--
-- Name: forum_reactions forum_reactions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_reactions
    ADD CONSTRAINT forum_reactions_pkey PRIMARY KEY (id);


--
-- Name: forum_references forum_references_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_references
    ADD CONSTRAINT forum_references_pkey PRIMARY KEY (id);


--
-- Name: forum_restrictions forum_restrictions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_restrictions
    ADD CONSTRAINT forum_restrictions_pkey PRIMARY KEY (id);


--
-- Name: forum_tags forum_tags_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_tags
    ADD CONSTRAINT forum_tags_pkey PRIMARY KEY (id);


--
-- Name: forum_thread_follows forum_thread_follows_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_thread_follows
    ADD CONSTRAINT forum_thread_follows_pkey PRIMARY KEY (post_id, user_id);


--
-- Name: forum_votes forum_votes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_votes
    ADD CONSTRAINT forum_votes_pkey PRIMARY KEY (id);


--
-- Name: gap_analyses gap_analyses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gap_analyses
    ADD CONSTRAINT gap_analyses_pkey PRIMARY KEY (id);


--
-- Name: gap_analysis_papers gap_analysis_papers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gap_analysis_papers
    ADD CONSTRAINT gap_analysis_papers_pkey PRIMARY KEY (analysis_id, paper_id);


--
-- Name: gap_closure_checks gap_closure_checks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gap_closure_checks
    ADD CONSTRAINT gap_closure_checks_pkey PRIMARY KEY (id);


--
-- Name: gap_closure_documents gap_closure_documents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gap_closure_documents
    ADD CONSTRAINT gap_closure_documents_pkey PRIMARY KEY (id);


--
-- Name: gap_direction_items gap_direction_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gap_direction_items
    ADD CONSTRAINT gap_direction_items_pkey PRIMARY KEY (id);


--
-- Name: gap_direction_papers gap_direction_papers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gap_direction_papers
    ADD CONSTRAINT gap_direction_papers_pkey PRIMARY KEY (direction_id, paper_id);


--
-- Name: gap_directions gap_directions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gap_directions
    ADD CONSTRAINT gap_directions_pkey PRIMARY KEY (id);


--
-- Name: gap_evidence_records gap_evidence_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gap_evidence_records
    ADD CONSTRAINT gap_evidence_records_pkey PRIMARY KEY (id);


--
-- Name: gap_validations gap_validations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gap_validations
    ADD CONSTRAINT gap_validations_pkey PRIMARY KEY (id);


--
-- Name: github_connections github_connections_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.github_connections
    ADD CONSTRAINT github_connections_pkey PRIMARY KEY (user_id);


--
-- Name: human_reviews human_reviews_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.human_reviews
    ADD CONSTRAINT human_reviews_pkey PRIMARY KEY (id);


--
-- Name: ingest_dead_letters ingest_dead_letters_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ingest_dead_letters
    ADD CONSTRAINT ingest_dead_letters_pkey PRIMARY KEY (id);


--
-- Name: journal_issns journal_issns_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.journal_issns
    ADD CONSTRAINT journal_issns_pkey PRIMARY KEY (id);


--
-- Name: journals journals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.journals
    ADD CONSTRAINT journals_pkey PRIMARY KEY (id);


--
-- Name: keywords keywords_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.keywords
    ADD CONSTRAINT keywords_pkey PRIMARY KEY (id);


--
-- Name: knowledge_entities knowledge_entities_kind_normalized_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_entities
    ADD CONSTRAINT knowledge_entities_kind_normalized_name_key UNIQUE (kind, normalized_name);


--
-- Name: knowledge_entities knowledge_entities_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_entities
    ADD CONSTRAINT knowledge_entities_pkey PRIMARY KEY (id);


--
-- Name: knowledge_relations knowledge_relations_chunk_id_entity_id_kind_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_relations
    ADD CONSTRAINT knowledge_relations_chunk_id_entity_id_kind_key UNIQUE (chunk_id, entity_id, kind);


--
-- Name: knowledge_relations knowledge_relations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_relations
    ADD CONSTRAINT knowledge_relations_pkey PRIMARY KEY (id);


--
-- Name: literature_corpora literature_corpora_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.literature_corpora
    ADD CONSTRAINT literature_corpora_pkey PRIMARY KEY (id);


--
-- Name: manuscript_ai_acceptances manuscript_ai_acceptances_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_ai_acceptances
    ADD CONSTRAINT manuscript_ai_acceptances_pkey PRIMARY KEY (id);


--
-- Name: manuscript_ai_acceptances manuscript_ai_acceptances_workspace_id_accepted_by_id_clien_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_ai_acceptances
    ADD CONSTRAINT manuscript_ai_acceptances_workspace_id_accepted_by_id_clien_key UNIQUE (workspace_id, accepted_by_id, client_key);


--
-- Name: manuscript_attribution_checks manuscript_attribution_checks_id_project_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_attribution_checks
    ADD CONSTRAINT manuscript_attribution_checks_id_project_id_key UNIQUE (id, project_id);


--
-- Name: manuscript_attribution_checks manuscript_attribution_checks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_attribution_checks
    ADD CONSTRAINT manuscript_attribution_checks_pkey PRIMARY KEY (id);


--
-- Name: manuscript_attribution_checks manuscript_attribution_checks_snapshot_id_version_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_attribution_checks
    ADD CONSTRAINT manuscript_attribution_checks_snapshot_id_version_key UNIQUE (snapshot_id, version);


--
-- Name: manuscript_attribution_decisions manuscript_attribution_decisions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_attribution_decisions
    ADD CONSTRAINT manuscript_attribution_decisions_pkey PRIMARY KEY (id);


--
-- Name: manuscript_compilations manuscript_compilations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_compilations
    ADD CONSTRAINT manuscript_compilations_pkey PRIMARY KEY (id);


--
-- Name: manuscript_files manuscript_files_id_workspace_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_files
    ADD CONSTRAINT manuscript_files_id_workspace_id_key UNIQUE (id, workspace_id);


--
-- Name: manuscript_files manuscript_files_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_files
    ADD CONSTRAINT manuscript_files_pkey PRIMARY KEY (id);


--
-- Name: manuscript_integrity_acknowledgements manuscript_integrity_acknowledgements_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_integrity_acknowledgements
    ADD CONSTRAINT manuscript_integrity_acknowledgements_pkey PRIMARY KEY (id);


--
-- Name: manuscript_integrity_acknowledgements manuscript_integrity_acknowledgements_record_id_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_integrity_acknowledgements
    ADD CONSTRAINT manuscript_integrity_acknowledgements_record_id_user_id_key UNIQUE (record_id, user_id);


--
-- Name: manuscript_integrity_records manuscript_integrity_records_id_project_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_integrity_records
    ADD CONSTRAINT manuscript_integrity_records_id_project_id_key UNIQUE (id, project_id);


--
-- Name: manuscript_integrity_records manuscript_integrity_records_id_snapshot_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_integrity_records
    ADD CONSTRAINT manuscript_integrity_records_id_snapshot_id_key UNIQUE (id, snapshot_id);


--
-- Name: manuscript_integrity_records manuscript_integrity_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_integrity_records
    ADD CONSTRAINT manuscript_integrity_records_pkey PRIMARY KEY (id);


--
-- Name: manuscript_integrity_records manuscript_integrity_records_snapshot_id_kind_version_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_integrity_records
    ADD CONSTRAINT manuscript_integrity_records_snapshot_id_kind_version_key UNIQUE (snapshot_id, kind, version);


--
-- Name: manuscript_integrity_records manuscript_integrity_records_workspace_id_created_by_id_cli_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_integrity_records
    ADD CONSTRAINT manuscript_integrity_records_workspace_id_created_by_id_cli_key UNIQUE (workspace_id, created_by_id, client_key);


--
-- Name: manuscript_remote_bindings manuscript_remote_bindings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_remote_bindings
    ADD CONSTRAINT manuscript_remote_bindings_pkey PRIMARY KEY (workspace_id);


--
-- Name: manuscript_snapshot_assets manuscript_snapshot_assets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_snapshot_assets
    ADD CONSTRAINT manuscript_snapshot_assets_pkey PRIMARY KEY (snapshot_id, file_id);


--
-- Name: manuscript_snapshots manuscript_snapshot_integrity_scope; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_snapshots
    ADD CONSTRAINT manuscript_snapshot_integrity_scope UNIQUE (id, project_id, workspace_id);


--
-- Name: manuscript_snapshots manuscript_snapshots_id_project_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_snapshots
    ADD CONSTRAINT manuscript_snapshots_id_project_id_key UNIQUE (id, project_id);


--
-- Name: manuscript_snapshots manuscript_snapshots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_snapshots
    ADD CONSTRAINT manuscript_snapshots_pkey PRIMARY KEY (id);


--
-- Name: manuscript_snapshots manuscript_snapshots_workspace_id_created_by_id_client_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_snapshots
    ADD CONSTRAINT manuscript_snapshots_workspace_id_created_by_id_client_key_key UNIQUE (workspace_id, created_by_id, client_key);


--
-- Name: manuscript_suggestions manuscript_suggestions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_suggestions
    ADD CONSTRAINT manuscript_suggestions_pkey PRIMARY KEY (id);


--
-- Name: manuscript_suggestions manuscript_suggestions_workspace_id_author_id_client_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_suggestions
    ADD CONSTRAINT manuscript_suggestions_workspace_id_author_id_client_key_key UNIQUE (workspace_id, author_id, client_key);


--
-- Name: manuscript_updates manuscript_updates_file_id_actor_id_client_session_id_clien_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_updates
    ADD CONSTRAINT manuscript_updates_file_id_actor_id_client_session_id_clien_key UNIQUE (file_id, actor_id, client_session_id, client_sequence);


--
-- Name: manuscript_updates manuscript_updates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_updates
    ADD CONSTRAINT manuscript_updates_pkey PRIMARY KEY (id);


--
-- Name: manuscript_writing_reports manuscript_writing_reports_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_writing_reports
    ADD CONSTRAINT manuscript_writing_reports_pkey PRIMARY KEY (id);


--
-- Name: manuscript_writing_reports manuscript_writing_reports_snapshot_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_writing_reports
    ADD CONSTRAINT manuscript_writing_reports_snapshot_id_key UNIQUE (snapshot_id);


--
-- Name: mcp_tool_runs mcp_tool_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mcp_tool_runs
    ADD CONSTRAINT mcp_tool_runs_pkey PRIMARY KEY (id);


--
-- Name: mentor_access_events mentor_access_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_access_events
    ADD CONSTRAINT mentor_access_events_pkey PRIMARY KEY (id);


--
-- Name: mentor_access mentor_access_id_project_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_access
    ADD CONSTRAINT mentor_access_id_project_id_key UNIQUE (id, project_id);


--
-- Name: mentor_access mentor_access_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_access
    ADD CONSTRAINT mentor_access_pkey PRIMARY KEY (id);


--
-- Name: mentor_access mentor_access_relationship_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_access
    ADD CONSTRAINT mentor_access_relationship_id_key UNIQUE (relationship_id);


--
-- Name: mentor_access mentor_access_request_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_access
    ADD CONSTRAINT mentor_access_request_id_key UNIQUE (request_id);


--
-- Name: mentor_agreements mentor_agreements_access_id_proposed_by_id_client_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_agreements
    ADD CONSTRAINT mentor_agreements_access_id_proposed_by_id_client_key_key UNIQUE (access_id, proposed_by_id, client_key);


--
-- Name: mentor_agreements mentor_agreements_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_agreements
    ADD CONSTRAINT mentor_agreements_pkey PRIMARY KEY (id);


--
-- Name: mentor_candidates mentor_candidates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_candidates
    ADD CONSTRAINT mentor_candidates_pkey PRIMARY KEY (id);


--
-- Name: mentor_feedback mentor_feedback_access_id_author_id_client_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_feedback
    ADD CONSTRAINT mentor_feedback_access_id_author_id_client_key_key UNIQUE (access_id, author_id, client_key);


--
-- Name: mentor_feedback mentor_feedback_id_access_id_project_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_feedback
    ADD CONSTRAINT mentor_feedback_id_access_id_project_id_key UNIQUE (id, access_id, project_id);


--
-- Name: mentor_feedback mentor_feedback_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_feedback
    ADD CONSTRAINT mentor_feedback_pkey PRIMARY KEY (id);


--
-- Name: mentor_invitation_plans mentor_invitation_plans_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_invitation_plans
    ADD CONSTRAINT mentor_invitation_plans_pkey PRIMARY KEY (id);


--
-- Name: mentor_relationships mentor_relationships_id_project_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_relationships
    ADD CONSTRAINT mentor_relationships_id_project_unique UNIQUE (id, project_id);


--
-- Name: mentor_relationships mentor_relationships_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_relationships
    ADD CONSTRAINT mentor_relationships_pkey PRIMARY KEY (id);


--
-- Name: mentor_resource_shares mentor_resource_shares_id_access_id_project_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_resource_shares
    ADD CONSTRAINT mentor_resource_shares_id_access_id_project_id_key UNIQUE (id, access_id, project_id);


--
-- Name: mentor_resource_shares mentor_resource_shares_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_resource_shares
    ADD CONSTRAINT mentor_resource_shares_pkey PRIMARY KEY (id);


--
-- Name: mentor_suggestions mentor_suggestions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_suggestions
    ADD CONSTRAINT mentor_suggestions_pkey PRIMARY KEY (id);


--
-- Name: mentorship_application_events mentorship_application_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentorship_application_events
    ADD CONSTRAINT mentorship_application_events_pkey PRIMARY KEY (id);


--
-- Name: mentorship_application_notes mentorship_application_notes_application_id_author_id_client_ke; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentorship_application_notes
    ADD CONSTRAINT mentorship_application_notes_application_id_author_id_client_ke UNIQUE (application_id, author_id, client_key);


--
-- Name: mentorship_application_notes mentorship_application_notes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentorship_application_notes
    ADD CONSTRAINT mentorship_application_notes_pkey PRIMARY KEY (id);


--
-- Name: mentorship_applications mentorship_applications_id_project_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentorship_applications
    ADD CONSTRAINT mentorship_applications_id_project_id_key UNIQUE (id, project_id);


--
-- Name: mentorship_applications mentorship_applications_id_project_id_lecturer_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentorship_applications
    ADD CONSTRAINT mentorship_applications_id_project_id_lecturer_id_key UNIQUE (id, project_id, lecturer_id);


--
-- Name: mentorship_applications mentorship_applications_lecturer_id_submission_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentorship_applications
    ADD CONSTRAINT mentorship_applications_lecturer_id_submission_key_key UNIQUE (lecturer_id, submission_key);


--
-- Name: mentorship_applications mentorship_applications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentorship_applications
    ADD CONSTRAINT mentorship_applications_pkey PRIMARY KEY (id);


--
-- Name: mentorship_applications mentorship_applications_project_id_lecturer_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentorship_applications
    ADD CONSTRAINT mentorship_applications_project_id_lecturer_id_key UNIQUE (project_id, lecturer_id);


--
-- Name: mentorship_attachments mentorship_attachments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentorship_attachments
    ADD CONSTRAINT mentorship_attachments_pkey PRIMARY KEY (id);


--
-- Name: mentorship_drafts mentorship_drafts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentorship_drafts
    ADD CONSTRAINT mentorship_drafts_pkey PRIMARY KEY (id);


--
-- Name: mentorship_drafts mentorship_drafts_recipient_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentorship_drafts
    ADD CONSTRAINT mentorship_drafts_recipient_key UNIQUE (project_id, user_id, direction, recipient_key);


--
-- Name: mentorship_request_attachments mentorship_request_attachments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentorship_request_attachments
    ADD CONSTRAINT mentorship_request_attachments_pkey PRIMARY KEY (request_id, attachment_id);


--
-- Name: mentorship_request_messages mentorship_request_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentorship_request_messages
    ADD CONSTRAINT mentorship_request_messages_pkey PRIMARY KEY (id);


--
-- Name: mentorship_requests mentorship_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentorship_requests
    ADD CONSTRAINT mentorship_requests_pkey PRIMARY KEY (id);


--
-- Name: moderation_appeals moderation_appeals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.moderation_appeals
    ADD CONSTRAINT moderation_appeals_pkey PRIMARY KEY (id);


--
-- Name: notification_reads notification_reads_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_reads
    ADD CONSTRAINT notification_reads_pkey PRIMARY KEY (notification_id, user_id);


--
-- Name: notifications notifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (id);


--
-- Name: oauth_accounts oauth_accounts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oauth_accounts
    ADD CONSTRAINT oauth_accounts_pkey PRIMARY KEY (id);


--
-- Name: oauth_accounts oauth_accounts_provider_account_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oauth_accounts
    ADD CONSTRAINT oauth_accounts_provider_account_key UNIQUE (provider, provider_account_id);


--
-- Name: openalex_ingest_campaigns openalex_ingest_campaigns_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.openalex_ingest_campaigns
    ADD CONSTRAINT openalex_ingest_campaigns_pkey PRIMARY KEY (id);


--
-- Name: openalex_ingest_page_attempts openalex_ingest_page_attempts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.openalex_ingest_page_attempts
    ADD CONSTRAINT openalex_ingest_page_attempts_pkey PRIMARY KEY (id);


--
-- Name: openalex_ingest_partitions openalex_ingest_partitions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.openalex_ingest_partitions
    ADD CONSTRAINT openalex_ingest_partitions_pkey PRIMARY KEY (id);


--
-- Name: openalex_refresh_watermarks openalex_refresh_watermarks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.openalex_refresh_watermarks
    ADD CONSTRAINT openalex_refresh_watermarks_pkey PRIMARY KEY (id);


--
-- Name: orcid_imported_records orcid_imported_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orcid_imported_records
    ADD CONSTRAINT orcid_imported_records_pkey PRIMARY KEY (id);


--
-- Name: orcid_recovery_requests orcid_recovery_requests_destination_user_id_submission_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orcid_recovery_requests
    ADD CONSTRAINT orcid_recovery_requests_destination_user_id_submission_key_key UNIQUE (destination_user_id, submission_key);


--
-- Name: orcid_recovery_requests orcid_recovery_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orcid_recovery_requests
    ADD CONSTRAINT orcid_recovery_requests_pkey PRIMARY KEY (id);


--
-- Name: orcid_sync_states orcid_sync_states_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orcid_sync_states
    ADD CONSTRAINT orcid_sync_states_pkey PRIMARY KEY (user_id);


--
-- Name: paper_authors paper_authors_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paper_authors
    ADD CONSTRAINT paper_authors_pkey PRIMARY KEY (paper_id, "position");


--
-- Name: paper_chunks paper_chunks_document_id_position_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paper_chunks
    ADD CONSTRAINT paper_chunks_document_id_position_key UNIQUE (document_id, "position");


--
-- Name: paper_chunks paper_chunks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paper_chunks
    ADD CONSTRAINT paper_chunks_pkey PRIMARY KEY (id);


--
-- Name: paper_cohort_memberships paper_cohort_memberships_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paper_cohort_memberships
    ADD CONSTRAINT paper_cohort_memberships_pkey PRIMARY KEY (id);


--
-- Name: paper_documents paper_documents_paper_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paper_documents
    ADD CONSTRAINT paper_documents_paper_id_key UNIQUE (paper_id);


--
-- Name: paper_documents paper_documents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paper_documents
    ADD CONSTRAINT paper_documents_pkey PRIMARY KEY (id);


--
-- Name: paper_downloads paper_downloads_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paper_downloads
    ADD CONSTRAINT paper_downloads_pkey PRIMARY KEY (id);


--
-- Name: paper_format_checks paper_format_checks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paper_format_checks
    ADD CONSTRAINT paper_format_checks_pkey PRIMARY KEY (id);


--
-- Name: paper_identities paper_identities_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paper_identities
    ADD CONSTRAINT paper_identities_pkey PRIMARY KEY (id);


--
-- Name: paper_keywords paper_keywords_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paper_keywords
    ADD CONSTRAINT paper_keywords_pkey PRIMARY KEY (paper_id, "position");


--
-- Name: paper_quality_checks paper_quality_checks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paper_quality_checks
    ADD CONSTRAINT paper_quality_checks_pkey PRIMARY KEY (id);


--
-- Name: paper_reviews paper_reviews_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paper_reviews
    ADD CONSTRAINT paper_reviews_pkey PRIMARY KEY (id);


--
-- Name: paper_source_records paper_source_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paper_source_records
    ADD CONSTRAINT paper_source_records_pkey PRIMARY KEY (id);


--
-- Name: paper_tags paper_tags_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paper_tags
    ADD CONSTRAINT paper_tags_pkey PRIMARY KEY (paper_id, tag_id);


--
-- Name: paper_topics paper_topics_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paper_topics
    ADD CONSTRAINT paper_topics_pkey PRIMARY KEY (paper_id, "position");


--
-- Name: paper_translations paper_translations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paper_translations
    ADD CONSTRAINT paper_translations_pkey PRIMARY KEY (id);


--
-- Name: papers papers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.papers
    ADD CONSTRAINT papers_pkey PRIMARY KEY (id);


--
-- Name: password_reset_tokens password_reset_tokens_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.password_reset_tokens
    ADD CONSTRAINT password_reset_tokens_hash_key UNIQUE (token_hash);


--
-- Name: password_reset_tokens password_reset_tokens_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.password_reset_tokens
    ADD CONSTRAINT password_reset_tokens_pkey PRIMARY KEY (id);


--
-- Name: payment_orders payment_orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_orders
    ADD CONSTRAINT payment_orders_pkey PRIMARY KEY (id);


--
-- Name: plan_revisions plan_revisions_id_project_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plan_revisions
    ADD CONSTRAINT plan_revisions_id_project_id_key UNIQUE (id, project_id);


--
-- Name: plan_revisions plan_revisions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plan_revisions
    ADD CONSTRAINT plan_revisions_pkey PRIMARY KEY (id);


--
-- Name: plan_revisions plan_revisions_plan_id_version_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plan_revisions
    ADD CONSTRAINT plan_revisions_plan_id_version_key UNIQUE (plan_id, version);


--
-- Name: plan_shares plan_shares_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plan_shares
    ADD CONSTRAINT plan_shares_pkey PRIMARY KEY (id);


--
-- Name: platform_ai_connections platform_ai_connections_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_ai_connections
    ADD CONSTRAINT platform_ai_connections_pkey PRIMARY KEY (id);


--
-- Name: platform_api_keys platform_api_keys_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_api_keys
    ADD CONSTRAINT platform_api_keys_pkey PRIMARY KEY (id);


--
-- Name: platform_embedding_connections platform_embedding_connections_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_embedding_connections
    ADD CONSTRAINT platform_embedding_connections_pkey PRIMARY KEY (id);


--
-- Name: project_activities project_activities_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_activities
    ADD CONSTRAINT project_activities_pkey PRIMARY KEY (id);


--
-- Name: project_chat_citations project_chat_citations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_chat_citations
    ADD CONSTRAINT project_chat_citations_pkey PRIMARY KEY (message_id, paper_id);


--
-- Name: project_chat_messages project_chat_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_chat_messages
    ADD CONSTRAINT project_chat_messages_pkey PRIMARY KEY (id);


--
-- Name: project_contribution_history project_contribution_history_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_contribution_history
    ADD CONSTRAINT project_contribution_history_pkey PRIMARY KEY (id);


--
-- Name: project_contribution_proposals project_contribution_proposals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_contribution_proposals
    ADD CONSTRAINT project_contribution_proposals_pkey PRIMARY KEY (id);


--
-- Name: project_decisions project_decisions_id_project_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_decisions
    ADD CONSTRAINT project_decisions_id_project_id_key UNIQUE (id, project_id);


--
-- Name: project_decisions project_decisions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_decisions
    ADD CONSTRAINT project_decisions_pkey PRIMARY KEY (id);


--
-- Name: project_discussions project_discussions_id_project_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_discussions
    ADD CONSTRAINT project_discussions_id_project_id_key UNIQUE (id, project_id);


--
-- Name: project_discussions project_discussions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_discussions
    ADD CONSTRAINT project_discussions_pkey PRIMARY KEY (id);


--
-- Name: project_discussions project_discussions_project_id_author_id_client_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_discussions
    ADD CONSTRAINT project_discussions_project_id_author_id_client_key_key UNIQUE (project_id, author_id, client_key);


--
-- Name: project_evidence_items project_evidence_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_evidence_items
    ADD CONSTRAINT project_evidence_items_pkey PRIMARY KEY (id);


--
-- Name: project_evidence_items project_evidence_items_project_id_extracted_by_id_client_ke_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_evidence_items
    ADD CONSTRAINT project_evidence_items_project_id_extracted_by_id_client_ke_key UNIQUE (project_id, extracted_by_id, client_key);


--
-- Name: project_evidence_items project_evidence_items_project_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_evidence_items
    ADD CONSTRAINT project_evidence_items_project_id_id_key UNIQUE (project_id, id);


--
-- Name: project_feasibility_assessments project_feasibility_assessmen_project_id_target_kind_target_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_feasibility_assessments
    ADD CONSTRAINT project_feasibility_assessmen_project_id_target_kind_target_key UNIQUE (project_id, target_kind, target_id, assessor_id);


--
-- Name: project_feasibility_assessments project_feasibility_assessments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_feasibility_assessments
    ADD CONSTRAINT project_feasibility_assessments_pkey PRIMARY KEY (id);


--
-- Name: project_invitations project_invitations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_invitations
    ADD CONSTRAINT project_invitations_pkey PRIMARY KEY (id);


--
-- Name: project_limitation_sources project_limitation_sources_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_limitation_sources
    ADD CONSTRAINT project_limitation_sources_pkey PRIMARY KEY (limitation_id, evidence_item_id);


--
-- Name: project_limitations project_limitations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_limitations
    ADD CONSTRAINT project_limitations_pkey PRIMARY KEY (id);


--
-- Name: project_limitations project_limitations_project_id_created_by_id_client_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_limitations
    ADD CONSTRAINT project_limitations_project_id_created_by_id_client_key_key UNIQUE (project_id, created_by_id, client_key);


--
-- Name: project_limitations project_limitations_project_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_limitations
    ADD CONSTRAINT project_limitations_project_id_id_key UNIQUE (project_id, id);


--
-- Name: project_matrix_criteria project_matrix_criteria_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_matrix_criteria
    ADD CONSTRAINT project_matrix_criteria_pkey PRIMARY KEY (id);


--
-- Name: project_matrix_criteria project_matrix_criteria_project_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_matrix_criteria
    ADD CONSTRAINT project_matrix_criteria_project_id_id_key UNIQUE (project_id, id);


--
-- Name: project_members project_members_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_members
    ADD CONSTRAINT project_members_pkey PRIMARY KEY (id);


--
-- Name: project_membership_periods project_membership_periods_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_membership_periods
    ADD CONSTRAINT project_membership_periods_pkey PRIMARY KEY (id);


--
-- Name: project_milestones project_milestones_id_project_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_milestones
    ADD CONSTRAINT project_milestones_id_project_id_key UNIQUE (id, project_id);


--
-- Name: project_milestones project_milestones_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_milestones
    ADD CONSTRAINT project_milestones_pkey PRIMARY KEY (id);


--
-- Name: project_paper_files project_paper_files_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_paper_files
    ADD CONSTRAINT project_paper_files_pkey PRIMARY KEY (id);


--
-- Name: project_paper_files project_paper_files_project_id_paper_id_sha256_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_paper_files
    ADD CONSTRAINT project_paper_files_project_id_paper_id_sha256_key UNIQUE (project_id, paper_id, sha256);


--
-- Name: project_papers project_papers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_papers
    ADD CONSTRAINT project_papers_pkey PRIMARY KEY (id);


--
-- Name: project_screening_decisions project_screening_decisions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_screening_decisions
    ADD CONSTRAINT project_screening_decisions_pkey PRIMARY KEY (id);


--
-- Name: project_screening_decisions project_screening_decisions_project_id_paper_id_reviewer_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_screening_decisions
    ADD CONSTRAINT project_screening_decisions_project_id_paper_id_reviewer_id_key UNIQUE (project_id, paper_id, reviewer_id, phase);


--
-- Name: project_tasks project_tasks_id_project_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_tasks
    ADD CONSTRAINT project_tasks_id_project_id_key UNIQUE (id, project_id);


--
-- Name: project_tasks project_tasks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_tasks
    ADD CONSTRAINT project_tasks_pkey PRIMARY KEY (id);


--
-- Name: project_tasks project_tasks_project_id_created_by_id_client_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_tasks
    ADD CONSTRAINT project_tasks_project_id_created_by_id_client_key_key UNIQUE (project_id, created_by_id, client_key);


--
-- Name: project_team_message_reads project_team_message_reads_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_team_message_reads
    ADD CONSTRAINT project_team_message_reads_pkey PRIMARY KEY (message_id, user_id);


--
-- Name: project_team_messages project_team_messages_id_project_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_team_messages
    ADD CONSTRAINT project_team_messages_id_project_unique UNIQUE (id, project_id);


--
-- Name: project_team_messages project_team_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_team_messages
    ADD CONSTRAINT project_team_messages_pkey PRIMARY KEY (id);


--
-- Name: project_trend_snapshots project_trend_snapshots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_trend_snapshots
    ADD CONSTRAINT project_trend_snapshots_pkey PRIMARY KEY (id);


--
-- Name: project_workspace_comments project_workspace_comments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_workspace_comments
    ADD CONSTRAINT project_workspace_comments_pkey PRIMARY KEY (id);


--
-- Name: project_workspace_comments project_workspace_comments_project_id_author_id_client_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_workspace_comments
    ADD CONSTRAINT project_workspace_comments_project_id_author_id_client_key_key UNIQUE (project_id, author_id, client_key);


--
-- Name: project_workspace_revisions project_workspace_revisions_entity_kind_entity_id_version_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_workspace_revisions
    ADD CONSTRAINT project_workspace_revisions_entity_kind_entity_id_version_key UNIQUE (entity_kind, entity_id, version);


--
-- Name: project_workspace_revisions project_workspace_revisions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_workspace_revisions
    ADD CONSTRAINT project_workspace_revisions_pkey PRIMARY KEY (id);


--
-- Name: projects projects_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projects
    ADD CONSTRAINT projects_pkey PRIMARY KEY (id);


--
-- Name: quality_evaluations quality_evaluations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quality_evaluations
    ADD CONSTRAINT quality_evaluations_pkey PRIMARY KEY (id);


--
-- Name: quality_project_assessments quality_project_assessments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quality_project_assessments
    ADD CONSTRAINT quality_project_assessments_pkey PRIMARY KEY (id);


--
-- Name: rag_queries rag_queries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rag_queries
    ADD CONSTRAINT rag_queries_pkey PRIMARY KEY (id);


--
-- Name: rag_query_results rag_query_results_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rag_query_results
    ADD CONSTRAINT rag_query_results_pkey PRIMARY KEY (query_id, paper_id);


--
-- Name: recruitment_applications recruitment_applications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recruitment_applications
    ADD CONSTRAINT recruitment_applications_pkey PRIMARY KEY (id);


--
-- Name: recruitment_openings recruitment_openings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recruitment_openings
    ADD CONSTRAINT recruitment_openings_pkey PRIMARY KEY (id);


--
-- Name: refresh_tokens refresh_tokens_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refresh_tokens
    ADD CONSTRAINT refresh_tokens_pkey PRIMARY KEY (id);


--
-- Name: report_papers report_papers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.report_papers
    ADD CONSTRAINT report_papers_pkey PRIMARY KEY (report_id, paper_id, kind);


--
-- Name: reports reports_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reports
    ADD CONSTRAINT reports_pkey PRIMARY KEY (id);


--
-- Name: research_contributions research_contributions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.research_contributions
    ADD CONSTRAINT research_contributions_pkey PRIMARY KEY (id);


--
-- Name: research_evidence_events research_evidence_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.research_evidence_events
    ADD CONSTRAINT research_evidence_events_pkey PRIMARY KEY (id);


--
-- Name: research_gap_papers research_gap_papers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.research_gap_papers
    ADD CONSTRAINT research_gap_papers_pkey PRIMARY KEY (gap_id, paper_id, kind);


--
-- Name: research_gaps research_gaps_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.research_gaps
    ADD CONSTRAINT research_gaps_pkey PRIMARY KEY (id);


--
-- Name: research_integrity_cases research_integrity_cases_id_project_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.research_integrity_cases
    ADD CONSTRAINT research_integrity_cases_id_project_id_key UNIQUE (id, project_id);


--
-- Name: research_integrity_cases research_integrity_cases_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.research_integrity_cases
    ADD CONSTRAINT research_integrity_cases_pkey PRIMARY KEY (id);


--
-- Name: research_integrity_events research_integrity_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.research_integrity_events
    ADD CONSTRAINT research_integrity_events_pkey PRIMARY KEY (id);


--
-- Name: research_plans research_plans_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.research_plans
    ADD CONSTRAINT research_plans_pkey PRIMARY KEY (id);


--
-- Name: research_plans research_plans_project_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.research_plans
    ADD CONSTRAINT research_plans_project_id_key UNIQUE (project_id);


--
-- Name: research_topics research_topics_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.research_topics
    ADD CONSTRAINT research_topics_pkey PRIMARY KEY (id);


--
-- Name: review_conflicts review_conflicts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review_conflicts
    ADD CONSTRAINT review_conflicts_pkey PRIMARY KEY (id);


--
-- Name: review_criteria review_criteria_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review_criteria
    ADD CONSTRAINT review_criteria_pkey PRIMARY KEY (id);


--
-- Name: review_criterion_levels review_criterion_levels_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review_criterion_levels
    ADD CONSTRAINT review_criterion_levels_pkey PRIMARY KEY (id);


--
-- Name: review_requests review_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review_requests
    ADD CONSTRAINT review_requests_pkey PRIMARY KEY (id);


--
-- Name: review_responses review_responses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review_responses
    ADD CONSTRAINT review_responses_pkey PRIMARY KEY (id);


--
-- Name: review_revision_items review_revision_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review_revision_items
    ADD CONSTRAINT review_revision_items_pkey PRIMARY KEY (id);


--
-- Name: review_revision_responses review_revision_responses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review_revision_responses
    ADD CONSTRAINT review_revision_responses_pkey PRIMARY KEY (id);


--
-- Name: review_template_versions review_template_versions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review_template_versions
    ADD CONSTRAINT review_template_versions_pkey PRIMARY KEY (id);


--
-- Name: review_templates review_templates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review_templates
    ADD CONSTRAINT review_templates_pkey PRIMARY KEY (id);


--
-- Name: reviewer_assignments reviewer_assignments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reviewer_assignments
    ADD CONSTRAINT reviewer_assignments_pkey PRIMARY KEY (id);


--
-- Name: screening_adjudication_cases screening_adjudication_cases_final_decision_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_adjudication_cases
    ADD CONSTRAINT screening_adjudication_cases_final_decision_id_key UNIQUE (final_decision_id);


--
-- Name: screening_adjudication_cases screening_adjudication_cases_id_project_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_adjudication_cases
    ADD CONSTRAINT screening_adjudication_cases_id_project_id_key UNIQUE (id, project_id);


--
-- Name: screening_adjudication_cases screening_adjudication_cases_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_adjudication_cases
    ADD CONSTRAINT screening_adjudication_cases_pkey PRIMARY KEY (id);


--
-- Name: screening_adjudication_conflicts screening_adjudication_conflicts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_adjudication_conflicts
    ADD CONSTRAINT screening_adjudication_conflicts_pkey PRIMARY KEY (id);


--
-- Name: screening_adjudication_invitations screening_adjudication_invitations_case_id_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_adjudication_invitations
    ADD CONSTRAINT screening_adjudication_invitations_case_id_user_id_key UNIQUE (case_id, user_id);


--
-- Name: screening_adjudication_invitations screening_adjudication_invitations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_adjudication_invitations
    ADD CONSTRAINT screening_adjudication_invitations_pkey PRIMARY KEY (id);


--
-- Name: screening_adjudication_statements screening_adjudication_stateme_case_id_reviewer_id_revision_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_adjudication_statements
    ADD CONSTRAINT screening_adjudication_stateme_case_id_reviewer_id_revision_key UNIQUE (case_id, reviewer_id, revision);


--
-- Name: screening_adjudication_statements screening_adjudication_statements_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_adjudication_statements
    ADD CONSTRAINT screening_adjudication_statements_pkey PRIMARY KEY (id);


--
-- Name: screening_ai_suggestions screening_ai_suggestions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_ai_suggestions
    ADD CONSTRAINT screening_ai_suggestions_pkey PRIMARY KEY (id);


--
-- Name: screening_ai_suggestions screening_ai_suggestions_project_id_actor_id_client_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_ai_suggestions
    ADD CONSTRAINT screening_ai_suggestions_project_id_actor_id_client_key_key UNIQUE (project_id, actor_id, client_key);


--
-- Name: screening_assignments screening_assignments_id_project_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_assignments
    ADD CONSTRAINT screening_assignments_id_project_id_key UNIQUE (id, project_id);


--
-- Name: screening_assignments screening_assignments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_assignments
    ADD CONSTRAINT screening_assignments_pkey PRIMARY KEY (id);


--
-- Name: screening_assignments screening_assignments_round_id_reviewer_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_assignments
    ADD CONSTRAINT screening_assignments_round_id_reviewer_id_key UNIQUE (round_id, reviewer_id);


--
-- Name: screening_audit screening_audit_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_audit
    ADD CONSTRAINT screening_audit_pkey PRIMARY KEY (id);


--
-- Name: screening_audit screening_audit_project_id_actor_id_client_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_audit
    ADD CONSTRAINT screening_audit_project_id_actor_id_client_key_key UNIQUE (project_id, actor_id, client_key);


--
-- Name: screening_final_decisions screening_final_decisions_id_project_id_round_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_final_decisions
    ADD CONSTRAINT screening_final_decisions_id_project_id_round_id_key UNIQUE (id, project_id, round_id);


--
-- Name: screening_final_decisions screening_final_decisions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_final_decisions
    ADD CONSTRAINT screening_final_decisions_pkey PRIMARY KEY (id);


--
-- Name: screening_final_decisions screening_final_decisions_round_id_round_version_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_final_decisions
    ADD CONSTRAINT screening_final_decisions_round_id_round_version_key UNIQUE (round_id, round_version);


--
-- Name: screening_legacy_records screening_legacy_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_legacy_records
    ADD CONSTRAINT screening_legacy_records_pkey PRIMARY KEY (id);


--
-- Name: screening_legacy_records screening_legacy_records_project_id_paper_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_legacy_records
    ADD CONSTRAINT screening_legacy_records_project_id_paper_id_key UNIQUE (project_id, paper_id);


--
-- Name: screening_obligation_events screening_obligation_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_obligation_events
    ADD CONSTRAINT screening_obligation_events_pkey PRIMARY KEY (id);


--
-- Name: screening_obligations screening_obligations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_obligations
    ADD CONSTRAINT screening_obligations_pkey PRIMARY KEY (id);


--
-- Name: screening_obligations screening_obligations_round_id_assignee_id_action_type_work_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_obligations
    ADD CONSTRAINT screening_obligations_round_id_assignee_id_action_type_work_key UNIQUE (round_id, assignee_id, action_type, workflow_instance_id);


--
-- Name: screening_reviews screening_reviews_assignment_id_revision_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_reviews
    ADD CONSTRAINT screening_reviews_assignment_id_revision_key UNIQUE (assignment_id, revision);


--
-- Name: screening_reviews screening_reviews_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_reviews
    ADD CONSTRAINT screening_reviews_pkey PRIMARY KEY (id);


--
-- Name: screening_rounds screening_rounds_id_project_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_rounds
    ADD CONSTRAINT screening_rounds_id_project_id_key UNIQUE (id, project_id);


--
-- Name: screening_rounds screening_rounds_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_rounds
    ADD CONSTRAINT screening_rounds_pkey PRIMARY KEY (id);


--
-- Name: screening_rounds screening_rounds_project_id_paper_id_number_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_rounds
    ADD CONSTRAINT screening_rounds_project_id_paper_id_number_key UNIQUE (project_id, paper_id, number);


--
-- Name: screening_settings screening_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_settings
    ADD CONSTRAINT screening_settings_pkey PRIMARY KEY (project_id);


--
-- Name: search_logs search_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.search_logs
    ADD CONSTRAINT search_logs_pkey PRIMARY KEY (id);


--
-- Name: section_revisions section_revisions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.section_revisions
    ADD CONSTRAINT section_revisions_pkey PRIMARY KEY (id);


--
-- Name: submission_authors submission_authors_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.submission_authors
    ADD CONSTRAINT submission_authors_pkey PRIMARY KEY (submission_id, user_id);


--
-- Name: submission_declared_conflicts submission_declared_conflicts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.submission_declared_conflicts
    ADD CONSTRAINT submission_declared_conflicts_pkey PRIMARY KEY (submission_id, user_id);


--
-- Name: submission_revisions submission_revisions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.submission_revisions
    ADD CONSTRAINT submission_revisions_pkey PRIMARY KEY (id);


--
-- Name: submissions submissions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.submissions
    ADD CONSTRAINT submissions_pkey PRIMARY KEY (id);


--
-- Name: tag_rules tag_rules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tag_rules
    ADD CONSTRAINT tag_rules_pkey PRIMARY KEY (id);


--
-- Name: tag_suggestions tag_suggestions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tag_suggestions
    ADD CONSTRAINT tag_suggestions_pkey PRIMARY KEY (id);


--
-- Name: tags tags_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tags
    ADD CONSTRAINT tags_pkey PRIMARY KEY (id);


--
-- Name: topic_backfill_runs topic_backfill_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.topic_backfill_runs
    ADD CONSTRAINT topic_backfill_runs_pkey PRIMARY KEY (id);


--
-- Name: topic_watches topic_watches_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.topic_watches
    ADD CONSTRAINT topic_watches_pkey PRIMARY KEY (id);


--
-- Name: trend_explanations trend_explanations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.trend_explanations
    ADD CONSTRAINT trend_explanations_pkey PRIMARY KEY (id);


--
-- Name: trend_topic_follows trend_topic_follows_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.trend_topic_follows
    ADD CONSTRAINT trend_topic_follows_pkey PRIMARY KEY (id);


--
-- Name: institution_domains trusted_institution_domains_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.institution_domains
    ADD CONSTRAINT trusted_institution_domains_pkey PRIMARY KEY (id);


--
-- Name: institutions trusted_institutions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.institutions
    ADD CONSTRAINT trusted_institutions_pkey PRIMARY KEY (id);


--
-- Name: user_ai_connections user_ai_connections_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_ai_connections
    ADD CONSTRAINT user_ai_connections_pkey PRIMARY KEY (id);


--
-- Name: user_ai_preferences user_ai_preferences_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_ai_preferences
    ADD CONSTRAINT user_ai_preferences_pkey PRIMARY KEY (user_id);


--
-- Name: user_capabilities user_capabilities_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_capabilities
    ADD CONSTRAINT user_capabilities_pkey PRIMARY KEY (id);


--
-- Name: user_capabilities user_capabilities_user_capability_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_capabilities
    ADD CONSTRAINT user_capabilities_user_capability_key UNIQUE (user_id, capability);


--
-- Name: user_display_name_changes user_display_name_changes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_display_name_changes
    ADD CONSTRAINT user_display_name_changes_pkey PRIMARY KEY (id);


--
-- Name: user_emails user_emails_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_emails
    ADD CONSTRAINT user_emails_pkey PRIMARY KEY (id);


--
-- Name: user_ratings user_ratings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_ratings
    ADD CONSTRAINT user_ratings_pkey PRIMARY KEY (id);


--
-- Name: user_topic_follows user_topic_follows_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_topic_follows
    ADD CONSTRAINT user_topic_follows_pkey PRIMARY KEY (user_id, topic_key);


--
-- Name: user_topic_mutes user_topic_mutes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_topic_mutes
    ADD CONSTRAINT user_topic_mutes_pkey PRIMARY KEY (user_id, topic_key);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: verification_evidence_deletions verification_evidence_deletions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.verification_evidence_deletions
    ADD CONSTRAINT verification_evidence_deletions_pkey PRIMARY KEY (storage_key);


--
-- Name: verification_evidence verification_evidence_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.verification_evidence
    ADD CONSTRAINT verification_evidence_pkey PRIMARY KEY (id);


--
-- Name: verification_evidence_sources verification_evidence_sources_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.verification_evidence_sources
    ADD CONSTRAINT verification_evidence_sources_pkey PRIMARY KEY (id);


--
-- Name: verification_evidence_sources verification_evidence_sources_request_id_slot_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.verification_evidence_sources
    ADD CONSTRAINT verification_evidence_sources_request_id_slot_key UNIQUE (request_id, slot);


--
-- Name: verification_evidence_uploads verification_evidence_uploads_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.verification_evidence_uploads
    ADD CONSTRAINT verification_evidence_uploads_pkey PRIMARY KEY (id);


--
-- Name: verification_evidence_uploads verification_evidence_uploads_storage_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.verification_evidence_uploads
    ADD CONSTRAINT verification_evidence_uploads_storage_key_key UNIQUE (storage_key);


--
-- Name: workspace_comments workspace_comments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workspace_comments
    ADD CONSTRAINT workspace_comments_pkey PRIMARY KEY (id);


--
-- Name: workspace_sections workspace_sections_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workspace_sections
    ADD CONSTRAINT workspace_sections_pkey PRIMARY KEY (id);


--
-- Name: academic_email_verification_challenges_expires_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX academic_email_verification_challenges_expires_at_idx ON public.academic_email_verification_challenges USING btree (expires_at);


--
-- Name: academic_email_verification_challenges_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX academic_email_verification_challenges_legacy_mongo_id_key ON public.academic_email_verification_challenges USING btree (legacy_mongo_id);


--
-- Name: academic_email_verification_challenges_user_id_email_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX academic_email_verification_challenges_user_id_email_key ON public.academic_email_verification_challenges USING btree (user_id, email);


--
-- Name: academic_external_identities_profile_id_provider_external_i_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX academic_external_identities_profile_id_provider_external_i_key ON public.academic_external_identities USING btree (profile_id, provider, external_id);


--
-- Name: academic_external_identities_provider_external_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX academic_external_identities_provider_external_id_idx ON public.academic_external_identities USING btree (provider, external_id);


--
-- Name: academic_featured_works_profile_id_position_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX academic_featured_works_profile_id_position_idx ON public.academic_featured_works USING btree (profile_id, "position");


--
-- Name: academic_identity_links_one_orcid_per_user; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX academic_identity_links_one_orcid_per_user ON public.academic_identity_links USING btree (user_id) WHERE ((provider)::text = 'ORCID'::text);


--
-- Name: academic_identity_links_user_provider_identifier_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX academic_identity_links_user_provider_identifier_key ON public.academic_identity_links USING btree (user_id, provider, identifier);


--
-- Name: academic_identity_links_user_provider_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX academic_identity_links_user_provider_idx ON public.academic_identity_links USING btree (user_id, provider);


--
-- Name: academic_identity_links_user_provider_value_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX academic_identity_links_user_provider_value_key ON public.academic_identity_links USING btree (user_id, provider, COALESCE(identifier, (profile_url)::character varying, ''::character varying));


--
-- Name: academic_identity_links_verified_orcid_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX academic_identity_links_verified_orcid_unique ON public.academic_identity_links USING btree (identifier) WHERE (((provider)::text = 'ORCID'::text) AND ((verification_status)::text = 'PROVIDER_CONNECTED'::text));


--
-- Name: academic_identity_links_visibility_provider_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX academic_identity_links_visibility_provider_idx ON public.academic_identity_links USING btree (visibility, provider);


--
-- Name: academic_profile_appeals_status_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX academic_profile_appeals_status_created_at_idx ON public.academic_profile_appeals USING btree (status, created_at);


--
-- Name: academic_profile_handles_handle_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX academic_profile_handles_handle_key ON public.academic_profile_handles USING btree (handle);


--
-- Name: academic_profile_handles_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX academic_profile_handles_legacy_mongo_id_key ON public.academic_profile_handles USING btree (legacy_mongo_id);


--
-- Name: academic_profile_handles_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX academic_profile_handles_user_id_idx ON public.academic_profile_handles USING btree (user_id);


--
-- Name: academic_profile_report_events_report_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX academic_profile_report_events_report_id_created_at_idx ON public.academic_profile_report_events USING btree (report_id, created_at);


--
-- Name: academic_profile_reports_open_duplicate; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX academic_profile_reports_open_duplicate ON public.academic_profile_reports USING btree (reporter_id, target_user_id, category, claim_scope, COALESCE(claim_record_id, '00000000-0000-0000-0000-000000000000'::uuid)) WHERE ((status)::text = ANY ((ARRAY['SUBMITTED'::character varying, 'UNDER_REVIEW'::character varying, 'AWAITING_CLARIFICATION'::character varying])::text[]));


--
-- Name: academic_profile_reports_reporter_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX academic_profile_reports_reporter_id_created_at_idx ON public.academic_profile_reports USING btree (reporter_id, created_at);


--
-- Name: academic_profile_reports_status_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX academic_profile_reports_status_created_at_idx ON public.academic_profile_reports USING btree (status, created_at);


--
-- Name: academic_profile_reports_target_user_id_category_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX academic_profile_reports_target_user_id_category_status_idx ON public.academic_profile_reports USING btree (target_user_id, category, status);


--
-- Name: academic_profiles_academic_role_verification_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX academic_profiles_academic_role_verification_idx ON public.academic_profiles USING btree (academic_role, role_verification_status);


--
-- Name: academic_profiles_affiliation_ror_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX academic_profiles_affiliation_ror_id_idx ON public.academic_profiles USING btree (affiliation_ror_id);


--
-- Name: academic_profiles_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX academic_profiles_legacy_mongo_id_key ON public.academic_profiles USING btree (legacy_mongo_id);


--
-- Name: academic_profiles_position_category_position_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX academic_profiles_position_category_position_status_idx ON public.academic_profiles USING btree (position_category, position_status);


--
-- Name: academic_profiles_primary_position_position_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX academic_profiles_primary_position_position_status_idx ON public.academic_profiles USING btree (primary_position, position_status);


--
-- Name: academic_profiles_profile_visibility_verification_status_up_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX academic_profiles_profile_visibility_verification_status_up_idx ON public.academic_profiles USING btree (profile_visibility, verification_status, updated_at);


--
-- Name: academic_profiles_public_handle_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX academic_profiles_public_handle_key ON public.academic_profiles USING btree (public_handle);


--
-- Name: academic_profiles_research_classification_gin; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX academic_profiles_research_classification_gin ON public.academic_profiles USING gin (research_classification);


--
-- Name: academic_profiles_user_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX academic_profiles_user_id_key ON public.academic_profiles USING btree (user_id);


--
-- Name: academic_profiles_verification_status_verification_requeste_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX academic_profiles_verification_status_verification_requeste_idx ON public.academic_profiles USING btree (verification_status, verification_requested_at);


--
-- Name: academic_programs_campus_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX academic_programs_campus_id_idx ON public.academic_programs USING btree (campus_id);


--
-- Name: academic_verification_evidence_profile_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX academic_verification_evidence_profile_id_created_at_idx ON public.academic_verification_evidence USING btree (profile_id, created_at);


--
-- Name: affiliations_campus_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX affiliations_campus_id_idx ON public.affiliations USING btree (campus_id);


--
-- Name: affiliations_institution_current_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX affiliations_institution_current_status_idx ON public.affiliations USING btree (institution_id, is_current, verification_status);


--
-- Name: affiliations_one_primary_per_user; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX affiliations_one_primary_per_user ON public.affiliations USING btree (user_id) WHERE (is_primary = true);


--
-- Name: affiliations_user_current_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX affiliations_user_current_status_idx ON public.affiliations USING btree (user_id, is_current, verification_status);


--
-- Name: agent_actions_conversation_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX agent_actions_conversation_id_idx ON public.agent_actions USING btree (conversation_id);


--
-- Name: agent_actions_user_id_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX agent_actions_user_id_status_idx ON public.agent_actions USING btree (user_id, status);


--
-- Name: agent_ai_connections_single_active_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX agent_ai_connections_single_active_idx ON public.agent_ai_connections USING btree (is_active) WHERE is_active;


--
-- Name: agent_conversations_user_id_last_message_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX agent_conversations_user_id_last_message_at_idx ON public.agent_conversations USING btree (user_id, last_message_at);


--
-- Name: agent_memories_user_id_content_hash_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX agent_memories_user_id_content_hash_key ON public.agent_memories USING btree (user_id, content_hash);


--
-- Name: agent_memories_user_id_importance_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX agent_memories_user_id_importance_idx ON public.agent_memories USING btree (user_id, importance);


--
-- Name: agent_messages_conversation_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX agent_messages_conversation_id_created_at_idx ON public.agent_messages USING btree (conversation_id, created_at);


--
-- Name: agent_messages_conversation_id_role_client_key_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX agent_messages_conversation_id_role_client_key_key ON public.agent_messages USING btree (conversation_id, role, client_key);


--
-- Name: agent_rules_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX agent_rules_user_id_idx ON public.agent_rules USING btree (user_id);


--
-- Name: ai_pre_reviews_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ai_pre_reviews_legacy_mongo_id_key ON public.ai_pre_reviews USING btree (legacy_mongo_id);


--
-- Name: ai_pre_reviews_submission_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ai_pre_reviews_submission_id_created_at_idx ON public.ai_pre_reviews USING btree (submission_id, created_at);


--
-- Name: ai_pre_reviews_submission_id_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ai_pre_reviews_submission_id_status_idx ON public.ai_pre_reviews USING btree (submission_id, status);


--
-- Name: ai_runs_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ai_runs_legacy_mongo_id_key ON public.ai_runs USING btree (legacy_mongo_id);


--
-- Name: ai_runs_owner_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ai_runs_owner_id_created_at_idx ON public.ai_runs USING btree (owner_id, created_at);


--
-- Name: ai_runs_project_id_status_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ai_runs_project_id_status_created_at_idx ON public.ai_runs USING btree (project_id, status, created_at);


--
-- Name: allocation_one_current_final; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX allocation_one_current_final ON public.allocation_revisions USING btree (period_id) WHERE ((status)::text = 'FINALIZED'::text);


--
-- Name: allocation_one_open_revision; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX allocation_one_open_revision ON public.allocation_revisions USING btree (period_id) WHERE ((status)::text = ANY ((ARRAY['DRAFT'::character varying, 'AWAITING_APPROVAL'::character varying])::text[]));


--
-- Name: allocation_periods_project_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX allocation_periods_project_id_created_at_idx ON public.allocation_periods USING btree (project_id, created_at);


--
-- Name: allocation_revisions_project_id_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX allocation_revisions_project_id_status_idx ON public.allocation_revisions USING btree (project_id, status);


--
-- Name: api_providers_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX api_providers_legacy_mongo_id_key ON public.api_providers USING btree (legacy_mongo_id);


--
-- Name: api_providers_provider_name_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX api_providers_provider_name_key ON public.api_providers USING btree (provider_name);


--
-- Name: api_sync_configs_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX api_sync_configs_legacy_mongo_id_key ON public.api_sync_configs USING btree (legacy_mongo_id);


--
-- Name: api_sync_configs_provider_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX api_sync_configs_provider_id_idx ON public.api_sync_configs USING btree (provider_id);


--
-- Name: api_sync_runs_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX api_sync_runs_legacy_mongo_id_key ON public.api_sync_runs USING btree (legacy_mongo_id);


--
-- Name: api_sync_runs_run_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX api_sync_runs_run_status_idx ON public.api_sync_runs USING btree (run_status);


--
-- Name: api_sync_runs_started_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX api_sync_runs_started_at_idx ON public.api_sync_runs USING btree (started_at);


--
-- Name: audit_logs_action_name_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX audit_logs_action_name_created_at_idx ON public.audit_logs USING btree (action_name, created_at);


--
-- Name: audit_logs_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX audit_logs_created_at_idx ON public.audit_logs USING btree (created_at);


--
-- Name: audit_logs_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX audit_logs_legacy_mongo_id_key ON public.audit_logs USING btree (legacy_mongo_id);


--
-- Name: audit_logs_user_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX audit_logs_user_id_created_at_idx ON public.audit_logs USING btree (user_id, created_at);


--
-- Name: author_affiliations_author_id_position_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX author_affiliations_author_id_position_idx ON public.author_affiliations USING btree (author_id, "position");


--
-- Name: authors_display_name_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX authors_display_name_idx ON public.authors USING btree (display_name);


--
-- Name: authors_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX authors_legacy_mongo_id_key ON public.authors USING btree (legacy_mongo_id);


--
-- Name: authors_openalex_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX authors_openalex_id_key ON public.authors USING btree (openalex_id);


--
-- Name: authors_orcid_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX authors_orcid_idx ON public.authors USING btree (orcid);


--
-- Name: bookmarks_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX bookmarks_legacy_mongo_id_key ON public.bookmarks USING btree (legacy_mongo_id);


--
-- Name: bookmarks_user_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX bookmarks_user_id_created_at_idx ON public.bookmarks USING btree (user_id, created_at);


--
-- Name: bookmarks_user_paper_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX bookmarks_user_paper_unique ON public.bookmarks USING btree (user_id, paper_id) WHERE (paper_id IS NOT NULL);


--
-- Name: bookmarks_user_report_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX bookmarks_user_report_unique ON public.bookmarks USING btree (user_id, report_id) WHERE (report_id IS NOT NULL);


--
-- Name: calibration_questions_calibration_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX calibration_questions_calibration_id_idx ON public.calibration_questions USING btree (calibration_id);


--
-- Name: campuses_institution_active_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX campuses_institution_active_idx ON public.campuses USING btree (institution_id, is_active);


--
-- Name: closure_calibrations_domain_judge_kind_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX closure_calibrations_domain_judge_kind_idx ON public.closure_calibrations USING btree (domain, judge_kind);


--
-- Name: communities_active_name_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX communities_active_name_key ON public.communities USING btree (regexp_replace(lower(public.immutable_unaccent(btrim((name)::text))), '\s+'::text, ' '::text, 'g'::text)) WHERE ((status)::text = ANY ((ARRAY['ACTIVE'::character varying, 'PENDING_APPROVAL'::character varying])::text[]));


--
-- Name: communities_forum_category_order_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX communities_forum_category_order_idx ON public.communities USING btree (is_forum_category, status, sort_order);


--
-- Name: communities_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX communities_legacy_mongo_id_key ON public.communities USING btree (legacy_mongo_id);


--
-- Name: communities_owner_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX communities_owner_id_idx ON public.communities USING btree (owner_id);


--
-- Name: communities_reviewed_by_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX communities_reviewed_by_id_idx ON public.communities USING btree (reviewed_by_id);


--
-- Name: communities_search_document_gin; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX communities_search_document_gin ON public.communities USING gin (search_document);


--
-- Name: communities_slug_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX communities_slug_key ON public.communities USING btree (slug);


--
-- Name: communities_status_visibility_updated_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX communities_status_visibility_updated_at_idx ON public.communities USING btree (status, visibility, updated_at);


--
-- Name: community_memberships_community_id_status_role_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX community_memberships_community_id_status_role_idx ON public.community_memberships USING btree (community_id, status, role);


--
-- Name: community_memberships_community_id_user_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX community_memberships_community_id_user_id_key ON public.community_memberships USING btree (community_id, user_id);


--
-- Name: community_memberships_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX community_memberships_legacy_mongo_id_key ON public.community_memberships USING btree (legacy_mongo_id);


--
-- Name: community_memberships_one_owner_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX community_memberships_one_owner_idx ON public.community_memberships USING btree (community_id) WHERE ((role)::text = 'owner'::text);


--
-- Name: community_memberships_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX community_memberships_user_id_idx ON public.community_memberships USING btree (user_id);


--
-- Name: community_post_runs_schedule_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX community_post_runs_schedule_id_created_at_idx ON public.community_post_runs USING btree (schedule_id, created_at);


--
-- Name: community_post_schedules_enabled_next_run_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX community_post_schedules_enabled_next_run_at_idx ON public.community_post_schedules USING btree (enabled, next_run_at);


--
-- Name: conferences_slug_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX conferences_slug_key ON public.conferences USING btree (slug);


--
-- Name: conferences_source_external_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX conferences_source_external_id_key ON public.conferences USING btree (source, external_id);


--
-- Name: conferences_status_submission_deadline_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX conferences_status_submission_deadline_idx ON public.conferences USING btree (status, submission_deadline);


--
-- Name: contribution_evaluation_decisions_project_id_evaluation_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX contribution_evaluation_decisions_project_id_evaluation_id_idx ON public.contribution_evaluation_decisions USING btree (project_id, evaluation_id);


--
-- Name: contribution_evaluation_runs_status_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX contribution_evaluation_runs_status_created_at_idx ON public.contribution_evaluation_runs USING btree (status, created_at);


--
-- Name: contribution_evaluation_snapshots_project_id_period_id_created_; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX contribution_evaluation_snapshots_project_id_period_id_created_ ON public.contribution_evaluation_snapshots USING btree (project_id, period_id, created_at);


--
-- Name: contribution_milestone_scope_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX contribution_milestone_scope_idx ON public.project_contribution_proposals USING btree (project_id, milestone_id);


--
-- Name: contribution_outcome_evaluations_project_id_outcome_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX contribution_outcome_evaluations_project_id_outcome_id_idx ON public.contribution_outcome_evaluations USING btree (project_id, outcome_id);


--
-- Name: contribution_outcome_sources_project_id_outcome_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX contribution_outcome_sources_project_id_outcome_id_idx ON public.contribution_outcome_sources USING btree (project_id, outcome_id);


--
-- Name: copyright_claims_email_verification_token_hash_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX copyright_claims_email_verification_token_hash_key ON public.copyright_claims USING btree (email_verification_token_hash) WHERE (email_verification_token_hash IS NOT NULL);


--
-- Name: copyright_claims_source_report_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX copyright_claims_source_report_id_idx ON public.copyright_claims USING btree (source_report_id);


--
-- Name: copyright_claims_status_submitted_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX copyright_claims_status_submitted_at_idx ON public.copyright_claims USING btree (status, submitted_at);


--
-- Name: copyright_claims_target_type_target_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX copyright_claims_target_type_target_id_idx ON public.copyright_claims USING btree (target_type, target_id);


--
-- Name: corpus_papers_corpus_id_paper_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX corpus_papers_corpus_id_paper_id_key ON public.corpus_papers USING btree (corpus_id, paper_id);


--
-- Name: corpus_papers_included_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX corpus_papers_included_idx ON public.corpus_papers USING btree (included);


--
-- Name: corpus_papers_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX corpus_papers_legacy_mongo_id_key ON public.corpus_papers USING btree (legacy_mongo_id);


--
-- Name: corpus_papers_paper_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX corpus_papers_paper_id_idx ON public.corpus_papers USING btree (paper_id);


--
-- Name: corpus_validation_active_key_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX corpus_validation_active_key_unique ON public.corpus_validation_runs USING btree (active_key) WHERE (active_key IS NOT NULL);


--
-- Name: corpus_validation_runs_campaign_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX corpus_validation_runs_campaign_id_created_at_idx ON public.corpus_validation_runs USING btree (campaign_id, created_at);


--
-- Name: corpus_validation_runs_idempotency_key_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX corpus_validation_runs_idempotency_key_key ON public.corpus_validation_runs USING btree (idempotency_key);


--
-- Name: corpus_validation_runs_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX corpus_validation_runs_legacy_mongo_id_key ON public.corpus_validation_runs USING btree (legacy_mongo_id);


--
-- Name: corpus_validation_runs_state_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX corpus_validation_runs_state_created_at_idx ON public.corpus_validation_runs USING btree (state, created_at);


--
-- Name: coverage_checks_normalized_topic_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX coverage_checks_normalized_topic_created_at_idx ON public.coverage_checks USING btree (normalized_topic, created_at);


--
-- Name: coverage_checks_project_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX coverage_checks_project_id_idx ON public.coverage_checks USING btree (project_id);


--
-- Name: credit_transactions_idempotency_key_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX credit_transactions_idempotency_key_key ON public.credit_transactions USING btree (idempotency_key);


--
-- Name: credit_transactions_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX credit_transactions_legacy_mongo_id_key ON public.credit_transactions USING btree (legacy_mongo_id);


--
-- Name: credit_transactions_target_kind_target_uuid_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX credit_transactions_target_kind_target_uuid_idx ON public.credit_transactions USING btree (target_kind, target_uuid);


--
-- Name: credit_transactions_user_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX credit_transactions_user_id_created_at_idx ON public.credit_transactions USING btree (user_id, created_at);


--
-- Name: data_migration_checkpoints_run_collection_phase_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX data_migration_checkpoints_run_collection_phase_key ON public.data_migration_checkpoints USING btree (run_id, source_collection, phase);


--
-- Name: data_migration_checkpoints_run_complete_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX data_migration_checkpoints_run_complete_idx ON public.data_migration_checkpoints USING btree (run_id, is_complete);


--
-- Name: data_migration_failures_run_resolved_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX data_migration_failures_run_resolved_idx ON public.data_migration_failures USING btree (run_id, resolved_at);


--
-- Name: data_migration_failures_run_source_phase_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX data_migration_failures_run_source_phase_key ON public.data_migration_failures USING btree (run_id, source_collection, source_id, phase);


--
-- Name: data_migration_id_maps_source_target_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX data_migration_id_maps_source_target_key ON public.data_migration_id_maps USING btree (source_collection, source_id, target_table);


--
-- Name: data_migration_id_maps_target_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX data_migration_id_maps_target_idx ON public.data_migration_id_maps USING btree (target_table, target_id);


--
-- Name: data_migration_runs_migration_key_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX data_migration_runs_migration_key_key ON public.data_migration_runs USING btree (migration_key);


--
-- Name: data_migration_runs_status_started_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX data_migration_runs_status_started_at_idx ON public.data_migration_runs USING btree (status, started_at);


--
-- Name: device_tokens_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX device_tokens_legacy_mongo_id_key ON public.device_tokens USING btree (legacy_mongo_id);


--
-- Name: device_tokens_token_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX device_tokens_token_key ON public.device_tokens USING btree (token);


--
-- Name: device_tokens_user_id_disabled_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX device_tokens_user_id_disabled_at_idx ON public.device_tokens USING btree (user_id, disabled_at);


--
-- Name: draft_workspace_members_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX draft_workspace_members_user_id_idx ON public.draft_workspace_members USING btree (user_id);


--
-- Name: draft_workspaces_active_latex_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX draft_workspaces_active_latex_idx ON public.draft_workspaces USING btree (project_id, updated_at DESC, id) WHERE (((writing_mode)::text = 'LATEX'::text) AND (deleted_at IS NULL));


--
-- Name: draft_workspaces_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX draft_workspaces_legacy_mongo_id_key ON public.draft_workspaces USING btree (legacy_mongo_id);


--
-- Name: draft_workspaces_legacy_project_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX draft_workspaces_legacy_project_key ON public.draft_workspaces USING btree (project_id) WHERE ((writing_mode)::text = 'LEGACY'::text);


--
-- Name: draft_workspaces_project_id_created_by_id_client_key_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX draft_workspaces_project_id_created_by_id_client_key_key ON public.draft_workspaces USING btree (project_id, created_by_id, client_key);


--
-- Name: draft_workspaces_project_id_writing_mode_updated_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX draft_workspaces_project_id_writing_mode_updated_at_idx ON public.draft_workspaces USING btree (project_id, writing_mode, updated_at);


--
-- Name: email_verification_tokens_email_purpose_state_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX email_verification_tokens_email_purpose_state_idx ON public.email_verification_tokens USING btree (user_email_id, purpose, consumed_at, invalidated_at);


--
-- Name: email_verification_tokens_one_active_per_email_purpose_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX email_verification_tokens_one_active_per_email_purpose_idx ON public.email_verification_tokens USING btree (user_email_id, purpose) WHERE ((user_email_id IS NOT NULL) AND (consumed_at IS NULL) AND (invalidated_at IS NULL));


--
-- Name: email_verification_tokens_user_email_expiry_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX email_verification_tokens_user_email_expiry_idx ON public.email_verification_tokens USING btree (user_email_id, expires_at);


--
-- Name: email_verification_tokens_user_expiry_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX email_verification_tokens_user_expiry_idx ON public.email_verification_tokens USING btree (user_id, expires_at);


--
-- Name: external_review_invitations_invited_user_id_status_expires_at_i; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX external_review_invitations_invited_user_id_status_expires_at_i ON public.external_review_invitations USING btree (invited_user_id, status, expires_at);


--
-- Name: external_review_invitations_pending_email_submission_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX external_review_invitations_pending_email_submission_key ON public.external_review_invitations USING btree (submission_id, lower((reviewer_email)::text)) WHERE ((status)::text = 'PENDING'::text);


--
-- Name: external_review_invitations_requester_id_status_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX external_review_invitations_requester_id_status_created_at_idx ON public.external_review_invitations USING btree (requester_id, status, created_at);


--
-- Name: external_review_invitations_reviewer_email_status_expires_at_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX external_review_invitations_reviewer_email_status_expires_at_id ON public.external_review_invitations USING btree (reviewer_email, status, expires_at);


--
-- Name: external_review_invitations_submission_id_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX external_review_invitations_submission_id_status_idx ON public.external_review_invitations USING btree (submission_id, status);


--
-- Name: external_review_invitations_token_hash_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX external_review_invitations_token_hash_key ON public.external_review_invitations USING btree (token_hash);


--
-- Name: forum_comment_revisions_comment_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_comment_revisions_comment_id_created_at_idx ON public.forum_comment_revisions USING btree (comment_id, created_at);


--
-- Name: forum_comment_revisions_comment_id_revision_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX forum_comment_revisions_comment_id_revision_key ON public.forum_comment_revisions USING btree (comment_id, revision);


--
-- Name: forum_comment_revisions_edited_by_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_comment_revisions_edited_by_id_created_at_idx ON public.forum_comment_revisions USING btree (edited_by_id, created_at);


--
-- Name: forum_comments_author_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_comments_author_id_idx ON public.forum_comments USING btree (author_id);


--
-- Name: forum_comments_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX forum_comments_legacy_mongo_id_key ON public.forum_comments USING btree (legacy_mongo_id);


--
-- Name: forum_comments_post_id_post_number_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX forum_comments_post_id_post_number_key ON public.forum_comments USING btree (post_id, post_number);


--
-- Name: forum_comments_post_id_status_author_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_comments_post_id_status_author_id_created_at_idx ON public.forum_comments USING btree (post_id, status, author_id, created_at);


--
-- Name: forum_comments_post_id_status_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_comments_post_id_status_created_at_idx ON public.forum_comments USING btree (post_id, status, created_at);


--
-- Name: forum_content_reports_active_reporter_target_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX forum_content_reports_active_reporter_target_key ON public.forum_content_reports USING btree (reporter_id, target_type, target_id) WHERE ((target_id IS NOT NULL) AND ((status)::text = ANY ((ARRAY['open'::character varying, 'claimed'::character varying, 'under_review'::character varying, 'escalated'::character varying])::text[])));


--
-- Name: forum_content_reports_assigned_to_id_status_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_content_reports_assigned_to_id_status_created_at_idx ON public.forum_content_reports USING btree (assigned_to_id, status, created_at);


--
-- Name: forum_content_reports_community_id_status_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_content_reports_community_id_status_created_at_idx ON public.forum_content_reports USING btree (community_id, status, created_at);


--
-- Name: forum_content_reports_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX forum_content_reports_legacy_mongo_id_key ON public.forum_content_reports USING btree (legacy_mongo_id);


--
-- Name: forum_content_reports_open_comment_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX forum_content_reports_open_comment_unique ON public.forum_content_reports USING btree (reporter_id, comment_id) WHERE ((comment_id IS NOT NULL) AND ((status)::text = 'open'::text));


--
-- Name: forum_content_reports_open_post_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX forum_content_reports_open_post_unique ON public.forum_content_reports USING btree (reporter_id, post_id) WHERE ((post_id IS NOT NULL) AND ((status)::text = 'open'::text));


--
-- Name: forum_content_reports_reporter_id_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_content_reports_reporter_id_status_idx ON public.forum_content_reports USING btree (reporter_id, status);


--
-- Name: forum_content_reports_research_community_id_status_created_at_i; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_content_reports_research_community_id_status_created_at_i ON public.forum_content_reports USING btree (research_community_id, status, created_at);


--
-- Name: forum_content_reports_target_type_target_id_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_content_reports_target_type_target_id_status_idx ON public.forum_content_reports USING btree (target_type, target_id, status);


--
-- Name: forum_moderation_actions_comment_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_moderation_actions_comment_id_created_at_idx ON public.forum_moderation_actions USING btree (comment_id, created_at);


--
-- Name: forum_moderation_actions_community_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_moderation_actions_community_id_created_at_idx ON public.forum_moderation_actions USING btree (community_id, created_at);


--
-- Name: forum_moderation_actions_post_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_moderation_actions_post_id_created_at_idx ON public.forum_moderation_actions USING btree (post_id, created_at);


--
-- Name: forum_post_gaps_gap_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_post_gaps_gap_id_idx ON public.forum_post_gaps USING btree (gap_id);


--
-- Name: forum_post_papers_paper_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_post_papers_paper_id_idx ON public.forum_post_papers USING btree (paper_id);


--
-- Name: forum_post_projects_project_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_post_projects_project_id_idx ON public.forum_post_projects USING btree (project_id);


--
-- Name: forum_post_revisions_edited_by_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_post_revisions_edited_by_id_created_at_idx ON public.forum_post_revisions USING btree (edited_by_id, created_at);


--
-- Name: forum_post_revisions_post_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_post_revisions_post_id_created_at_idx ON public.forum_post_revisions USING btree (post_id, created_at);


--
-- Name: forum_post_revisions_post_id_revision_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX forum_post_revisions_post_id_revision_key ON public.forum_post_revisions USING btree (post_id, revision);


--
-- Name: forum_post_tags_tag_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_post_tags_tag_id_idx ON public.forum_post_tags USING btree (tag_id);


--
-- Name: forum_post_views_post_id_viewed_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_post_views_post_id_viewed_at_idx ON public.forum_post_views USING btree (post_id, viewed_at);


--
-- Name: forum_post_views_post_id_viewer_key_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX forum_post_views_post_id_viewer_key_key ON public.forum_post_views USING btree (post_id, viewer_key);


--
-- Name: forum_post_views_viewer_key_viewed_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_post_views_viewer_key_viewed_at_idx ON public.forum_post_views USING btree (viewer_key, viewed_at);


--
-- Name: forum_posts_author_id_body_hash_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_posts_author_id_body_hash_created_at_idx ON public.forum_posts USING btree (author_id, body_hash, created_at);


--
-- Name: forum_posts_community_id_status_is_pinned_updated_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_posts_community_id_status_is_pinned_updated_at_idx ON public.forum_posts USING btree (community_id, status, is_pinned, updated_at);


--
-- Name: forum_posts_derived_topic_keys_gin; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_posts_derived_topic_keys_gin ON public.forum_posts USING gin (derived_topic_keys);


--
-- Name: forum_posts_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX forum_posts_legacy_mongo_id_key ON public.forum_posts USING btree (legacy_mongo_id);


--
-- Name: forum_posts_public_slug_aliases_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_posts_public_slug_aliases_idx ON public.forum_posts USING gin (public_slug_aliases);


--
-- Name: forum_posts_public_slug_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX forum_posts_public_slug_key ON public.forum_posts USING btree (public_slug);


--
-- Name: forum_posts_research_community_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_posts_research_community_idx ON public.forum_posts USING btree (research_community_id, status, created_at DESC);


--
-- Name: forum_posts_research_gap_id_status_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_posts_research_gap_id_status_created_at_idx ON public.forum_posts USING btree (research_gap_id, status, created_at);


--
-- Name: forum_posts_status_is_pinned_last_activity_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_posts_status_is_pinned_last_activity_at_idx ON public.forum_posts USING btree (status, is_pinned, last_activity_at);


--
-- Name: forum_posts_tags_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_posts_tags_idx ON public.forum_posts USING gin (tags);


--
-- Name: forum_posts_topic_keys_gin; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_posts_topic_keys_gin ON public.forum_posts USING gin (topic_keys);


--
-- Name: forum_posts_type_status_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_posts_type_status_created_at_idx ON public.forum_posts USING btree (type, status, created_at);


--
-- Name: forum_reactions_target_type_target_id_reaction_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_reactions_target_type_target_id_reaction_idx ON public.forum_reactions USING btree (target_type, target_id, reaction);


--
-- Name: forum_reactions_target_type_target_id_user_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX forum_reactions_target_type_target_id_user_id_key ON public.forum_reactions USING btree (target_type, target_id, user_id);


--
-- Name: forum_reactions_user_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_reactions_user_id_created_at_idx ON public.forum_reactions USING btree (user_id, created_at);


--
-- Name: forum_references_comment_id_position_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_references_comment_id_position_idx ON public.forum_references USING btree (comment_id, "position");


--
-- Name: forum_references_post_id_position_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_references_post_id_position_idx ON public.forum_references USING btree (post_id, "position");


--
-- Name: forum_restrictions_community_id_restriction_type_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_restrictions_community_id_restriction_type_idx ON public.forum_restrictions USING btree (community_id, restriction_type, starts_at, expires_at);


--
-- Name: forum_restrictions_user_id_restriction_type_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_restrictions_user_id_restriction_type_idx ON public.forum_restrictions USING btree (user_id, restriction_type, starts_at, expires_at);


--
-- Name: forum_tags_slug_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX forum_tags_slug_key ON public.forum_tags USING btree (slug);


--
-- Name: forum_thread_follows_user_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_thread_follows_user_id_created_at_idx ON public.forum_thread_follows USING btree (user_id, created_at);


--
-- Name: forum_votes_comment_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_votes_comment_id_idx ON public.forum_votes USING btree (comment_id);


--
-- Name: forum_votes_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX forum_votes_legacy_mongo_id_key ON public.forum_votes USING btree (legacy_mongo_id);


--
-- Name: forum_votes_post_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_votes_post_id_idx ON public.forum_votes USING btree (post_id);


--
-- Name: forum_votes_user_comment_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX forum_votes_user_comment_unique ON public.forum_votes USING btree (user_id, comment_id) WHERE (comment_id IS NOT NULL);


--
-- Name: forum_votes_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX forum_votes_user_id_idx ON public.forum_votes USING btree (user_id);


--
-- Name: forum_votes_user_post_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX forum_votes_user_post_unique ON public.forum_votes USING btree (user_id, post_id) WHERE (post_id IS NOT NULL);


--
-- Name: gap_analyses_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX gap_analyses_legacy_mongo_id_key ON public.gap_analyses USING btree (legacy_mongo_id);


--
-- Name: gap_analyses_project_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX gap_analyses_project_id_idx ON public.gap_analyses USING btree (project_id);


--
-- Name: gap_analyses_status_updated_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX gap_analyses_status_updated_at_idx ON public.gap_analyses USING btree (status, updated_at);


--
-- Name: gap_analyses_user_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX gap_analyses_user_id_created_at_idx ON public.gap_analyses USING btree (user_id, created_at);


--
-- Name: gap_analysis_papers_paper_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX gap_analysis_papers_paper_id_idx ON public.gap_analysis_papers USING btree (paper_id);


--
-- Name: gap_closure_checks_status_updated_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX gap_closure_checks_status_updated_at_idx ON public.gap_closure_checks USING btree (status, updated_at);


--
-- Name: gap_closure_checks_target_kind_target_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX gap_closure_checks_target_kind_target_id_created_at_idx ON public.gap_closure_checks USING btree (target_kind, target_id, created_at);


--
-- Name: gap_closure_documents_check_id_dedupe_key_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX gap_closure_documents_check_id_dedupe_key_key ON public.gap_closure_documents USING btree (check_id, dedupe_key);


--
-- Name: gap_closure_documents_paper_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX gap_closure_documents_paper_id_idx ON public.gap_closure_documents USING btree (paper_id);


--
-- Name: gap_direction_items_directions_id_position_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX gap_direction_items_directions_id_position_key ON public.gap_direction_items USING btree (directions_id, "position");


--
-- Name: gap_direction_papers_paper_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX gap_direction_papers_paper_id_idx ON public.gap_direction_papers USING btree (paper_id);


--
-- Name: gap_directions_gap_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX gap_directions_gap_id_key ON public.gap_directions USING btree (gap_id);


--
-- Name: gap_directions_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX gap_directions_legacy_mongo_id_key ON public.gap_directions USING btree (legacy_mongo_id);


--
-- Name: gap_evidence_records_corpus_paper_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX gap_evidence_records_corpus_paper_id_idx ON public.gap_evidence_records USING btree (corpus_paper_id);


--
-- Name: gap_evidence_records_forum_reference_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX gap_evidence_records_forum_reference_id_idx ON public.gap_evidence_records USING btree (forum_reference_id);


--
-- Name: gap_evidence_records_gap_id_paper_id_evidence_kind_evidence_typ; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX gap_evidence_records_gap_id_paper_id_evidence_kind_evidence_typ ON public.gap_evidence_records USING btree (gap_id, paper_id, evidence_kind, evidence_type);


--
-- Name: gap_evidence_records_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX gap_evidence_records_legacy_mongo_id_key ON public.gap_evidence_records USING btree (legacy_mongo_id);


--
-- Name: gap_evidence_records_paper_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX gap_evidence_records_paper_id_idx ON public.gap_evidence_records USING btree (paper_id);


--
-- Name: gap_validations_gap_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX gap_validations_gap_id_created_at_idx ON public.gap_validations USING btree (gap_id, created_at);


--
-- Name: gap_validations_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX gap_validations_legacy_mongo_id_key ON public.gap_validations USING btree (legacy_mongo_id);


--
-- Name: gap_validations_reviewer_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX gap_validations_reviewer_id_idx ON public.gap_validations USING btree (reviewer_id);


--
-- Name: gap_validations_version_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX gap_validations_version_idx ON public.gap_validations USING btree (gap_id, gap_version, created_at);


--
-- Name: human_reviews_assignment_id_round_number_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX human_reviews_assignment_id_round_number_key ON public.human_reviews USING btree (assignment_id, round_number);


--
-- Name: human_reviews_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX human_reviews_legacy_mongo_id_key ON public.human_reviews USING btree (legacy_mongo_id);


--
-- Name: human_reviews_reviewer_id_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX human_reviews_reviewer_id_status_idx ON public.human_reviews USING btree (reviewer_id, status);


--
-- Name: human_reviews_revision_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX human_reviews_revision_status_idx ON public.human_reviews USING btree (revision_id, status);


--
-- Name: human_reviews_submission_client_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX human_reviews_submission_client_key ON public.human_reviews USING btree (assignment_id, client_key) WHERE (client_key IS NOT NULL);


--
-- Name: human_reviews_submission_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX human_reviews_submission_id_idx ON public.human_reviews USING btree (submission_id);


--
-- Name: human_reviews_template_version_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX human_reviews_template_version_id_idx ON public.human_reviews USING btree (template_version_id);


--
-- Name: ingest_dead_letters_campaign_id_state_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ingest_dead_letters_campaign_id_state_created_at_idx ON public.ingest_dead_letters USING btree (campaign_id, state, created_at);


--
-- Name: ingest_dead_letters_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ingest_dead_letters_legacy_mongo_id_key ON public.ingest_dead_letters USING btree (legacy_mongo_id);


--
-- Name: ingest_dead_letters_reason_code_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ingest_dead_letters_reason_code_idx ON public.ingest_dead_letters USING btree (reason_code);


--
-- Name: institutions_slug_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX institutions_slug_key ON public.institutions USING btree (slug);


--
-- Name: journal_issns_issn_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX journal_issns_issn_idx ON public.journal_issns USING btree (issn);


--
-- Name: journal_issns_journal_id_issn_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX journal_issns_journal_id_issn_key ON public.journal_issns USING btree (journal_id, issn);


--
-- Name: journals_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX journals_legacy_mongo_id_key ON public.journals USING btree (legacy_mongo_id);


--
-- Name: journals_name_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX journals_name_idx ON public.journals USING btree (name);


--
-- Name: journals_openalex_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX journals_openalex_id_key ON public.journals USING btree (openalex_id);


--
-- Name: keywords_aliases_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX keywords_aliases_idx ON public.keywords USING gin (aliases);


--
-- Name: keywords_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX keywords_legacy_mongo_id_key ON public.keywords USING btree (legacy_mongo_id);


--
-- Name: keywords_merged_into_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX keywords_merged_into_id_idx ON public.keywords USING btree (merged_into_id);


--
-- Name: keywords_normalized_name_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX keywords_normalized_name_key ON public.keywords USING btree (normalized_name);


--
-- Name: keywords_normalized_name_trgm_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX keywords_normalized_name_trgm_idx ON public.keywords USING gin (normalized_name public.gin_trgm_ops);


--
-- Name: keywords_openalex_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX keywords_openalex_id_key ON public.keywords USING btree (openalex_id);


--
-- Name: keywords_status_paper_count_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX keywords_status_paper_count_idx ON public.keywords USING btree (status, paper_count);


--
-- Name: knowledge_relations_entity_id_kind_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX knowledge_relations_entity_id_kind_idx ON public.knowledge_relations USING btree (entity_id, kind);


--
-- Name: literature_corpora_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX literature_corpora_legacy_mongo_id_key ON public.literature_corpora USING btree (legacy_mongo_id);


--
-- Name: literature_corpora_owner_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX literature_corpora_owner_id_created_at_idx ON public.literature_corpora USING btree (owner_id, created_at);


--
-- Name: literature_corpora_project_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX literature_corpora_project_id_idx ON public.literature_corpora USING btree (project_id);


--
-- Name: literature_corpora_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX literature_corpora_status_idx ON public.literature_corpora USING btree (status);


--
-- Name: literature_corpora_topic_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX literature_corpora_topic_idx ON public.literature_corpora USING btree (topic);


--
-- Name: manuscript_ai_acceptances_workspace_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX manuscript_ai_acceptances_workspace_idx ON public.manuscript_ai_acceptances USING btree (workspace_id, created_at);


--
-- Name: manuscript_attribution_checks_project_workspace_snapshot_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX manuscript_attribution_checks_project_workspace_snapshot_idx ON public.manuscript_attribution_checks USING btree (project_id, workspace_id, snapshot_id);


--
-- Name: manuscript_attribution_decisions_check_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX manuscript_attribution_decisions_check_id_created_at_idx ON public.manuscript_attribution_decisions USING btree (check_id, created_at);


--
-- Name: manuscript_attribution_decisions_check_id_user_id_created_at_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX manuscript_attribution_decisions_check_id_user_id_created_at_id ON public.manuscript_attribution_decisions USING btree (check_id, user_id, created_at);


--
-- Name: manuscript_compilations_snapshot_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX manuscript_compilations_snapshot_id_created_at_idx ON public.manuscript_compilations USING btree (snapshot_id, created_at);


--
-- Name: manuscript_files_live_path_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX manuscript_files_live_path_key ON public.manuscript_files USING btree (workspace_id, lower((path)::text)) WHERE (deleted_at IS NULL);


--
-- Name: manuscript_files_workspace_id_deleted_at_path_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX manuscript_files_workspace_id_deleted_at_path_idx ON public.manuscript_files USING btree (workspace_id, deleted_at, path);


--
-- Name: manuscript_integrity_scope_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX manuscript_integrity_scope_idx ON public.manuscript_integrity_records USING btree (project_id, workspace_id, snapshot_id, kind);


--
-- Name: manuscript_snapshots_workspace_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX manuscript_snapshots_workspace_id_created_at_idx ON public.manuscript_snapshots USING btree (workspace_id, created_at);


--
-- Name: manuscript_suggestions_workspace_status_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX manuscript_suggestions_workspace_status_created ON public.manuscript_suggestions USING btree (workspace_id, status, created_at);


--
-- Name: manuscript_updates_file_id_server_sequence_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX manuscript_updates_file_id_server_sequence_idx ON public.manuscript_updates USING btree (file_id, server_sequence);


--
-- Name: manuscript_writing_reports_project_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX manuscript_writing_reports_project_id_created_at_idx ON public.manuscript_writing_reports USING btree (project_id, created_at);


--
-- Name: manuscript_writing_reports_status_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX manuscript_writing_reports_status_created_at_idx ON public.manuscript_writing_reports USING btree (status, created_at);


--
-- Name: mcp_tool_runs_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mcp_tool_runs_created_at_idx ON public.mcp_tool_runs USING btree (created_at);


--
-- Name: mcp_tool_runs_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mcp_tool_runs_legacy_mongo_id_key ON public.mcp_tool_runs USING btree (legacy_mongo_id);


--
-- Name: mcp_tool_runs_report_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mcp_tool_runs_report_id_idx ON public.mcp_tool_runs USING btree (report_id);


--
-- Name: mcp_tool_runs_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mcp_tool_runs_user_id_idx ON public.mcp_tool_runs USING btree (user_id);


--
-- Name: membership_one_open_interval; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX membership_one_open_interval ON public.project_membership_periods USING btree (project_id, user_id) WHERE (left_at IS NULL);


--
-- Name: mentor_access_events_access_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mentor_access_events_access_id_created_at_idx ON public.mentor_access_events USING btree (access_id, created_at);


--
-- Name: mentor_access_project_id_mentor_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mentor_access_project_id_mentor_user_id_idx ON public.mentor_access USING btree (project_id, mentor_user_id);


--
-- Name: mentor_candidates_distinct_person; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mentor_candidates_distinct_person ON public.mentor_candidates USING btree (plan_id, mentor_user_id) WHERE ((status)::text <> 'REMOVED'::text);


--
-- Name: mentor_candidates_plan_id_mentor_role_priority_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mentor_candidates_plan_id_mentor_role_priority_idx ON public.mentor_candidates USING btree (plan_id, mentor_role, priority);


--
-- Name: mentor_feedback_access_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mentor_feedback_access_id_created_at_idx ON public.mentor_feedback USING btree (access_id, created_at);


--
-- Name: mentor_invitation_plans_current; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mentor_invitation_plans_current ON public.mentor_invitation_plans USING btree (project_id) WHERE ((status)::text = 'ACTIVE'::text);


--
-- Name: mentor_invitation_plans_project_id_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mentor_invitation_plans_project_id_status_idx ON public.mentor_invitation_plans USING btree (project_id, status);


--
-- Name: mentor_relationships_access_scope; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mentor_relationships_access_scope ON public.mentor_relationships USING btree (id, project_id, mentor_user_id, source_request_id);


--
-- Name: mentor_relationships_active_pair; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mentor_relationships_active_pair ON public.mentor_relationships USING btree (project_id, mentor_user_id) WHERE ((status)::text = 'ACTIVE'::text);


--
-- Name: mentor_relationships_active_position; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mentor_relationships_active_position ON public.mentor_relationships USING btree (project_id, mentor_role) WHERE (((status)::text = 'ACTIVE'::text) AND ((mentor_role)::text <> 'UNASSIGNED'::text));


--
-- Name: mentor_relationships_mentor_user_id_status_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mentor_relationships_mentor_user_id_status_created_at_idx ON public.mentor_relationships USING btree (mentor_user_id, status, created_at);


--
-- Name: mentor_relationships_project_id_status_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mentor_relationships_project_id_status_created_at_idx ON public.mentor_relationships USING btree (project_id, status, created_at);


--
-- Name: mentor_relationships_source_request_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mentor_relationships_source_request_id_key ON public.mentor_relationships USING btree (source_request_id);


--
-- Name: mentor_resource_shares_access_id_revoked_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mentor_resource_shares_access_id_revoked_at_idx ON public.mentor_resource_shares USING btree (access_id, revoked_at);


--
-- Name: mentor_resource_shares_current; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mentor_resource_shares_current ON public.mentor_resource_shares USING btree (access_id, kind, resource_id, section_key) WHERE (revoked_at IS NULL);


--
-- Name: mentor_suggestions_pending_pair; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mentor_suggestions_pending_pair ON public.mentor_suggestions USING btree (project_id, mentor_user_id) WHERE ((status)::text = 'PENDING'::text);


--
-- Name: mentor_suggestions_project_id_status_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mentor_suggestions_project_id_status_created_at_idx ON public.mentor_suggestions USING btree (project_id, status, created_at);


--
-- Name: mentorship_application_events_actor_id_client_key_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mentorship_application_events_actor_id_client_key_key ON public.mentorship_application_events USING btree (actor_id, client_key);


--
-- Name: mentorship_application_events_actor_id_type_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mentorship_application_events_actor_id_type_created_at_idx ON public.mentorship_application_events USING btree (actor_id, type, created_at);


--
-- Name: mentorship_application_events_application_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mentorship_application_events_application_id_created_at_idx ON public.mentorship_application_events USING btree (application_id, created_at);


--
-- Name: mentorship_application_notes_application_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mentorship_application_notes_application_id_created_at_idx ON public.mentorship_application_notes USING btree (application_id, created_at);


--
-- Name: mentorship_applications_lecturer_id_updated_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mentorship_applications_lecturer_id_updated_at_idx ON public.mentorship_applications USING btree (lecturer_id, updated_at);


--
-- Name: mentorship_applications_project_id_status_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mentorship_applications_project_id_status_created_at_idx ON public.mentorship_applications USING btree (project_id, status, created_at);


--
-- Name: mentorship_attachments_owner; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mentorship_attachments_owner ON public.mentorship_attachments USING btree (project_id, uploaded_by_id, created_at);


--
-- Name: mentorship_request_attachments_file; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mentorship_request_attachments_file ON public.mentorship_request_attachments USING btree (attachment_id);


--
-- Name: mentorship_request_messages_project_request_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mentorship_request_messages_project_request_idx ON public.mentorship_request_messages USING btree (project_id, request_id);


--
-- Name: mentorship_request_messages_request_author_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mentorship_request_messages_request_author_key ON public.mentorship_request_messages USING btree (request_id, author_id, client_key);


--
-- Name: mentorship_request_messages_request_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mentorship_request_messages_request_created_idx ON public.mentorship_request_messages USING btree (request_id, created_at);


--
-- Name: mentorship_requests_access_scope; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mentorship_requests_access_scope ON public.mentorship_requests USING btree (id, project_id, mentor_user_id);


--
-- Name: mentorship_requests_application_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mentorship_requests_application_id_created_at_idx ON public.mentorship_requests USING btree (application_id, created_at);


--
-- Name: mentorship_requests_candidate_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mentorship_requests_candidate_id_key ON public.mentorship_requests USING btree (candidate_id);


--
-- Name: mentorship_requests_mentor_user_id_status_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mentorship_requests_mentor_user_id_status_created_at_idx ON public.mentorship_requests USING btree (mentor_user_id, status, created_at);


--
-- Name: mentorship_requests_pending_pair; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mentorship_requests_pending_pair ON public.mentorship_requests USING btree (project_id, mentor_user_id) WHERE ((status)::text = 'PENDING'::text);


--
-- Name: mentorship_requests_position_pending; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mentorship_requests_position_pending ON public.mentorship_requests USING btree (project_id, mentor_role, status);


--
-- Name: mentorship_requests_previous_request_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mentorship_requests_previous_request_id_idx ON public.mentorship_requests USING btree (previous_request_id);


--
-- Name: mentorship_requests_project_id_status_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mentorship_requests_project_id_status_created_at_idx ON public.mentorship_requests USING btree (project_id, status, created_at);


--
-- Name: mentorship_requests_requested_by_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mentorship_requests_requested_by_created_at_idx ON public.mentorship_requests USING btree (requested_by, created_at);


--
-- Name: mentorship_requests_requested_by_idempotency_key_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mentorship_requests_requested_by_idempotency_key_key ON public.mentorship_requests USING btree (requested_by, idempotency_key);


--
-- Name: mentorship_requests_reserved_role; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mentorship_requests_reserved_role ON public.mentorship_requests USING btree (project_id, mentor_role) WHERE (((status)::text = 'PENDING'::text) AND reservation_enforced AND ((mentor_role)::text <> 'UNASSIGNED'::text));


--
-- Name: moderation_appeals_appellant_id_status_submitted_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX moderation_appeals_appellant_id_status_submitted_at_idx ON public.moderation_appeals USING btree (appellant_id, status, submitted_at);


--
-- Name: moderation_appeals_moderation_action_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX moderation_appeals_moderation_action_id_key ON public.moderation_appeals USING btree (moderation_action_id);


--
-- Name: moderation_appeals_status_submitted_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX moderation_appeals_status_submitted_at_idx ON public.moderation_appeals USING btree (status, submitted_at);


--
-- Name: notification_reads_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX notification_reads_user_id_idx ON public.notification_reads USING btree (user_id);


--
-- Name: notifications_email_status_dispatched_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX notifications_email_status_dispatched_at_idx ON public.notifications USING btree (email_status, dispatched_at);


--
-- Name: notifications_event_key_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX notifications_event_key_key ON public.notifications USING btree (event_key);


--
-- Name: notifications_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX notifications_legacy_mongo_id_key ON public.notifications USING btree (legacy_mongo_id);


--
-- Name: notifications_role_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX notifications_role_created_at_idx ON public.notifications USING btree (role, created_at);


--
-- Name: notifications_target_kind_target_uuid_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX notifications_target_kind_target_uuid_idx ON public.notifications USING btree (target_kind, target_uuid);


--
-- Name: notifications_user_id_is_read_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX notifications_user_id_is_read_created_at_idx ON public.notifications USING btree (user_id, is_read, created_at);


--
-- Name: oauth_accounts_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX oauth_accounts_user_id_idx ON public.oauth_accounts USING btree (user_id);


--
-- Name: openalex_ingest_campaigns_campaign_key_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX openalex_ingest_campaigns_campaign_key_key ON public.openalex_ingest_campaigns USING btree (campaign_key);


--
-- Name: openalex_ingest_campaigns_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX openalex_ingest_campaigns_legacy_mongo_id_key ON public.openalex_ingest_campaigns USING btree (legacy_mongo_id);


--
-- Name: openalex_ingest_campaigns_live_tag_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX openalex_ingest_campaigns_live_tag_key ON public.openalex_ingest_campaigns USING btree (target_tag_id) WHERE ((target_tag_id IS NOT NULL) AND ((state)::text = ANY ((ARRAY['planned'::character varying, 'running'::character varying, 'paused'::character varying])::text[])));


--
-- Name: openalex_ingest_campaigns_state_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX openalex_ingest_campaigns_state_created_at_idx ON public.openalex_ingest_campaigns USING btree (state, created_at);


--
-- Name: openalex_ingest_campaigns_target_tag_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX openalex_ingest_campaigns_target_tag_id_created_at_idx ON public.openalex_ingest_campaigns USING btree (target_tag_id, created_at DESC);


--
-- Name: openalex_ingest_page_attempts_campaign_id_state_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX openalex_ingest_page_attempts_campaign_id_state_created_at_idx ON public.openalex_ingest_page_attempts USING btree (campaign_id, state, created_at);


--
-- Name: openalex_ingest_page_attempts_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX openalex_ingest_page_attempts_legacy_mongo_id_key ON public.openalex_ingest_page_attempts USING btree (legacy_mongo_id);


--
-- Name: openalex_ingest_page_attempts_partition_id_idempotency_key_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX openalex_ingest_page_attempts_partition_id_idempotency_key_key ON public.openalex_ingest_page_attempts USING btree (partition_id, idempotency_key);


--
-- Name: openalex_ingest_partitions_campaign_id_partition_key_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX openalex_ingest_partitions_campaign_id_partition_key_key ON public.openalex_ingest_partitions USING btree (campaign_id, partition_key);


--
-- Name: openalex_ingest_partitions_campaign_id_state_lease_expires__idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX openalex_ingest_partitions_campaign_id_state_lease_expires__idx ON public.openalex_ingest_partitions USING btree (campaign_id, state, lease_expires_at);


--
-- Name: openalex_ingest_partitions_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX openalex_ingest_partitions_legacy_mongo_id_key ON public.openalex_ingest_partitions USING btree (legacy_mongo_id);


--
-- Name: openalex_refresh_watermarks_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX openalex_refresh_watermarks_legacy_mongo_id_key ON public.openalex_refresh_watermarks USING btree (legacy_mongo_id);


--
-- Name: openalex_refresh_watermarks_refresh_policy_key_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX openalex_refresh_watermarks_refresh_policy_key_key ON public.openalex_refresh_watermarks USING btree (refresh_policy_key);


--
-- Name: orcid_imported_records_doi_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX orcid_imported_records_doi_idx ON public.orcid_imported_records USING btree (doi);


--
-- Name: orcid_imported_records_matched_paper_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX orcid_imported_records_matched_paper_id_idx ON public.orcid_imported_records USING btree (matched_paper_id);


--
-- Name: orcid_imported_records_user_id_environment_record_type_source_k; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX orcid_imported_records_user_id_environment_record_type_source_k ON public.orcid_imported_records USING btree (user_id, environment, record_type, source_key);


--
-- Name: orcid_imported_records_user_id_record_type_removed_by_user_at_i; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX orcid_imported_records_user_id_record_type_removed_by_user_at_i ON public.orcid_imported_records USING btree (user_id, record_type, removed_by_user_at);


--
-- Name: orcid_imported_records_user_id_visibility_withdrawn_at_removed_; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX orcid_imported_records_user_id_visibility_withdrawn_at_removed_ ON public.orcid_imported_records USING btree (user_id, visibility, withdrawn_at, removed_by_user_at);


--
-- Name: orcid_recovery_requests_destination_user_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX orcid_recovery_requests_destination_user_id_created_at_idx ON public.orcid_recovery_requests USING btree (destination_user_id, created_at);


--
-- Name: orcid_recovery_requests_pending_pair; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX orcid_recovery_requests_pending_pair ON public.orcid_recovery_requests USING btree (destination_user_id, orcid, environment) WHERE ((status)::text = ANY ((ARRAY['PENDING'::character varying, 'APPROVED'::character varying])::text[]));


--
-- Name: orcid_recovery_requests_source_user_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX orcid_recovery_requests_source_user_id_created_at_idx ON public.orcid_recovery_requests USING btree (source_user_id, created_at);


--
-- Name: orcid_recovery_requests_status_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX orcid_recovery_requests_status_created_at_idx ON public.orcid_recovery_requests USING btree (status, created_at);


--
-- Name: orcid_sync_states_identity_link_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX orcid_sync_states_identity_link_id_idx ON public.orcid_sync_states USING btree (identity_link_id);


--
-- Name: paper_authors_author_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX paper_authors_author_id_idx ON public.paper_authors USING btree (author_id);


--
-- Name: paper_chunks_embedding_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX paper_chunks_embedding_idx ON public.paper_chunks USING hnsw (embedding public.vector_cosine_ops);


--
-- Name: paper_chunks_text_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX paper_chunks_text_idx ON public.paper_chunks USING gin (to_tsvector('simple'::regconfig, text));


--
-- Name: paper_cohort_campaign_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX paper_cohort_campaign_unique ON public.paper_cohort_memberships USING btree (paper_id, cohort_id, campaign_id);


--
-- Name: paper_cohort_memberships_campaign_id_cohort_id_stratum_key__idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX paper_cohort_memberships_campaign_id_cohort_id_stratum_key__idx ON public.paper_cohort_memberships USING btree (campaign_id, cohort_id, stratum_key, paper_id);


--
-- Name: paper_cohort_memberships_campaign_id_paper_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX paper_cohort_memberships_campaign_id_paper_id_idx ON public.paper_cohort_memberships USING btree (campaign_id, paper_id);


--
-- Name: paper_cohort_memberships_cohort_id_stratum_key_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX paper_cohort_memberships_cohort_id_stratum_key_idx ON public.paper_cohort_memberships USING btree (cohort_id, stratum_key);


--
-- Name: paper_cohort_memberships_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX paper_cohort_memberships_legacy_mongo_id_key ON public.paper_cohort_memberships USING btree (legacy_mongo_id);


--
-- Name: paper_documents_status_updated_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX paper_documents_status_updated_at_idx ON public.paper_documents USING btree (status, updated_at);


--
-- Name: paper_downloads_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX paper_downloads_legacy_mongo_id_key ON public.paper_downloads USING btree (legacy_mongo_id);


--
-- Name: paper_downloads_paper_id_user_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX paper_downloads_paper_id_user_id_key ON public.paper_downloads USING btree (paper_id, user_id);


--
-- Name: paper_downloads_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX paper_downloads_user_id_idx ON public.paper_downloads USING btree (user_id);


--
-- Name: paper_format_checks_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX paper_format_checks_legacy_mongo_id_key ON public.paper_format_checks USING btree (legacy_mongo_id);


--
-- Name: paper_format_checks_user_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX paper_format_checks_user_id_created_at_idx ON public.paper_format_checks USING btree (user_id, created_at);


--
-- Name: paper_identities_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX paper_identities_legacy_mongo_id_key ON public.paper_identities USING btree (legacy_mongo_id);


--
-- Name: paper_identities_paper_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX paper_identities_paper_id_idx ON public.paper_identities USING btree (paper_id);


--
-- Name: paper_identities_provider_normalized_value_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX paper_identities_provider_normalized_value_key ON public.paper_identities USING btree (provider, normalized_value);


--
-- Name: paper_keywords_keyword_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX paper_keywords_keyword_id_idx ON public.paper_keywords USING btree (keyword_id);


--
-- Name: paper_keywords_keyword_name_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX paper_keywords_keyword_name_idx ON public.paper_keywords USING btree (keyword_name);


--
-- Name: paper_keywords_paper_id_keyword_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX paper_keywords_paper_id_keyword_id_idx ON public.paper_keywords USING btree (paper_id, keyword_id);


--
-- Name: paper_quality_checks_check_status_checked_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX paper_quality_checks_check_status_checked_at_idx ON public.paper_quality_checks USING btree (check_status, checked_at);


--
-- Name: paper_quality_checks_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX paper_quality_checks_legacy_mongo_id_key ON public.paper_quality_checks USING btree (legacy_mongo_id);


--
-- Name: paper_quality_checks_paper_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX paper_quality_checks_paper_id_key ON public.paper_quality_checks USING btree (paper_id);


--
-- Name: paper_reviews_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX paper_reviews_legacy_mongo_id_key ON public.paper_reviews USING btree (legacy_mongo_id);


--
-- Name: paper_reviews_paper_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX paper_reviews_paper_id_idx ON public.paper_reviews USING btree (paper_id);


--
-- Name: paper_reviews_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX paper_reviews_status_idx ON public.paper_reviews USING btree (status);


--
-- Name: paper_reviews_user_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX paper_reviews_user_id_created_at_idx ON public.paper_reviews USING btree (user_id, created_at);


--
-- Name: paper_source_records_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX paper_source_records_legacy_mongo_id_key ON public.paper_source_records USING btree (legacy_mongo_id);


--
-- Name: paper_source_records_metadata_hash_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX paper_source_records_metadata_hash_idx ON public.paper_source_records USING btree (metadata_hash);


--
-- Name: paper_source_records_paper_id_provider_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX paper_source_records_paper_id_provider_id_idx ON public.paper_source_records USING btree (paper_id, provider_id);


--
-- Name: paper_tags_tag_id_paper_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX paper_tags_tag_id_paper_id_idx ON public.paper_tags USING btree (tag_id, paper_id);


--
-- Name: paper_tags_tag_id_source_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX paper_tags_tag_id_source_idx ON public.paper_tags USING btree (tag_id, source);


--
-- Name: paper_topics_domain_name_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX paper_topics_domain_name_idx ON public.paper_topics USING btree (domain_name);


--
-- Name: paper_topics_field_name_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX paper_topics_field_name_idx ON public.paper_topics USING btree (field_name);


--
-- Name: paper_topics_openalex_topic_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX paper_topics_openalex_topic_id_idx ON public.paper_topics USING btree (openalex_topic_id);


--
-- Name: paper_topics_paper_id_topic_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX paper_topics_paper_id_topic_id_idx ON public.paper_topics USING btree (paper_id, topic_id);


--
-- Name: paper_topics_subfield_name_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX paper_topics_subfield_name_idx ON public.paper_topics USING btree (subfield_name);


--
-- Name: paper_topics_topic_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX paper_topics_topic_id_idx ON public.paper_topics USING btree (topic_id);


--
-- Name: paper_topics_topic_name_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX paper_topics_topic_name_idx ON public.paper_topics USING btree (topic_name);


--
-- Name: paper_translation_cache_v1; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX paper_translation_cache_v1 ON public.paper_translations USING btree (paper_id, target_language, source_text_hash, provider, provider_version);


--
-- Name: paper_translations_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX paper_translations_legacy_mongo_id_key ON public.paper_translations USING btree (legacy_mongo_id);


--
-- Name: papers_arxiv_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX papers_arxiv_id_idx ON public.papers USING btree (arxiv_id);


--
-- Name: papers_data_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX papers_data_status_idx ON public.papers USING btree (data_status);


--
-- Name: papers_doi_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX papers_doi_key ON public.papers USING btree (doi);


--
-- Name: papers_ingest_source_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX papers_ingest_source_idx ON public.papers USING btree (ingest_source);


--
-- Name: papers_is_ai_analyzable_data_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX papers_is_ai_analyzable_data_status_idx ON public.papers USING btree (is_ai_analyzable, data_status);


--
-- Name: papers_language_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX papers_language_idx ON public.papers USING btree (language);


--
-- Name: papers_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX papers_legacy_mongo_id_key ON public.papers USING btree (legacy_mongo_id);


--
-- Name: papers_openalex_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX papers_openalex_id_key ON public.papers USING btree (openalex_id);


--
-- Name: papers_paper_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX papers_paper_status_idx ON public.papers USING btree (paper_status);


--
-- Name: papers_publication_year_citation_count_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX papers_publication_year_citation_count_idx ON public.papers USING btree (publication_year, citation_count);


--
-- Name: papers_pubmed_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX papers_pubmed_id_idx ON public.papers USING btree (pubmed_id);


--
-- Name: papers_requested_by_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX papers_requested_by_id_idx ON public.papers USING btree (requested_by_id);


--
-- Name: papers_search_document_gin; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX papers_search_document_gin ON public.papers USING gin (search_document);


--
-- Name: papers_semantic_scholar_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX papers_semantic_scholar_id_idx ON public.papers USING btree (semantic_scholar_id);


--
-- Name: papers_uploaded_by_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX papers_uploaded_by_id_idx ON public.papers USING btree (uploaded_by_id);


--
-- Name: password_reset_tokens_one_active_per_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX password_reset_tokens_one_active_per_user_idx ON public.password_reset_tokens USING btree (user_id) WHERE (consumed_at IS NULL);


--
-- Name: password_reset_tokens_user_expiry_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX password_reset_tokens_user_expiry_idx ON public.password_reset_tokens USING btree (user_id, expires_at);


--
-- Name: payment_orders_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX payment_orders_legacy_mongo_id_key ON public.payment_orders USING btree (legacy_mongo_id);


--
-- Name: payment_orders_order_code_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX payment_orders_order_code_key ON public.payment_orders USING btree (order_code);


--
-- Name: payment_orders_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX payment_orders_status_idx ON public.payment_orders USING btree (status);


--
-- Name: payment_orders_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX payment_orders_user_id_idx ON public.payment_orders USING btree (user_id);


--
-- Name: plan_revisions_project_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX plan_revisions_project_created_idx ON public.plan_revisions USING btree (project_id, created_at);


--
-- Name: plan_shares_access_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX plan_shares_access_idx ON public.plan_shares USING btree (project_id, relationship_id, revoked_at);


--
-- Name: plan_shares_live_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX plan_shares_live_unique ON public.plan_shares USING btree (revision_id, relationship_id) WHERE (revoked_at IS NULL);


--
-- Name: platform_ai_connections_single_active_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX platform_ai_connections_single_active_idx ON public.platform_ai_connections USING btree (is_active) WHERE is_active;


--
-- Name: platform_api_keys_provider_priority_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX platform_api_keys_provider_priority_idx ON public.platform_api_keys USING btree (provider, priority);


--
-- Name: platform_embedding_connections_single_active_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX platform_embedding_connections_single_active_idx ON public.platform_embedding_connections USING btree (is_active) WHERE is_active;


--
-- Name: project_activities_actor_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_activities_actor_id_created_at_idx ON public.project_activities USING btree (actor_id, created_at);


--
-- Name: project_activities_project_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_activities_project_id_created_at_idx ON public.project_activities USING btree (project_id, created_at);


--
-- Name: project_activities_project_id_idempotency_key_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX project_activities_project_id_idempotency_key_key ON public.project_activities USING btree (project_id, idempotency_key);


--
-- Name: project_chat_citations_paper_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_chat_citations_paper_id_idx ON public.project_chat_citations USING btree (paper_id);


--
-- Name: project_chat_messages_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX project_chat_messages_legacy_mongo_id_key ON public.project_chat_messages USING btree (legacy_mongo_id);


--
-- Name: project_chat_messages_project_id_scope_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_chat_messages_project_id_scope_created_at_idx ON public.project_chat_messages USING btree (project_id, scope, created_at);


--
-- Name: project_chat_messages_project_id_user_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_chat_messages_project_id_user_id_created_at_idx ON public.project_chat_messages USING btree (project_id, user_id, created_at);


--
-- Name: project_chat_messages_project_id_user_id_scope_role_client_key_; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX project_chat_messages_project_id_user_id_scope_role_client_key_ ON public.project_chat_messages USING btree (project_id, user_id, scope, role, client_key);


--
-- Name: project_contribution_active_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX project_contribution_active_unique ON public.project_contribution_proposals USING btree (project_id, contributor_id) WHERE ((status)::text = ANY ((ARRAY['PENDING_CONFIRMATION'::character varying, 'CONFIRMING'::character varying])::text[]));


--
-- Name: project_contribution_history_proposal_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_contribution_history_proposal_id_created_at_idx ON public.project_contribution_history USING btree (proposal_id, created_at);


--
-- Name: project_contribution_proposals_contributor_id_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_contribution_proposals_contributor_id_status_idx ON public.project_contribution_proposals USING btree (contributor_id, status);


--
-- Name: project_contribution_proposals_id_project_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX project_contribution_proposals_id_project_id_key ON public.project_contribution_proposals USING btree (id, project_id);


--
-- Name: project_contribution_proposals_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX project_contribution_proposals_legacy_mongo_id_key ON public.project_contribution_proposals USING btree (legacy_mongo_id);


--
-- Name: project_contribution_proposals_project_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_contribution_proposals_project_id_created_at_idx ON public.project_contribution_proposals USING btree (project_id, created_at);


--
-- Name: project_contribution_proposals_project_id_proposed_by_id_client; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX project_contribution_proposals_project_id_proposed_by_id_client ON public.project_contribution_proposals USING btree (project_id, proposed_by_id, client_key);


--
-- Name: project_decisions_list_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_decisions_list_idx ON public.project_decisions USING btree (project_id, updated_at);


--
-- Name: project_discussions_list_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_discussions_list_idx ON public.project_discussions USING btree (project_id, status, updated_at);


--
-- Name: project_evidence_review_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_evidence_review_idx ON public.project_evidence_items USING btree (project_id, review_state, created_at);


--
-- Name: project_evidence_source_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_evidence_source_idx ON public.project_evidence_items USING btree (project_id, paper_id);


--
-- Name: project_feasibility_target_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_feasibility_target_idx ON public.project_feasibility_assessments USING btree (project_id, target_kind, target_id);


--
-- Name: project_invitations_email_status_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_invitations_email_status_created_at_idx ON public.project_invitations USING btree (email, status, created_at);


--
-- Name: project_invitations_invited_user_id_status_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_invitations_invited_user_id_status_created_at_idx ON public.project_invitations USING btree (invited_user_id, status, created_at);


--
-- Name: project_invitations_pending_email_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX project_invitations_pending_email_key ON public.project_invitations USING btree (project_id, lower((email)::text)) WHERE ((status)::text = 'PENDING'::text);


--
-- Name: project_invitations_pending_user_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX project_invitations_pending_user_key ON public.project_invitations USING btree (project_id, invited_user_id) WHERE (((status)::text = 'PENDING'::text) AND (invited_user_id IS NOT NULL));


--
-- Name: project_invitations_project_id_status_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_invitations_project_id_status_created_at_idx ON public.project_invitations USING btree (project_id, status, created_at);


--
-- Name: project_invitations_token_hash_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX project_invitations_token_hash_key ON public.project_invitations USING btree (token_hash) WHERE (token_hash IS NOT NULL);


--
-- Name: project_limitation_sources_evidence_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_limitation_sources_evidence_idx ON public.project_limitation_sources USING btree (project_id, evidence_item_id);


--
-- Name: project_limitations_gap_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_limitations_gap_idx ON public.project_limitations USING btree (gap_id) WHERE (gap_id IS NOT NULL);


--
-- Name: project_limitations_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_limitations_status_idx ON public.project_limitations USING btree (project_id, status, updated_at);


--
-- Name: project_matrix_criteria_active_label_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX project_matrix_criteria_active_label_idx ON public.project_matrix_criteria USING btree (project_id, lower((label)::text)) WHERE (archived_at IS NULL);


--
-- Name: project_matrix_criteria_position_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_matrix_criteria_position_idx ON public.project_matrix_criteria USING btree (project_id, "position");


--
-- Name: project_members_one_active_owner_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX project_members_one_active_owner_key ON public.project_members USING btree (project_id) WHERE (((role)::text = 'OWNER'::text) AND ((status)::text = 'ACTIVE'::text));


--
-- Name: project_members_project_id_user_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX project_members_project_id_user_id_key ON public.project_members USING btree (project_id, user_id);


--
-- Name: project_members_user_id_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_members_user_id_status_idx ON public.project_members USING btree (user_id, status);


--
-- Name: project_membership_periods_project_id_joined_at_left_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_membership_periods_project_id_joined_at_left_at_idx ON public.project_membership_periods USING btree (project_id, joined_at, left_at);


--
-- Name: project_membership_periods_project_id_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_membership_periods_project_id_user_id_idx ON public.project_membership_periods USING btree (project_id, user_id);


--
-- Name: project_milestones_list_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_milestones_list_idx ON public.project_milestones USING btree (project_id, status, due_at);


--
-- Name: project_paper_files_source_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_paper_files_source_idx ON public.project_paper_files USING btree (project_id, paper_id);


--
-- Name: project_papers_paper_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_papers_paper_id_idx ON public.project_papers USING btree (paper_id);


--
-- Name: project_papers_project_id_paper_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX project_papers_project_id_paper_id_key ON public.project_papers USING btree (project_id, paper_id);


--
-- Name: project_papers_project_id_screening_status_reading_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_papers_project_id_screening_status_reading_status_idx ON public.project_papers USING btree (project_id, screening_status, reading_status);


--
-- Name: project_screening_reviewer_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_screening_reviewer_idx ON public.project_screening_decisions USING btree (project_id, reviewer_id, decision);


--
-- Name: project_tasks_assignee_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_tasks_assignee_idx ON public.project_tasks USING btree (project_id, assignee_id, updated_at);


--
-- Name: project_tasks_board_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_tasks_board_idx ON public.project_tasks USING btree (project_id, deleted_at, status, sort_order, id);


--
-- Name: project_tasks_list_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_tasks_list_idx ON public.project_tasks USING btree (project_id, deleted_at, status, due_at);


--
-- Name: project_tasks_parent_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_tasks_parent_idx ON public.project_tasks USING btree (project_id, parent_task_id, deleted_at);


--
-- Name: project_team_message_reads_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_team_message_reads_user_id_idx ON public.project_team_message_reads USING btree (user_id);


--
-- Name: project_team_messages_client_key_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX project_team_messages_client_key_unique ON public.project_team_messages USING btree (project_id, sender_id, client_key);


--
-- Name: project_team_messages_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX project_team_messages_legacy_mongo_id_key ON public.project_team_messages USING btree (legacy_mongo_id);


--
-- Name: project_team_messages_project_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_team_messages_project_id_created_at_idx ON public.project_team_messages USING btree (project_id, created_at);


--
-- Name: project_team_messages_project_id_is_deleted_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_team_messages_project_id_is_deleted_created_at_idx ON public.project_team_messages USING btree (project_id, is_deleted, created_at);


--
-- Name: project_team_messages_sender_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_team_messages_sender_id_idx ON public.project_team_messages USING btree (sender_id);


--
-- Name: project_team_messages_thread_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_team_messages_thread_idx ON public.project_team_messages USING btree (thread_id, created_at, id);


--
-- Name: project_trend_snapshots_project_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_trend_snapshots_project_id_created_at_idx ON public.project_trend_snapshots USING btree (project_id, created_at);


--
-- Name: project_workspace_comments_list_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_workspace_comments_list_idx ON public.project_workspace_comments USING btree (project_id, target_kind, target_id, created_at);


--
-- Name: project_workspace_revisions_list_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_workspace_revisions_list_idx ON public.project_workspace_revisions USING btree (project_id, entity_kind, entity_id, created_at);


--
-- Name: projects_created_by_id_creation_key_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX projects_created_by_id_creation_key_key ON public.projects USING btree (created_by_id, creation_key);


--
-- Name: projects_deleted_at_purge_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX projects_deleted_at_purge_at_idx ON public.projects USING btree (deleted_at, purge_at);


--
-- Name: projects_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX projects_legacy_mongo_id_key ON public.projects USING btree (legacy_mongo_id);


--
-- Name: projects_mentorship_discovery_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX projects_mentorship_discovery_idx ON public.projects USING btree (mentorship_discovery, status, id);


--
-- Name: projects_owner_id_deleted_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX projects_owner_id_deleted_at_idx ON public.projects USING btree (owner_id, deleted_at);


--
-- Name: projects_owner_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX projects_owner_id_idx ON public.projects USING btree (owner_id);


--
-- Name: projects_status_visibility_updated_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX projects_status_visibility_updated_at_idx ON public.projects USING btree (status, visibility, updated_at);


--
-- Name: quality_evaluations_gap_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX quality_evaluations_gap_id_idx ON public.quality_evaluations USING btree (gap_id);


--
-- Name: quality_evaluations_gap_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX quality_evaluations_gap_unique ON public.quality_evaluations USING btree (gap_id) WHERE (gap_id IS NOT NULL);


--
-- Name: quality_evaluations_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX quality_evaluations_legacy_mongo_id_key ON public.quality_evaluations USING btree (legacy_mongo_id);


--
-- Name: quality_evaluations_paper_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX quality_evaluations_paper_id_idx ON public.quality_evaluations USING btree (paper_id);


--
-- Name: quality_evaluations_paper_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX quality_evaluations_paper_unique ON public.quality_evaluations USING btree (paper_id) WHERE (paper_id IS NOT NULL);


--
-- Name: quality_evaluations_report_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX quality_evaluations_report_id_idx ON public.quality_evaluations USING btree (report_id);


--
-- Name: quality_evaluations_report_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX quality_evaluations_report_unique ON public.quality_evaluations USING btree (report_id) WHERE (report_id IS NOT NULL);


--
-- Name: quality_project_assessments_paper_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX quality_project_assessments_paper_id_idx ON public.quality_project_assessments USING btree (paper_id);


--
-- Name: quality_project_assessments_project_id_paper_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX quality_project_assessments_project_id_paper_id_key ON public.quality_project_assessments USING btree (project_id, paper_id);


--
-- Name: rag_queries_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX rag_queries_legacy_mongo_id_key ON public.rag_queries USING btree (legacy_mongo_id);


--
-- Name: rag_queries_report_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX rag_queries_report_id_idx ON public.rag_queries USING btree (report_id);


--
-- Name: rag_queries_user_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX rag_queries_user_id_created_at_idx ON public.rag_queries USING btree (user_id, created_at);


--
-- Name: rag_query_results_paper_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX rag_query_results_paper_id_idx ON public.rag_query_results USING btree (paper_id);


--
-- Name: rag_query_results_query_id_rank_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX rag_query_results_query_id_rank_key ON public.rag_query_results USING btree (query_id, rank);


--
-- Name: recruitment_applications_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX recruitment_applications_legacy_mongo_id_key ON public.recruitment_applications USING btree (legacy_mongo_id);


--
-- Name: recruitment_applications_opening_id_applicant_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX recruitment_applications_opening_id_applicant_id_key ON public.recruitment_applications USING btree (opening_id, applicant_id);


--
-- Name: recruitment_applications_opening_id_status_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX recruitment_applications_opening_id_status_created_at_idx ON public.recruitment_applications USING btree (opening_id, status, created_at);


--
-- Name: recruitment_applications_project_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX recruitment_applications_project_id_idx ON public.recruitment_applications USING btree (project_id);


--
-- Name: recruitment_openings_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX recruitment_openings_legacy_mongo_id_key ON public.recruitment_openings USING btree (legacy_mongo_id);


--
-- Name: recruitment_openings_project_id_status_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX recruitment_openings_project_id_status_created_at_idx ON public.recruitment_openings USING btree (project_id, status, created_at);


--
-- Name: refresh_tokens_expires_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX refresh_tokens_expires_at_idx ON public.refresh_tokens USING btree (expires_at);


--
-- Name: refresh_tokens_family_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX refresh_tokens_family_id_idx ON public.refresh_tokens USING btree (family_id);


--
-- Name: refresh_tokens_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX refresh_tokens_legacy_mongo_id_key ON public.refresh_tokens USING btree (legacy_mongo_id);


--
-- Name: refresh_tokens_token_hash_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX refresh_tokens_token_hash_idx ON public.refresh_tokens USING btree (token_hash);


--
-- Name: refresh_tokens_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX refresh_tokens_user_id_idx ON public.refresh_tokens USING btree (user_id);


--
-- Name: report_papers_paper_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX report_papers_paper_id_idx ON public.report_papers USING btree (paper_id);


--
-- Name: reports_cache_key_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reports_cache_key_idx ON public.reports USING btree (cache_key);


--
-- Name: reports_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX reports_legacy_mongo_id_key ON public.reports USING btree (legacy_mongo_id);


--
-- Name: reports_project_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reports_project_id_idx ON public.reports USING btree (project_id);


--
-- Name: reports_status_updated_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reports_status_updated_at_idx ON public.reports USING btree (status, updated_at);


--
-- Name: reports_user_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reports_user_id_created_at_idx ON public.reports USING btree (user_id, created_at);


--
-- Name: research_contribution_project_source_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX research_contribution_project_source_unique ON public.research_contributions USING btree (source_project_contribution_id, contribution_type) WHERE (source_project_contribution_id IS NOT NULL);


--
-- Name: research_contributions_contributor_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX research_contributions_contributor_id_created_at_idx ON public.research_contributions USING btree (contributor_id, created_at);


--
-- Name: research_contributions_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX research_contributions_legacy_mongo_id_key ON public.research_contributions USING btree (legacy_mongo_id);


--
-- Name: research_contributions_project_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX research_contributions_project_id_idx ON public.research_contributions USING btree (project_id);


--
-- Name: research_contributions_source_project_contribution_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX research_contributions_source_project_contribution_id_idx ON public.research_contributions USING btree (source_project_contribution_id);


--
-- Name: research_contributions_source_review_assignment_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX research_contributions_source_review_assignment_id_key ON public.research_contributions USING btree (source_review_assignment_id);


--
-- Name: research_contributions_submission_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX research_contributions_submission_id_idx ON public.research_contributions USING btree (submission_id);


--
-- Name: research_evidence_events_actor_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX research_evidence_events_actor_id_created_at_idx ON public.research_evidence_events USING btree (actor_id, created_at DESC);


--
-- Name: research_evidence_events_project_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX research_evidence_events_project_id_created_at_idx ON public.research_evidence_events USING btree (project_id, created_at DESC);


--
-- Name: research_evidence_events_project_id_event_type_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX research_evidence_events_project_id_event_type_created_at_idx ON public.research_evidence_events USING btree (project_id, event_type, created_at DESC);


--
-- Name: research_gap_papers_paper_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX research_gap_papers_paper_id_idx ON public.research_gap_papers USING btree (paper_id);


--
-- Name: research_gaps_analysis_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX research_gaps_analysis_id_idx ON public.research_gaps USING btree (analysis_id);


--
-- Name: research_gaps_closure_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX research_gaps_closure_status_idx ON public.research_gaps USING btree (closure_status);


--
-- Name: research_gaps_corpus_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX research_gaps_corpus_id_idx ON public.research_gaps USING btree (corpus_id);


--
-- Name: research_gaps_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX research_gaps_legacy_mongo_id_key ON public.research_gaps USING btree (legacy_mongo_id);


--
-- Name: research_gaps_normalized_topic_confidence_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX research_gaps_normalized_topic_confidence_idx ON public.research_gaps USING btree (normalized_topic, confidence);


--
-- Name: research_gaps_project_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX research_gaps_project_id_idx ON public.research_gaps USING btree (project_id);


--
-- Name: research_gaps_status_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX research_gaps_status_created_at_idx ON public.research_gaps USING btree (status, created_at);


--
-- Name: research_gaps_user_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX research_gaps_user_id_created_at_idx ON public.research_gaps USING btree (user_id, created_at);


--
-- Name: research_gaps_validation_status_gap_type_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX research_gaps_validation_status_gap_type_created_at_idx ON public.research_gaps USING btree (validation_status, gap_type, created_at);


--
-- Name: research_integrity_cases_project_kind_status_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX research_integrity_cases_project_kind_status_created_idx ON public.research_integrity_cases USING btree (project_id, kind, status, created_at DESC);


--
-- Name: research_integrity_cases_reporter_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX research_integrity_cases_reporter_created_idx ON public.research_integrity_cases USING btree (reporter_id, created_at DESC);


--
-- Name: research_integrity_events_case_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX research_integrity_events_case_id_created_at_idx ON public.research_integrity_events USING btree (case_id, created_at);


--
-- Name: research_integrity_events_project_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX research_integrity_events_project_id_created_at_idx ON public.research_integrity_events USING btree (project_id, created_at DESC);


--
-- Name: research_topics_aliases_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX research_topics_aliases_idx ON public.research_topics USING gin (aliases);


--
-- Name: research_topics_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX research_topics_legacy_mongo_id_key ON public.research_topics USING btree (legacy_mongo_id);


--
-- Name: research_topics_level_openalex_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX research_topics_level_openalex_id_key ON public.research_topics USING btree (level, openalex_id);


--
-- Name: research_topics_level_status_paper_count_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX research_topics_level_status_paper_count_idx ON public.research_topics USING btree (level, status, paper_count);


--
-- Name: research_topics_openalex_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX research_topics_openalex_id_idx ON public.research_topics USING btree (openalex_id);


--
-- Name: research_topics_parent_topic_id_topic_name_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX research_topics_parent_topic_id_topic_name_idx ON public.research_topics USING btree (parent_topic_id, topic_name);


--
-- Name: research_topics_topic_name_trgm_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX research_topics_topic_name_trgm_idx ON public.research_topics USING gin (lower(topic_name) public.gin_trgm_ops);


--
-- Name: review_conflicts_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX review_conflicts_legacy_mongo_id_key ON public.review_conflicts USING btree (legacy_mongo_id);


--
-- Name: review_conflicts_submission_id_reviewer_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX review_conflicts_submission_id_reviewer_id_key ON public.review_conflicts USING btree (submission_id, reviewer_id);


--
-- Name: review_criteria_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX review_criteria_legacy_mongo_id_key ON public.review_criteria USING btree (legacy_mongo_id);


--
-- Name: review_criteria_version_id_key_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX review_criteria_version_id_key_key ON public.review_criteria USING btree (version_id, key);


--
-- Name: review_criteria_version_id_order_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX review_criteria_version_id_order_idx ON public.review_criteria USING btree (version_id, "order");


--
-- Name: review_criterion_levels_criterion_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX review_criterion_levels_criterion_id_idx ON public.review_criterion_levels USING btree (criterion_id);


--
-- Name: review_criterion_levels_criterion_id_position_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX review_criterion_levels_criterion_id_position_key ON public.review_criterion_levels USING btree (criterion_id, "position");


--
-- Name: review_requests_project_id_status_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX review_requests_project_id_status_created_at_idx ON public.review_requests USING btree (project_id, status, created_at);


--
-- Name: review_requests_requester_id_status_updated_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX review_requests_requester_id_status_updated_at_idx ON public.review_requests USING btree (requester_id, status, updated_at);


--
-- Name: review_requests_submission_id_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX review_requests_submission_id_status_idx ON public.review_requests USING btree (submission_id, status);


--
-- Name: review_requests_template_version_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX review_requests_template_version_id_idx ON public.review_requests USING btree (template_version_id);


--
-- Name: review_responses_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX review_responses_legacy_mongo_id_key ON public.review_responses USING btree (legacy_mongo_id);


--
-- Name: review_responses_review_id_criterion_key_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX review_responses_review_id_criterion_key_key ON public.review_responses USING btree (review_id, criterion_key);


--
-- Name: review_revision_items_review_id_position_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX review_revision_items_review_id_position_key ON public.review_revision_items USING btree (review_id, "position");


--
-- Name: review_revision_items_review_id_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX review_revision_items_review_id_status_idx ON public.review_revision_items USING btree (review_id, status);


--
-- Name: review_revision_responses_revision_item_id_submission_revision_; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX review_revision_responses_revision_item_id_submission_revision_ ON public.review_revision_responses USING btree (revision_item_id, submission_revision_id);


--
-- Name: review_revision_responses_submission_revision_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX review_revision_responses_submission_revision_id_idx ON public.review_revision_responses USING btree (submission_revision_id);


--
-- Name: review_template_versions_template_id_status_version_number_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX review_template_versions_template_id_status_version_number_idx ON public.review_template_versions USING btree (template_id, status, version_number);


--
-- Name: review_template_versions_template_id_version_number_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX review_template_versions_template_id_version_number_key ON public.review_template_versions USING btree (template_id, version_number);


--
-- Name: review_templates_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX review_templates_legacy_mongo_id_key ON public.review_templates USING btree (legacy_mongo_id);


--
-- Name: review_templates_source_owner_id_project_id_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX review_templates_source_owner_id_project_id_status_idx ON public.review_templates USING btree (source, owner_id, project_id, status);


--
-- Name: review_templates_submission_type_active_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX review_templates_submission_type_active_idx ON public.review_templates USING btree (submission_type, active);


--
-- Name: reviewer_assignments_anonymous_code_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX reviewer_assignments_anonymous_code_key ON public.reviewer_assignments USING btree (anonymous_code);


--
-- Name: reviewer_assignments_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX reviewer_assignments_legacy_mongo_id_key ON public.reviewer_assignments USING btree (legacy_mongo_id);


--
-- Name: reviewer_assignments_mentor_access_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reviewer_assignments_mentor_access_id_idx ON public.reviewer_assignments USING btree (mentor_access_id);


--
-- Name: reviewer_assignments_review_request_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX reviewer_assignments_review_request_id_key ON public.reviewer_assignments USING btree (review_request_id);


--
-- Name: reviewer_assignments_reviewer_id_status_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reviewer_assignments_reviewer_id_status_created_at_idx ON public.reviewer_assignments USING btree (reviewer_id, status, created_at);


--
-- Name: reviewer_assignments_submission_id_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reviewer_assignments_submission_id_status_idx ON public.reviewer_assignments USING btree (submission_id, status);


--
-- Name: screening_adjudication_cases_project_id_round_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX screening_adjudication_cases_project_id_round_id_created_at_idx ON public.screening_adjudication_cases USING btree (project_id, round_id, created_at);


--
-- Name: screening_adjudication_invitations_project_id_user_id_status_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX screening_adjudication_invitations_project_id_user_id_status_id ON public.screening_adjudication_invitations USING btree (project_id, user_id, status);


--
-- Name: screening_adjudication_one_active; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX screening_adjudication_one_active ON public.screening_adjudication_cases USING btree (round_id) WHERE active;


--
-- Name: screening_adjudication_one_invitation; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX screening_adjudication_one_invitation ON public.screening_adjudication_invitations USING btree (case_id) WHERE ((status)::text = ANY ((ARRAY['SENT'::character varying, 'ACCEPTED'::character varying, 'ASSIGNED'::character varying])::text[]));


--
-- Name: screening_adjudication_one_open_report; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX screening_adjudication_one_open_report ON public.screening_adjudication_conflicts USING btree (invitation_id, reported_by_id) WHERE (resolved_at IS NULL);


--
-- Name: screening_ai_suggestions_project_id_round_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX screening_ai_suggestions_project_id_round_id_created_at_idx ON public.screening_ai_suggestions USING btree (project_id, round_id, created_at);


--
-- Name: screening_ai_suggestions_status_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX screening_ai_suggestions_status_created_at_idx ON public.screening_ai_suggestions USING btree (status, created_at);


--
-- Name: screening_assignments_project_id_reviewer_id_active_submitted_a; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX screening_assignments_project_id_reviewer_id_active_submitted_a ON public.screening_assignments USING btree (project_id, reviewer_id, active, submitted_at);


--
-- Name: screening_audit_project_id_round_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX screening_audit_project_id_round_id_created_at_idx ON public.screening_audit USING btree (project_id, round_id, created_at);


--
-- Name: screening_claim_expiry_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX screening_claim_expiry_idx ON public.screening_assignments USING btree (project_id, due_at) WHERE (active AND (submitted_at IS NULL) AND (due_at IS NOT NULL));


--
-- Name: screening_consensus_confirmation_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX screening_consensus_confirmation_unique ON public.screening_audit USING btree (round_id, actor_id, ((details ->> 'startedAt'::text))) WHERE ((type)::text = 'CONSENSUS_CONFIRMED'::text);


--
-- Name: screening_consensus_due_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX screening_consensus_due_idx ON public.screening_rounds USING btree (consensus_deadline) WHERE (active AND ((status)::text = ANY ((ARRAY['CONSENSUS_REQUIRED'::character varying, 'CONSENSUS_IN_PROGRESS'::character varying])::text[])));


--
-- Name: screening_final_decisions_project_id_round_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX screening_final_decisions_project_id_round_id_created_at_idx ON public.screening_final_decisions USING btree (project_id, round_id, created_at);


--
-- Name: screening_obligation_events_obligation_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX screening_obligation_events_obligation_id_created_at_idx ON public.screening_obligation_events USING btree (obligation_id, created_at);


--
-- Name: screening_obligation_one_active_action; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX screening_obligation_one_active_action ON public.screening_obligations USING btree (round_id, assignee_id, action_type) WHERE (ended_at IS NULL);


--
-- Name: screening_obligations_project_id_assignee_id_status_updated_at_; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX screening_obligations_project_id_assignee_id_status_updated_at_ ON public.screening_obligations USING btree (project_id, assignee_id, status, updated_at);


--
-- Name: screening_reviews_project_id_assignment_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX screening_reviews_project_id_assignment_id_idx ON public.screening_reviews USING btree (project_id, assignment_id);


--
-- Name: screening_rounds_current; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX screening_rounds_current ON public.screening_rounds USING btree (project_id, paper_id) WHERE active;


--
-- Name: screening_rounds_project_id_active_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX screening_rounds_project_id_active_status_idx ON public.screening_rounds USING btree (project_id, active, status);


--
-- Name: search_logs_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX search_logs_created_at_idx ON public.search_logs USING btree (created_at);


--
-- Name: search_logs_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX search_logs_legacy_mongo_id_key ON public.search_logs USING btree (legacy_mongo_id);


--
-- Name: search_logs_user_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX search_logs_user_id_created_at_idx ON public.search_logs USING btree (user_id, created_at);


--
-- Name: section_revisions_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX section_revisions_legacy_mongo_id_key ON public.section_revisions USING btree (legacy_mongo_id);


--
-- Name: section_revisions_section_id_version_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX section_revisions_section_id_version_key ON public.section_revisions USING btree (section_id, version);


--
-- Name: section_revisions_workspace_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX section_revisions_workspace_id_idx ON public.section_revisions USING btree (workspace_id);


--
-- Name: submission_authors_submission_id_position_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX submission_authors_submission_id_position_key ON public.submission_authors USING btree (submission_id, "position");


--
-- Name: submission_authors_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX submission_authors_user_id_idx ON public.submission_authors USING btree (user_id);


--
-- Name: submission_declared_conflicts_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX submission_declared_conflicts_user_id_idx ON public.submission_declared_conflicts USING btree (user_id);


--
-- Name: submission_revisions_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX submission_revisions_legacy_mongo_id_key ON public.submission_revisions USING btree (legacy_mongo_id);


--
-- Name: submission_revisions_manuscript_snapshot_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX submission_revisions_manuscript_snapshot_id_idx ON public.submission_revisions USING btree (manuscript_snapshot_id);


--
-- Name: submission_revisions_submission_id_revision_number_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX submission_revisions_submission_id_revision_number_key ON public.submission_revisions USING btree (submission_id, revision_number);


--
-- Name: submission_revisions_uploaded_by_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX submission_revisions_uploaded_by_id_idx ON public.submission_revisions USING btree (uploaded_by_id);


--
-- Name: submissions_created_by_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX submissions_created_by_id_idx ON public.submissions USING btree (created_by_id);


--
-- Name: submissions_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX submissions_legacy_mongo_id_key ON public.submissions USING btree (legacy_mongo_id);


--
-- Name: submissions_project_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX submissions_project_id_created_at_idx ON public.submissions USING btree (project_id, created_at);


--
-- Name: submissions_review_scope_key_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX submissions_review_scope_key_key ON public.submissions USING btree (review_scope_key);


--
-- Name: submissions_source_manuscript_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX submissions_source_manuscript_id_key ON public.submissions USING btree (source_manuscript_id);


--
-- Name: submissions_source_report_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX submissions_source_report_id_key ON public.submissions USING btree (source_report_id);


--
-- Name: submissions_status_submission_type_research_field_created_a_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX submissions_status_submission_type_research_field_created_a_idx ON public.submissions USING btree (status, submission_type, research_field, created_at);


--
-- Name: tag_rules_keyword_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tag_rules_keyword_id_idx ON public.tag_rules USING btree (keyword_id);


--
-- Name: tag_rules_keyword_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX tag_rules_keyword_unique ON public.tag_rules USING btree (tag_id, keyword_id) WHERE (keyword_id IS NOT NULL);


--
-- Name: tag_rules_research_topic_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tag_rules_research_topic_id_idx ON public.tag_rules USING btree (research_topic_id);


--
-- Name: tag_rules_tag_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tag_rules_tag_id_idx ON public.tag_rules USING btree (tag_id);


--
-- Name: tag_rules_topic_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX tag_rules_topic_unique ON public.tag_rules USING btree (tag_id, research_topic_id) WHERE (research_topic_id IS NOT NULL);


--
-- Name: tag_suggestions_created_tag_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tag_suggestions_created_tag_id_idx ON public.tag_suggestions USING btree (created_tag_id);


--
-- Name: tag_suggestions_keyword_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tag_suggestions_keyword_id_idx ON public.tag_suggestions USING btree (keyword_id);


--
-- Name: tag_suggestions_overlap_tag_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tag_suggestions_overlap_tag_id_idx ON public.tag_suggestions USING btree (overlap_tag_id);


--
-- Name: tag_suggestions_research_topic_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tag_suggestions_research_topic_id_idx ON public.tag_suggestions USING btree (research_topic_id);


--
-- Name: tag_suggestions_status_score_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tag_suggestions_status_score_idx ON public.tag_suggestions USING btree (status, score DESC);


--
-- Name: tag_suggestions_target_key_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX tag_suggestions_target_key_key ON public.tag_suggestions USING btree (target_key);


--
-- Name: tags_slug_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX tags_slug_key ON public.tags USING btree (slug);


--
-- Name: tags_status_name_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tags_status_name_idx ON public.tags USING btree (status, name);


--
-- Name: topic_backfill_runs_active_target_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX topic_backfill_runs_active_target_key ON public.topic_backfill_runs USING btree (target_kind, target_id) WHERE ((state)::text = ANY ((ARRAY['queued'::character varying, 'running'::character varying])::text[]));


--
-- Name: topic_backfill_runs_requested_by_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX topic_backfill_runs_requested_by_id_idx ON public.topic_backfill_runs USING btree (requested_by_id);


--
-- Name: topic_backfill_runs_state_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX topic_backfill_runs_state_created_at_idx ON public.topic_backfill_runs USING btree (state, created_at);


--
-- Name: topic_backfill_runs_target_kind_target_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX topic_backfill_runs_target_kind_target_id_created_at_idx ON public.topic_backfill_runs USING btree (target_kind, target_id, created_at DESC);


--
-- Name: topic_backfill_runs_trigger_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX topic_backfill_runs_trigger_created_at_idx ON public.topic_backfill_runs USING btree (trigger, created_at);


--
-- Name: topic_watches_created_by_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX topic_watches_created_by_id_idx ON public.topic_watches USING btree (created_by_id);


--
-- Name: topic_watches_enabled_last_run_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX topic_watches_enabled_last_run_at_idx ON public.topic_watches USING btree (enabled, last_run_at);


--
-- Name: topic_watches_target_kind_target_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX topic_watches_target_kind_target_id_key ON public.topic_watches USING btree (target_kind, target_id);


--
-- Name: trend_explanations_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX trend_explanations_legacy_mongo_id_key ON public.trend_explanations USING btree (legacy_mongo_id);


--
-- Name: trend_explanations_user_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX trend_explanations_user_id_created_at_idx ON public.trend_explanations USING btree (user_id, created_at);


--
-- Name: trend_explanations_user_id_topic_scope_hash_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX trend_explanations_user_id_topic_scope_hash_created_at_idx ON public.trend_explanations USING btree (user_id, topic, scope_hash, created_at);


--
-- Name: trend_topic_follows_last_checked_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX trend_topic_follows_last_checked_at_idx ON public.trend_topic_follows USING btree (last_checked_at);


--
-- Name: trend_topic_follows_user_id_topic_key_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX trend_topic_follows_user_id_topic_key_key ON public.trend_topic_follows USING btree (user_id, topic_key);


--
-- Name: trusted_institution_domains_domain_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX trusted_institution_domains_domain_key ON public.institution_domains USING btree (domain);


--
-- Name: trusted_institution_domains_institution_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX trusted_institution_domains_institution_id_idx ON public.institution_domains USING btree (institution_id);


--
-- Name: trusted_institutions_is_active_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX trusted_institutions_is_active_idx ON public.institutions USING btree (is_active);


--
-- Name: trusted_institutions_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX trusted_institutions_legacy_mongo_id_key ON public.institutions USING btree (legacy_mongo_id);


--
-- Name: trusted_institutions_ror_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX trusted_institutions_ror_id_idx ON public.institutions USING btree (ror_id);


--
-- Name: user_ai_connections_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX user_ai_connections_user_id_idx ON public.user_ai_connections USING btree (user_id);


--
-- Name: user_capabilities_capability_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX user_capabilities_capability_status_idx ON public.user_capabilities USING btree (capability, status);


--
-- Name: user_display_name_changes_user_id_changed_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX user_display_name_changes_user_id_changed_at_idx ON public.user_display_name_changes USING btree (user_id, changed_at);


--
-- Name: user_emails_normalized_email_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX user_emails_normalized_email_key ON public.user_emails USING btree (normalized_email);


--
-- Name: user_emails_one_primary_per_user; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX user_emails_one_primary_per_user ON public.user_emails USING btree (user_id) WHERE (is_primary = true);


--
-- Name: user_emails_user_id_verified_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX user_emails_user_id_verified_at_idx ON public.user_emails USING btree (user_id, verified_at);


--
-- Name: user_ratings_gap_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX user_ratings_gap_id_idx ON public.user_ratings USING btree (gap_id);


--
-- Name: user_ratings_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX user_ratings_legacy_mongo_id_key ON public.user_ratings USING btree (legacy_mongo_id);


--
-- Name: user_ratings_paper_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX user_ratings_paper_id_idx ON public.user_ratings USING btree (paper_id);


--
-- Name: user_ratings_report_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX user_ratings_report_id_idx ON public.user_ratings USING btree (report_id);


--
-- Name: user_ratings_user_gap_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX user_ratings_user_gap_unique ON public.user_ratings USING btree (user_id, gap_id) WHERE (gap_id IS NOT NULL);


--
-- Name: user_ratings_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX user_ratings_user_id_idx ON public.user_ratings USING btree (user_id);


--
-- Name: user_ratings_user_paper_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX user_ratings_user_paper_unique ON public.user_ratings USING btree (user_id, paper_id) WHERE (paper_id IS NOT NULL);


--
-- Name: user_ratings_user_report_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX user_ratings_user_report_unique ON public.user_ratings USING btree (user_id, report_id) WHERE (report_id IS NOT NULL);


--
-- Name: users_account_status_changed_by_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX users_account_status_changed_by_id_idx ON public.users USING btree (account_status_changed_by_id);


--
-- Name: users_email_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX users_email_key ON public.users USING btree (email);


--
-- Name: users_google_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX users_google_id_key ON public.users USING btree (google_id);


--
-- Name: users_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX users_legacy_mongo_id_key ON public.users USING btree (legacy_mongo_id);


--
-- Name: users_role_is_active_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX users_role_is_active_idx ON public.users USING btree (role, is_active);


--
-- Name: users_system_role_account_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX users_system_role_account_status_idx ON public.users USING btree (system_role, account_status);


--
-- Name: verification_evidence_one_active_affiliation; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX verification_evidence_one_active_affiliation ON public.verification_evidence USING btree (user_id) WHERE (((verification_type)::text = 'AFFILIATION'::text) AND ((status)::text = ANY ((ARRAY['PENDING'::character varying, 'NEEDS_MORE_INFORMATION'::character varying])::text[])) AND (superseded_at IS NULL));


--
-- Name: verification_evidence_one_active_request_per_user_type; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX verification_evidence_one_active_request_per_user_type ON public.verification_evidence USING btree (user_id, verification_type) WHERE (((verification_type)::text = ANY ((ARRAY['POSITION'::character varying, 'AFFILIATION'::character varying])::text[])) AND ((status)::text = 'PENDING'::text));


--
-- Name: verification_evidence_status_submitted_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX verification_evidence_status_submitted_at_idx ON public.verification_evidence USING btree (status, submitted_at);


--
-- Name: verification_evidence_type_status_submitted_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX verification_evidence_type_status_submitted_at_idx ON public.verification_evidence USING btree (verification_type, status, submitted_at);


--
-- Name: verification_evidence_uploads_user_id_expires_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX verification_evidence_uploads_user_id_expires_at_idx ON public.verification_evidence_uploads USING btree (user_id, expires_at);


--
-- Name: verification_evidence_user_id_submission_key_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX verification_evidence_user_id_submission_key_key ON public.verification_evidence USING btree (user_id, submission_key);


--
-- Name: verification_evidence_user_type_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX verification_evidence_user_type_status_idx ON public.verification_evidence USING btree (user_id, verification_type, status);


--
-- Name: verification_request_lineage_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX verification_request_lineage_idx ON public.verification_evidence USING btree (previous_request_id);


--
-- Name: verification_source_lineage_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX verification_source_lineage_idx ON public.verification_evidence_sources USING btree (previous_source_id);


--
-- Name: workspace_comments_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX workspace_comments_legacy_mongo_id_key ON public.workspace_comments USING btree (legacy_mongo_id);


--
-- Name: workspace_comments_workspace_id_section_id_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX workspace_comments_workspace_id_section_id_created_at_idx ON public.workspace_comments USING btree (workspace_id, section_id, created_at);


--
-- Name: workspace_sections_legacy_mongo_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX workspace_sections_legacy_mongo_id_key ON public.workspace_sections USING btree (legacy_mongo_id);


--
-- Name: workspace_sections_workspace_id_order_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX workspace_sections_workspace_id_order_created_at_idx ON public.workspace_sections USING btree (workspace_id, "order", created_at);


--
-- Name: allocation_approvals allocation_approval_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER allocation_approval_immutable BEFORE DELETE OR UPDATE ON public.allocation_approvals FOR EACH ROW EXECUTE FUNCTION public.immutable_contribution_history();


--
-- Name: allocation_revisions allocation_consensus_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER allocation_consensus_guard BEFORE UPDATE ON public.allocation_revisions FOR EACH ROW EXECUTE FUNCTION public.validate_allocation_consensus();


--
-- Name: allocation_approvals allocation_decision_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER allocation_decision_guard BEFORE INSERT ON public.allocation_approvals FOR EACH ROW EXECUTE FUNCTION public.validate_allocation_decision();


--
-- Name: allocation_revisions allocation_lifecycle_boundary; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER allocation_lifecycle_boundary BEFORE INSERT OR UPDATE ON public.allocation_revisions FOR EACH ROW EXECUTE FUNCTION public.enforce_allocation_lifecycle_boundary();


--
-- Name: allocation_periods allocation_period_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER allocation_period_immutable BEFORE DELETE OR UPDATE ON public.allocation_periods FOR EACH ROW EXECUTE FUNCTION public.immutable_contribution_history();


--
-- Name: allocation_revisions allocation_revision_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER allocation_revision_immutable BEFORE DELETE OR UPDATE ON public.allocation_revisions FOR EACH ROW EXECUTE FUNCTION public.immutable_allocation_revision();


--
-- Name: allocation_shares allocation_share_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER allocation_share_immutable BEFORE INSERT OR DELETE OR UPDATE ON public.allocation_shares FOR EACH ROW EXECUTE FUNCTION public.protect_allocation_share();


--
-- Name: audit_logs audit_logs_prevent_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER audit_logs_prevent_update BEFORE UPDATE ON public.audit_logs FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_row_mutation();


--
-- Name: contribution_evaluation_decisions contribution_evaluation_decision_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER contribution_evaluation_decision_immutable BEFORE DELETE OR UPDATE ON public.contribution_evaluation_decisions FOR EACH ROW EXECUTE FUNCTION public.immutable_contribution_history();


--
-- Name: contribution_evaluation_decisions contribution_evaluation_freshness; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER contribution_evaluation_freshness AFTER INSERT OR DELETE OR UPDATE ON public.contribution_evaluation_decisions FOR EACH ROW EXECUTE FUNCTION public.bump_contribution_evaluation_version();


--
-- Name: contribution_evaluation_rules contribution_evaluation_freshness; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER contribution_evaluation_freshness AFTER INSERT OR DELETE OR UPDATE ON public.contribution_evaluation_rules FOR EACH ROW EXECUTE FUNCTION public.bump_contribution_evaluation_version();


--
-- Name: contribution_outcome_evaluations contribution_evaluation_freshness; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER contribution_evaluation_freshness AFTER INSERT OR DELETE OR UPDATE ON public.contribution_outcome_evaluations FOR EACH ROW EXECUTE FUNCTION public.bump_contribution_evaluation_version();


--
-- Name: contribution_outcome_sources contribution_evaluation_freshness; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER contribution_evaluation_freshness AFTER INSERT OR DELETE OR UPDATE ON public.contribution_outcome_sources FOR EACH ROW EXECUTE FUNCTION public.bump_contribution_evaluation_version();


--
-- Name: contribution_outcomes contribution_evaluation_freshness; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER contribution_evaluation_freshness AFTER INSERT OR DELETE OR UPDATE ON public.contribution_outcomes FOR EACH ROW EXECUTE FUNCTION public.bump_contribution_evaluation_version();


--
-- Name: contribution_participants contribution_evaluation_freshness; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER contribution_evaluation_freshness AFTER INSERT OR DELETE OR UPDATE ON public.contribution_participants FOR EACH ROW EXECUTE FUNCTION public.bump_contribution_evaluation_version();


--
-- Name: project_contribution_proposals contribution_evaluation_freshness; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER contribution_evaluation_freshness AFTER INSERT OR DELETE OR UPDATE ON public.project_contribution_proposals FOR EACH ROW EXECUTE FUNCTION public.bump_contribution_evaluation_version();


--
-- Name: project_membership_periods contribution_evaluation_freshness; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER contribution_evaluation_freshness AFTER INSERT OR DELETE OR UPDATE ON public.project_membership_periods FOR EACH ROW EXECUTE FUNCTION public.bump_contribution_evaluation_version();


--
-- Name: contribution_outcome_evaluations contribution_evaluation_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER contribution_evaluation_immutable BEFORE DELETE OR UPDATE ON public.contribution_outcome_evaluations FOR EACH ROW EXECUTE FUNCTION public.immutable_contribution_history();


--
-- Name: contribution_evaluation_snapshots contribution_evaluation_snapshot_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER contribution_evaluation_snapshot_immutable BEFORE DELETE OR UPDATE ON public.contribution_evaluation_snapshots FOR EACH ROW EXECUTE FUNCTION public.immutable_contribution_history();


--
-- Name: project_contribution_history contribution_history_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER contribution_history_immutable BEFORE DELETE OR UPDATE ON public.project_contribution_history FOR EACH ROW EXECUTE FUNCTION public.immutable_contribution_history();


--
-- Name: contribution_reviews contribution_review_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER contribution_review_immutable BEFORE DELETE OR UPDATE ON public.contribution_reviews FOR EACH ROW EXECUTE FUNCTION public.immutable_contribution_history();


--
-- Name: contribution_evaluation_rules contribution_rule_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER contribution_rule_immutable BEFORE DELETE OR UPDATE ON public.contribution_evaluation_rules FOR EACH ROW EXECUTE FUNCTION public.immutable_contribution_history();


--
-- Name: users disabled_account_evidence_cleanup; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER disabled_account_evidence_cleanup AFTER UPDATE OF account_status, is_active ON public.users FOR EACH ROW EXECUTE FUNCTION public.clear_disabled_account_evidence();


--
-- Name: users disabled_account_evidence_entry_notes_cleanup; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER disabled_account_evidence_entry_notes_cleanup AFTER UPDATE OF account_status, is_active ON public.users FOR EACH ROW EXECUTE FUNCTION public.clear_disabled_account_evidence_entry_notes();


--
-- Name: users disabled_account_source_evidence_cleanup; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER disabled_account_source_evidence_cleanup AFTER UPDATE OF account_status, is_active ON public.users FOR EACH ROW EXECUTE FUNCTION public.clear_disabled_account_source_evidence();


--
-- Name: users disabled_account_staged_evidence; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER disabled_account_staged_evidence AFTER UPDATE OF account_status, is_active ON public.users FOR EACH ROW EXECUTE FUNCTION public.invalidate_disabled_account_staged_evidence();


--
-- Name: forum_posts forum_posts_research_community_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER forum_posts_research_community_guard BEFORE INSERT OR UPDATE OF research_community_id ON public.forum_posts FOR EACH ROW EXECUTE FUNCTION public.forum_posts_research_community_guard();


--
-- Name: project_workspace_revisions immutable_analysis_set_delete; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER immutable_analysis_set_delete BEFORE DELETE ON public.project_workspace_revisions FOR EACH ROW EXECUTE FUNCTION public.protect_analysis_set_delete();


--
-- Name: plan_revisions immutable_plan_revision; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER immutable_plan_revision BEFORE UPDATE ON public.plan_revisions FOR EACH ROW EXECUTE FUNCTION public.protect_workspace_revision_update();


--
-- Name: screening_ai_suggestions immutable_screening_ai; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER immutable_screening_ai BEFORE DELETE OR UPDATE ON public.screening_ai_suggestions FOR EACH ROW EXECUTE FUNCTION public.protect_screening_ai_result();


--
-- Name: screening_audit immutable_screening_audit; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER immutable_screening_audit BEFORE DELETE OR UPDATE ON public.screening_audit FOR EACH ROW EXECUTE FUNCTION public.protect_screening_record();


--
-- Name: screening_final_decisions immutable_screening_finals; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER immutable_screening_finals BEFORE DELETE OR UPDATE ON public.screening_final_decisions FOR EACH ROW EXECUTE FUNCTION public.protect_screening_record();


--
-- Name: screening_legacy_records immutable_screening_legacy; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER immutable_screening_legacy BEFORE DELETE OR UPDATE ON public.screening_legacy_records FOR EACH ROW EXECUTE FUNCTION public.protect_screening_record();


--
-- Name: screening_reviews immutable_screening_reviews; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER immutable_screening_reviews BEFORE DELETE OR UPDATE ON public.screening_reviews FOR EACH ROW EXECUTE FUNCTION public.protect_screening_record();


--
-- Name: project_workspace_revisions immutable_workspace_revision; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER immutable_workspace_revision BEFORE UPDATE ON public.project_workspace_revisions FOR EACH ROW EXECUTE FUNCTION public.protect_workspace_revision_update();


--
-- Name: papers invalidate_paper_knowledge_source; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER invalidate_paper_knowledge_source BEFORE UPDATE OF title, abstract_text, pdf_path, open_access_url, uploaded_at ON public.papers FOR EACH ROW EXECUTE FUNCTION public.invalidate_paper_knowledge();


--
-- Name: manuscript_ai_acceptances manuscript_ai_acceptance_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER manuscript_ai_acceptance_immutable BEFORE DELETE OR UPDATE ON public.manuscript_ai_acceptances FOR EACH ROW EXECUTE FUNCTION public.protect_manuscript_integrity_record();


--
-- Name: manuscript_attribution_checks manuscript_attribution_checks_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER manuscript_attribution_checks_immutable BEFORE DELETE OR UPDATE ON public.manuscript_attribution_checks FOR EACH ROW EXECUTE FUNCTION public.protect_manuscript_attribution_records();


--
-- Name: manuscript_attribution_decisions manuscript_attribution_decisions_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER manuscript_attribution_decisions_immutable BEFORE DELETE OR UPDATE ON public.manuscript_attribution_decisions FOR EACH ROW EXECUTE FUNCTION public.protect_manuscript_attribution_records();


--
-- Name: manuscript_files manuscript_file_identity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER manuscript_file_identity BEFORE UPDATE ON public.manuscript_files FOR EACH ROW EXECUTE FUNCTION public.manuscript_file_identity_guard();


--
-- Name: manuscript_integrity_acknowledgements manuscript_integrity_ack_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER manuscript_integrity_ack_immutable BEFORE DELETE OR UPDATE ON public.manuscript_integrity_acknowledgements FOR EACH ROW EXECUTE FUNCTION public.protect_manuscript_integrity_record();


--
-- Name: manuscript_integrity_records manuscript_integrity_record_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER manuscript_integrity_record_immutable BEFORE DELETE OR UPDATE ON public.manuscript_integrity_records FOR EACH ROW EXECUTE FUNCTION public.protect_manuscript_integrity_record();


--
-- Name: manuscript_files manuscript_live_main; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER manuscript_live_main BEFORE DELETE OR UPDATE ON public.manuscript_files FOR EACH ROW EXECUTE FUNCTION public.manuscript_live_main_guard();


--
-- Name: draft_workspaces manuscript_main_file; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER manuscript_main_file BEFORE INSERT OR UPDATE ON public.draft_workspaces FOR EACH ROW EXECUTE FUNCTION public.manuscript_main_file_guard();


--
-- Name: manuscript_snapshot_assets manuscript_snapshot_assets_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER manuscript_snapshot_assets_immutable BEFORE DELETE OR UPDATE ON public.manuscript_snapshot_assets FOR EACH ROW EXECUTE FUNCTION public.manuscript_append_only();


--
-- Name: manuscript_snapshots manuscript_snapshots_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER manuscript_snapshots_immutable BEFORE DELETE OR UPDATE ON public.manuscript_snapshots FOR EACH ROW EXECUTE FUNCTION public.manuscript_append_only();


--
-- Name: manuscript_updates manuscript_updates_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER manuscript_updates_immutable BEFORE DELETE OR UPDATE ON public.manuscript_updates FOR EACH ROW EXECUTE FUNCTION public.manuscript_append_only();


--
-- Name: manuscript_writing_reports manuscript_writing_report_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER manuscript_writing_report_immutable BEFORE DELETE OR UPDATE ON public.manuscript_writing_reports FOR EACH ROW EXECUTE FUNCTION public.protect_completed_writing_report();


--
-- Name: project_members members_owner_membership_check; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER members_owner_membership_check AFTER INSERT OR DELETE OR UPDATE ON public.project_members DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.check_project_owner_membership();


--
-- Name: mentor_agreements mentor_agreement_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER mentor_agreement_immutable BEFORE DELETE OR UPDATE ON public.mentor_agreements FOR EACH ROW EXECUTE FUNCTION public.protect_mentor_access_history();


--
-- Name: mentor_relationships mentor_assignment_position_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER mentor_assignment_position_guard BEFORE INSERT OR UPDATE ON public.mentor_relationships FOR EACH ROW EXECUTE FUNCTION public.check_mentor_assignment_position();


--
-- Name: mentor_candidates mentor_candidate_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER mentor_candidate_guard BEFORE INSERT OR UPDATE ON public.mentor_candidates FOR EACH ROW EXECUTE FUNCTION public.guard_mentor_candidate();


--
-- Name: mentor_access_events mentor_event_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER mentor_event_immutable BEFORE DELETE OR UPDATE ON public.mentor_access_events FOR EACH ROW EXECUTE FUNCTION public.protect_mentor_access_history();


--
-- Name: mentor_feedback mentor_feedback_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER mentor_feedback_immutable BEFORE DELETE OR UPDATE ON public.mentor_feedback FOR EACH ROW EXECUTE FUNCTION public.protect_mentor_access_history();


--
-- Name: mentorship_requests mentor_reservation_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER mentor_reservation_guard BEFORE INSERT OR UPDATE ON public.mentorship_requests FOR EACH ROW EXECUTE FUNCTION public.guard_mentor_reservation();


--
-- Name: mentor_resource_shares mentor_share_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER mentor_share_immutable BEFORE DELETE OR UPDATE ON public.mentor_resource_shares FOR EACH ROW EXECUTE FUNCTION public.protect_mentor_access_history();


--
-- Name: mentorship_application_events mentorship_application_event_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER mentorship_application_event_immutable BEFORE DELETE OR UPDATE ON public.mentorship_application_events FOR EACH ROW EXECUTE FUNCTION public.protect_mentorship_application_history();


--
-- Name: mentorship_application_notes mentorship_application_note_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER mentorship_application_note_immutable BEFORE DELETE OR UPDATE ON public.mentorship_application_notes FOR EACH ROW EXECUTE FUNCTION public.protect_mentorship_application_history();


--
-- Name: project_activities project_activities_prevent_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER project_activities_prevent_update BEFORE UPDATE ON public.project_activities FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_row_mutation();


--
-- Name: project_members project_membership_interval; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER project_membership_interval AFTER INSERT OR DELETE OR UPDATE ON public.project_members FOR EACH ROW EXECUTE FUNCTION public.capture_project_membership_period();


--
-- Name: projects projects_owner_membership_check; Type: TRIGGER; Schema: public; Owner: -
--

CREATE CONSTRAINT TRIGGER projects_owner_membership_check AFTER INSERT OR UPDATE ON public.projects DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.check_project_owner_membership();


--
-- Name: research_evidence_events research_evidence_events_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER research_evidence_events_immutable BEFORE DELETE OR UPDATE ON public.research_evidence_events FOR EACH ROW EXECUTE FUNCTION public.protect_research_evidence_ledger();


--
-- Name: research_integrity_cases research_integrity_cases_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER research_integrity_cases_immutable BEFORE DELETE OR UPDATE ON public.research_integrity_cases FOR EACH ROW EXECUTE FUNCTION public.protect_research_integrity_records();


--
-- Name: research_integrity_events research_integrity_events_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER research_integrity_events_immutable BEFORE DELETE OR UPDATE ON public.research_integrity_events FOR EACH ROW EXECUTE FUNCTION public.protect_research_integrity_records();


--
-- Name: screening_assignments screening_slot_capacity; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER screening_slot_capacity BEFORE INSERT OR UPDATE ON public.screening_assignments FOR EACH ROW EXECUTE FUNCTION public.enforce_screening_slot_capacity();


--
-- Name: verification_evidence verification_evidence_delete_cleanup; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER verification_evidence_delete_cleanup BEFORE DELETE ON public.verification_evidence FOR EACH ROW EXECUTE FUNCTION public.queue_verification_evidence_deletion();


--
-- Name: verification_evidence verification_request_sources_deletion; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER verification_request_sources_deletion BEFORE DELETE ON public.verification_evidence FOR EACH ROW EXECUTE FUNCTION public.queue_verification_request_sources();


--
-- Name: verification_evidence_sources verification_source_deletion; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER verification_source_deletion BEFORE DELETE ON public.verification_evidence_sources FOR EACH ROW EXECUTE FUNCTION public.queue_verification_source_deletion();


--
-- Name: academic_email_verification_challenges academic_email_verification_challenges_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_email_verification_challenges
    ADD CONSTRAINT academic_email_verification_challenges_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: academic_external_identities academic_external_identities_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_external_identities
    ADD CONSTRAINT academic_external_identities_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.academic_profiles(id) ON DELETE CASCADE;


--
-- Name: academic_featured_works academic_featured_works_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_featured_works
    ADD CONSTRAINT academic_featured_works_paper_id_fkey FOREIGN KEY (paper_id) REFERENCES public.papers(id) ON DELETE SET NULL;


--
-- Name: academic_featured_works academic_featured_works_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_featured_works
    ADD CONSTRAINT academic_featured_works_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.academic_profiles(id) ON DELETE CASCADE;


--
-- Name: academic_identity_links academic_identity_links_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_identity_links
    ADD CONSTRAINT academic_identity_links_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: academic_profile_appeals academic_profile_appeals_appellant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_profile_appeals
    ADD CONSTRAINT academic_profile_appeals_appellant_id_fkey FOREIGN KEY (appellant_id) REFERENCES public.users(id);


--
-- Name: academic_profile_appeals academic_profile_appeals_report_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_profile_appeals
    ADD CONSTRAINT academic_profile_appeals_report_id_fkey FOREIGN KEY (report_id) REFERENCES public.academic_profile_reports(id) ON DELETE CASCADE;


--
-- Name: academic_profile_appeals academic_profile_appeals_reviewed_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_profile_appeals
    ADD CONSTRAINT academic_profile_appeals_reviewed_by_id_fkey FOREIGN KEY (reviewed_by_id) REFERENCES public.users(id);


--
-- Name: academic_profile_handles academic_profile_handles_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_profile_handles
    ADD CONSTRAINT academic_profile_handles_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: academic_profile_report_events academic_profile_report_events_actor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_profile_report_events
    ADD CONSTRAINT academic_profile_report_events_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.users(id);


--
-- Name: academic_profile_report_events academic_profile_report_events_report_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_profile_report_events
    ADD CONSTRAINT academic_profile_report_events_report_id_fkey FOREIGN KEY (report_id) REFERENCES public.academic_profile_reports(id) ON DELETE CASCADE;


--
-- Name: academic_profile_reports academic_profile_reports_assigned_to_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_profile_reports
    ADD CONSTRAINT academic_profile_reports_assigned_to_id_fkey FOREIGN KEY (assigned_to_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: academic_profile_reports academic_profile_reports_reporter_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_profile_reports
    ADD CONSTRAINT academic_profile_reports_reporter_id_fkey FOREIGN KEY (reporter_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: academic_profile_reports academic_profile_reports_target_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_profile_reports
    ADD CONSTRAINT academic_profile_reports_target_user_id_fkey FOREIGN KEY (target_user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: academic_profile_reports academic_profile_reports_verification_request_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_profile_reports
    ADD CONSTRAINT academic_profile_reports_verification_request_id_fkey FOREIGN KEY (verification_request_id) REFERENCES public.verification_evidence(id) ON DELETE SET NULL;


--
-- Name: academic_profiles academic_profiles_rejected_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_profiles
    ADD CONSTRAINT academic_profiles_rejected_by_id_fkey FOREIGN KEY (rejected_by_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: academic_profiles academic_profiles_role_verified_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_profiles
    ADD CONSTRAINT academic_profiles_role_verified_by_id_fkey FOREIGN KEY (role_verified_by_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: academic_profiles academic_profiles_safety_case_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_profiles
    ADD CONSTRAINT academic_profiles_safety_case_fk FOREIGN KEY (academic_restriction_case_id) REFERENCES public.academic_profile_reports(id) ON DELETE RESTRICT;


--
-- Name: academic_profiles academic_profiles_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_profiles
    ADD CONSTRAINT academic_profiles_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: academic_profiles academic_profiles_verified_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_profiles
    ADD CONSTRAINT academic_profiles_verified_by_id_fkey FOREIGN KEY (verified_by_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: academic_programs academic_programs_campus_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_programs
    ADD CONSTRAINT academic_programs_campus_id_fkey FOREIGN KEY (campus_id) REFERENCES public.campuses(id) ON DELETE SET NULL;


--
-- Name: academic_programs academic_programs_institution_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_programs
    ADD CONSTRAINT academic_programs_institution_id_fkey FOREIGN KEY (institution_id) REFERENCES public.institutions(id) ON DELETE CASCADE;


--
-- Name: academic_verification_evidence academic_verification_evidence_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_verification_evidence
    ADD CONSTRAINT academic_verification_evidence_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.academic_profiles(id) ON DELETE CASCADE;


--
-- Name: affiliations affiliations_campus_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.affiliations
    ADD CONSTRAINT affiliations_campus_id_fkey FOREIGN KEY (campus_id) REFERENCES public.campuses(id) ON DELETE SET NULL;


--
-- Name: affiliations affiliations_institution_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.affiliations
    ADD CONSTRAINT affiliations_institution_id_fkey FOREIGN KEY (institution_id) REFERENCES public.institutions(id) ON DELETE RESTRICT;


--
-- Name: affiliations affiliations_program_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.affiliations
    ADD CONSTRAINT affiliations_program_id_fkey FOREIGN KEY (program_id) REFERENCES public.academic_programs(id) ON DELETE SET NULL;


--
-- Name: affiliations affiliations_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.affiliations
    ADD CONSTRAINT affiliations_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: affiliations affiliations_verified_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.affiliations
    ADD CONSTRAINT affiliations_verified_by_id_fkey FOREIGN KEY (verified_by_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: agent_actions agent_actions_conversation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_actions
    ADD CONSTRAINT agent_actions_conversation_id_fkey FOREIGN KEY (conversation_id) REFERENCES public.agent_conversations(id) ON DELETE CASCADE;


--
-- Name: agent_actions agent_actions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_actions
    ADD CONSTRAINT agent_actions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: agent_ai_connections agent_ai_connections_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_ai_connections
    ADD CONSTRAINT agent_ai_connections_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: agent_conversations agent_conversations_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_conversations
    ADD CONSTRAINT agent_conversations_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: agent_memories agent_memories_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_memories
    ADD CONSTRAINT agent_memories_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: agent_messages agent_messages_conversation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_messages
    ADD CONSTRAINT agent_messages_conversation_id_fkey FOREIGN KEY (conversation_id) REFERENCES public.agent_conversations(id) ON DELETE CASCADE;


--
-- Name: agent_messages agent_messages_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_messages
    ADD CONSTRAINT agent_messages_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: agent_rules agent_rules_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_rules
    ADD CONSTRAINT agent_rules_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: agent_settings agent_settings_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_settings
    ADD CONSTRAINT agent_settings_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: ai_pre_reviews ai_pre_reviews_requested_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_pre_reviews
    ADD CONSTRAINT ai_pre_reviews_requested_by_id_fkey FOREIGN KEY (requested_by_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: ai_pre_reviews ai_pre_reviews_submission_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_pre_reviews
    ADD CONSTRAINT ai_pre_reviews_submission_id_fkey FOREIGN KEY (submission_id) REFERENCES public.submissions(id) ON DELETE CASCADE;


--
-- Name: ai_run_evidence ai_run_evidence_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_run_evidence
    ADD CONSTRAINT ai_run_evidence_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.ai_runs(id) ON DELETE CASCADE;


--
-- Name: ai_runs ai_runs_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_runs
    ADD CONSTRAINT ai_runs_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: ai_runs ai_runs_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_runs
    ADD CONSTRAINT ai_runs_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;


--
-- Name: ai_runs ai_runs_workspace_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_runs
    ADD CONSTRAINT ai_runs_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.draft_workspaces(id) ON DELETE SET NULL;


--
-- Name: allocation_approvals allocation_approvals_revision_id_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.allocation_approvals
    ADD CONSTRAINT allocation_approvals_revision_id_user_id_fkey FOREIGN KEY (revision_id, user_id) REFERENCES public.allocation_shares(revision_id, user_id) ON DELETE RESTRICT;


--
-- Name: allocation_revisions allocation_evaluation_snapshot_project_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.allocation_revisions
    ADD CONSTRAINT allocation_evaluation_snapshot_project_fkey FOREIGN KEY (evaluation_snapshot_id, project_id) REFERENCES public.contribution_evaluation_snapshots(id, project_id);


--
-- Name: allocation_periods allocation_periods_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.allocation_periods
    ADD CONSTRAINT allocation_periods_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: allocation_periods allocation_periods_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.allocation_periods
    ADD CONSTRAINT allocation_periods_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE RESTRICT;


--
-- Name: allocation_revisions allocation_revisions_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.allocation_revisions
    ADD CONSTRAINT allocation_revisions_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: allocation_revisions allocation_revisions_finalized_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.allocation_revisions
    ADD CONSTRAINT allocation_revisions_finalized_by_id_fkey FOREIGN KEY (finalized_by_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: allocation_revisions allocation_revisions_period_id_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.allocation_revisions
    ADD CONSTRAINT allocation_revisions_period_id_project_id_fkey FOREIGN KEY (period_id, project_id) REFERENCES public.allocation_periods(id, project_id) ON DELETE RESTRICT;


--
-- Name: allocation_shares allocation_shares_revision_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.allocation_shares
    ADD CONSTRAINT allocation_shares_revision_id_fkey FOREIGN KEY (revision_id) REFERENCES public.allocation_revisions(id) ON DELETE RESTRICT;


--
-- Name: allocation_shares allocation_shares_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.allocation_shares
    ADD CONSTRAINT allocation_shares_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: api_sync_configs api_sync_configs_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.api_sync_configs
    ADD CONSTRAINT api_sync_configs_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: api_sync_configs api_sync_configs_provider_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.api_sync_configs
    ADD CONSTRAINT api_sync_configs_provider_id_fkey FOREIGN KEY (provider_id) REFERENCES public.api_providers(id) ON DELETE RESTRICT;


--
-- Name: api_sync_runs api_sync_runs_provider_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.api_sync_runs
    ADD CONSTRAINT api_sync_runs_provider_id_fkey FOREIGN KEY (provider_id) REFERENCES public.api_providers(id) ON DELETE RESTRICT;


--
-- Name: api_sync_runs api_sync_runs_sync_config_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.api_sync_runs
    ADD CONSTRAINT api_sync_runs_sync_config_id_fkey FOREIGN KEY (sync_config_id) REFERENCES public.api_sync_configs(id) ON DELETE SET NULL;


--
-- Name: audit_logs audit_logs_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_logs
    ADD CONSTRAINT audit_logs_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: author_affiliations author_affiliations_author_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.author_affiliations
    ADD CONSTRAINT author_affiliations_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.authors(id) ON DELETE CASCADE;


--
-- Name: bookmarks bookmarks_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bookmarks
    ADD CONSTRAINT bookmarks_paper_id_fkey FOREIGN KEY (paper_id) REFERENCES public.papers(id) ON DELETE CASCADE;


--
-- Name: bookmarks bookmarks_report_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bookmarks
    ADD CONSTRAINT bookmarks_report_id_fkey FOREIGN KEY (report_id) REFERENCES public.reports(id) ON DELETE CASCADE;


--
-- Name: bookmarks bookmarks_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bookmarks
    ADD CONSTRAINT bookmarks_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: calibration_questions calibration_questions_calibration_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calibration_questions
    ADD CONSTRAINT calibration_questions_calibration_id_fkey FOREIGN KEY (calibration_id) REFERENCES public.closure_calibrations(id) ON DELETE CASCADE;


--
-- Name: calibration_questions calibration_questions_closure_check_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calibration_questions
    ADD CONSTRAINT calibration_questions_closure_check_id_fkey FOREIGN KEY (closure_check_id) REFERENCES public.gap_closure_checks(id) ON DELETE SET NULL;


--
-- Name: calibration_questions calibration_questions_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calibration_questions
    ADD CONSTRAINT calibration_questions_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: campuses campuses_institution_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.campuses
    ADD CONSTRAINT campuses_institution_id_fkey FOREIGN KEY (institution_id) REFERENCES public.institutions(id) ON DELETE CASCADE;


--
-- Name: closure_calibrations closure_calibrations_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.closure_calibrations
    ADD CONSTRAINT closure_calibrations_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: communities communities_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.communities
    ADD CONSTRAINT communities_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: communities communities_reviewed_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.communities
    ADD CONSTRAINT communities_reviewed_by_id_fkey FOREIGN KEY (reviewed_by_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: community_memberships community_memberships_community_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.community_memberships
    ADD CONSTRAINT community_memberships_community_id_fkey FOREIGN KEY (community_id) REFERENCES public.communities(id) ON DELETE CASCADE;


--
-- Name: community_memberships community_memberships_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.community_memberships
    ADD CONSTRAINT community_memberships_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: community_post_runs community_post_runs_image_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.community_post_runs
    ADD CONSTRAINT community_post_runs_image_id_fkey FOREIGN KEY (image_id) REFERENCES public.community_post_images(id) ON DELETE SET NULL;


--
-- Name: community_post_runs community_post_runs_post_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.community_post_runs
    ADD CONSTRAINT community_post_runs_post_id_fkey FOREIGN KEY (post_id) REFERENCES public.forum_posts(id) ON DELETE SET NULL;


--
-- Name: community_post_runs community_post_runs_schedule_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.community_post_runs
    ADD CONSTRAINT community_post_runs_schedule_id_fkey FOREIGN KEY (schedule_id) REFERENCES public.community_post_schedules(id) ON DELETE CASCADE;


--
-- Name: community_post_schedules community_post_schedules_author_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.community_post_schedules
    ADD CONSTRAINT community_post_schedules_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: community_post_schedules community_post_schedules_category_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.community_post_schedules
    ADD CONSTRAINT community_post_schedules_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.communities(id) ON DELETE CASCADE;


--
-- Name: community_post_schedules community_post_schedules_research_community_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.community_post_schedules
    ADD CONSTRAINT community_post_schedules_research_community_id_fkey FOREIGN KEY (research_community_id) REFERENCES public.communities(id) ON DELETE CASCADE;


--
-- Name: conferences conferences_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conferences
    ADD CONSTRAINT conferences_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: contribution_evaluation_decisions contribution_evaluation_decisions_evaluation_id_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_evaluation_decisions
    ADD CONSTRAINT contribution_evaluation_decisions_evaluation_id_project_id_fkey FOREIGN KEY (evaluation_id, project_id) REFERENCES public.contribution_outcome_evaluations(id, project_id);


--
-- Name: contribution_evaluation_decisions contribution_evaluation_decisions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_evaluation_decisions
    ADD CONSTRAINT contribution_evaluation_decisions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);


--
-- Name: contribution_evaluation_rules contribution_evaluation_rules_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_evaluation_rules
    ADD CONSTRAINT contribution_evaluation_rules_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id);


--
-- Name: contribution_evaluation_rules contribution_evaluation_rules_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_evaluation_rules
    ADD CONSTRAINT contribution_evaluation_rules_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: contribution_evaluation_runs contribution_evaluation_runs_actor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_evaluation_runs
    ADD CONSTRAINT contribution_evaluation_runs_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.users(id);


--
-- Name: contribution_evaluation_runs contribution_evaluation_runs_period_id_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_evaluation_runs
    ADD CONSTRAINT contribution_evaluation_runs_period_id_project_id_fkey FOREIGN KEY (period_id, project_id) REFERENCES public.allocation_periods(id, project_id);


--
-- Name: contribution_evaluation_runs contribution_evaluation_runs_rule_id_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_evaluation_runs
    ADD CONSTRAINT contribution_evaluation_runs_rule_id_project_id_fkey FOREIGN KEY (rule_id, project_id) REFERENCES public.contribution_evaluation_rules(id, project_id);


--
-- Name: contribution_evaluation_snapshots contribution_evaluation_snapshots_period_id_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_evaluation_snapshots
    ADD CONSTRAINT contribution_evaluation_snapshots_period_id_project_id_fkey FOREIGN KEY (period_id, project_id) REFERENCES public.allocation_periods(id, project_id);


--
-- Name: contribution_evaluation_snapshots contribution_evaluation_snapshots_rule_id_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_evaluation_snapshots
    ADD CONSTRAINT contribution_evaluation_snapshots_rule_id_project_id_fkey FOREIGN KEY (rule_id, project_id) REFERENCES public.contribution_evaluation_rules(id, project_id);


--
-- Name: contribution_evaluation_snapshots contribution_evaluation_snapshots_run_id_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_evaluation_snapshots
    ADD CONSTRAINT contribution_evaluation_snapshots_run_id_project_id_fkey FOREIGN KEY (run_id, project_id) REFERENCES public.contribution_evaluation_runs(id, project_id);


--
-- Name: contribution_evaluation_states contribution_evaluation_states_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_evaluation_states
    ADD CONSTRAINT contribution_evaluation_states_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: project_contribution_proposals contribution_milestone_project_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_contribution_proposals
    ADD CONSTRAINT contribution_milestone_project_fk FOREIGN KEY (milestone_id, project_id) REFERENCES public.project_milestones(id, project_id) ON DELETE RESTRICT;


--
-- Name: contribution_outcome_evaluations contribution_outcome_evaluations_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_outcome_evaluations
    ADD CONSTRAINT contribution_outcome_evaluations_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id);


--
-- Name: contribution_outcome_evaluations contribution_outcome_evaluations_outcome_id_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_outcome_evaluations
    ADD CONSTRAINT contribution_outcome_evaluations_outcome_id_project_id_fkey FOREIGN KEY (outcome_id, project_id) REFERENCES public.contribution_outcomes(id, project_id);


--
-- Name: contribution_outcome_evaluations contribution_outcome_evaluations_rule_id_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_outcome_evaluations
    ADD CONSTRAINT contribution_outcome_evaluations_rule_id_project_id_fkey FOREIGN KEY (rule_id, project_id) REFERENCES public.contribution_evaluation_rules(id, project_id);


--
-- Name: contribution_outcome_sources contribution_outcome_sources_contribution_id_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_outcome_sources
    ADD CONSTRAINT contribution_outcome_sources_contribution_id_project_id_fkey FOREIGN KEY (contribution_id, project_id) REFERENCES public.project_contribution_proposals(id, project_id);


--
-- Name: contribution_outcome_sources contribution_outcome_sources_outcome_id_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_outcome_sources
    ADD CONSTRAINT contribution_outcome_sources_outcome_id_project_id_fkey FOREIGN KEY (outcome_id, project_id) REFERENCES public.contribution_outcomes(id, project_id);


--
-- Name: contribution_outcomes contribution_outcomes_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_outcomes
    ADD CONSTRAINT contribution_outcomes_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id);


--
-- Name: contribution_outcomes contribution_outcomes_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_outcomes
    ADD CONSTRAINT contribution_outcomes_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: contribution_participants contribution_participants_proposal_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_participants
    ADD CONSTRAINT contribution_participants_proposal_id_fkey FOREIGN KEY (proposal_id) REFERENCES public.project_contribution_proposals(id) ON DELETE RESTRICT;


--
-- Name: contribution_participants contribution_participants_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_participants
    ADD CONSTRAINT contribution_participants_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: contribution_reviews contribution_reviews_proposal_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_reviews
    ADD CONSTRAINT contribution_reviews_proposal_id_fkey FOREIGN KEY (proposal_id) REFERENCES public.project_contribution_proposals(id) ON DELETE RESTRICT;


--
-- Name: contribution_reviews contribution_reviews_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contribution_reviews
    ADD CONSTRAINT contribution_reviews_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: corpus_papers corpus_papers_added_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.corpus_papers
    ADD CONSTRAINT corpus_papers_added_by_id_fkey FOREIGN KEY (added_by_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: corpus_papers corpus_papers_corpus_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.corpus_papers
    ADD CONSTRAINT corpus_papers_corpus_id_fkey FOREIGN KEY (corpus_id) REFERENCES public.literature_corpora(id) ON DELETE CASCADE;


--
-- Name: corpus_papers corpus_papers_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.corpus_papers
    ADD CONSTRAINT corpus_papers_paper_id_fkey FOREIGN KEY (paper_id) REFERENCES public.papers(id) ON DELETE CASCADE;


--
-- Name: corpus_validation_runs corpus_validation_runs_campaign_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.corpus_validation_runs
    ADD CONSTRAINT corpus_validation_runs_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES public.openalex_ingest_campaigns(id) ON DELETE CASCADE;


--
-- Name: coverage_check_items coverage_check_items_coverage_check_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.coverage_check_items
    ADD CONSTRAINT coverage_check_items_coverage_check_id_fkey FOREIGN KEY (coverage_check_id) REFERENCES public.coverage_checks(id) ON DELETE CASCADE;


--
-- Name: coverage_check_items coverage_check_items_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.coverage_check_items
    ADD CONSTRAINT coverage_check_items_paper_id_fkey FOREIGN KEY (paper_id) REFERENCES public.papers(id) ON DELETE SET NULL;


--
-- Name: coverage_checks coverage_checks_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.coverage_checks
    ADD CONSTRAINT coverage_checks_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: coverage_checks coverage_checks_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.coverage_checks
    ADD CONSTRAINT coverage_checks_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: credit_transactions credit_transactions_refunded_transaction_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.credit_transactions
    ADD CONSTRAINT credit_transactions_refunded_transaction_id_fkey FOREIGN KEY (refunded_transaction_id) REFERENCES public.credit_transactions(id) ON DELETE SET NULL;


--
-- Name: credit_transactions credit_transactions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.credit_transactions
    ADD CONSTRAINT credit_transactions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: data_migration_checkpoints data_migration_checkpoints_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.data_migration_checkpoints
    ADD CONSTRAINT data_migration_checkpoints_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.data_migration_runs(id) ON DELETE CASCADE;


--
-- Name: data_migration_failures data_migration_failures_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.data_migration_failures
    ADD CONSTRAINT data_migration_failures_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.data_migration_runs(id) ON DELETE CASCADE;


--
-- Name: device_tokens device_tokens_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.device_tokens
    ADD CONSTRAINT device_tokens_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: draft_workspace_members draft_workspace_members_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.draft_workspace_members
    ADD CONSTRAINT draft_workspace_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: draft_workspace_members draft_workspace_members_workspace_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.draft_workspace_members
    ADD CONSTRAINT draft_workspace_members_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.draft_workspaces(id) ON DELETE CASCADE;


--
-- Name: draft_workspaces draft_workspaces_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.draft_workspaces
    ADD CONSTRAINT draft_workspaces_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: draft_workspaces draft_workspaces_main_file_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.draft_workspaces
    ADD CONSTRAINT draft_workspaces_main_file_id_fkey FOREIGN KEY (main_file_id) REFERENCES public.manuscript_files(id) ON DELETE RESTRICT;


--
-- Name: draft_workspaces draft_workspaces_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.draft_workspaces
    ADD CONSTRAINT draft_workspaces_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: email_verification_tokens email_verification_tokens_user_email_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_verification_tokens
    ADD CONSTRAINT email_verification_tokens_user_email_id_fkey FOREIGN KEY (user_email_id) REFERENCES public.user_emails(id) ON DELETE CASCADE;


--
-- Name: email_verification_tokens email_verification_tokens_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_verification_tokens
    ADD CONSTRAINT email_verification_tokens_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: external_review_invitations external_review_invitations_artifact_revision_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.external_review_invitations
    ADD CONSTRAINT external_review_invitations_artifact_revision_id_fkey FOREIGN KEY (artifact_revision_id) REFERENCES public.submission_revisions(id) ON DELETE RESTRICT;


--
-- Name: external_review_invitations external_review_invitations_invited_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.external_review_invitations
    ADD CONSTRAINT external_review_invitations_invited_user_id_fkey FOREIGN KEY (invited_user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: external_review_invitations external_review_invitations_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.external_review_invitations
    ADD CONSTRAINT external_review_invitations_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: external_review_invitations external_review_invitations_requester_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.external_review_invitations
    ADD CONSTRAINT external_review_invitations_requester_id_fkey FOREIGN KEY (requester_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: external_review_invitations external_review_invitations_submission_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.external_review_invitations
    ADD CONSTRAINT external_review_invitations_submission_id_fkey FOREIGN KEY (submission_id) REFERENCES public.submissions(id) ON DELETE CASCADE;


--
-- Name: external_review_invitations external_review_invitations_template_version_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.external_review_invitations
    ADD CONSTRAINT external_review_invitations_template_version_id_fkey FOREIGN KEY (template_version_id) REFERENCES public.review_template_versions(id) ON DELETE RESTRICT;


--
-- Name: forum_comment_revisions forum_comment_revisions_comment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_comment_revisions
    ADD CONSTRAINT forum_comment_revisions_comment_id_fkey FOREIGN KEY (comment_id) REFERENCES public.forum_comments(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: forum_comment_revisions forum_comment_revisions_edited_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_comment_revisions
    ADD CONSTRAINT forum_comment_revisions_edited_by_id_fkey FOREIGN KEY (edited_by_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: forum_comments forum_comments_author_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_comments
    ADD CONSTRAINT forum_comments_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: forum_comments forum_comments_parent_comment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_comments
    ADD CONSTRAINT forum_comments_parent_comment_id_fkey FOREIGN KEY (parent_comment_id) REFERENCES public.forum_comments(id) ON DELETE SET NULL;


--
-- Name: forum_comments forum_comments_post_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_comments
    ADD CONSTRAINT forum_comments_post_id_fkey FOREIGN KEY (post_id) REFERENCES public.forum_posts(id) ON DELETE CASCADE;


--
-- Name: forum_content_reports forum_content_reports_comment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_content_reports
    ADD CONSTRAINT forum_content_reports_comment_id_fkey FOREIGN KEY (comment_id) REFERENCES public.forum_comments(id) ON DELETE CASCADE;


--
-- Name: forum_content_reports forum_content_reports_community_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_content_reports
    ADD CONSTRAINT forum_content_reports_community_id_fkey FOREIGN KEY (community_id) REFERENCES public.communities(id) ON DELETE SET NULL;


--
-- Name: forum_content_reports forum_content_reports_post_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_content_reports
    ADD CONSTRAINT forum_content_reports_post_id_fkey FOREIGN KEY (post_id) REFERENCES public.forum_posts(id) ON DELETE CASCADE;


--
-- Name: forum_content_reports forum_content_reports_reporter_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_content_reports
    ADD CONSTRAINT forum_content_reports_reporter_id_fkey FOREIGN KEY (reporter_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: forum_content_reports forum_content_reports_research_community_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_content_reports
    ADD CONSTRAINT forum_content_reports_research_community_id_fkey FOREIGN KEY (research_community_id) REFERENCES public.communities(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: forum_content_reports forum_content_reports_reviewed_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_content_reports
    ADD CONSTRAINT forum_content_reports_reviewed_by_id_fkey FOREIGN KEY (reviewed_by_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: forum_moderation_actions forum_moderation_actions_actor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_moderation_actions
    ADD CONSTRAINT forum_moderation_actions_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: forum_moderation_actions forum_moderation_actions_comment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_moderation_actions
    ADD CONSTRAINT forum_moderation_actions_comment_id_fkey FOREIGN KEY (comment_id) REFERENCES public.forum_comments(id) ON DELETE CASCADE;


--
-- Name: forum_moderation_actions forum_moderation_actions_community_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_moderation_actions
    ADD CONSTRAINT forum_moderation_actions_community_id_fkey FOREIGN KEY (community_id) REFERENCES public.communities(id) ON DELETE SET NULL;


--
-- Name: forum_moderation_actions forum_moderation_actions_post_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_moderation_actions
    ADD CONSTRAINT forum_moderation_actions_post_id_fkey FOREIGN KEY (post_id) REFERENCES public.forum_posts(id) ON DELETE CASCADE;


--
-- Name: forum_moderation_actions forum_moderation_actions_report_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_moderation_actions
    ADD CONSTRAINT forum_moderation_actions_report_id_fkey FOREIGN KEY (report_id) REFERENCES public.forum_content_reports(id) ON DELETE CASCADE;


--
-- Name: forum_post_daily_views forum_post_daily_views_post_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_post_daily_views
    ADD CONSTRAINT forum_post_daily_views_post_id_fkey FOREIGN KEY (post_id) REFERENCES public.forum_posts(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: forum_post_gaps forum_post_gaps_gap_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_post_gaps
    ADD CONSTRAINT forum_post_gaps_gap_id_fkey FOREIGN KEY (gap_id) REFERENCES public.research_gaps(id) ON DELETE CASCADE;


--
-- Name: forum_post_gaps forum_post_gaps_post_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_post_gaps
    ADD CONSTRAINT forum_post_gaps_post_id_fkey FOREIGN KEY (post_id) REFERENCES public.forum_posts(id) ON DELETE CASCADE;


--
-- Name: forum_post_papers forum_post_papers_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_post_papers
    ADD CONSTRAINT forum_post_papers_paper_id_fkey FOREIGN KEY (paper_id) REFERENCES public.papers(id) ON DELETE CASCADE;


--
-- Name: forum_post_papers forum_post_papers_post_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_post_papers
    ADD CONSTRAINT forum_post_papers_post_id_fkey FOREIGN KEY (post_id) REFERENCES public.forum_posts(id) ON DELETE CASCADE;


--
-- Name: forum_post_projects forum_post_projects_post_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_post_projects
    ADD CONSTRAINT forum_post_projects_post_id_fkey FOREIGN KEY (post_id) REFERENCES public.forum_posts(id) ON DELETE CASCADE;


--
-- Name: forum_post_projects forum_post_projects_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_post_projects
    ADD CONSTRAINT forum_post_projects_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: forum_post_revisions forum_post_revisions_edited_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_post_revisions
    ADD CONSTRAINT forum_post_revisions_edited_by_id_fkey FOREIGN KEY (edited_by_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: forum_post_revisions forum_post_revisions_post_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_post_revisions
    ADD CONSTRAINT forum_post_revisions_post_id_fkey FOREIGN KEY (post_id) REFERENCES public.forum_posts(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: forum_post_tags forum_post_tags_post_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_post_tags
    ADD CONSTRAINT forum_post_tags_post_id_fkey FOREIGN KEY (post_id) REFERENCES public.forum_posts(id) ON DELETE CASCADE;


--
-- Name: forum_post_tags forum_post_tags_tag_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_post_tags
    ADD CONSTRAINT forum_post_tags_tag_id_fkey FOREIGN KEY (tag_id) REFERENCES public.forum_tags(id) ON DELETE CASCADE;


--
-- Name: forum_post_views forum_post_views_post_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_post_views
    ADD CONSTRAINT forum_post_views_post_id_fkey FOREIGN KEY (post_id) REFERENCES public.forum_posts(id) ON DELETE CASCADE;


--
-- Name: forum_posts forum_posts_accepted_comment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_posts
    ADD CONSTRAINT forum_posts_accepted_comment_id_fkey FOREIGN KEY (accepted_comment_id) REFERENCES public.forum_comments(id) ON DELETE SET NULL;


--
-- Name: forum_posts forum_posts_author_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_posts
    ADD CONSTRAINT forum_posts_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: forum_posts forum_posts_community_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_posts
    ADD CONSTRAINT forum_posts_community_id_fkey FOREIGN KEY (community_id) REFERENCES public.communities(id) ON DELETE SET NULL;


--
-- Name: forum_posts forum_posts_linked_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_posts
    ADD CONSTRAINT forum_posts_linked_paper_id_fkey FOREIGN KEY (linked_paper_id) REFERENCES public.papers(id) ON DELETE SET NULL;


--
-- Name: forum_posts forum_posts_linked_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_posts
    ADD CONSTRAINT forum_posts_linked_project_id_fkey FOREIGN KEY (linked_project_id) REFERENCES public.projects(id) ON DELETE SET NULL;


--
-- Name: forum_posts forum_posts_linked_research_gap_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_posts
    ADD CONSTRAINT forum_posts_linked_research_gap_id_fkey FOREIGN KEY (linked_research_gap_id) REFERENCES public.research_gaps(id) ON DELETE SET NULL;


--
-- Name: forum_posts forum_posts_research_community_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_posts
    ADD CONSTRAINT forum_posts_research_community_id_fkey FOREIGN KEY (research_community_id) REFERENCES public.communities(id) ON DELETE RESTRICT;


--
-- Name: forum_posts forum_posts_research_gap_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_posts
    ADD CONSTRAINT forum_posts_research_gap_id_fkey FOREIGN KEY (research_gap_id) REFERENCES public.research_gaps(id) ON DELETE SET NULL;


--
-- Name: forum_references forum_references_comment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_references
    ADD CONSTRAINT forum_references_comment_id_fkey FOREIGN KEY (comment_id) REFERENCES public.forum_comments(id) ON DELETE CASCADE;


--
-- Name: forum_references forum_references_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_references
    ADD CONSTRAINT forum_references_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: forum_references forum_references_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_references
    ADD CONSTRAINT forum_references_paper_id_fkey FOREIGN KEY (paper_id) REFERENCES public.papers(id) ON DELETE SET NULL;


--
-- Name: forum_references forum_references_post_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_references
    ADD CONSTRAINT forum_references_post_id_fkey FOREIGN KEY (post_id) REFERENCES public.forum_posts(id) ON DELETE CASCADE;


--
-- Name: forum_thread_follows forum_thread_follows_post_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_thread_follows
    ADD CONSTRAINT forum_thread_follows_post_id_fkey FOREIGN KEY (post_id) REFERENCES public.forum_posts(id) ON DELETE CASCADE;


--
-- Name: forum_thread_follows forum_thread_follows_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_thread_follows
    ADD CONSTRAINT forum_thread_follows_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: forum_votes forum_votes_comment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_votes
    ADD CONSTRAINT forum_votes_comment_id_fkey FOREIGN KEY (comment_id) REFERENCES public.forum_comments(id) ON DELETE CASCADE;


--
-- Name: forum_votes forum_votes_post_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_votes
    ADD CONSTRAINT forum_votes_post_id_fkey FOREIGN KEY (post_id) REFERENCES public.forum_posts(id) ON DELETE CASCADE;


--
-- Name: forum_votes forum_votes_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forum_votes
    ADD CONSTRAINT forum_votes_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: gap_analyses gap_analyses_credit_transaction_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gap_analyses
    ADD CONSTRAINT gap_analyses_credit_transaction_id_fkey FOREIGN KEY (credit_transaction_id) REFERENCES public.credit_transactions(id) ON DELETE SET NULL;


--
-- Name: gap_analyses gap_analyses_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gap_analyses
    ADD CONSTRAINT gap_analyses_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;


--
-- Name: gap_analyses gap_analyses_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gap_analyses
    ADD CONSTRAINT gap_analyses_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: gap_analysis_papers gap_analysis_papers_analysis_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gap_analysis_papers
    ADD CONSTRAINT gap_analysis_papers_analysis_id_fkey FOREIGN KEY (analysis_id) REFERENCES public.gap_analyses(id) ON DELETE CASCADE;


--
-- Name: gap_analysis_papers gap_analysis_papers_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gap_analysis_papers
    ADD CONSTRAINT gap_analysis_papers_paper_id_fkey FOREIGN KEY (paper_id) REFERENCES public.papers(id) ON DELETE CASCADE;


--
-- Name: gap_closure_checks gap_closure_checks_calibration_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gap_closure_checks
    ADD CONSTRAINT gap_closure_checks_calibration_id_fkey FOREIGN KEY (calibration_id) REFERENCES public.closure_calibrations(id) ON DELETE SET NULL;


--
-- Name: gap_closure_checks gap_closure_checks_coverage_check_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gap_closure_checks
    ADD CONSTRAINT gap_closure_checks_coverage_check_id_fkey FOREIGN KEY (coverage_check_id) REFERENCES public.coverage_checks(id) ON DELETE SET NULL;


--
-- Name: gap_closure_checks gap_closure_checks_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gap_closure_checks
    ADD CONSTRAINT gap_closure_checks_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: gap_closure_checks gap_closure_checks_decided_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gap_closure_checks
    ADD CONSTRAINT gap_closure_checks_decided_by_id_fkey FOREIGN KEY (decided_by_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: gap_closure_checks gap_closure_checks_witness_document_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gap_closure_checks
    ADD CONSTRAINT gap_closure_checks_witness_document_id_fkey FOREIGN KEY (witness_document_id) REFERENCES public.gap_closure_documents(id) ON DELETE SET NULL;


--
-- Name: gap_closure_documents gap_closure_documents_check_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gap_closure_documents
    ADD CONSTRAINT gap_closure_documents_check_id_fkey FOREIGN KEY (check_id) REFERENCES public.gap_closure_checks(id) ON DELETE CASCADE;


--
-- Name: gap_closure_documents gap_closure_documents_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gap_closure_documents
    ADD CONSTRAINT gap_closure_documents_paper_id_fkey FOREIGN KEY (paper_id) REFERENCES public.papers(id) ON DELETE SET NULL;


--
-- Name: gap_closure_documents gap_closure_documents_reviewer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gap_closure_documents
    ADD CONSTRAINT gap_closure_documents_reviewer_id_fkey FOREIGN KEY (reviewer_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: gap_closure_documents gap_closure_documents_second_reviewer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gap_closure_documents
    ADD CONSTRAINT gap_closure_documents_second_reviewer_id_fkey FOREIGN KEY (second_reviewer_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: gap_direction_items gap_direction_items_directions_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gap_direction_items
    ADD CONSTRAINT gap_direction_items_directions_id_fkey FOREIGN KEY (directions_id) REFERENCES public.gap_directions(id) ON DELETE CASCADE;


--
-- Name: gap_direction_papers gap_direction_papers_direction_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gap_direction_papers
    ADD CONSTRAINT gap_direction_papers_direction_id_fkey FOREIGN KEY (direction_id) REFERENCES public.gap_direction_items(id) ON DELETE CASCADE;


--
-- Name: gap_direction_papers gap_direction_papers_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gap_direction_papers
    ADD CONSTRAINT gap_direction_papers_paper_id_fkey FOREIGN KEY (paper_id) REFERENCES public.papers(id) ON DELETE CASCADE;


--
-- Name: gap_directions gap_directions_credit_transaction_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gap_directions
    ADD CONSTRAINT gap_directions_credit_transaction_id_fkey FOREIGN KEY (credit_transaction_id) REFERENCES public.credit_transactions(id) ON DELETE SET NULL;


--
-- Name: gap_directions gap_directions_gap_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gap_directions
    ADD CONSTRAINT gap_directions_gap_id_fkey FOREIGN KEY (gap_id) REFERENCES public.research_gaps(id) ON DELETE CASCADE;


--
-- Name: gap_evidence_records gap_evidence_records_added_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gap_evidence_records
    ADD CONSTRAINT gap_evidence_records_added_by_id_fkey FOREIGN KEY (added_by_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: gap_evidence_records gap_evidence_records_corpus_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gap_evidence_records
    ADD CONSTRAINT gap_evidence_records_corpus_paper_id_fkey FOREIGN KEY (corpus_paper_id) REFERENCES public.corpus_papers(id) ON DELETE SET NULL;


--
-- Name: gap_evidence_records gap_evidence_records_evidence_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gap_evidence_records
    ADD CONSTRAINT gap_evidence_records_evidence_item_id_fkey FOREIGN KEY (evidence_item_id) REFERENCES public.project_evidence_items(id) ON DELETE RESTRICT;


--
-- Name: gap_evidence_records gap_evidence_records_evidence_revision_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gap_evidence_records
    ADD CONSTRAINT gap_evidence_records_evidence_revision_id_fkey FOREIGN KEY (evidence_revision_id) REFERENCES public.project_workspace_revisions(id) ON DELETE RESTRICT;


--
-- Name: gap_evidence_records gap_evidence_records_forum_comment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gap_evidence_records
    ADD CONSTRAINT gap_evidence_records_forum_comment_id_fkey FOREIGN KEY (forum_comment_id) REFERENCES public.forum_comments(id) ON DELETE SET NULL;


--
-- Name: gap_evidence_records gap_evidence_records_forum_post_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gap_evidence_records
    ADD CONSTRAINT gap_evidence_records_forum_post_id_fkey FOREIGN KEY (forum_post_id) REFERENCES public.forum_posts(id) ON DELETE SET NULL;


--
-- Name: gap_evidence_records gap_evidence_records_forum_reference_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gap_evidence_records
    ADD CONSTRAINT gap_evidence_records_forum_reference_id_fkey FOREIGN KEY (forum_reference_id) REFERENCES public.forum_references(id) ON DELETE SET NULL;


--
-- Name: gap_evidence_records gap_evidence_records_gap_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gap_evidence_records
    ADD CONSTRAINT gap_evidence_records_gap_id_fkey FOREIGN KEY (gap_id) REFERENCES public.research_gaps(id) ON DELETE CASCADE;


--
-- Name: gap_evidence_records gap_evidence_records_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gap_evidence_records
    ADD CONSTRAINT gap_evidence_records_paper_id_fkey FOREIGN KEY (paper_id) REFERENCES public.papers(id) ON DELETE CASCADE;


--
-- Name: gap_evidence_records gap_evidence_records_project_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gap_evidence_records
    ADD CONSTRAINT gap_evidence_records_project_paper_id_fkey FOREIGN KEY (project_paper_id) REFERENCES public.project_papers(id) ON DELETE SET NULL;


--
-- Name: gap_validations gap_validations_gap_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gap_validations
    ADD CONSTRAINT gap_validations_gap_id_fkey FOREIGN KEY (gap_id) REFERENCES public.research_gaps(id) ON DELETE CASCADE;


--
-- Name: gap_validations gap_validations_reviewer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gap_validations
    ADD CONSTRAINT gap_validations_reviewer_id_fkey FOREIGN KEY (reviewer_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: github_connections github_connections_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.github_connections
    ADD CONSTRAINT github_connections_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: human_reviews human_reviews_assignment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.human_reviews
    ADD CONSTRAINT human_reviews_assignment_id_fkey FOREIGN KEY (assignment_id) REFERENCES public.reviewer_assignments(id) ON DELETE CASCADE;


--
-- Name: human_reviews human_reviews_reviewer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.human_reviews
    ADD CONSTRAINT human_reviews_reviewer_id_fkey FOREIGN KEY (reviewer_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: human_reviews human_reviews_revision_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.human_reviews
    ADD CONSTRAINT human_reviews_revision_id_fkey FOREIGN KEY (revision_id) REFERENCES public.submission_revisions(id) ON DELETE RESTRICT;


--
-- Name: human_reviews human_reviews_submission_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.human_reviews
    ADD CONSTRAINT human_reviews_submission_id_fkey FOREIGN KEY (submission_id) REFERENCES public.submissions(id) ON DELETE CASCADE;


--
-- Name: human_reviews human_reviews_template_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.human_reviews
    ADD CONSTRAINT human_reviews_template_id_fkey FOREIGN KEY (template_id) REFERENCES public.review_templates(id) ON DELETE SET NULL;


--
-- Name: human_reviews human_reviews_template_version_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.human_reviews
    ADD CONSTRAINT human_reviews_template_version_id_fkey FOREIGN KEY (template_version_id) REFERENCES public.review_template_versions(id) ON DELETE RESTRICT;


--
-- Name: ingest_dead_letters ingest_dead_letters_attempt_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ingest_dead_letters
    ADD CONSTRAINT ingest_dead_letters_attempt_id_fkey FOREIGN KEY (attempt_id) REFERENCES public.openalex_ingest_page_attempts(id) ON DELETE SET NULL;


--
-- Name: ingest_dead_letters ingest_dead_letters_campaign_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ingest_dead_letters
    ADD CONSTRAINT ingest_dead_letters_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES public.openalex_ingest_campaigns(id) ON DELETE CASCADE;


--
-- Name: ingest_dead_letters ingest_dead_letters_partition_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ingest_dead_letters
    ADD CONSTRAINT ingest_dead_letters_partition_id_fkey FOREIGN KEY (partition_id) REFERENCES public.openalex_ingest_partitions(id) ON DELETE SET NULL;


--
-- Name: institution_domains institution_domains_institution_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.institution_domains
    ADD CONSTRAINT institution_domains_institution_id_fkey FOREIGN KEY (institution_id) REFERENCES public.institutions(id) ON DELETE CASCADE;


--
-- Name: journal_issns journal_issns_journal_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.journal_issns
    ADD CONSTRAINT journal_issns_journal_id_fkey FOREIGN KEY (journal_id) REFERENCES public.journals(id) ON DELETE CASCADE;


--
-- Name: keywords keywords_merged_into_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.keywords
    ADD CONSTRAINT keywords_merged_into_id_fkey FOREIGN KEY (merged_into_id) REFERENCES public.keywords(id) ON DELETE SET NULL;


--
-- Name: knowledge_relations knowledge_relations_chunk_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_relations
    ADD CONSTRAINT knowledge_relations_chunk_id_fkey FOREIGN KEY (chunk_id) REFERENCES public.paper_chunks(id) ON DELETE CASCADE;


--
-- Name: knowledge_relations knowledge_relations_entity_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knowledge_relations
    ADD CONSTRAINT knowledge_relations_entity_id_fkey FOREIGN KEY (entity_id) REFERENCES public.knowledge_entities(id) ON DELETE RESTRICT;


--
-- Name: literature_corpora literature_corpora_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.literature_corpora
    ADD CONSTRAINT literature_corpora_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: literature_corpora literature_corpora_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.literature_corpora
    ADD CONSTRAINT literature_corpora_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;


--
-- Name: manuscript_ai_acceptances manuscript_ai_acceptance_run_scope_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_ai_acceptances
    ADD CONSTRAINT manuscript_ai_acceptance_run_scope_fk FOREIGN KEY (run_id, project_id, workspace_id, accepted_by_id) REFERENCES public.ai_runs(id, project_id, workspace_id, owner_id);


--
-- Name: manuscript_ai_acceptances manuscript_ai_acceptance_workspace_scope_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_ai_acceptances
    ADD CONSTRAINT manuscript_ai_acceptance_workspace_scope_fk FOREIGN KEY (workspace_id, project_id) REFERENCES public.draft_workspaces(id, project_id);


--
-- Name: manuscript_ai_acceptances manuscript_ai_acceptances_accepted_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_ai_acceptances
    ADD CONSTRAINT manuscript_ai_acceptances_accepted_by_id_fkey FOREIGN KEY (accepted_by_id) REFERENCES public.users(id);


--
-- Name: manuscript_ai_acceptances manuscript_ai_acceptances_file_id_workspace_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_ai_acceptances
    ADD CONSTRAINT manuscript_ai_acceptances_file_id_workspace_id_fkey FOREIGN KEY (file_id, workspace_id) REFERENCES public.manuscript_files(id, workspace_id);


--
-- Name: manuscript_ai_acceptances manuscript_ai_acceptances_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_ai_acceptances
    ADD CONSTRAINT manuscript_ai_acceptances_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id);


--
-- Name: manuscript_ai_acceptances manuscript_ai_acceptances_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_ai_acceptances
    ADD CONSTRAINT manuscript_ai_acceptances_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.ai_runs(id);


--
-- Name: manuscript_ai_acceptances manuscript_ai_acceptances_workspace_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_ai_acceptances
    ADD CONSTRAINT manuscript_ai_acceptances_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.draft_workspaces(id);


--
-- Name: manuscript_attribution_checks manuscript_attribution_checks_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_attribution_checks
    ADD CONSTRAINT manuscript_attribution_checks_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: manuscript_attribution_checks manuscript_attribution_checks_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_attribution_checks
    ADD CONSTRAINT manuscript_attribution_checks_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE RESTRICT;


--
-- Name: manuscript_attribution_checks manuscript_attribution_checks_snapshot_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_attribution_checks
    ADD CONSTRAINT manuscript_attribution_checks_snapshot_fkey FOREIGN KEY (snapshot_id, project_id) REFERENCES public.manuscript_snapshots(id, project_id) ON DELETE RESTRICT;


--
-- Name: manuscript_attribution_checks manuscript_attribution_checks_workspace_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_attribution_checks
    ADD CONSTRAINT manuscript_attribution_checks_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.draft_workspaces(id) ON DELETE RESTRICT;


--
-- Name: manuscript_attribution_decisions manuscript_attribution_decisions_check_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_attribution_decisions
    ADD CONSTRAINT manuscript_attribution_decisions_check_fkey FOREIGN KEY (check_id, project_id) REFERENCES public.manuscript_attribution_checks(id, project_id) ON DELETE RESTRICT;


--
-- Name: manuscript_attribution_decisions manuscript_attribution_decisions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_attribution_decisions
    ADD CONSTRAINT manuscript_attribution_decisions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: manuscript_compilations manuscript_compilations_requested_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_compilations
    ADD CONSTRAINT manuscript_compilations_requested_by_id_fkey FOREIGN KEY (requested_by_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: manuscript_compilations manuscript_compilations_snapshot_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_compilations
    ADD CONSTRAINT manuscript_compilations_snapshot_id_fkey FOREIGN KEY (snapshot_id) REFERENCES public.manuscript_snapshots(id) ON DELETE RESTRICT;


--
-- Name: manuscript_files manuscript_files_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_files
    ADD CONSTRAINT manuscript_files_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: manuscript_files manuscript_files_workspace_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_files
    ADD CONSTRAINT manuscript_files_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.draft_workspaces(id) ON DELETE RESTRICT;


--
-- Name: manuscript_integrity_acknowledgements manuscript_integrity_acknowledgements_record_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_integrity_acknowledgements
    ADD CONSTRAINT manuscript_integrity_acknowledgements_record_id_fkey FOREIGN KEY (record_id) REFERENCES public.manuscript_integrity_records(id);


--
-- Name: manuscript_integrity_acknowledgements manuscript_integrity_acknowledgements_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_integrity_acknowledgements
    ADD CONSTRAINT manuscript_integrity_acknowledgements_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);


--
-- Name: manuscript_integrity_records manuscript_integrity_records_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_integrity_records
    ADD CONSTRAINT manuscript_integrity_records_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id);


--
-- Name: manuscript_integrity_records manuscript_integrity_records_snapshot_id_project_id_worksp_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_integrity_records
    ADD CONSTRAINT manuscript_integrity_records_snapshot_id_project_id_worksp_fkey FOREIGN KEY (snapshot_id, project_id, workspace_id) REFERENCES public.manuscript_snapshots(id, project_id, workspace_id);


--
-- Name: manuscript_remote_bindings manuscript_remote_bindings_updated_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_remote_bindings
    ADD CONSTRAINT manuscript_remote_bindings_updated_by_id_fkey FOREIGN KEY (updated_by_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: manuscript_remote_bindings manuscript_remote_bindings_workspace_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_remote_bindings
    ADD CONSTRAINT manuscript_remote_bindings_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.draft_workspaces(id) ON DELETE CASCADE;


--
-- Name: manuscript_snapshot_assets manuscript_snapshot_assets_file_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_snapshot_assets
    ADD CONSTRAINT manuscript_snapshot_assets_file_id_fkey FOREIGN KEY (file_id) REFERENCES public.manuscript_files(id) ON DELETE RESTRICT;


--
-- Name: manuscript_snapshot_assets manuscript_snapshot_assets_snapshot_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_snapshot_assets
    ADD CONSTRAINT manuscript_snapshot_assets_snapshot_id_fkey FOREIGN KEY (snapshot_id) REFERENCES public.manuscript_snapshots(id) ON DELETE RESTRICT;


--
-- Name: manuscript_snapshots manuscript_snapshots_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_snapshots
    ADD CONSTRAINT manuscript_snapshots_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: manuscript_snapshots manuscript_snapshots_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_snapshots
    ADD CONSTRAINT manuscript_snapshots_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE RESTRICT;


--
-- Name: manuscript_snapshots manuscript_snapshots_workspace_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_snapshots
    ADD CONSTRAINT manuscript_snapshots_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.draft_workspaces(id) ON DELETE RESTRICT;


--
-- Name: manuscript_suggestions manuscript_suggestion_file_scope; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_suggestions
    ADD CONSTRAINT manuscript_suggestion_file_scope FOREIGN KEY (file_id, workspace_id) REFERENCES public.manuscript_files(id, workspace_id) ON DELETE CASCADE;


--
-- Name: manuscript_suggestions manuscript_suggestions_author_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_suggestions
    ADD CONSTRAINT manuscript_suggestions_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: manuscript_suggestions manuscript_suggestions_resolved_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_suggestions
    ADD CONSTRAINT manuscript_suggestions_resolved_by_id_fkey FOREIGN KEY (resolved_by_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: manuscript_suggestions manuscript_suggestions_workspace_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_suggestions
    ADD CONSTRAINT manuscript_suggestions_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.draft_workspaces(id) ON DELETE CASCADE;


--
-- Name: manuscript_updates manuscript_updates_actor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_updates
    ADD CONSTRAINT manuscript_updates_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: manuscript_updates manuscript_updates_file_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_updates
    ADD CONSTRAINT manuscript_updates_file_id_fkey FOREIGN KEY (file_id) REFERENCES public.manuscript_files(id) ON DELETE RESTRICT;


--
-- Name: manuscript_writing_reports manuscript_writing_reports_actor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_writing_reports
    ADD CONSTRAINT manuscript_writing_reports_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.users(id);


--
-- Name: manuscript_writing_reports manuscript_writing_reports_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_writing_reports
    ADD CONSTRAINT manuscript_writing_reports_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id);


--
-- Name: manuscript_writing_reports manuscript_writing_reports_snapshot_id_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_writing_reports
    ADD CONSTRAINT manuscript_writing_reports_snapshot_id_project_id_fkey FOREIGN KEY (snapshot_id, project_id) REFERENCES public.manuscript_snapshots(id, project_id);


--
-- Name: manuscript_writing_reports manuscript_writing_reports_workspace_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manuscript_writing_reports
    ADD CONSTRAINT manuscript_writing_reports_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.draft_workspaces(id);


--
-- Name: mcp_tool_runs mcp_tool_runs_report_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mcp_tool_runs
    ADD CONSTRAINT mcp_tool_runs_report_id_fkey FOREIGN KEY (report_id) REFERENCES public.reports(id) ON DELETE SET NULL;


--
-- Name: mcp_tool_runs mcp_tool_runs_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mcp_tool_runs
    ADD CONSTRAINT mcp_tool_runs_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: mentor_access mentor_access_configured_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_access
    ADD CONSTRAINT mentor_access_configured_by_id_fkey FOREIGN KEY (configured_by_id) REFERENCES public.users(id);


--
-- Name: mentor_access_events mentor_access_events_access_id_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_access_events
    ADD CONSTRAINT mentor_access_events_access_id_project_id_fkey FOREIGN KEY (access_id, project_id) REFERENCES public.mentor_access(id, project_id);


--
-- Name: mentor_access_events mentor_access_events_actor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_access_events
    ADD CONSTRAINT mentor_access_events_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.users(id);


--
-- Name: mentor_access mentor_access_mentor_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_access
    ADD CONSTRAINT mentor_access_mentor_user_id_fkey FOREIGN KEY (mentor_user_id) REFERENCES public.users(id);


--
-- Name: mentor_access mentor_access_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_access
    ADD CONSTRAINT mentor_access_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id);


--
-- Name: mentor_access mentor_access_relationship_id_project_id_mentor_user_id_re_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_access
    ADD CONSTRAINT mentor_access_relationship_id_project_id_mentor_user_id_re_fkey FOREIGN KEY (relationship_id, project_id, mentor_user_id, request_id) REFERENCES public.mentor_relationships(id, project_id, mentor_user_id, source_request_id);


--
-- Name: mentor_access mentor_access_request_id_project_id_mentor_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_access
    ADD CONSTRAINT mentor_access_request_id_project_id_mentor_user_id_fkey FOREIGN KEY (request_id, project_id, mentor_user_id) REFERENCES public.mentorship_requests(id, project_id, mentor_user_id);


--
-- Name: mentor_agreements mentor_agreements_access_id_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_agreements
    ADD CONSTRAINT mentor_agreements_access_id_project_id_fkey FOREIGN KEY (access_id, project_id) REFERENCES public.mentor_access(id, project_id);


--
-- Name: mentor_agreements mentor_agreements_proposed_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_agreements
    ADD CONSTRAINT mentor_agreements_proposed_by_id_fkey FOREIGN KEY (proposed_by_id) REFERENCES public.users(id);


--
-- Name: mentor_agreements mentor_agreements_responded_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_agreements
    ADD CONSTRAINT mentor_agreements_responded_by_id_fkey FOREIGN KEY (responded_by_id) REFERENCES public.users(id);


--
-- Name: mentor_candidates mentor_candidates_mentor_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_candidates
    ADD CONSTRAINT mentor_candidates_mentor_user_id_fkey FOREIGN KEY (mentor_user_id) REFERENCES public.users(id);


--
-- Name: mentor_candidates mentor_candidates_plan_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_candidates
    ADD CONSTRAINT mentor_candidates_plan_id_fkey FOREIGN KEY (plan_id) REFERENCES public.mentor_invitation_plans(id) ON DELETE CASCADE;


--
-- Name: mentor_feedback mentor_feedback_access_id_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_feedback
    ADD CONSTRAINT mentor_feedback_access_id_project_id_fkey FOREIGN KEY (access_id, project_id) REFERENCES public.mentor_access(id, project_id);


--
-- Name: mentor_feedback mentor_feedback_author_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_feedback
    ADD CONSTRAINT mentor_feedback_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.users(id);


--
-- Name: mentor_feedback mentor_feedback_handled_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_feedback
    ADD CONSTRAINT mentor_feedback_handled_by_id_fkey FOREIGN KEY (handled_by_id) REFERENCES public.users(id);


--
-- Name: mentor_feedback mentor_feedback_reply_to_id_access_id_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_feedback
    ADD CONSTRAINT mentor_feedback_reply_to_id_access_id_project_id_fkey FOREIGN KEY (reply_to_id, access_id, project_id) REFERENCES public.mentor_feedback(id, access_id, project_id);


--
-- Name: mentor_feedback mentor_feedback_share_id_access_id_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_feedback
    ADD CONSTRAINT mentor_feedback_share_id_access_id_project_id_fkey FOREIGN KEY (share_id, access_id, project_id) REFERENCES public.mentor_resource_shares(id, access_id, project_id);


--
-- Name: mentor_invitation_plans mentor_invitation_plans_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_invitation_plans
    ADD CONSTRAINT mentor_invitation_plans_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id);


--
-- Name: mentor_invitation_plans mentor_invitation_plans_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_invitation_plans
    ADD CONSTRAINT mentor_invitation_plans_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: mentor_relationships mentor_relationships_mentor_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_relationships
    ADD CONSTRAINT mentor_relationships_mentor_user_id_fkey FOREIGN KEY (mentor_user_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: mentor_relationships mentor_relationships_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_relationships
    ADD CONSTRAINT mentor_relationships_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: mentor_relationships mentor_relationships_source_request_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_relationships
    ADD CONSTRAINT mentor_relationships_source_request_id_fkey FOREIGN KEY (source_request_id) REFERENCES public.mentorship_requests(id) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: mentor_resource_shares mentor_resource_shares_access_id_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_resource_shares
    ADD CONSTRAINT mentor_resource_shares_access_id_project_id_fkey FOREIGN KEY (access_id, project_id) REFERENCES public.mentor_access(id, project_id);


--
-- Name: mentor_resource_shares mentor_resource_shares_shared_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_resource_shares
    ADD CONSTRAINT mentor_resource_shares_shared_by_id_fkey FOREIGN KEY (shared_by_id) REFERENCES public.users(id);


--
-- Name: mentor_suggestions mentor_suggestions_mentor_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_suggestions
    ADD CONSTRAINT mentor_suggestions_mentor_user_id_fkey FOREIGN KEY (mentor_user_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: mentor_suggestions mentor_suggestions_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_suggestions
    ADD CONSTRAINT mentor_suggestions_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: mentor_suggestions mentor_suggestions_request_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_suggestions
    ADD CONSTRAINT mentor_suggestions_request_id_fkey FOREIGN KEY (request_id) REFERENCES public.mentorship_requests(id) ON DELETE SET NULL;


--
-- Name: mentor_suggestions mentor_suggestions_resolved_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_suggestions
    ADD CONSTRAINT mentor_suggestions_resolved_by_fkey FOREIGN KEY (resolved_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: mentor_suggestions mentor_suggestions_suggested_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentor_suggestions
    ADD CONSTRAINT mentor_suggestions_suggested_by_fkey FOREIGN KEY (suggested_by) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: mentorship_application_events mentorship_application_events_actor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentorship_application_events
    ADD CONSTRAINT mentorship_application_events_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.users(id);


--
-- Name: mentorship_application_events mentorship_application_events_application_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentorship_application_events
    ADD CONSTRAINT mentorship_application_events_application_id_fkey FOREIGN KEY (application_id) REFERENCES public.mentorship_applications(id) ON DELETE CASCADE;


--
-- Name: mentorship_application_notes mentorship_application_notes_application_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentorship_application_notes
    ADD CONSTRAINT mentorship_application_notes_application_id_fkey FOREIGN KEY (application_id) REFERENCES public.mentorship_applications(id) ON DELETE CASCADE;


--
-- Name: mentorship_application_notes mentorship_application_notes_author_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentorship_application_notes
    ADD CONSTRAINT mentorship_application_notes_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.users(id);


--
-- Name: mentorship_applications mentorship_applications_lecturer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentorship_applications
    ADD CONSTRAINT mentorship_applications_lecturer_id_fkey FOREIGN KEY (lecturer_id) REFERENCES public.users(id);


--
-- Name: mentorship_applications mentorship_applications_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentorship_applications
    ADD CONSTRAINT mentorship_applications_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: mentorship_attachments mentorship_attachments_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentorship_attachments
    ADD CONSTRAINT mentorship_attachments_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: mentorship_attachments mentorship_attachments_uploaded_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentorship_attachments
    ADD CONSTRAINT mentorship_attachments_uploaded_by_id_fkey FOREIGN KEY (uploaded_by_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: mentorship_drafts mentorship_drafts_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentorship_drafts
    ADD CONSTRAINT mentorship_drafts_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: mentorship_drafts mentorship_drafts_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentorship_drafts
    ADD CONSTRAINT mentorship_drafts_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: mentorship_requests mentorship_request_application_scope_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentorship_requests
    ADD CONSTRAINT mentorship_request_application_scope_fk FOREIGN KEY (application_id, project_id, mentor_user_id) REFERENCES public.mentorship_applications(id, project_id, lecturer_id);


--
-- Name: mentorship_request_attachments mentorship_request_attachments_attachment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentorship_request_attachments
    ADD CONSTRAINT mentorship_request_attachments_attachment_id_fkey FOREIGN KEY (attachment_id) REFERENCES public.mentorship_attachments(id) ON DELETE CASCADE;


--
-- Name: mentorship_request_attachments mentorship_request_attachments_request_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentorship_request_attachments
    ADD CONSTRAINT mentorship_request_attachments_request_id_fkey FOREIGN KEY (request_id) REFERENCES public.mentorship_requests(id) ON DELETE CASCADE;


--
-- Name: mentorship_request_messages mentorship_request_messages_author_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentorship_request_messages
    ADD CONSTRAINT mentorship_request_messages_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: mentorship_request_messages mentorship_request_messages_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentorship_request_messages
    ADD CONSTRAINT mentorship_request_messages_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: mentorship_request_messages mentorship_request_messages_request_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentorship_request_messages
    ADD CONSTRAINT mentorship_request_messages_request_id_fkey FOREIGN KEY (request_id) REFERENCES public.mentorship_requests(id) ON DELETE CASCADE;


--
-- Name: mentorship_requests mentorship_requests_candidate_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentorship_requests
    ADD CONSTRAINT mentorship_requests_candidate_id_fkey FOREIGN KEY (candidate_id) REFERENCES public.mentor_candidates(id);


--
-- Name: mentorship_requests mentorship_requests_mentor_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentorship_requests
    ADD CONSTRAINT mentorship_requests_mentor_user_id_fkey FOREIGN KEY (mentor_user_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: mentorship_requests mentorship_requests_previous_request_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentorship_requests
    ADD CONSTRAINT mentorship_requests_previous_request_id_fkey FOREIGN KEY (previous_request_id) REFERENCES public.mentorship_requests(id) ON DELETE SET NULL;


--
-- Name: mentorship_requests mentorship_requests_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentorship_requests
    ADD CONSTRAINT mentorship_requests_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: mentorship_requests mentorship_requests_requested_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mentorship_requests
    ADD CONSTRAINT mentorship_requests_requested_by_fkey FOREIGN KEY (requested_by) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: notification_reads notification_reads_notification_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_reads
    ADD CONSTRAINT notification_reads_notification_id_fkey FOREIGN KEY (notification_id) REFERENCES public.notifications(id) ON DELETE CASCADE;


--
-- Name: notification_reads notification_reads_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_reads
    ADD CONSTRAINT notification_reads_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: notifications notifications_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_paper_id_fkey FOREIGN KEY (paper_id) REFERENCES public.papers(id) ON DELETE SET NULL;


--
-- Name: notifications notifications_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: oauth_accounts oauth_accounts_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oauth_accounts
    ADD CONSTRAINT oauth_accounts_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: openalex_ingest_campaigns openalex_ingest_campaigns_target_tag_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.openalex_ingest_campaigns
    ADD CONSTRAINT openalex_ingest_campaigns_target_tag_id_fkey FOREIGN KEY (target_tag_id) REFERENCES public.tags(id) ON DELETE SET NULL;


--
-- Name: openalex_ingest_page_attempts openalex_ingest_page_attempts_campaign_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.openalex_ingest_page_attempts
    ADD CONSTRAINT openalex_ingest_page_attempts_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES public.openalex_ingest_campaigns(id) ON DELETE CASCADE;


--
-- Name: openalex_ingest_page_attempts openalex_ingest_page_attempts_partition_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.openalex_ingest_page_attempts
    ADD CONSTRAINT openalex_ingest_page_attempts_partition_id_fkey FOREIGN KEY (partition_id) REFERENCES public.openalex_ingest_partitions(id) ON DELETE CASCADE;


--
-- Name: openalex_ingest_partitions openalex_ingest_partitions_campaign_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.openalex_ingest_partitions
    ADD CONSTRAINT openalex_ingest_partitions_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES public.openalex_ingest_campaigns(id) ON DELETE CASCADE;


--
-- Name: openalex_refresh_watermarks openalex_refresh_watermarks_last_campaign_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.openalex_refresh_watermarks
    ADD CONSTRAINT openalex_refresh_watermarks_last_campaign_id_fkey FOREIGN KEY (last_campaign_id) REFERENCES public.openalex_ingest_campaigns(id) ON DELETE SET NULL;


--
-- Name: orcid_imported_records orcid_imported_records_identity_link_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orcid_imported_records
    ADD CONSTRAINT orcid_imported_records_identity_link_id_fkey FOREIGN KEY (identity_link_id) REFERENCES public.academic_identity_links(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: orcid_imported_records orcid_imported_records_matched_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orcid_imported_records
    ADD CONSTRAINT orcid_imported_records_matched_paper_id_fkey FOREIGN KEY (matched_paper_id) REFERENCES public.papers(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: orcid_imported_records orcid_imported_records_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orcid_imported_records
    ADD CONSTRAINT orcid_imported_records_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: orcid_recovery_requests orcid_recovery_requests_destination_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orcid_recovery_requests
    ADD CONSTRAINT orcid_recovery_requests_destination_user_id_fkey FOREIGN KEY (destination_user_id) REFERENCES public.users(id);


--
-- Name: orcid_recovery_requests orcid_recovery_requests_reviewed_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orcid_recovery_requests
    ADD CONSTRAINT orcid_recovery_requests_reviewed_by_id_fkey FOREIGN KEY (reviewed_by_id) REFERENCES public.users(id);


--
-- Name: orcid_recovery_requests orcid_recovery_requests_source_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orcid_recovery_requests
    ADD CONSTRAINT orcid_recovery_requests_source_user_id_fkey FOREIGN KEY (source_user_id) REFERENCES public.users(id);


--
-- Name: orcid_sync_states orcid_sync_states_identity_link_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orcid_sync_states
    ADD CONSTRAINT orcid_sync_states_identity_link_id_fkey FOREIGN KEY (identity_link_id) REFERENCES public.academic_identity_links(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: orcid_sync_states orcid_sync_states_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orcid_sync_states
    ADD CONSTRAINT orcid_sync_states_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: paper_authors paper_authors_author_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paper_authors
    ADD CONSTRAINT paper_authors_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.authors(id) ON DELETE SET NULL;


--
-- Name: paper_authors paper_authors_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paper_authors
    ADD CONSTRAINT paper_authors_paper_id_fkey FOREIGN KEY (paper_id) REFERENCES public.papers(id) ON DELETE CASCADE;


--
-- Name: paper_chunks paper_chunks_document_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paper_chunks
    ADD CONSTRAINT paper_chunks_document_id_fkey FOREIGN KEY (document_id) REFERENCES public.paper_documents(id) ON DELETE CASCADE;


--
-- Name: paper_cohort_memberships paper_cohort_memberships_campaign_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paper_cohort_memberships
    ADD CONSTRAINT paper_cohort_memberships_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES public.openalex_ingest_campaigns(id) ON DELETE CASCADE;


--
-- Name: paper_cohort_memberships paper_cohort_memberships_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paper_cohort_memberships
    ADD CONSTRAINT paper_cohort_memberships_paper_id_fkey FOREIGN KEY (paper_id) REFERENCES public.papers(id) ON DELETE CASCADE;


--
-- Name: paper_documents paper_documents_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paper_documents
    ADD CONSTRAINT paper_documents_paper_id_fkey FOREIGN KEY (paper_id) REFERENCES public.papers(id) ON DELETE CASCADE;


--
-- Name: paper_downloads paper_downloads_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paper_downloads
    ADD CONSTRAINT paper_downloads_paper_id_fkey FOREIGN KEY (paper_id) REFERENCES public.papers(id) ON DELETE CASCADE;


--
-- Name: paper_downloads paper_downloads_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paper_downloads
    ADD CONSTRAINT paper_downloads_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: paper_format_checks paper_format_checks_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paper_format_checks
    ADD CONSTRAINT paper_format_checks_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: paper_identities paper_identities_first_seen_campaign_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paper_identities
    ADD CONSTRAINT paper_identities_first_seen_campaign_id_fkey FOREIGN KEY (first_seen_campaign_id) REFERENCES public.openalex_ingest_campaigns(id) ON DELETE SET NULL;


--
-- Name: paper_identities paper_identities_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paper_identities
    ADD CONSTRAINT paper_identities_paper_id_fkey FOREIGN KEY (paper_id) REFERENCES public.papers(id) ON DELETE CASCADE;


--
-- Name: paper_keywords paper_keywords_keyword_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paper_keywords
    ADD CONSTRAINT paper_keywords_keyword_id_fkey FOREIGN KEY (keyword_id) REFERENCES public.keywords(id) ON DELETE SET NULL;


--
-- Name: paper_keywords paper_keywords_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paper_keywords
    ADD CONSTRAINT paper_keywords_paper_id_fkey FOREIGN KEY (paper_id) REFERENCES public.papers(id) ON DELETE CASCADE;


--
-- Name: paper_quality_checks paper_quality_checks_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paper_quality_checks
    ADD CONSTRAINT paper_quality_checks_paper_id_fkey FOREIGN KEY (paper_id) REFERENCES public.papers(id) ON DELETE CASCADE;


--
-- Name: paper_reviews paper_reviews_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paper_reviews
    ADD CONSTRAINT paper_reviews_paper_id_fkey FOREIGN KEY (paper_id) REFERENCES public.papers(id) ON DELETE SET NULL;


--
-- Name: paper_reviews paper_reviews_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paper_reviews
    ADD CONSTRAINT paper_reviews_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: paper_source_records paper_source_records_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paper_source_records
    ADD CONSTRAINT paper_source_records_paper_id_fkey FOREIGN KEY (paper_id) REFERENCES public.papers(id) ON DELETE CASCADE;


--
-- Name: paper_source_records paper_source_records_provider_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paper_source_records
    ADD CONSTRAINT paper_source_records_provider_id_fkey FOREIGN KEY (provider_id) REFERENCES public.api_providers(id) ON DELETE RESTRICT;


--
-- Name: paper_tags paper_tags_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paper_tags
    ADD CONSTRAINT paper_tags_paper_id_fkey FOREIGN KEY (paper_id) REFERENCES public.papers(id) ON DELETE CASCADE;


--
-- Name: paper_tags paper_tags_tag_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paper_tags
    ADD CONSTRAINT paper_tags_tag_id_fkey FOREIGN KEY (tag_id) REFERENCES public.tags(id) ON DELETE CASCADE;


--
-- Name: paper_topics paper_topics_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paper_topics
    ADD CONSTRAINT paper_topics_paper_id_fkey FOREIGN KEY (paper_id) REFERENCES public.papers(id) ON DELETE CASCADE;


--
-- Name: paper_topics paper_topics_topic_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paper_topics
    ADD CONSTRAINT paper_topics_topic_id_fkey FOREIGN KEY (topic_id) REFERENCES public.research_topics(id) ON DELETE SET NULL;


--
-- Name: paper_translations paper_translations_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.paper_translations
    ADD CONSTRAINT paper_translations_paper_id_fkey FOREIGN KEY (paper_id) REFERENCES public.papers(id) ON DELETE CASCADE;


--
-- Name: papers papers_journal_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.papers
    ADD CONSTRAINT papers_journal_id_fkey FOREIGN KEY (journal_id) REFERENCES public.journals(id) ON DELETE SET NULL;


--
-- Name: papers papers_requested_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.papers
    ADD CONSTRAINT papers_requested_by_id_fkey FOREIGN KEY (requested_by_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: papers papers_uploaded_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.papers
    ADD CONSTRAINT papers_uploaded_by_id_fkey FOREIGN KEY (uploaded_by_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: password_reset_tokens password_reset_tokens_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.password_reset_tokens
    ADD CONSTRAINT password_reset_tokens_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: payment_orders payment_orders_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_orders
    ADD CONSTRAINT payment_orders_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: plan_revisions plan_revisions_changed_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plan_revisions
    ADD CONSTRAINT plan_revisions_changed_by_id_fkey FOREIGN KEY (changed_by_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: plan_revisions plan_revisions_plan_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plan_revisions
    ADD CONSTRAINT plan_revisions_plan_id_fkey FOREIGN KEY (plan_id) REFERENCES public.research_plans(id) ON DELETE CASCADE;


--
-- Name: plan_revisions plan_revisions_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plan_revisions
    ADD CONSTRAINT plan_revisions_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: plan_shares plan_shares_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plan_shares
    ADD CONSTRAINT plan_shares_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: plan_shares plan_shares_relationship_id_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plan_shares
    ADD CONSTRAINT plan_shares_relationship_id_project_id_fkey FOREIGN KEY (relationship_id, project_id) REFERENCES public.mentor_relationships(id, project_id) ON DELETE CASCADE;


--
-- Name: plan_shares plan_shares_revision_id_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plan_shares
    ADD CONSTRAINT plan_shares_revision_id_project_id_fkey FOREIGN KEY (revision_id, project_id) REFERENCES public.plan_revisions(id, project_id) ON DELETE CASCADE;


--
-- Name: plan_shares plan_shares_shared_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plan_shares
    ADD CONSTRAINT plan_shares_shared_by_id_fkey FOREIGN KEY (shared_by_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: platform_ai_connections platform_ai_connections_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_ai_connections
    ADD CONSTRAINT platform_ai_connections_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: platform_api_keys platform_api_keys_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_api_keys
    ADD CONSTRAINT platform_api_keys_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: platform_embedding_connections platform_embedding_connections_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_embedding_connections
    ADD CONSTRAINT platform_embedding_connections_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: project_activities project_activities_actor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_activities
    ADD CONSTRAINT project_activities_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: project_activities project_activities_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_activities
    ADD CONSTRAINT project_activities_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: project_chat_citations project_chat_citations_message_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_chat_citations
    ADD CONSTRAINT project_chat_citations_message_id_fkey FOREIGN KEY (message_id) REFERENCES public.project_chat_messages(id) ON DELETE CASCADE;


--
-- Name: project_chat_citations project_chat_citations_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_chat_citations
    ADD CONSTRAINT project_chat_citations_paper_id_fkey FOREIGN KEY (paper_id) REFERENCES public.papers(id) ON DELETE CASCADE;


--
-- Name: project_chat_messages project_chat_messages_credit_transaction_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_chat_messages
    ADD CONSTRAINT project_chat_messages_credit_transaction_id_fkey FOREIGN KEY (credit_transaction_id) REFERENCES public.credit_transactions(id) ON DELETE SET NULL;


--
-- Name: project_chat_messages project_chat_messages_pinned_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_chat_messages
    ADD CONSTRAINT project_chat_messages_pinned_by_id_fkey FOREIGN KEY (pinned_by_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: project_chat_messages project_chat_messages_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_chat_messages
    ADD CONSTRAINT project_chat_messages_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: project_chat_messages project_chat_messages_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_chat_messages
    ADD CONSTRAINT project_chat_messages_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: project_contribution_history project_contribution_history_actor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_contribution_history
    ADD CONSTRAINT project_contribution_history_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: project_contribution_history project_contribution_history_proposal_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_contribution_history
    ADD CONSTRAINT project_contribution_history_proposal_id_fkey FOREIGN KEY (proposal_id) REFERENCES public.project_contribution_proposals(id) ON DELETE CASCADE;


--
-- Name: project_contribution_proposals project_contribution_proposals_confirmed_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_contribution_proposals
    ADD CONSTRAINT project_contribution_proposals_confirmed_by_id_fkey FOREIGN KEY (confirmed_by_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: project_contribution_proposals project_contribution_proposals_contributor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_contribution_proposals
    ADD CONSTRAINT project_contribution_proposals_contributor_id_fkey FOREIGN KEY (contributor_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: project_contribution_proposals project_contribution_proposals_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_contribution_proposals
    ADD CONSTRAINT project_contribution_proposals_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: project_contribution_proposals project_contribution_proposals_proposed_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_contribution_proposals
    ADD CONSTRAINT project_contribution_proposals_proposed_by_id_fkey FOREIGN KEY (proposed_by_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: project_contribution_proposals project_contribution_proposals_rejected_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_contribution_proposals
    ADD CONSTRAINT project_contribution_proposals_rejected_by_id_fkey FOREIGN KEY (rejected_by_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: project_decisions project_decisions_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_decisions
    ADD CONSTRAINT project_decisions_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: project_decisions project_decisions_recorded_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_decisions
    ADD CONSTRAINT project_decisions_recorded_by_id_fkey FOREIGN KEY (recorded_by_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: project_decisions project_decisions_thread_id_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_decisions
    ADD CONSTRAINT project_decisions_thread_id_project_id_fkey FOREIGN KEY (thread_id, project_id) REFERENCES public.project_discussions(id, project_id) ON DELETE RESTRICT;


--
-- Name: project_discussions project_discussions_author_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_discussions
    ADD CONSTRAINT project_discussions_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: project_discussions project_discussions_mentor_relationship_id_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_discussions
    ADD CONSTRAINT project_discussions_mentor_relationship_id_project_id_fkey FOREIGN KEY (mentor_relationship_id, project_id) REFERENCES public.mentor_relationships(id, project_id) ON DELETE RESTRICT;


--
-- Name: project_discussions project_discussions_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_discussions
    ADD CONSTRAINT project_discussions_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: project_evidence_items project_evidence_items_extracted_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_evidence_items
    ADD CONSTRAINT project_evidence_items_extracted_by_id_fkey FOREIGN KEY (extracted_by_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: project_evidence_items project_evidence_items_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_evidence_items
    ADD CONSTRAINT project_evidence_items_paper_id_fkey FOREIGN KEY (paper_id) REFERENCES public.papers(id) ON DELETE RESTRICT;


--
-- Name: project_evidence_items project_evidence_items_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_evidence_items
    ADD CONSTRAINT project_evidence_items_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: project_evidence_items project_evidence_items_project_id_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_evidence_items
    ADD CONSTRAINT project_evidence_items_project_id_paper_id_fkey FOREIGN KEY (project_id, paper_id) REFERENCES public.project_papers(project_id, paper_id) ON DELETE RESTRICT;


--
-- Name: project_evidence_items project_evidence_items_reviewed_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_evidence_items
    ADD CONSTRAINT project_evidence_items_reviewed_by_id_fkey FOREIGN KEY (reviewed_by_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: project_feasibility_assessments project_feasibility_assessments_assessor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_feasibility_assessments
    ADD CONSTRAINT project_feasibility_assessments_assessor_id_fkey FOREIGN KEY (assessor_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: project_feasibility_assessments project_feasibility_assessments_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_feasibility_assessments
    ADD CONSTRAINT project_feasibility_assessments_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: project_invitations project_invitations_invited_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_invitations
    ADD CONSTRAINT project_invitations_invited_by_id_fkey FOREIGN KEY (invited_by_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: project_invitations project_invitations_invited_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_invitations
    ADD CONSTRAINT project_invitations_invited_user_id_fkey FOREIGN KEY (invited_user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: project_invitations project_invitations_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_invitations
    ADD CONSTRAINT project_invitations_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: project_limitation_sources project_limitation_sources_added_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_limitation_sources
    ADD CONSTRAINT project_limitation_sources_added_by_id_fkey FOREIGN KEY (added_by_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: project_limitation_sources project_limitation_sources_project_id_evidence_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_limitation_sources
    ADD CONSTRAINT project_limitation_sources_project_id_evidence_item_id_fkey FOREIGN KEY (project_id, evidence_item_id) REFERENCES public.project_evidence_items(project_id, id) ON DELETE CASCADE;


--
-- Name: project_limitation_sources project_limitation_sources_project_id_limitation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_limitation_sources
    ADD CONSTRAINT project_limitation_sources_project_id_limitation_id_fkey FOREIGN KEY (project_id, limitation_id) REFERENCES public.project_limitations(project_id, id) ON DELETE CASCADE;


--
-- Name: project_limitations project_limitations_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_limitations
    ADD CONSTRAINT project_limitations_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: project_limitations project_limitations_gap_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_limitations
    ADD CONSTRAINT project_limitations_gap_id_fkey FOREIGN KEY (gap_id) REFERENCES public.research_gaps(id) ON DELETE SET NULL;


--
-- Name: project_limitations project_limitations_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_limitations
    ADD CONSTRAINT project_limitations_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: project_matrix_criteria project_matrix_criteria_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_matrix_criteria
    ADD CONSTRAINT project_matrix_criteria_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: project_matrix_criteria project_matrix_criteria_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_matrix_criteria
    ADD CONSTRAINT project_matrix_criteria_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: project_members project_members_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_members
    ADD CONSTRAINT project_members_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: project_members project_members_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_members
    ADD CONSTRAINT project_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: project_membership_periods project_membership_periods_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_membership_periods
    ADD CONSTRAINT project_membership_periods_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: project_membership_periods project_membership_periods_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_membership_periods
    ADD CONSTRAINT project_membership_periods_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: project_milestones project_milestones_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_milestones
    ADD CONSTRAINT project_milestones_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: project_milestones project_milestones_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_milestones
    ADD CONSTRAINT project_milestones_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: project_paper_files project_paper_files_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_paper_files
    ADD CONSTRAINT project_paper_files_paper_id_fkey FOREIGN KEY (paper_id) REFERENCES public.papers(id) ON DELETE RESTRICT;


--
-- Name: project_paper_files project_paper_files_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_paper_files
    ADD CONSTRAINT project_paper_files_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: project_paper_files project_paper_files_project_id_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_paper_files
    ADD CONSTRAINT project_paper_files_project_id_paper_id_fkey FOREIGN KEY (project_id, paper_id) REFERENCES public.project_papers(project_id, paper_id) ON DELETE RESTRICT;


--
-- Name: project_paper_files project_paper_files_uploaded_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_paper_files
    ADD CONSTRAINT project_paper_files_uploaded_by_id_fkey FOREIGN KEY (uploaded_by_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: project_papers project_papers_added_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_papers
    ADD CONSTRAINT project_papers_added_by_id_fkey FOREIGN KEY (added_by_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: project_papers project_papers_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_papers
    ADD CONSTRAINT project_papers_paper_id_fkey FOREIGN KEY (paper_id) REFERENCES public.papers(id) ON DELETE CASCADE;


--
-- Name: project_papers project_papers_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_papers
    ADD CONSTRAINT project_papers_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: project_screening_decisions project_screening_decisions_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_screening_decisions
    ADD CONSTRAINT project_screening_decisions_paper_id_fkey FOREIGN KEY (paper_id) REFERENCES public.papers(id) ON DELETE RESTRICT;


--
-- Name: project_screening_decisions project_screening_decisions_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_screening_decisions
    ADD CONSTRAINT project_screening_decisions_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: project_screening_decisions project_screening_decisions_project_id_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_screening_decisions
    ADD CONSTRAINT project_screening_decisions_project_id_paper_id_fkey FOREIGN KEY (project_id, paper_id) REFERENCES public.project_papers(project_id, paper_id) ON DELETE RESTRICT;


--
-- Name: project_screening_decisions project_screening_decisions_reviewer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_screening_decisions
    ADD CONSTRAINT project_screening_decisions_reviewer_id_fkey FOREIGN KEY (reviewer_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: project_tasks project_tasks_assignee_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_tasks
    ADD CONSTRAINT project_tasks_assignee_id_fkey FOREIGN KEY (assignee_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: project_tasks project_tasks_completed_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_tasks
    ADD CONSTRAINT project_tasks_completed_by_id_fkey FOREIGN KEY (completed_by_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: project_tasks project_tasks_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_tasks
    ADD CONSTRAINT project_tasks_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: project_tasks project_tasks_milestone_id_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_tasks
    ADD CONSTRAINT project_tasks_milestone_id_project_id_fkey FOREIGN KEY (milestone_id, project_id) REFERENCES public.project_milestones(id, project_id) ON DELETE RESTRICT;


--
-- Name: project_tasks project_tasks_parent_scope_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_tasks
    ADD CONSTRAINT project_tasks_parent_scope_fk FOREIGN KEY (parent_task_id, project_id) REFERENCES public.project_tasks(id, project_id) ON DELETE RESTRICT;


--
-- Name: project_tasks project_tasks_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_tasks
    ADD CONSTRAINT project_tasks_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: project_team_message_reads project_team_message_reads_message_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_team_message_reads
    ADD CONSTRAINT project_team_message_reads_message_id_fkey FOREIGN KEY (message_id) REFERENCES public.project_team_messages(id) ON DELETE CASCADE;


--
-- Name: project_team_message_reads project_team_message_reads_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_team_message_reads
    ADD CONSTRAINT project_team_message_reads_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: project_team_messages project_team_messages_deleted_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_team_messages
    ADD CONSTRAINT project_team_messages_deleted_by_id_fkey FOREIGN KEY (deleted_by_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: project_team_messages project_team_messages_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_team_messages
    ADD CONSTRAINT project_team_messages_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: project_team_messages project_team_messages_reply_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_team_messages
    ADD CONSTRAINT project_team_messages_reply_fk FOREIGN KEY (reply_to_id, project_id) REFERENCES public.project_team_messages(id, project_id) ON DELETE RESTRICT;


--
-- Name: project_team_messages project_team_messages_sender_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_team_messages
    ADD CONSTRAINT project_team_messages_sender_id_fkey FOREIGN KEY (sender_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: project_team_messages project_team_messages_thread_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_team_messages
    ADD CONSTRAINT project_team_messages_thread_fk FOREIGN KEY (thread_id, project_id) REFERENCES public.project_discussions(id, project_id) ON DELETE RESTRICT;


--
-- Name: project_trend_snapshots project_trend_snapshots_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_trend_snapshots
    ADD CONSTRAINT project_trend_snapshots_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: project_trend_snapshots project_trend_snapshots_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_trend_snapshots
    ADD CONSTRAINT project_trend_snapshots_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: project_workspace_comments project_workspace_comments_author_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_workspace_comments
    ADD CONSTRAINT project_workspace_comments_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: project_workspace_comments project_workspace_comments_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_workspace_comments
    ADD CONSTRAINT project_workspace_comments_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: project_workspace_revisions project_workspace_revisions_actor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_workspace_revisions
    ADD CONSTRAINT project_workspace_revisions_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: project_workspace_revisions project_workspace_revisions_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_workspace_revisions
    ADD CONSTRAINT project_workspace_revisions_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: projects projects_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projects
    ADD CONSTRAINT projects_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: projects projects_deleted_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projects
    ADD CONSTRAINT projects_deleted_by_id_fkey FOREIGN KEY (deleted_by_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: projects projects_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projects
    ADD CONSTRAINT projects_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: quality_evaluations quality_evaluations_gap_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quality_evaluations
    ADD CONSTRAINT quality_evaluations_gap_id_fkey FOREIGN KEY (gap_id) REFERENCES public.research_gaps(id) ON DELETE CASCADE;


--
-- Name: quality_evaluations quality_evaluations_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quality_evaluations
    ADD CONSTRAINT quality_evaluations_paper_id_fkey FOREIGN KEY (paper_id) REFERENCES public.papers(id) ON DELETE CASCADE;


--
-- Name: quality_evaluations quality_evaluations_report_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quality_evaluations
    ADD CONSTRAINT quality_evaluations_report_id_fkey FOREIGN KEY (report_id) REFERENCES public.reports(id) ON DELETE CASCADE;


--
-- Name: quality_project_assessments quality_project_assessments_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quality_project_assessments
    ADD CONSTRAINT quality_project_assessments_paper_id_fkey FOREIGN KEY (paper_id) REFERENCES public.papers(id) ON DELETE CASCADE;


--
-- Name: quality_project_assessments quality_project_assessments_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quality_project_assessments
    ADD CONSTRAINT quality_project_assessments_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: rag_queries rag_queries_report_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rag_queries
    ADD CONSTRAINT rag_queries_report_id_fkey FOREIGN KEY (report_id) REFERENCES public.reports(id) ON DELETE CASCADE;


--
-- Name: rag_queries rag_queries_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rag_queries
    ADD CONSTRAINT rag_queries_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: rag_query_results rag_query_results_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rag_query_results
    ADD CONSTRAINT rag_query_results_paper_id_fkey FOREIGN KEY (paper_id) REFERENCES public.papers(id) ON DELETE CASCADE;


--
-- Name: rag_query_results rag_query_results_query_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rag_query_results
    ADD CONSTRAINT rag_query_results_query_id_fkey FOREIGN KEY (query_id) REFERENCES public.rag_queries(id) ON DELETE CASCADE;


--
-- Name: recruitment_applications recruitment_applications_applicant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recruitment_applications
    ADD CONSTRAINT recruitment_applications_applicant_id_fkey FOREIGN KEY (applicant_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: recruitment_applications recruitment_applications_decided_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recruitment_applications
    ADD CONSTRAINT recruitment_applications_decided_by_id_fkey FOREIGN KEY (decided_by_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: recruitment_applications recruitment_applications_opening_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recruitment_applications
    ADD CONSTRAINT recruitment_applications_opening_id_fkey FOREIGN KEY (opening_id) REFERENCES public.recruitment_openings(id) ON DELETE CASCADE;


--
-- Name: recruitment_applications recruitment_applications_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recruitment_applications
    ADD CONSTRAINT recruitment_applications_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: recruitment_openings recruitment_openings_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recruitment_openings
    ADD CONSTRAINT recruitment_openings_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: recruitment_openings recruitment_openings_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recruitment_openings
    ADD CONSTRAINT recruitment_openings_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: refresh_tokens refresh_tokens_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refresh_tokens
    ADD CONSTRAINT refresh_tokens_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: report_papers report_papers_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.report_papers
    ADD CONSTRAINT report_papers_paper_id_fkey FOREIGN KEY (paper_id) REFERENCES public.papers(id) ON DELETE CASCADE;


--
-- Name: report_papers report_papers_report_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.report_papers
    ADD CONSTRAINT report_papers_report_id_fkey FOREIGN KEY (report_id) REFERENCES public.reports(id) ON DELETE CASCADE;


--
-- Name: reports reports_credit_transaction_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reports
    ADD CONSTRAINT reports_credit_transaction_id_fkey FOREIGN KEY (credit_transaction_id) REFERENCES public.credit_transactions(id) ON DELETE SET NULL;


--
-- Name: reports reports_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reports
    ADD CONSTRAINT reports_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;


--
-- Name: reports reports_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reports
    ADD CONSTRAINT reports_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: research_contributions research_contributions_contributor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.research_contributions
    ADD CONSTRAINT research_contributions_contributor_id_fkey FOREIGN KEY (contributor_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: research_contributions research_contributions_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.research_contributions
    ADD CONSTRAINT research_contributions_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;


--
-- Name: research_contributions research_contributions_source_project_contribution_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.research_contributions
    ADD CONSTRAINT research_contributions_source_project_contribution_id_fkey FOREIGN KEY (source_project_contribution_id) REFERENCES public.project_contribution_proposals(id) ON DELETE SET NULL;


--
-- Name: research_contributions research_contributions_source_review_assignment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.research_contributions
    ADD CONSTRAINT research_contributions_source_review_assignment_id_fkey FOREIGN KEY (source_review_assignment_id) REFERENCES public.reviewer_assignments(id) ON DELETE SET NULL;


--
-- Name: research_contributions research_contributions_submission_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.research_contributions
    ADD CONSTRAINT research_contributions_submission_id_fkey FOREIGN KEY (submission_id) REFERENCES public.submissions(id) ON DELETE SET NULL;


--
-- Name: research_contributions research_contributions_verified_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.research_contributions
    ADD CONSTRAINT research_contributions_verified_by_id_fkey FOREIGN KEY (verified_by_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: research_evidence_events research_evidence_events_actor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.research_evidence_events
    ADD CONSTRAINT research_evidence_events_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: research_gap_papers research_gap_papers_gap_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.research_gap_papers
    ADD CONSTRAINT research_gap_papers_gap_id_fkey FOREIGN KEY (gap_id) REFERENCES public.research_gaps(id) ON DELETE CASCADE;


--
-- Name: research_gap_papers research_gap_papers_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.research_gap_papers
    ADD CONSTRAINT research_gap_papers_paper_id_fkey FOREIGN KEY (paper_id) REFERENCES public.papers(id) ON DELETE CASCADE;


--
-- Name: research_gaps research_gaps_analysis_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.research_gaps
    ADD CONSTRAINT research_gaps_analysis_id_fkey FOREIGN KEY (analysis_id) REFERENCES public.gap_analyses(id) ON DELETE SET NULL;


--
-- Name: research_gaps research_gaps_corpus_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.research_gaps
    ADD CONSTRAINT research_gaps_corpus_id_fkey FOREIGN KEY (corpus_id) REFERENCES public.literature_corpora(id) ON DELETE SET NULL;


--
-- Name: research_gaps research_gaps_latest_closure_check_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.research_gaps
    ADD CONSTRAINT research_gaps_latest_closure_check_id_fkey FOREIGN KEY (latest_closure_check_id) REFERENCES public.gap_closure_checks(id) ON DELETE SET NULL;


--
-- Name: research_gaps research_gaps_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.research_gaps
    ADD CONSTRAINT research_gaps_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;


--
-- Name: research_gaps research_gaps_source_report_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.research_gaps
    ADD CONSTRAINT research_gaps_source_report_id_fkey FOREIGN KEY (source_report_id) REFERENCES public.reports(id) ON DELETE SET NULL;


--
-- Name: research_gaps research_gaps_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.research_gaps
    ADD CONSTRAINT research_gaps_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: research_integrity_cases research_integrity_cases_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.research_integrity_cases
    ADD CONSTRAINT research_integrity_cases_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE RESTRICT;


--
-- Name: research_integrity_cases research_integrity_cases_reporter_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.research_integrity_cases
    ADD CONSTRAINT research_integrity_cases_reporter_id_fkey FOREIGN KEY (reporter_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: research_integrity_cases research_integrity_cases_resolved_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.research_integrity_cases
    ADD CONSTRAINT research_integrity_cases_resolved_by_id_fkey FOREIGN KEY (resolved_by_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: research_integrity_cases research_integrity_cases_respondent_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.research_integrity_cases
    ADD CONSTRAINT research_integrity_cases_respondent_user_id_fkey FOREIGN KEY (respondent_user_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: research_integrity_events research_integrity_events_actor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.research_integrity_events
    ADD CONSTRAINT research_integrity_events_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: research_integrity_events research_integrity_events_case_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.research_integrity_events
    ADD CONSTRAINT research_integrity_events_case_fkey FOREIGN KEY (case_id, project_id) REFERENCES public.research_integrity_cases(id, project_id) ON DELETE RESTRICT;


--
-- Name: research_plans research_plans_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.research_plans
    ADD CONSTRAINT research_plans_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: research_plans research_plans_updated_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.research_plans
    ADD CONSTRAINT research_plans_updated_by_id_fkey FOREIGN KEY (updated_by_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: research_topics research_topics_parent_topic_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.research_topics
    ADD CONSTRAINT research_topics_parent_topic_id_fkey FOREIGN KEY (parent_topic_id) REFERENCES public.research_topics(id) ON DELETE SET NULL;


--
-- Name: review_conflicts review_conflicts_resolved_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review_conflicts
    ADD CONSTRAINT review_conflicts_resolved_by_id_fkey FOREIGN KEY (resolved_by_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: review_conflicts review_conflicts_reviewer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review_conflicts
    ADD CONSTRAINT review_conflicts_reviewer_id_fkey FOREIGN KEY (reviewer_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: review_conflicts review_conflicts_submission_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review_conflicts
    ADD CONSTRAINT review_conflicts_submission_id_fkey FOREIGN KEY (submission_id) REFERENCES public.submissions(id) ON DELETE CASCADE;


--
-- Name: review_criteria review_criteria_template_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review_criteria
    ADD CONSTRAINT review_criteria_template_id_fkey FOREIGN KEY (template_id) REFERENCES public.review_templates(id) ON DELETE CASCADE;


--
-- Name: review_criteria review_criteria_version_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review_criteria
    ADD CONSTRAINT review_criteria_version_id_fkey FOREIGN KEY (version_id) REFERENCES public.review_template_versions(id) ON DELETE CASCADE;


--
-- Name: review_criterion_levels review_criterion_levels_criterion_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review_criterion_levels
    ADD CONSTRAINT review_criterion_levels_criterion_id_fkey FOREIGN KEY (criterion_id) REFERENCES public.review_criteria(id) ON DELETE CASCADE;


--
-- Name: review_requests review_requests_artifact_revision_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review_requests
    ADD CONSTRAINT review_requests_artifact_revision_id_fkey FOREIGN KEY (artifact_revision_id) REFERENCES public.submission_revisions(id) ON DELETE RESTRICT;


--
-- Name: review_requests review_requests_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review_requests
    ADD CONSTRAINT review_requests_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: review_requests review_requests_requester_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review_requests
    ADD CONSTRAINT review_requests_requester_id_fkey FOREIGN KEY (requester_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: review_requests review_requests_submission_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review_requests
    ADD CONSTRAINT review_requests_submission_id_fkey FOREIGN KEY (submission_id) REFERENCES public.submissions(id) ON DELETE CASCADE;


--
-- Name: review_requests review_requests_template_version_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review_requests
    ADD CONSTRAINT review_requests_template_version_id_fkey FOREIGN KEY (template_version_id) REFERENCES public.review_template_versions(id) ON DELETE RESTRICT;


--
-- Name: review_responses review_responses_performance_level_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review_responses
    ADD CONSTRAINT review_responses_performance_level_id_fkey FOREIGN KEY (performance_level_id) REFERENCES public.review_criterion_levels(id) ON DELETE SET NULL;


--
-- Name: review_responses review_responses_review_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review_responses
    ADD CONSTRAINT review_responses_review_id_fkey FOREIGN KEY (review_id) REFERENCES public.human_reviews(id) ON DELETE CASCADE;


--
-- Name: review_revision_items review_revision_items_review_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review_revision_items
    ADD CONSTRAINT review_revision_items_review_id_fkey FOREIGN KEY (review_id) REFERENCES public.human_reviews(id) ON DELETE CASCADE;


--
-- Name: review_revision_responses review_revision_responses_revision_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review_revision_responses
    ADD CONSTRAINT review_revision_responses_revision_item_id_fkey FOREIGN KEY (revision_item_id) REFERENCES public.review_revision_items(id) ON DELETE CASCADE;


--
-- Name: review_revision_responses review_revision_responses_submission_revision_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review_revision_responses
    ADD CONSTRAINT review_revision_responses_submission_revision_id_fkey FOREIGN KEY (submission_revision_id) REFERENCES public.submission_revisions(id) ON DELETE RESTRICT;


--
-- Name: review_template_versions review_template_versions_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review_template_versions
    ADD CONSTRAINT review_template_versions_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: review_template_versions review_template_versions_template_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review_template_versions
    ADD CONSTRAINT review_template_versions_template_id_fkey FOREIGN KEY (template_id) REFERENCES public.review_templates(id) ON DELETE CASCADE;


--
-- Name: review_templates review_templates_active_version_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review_templates
    ADD CONSTRAINT review_templates_active_version_id_fkey FOREIGN KEY (active_version_id) REFERENCES public.review_template_versions(id) ON DELETE SET NULL;


--
-- Name: review_templates review_templates_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review_templates
    ADD CONSTRAINT review_templates_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: review_templates review_templates_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review_templates
    ADD CONSTRAINT review_templates_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: reviewer_assignments reviewer_assignment_revision_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reviewer_assignments
    ADD CONSTRAINT reviewer_assignment_revision_fk FOREIGN KEY (artifact_revision_id) REFERENCES public.submission_revisions(id) ON DELETE RESTRICT;


--
-- Name: reviewer_assignments reviewer_assignments_assigned_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reviewer_assignments
    ADD CONSTRAINT reviewer_assignments_assigned_by_id_fkey FOREIGN KEY (assigned_by_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: reviewer_assignments reviewer_assignments_mentor_access_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reviewer_assignments
    ADD CONSTRAINT reviewer_assignments_mentor_access_id_fkey FOREIGN KEY (mentor_access_id) REFERENCES public.mentor_access(id) ON DELETE SET NULL;


--
-- Name: reviewer_assignments reviewer_assignments_review_request_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reviewer_assignments
    ADD CONSTRAINT reviewer_assignments_review_request_id_fkey FOREIGN KEY (review_request_id) REFERENCES public.review_requests(id) ON DELETE CASCADE;


--
-- Name: reviewer_assignments reviewer_assignments_reviewer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reviewer_assignments
    ADD CONSTRAINT reviewer_assignments_reviewer_id_fkey FOREIGN KEY (reviewer_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: reviewer_assignments reviewer_assignments_submission_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reviewer_assignments
    ADD CONSTRAINT reviewer_assignments_submission_id_fkey FOREIGN KEY (submission_id) REFERENCES public.submissions(id) ON DELETE CASCADE;


--
-- Name: screening_adjudication_cases screening_adjudication_cases_round_id_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_adjudication_cases
    ADD CONSTRAINT screening_adjudication_cases_round_id_project_id_fkey FOREIGN KEY (round_id, project_id) REFERENCES public.screening_rounds(id, project_id) ON DELETE CASCADE;


--
-- Name: screening_adjudication_conflicts screening_adjudication_conflicts_case_id_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_adjudication_conflicts
    ADD CONSTRAINT screening_adjudication_conflicts_case_id_project_id_fkey FOREIGN KEY (case_id, project_id) REFERENCES public.screening_adjudication_cases(id, project_id) ON DELETE CASCADE;


--
-- Name: screening_adjudication_conflicts screening_adjudication_conflicts_invitation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_adjudication_conflicts
    ADD CONSTRAINT screening_adjudication_conflicts_invitation_id_fkey FOREIGN KEY (invitation_id) REFERENCES public.screening_adjudication_invitations(id);


--
-- Name: screening_adjudication_conflicts screening_adjudication_conflicts_reported_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_adjudication_conflicts
    ADD CONSTRAINT screening_adjudication_conflicts_reported_by_id_fkey FOREIGN KEY (reported_by_id) REFERENCES public.users(id);


--
-- Name: screening_adjudication_conflicts screening_adjudication_conflicts_resolved_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_adjudication_conflicts
    ADD CONSTRAINT screening_adjudication_conflicts_resolved_by_id_fkey FOREIGN KEY (resolved_by_id) REFERENCES public.users(id);


--
-- Name: screening_adjudication_invitations screening_adjudication_invitations_case_id_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_adjudication_invitations
    ADD CONSTRAINT screening_adjudication_invitations_case_id_project_id_fkey FOREIGN KEY (case_id, project_id) REFERENCES public.screening_adjudication_cases(id, project_id) ON DELETE CASCADE;


--
-- Name: screening_adjudication_invitations screening_adjudication_invitations_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_adjudication_invitations
    ADD CONSTRAINT screening_adjudication_invitations_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);


--
-- Name: screening_adjudication_statements screening_adjudication_statements_case_id_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_adjudication_statements
    ADD CONSTRAINT screening_adjudication_statements_case_id_project_id_fkey FOREIGN KEY (case_id, project_id) REFERENCES public.screening_adjudication_cases(id, project_id) ON DELETE CASCADE;


--
-- Name: screening_adjudication_statements screening_adjudication_statements_reviewer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_adjudication_statements
    ADD CONSTRAINT screening_adjudication_statements_reviewer_id_fkey FOREIGN KEY (reviewer_id) REFERENCES public.users(id);


--
-- Name: screening_ai_suggestions screening_ai_suggestions_actor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_ai_suggestions
    ADD CONSTRAINT screening_ai_suggestions_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.users(id);


--
-- Name: screening_ai_suggestions screening_ai_suggestions_round_id_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_ai_suggestions
    ADD CONSTRAINT screening_ai_suggestions_round_id_project_id_fkey FOREIGN KEY (round_id, project_id) REFERENCES public.screening_rounds(id, project_id);


--
-- Name: screening_assignments screening_assignments_reviewer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_assignments
    ADD CONSTRAINT screening_assignments_reviewer_id_fkey FOREIGN KEY (reviewer_id) REFERENCES public.users(id);


--
-- Name: screening_assignments screening_assignments_round_id_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_assignments
    ADD CONSTRAINT screening_assignments_round_id_project_id_fkey FOREIGN KEY (round_id, project_id) REFERENCES public.screening_rounds(id, project_id);


--
-- Name: screening_audit screening_audit_actor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_audit
    ADD CONSTRAINT screening_audit_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.users(id);


--
-- Name: screening_audit screening_audit_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_audit
    ADD CONSTRAINT screening_audit_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id);


--
-- Name: screening_audit screening_audit_round_id_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_audit
    ADD CONSTRAINT screening_audit_round_id_project_id_fkey FOREIGN KEY (round_id, project_id) REFERENCES public.screening_rounds(id, project_id);


--
-- Name: screening_adjudication_cases screening_case_final_decision_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_adjudication_cases
    ADD CONSTRAINT screening_case_final_decision_fk FOREIGN KEY (final_decision_id, project_id, round_id) REFERENCES public.screening_final_decisions(id, project_id, round_id);


--
-- Name: screening_final_decisions screening_final_decisions_resolver_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_final_decisions
    ADD CONSTRAINT screening_final_decisions_resolver_id_fkey FOREIGN KEY (resolver_id) REFERENCES public.users(id);


--
-- Name: screening_final_decisions screening_final_decisions_round_id_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_final_decisions
    ADD CONSTRAINT screening_final_decisions_round_id_project_id_fkey FOREIGN KEY (round_id, project_id) REFERENCES public.screening_rounds(id, project_id);


--
-- Name: screening_legacy_records screening_legacy_records_project_id_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_legacy_records
    ADD CONSTRAINT screening_legacy_records_project_id_paper_id_fkey FOREIGN KEY (project_id, paper_id) REFERENCES public.project_papers(project_id, paper_id);


--
-- Name: screening_obligation_events screening_obligation_events_obligation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_obligation_events
    ADD CONSTRAINT screening_obligation_events_obligation_id_fkey FOREIGN KEY (obligation_id) REFERENCES public.screening_obligations(id) ON DELETE CASCADE;


--
-- Name: screening_obligations screening_obligations_assignee_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_obligations
    ADD CONSTRAINT screening_obligations_assignee_id_fkey FOREIGN KEY (assignee_id) REFERENCES public.users(id);


--
-- Name: screening_obligations screening_obligations_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_obligations
    ADD CONSTRAINT screening_obligations_paper_id_fkey FOREIGN KEY (paper_id) REFERENCES public.papers(id) ON DELETE CASCADE;


--
-- Name: screening_obligations screening_obligations_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_obligations
    ADD CONSTRAINT screening_obligations_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: screening_obligations screening_obligations_round_id_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_obligations
    ADD CONSTRAINT screening_obligations_round_id_project_id_fkey FOREIGN KEY (round_id, project_id) REFERENCES public.screening_rounds(id, project_id) ON DELETE CASCADE;


--
-- Name: screening_reviews screening_reviews_assignment_id_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_reviews
    ADD CONSTRAINT screening_reviews_assignment_id_project_id_fkey FOREIGN KEY (assignment_id, project_id) REFERENCES public.screening_assignments(id, project_id);


--
-- Name: screening_rounds screening_rounds_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_rounds
    ADD CONSTRAINT screening_rounds_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id);


--
-- Name: screening_rounds screening_rounds_finalizer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_rounds
    ADD CONSTRAINT screening_rounds_finalizer_id_fkey FOREIGN KEY (finalizer_id) REFERENCES public.users(id);


--
-- Name: screening_rounds screening_rounds_project_id_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_rounds
    ADD CONSTRAINT screening_rounds_project_id_paper_id_fkey FOREIGN KEY (project_id, paper_id) REFERENCES public.project_papers(project_id, paper_id);


--
-- Name: screening_settings screening_settings_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.screening_settings
    ADD CONSTRAINT screening_settings_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id);


--
-- Name: search_logs search_logs_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.search_logs
    ADD CONSTRAINT search_logs_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: section_revisions section_revisions_changed_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.section_revisions
    ADD CONSTRAINT section_revisions_changed_by_id_fkey FOREIGN KEY (changed_by_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: section_revisions section_revisions_section_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.section_revisions
    ADD CONSTRAINT section_revisions_section_id_fkey FOREIGN KEY (section_id) REFERENCES public.workspace_sections(id) ON DELETE CASCADE;


--
-- Name: section_revisions section_revisions_workspace_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.section_revisions
    ADD CONSTRAINT section_revisions_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.draft_workspaces(id) ON DELETE CASCADE;


--
-- Name: submission_authors submission_authors_submission_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.submission_authors
    ADD CONSTRAINT submission_authors_submission_id_fkey FOREIGN KEY (submission_id) REFERENCES public.submissions(id) ON DELETE CASCADE;


--
-- Name: submission_authors submission_authors_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.submission_authors
    ADD CONSTRAINT submission_authors_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: submission_declared_conflicts submission_declared_conflicts_submission_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.submission_declared_conflicts
    ADD CONSTRAINT submission_declared_conflicts_submission_id_fkey FOREIGN KEY (submission_id) REFERENCES public.submissions(id) ON DELETE CASCADE;


--
-- Name: submission_declared_conflicts submission_declared_conflicts_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.submission_declared_conflicts
    ADD CONSTRAINT submission_declared_conflicts_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: submission_revisions submission_integrity_report_snapshot_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.submission_revisions
    ADD CONSTRAINT submission_integrity_report_snapshot_fk FOREIGN KEY (integrity_report_id, manuscript_snapshot_id) REFERENCES public.manuscript_integrity_records(id, snapshot_id);


--
-- Name: submission_revisions submission_revision_source_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.submission_revisions
    ADD CONSTRAINT submission_revision_source_fk FOREIGN KEY (source_revision_id) REFERENCES public.submission_revisions(id) ON DELETE RESTRICT;


--
-- Name: submission_revisions submission_revisions_attribution_check_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.submission_revisions
    ADD CONSTRAINT submission_revisions_attribution_check_id_fkey FOREIGN KEY (attribution_check_id) REFERENCES public.manuscript_attribution_checks(id) ON DELETE RESTRICT;


--
-- Name: submission_revisions submission_revisions_integrity_report_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.submission_revisions
    ADD CONSTRAINT submission_revisions_integrity_report_id_fkey FOREIGN KEY (integrity_report_id) REFERENCES public.manuscript_integrity_records(id);


--
-- Name: submission_revisions submission_revisions_manuscript_snapshot_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.submission_revisions
    ADD CONSTRAINT submission_revisions_manuscript_snapshot_id_fkey FOREIGN KEY (manuscript_snapshot_id) REFERENCES public.manuscript_snapshots(id) ON DELETE RESTRICT;


--
-- Name: submission_revisions submission_revisions_submission_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.submission_revisions
    ADD CONSTRAINT submission_revisions_submission_id_fkey FOREIGN KEY (submission_id) REFERENCES public.submissions(id) ON DELETE CASCADE;


--
-- Name: submission_revisions submission_revisions_uploaded_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.submission_revisions
    ADD CONSTRAINT submission_revisions_uploaded_by_id_fkey FOREIGN KEY (uploaded_by_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: submissions submissions_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.submissions
    ADD CONSTRAINT submissions_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: submissions submissions_current_revision_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.submissions
    ADD CONSTRAINT submissions_current_revision_id_fkey FOREIGN KEY (current_revision_id) REFERENCES public.submission_revisions(id) ON DELETE SET NULL;


--
-- Name: submissions submissions_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.submissions
    ADD CONSTRAINT submissions_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE RESTRICT;


--
-- Name: submissions submissions_review_source_manuscript_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.submissions
    ADD CONSTRAINT submissions_review_source_manuscript_id_fkey FOREIGN KEY (review_source_manuscript_id) REFERENCES public.draft_workspaces(id);


--
-- Name: submissions submissions_source_manuscript_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.submissions
    ADD CONSTRAINT submissions_source_manuscript_id_fkey FOREIGN KEY (source_manuscript_id) REFERENCES public.draft_workspaces(id) ON DELETE RESTRICT;


--
-- Name: submissions submissions_source_report_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.submissions
    ADD CONSTRAINT submissions_source_report_id_fkey FOREIGN KEY (source_report_id) REFERENCES public.reports(id) ON DELETE SET NULL;


--
-- Name: tag_rules tag_rules_keyword_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tag_rules
    ADD CONSTRAINT tag_rules_keyword_id_fkey FOREIGN KEY (keyword_id) REFERENCES public.keywords(id) ON DELETE CASCADE;


--
-- Name: tag_rules tag_rules_research_topic_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tag_rules
    ADD CONSTRAINT tag_rules_research_topic_id_fkey FOREIGN KEY (research_topic_id) REFERENCES public.research_topics(id) ON DELETE CASCADE;


--
-- Name: tag_rules tag_rules_tag_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tag_rules
    ADD CONSTRAINT tag_rules_tag_id_fkey FOREIGN KEY (tag_id) REFERENCES public.tags(id) ON DELETE CASCADE;


--
-- Name: tag_suggestions tag_suggestions_created_tag_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tag_suggestions
    ADD CONSTRAINT tag_suggestions_created_tag_id_fkey FOREIGN KEY (created_tag_id) REFERENCES public.tags(id) ON DELETE SET NULL;


--
-- Name: tag_suggestions tag_suggestions_decided_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tag_suggestions
    ADD CONSTRAINT tag_suggestions_decided_by_id_fkey FOREIGN KEY (decided_by_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: tag_suggestions tag_suggestions_keyword_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tag_suggestions
    ADD CONSTRAINT tag_suggestions_keyword_id_fkey FOREIGN KEY (keyword_id) REFERENCES public.keywords(id) ON DELETE CASCADE;


--
-- Name: tag_suggestions tag_suggestions_overlap_tag_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tag_suggestions
    ADD CONSTRAINT tag_suggestions_overlap_tag_id_fkey FOREIGN KEY (overlap_tag_id) REFERENCES public.tags(id) ON DELETE SET NULL;


--
-- Name: tag_suggestions tag_suggestions_research_topic_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tag_suggestions
    ADD CONSTRAINT tag_suggestions_research_topic_id_fkey FOREIGN KEY (research_topic_id) REFERENCES public.research_topics(id) ON DELETE CASCADE;


--
-- Name: tags tags_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tags
    ADD CONSTRAINT tags_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: topic_backfill_runs topic_backfill_runs_requested_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.topic_backfill_runs
    ADD CONSTRAINT topic_backfill_runs_requested_by_id_fkey FOREIGN KEY (requested_by_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: topic_watches topic_watches_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.topic_watches
    ADD CONSTRAINT topic_watches_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: trend_explanations trend_explanations_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.trend_explanations
    ADD CONSTRAINT trend_explanations_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: trend_topic_follows trend_topic_follows_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.trend_topic_follows
    ADD CONSTRAINT trend_topic_follows_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: user_ai_connections user_ai_connections_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_ai_connections
    ADD CONSTRAINT user_ai_connections_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: user_ai_preferences user_ai_preferences_connection_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_ai_preferences
    ADD CONSTRAINT user_ai_preferences_connection_id_fkey FOREIGN KEY (connection_id) REFERENCES public.user_ai_connections(id) ON DELETE SET NULL;


--
-- Name: user_ai_preferences user_ai_preferences_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_ai_preferences
    ADD CONSTRAINT user_ai_preferences_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: user_capabilities user_capabilities_granted_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_capabilities
    ADD CONSTRAINT user_capabilities_granted_by_fkey FOREIGN KEY (granted_by_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: user_capabilities user_capabilities_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_capabilities
    ADD CONSTRAINT user_capabilities_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: user_display_name_changes user_display_name_changes_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_display_name_changes
    ADD CONSTRAINT user_display_name_changes_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: user_emails user_emails_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_emails
    ADD CONSTRAINT user_emails_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: user_ratings user_ratings_gap_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_ratings
    ADD CONSTRAINT user_ratings_gap_id_fkey FOREIGN KEY (gap_id) REFERENCES public.research_gaps(id) ON DELETE CASCADE;


--
-- Name: user_ratings user_ratings_paper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_ratings
    ADD CONSTRAINT user_ratings_paper_id_fkey FOREIGN KEY (paper_id) REFERENCES public.papers(id) ON DELETE CASCADE;


--
-- Name: user_ratings user_ratings_report_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_ratings
    ADD CONSTRAINT user_ratings_report_id_fkey FOREIGN KEY (report_id) REFERENCES public.reports(id) ON DELETE CASCADE;


--
-- Name: user_ratings user_ratings_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_ratings
    ADD CONSTRAINT user_ratings_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: user_topic_follows user_topic_follows_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_topic_follows
    ADD CONSTRAINT user_topic_follows_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: user_topic_mutes user_topic_mutes_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_topic_mutes
    ADD CONSTRAINT user_topic_mutes_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: users users_account_status_changed_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_account_status_changed_by_id_fkey FOREIGN KEY (account_status_changed_by_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: verification_evidence verification_evidence_institution_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.verification_evidence
    ADD CONSTRAINT verification_evidence_institution_id_fkey FOREIGN KEY (institution_id) REFERENCES public.institutions(id);


--
-- Name: verification_evidence verification_evidence_previous_request_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.verification_evidence
    ADD CONSTRAINT verification_evidence_previous_request_id_fkey FOREIGN KEY (previous_request_id) REFERENCES public.verification_evidence(id) ON DELETE SET NULL;


--
-- Name: verification_evidence verification_evidence_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.verification_evidence
    ADD CONSTRAINT verification_evidence_profile_id_fkey FOREIGN KEY (academic_profile_id) REFERENCES public.academic_profiles(id) ON DELETE CASCADE;


--
-- Name: verification_evidence verification_evidence_reviewer_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.verification_evidence
    ADD CONSTRAINT verification_evidence_reviewer_fkey FOREIGN KEY (reviewed_by_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: verification_evidence_sources verification_evidence_sources_checked_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.verification_evidence_sources
    ADD CONSTRAINT verification_evidence_sources_checked_by_id_fkey FOREIGN KEY (checked_by_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: verification_evidence_sources verification_evidence_sources_email_identity_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.verification_evidence_sources
    ADD CONSTRAINT verification_evidence_sources_email_identity_id_fkey FOREIGN KEY (email_identity_id) REFERENCES public.user_emails(id) ON DELETE SET NULL;


--
-- Name: verification_evidence_sources verification_evidence_sources_previous_source_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.verification_evidence_sources
    ADD CONSTRAINT verification_evidence_sources_previous_source_id_fkey FOREIGN KEY (previous_source_id) REFERENCES public.verification_evidence_sources(id) ON DELETE SET NULL;


--
-- Name: verification_evidence_sources verification_evidence_sources_request_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.verification_evidence_sources
    ADD CONSTRAINT verification_evidence_sources_request_id_fkey FOREIGN KEY (request_id) REFERENCES public.verification_evidence(id) ON DELETE CASCADE;


--
-- Name: verification_evidence_uploads verification_evidence_uploads_institution_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.verification_evidence_uploads
    ADD CONSTRAINT verification_evidence_uploads_institution_id_fkey FOREIGN KEY (institution_id) REFERENCES public.institutions(id);


--
-- Name: verification_evidence_uploads verification_evidence_uploads_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.verification_evidence_uploads
    ADD CONSTRAINT verification_evidence_uploads_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: verification_evidence verification_evidence_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.verification_evidence
    ADD CONSTRAINT verification_evidence_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: workspace_comments workspace_comments_author_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workspace_comments
    ADD CONSTRAINT workspace_comments_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: workspace_comments workspace_comments_resolved_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workspace_comments
    ADD CONSTRAINT workspace_comments_resolved_by_id_fkey FOREIGN KEY (resolved_by_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: workspace_comments workspace_comments_section_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workspace_comments
    ADD CONSTRAINT workspace_comments_section_id_fkey FOREIGN KEY (section_id) REFERENCES public.workspace_sections(id) ON DELETE CASCADE;


--
-- Name: workspace_comments workspace_comments_workspace_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workspace_comments
    ADD CONSTRAINT workspace_comments_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.draft_workspaces(id) ON DELETE CASCADE;


--
-- Name: workspace_sections workspace_sections_created_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workspace_sections
    ADD CONSTRAINT workspace_sections_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: workspace_sections workspace_sections_updated_by_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workspace_sections
    ADD CONSTRAINT workspace_sections_updated_by_id_fkey FOREIGN KEY (updated_by_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: workspace_sections workspace_sections_workspace_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workspace_sections
    ADD CONSTRAINT workspace_sections_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.draft_workspaces(id) ON DELETE CASCADE;


--
-- PostgreSQL database dump complete
--

\unrestrict ZRrQCPPhqqeBp0XXSxxWS38A2y2m92ptAKSNGdsNSJZ1qhwTaOA9cHdYgrjG8fc

