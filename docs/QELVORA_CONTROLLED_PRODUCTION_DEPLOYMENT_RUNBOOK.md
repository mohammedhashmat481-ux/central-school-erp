# QELVORA School ERP — Controlled Production Deployment Runbook

**Target Environment:** Hostinger VPS (`nalanda.qelvora.in`, `/opt/nalanda-erp`, Docker Compose project `-p nalanda`, database `qelvora_school_crm`)  
**Current Production Baseline (Verified Read-Only):** Git commit `c42b348bfa4c1dccea25ad1067f6c01392c10372` (`c42b348`), `PostgreSQL 16.10` (`53` tables, `_prisma_migrations` absent), `nalanda_gateway` & `nalanda_web` running cleanly, zero MongoDB data anywhere, `JWT_SECRET` length `64` (`READY=true`).  
**Co-located Project Isolation Rule:** `deployment_qelvora_voice_pgdata`, `deployment_qelvora_voice_redisdata`, and any `deployment_*` / non-`nalanda_*` containers MUST NEVER be stopped, restarted, rebuilt, pruned, or touched. Never run `docker compose down`, `docker compose down -v`, `docker volume prune`, or `docker system prune`.

> [!CAUTION]
> **DO NOT EXECUTE YET.** Stop after reviewing this runbook and checklist, and wait for explicit authorization.
> Production containers (`nalanda_gateway`, `nalanda_web`, `nalanda_ai`) remain **running and untouched** through ALL backup, restore-verification, schema-diff, and image-build steps until explicit operator confirmation is given for the maintenance window.

---

## Critical Schema & Rollback Facts Verified in Source

1. **Exact Migration Mapping (`c42b348` -> `HEAD`):**
   - `20261217000000_baseline_core_53_models`: matches the **53 core tables** present at `c42b348`.
   - `20261218000000_online_exam_hardening`: adds **34 columns across 4 tables** (`OnlineQuestion` +4, `OnlineExam` +16, `OnlineExamAttempt` +8, `OnlineAttemptAnswer` +6) and **8 indexes across 5 tables** introduced in `1a3f802` (after `c42b348`).
   - `20261219000000_add_expense_postgresql_tables`: adds `ExpenseCategory`, `Expense`, indexes, and `Expense_categoryId_fkey`.
   - **Rule:** Mark **ONLY** `20261217000000_baseline_core_53_models` as `--applied` after full catalog `diff -u` confirms exact schema compatibility; apply **both** `20261218000000_online_exam_hardening` and `20261219000000_add_expense_postgresql_tables` normally via `npx prisma migrate deploy`.
2. **Why Naive Code-Only Revert to `c42b348` Is Forbidden:**
   - Verified in `c42b348:services/gateway/server.js`: `initRemoteDbIfNeeded()` executes `npx prisma db push --skip-generate --accept-data-loss` on startup. Booting `c42b348` against a migrated database would **silently drop** `Expense`, `ExpenseCategory`, and all 34 Online Exam hardening columns.

---

## Phase 0 — Local Git Hygiene & Release Verification (Local Windows Workstation)

Run in PowerShell inside `d:\qelvora.in\nalanda pu college\dev_inkedu-main` **only when authorized to prepare the release commit**:

```powershell
Set-Location "d:\qelvora.in\nalanda pu college\dev_inkedu-main"
git status -sb
git ls-files .env .env.local *.dump *.tar* *.bak services/gateway/.postgres-school-data/
Get-ChildItem "services/gateway/uploads" -Recurse -File | Select-Object FullName, Length
```

**Required checks before committing:**
- Confirm `.env`, `.env.local`, `*.dump`, `*.bak`, and `.postgres-school-data/` are untracked/ignored.
- Remove or gitignore the untracked E2E test file `services/gateway/uploads/online_exams/1797595639201_E2E_...` (currently not covered by `.gitignore`, alongside `study-materials/*`, `expenses/*`, `employee_docs/*`, `summary_tmp/*`).
- After staging, verify zero secrets or test artifacts are staged and record the pushed commit SHA:

```powershell
git diff --cached --stat
git diff --cached --name-only | Select-String -Pattern '\.env$|\.dump$|\.bak$|postgres-school-data|uploads/online_exams/'
# After authorized commit & push:
git rev-parse HEAD
```

- **Expected Output:** Clean diff of application/migration/Compose/doc files only; zero matches from the secret/test filter; `DEPLOY_COMMIT` recorded.
- **STOP Condition:** Stop immediately if any `.env`, backup, `.dump`, `.postgres-school-data`, or `uploads/online_exams/` test file is staged or tracked.

---

## Phase 1 — Zero-Downtime Pre-Maintenance Backups & Isolated Restore Verification (VPS)

**Container Impact:** **NONE.** All 5 `nalanda_*` containers and all `deployment_qelvora_voice_*` containers remain **running and untouched**.

### 1.1 Preserve Pre-Deploy Metadata, `.env`, and Current Docker Images

