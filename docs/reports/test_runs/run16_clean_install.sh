set -u
# RUN-16 (R6-4): installation from a fresh clone following Report 6 section 2.2 A (Docker Compose).
# Differences from the guide, needed on this machine only: compose project name lumigap-cleaninstall (the guide's
# name lumi-gap is used by another running stack) and host ports 15433/16379 for PostgreSQL/Redis. GEMINI_API_KEY left empty.
OUT=/d/K9/Reports_Output/test_runs/run16; mkdir -p $OUT
DIR=/d/K9/clean-install-test
rm -rf $DIR; mkdir -p $DIR; cd $DIR
t0=$(date +%s)
echo "== 1 clone"; git clone -q https://github.com/Khoa-Hoa-Technology-Solution-Company/lumi-gap.git && cd lumi-gap; echo "exit $? commit $(git log --oneline -1)"
echo "== 2 .env"; cp .env.example .env
r() { python -c "import secrets;print(secrets.token_hex(20))"; }
sed -i "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$(r)/; s/^REDIS_PASSWORD=.*/REDIS_PASSWORD=$(r)/; s/^INTERNAL_SERVICE_KEY=.*/INTERNAL_SERVICE_KEY=$(r)/; s/^ACADEMIC_EMAIL_OTP_SECRET=.*/ACADEMIC_EMAIL_OTP_SECRET=$(r)/; s/^POSTGRES_HOST_PORT=.*/POSTGRES_HOST_PORT=15433/; s/^REDIS_HOST_PORT=.*/REDIS_HOST_PORT=16379/" .env
grep -c "ChangeMe" .env | sed 's/^/remaining example passwords: /'
C="docker compose -p lumigap-cleaninstall"
echo "== 3 config"; $C config -q; echo "exit $?"
echo "== 4 up --build"; $C up -d --build > $OUT/up.log 2>&1; echo "exit $?"
for i in $(seq 1 60); do curl -sf http://localhost:4000/ready >/dev/null && break; sleep 5; done
echo "== 5 seed"; $C --profile seed up seed > $OUT/seed.log 2>&1; echo "exit $?"
echo "== checks"
$C ps -a --format '{{.Service}} {{.State}} {{.Status}}' > $OUT/ps.txt; cat $OUT/ps.txt
echo "health: $(curl -s -o /dev/null -w '%{http_code}' http://localhost:4000/health) $(curl -s http://localhost:4000/health | head -c 120)"
echo "ready: $(curl -s -o /dev/null -w '%{http_code}' http://localhost:4000/ready) $(curl -s http://localhost:4000/ready | head -c 200)"
echo "web: $(curl -s -o /dev/null -w '%{http_code}' http://localhost:8080/)"
echo "auth/me without token: $(curl -s -o /dev/null -w '%{http_code}' http://localhost:8080/api/v1/auth/me)"
echo "elapsed $(( $(date +%s) - t0 )) s"
