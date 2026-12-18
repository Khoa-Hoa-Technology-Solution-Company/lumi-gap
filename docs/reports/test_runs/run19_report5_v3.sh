set -u
# RUN-19: Report 5 v3 cases for the Must requirements without a case (FR-01..FR-05, FR-19, FR-51, FR-92, FR-93),
# branch test/report5-v3-cases on main c9d2f58b, disposable PostgreSQL 16 (pgvector) + Redis 7
OUT=/d/K9/lumi-gap-docs/docs/reports/test_runs
cd /d/K9/lumi-gap-r5v3/apps/backend
docker rm -f r19-pg r19-redis >/dev/null 2>&1
docker run -d --name r19-pg -e POSTGRES_USER=test -e POSTGRES_PASSWORD=test -e POSTGRES_DB=lumigap_report5_v3_test -p 127.0.0.1:15441:5432 pgvector/pgvector:0.8.1-pg16 >/dev/null
docker run -d --name r19-redis -p 127.0.0.1:56381:6379 redis:7-alpine >/dev/null
for i in $(seq 1 60); do docker exec r19-pg pg_isready -U test >/dev/null 2>&1 && break; sleep 2; done; sleep 3
export DATABASE_URL=postgresql://test:test@127.0.0.1:15441/lumigap_report5_v3_test REDIS_URL=redis://127.0.0.1:56381/15 NODE_ENV=test EMAIL_DELIVERY_MODE=disabled STORAGE_PROVIDER=local LOG_LEVEL=error REPORT5_INTEGRATION=1
npx prisma migrate deploy > $OUT/run19_migrate.log 2>&1; echo "migrate exit $?"
npx vitest run src/modules/auth/__tests__/report5-v3-identity.persistence.test.ts src/modules/gaps/__tests__/report5-v3-directions.persistence.test.ts src/modules/reviews/__tests__/report5-v3-templates.persistence.test.ts src/modules/gaps/__tests__/report5-v3-team-support.persistence.test.ts --maxWorkers=1 --minWorkers=1 --reporter=verbose --reporter=json --outputFile.json=$OUT/run19_report5_v3.json > $OUT/run19_report5_v3.log 2>&1; echo "tests exit $?"
docker rm -f r19-pg r19-redis >/dev/null 2>&1
echo done