```bash
set -euo pipefail
cd /opt/nalanda-erp

export TS=$(date -u +%Y%m%dT%H%M%SZ)
export PRE_BACKUP_DIR="/root/nalanda_backups/pre_maint_${TS}"
mkdir -p "$PRE_BACKUP_DIR/postgres" "$PRE_BACKUP_DIR/docker"
chmod 700 /root/nalanda_backups "$PRE_BACKUP_DIR"

echo "$TS" > /root/nalanda_backups/LATEST_PRE_TS
git rev-parse HEAD > "$PRE_BACKUP_DIR/pre_deploy_git_commit.txt"
docker compose -p nalanda -f docker-compose.yml ps > "$PRE_BACKUP_DIR/docker/pre_deploy_ps.txt"
docker inspect nalanda_gateway nalanda_postgres nalanda_redis nalanda_ai nalanda_web > "$PRE_BACKUP_DIR/docker/pre_deploy_inspect.json"

# Preserve exact current running Docker images BEFORE any rebuild overwrites :latest
docker tag nalanda-gateway "nalanda-gateway:pre-deploy-${TS}"
docker tag nalanda-web "nalanda-web:pre-deploy-${TS}"
docker tag nalanda-ai "nalanda-ai:pre-deploy-${TS}"
cp -a /opt/nalanda-erp/.env "$PRE_BACKUP_DIR/env.backup"
chmod 600 "$PRE_BACKUP_DIR/env.backup"

docker images --format 'table {{.Repository}}\t{{.Tag}}\t{{.ID}}' | grep -E 'REPOSITORY|nalanda'
```

- **Expected Output:** `pre_deploy_git_commit.txt` matches `c42b348bfa4c1dccea25ad1067f6c01392c10372`; three `:pre-deploy-${TS}` images tagged; `.env` backed up with mode `600`.
- **STOP Condition:** Stop if any image tag, `git rev-parse`, or `.env` copy fails.

### 1.2 Take Consistent Online Backups & Generate SHA-256 Checksums (While App Is Live)

```bash
# Transactional custom-format PG snapshot (NO -t flag on docker exec!)
docker exec nalanda_postgres pg_dump -U postgres -F c -Z 6 -d qelvora_school_crm > "$PRE_BACKUP_DIR/postgres/qelvora_school_crm.dump"
docker exec nalanda_postgres pg_dump -U postgres --schema-only -d qelvora_school_crm > "$PRE_BACKUP_DIR/postgres/qelvora_school_crm_schema_only.sql"

# Read-only copy from live running nalanda_gateway
docker cp nalanda_gateway:/app/src/db "$PRE_BACKUP_DIR/gateway_src_db"
docker cp nalanda_gateway:/app/uploads "$PRE_BACKUP_DIR/gateway_uploads"

(
  cd "$PRE_BACKUP_DIR"
  find postgres gateway_src_db gateway_uploads env.backup pre_deploy_git_commit.txt -type f | sort | xargs sha256sum > SHA256SUMS.txt
  sha256sum -c SHA256SUMS.txt
)
```

- **Expected Output:** `qelvora_school_crm.dump` non-empty; 4 JSON files (`aiSettingsData.json`, `feesData.json`, `previousBalanceData.json`, `promotionData.json`) and 3 PDFs copied; every line of `sha256sum -c SHA256SUMS.txt` reports `OK`.
- **STOP Condition:** Stop immediately if any command exits non-zero or any checksum fails.

### 1.3 Isolated PostgreSQL Restore Test & JSON/PDF Integrity Verification

```bash
# Isolated restore inside disposable postgres:16-alpine (--network none, never touches live nalanda_postgres)
docker run --rm --name nalanda_restore_verify --network none \
  -e POSTGRES_PASSWORD=verifytmp \
  -e POSTGRES_DB=qelvora_restore_test \
  -v "$PRE_BACKUP_DIR/postgres:/backup:ro" \
  postgres:16-alpine sh -eu -c '
    docker-entrypoint.sh postgres >/tmp/pg.log 2>&1 &
    PG_PID=$!
    until pg_isready -U postgres -d qelvora_restore_test >/dev/null 2>&1; do sleep 1; done
    pg_restore -U postgres -d qelvora_restore_test --no-owner --role=postgres /backup/qelvora_school_crm.dump
    psql -U postgres -d qelvora_restore_test -c "SELECT count(*) AS restored_tables FROM pg_tables WHERE schemaname = '\''public'\'';"
    psql -U postgres -d qelvora_restore_test -c "SELECT (SELECT count(*) FROM \"User\") AS users, (SELECT count(*) FROM \"Role\") AS roles, (SELECT count(*) FROM \"Class\") AS classes, (SELECT count(*) FROM \"Student\") AS students, (SELECT count(*) FROM \"Teacher\") AS teachers, (SELECT count(*) FROM \"Notification\") AS notifications;"
    kill "$PG_PID" && wait "$PG_PID" || true
  '

# Verify JSON parseability & record counts without printing PII
docker run --rm --network none -v "$PRE_BACKUP_DIR:/b:ro" node:20-alpine node -e '
const fs = require("fs");
const path = require("path");
for (const f of fs.readdirSync("/b/gateway_src_db").filter(n => n.endsWith(".json")).sort()) {
  const parsed = JSON.parse(fs.readFileSync(path.join("/b/gateway_src_db", f), "utf8"));
  const info = Array.isArray(parsed)
    ? "Array(" + parsed.length + ")"
    : Object.fromEntries(Object.entries(parsed).map(([k, v]) => [k, Array.isArray(v) ? "Array(" + v.length + ")" : typeof v]));
  console.log("VERIFIED_JSON:", f, JSON.stringify(info));
}
'

# Verify all PDF uploads have non-zero size & valid %PDF- header
find "$PRE_BACKUP_DIR/gateway_uploads" -type f -iname '*.pdf' -print0 | xargs -0 -I{} sh -c '
  SZ=$(wc -c < "$1")
  HDR=$(head -c 5 "$1")
  echo "PDF_CHECK: $1 size=$SZ header=$HDR"
  [ "$SZ" -gt 0 ] && [ "$HDR" = "%PDF-" ]
' _ {}
```

