set -u
# RUN-21: re-run of the RUN-19 cases after the DFID-04 fix for the Must requirements without a case (FR-01..FR-05, FR-19, FR-51, FR-92, FR-93),
# branch fix/integration-test-failures-20261208 (main 843652a3 + 7e008c9d DFID-04 fix + other local commits) with the 4 untracked report5-v3 test files, disposable PostgreSQL 16 (pgvector) + Redis 7
OUT=/d/K9/lumi-gap-docs/docs/reports/test_runs
cd /d/K9/lumi-gap-r5v3/apps/backend
docker rm -f r20-pg r20-redis >/dev/null 2>&1
docker run -d --name r20-pg -e POSTGRES_USER=test -e POSTGRES_PASSWORD=test -e POSTGRES_DB=lumigap_report5_v3_test -p 127.0.0.1:15442:5432 pgvector/pgvector:0.8.1-pg16 >/dev/null
docker run -d --name r20-redis -p 127.0.0.1:56382:6379 redis:7-alpine >/dev/null
for i in $(seq 1 60); do docker exec r20-pg pg_isready -U test >/dev/null 2>&1 && break; sleep 2; done; sleep 3
export DATABASE_URL=postgresql://test:test@127.0.0.1:15442/lumigap_report5_v3_test REDIS_URL=redis://127.0.0.1:56382/15 NODE_ENV=test EMAIL_DELIVERY_MODE=disabled STORAGE_PROVIDER=local LOG_LEVEL=error REPORT5_INTEGRATION=1
npx prisma migrate deploy > $OUT/run21_migrate.log 2>&1; echo "migrate exit $?"
npx vitest run src/modules/auth/__tests__/report5-v3-identity.persistence.test.ts src/modules/gaps/__tests__/report5-v3-directions.persistence.test.ts src/modules/reviews/__tests__/report5-v3-templates.persistence.test.ts src/modules/gaps/__tests__/report5-v3-team-support.persistence.test.ts --maxWorkers=1 --minWorkers=1 --reporter=verbose --reporter=json --outputFile.json=$OUT/run21_report5_v3_dfid04.json > $OUT/run21_report5_v3_dfid04.log 2>&1; echo "tests exit $?"
docker rm -f r20-pg r20-redis >/dev/null 2>&1
echo done
