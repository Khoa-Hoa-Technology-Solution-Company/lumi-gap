set -u
# RUN-12 (part 2): supervisor discovery suite (BR-31), main 2d16e2b5 code, disposable PostgreSQL with the database name the suite requires
OUT=/d/K9/Reports_Output/test_runs
cd /d/K9/lumi-gap-agenttest/apps/backend
docker rm -f r12-pg r12-redis >/dev/null 2>&1
docker run -d --name r12-pg -e POSTGRES_USER=test -e POSTGRES_PASSWORD=test -e POSTGRES_DB=codex_mentorship_gap_import_test -p 127.0.0.1:15439:5432 pgvector/pgvector:0.8.1-pg16 >/dev/null
docker run -d --name r12-redis -p 127.0.0.1:56380:6379 redis:7-alpine >/dev/null
for i in $(seq 1 60); do docker exec r12-pg pg_isready -U test >/dev/null 2>&1 && break; sleep 2; done; sleep 3
export DATABASE_URL=postgresql://test:test@127.0.0.1:15439/codex_mentorship_gap_import_test REDIS_URL=redis://127.0.0.1:56380/15 NODE_ENV=test EMAIL_DELIVERY_MODE=disabled STORAGE_PROVIDER=local LOG_LEVEL=error MENTOR_WORKSPACE_INTEGRATION=1
npx prisma migrate deploy > $OUT/run12b_migrate.log 2>&1; echo "migrate exit $?"
npx vitest run src/modules/projects/__tests__/supervisor-discovery.persistence.test.ts --maxWorkers=1 --minWorkers=1 --reporter=json --outputFile=$OUT/run12b_supervisor.json > $OUT/run12b_supervisor.log 2>&1; echo "tests exit $?"
docker rm -f r12-pg r12-redis >/dev/null 2>&1
echo done