- **Expected Output:** `restored_tables = 53`, `users=64, roles=5, classes=16, students=58, teachers=1, notifications=2` (or exact current live counts), all 4 JSON files valid, all PDFs pass `header=%PDF-`.
- **STOP Condition:** Do **not** proceed to Phase 2 or maintenance if restore verification or any JSON/PDF check fails.

---

## Phase 2 — Pull Code, Full 53-Table Baseline Schema Diff & Image Build (Still Zero Downtime)

**Container Impact:** **NONE.** Running `nalanda_*` containers stay live and untouched until Phase 3 confirmation.

### 2.1 Pull Verified Release Commit & Build New Images Only

```bash
cd /opt/nalanda-erp
git fetch origin main
git status -sb
git pull --ff-only origin main
git log -1 --oneline

chmod 600 /opt/nalanda-erp/.env

# Build new images only (does NOT stop, recreate, or restart any running container)
docker compose -p nalanda -f docker-compose.yml build gateway web ai
```

- **Expected Output:** `git pull --ff-only` lands on exact `DEPLOY_COMMIT`; `gateway`, `web`, `ai` images build cleanly; `docker compose ps` still shows all 5 existing containers running untouched.
- **STOP Condition:** Stop if `HEAD` does not match `DEPLOY_COMMIT` or if any build fails.

### 2.2 Full PostgreSQL Baseline Schema Compatibility Check (Columns, Types, Nullability, Defaults, Indexes & Constraints)

Compares **every column, data type, nullability, default, index, primary key, unique constraint, and foreign key** across all 53 core tables in live `qelvora_school_crm` against a clean `postgres:16-alpine` instance running `services/gateway/prisma/migrations/20261217000000_baseline_core_53_models/migration.sql`, AND separately checks all 34 columns + 8 indexes of `20261218000000_online_exam_hardening`.

```bash
mkdir -p "$PRE_BACKUP_DIR/schema_diff"

# 1. Extract reference catalog by applying ONLY 20261217000000_baseline_core_53_models into an isolated PG16 container
docker run --rm --name nalanda_schema_ref --network none \
  -e POSTGRES_PASSWORD=reftmp \
  -e POSTGRES_DB=baseline_ref \
  -v "/opt/nalanda-erp/services/gateway/prisma/migrations/20261217000000_baseline_core_53_models:/mig:ro" \
  postgres:16-alpine sh -eu -c '
    docker-entrypoint.sh postgres >/tmp/pg.log 2>&1 &
    PG_PID=$!
    until pg_isready -U postgres -d baseline_ref >/dev/null 2>&1; do sleep 1; done
    psql -v ON_ERROR_STOP=1 -U postgres -d baseline_ref -f /mig/migration.sql >/dev/null
    psql -U postgres -d baseline_ref -tAF "|" -c "
      SELECT '\''COL'\'', table_name, column_name, udt_name, coalesce(character_maximum_length::text, '\'''\''), is_nullable, coalesce(column_default, '\'''\'')
      FROM information_schema.columns WHERE table_schema='\''public'\''
      UNION ALL
      SELECT '\''IDX'\'', tablename, indexname, indexdef, '\'''\'', '\'''\'', '\'''\''
      FROM pg_indexes WHERE schemaname='\''public'\''
      UNION ALL
      SELECT '\''CON'\'', conrelid::regclass::text, conname, contype::text, pg_get_constraintdef(oid), '\'''\'', '\'''\''
      FROM pg_constraint WHERE connamespace='\''public'\''::regnamespace
    " | LC_ALL=C sort
    kill "$PG_PID" && wait "$PG_PID" || true
  ' > "$PRE_BACKUP_DIR/schema_diff/expected_baseline_catalog.txt"

# 2. Extract identical read-only catalog from LIVE nalanda_postgres
docker exec nalanda_postgres psql -U postgres -d qelvora_school_crm -tAF "|" -c "
  SELECT 'COL', table_name, column_name, udt_name, coalesce(character_maximum_length::text, ''), is_nullable, coalesce(column_default, '')
  FROM information_schema.columns WHERE table_schema='public'
  UNION ALL
  SELECT 'IDX', tablename, indexname, indexdef, '', '', ''
  FROM pg_indexes WHERE schemaname='public'
  UNION ALL
  SELECT 'CON', conrelid::regclass::text, conname, contype::text, pg_get_constraintdef(oid), '', ''
  FROM pg_constraint WHERE connamespace='public'::regnamespace
" | LC_ALL=C sort > "$PRE_BACKUP_DIR/schema_diff/live_pg_catalog.txt"

# 3. Run full schema diff
diff -u "$PRE_BACKUP_DIR/schema_diff/expected_baseline_catalog.txt" "$PRE_BACKUP_DIR/schema_diff/live_pg_catalog.txt" | tee "$PRE_BACKUP_DIR/schema_diff/baseline_vs_live.diff" || true
echo "DIFF_LINES=$(wc -l < "$PRE_BACKUP_DIR/schema_diff/baseline_vs_live.diff")"

# 4. Confirm Online Exam hardening (34 cols, 8 indexes) & Expense tables are NOT yet present
docker exec -i nalanda_postgres psql -U postgres -d qelvora_school_crm <<'SQL_CHECK'
WITH online_exam_cols(tbl, col) AS (
  VALUES
    ('OnlineQuestion','answerTolerance'),('OnlineQuestion','correctAnswerText'),
    ('OnlineQuestion','diagramCaption'),('OnlineQuestion','matchPairs'),
    ('OnlineExam','allowGraceMarks'),('OnlineExam','approvedAt'),('OnlineExam','approvedBy'),
    ('OnlineExam','cancellationReason'),('OnlineExam','examType'),('OnlineExam','gradingScale'),
    ('OnlineExam','paperApprovedAt'),('OnlineExam','paperApprovedBy'),
    ('OnlineExam','paperExtractionReport'),('OnlineExam','paperVerificationStatus'),
    ('OnlineExam','resultStatus'),('OnlineExam','resultsPublishedAt'),
    ('OnlineExam','resultsPublishedBy'),('OnlineExam','resultsReviewedAt'),
    ('OnlineExam','resultsReviewedBy'),('OnlineExam','workflowStage'),
    ('OnlineExamAttempt','evaluatedAt'),('OnlineExamAttempt','evaluatedBy'),
    ('OnlineExamAttempt','graceMarks'),('OnlineExamAttempt','grade'),
    ('OnlineExamAttempt','lastActivityAt'),('OnlineExamAttempt','pendingSubjectiveCount'),
    ('OnlineExamAttempt','sessionToken'),('OnlineExamAttempt','teacherRemarks'),
    ('OnlineAttemptAnswer','answerText'),('OnlineAttemptAnswer','clientRevision'),
    ('OnlineAttemptAnswer','gradedBy'),('OnlineAttemptAnswer','isManualGraded'),
    ('OnlineAttemptAnswer','matchSelections'),('OnlineAttemptAnswer','teacherFeedback')
)
SELECT count(*) AS expected_cols, count(*) FILTER (WHERE c.column_name IS NOT NULL) AS present_cols
FROM online_exam_cols o
LEFT JOIN information_schema.columns c ON c.table_schema='public' AND c.table_name=o.tbl AND c.column_name=o.col;

WITH online_exam_idx(idx_name) AS (
  VALUES
    ('OnlineQuestion_subject_type_status_idx'),('OnlineExam_workflowStage_idx'),
    ('OnlineExam_subject_standard_idx'),('OnlineExamAttempt_examId_studentId_status_idx'),
    ('OnlineExamAttempt_examId_studentId_attemptNumber_idx'),('OnlineAttemptAnswer_attemptId_isAnswered_idx'),
    ('OnlineAttemptAnswer_attemptId_isMarkedForReview_idx'),('OnlineExamAuditLog_examId_timestamp_idx')
)
SELECT count(*) AS expected_idx, count(*) FILTER (WHERE i.indexname IS NOT NULL) AS present_idx
FROM online_exam_idx o
LEFT JOIN pg_indexes i ON i.schemaname='public' AND i.indexname=o.idx_name;

SELECT to_regclass('public."_prisma_migrations"') AS prisma_migrations,
       to_regclass('public."ExpenseCategory"') AS expense_category,
       to_regclass('public."Expense"') AS expense;
SQL_CHECK
```

