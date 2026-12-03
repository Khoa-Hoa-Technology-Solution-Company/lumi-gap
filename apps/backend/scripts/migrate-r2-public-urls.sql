-- Run manually against the target database with psql -v ON_ERROR_STOP=1 -f.
-- These columns hold full public URLs. Evidence, profile image and PDF storage keys are separate.
BEGIN;

UPDATE public.users
SET avatar_url = REPLACE(
  avatar_url,
  'https://pub-cde76e77bf2e49a3b4f890a2e63764ef.r2.dev',
  'https://assets.lumigap.io.vn'
)
WHERE avatar_url LIKE 'https://pub-cde76e77bf2e49a3b4f890a2e63764ef.r2.dev/%';

UPDATE public.forum_references
SET url = REPLACE(
  url,
  'https://pub-cde76e77bf2e49a3b4f890a2e63764ef.r2.dev',
  'https://assets.lumigap.io.vn'
)
WHERE url LIKE 'https://pub-cde76e77bf2e49a3b4f890a2e63764ef.r2.dev/%';

COMMIT;
