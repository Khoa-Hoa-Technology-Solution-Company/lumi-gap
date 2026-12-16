-- Keep the existing append-only records and allow all snapshot records accepted
-- by integrityCommandSchema. Acknowledgements are stored in a separate table.
ALTER TABLE manuscript_integrity_records
  DROP CONSTRAINT manuscript_integrity_records_kind_check,
  ADD CONSTRAINT manuscript_integrity_records_kind_check CHECK (kind IN (
    'CITATION_AUDIT', 'AI_DECLARATION', 'RIGHTS_DECLARATION', 'POLICY', 'READINESS_REPORT',
    'ETHICS_DECLARATION', 'SIMILARITY_REPORT', 'TOOL_CHECK_RUN'
  ));