- **Expected Output:**
  - `DIFF_LINES=0` (or only benign formatting differences reviewed and explicitly cleared by operator). Every column, type, nullability, default, index, and constraint of all 53 tables matches `20261217000000_baseline_core_53_models`.
  - `present_cols = 0` (`expected_cols = 34`), `present_idx = 0` (`expected_idx = 8`), and `_prisma_migrations`, `ExpenseCategory`, `Expense` are all `NULL`.
- **STOP Condition:**
  - **STOP** if `baseline_vs_live.diff` shows any missing/mismatched column, type, constraint, or index in the 53 baseline tables.
  - **STOP** if `present_cols` is between `1` and `33` (partial Online Exam schema — reconcile manually before migrating).
  - Do **NOT** continue until schema compatibility is verified cleanly.

---

## Phase 3 — Production Maintenance Downtime Window & Final Quiescent Cutover Backup

> [!IMPORTANT]
> **PRODUCTION DOWNTIME NOTICE & OPERATOR CONFIRMATION GATE**
> - **Prerequisite:** Phases 0, 1, and 2 must ALL have passed (`SHA256SUMS.txt` `OK`, isolated `pg_restore` `53` tables `OK`, `baseline_vs_live.diff` verified, new images built).
> - **Expected Downtime:** Approximately **2–5 minutes** on `https://nalanda.qelvora.in` while `nalanda_web`, `nalanda_gateway`, and `nalanda_ai` are stopped for final quiescent backup, Docker volume seeding, and Prisma migrations.
> - **Zero Impact Outside Nalanda:** `nalanda_postgres`, `nalanda_redis`, and all `deployment_qelvora_voice_*` containers/volumes remain untouched.
> - **Operator Confirmation Required:** Proceed below **ONLY** after confirming maintenance downtime with the school/operator and typing `START_NALANDA_MAINTENANCE` at the prompt.

### 3.1 Confirm Maintenance Window & Stop Only `web`, `gateway`, and `ai`

```bash
read -r -p "Type START_NALANDA_MAINTENANCE to begin ~2-5 min Nalanda downtime (QELVORA Voice untouched): " CONFIRM_MAINT
[ "$CONFIRM_MAINT" = "START_NALANDA_MAINTENANCE" ]

docker compose -p nalanda -f docker-compose.yml stop web gateway ai
docker ps --format 'table {{.Names}}\t{{.Status}}' | grep -E 'NAMES|nalanda|qelvora_voice'
```

