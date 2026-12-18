set -u
# RUN-17: code coverage on main a81873c5 (worktree lumi-gap-base, @vitest/coverage-v8 2.1.9 added only in that worktree)
# A  = whole backend suite as CI runs it; B1 = CI integration list with its flags; B2 = RUN-14 database suites; W = web suite
OUT=/d/K9/Reports_Output/test_runs/run17_coverage
REPO=/d/K9/lumi-gap-base
COV="--coverage.enabled --coverage.provider=v8 --coverage.reporter=json --coverage.reporter=json-summary --coverage.reporter=text-summary --coverage.include=src/** --coverage.exclude=src/generated/** --coverage.exclude=**/__tests__/** --coverage.exclude=**/*.test.* --coverage.reportOnFailure"
BASE_ENV="NODE_ENV=test EMAIL_DELIVERY_MODE=disabled STORAGE_PROVIDER=local LOG_LEVEL=error"
pg() { docker rm -f r17-pg r17-redis >/dev/null 2>&1
  docker run -d --name r17-pg -e POSTGRES_USER=test -e POSTGRES_PASSWORD=test -e POSTGRES_DB=$2 -p 127.0.0.1:$1:5432 pgvector/pgvector:0.8.1-pg16 >/dev/null
  docker run -d --name r17-redis -p 127.0.0.1:56381:6379 redis:7-alpine >/dev/null
  for i in $(seq 1 60); do docker exec r17-pg pg_isready -U test >/dev/null 2>&1 && break; sleep 2; done; sleep 3; }
cd $REPO/apps/backend
echo "commit $(git -C $REPO rev-parse --short HEAD)"

pg 55433 lumigap_ci_test
export DATABASE_URL=postgresql://test:test@127.0.0.1:55433/lumigap_ci_test REDIS_URL=redis://127.0.0.1:56381
npx prisma migrate deploy > $OUT/A_migrate.log 2>&1; echo "A migrate exit $?"
npx vitest run $COV --coverage.reportsDirectory=$OUT/A --reporter=json --outputFile=$OUT/A_tests.json > $OUT/A.log 2>&1; echo "A tests exit $?"

docker exec r17-pg psql -U test -d lumigap_ci_test -c 'CREATE DATABASE lumigap_integration_test' >/dev/null
env DATABASE_URL=postgresql://test:test@127.0.0.1:55433/lumigap_integration_test REDIS_URL=redis://127.0.0.1:56381/15 $BASE_ENV npx prisma migrate deploy > $OUT/B1_migrate.log 2>&1; echo "B1 migrate exit $?"
env DATABASE_URL=postgresql://test:test@127.0.0.1:55433/lumigap_integration_test REDIS_URL=redis://127.0.0.1:56381/15 $BASE_ENV STUDENT_AFFILIATION_INTEGRATION=1 LECTURER_VERIFICATION_INTEGRATION=1 MENTORSHIP_INTEGRATION=1 \
  npx vitest run src/modules/academic-profiles/__tests__/adaptive-lecturer.persistence.test.ts src/modules/academic-profiles/__tests__/shared-academic-profile.persistence.test.ts src/modules/academic-profiles/__tests__/student-affiliation.persistence.test.ts src/modules/auth/__tests__/open-academic-onboarding.persistence.test.ts src/modules/projects/__tests__/academic-relationships.persistence.test.ts src/modules/projects/__tests__/mentorship-workflow.persistence.test.ts src/modules/projects/__tests__/contribution-evaluation.persistence.test.ts src/modules/workspaces/__tests__/manuscript-writing.persistence.test.ts \
  --maxWorkers=1 --minWorkers=1 $COV --coverage.reportsDirectory=$OUT/B1 --reporter=json --outputFile=$OUT/B1_tests.json > $OUT/B1.log 2>&1; echo "B1 tests exit $?"

pg 15439 lumigap_project_slice_test
env DATABASE_URL=postgresql://test:test@127.0.0.1:15439/lumigap_project_slice_test REDIS_URL=redis://127.0.0.1:16389 $BASE_ENV npx prisma migrate deploy > $OUT/B2_migrate.log 2>&1; echo "B2 migrate exit $?"
env DATABASE_URL=postgresql://test:test@127.0.0.1:15439/lumigap_project_slice_test REDIS_URL=redis://127.0.0.1:56381/15 $BASE_ENV PROJECT_SLICE_TEST=1 MENTOR_WORKSPACE_INTEGRATION=1 LECTURER_VERIFICATION_INTEGRATION=1 \
  npx vitest run src/modules/projects/__tests__/project-creation-team.persistence.test.ts src/modules/projects/__tests__/supervisor-discovery.persistence.test.ts src/modules/academic-safety/__tests__/academic-safety.persistence.test.ts \
  --maxWorkers=1 --minWorkers=1 $COV --coverage.reportsDirectory=$OUT/B2 --reporter=json --outputFile=$OUT/B2_tests.json > $OUT/B2.log 2>&1; echo "B2 tests exit $?"
docker rm -f r17-pg r17-redis >/dev/null 2>&1

cd $REPO/apps/web
npx vitest run --passWithNoTests $COV --coverage.reportsDirectory=$OUT/W --reporter=json --outputFile=$OUT/W_tests.json > $OUT/W.log 2>&1; echo "W tests exit $?"
echo done
