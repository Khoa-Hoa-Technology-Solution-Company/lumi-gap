set -u
# RUN-12: database suites of open business rules (BR-10, BR-29, BR-31, BR-59), main 2d16e2b5 code, disposable PostgreSQL
OUT=/d/K9/Reports_Output/test_runs
cd /d/K9/lumi-gap-agenttest/apps/backend
docker rm -f r12-pg r12-redis >/dev/null 2>&1
docker run -d --name r12-pg -e POSTGRES_USER=test -e POSTGRES_PASSWORD=test -e POSTGRES_DB=lumigap_project_slice_test -p 127.0.0.1:15439:5432 pgvector/pgvector:0.8.1-pg16 >/dev/null
docker run -d --name r12-redis -p 127.0.0.1:56380:6379 redis:7-alpine >/dev/null
for i in $(seq 1 60); do docker exec r12-pg pg_isready -U test >/dev/null 2>&1 && break; sleep 2; done; sleep 3
export DATABASE_URL=postgresql://test:test@127.0.0.1:15439/lumigap_project_slice_test REDIS_URL=redis://127.0.0.1:56380/15 NODE_ENV=test EMAIL_DELIVERY_MODE=disabled STORAGE_PROVIDER=local LOG_LEVEL=error PROJECT_SLICE_TEST=1 MENTOR_WORKSPACE_INTEGRATION=1 LECTURER_VERIFICATION_INTEGRATION=1
npx prisma migrate deploy > $OUT/run12_migrate.log 2>&1; echo "migrate exit $?"
npx vitest run src/modules/projects/__tests__/project-creation-team.persistence.test.ts src/modules/projects/__tests__/supervisor-discovery.persistence.test.ts src/modules/academic-safety/__tests__/academic-safety.persistence.test.ts --maxWorkers=1 --minWorkers=1 --reporter=json --outputFile=$OUT/run12_br_persistence.json > $OUT/run12_br_persistence.log 2>&1; echo "tests exit $?"
docker rm -f r12-pg r12-redis >/dev/null 2>&1
echo done