- **Expected Output:** `nalanda_web`, `nalanda_gateway`, `nalanda_ai` show `Exited`; `nalanda_postgres` and `nalanda_redis` remain `Up (healthy)`; `deployment_qelvora_voice_*` remains `Up`.
- **STOP Condition:** Abort if `CONFIRM_MAINT` does not match or if any non-Nalanda container stops.

### 3.2 Take Final Quiescent Cutover Backup (Zero Concurrent Writes)

```bash
export CUTOVER_TS=$(date -u +%Y%m%dT%H%M%SZ)
export CUTOVER_DIR="/root/nalanda_backups/cutover_${CUTOVER_TS}"
mkdir -p "$CUTOVER_DIR/postgres"
chmod 700 "$CUTOVER_DIR"
echo "$CUTOVER_TS" > /root/nalanda_backups/LATEST_CUTOVER_TS

docker exec nalanda_postgres pg_dump -U postgres -F c -Z 6 -d qelvora_school_crm > "$CUTOVER_DIR/postgres/qelvora_school_crm.dump"
docker cp nalanda_gateway:/app/src/db "$CUTOVER_DIR/gateway_src_db"
docker cp nalanda_gateway:/app/uploads "$CUTOVER_DIR/gateway_uploads"
cp -a "$PRE_BACKUP_DIR/env.backup" "$CUTOVER_DIR/env.backup"
cp -a "$PRE_BACKUP_DIR/pre_deploy_git_commit.txt" "$CUTOVER_DIR/pre_deploy_git_commit.txt"
chmod 600 "$CUTOVER_DIR/env.backup"

(
  cd "$CUTOVER_DIR"
  find postgres gateway_src_db gateway_uploads env.backup pre_deploy_git_commit.txt -type f | sort | xargs sha256sum > SHA256SUMS.txt
  sha256sum -c SHA256SUMS.txt
)
```

- **Expected Output:** Quiescent dump, JSON, uploads, and `SHA256SUMS.txt` verified `OK`. (This `CUTOVER_DIR` is now the exact frozen point-in-time source for volume seeding and emergency rollback.)
- **STOP Condition:** Stop immediately if any copy, dump, or checksum fails.

---

## Phase 4 — Create, Seed & Hash-Verify Named Volumes Before New Gateway Starts

### 4.1 Create Containers Without Starting (`up --no-start`) & Verify Volume Mount Destinations

```bash
# Creates Compose-managed volumes nalanda_nalanda_gateway_json_db and nalanda_nalanda_gateway_uploads without starting gateway
docker compose -p nalanda -f docker-compose.yml up --no-start --no-deps ai gateway web

docker inspect nalanda_gateway --format '{{.Name}} -> {{range .Mounts}}[{{.Type}}] name={{.Name}} dst={{.Destination}} rw={{.RW}}; {{end}}'
docker inspect nalanda_postgres --format '{{.Name}} -> {{range .Mounts}}[{{.Type}}] name={{.Name}} dst={{.Destination}} rw={{.RW}}; {{end}}'
docker volume ls | grep -E 'DRIVER|nalanda|qelvora_voice'
```

- **Expected Output:**
  - `nalanda_gateway` mounts `nalanda_nalanda_gateway_json_db -> /app/persistent-db` and `nalanda_nalanda_gateway_uploads -> /app/uploads`.
  - `nalanda_postgres` still mounts `nalanda_nalanda_postgres_data -> /var/lib/postgresql/data`.
  - `deployment_qelvora_voice_pgdata` and `deployment_qelvora_voice_redisdata` untouched.
- **STOP Condition:** **STOP** if `nalanda_gateway` lacks either volume mount or if `nalanda_postgres` changed volume name. Never start `nalanda_gateway` while the volumes are empty.

### 4.2 Seed Volumes From Quiescent Cutover Backup & Verify SHA-256 Hashes Inside Volumes

```bash
docker run --rm --network none \
  -v nalanda_nalanda_gateway_json_db:/dst_db \
  -v nalanda_nalanda_gateway_uploads:/dst_uploads \
  -v "$CUTOVER_DIR:/backup:ro" \
  alpine sh -eu -c '
    mkdir -p /dst_db /dst_uploads
    for f in /backup/gateway_src_db/*.json*; do
      [ -e "$f" ] && cp -p "$f" /dst_db/
    done
    cp -a /backup/gateway_uploads/. /dst_uploads/
    mkdir -p /dst_uploads/expenses /dst_uploads/online_exams /dst_uploads/resources \
             /dst_uploads/study-materials /dst_uploads/employee_docs /dst_uploads/summary_tmp \
             /dst_uploads/logos /dst_uploads/avatars
  '

# Hash-verify every seeded JSON and upload file inside both volumes against CUTOVER_DIR
docker run --rm --network none \
  -v nalanda_nalanda_gateway_json_db:/dst_db:ro \
  -v nalanda_nalanda_gateway_uploads:/dst_uploads:ro \
  -v "$CUTOVER_DIR:/backup:ro" \
  alpine sh -eu -c '
    for f in /backup/gateway_src_db/*.json*; do
      [ -e "$f" ] || continue
      bn=$(basename "$f")
      [ "$(sha256sum "$f" | awk "{print \$1}")" = "$(sha256sum "/dst_db/$bn" | awk "{print \$1}")" ]
      echo "SEED_JSON_MATCH: $bn"
    done
    cd /backup/gateway_uploads
    find . -type f | sort | while read -r rel; do
      [ "$(sha256sum "$rel" | awk "{print \$1}")" = "$(sha256sum "/dst_uploads/${rel#./}" | awk "{print \$1}")" ]
      echo "SEED_UPLOAD_MATCH: ${rel#./}"
    done
  '
```

