set -u
# RUN-15 (R6-8): backup and restore rehearsal on disposable PostgreSQL, main f89f36f1.
# Source DB: migrations + demo seed. Backup: the pg_dump -Fc command of deploy/vps/backup-db.sh. Restore: pg_restore into a new container.
OUT=/d/K9/Reports_Output/test_runs/run15
mkdir -p $OUT
cd /d/K9/lumi-gap-agenttest/apps/backend
docker rm -f r15-src r15-dst >/dev/null 2>&1
docker run -d --name r15-src -e POSTGRES_USER=lumigap -e POSTGRES_PASSWORD=rehearsal -e POSTGRES_DB=lumigap -p 127.0.0.1:15440:5432 pgvector/pgvector:0.8.1-pg16 >/dev/null
docker run -d --name r15-dst -e POSTGRES_USER=lumigap -e POSTGRES_PASSWORD=rehearsal -e POSTGRES_DB=lumigap -p 127.0.0.1:15441:5432 pgvector/pgvector:0.8.1-pg16 >/dev/null
for c in r15-src r15-dst; do for i in $(seq 1 60); do docker exec $c pg_isready -U lumigap -d lumigap >/dev/null 2>&1 && break; sleep 2; done; done; sleep 3
export DATABASE_URL=postgresql://lumigap:rehearsal@127.0.0.1:15440/lumigap NODE_ENV=development LOG_LEVEL=error
echo "== migrate source"; npx prisma migrate deploy --config prisma7.config.ts > $OUT/migrate_src.log 2>&1; echo "exit $?"
echo "== seed source";   npx tsx prisma/seed.ts > $OUT/seed_src.log 2>&1; echo "exit $?"
COUNT_SQL="SELECT string_agg(t || '=' || n, E'\n' ORDER BY t) FROM (SELECT relname AS t, (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %I.%I', schemaname, relname), false, true, '')))[1]::text::bigint AS n FROM pg_stat_user_tables) s;"
docker exec r15-src psql -U lumigap -d lumigap -Atc "$COUNT_SQL" > $OUT/counts_src.txt
echo "== backup (backup-db.sh command)"
docker exec r15-src sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > $OUT/lumigap-rehearsal.dump; echo "exit $? size $(du -h $OUT/lumigap-rehearsal.dump | cut -f1)"
echo "== restore into a new database"
docker exec -i r15-dst sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --exit-on-error' < $OUT/lumigap-rehearsal.dump > $OUT/restore.log 2>&1; echo "exit $?"
docker exec r15-dst psql -U lumigap -d lumigap -Atc "$COUNT_SQL" > $OUT/counts_dst.txt
echo "== compare"; diff $OUT/counts_src.txt $OUT/counts_dst.txt > $OUT/counts_diff.txt && echo "row counts identical ($(wc -l < $OUT/counts_src.txt) tables, $(awk -F= '{s+=$2} END {print s}' $OUT/counts_src.txt) rows)" || echo "DIFFERENT, see counts_diff.txt"
DATABASE_URL=postgresql://lumigap:rehearsal@127.0.0.1:15441/lumigap npx prisma migrate status --config prisma7.config.ts > $OUT/migrate_status_dst.log 2>&1; echo "migrate status on restored db exit $?"; tail -2 $OUT/migrate_status_dst.log
docker exec r15-dst psql -U lumigap -d lumigap -Atc "SELECT extname||' '||extversion FROM pg_extension WHERE extname='vector'; SELECT count(*) FROM pg_indexes WHERE schemaname='public'; SELECT count(*) FROM information_schema.table_constraints WHERE constraint_type='FOREIGN KEY' AND table_schema='public';" > $OUT/schema_dst.txt
docker exec r15-src psql -U lumigap -d lumigap -Atc "SELECT extname||' '||extversion FROM pg_extension WHERE extname='vector'; SELECT count(*) FROM pg_indexes WHERE schemaname='public'; SELECT count(*) FROM information_schema.table_constraints WHERE constraint_type='FOREIGN KEY' AND table_schema='public';" > $OUT/schema_src.txt
echo "schema src: $(tr '\n' ' ' < $OUT/schema_src.txt) | dst: $(tr '\n' ' ' < $OUT/schema_dst.txt)"
docker rm -f r15-src r15-dst >/dev/null 2>&1
echo done
