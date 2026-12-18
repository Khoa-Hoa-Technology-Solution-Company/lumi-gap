set -u
cd /d/K9/lumi-gap
OUT=/d/K9/Reports_Output/test_runs
docker rm -f r5-pg r5-redis >/dev/null 2>&1
docker run -d --name r5-pg -e POSTGRES_USER=test -e POSTGRES_PASSWORD=test -e POSTGRES_DB=test -p 127.0.0.1:55432:5432 pgvector/pgvector:0.8.1-pg16 >/dev/null
docker run -d --name r5-redis -p 127.0.0.1:56379:6379 redis:7-alpine >/dev/null
for i in $(seq 1 60); do docker exec r5-pg pg_isready -U test >/dev/null 2>&1 && break; sleep 2; done
export DATABASE_URL=postgresql://test:test@localhost:55432/test REDIS_URL=redis://localhost:56379
echo "== migrate" ; pnpm --filter backend db:migrate:deploy > $OUT/ci_migrate.log 2>&1; echo "migrate exit $?"
echo "== typecheck"; pnpm typecheck > $OUT/ci_typecheck.log 2>&1; echo "typecheck exit $?"
echo "== backend test"; (cd apps/backend && npx vitest run --reporter=json --outputFile=$OUT/ci_backend.json > $OUT/ci_backend.log 2>&1); echo "backend exit $?"
echo "== web test"; (cd apps/web && npx vitest run --passWithNoTests --reporter=json --outputFile=$OUT/ci_web.json > $OUT/ci_web.log 2>&1); echo "web exit $?"
docker exec r5-pg psql -U test -d test -c 'CREATE DATABASE lumigap_integration_test' >/dev/null
export DATABASE_URL=postgresql://test:test@localhost:55432/lumigap_integration_test REDIS_URL=redis://localhost:56379/15 NODE_ENV=test EMAIL_DELIVERY_MODE=disabled STORAGE_PROVIDER=local LOG_LEVEL=error STUDENT_AFFILIATION_INTEGRATION=1 LECTURER_VERIFICATION_INTEGRATION=1 MENTORSHIP_INTEGRATION=1
pnpm --filter backend db:migrate:deploy > $OUT/ci_migrate2.log 2>&1; echo "migrate2 exit $?"
echo "== integration"; pnpm --filter backend test:integration -- --reporter=json --outputFile=$OUT/ci_integration.json > $OUT/ci_integration.log 2>&1; echo "integration exit $?"
docker rm -f r5-pg r5-redis >/dev/null 2>&1
echo done