- **Expected Output:** `SEED_JSON_MATCH` for every JSON file (`aiSettingsData.json`, `feesData.json`, `previousBalanceData.json`, `promotionData.json`) and `SEED_UPLOAD_MATCH` for every uploaded file (`resources/*.pdf`).
- **STOP Condition:** **STOP** on any missing file or hash mismatch. Do not start `nalanda_gateway`.

---

## Phase 5 — Baseline Core 53 Models & Apply Online Exam + Expense Migrations Normally

```bash
# 1. Confirm exact migration directories in image
docker compose -p nalanda -f docker-compose.yml run --rm --no-deps gateway ls -la prisma/migrations

# 2. Mark ONLY the schema-verified 53-table baseline as applied
#    (NEVER resolve --applied on 20261218000000_online_exam_hardening!)
docker compose -p nalanda -f docker-compose.yml run --rm --no-deps gateway \
  npx prisma migrate resolve --applied 20261217000000_baseline_core_53_models

# 3. Verify ONLY Online Exam hardening and Expense migrations show as pending
docker compose -p nalanda -f docker-compose.yml run --rm --no-deps gateway \
  npx prisma migrate status || true

# 4. Apply BOTH pending migrations normally
docker compose -p nalanda -f docker-compose.yml run --rm --no-deps gateway \
  npx prisma migrate deploy

# 5. Confirm all 3 migrations are cleanly applied
docker compose -p nalanda -f docker-compose.yml run --rm --no-deps gateway \
  npx prisma migrate status
```

**Verify Post-Migration Schema & Live School Row Preservation:**

```bash
docker exec -i nalanda_postgres psql -U postgres -d qelvora_school_crm <<'SQL_AFTER'
SELECT migration_name, finished_at IS NOT NULL AS finished, rolled_back_at IS NULL AS not_rolled_back, applied_steps_count
FROM "_prisma_migrations" ORDER BY started_at;

SELECT count(*) AS public_table_count FROM pg_tables WHERE schemaname = 'public';
SELECT to_regclass('public."ExpenseCategory"') AS expense_category, to_regclass('public."Expense"') AS expense;

SELECT
  (SELECT count(*) FROM "User") AS users,
  (SELECT count(*) FROM "Role") AS roles,
  (SELECT count(*) FROM "Class") AS classes,
  (SELECT count(*) FROM "Student") AS students,
  (SELECT count(*) FROM "Teacher") AS teachers,
  (SELECT count(*) FROM "Notification") AS notifications;
SQL_AFTER
```

- **Expected Output:**
  - `prisma migrate status` reports `Database schema is up to date!` with all 3 migrations applied (`20261217000000`, `20261218000000`, `20261219000000`).
  - `public_table_count = 56` (`53` core + `ExpenseCategory` + `Expense` + `_prisma_migrations`); pre-maintenance school counts preserved (`users=64, roles=5, classes=16, students=58, teachers=1, notifications=2`, or exact pre-cutover counts).
- **STOP Condition:** If `prisma migrate deploy` fails or any row count drops, **do not start `nalanda_gateway`**; proceed directly to Phase 7 Safe Rollback (no post-deploy records exist yet).

---

## Phase 6 — Start Updated Nalanda Containers & Post-Deploy Smoke Checks

```bash
docker compose -p nalanda -f docker-compose.yml up -d --no-deps ai gateway web
sleep 6
docker compose -p nalanda -f docker-compose.yml ps

docker logs --tail 60 nalanda_gateway 2>&1
docker logs --tail 100 nalanda_gateway 2>&1 | grep -i mongo || echo "ZERO_MONGO_LOG_LINES"

docker exec nalanda_gateway node -e '
(async () => {
  const h = await fetch("http://127.0.0.1:8000/api/health");
  console.log("GATEWAY_HEALTH:", h.status, await h.text());
  const p = await fetch("http://127.0.0.1:8000/uploads/resources/CBSE_Class_10_Science_2023_Board_PYQ.pdf");
  console.log("PRIVATE_UPLOAD_UNAUTH_STATUS:", p.status);
  const e = await fetch("http://127.0.0.1:8000/api/expenses/categories");
  console.log("EXPENSES_UNAUTH_STATUS:", e.status);
})();
'
curl -sI --max-time 5 http://127.0.0.1:3950 | head -n 5
docker ps --format 'table {{.Names}}\t{{.Status}}' | grep -E 'NAMES|nalanda|qelvora_voice'
```

- **Expected Output:** `✅ PostgreSQL schema & Prisma migrations verified cleanly`, `ZERO_MONGO_LOG_LINES`, `GATEWAY_HEALTH: 200`, `PRIVATE_UPLOAD_UNAUTH_STATUS: 401`, `EXPENSES_UNAUTH_STATUS: 401`, web `HTTP/1.1 200 OK`, `deployment_qelvora_voice_*` untouched.
- **STOP Condition:** If gateway fails health check or logs crash errors, capture logs and execute Phase 7 Rollback.

---

## Phase 7 — Safe Rollback Procedure (Zero Silent Loss of Post-Deployment School Records)

### 7.1 Exact Data-Loss Consequences of Full Rollback

