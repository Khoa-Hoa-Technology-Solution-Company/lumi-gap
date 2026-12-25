-- Add configurable project-level policy controlling whether all active members
-- or only the project owner can create/import new manuscripts.
ALTER TABLE "projects"
ADD COLUMN IF NOT EXISTS "manuscript_creation_policy" VARCHAR(24) NOT NULL DEFAULT 'ALL_MEMBERS';
