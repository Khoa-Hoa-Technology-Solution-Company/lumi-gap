-- Direct assignments and their withdrawal are independent of proposal acceptance.
ALTER TABLE mentor_feedback DROP CONSTRAINT mentor_feedback_status_check;
ALTER TABLE mentor_feedback ADD CONSTRAINT mentor_feedback_status_check
  CHECK (status IN ('PENDING', 'ACCEPTED', 'REJECTED', 'RESOLVED', 'ASSIGNED', 'WITHDRAWN'));
-- A related resource can be unshared without closing the assignment thread.
ALTER TABLE mentor_feedback ADD COLUMN assignment_share_id uuid,
  ADD CONSTRAINT mentor_feedback_assignment_share_fkey FOREIGN KEY (assignment_share_id, access_id, project_id)
    REFERENCES mentor_resource_shares(id, access_id, project_id);
CREATE INDEX project_tasks_project_id_target_kind_target_id_idx ON project_tasks(project_id, target_kind, target_id);