If users logged in and used the ERP after Phase 6 (admissions, attendance, exam marks, online exam attempts, notices, expenses, fee receipts, promotions, or file uploads):
1. **Restoring `qelvora_school_crm.dump` + `nalanda-gateway:pre-deploy-${TS}` (`c42b348`) WILL REMOVE from the live portal:**
   - All PostgreSQL rows inserted/updated after `CUTOVER_TS`.
   - All JSON updates written into `nalanda_nalanda_gateway_json_db` after `CUTOVER_TS`.
   - All files uploaded into `nalanda_nalanda_gateway_uploads` after `CUTOVER_TS`.
   - `Expense` and `ExpenseCategory` data (since `c42b348` had no PostgreSQL Expense tables).
2. **Code-Only Revert to `c42b348` Without DB Restore Is FORBIDDEN:**
   - As verified in `c42b348`, starting the old `nalanda_gateway` executes `prisma db push --accept-data-loss`, which would **destroy** new tables and columns silently.
3. **Zero Silent Destruction Rule:**
   - **ALWAYS** snapshot the live post-deploy database + both persistent volumes + compute deltas **before** dropping the database or starting `c42b348`.

### 7.2 Mandatory Step 1 — Stop App Writes & Capture Complete Post-Deploy Emergency Snapshot

```bash
set -euo pipefail
cd /opt/nalanda-erp

export ROLLBACK_TS=$(date -u +%Y%m%dT%H%M%SZ)
export POST_SNAP_DIR="/root/nalanda_backups/rollback_pre_restore_${ROLLBACK_TS}"
export TS=$(cat /root/nalanda_backups/LATEST_PRE_TS)
export CUTOVER_TS=$(cat /root/nalanda_backups/LATEST_CUTOVER_TS)
export CUTOVER_DIR="/root/nalanda_backups/cutover_${CUTOVER_TS}"
export PREV_COMMIT=$(cat "$CUTOVER_DIR/pre_deploy_git_commit.txt")

mkdir -p "$POST_SNAP_DIR/postgres" "$POST_SNAP_DIR/vol_db" "$POST_SNAP_DIR/vol_uploads"
chmod 700 "$POST_SNAP_DIR"

# 1. Stop ONLY Nalanda web, gateway, ai before capturing snapshot
docker compose -p nalanda -f docker-compose.yml stop web gateway ai

# 2. Capture full post-deployment PostgreSQL dump & human-readable CSV/SQL extracts of post-deploy rows
docker exec nalanda_postgres pg_dump -U postgres -F c -Z 6 -d qelvora_school_crm > "$POST_SNAP_DIR/postgres/post_deploy_full.dump"
docker exec nalanda_postgres pg_dump -U postgres --inserts --data-only -d qelvora_school_crm > "$POST_SNAP_DIR/postgres/post_deploy_data_inserts.sql"

# 3. Capture full post-deployment named volumes (JSON stores + uploads)
docker run --rm --network none \
  -v nalanda_nalanda_gateway_json_db:/src_db:ro \
  -v nalanda_nalanda_gateway_uploads:/src_uploads:ro \
  -v "$POST_SNAP_DIR:/dst" \
  alpine sh -eu -c '
    cp -a /src_db/. /dst/vol_db/
    cp -a /src_uploads/. /dst/vol_uploads/
  '

(
  cd "$POST_SNAP_DIR"
  find postgres vol_db vol_uploads -type f | sort | xargs sha256sum > SHA256SUMS.txt
  sha256sum -c SHA256SUMS.txt
)
```

### 7.3 Mandatory Step 2 — Audit Post-Deployment Record Deltas & Choose Recovery Path

```bash
# Compare post-deploy counts vs pre-cutover baseline BEFORE overwriting anything
docker exec -i nalanda_postgres psql -U postgres -d qelvora_school_crm -c '
  SELECT
    (SELECT count(*) FROM "User") AS users,
    (SELECT count(*) FROM "Student") AS students,
    (SELECT count(*) FROM "Teacher") AS teachers,
    (SELECT count(*) FROM "StudentAttendance") AS attendance,
    (SELECT count(*) FROM "ExamMarks") AS exam_marks,
    (SELECT count(*) FROM "OnlineExamAttempt") AS exam_attempts,
    (SELECT count(*) FROM "Notification") AS notifications,
    (SELECT count(*) FROM "Expense") AS expenses,
    (SELECT count(*) FROM "ExpenseCategory") AS expense_categories;
'
diff -rq "$CUTOVER_DIR/gateway_src_db" "$POST_SNAP_DIR/vol_db" || true
diff -rq "$CUTOVER_DIR/gateway_uploads" "$POST_SNAP_DIR/vol_uploads" || true
```

**Choose Recovery Path:**
- **Path A (Preferred whenever post-deploy school activity exists):** **DO NOT revert to `c42b348`.** Keep the post-deploy PostgreSQL database and volumes intact (plus `POST_SNAP_DIR` archived), fix the failing route/UI bug in a new forward hotfix commit, rebuild `gateway`/`web`, and deploy forward (`up -d --no-deps gateway web`). **Zero data loss.**
- **Path B (Full Revert to `c42b348` — Only After Operator Accepts Reconciling Deltas From `$POST_SNAP_DIR`):**
  1. Confirm operator has reviewed `diff -rq` and post-deploy counts above and confirmed `$POST_SNAP_DIR` holds all post-deploy records for recovery.
  2. Type explicit confirmation `CONFIRM_FULL_ROLLBACK_WITH_POST_SNAP_SAVED` and execute:

```bash
read -r -p "Type CONFIRM_FULL_ROLLBACK_WITH_POST_SNAP_SAVED (requires POST_SNAP_DIR verified above): " RB_OK
[ "$RB_OK" = "CONFIRM_FULL_ROLLBACK_WITH_POST_SNAP_SAVED" ]

(cd "$CUTOVER_DIR" && sha256sum -c SHA256SUMS.txt)

docker exec -i nalanda_postgres psql -U postgres -d postgres -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='qelvora_school_crm' AND pid <> pg_backend_pid();"
docker exec -i nalanda_postgres psql -U postgres -d postgres -c "DROP DATABASE qelvora_school_crm;"
docker exec -i nalanda_postgres psql -U postgres -d postgres -c "CREATE DATABASE qelvora_school_crm OWNER postgres;"
docker exec -i nalanda_postgres pg_restore -U postgres -d qelvora_school_crm --no-owner --role=postgres < "$CUTOVER_DIR/postgres/qelvora_school_crm.dump"

git checkout "$PREV_COMMIT"
cp -a "$CUTOVER_DIR/env.backup" /opt/nalanda-erp/.env
chmod 600 /opt/nalanda-erp/.env

docker tag "nalanda-gateway:pre-deploy-${TS}" nalanda-gateway:latest
docker tag "nalanda-web:pre-deploy-${TS}" nalanda-web:latest
docker tag "nalanda-ai:pre-deploy-${TS}" nalanda-ai:latest

docker compose -p nalanda -f docker-compose.yml up --no-start --no-deps --force-recreate ai gateway web
docker cp "$CUTOVER_DIR/gateway_src_db/." nalanda_gateway:/app/src/db/
docker cp "$CUTOVER_DIR/gateway_uploads/." nalanda_gateway:/app/uploads/

docker compose -p nalanda -f docker-compose.yml start ai gateway web
sleep 5
docker exec nalanda_gateway node -e 'fetch("http://127.0.0.1:8000/api/health").then(async r => console.log("ROLLBACK_HEALTH:", r.status, await r.text()))'
curl -sI --max-time 5 http://127.0.0.1:3950 | head -n 5
docker ps --format 'table {{.Names}}\t{{.Status}}' | grep -E 'NAMES|nalanda|qelvora_voice'
```

- **Safe Recovery After Path B:** Any post-deployment student, attendance, marks, receipt, or upload saved in `$POST_SNAP_DIR/postgres/post_deploy_data_inserts.sql`, `$POST_SNAP_DIR/vol_db`, and `$POST_SNAP_DIR/vol_uploads` can be recovered/re-imported once the fixed release is deployed forward; **do not delete `$POST_SNAP_DIR`** until recovery reconciliation is 100% signed off.

---

## Final Pre-Execution Deployment Checklist

| # | Gate / Requirement | Verification Method in Runbook | Status |
|---|---|---|---|
| 1 | **Safe rollback without silent post-deploy data loss** | Phase 7.2 captures `post_deploy_full.dump`, `post_deploy_data_inserts.sql`, `vol_db`, `vol_uploads` + row/file deltas BEFORE any restore; documents `c42b348` `db push --accept-data-loss` hazard and Path A vs Path B | Verified in runbook |
| 2 | **Maintenance downtime clearly stated & gated** | Phase 3 notice states ~2–5 min downtime on `nalanda.qelvora.in` and requires interactive `START_NALANDA_MAINTENANCE` confirmation | Verified in runbook |
| 3 | **Live containers untouched until backups & restore tests pass** | Phase 1 runs online `pg_dump`, `docker cp`, `sha256sum -c`, isolated PG16 `pg_restore`, JSON/PDF checks, and Phase 2 schema diff & build BEFORE Phase 3 stops anything | Verified in runbook |
| 4 | **Named volumes seeded & hash-verified before gateway starts** | Phase 4 runs `up --no-start`, checks mounts (`nalanda_nalanda_gateway_json_db`, `nalanda_nalanda_gateway_uploads`), copies cutover backup, and checks SHA-256 per file inside volumes BEFORE `migrate`/start | Verified in runbook |
| 5 | **Old images & exact previous Git commit preserved** | Phase 1.1 saves `pre_deploy_git_commit.txt` (`c42b348...`) and tags `:pre-deploy-${TS}` for `gateway`, `web`, `ai` BEFORE `build` | Verified in runbook |
| 6 | **PostgreSQL baseline checks actual schema compatibility** | Phase 2.2 runs catalog `diff -u` (every column, type, nullability, default, index, PK/UNIQUE/FK across all 53 tables) vs `20261217000000_baseline_core_53_models/migration.sql` | Verified in runbook |
| 7 | **Online Exam & Expense migrations applied normally** | Phase 5 resolves ONLY `20261217000000` after diff check; applies `20261218000000` and `20261219000000` via `npx prisma migrate deploy` | Verified in runbook |
| 8 | **Unrelated QELVORA Voice volumes & containers protected** | Explicit `-p nalanda`, `--no-deps`, and service-scoped `stop`/`up`/`build` only; zero `down`, zero `down -v`, zero `prune`; `deployment_qelvora_voice_*` verified untouched at each step | Verified in runbook |
| 9 | **Expected outputs & STOP conditions on every stage** | Every phase & sub-step includes exact expected output and explicit STOP conditions; Phase 0 flags local untracked E2E upload cleanup before push | Verified in runbook |
