# QELVORA School ERP — Final VPS Pre-Deployment Read-Only Check Commands

**Scope:** Strictly READ-ONLY verification on the live Hostinger VPS (`nalanda.qelvora.in` / `/opt/nalanda-erp` / Docker Compose project `nalanda`) before preparing coordinated backups and deployment.

**Safety Guarantees:**
- Makes **zero** changes to Git, `.env`, files, permissions, Docker containers, Docker volumes, PostgreSQL, or MongoDB.
- Prints **zero** secrets (`JWT_SECRET`, `DATABASE_URL`, API keys) and **zero** student/parent/staff personal information (PII).
- Does **not** run `prisma migrate`, `prisma db push`, `docker compose up`, `docker compose build`, or `docker restart`.

---

## Single Copy-Paste Bash Command Block (Hostinger VPS Web Console)

Paste this entire block into the Hostinger VPS Web Console as `root`:

```bash
bash <<'QELVORA_READONLY_CHECK'
set +e
cd /opt/nalanda-erp || { echo "ERROR: /opt/nalanda-erp not found"; exit 1; }

echo "============================================================"
echo "1. PRODUCTION GIT COMMIT & WORKING TREE"
echo "============================================================"
git status -sb
git log -5 --oneline
echo "HEAD_COMMIT=$(git rev-parse HEAD 2>/dev/null)"

echo ""
echo "============================================================"
echo "2. NALANDA_GATEWAY & NALANDA_POSTGRES CONTAINERS"
echo "============================================================"
docker compose -p nalanda -f docker-compose.yml ps
docker inspect nalanda_gateway nalanda_postgres --format '{{.Name}} | Image={{.Config.Image}} | Status={{.State.Status}} | Restarting={{.State.Restarting}} | Created={{.Created}} | Started={{.State.StartedAt}}' 2>&1

echo ""
echo "============================================================"
echo "3. ALL DOCKER VOLUMES & CONTAINER MOUNTS"
echo "============================================================"
echo "--- All Docker Volumes ---"
docker volume ls
echo "--- Nalanda Container Mount Destinations ---"
docker inspect nalanda_gateway nalanda_postgres nalanda_redis nalanda_ai nalanda_web --format '{{.Name}} -> {{range .Mounts}}[{{.Type}}] name={{.Name}} src={{.Source}} dst={{.Destination}} rw={{.RW}}; {{end}}' 2>&1

echo ""
echo "============================================================"
echo "4. GATEWAY JSON FILES, UPLOADS & WRITABLE LAYER DIFF"
echo "============================================================"
echo "--- Writable Layer Storage Diff (nalanda_gateway) ---"
docker diff nalanda_gateway 2>/dev/null | grep -E 'uploads|src/db|persistent-db|securityState' || echo "NO_STORAGE_DIFF_IN_WRITABLE_LAYER"
echo "--- Storage Directories Inside nalanda_gateway ---"
docker exec nalanda_gateway sh -c 'ls -lah /app/src/db /app/persistent-db /app/uploads /app/uploads/expenses 2>&1; echo "--- Uploaded Files List ---"; find /app/uploads -maxdepth 4 -type f 2>/dev/null | sort'
echo "--- Non-PII JSON Store Structure & Record Counts Only ---"
docker exec nalanda_gateway node -e '
const fs = require("fs");
const path = require("path");
for (const dir of ["/app/src/db", "/app/persistent-db"]) {
  if (!fs.existsSync(dir)) { console.log(dir + ": MISSING_DIR"); continue; }
  for (const name of fs.readdirSync(dir).filter(f => f.includes(".json")).sort()) {
    const full = path.join(dir, name);
    try {
      const raw = fs.readFileSync(full, "utf8");
      const parsed = JSON.parse(raw);
      const summary = Array.isArray(parsed)
        ? "Array(len=" + parsed.length + ")"
        : Object.fromEntries(Object.entries(parsed).map(([k, v]) => [k, Array.isArray(v) ? "Array(" + v.length + ")" : typeof v === "object" && v !== null ? "Object(keys=" + Object.keys(v).length + ")" : typeof v]));
      console.log(full + " | bytes=" + Buffer.byteLength(raw) + " | summary=" + JSON.stringify(summary));
    } catch (e) {
      console.log(full + " | READ_OR_PARSE_ERR=" + e.message);
    }
  }
}
' 2>&1

echo ""
echo "============================================================"
echo "5. HOST MONGODB DIRECTORIES (/var/lib/mongodb & /var/log/mongodb)"
echo "============================================================"
ls -lah /var/lib/mongodb 2>&1
du -sh /var/lib/mongodb 2>/dev/null || true
ls -lah /var/log/mongodb 2>&1
du -sh /var/log/mongodb 2>/dev/null || true

echo ""
echo "============================================================"
echo "6. DORMANT MONGODB PROCESSES, CONTAINERS & DOCKER VOLUMES"
echo "============================================================"
pgrep -a mongod 2>/dev/null || echo "NO_MONGOD_HOST_PROCESS"
systemctl is-active mongod 2>/dev/null || echo "NO_SYSTEMD_MONGOD_ACTIVE"
docker ps -a --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}' | grep -iE 'NAME|mongo' || echo "NO_MONGO_DOCKER_CONTAINERS"
docker volume ls --format '{{.Name}}' | grep -i mongo || echo "NO_MONGO_DOCKER_VOLUMES"

echo ""
echo "============================================================"
echo "7. POSTGRESQL DATABASE & _prisma_migrations STATUS"
echo "============================================================"
docker exec -i nalanda_postgres sh -c 'psql -v ON_ERROR_STOP=0 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL_EOF'
SELECT current_database() AS db, version() AS pg_version;
SELECT count(*) AS public_table_count FROM pg_tables WHERE schemaname = 'public';
SELECT
  to_regclass('public."_prisma_migrations"') AS prisma_migrations_table,
  to_regclass('public."Expense"') AS expense_table,
  to_regclass('public."ExpenseCategory"') AS expense_category_table;
SELECT
  (SELECT count(*) FROM "User") AS users,
  (SELECT count(*) FROM "Role") AS roles,
  (SELECT count(*) FROM "Class") AS classes,
  (SELECT count(*) FROM "Student") AS students,
  (SELECT count(*) FROM "Teacher") AS teachers,
  (SELECT count(*) FROM "OnlineExam") AS online_exams,
  (SELECT count(*) FROM "StudentAttendance") AS attendance,
  (SELECT count(*) FROM "ExamMarks") AS exam_marks,
  (SELECT count(*) FROM "Notification") AS notifications;
SQL_EOF
HAS_MIG=$(docker exec -i nalanda_postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tA' <<'SQL_EOF'
SELECT CASE WHEN to_regclass('public."_prisma_migrations"') IS NULL THEN 0 ELSE 1 END;
SQL_EOF
)
if [ "$HAS_MIG" = "1" ]; then
  docker exec -i nalanda_postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL_EOF'
SELECT migration_name, finished_at, rolled_back_at, applied_steps_count FROM "_prisma_migrations" ORDER BY started_at;
SQL_EOF
else
  echo "_prisma_migrations: TABLE_DOES_NOT_EXIST"
fi

echo ""
echo "============================================================"
echo "8. JWT_SECRET LENGTH & PLACEHOLDER CHECK (VALUE NEVER PRINTED)"
echo "============================================================"
docker exec -i nalanda_gateway node -e '
const fs = require("fs");
const KNOWN = new Set([
  "super_secret_jwt_key_school_crm_platform_2026",
  "super_secret_jwt_key",
  "changeme",
  "secret",
  "jwt_secret",
  "default_secret",
  "replace_with_min_32_char_random_secret_hex",
  "your_jwt_secret_here",
  "change_me_in_production"
]);
function check(label, val) {
  const s = (val || "").trim();
  const lower = s.toLowerCase();
  const isPlaceholder = !s || KNOWN.has(lower) || lower.startsWith("replace_with_") || lower.startsWith("your_");
  console.log(label + ": PRESENT=" + (s.length > 0) + " LENGTH=" + s.length + " MEETS_MIN_32=" + (s.length >= 32) + " IS_PLACEHOLDER=" + isPlaceholder + " READY=" + (s.length >= 32 && !isPlaceholder));
}
const envText = fs.readFileSync(0, "utf8");
const match = envText.match(/^JWT_SECRET=(.*)$/m);
let dotEnvSecret = match ? match[1].trim() : "";
if ((dotEnvSecret.startsWith("\"") && dotEnvSecret.endsWith("\"")) || (dotEnvSecret.startsWith("\x27") && dotEnvSecret.endsWith("\x27"))) {
  dotEnvSecret = dotEnvSecret.slice(1, -1);
}
check(".env JWT_SECRET", dotEnvSecret);
check("container process.env.JWT_SECRET", process.env.JWT_SECRET || "");
' < /opt/nalanda-erp/.env 2>&1

echo ""
echo "============================================================"
echo "9. POSTGRESQL & GATEWAY VOLUME MOUNT DETAILS"
echo "============================================================"
docker volume inspect nalanda_nalanda_postgres_data nalanda_gateway_json_db nalanda_gateway_uploads 2>&1 | grep -E 'Name|Mountpoint' || true
stat -c '%n permissions=%a uid=%u gid=%g' /opt/nalanda-erp/.env /opt/nalanda-erp/docker-compose.yml 2>&1

echo ""
echo "============================================================"
echo "10. DISK SPACE & BACKUP DESTINATION SPACE"
echo "============================================================"
df -h / /opt /root /var/lib/docker 2>&1
du -sh /opt/nalanda-erp /var/lib/docker/volumes/nalanda_nalanda_postgres_data 2>/dev/null || true
ls -lah /root/nalanda_backups /opt/nalanda_backups 2>/dev/null || echo "NO_EXISTING_BACKUP_DIRECTORY"

echo ""
echo "============================================================"
echo "11. PRODUCTION SERVICE LIVE HEALTH CONFIRMATION"
echo "============================================================"
docker exec nalanda_gateway node -e 'fetch("http://127.0.0.1:8000/api/health").then(async r => console.log("GATEWAY_HEALTH_STATUS=" + r.status + " BODY=" + await r.text())).catch(e => console.error("GATEWAY_HEALTH_ERR=" + e.message))' 2>&1
curl -sI --max-time 5 http://127.0.0.1:3950 | head -n 5 || echo "WEB_HEALTH_UNREACHABLE"
docker compose -p nalanda -f docker-compose.yml ps --format 'table {{.Name}}\t{{.Status}}' 2>&1
QELVORA_READONLY_CHECK
```

---

## Expected Output & Readiness Criteria

| # | Check | Expected Healthy Output / Baseline | Blocker / Action Required if Different |
|---|---|---|---|
| **1** | **Production Git & Tree** | `## main...origin/main` (clean working tree) at commit `c42b348` (or newer) matching `HEAD_COMMIT` | If uncommitted changes exist, inspect `git diff` on VPS before pulling so local edits are not overwritten or lost |
| **2** | **Containers** | `nalanda_gateway`, `nalanda_postgres`, `nalanda_redis`, `nalanda_ai`, `nalanda_web` all `running` / `(healthy)`; `nalanda_postgres` image `postgres:16-alpine` | If unhealthy or restarting, investigate logs before touching containers |
| **3** | **Volumes & Mounts** | Lists all volumes across all projects; confirms `nalanda_postgres` mounts `nalanda_nalanda_postgres_data -> /var/lib/postgresql/data`; shows whether `nalanda_gateway` currently has `0` mounts | Expected before Phase 3B.2 deploy: `nalanda_gateway` has no `/app/persistent-db` or `/app/uploads` mounts yet — must back up & migrate container files BEFORE mounting new volumes |
| **4** | **Gateway JSON & Uploads** | Lists `/app/src/db/*.json` sizes/summaries (`aiSettingsData.json`, `feesData.json`, `previousBalanceData.json`, `promotionData.json`), `/app/persistent-db: MISSING_DIR` (on `c42b348`), `/app/uploads` files (`resources/*.pdf`, `expenses/`, `study-materials/`), and `docker diff` entries | **Critical:** Any files in `/app/src/db`, `/app/uploads`, or `expenses/` must be backed up (`docker cp`) BEFORE deploying named volumes, or new empty mounts would shadow them |
| **5** | **Host `/var/lib/mongodb`** | Either `No such file or directory` OR directory listing with sizes | **CRITICAL:** If `/var/lib/mongodb` exists and has non-trivial files (e.g. `collection-*.wt`), **DO NOT delete** — temporarily start/inspect MongoDB to check for historical `Expense` / `ExpenseCategory` data |
| **6** | **Dormant MongoDB** | Expected `NO_MONGOD_HOST_PROCESS`, `NO_MONGO_DOCKER_CONTAINERS`, `NO_MONGO_DOCKER_VOLUMES` | If any Mongo container or volume exists, inspect and dump it with `mongodump` before deploying MongoDB removal |
| **7** | **PostgreSQL & Migrations** | `qelvora_school_crm`, PG `16.x`, `53` tables, `_prisma_migrations` = `NULL` (`TABLE_DOES_NOT_EXIST`), `Expense` = `NULL`, `ExpenseCategory` = `NULL`, existing real school counts preserved (e.g., `64` users, `58` students, etc.) | Expected `_prisma_migrations` absent on `c42b348`: requires baselining `20261217000000_baseline_core_53_models` + `20261218000000_online_exam_hardening` with `prisma migrate resolve --applied` and applying `20261219000000_add_expense_postgresql_tables` via `prisma migrate deploy` during maintenance |
| **8** | **`JWT_SECRET` Check** | `.env JWT_SECRET: PRESENT=true LENGTH>=32 MEETS_MIN_32=true IS_PLACEHOLDER=false READY=true` and same for `container process.env.JWT_SECRET` | **DEPLOYMENT BLOCKER if `READY=false`:** The new `services/gateway/src/config/jwt.js` refuses to start in production if `JWT_SECRET` is `< 32` chars or a placeholder. Do NOT deploy until a >=32-char non-placeholder secret is confirmed (or intentionally rotated during scheduled maintenance, noting active sessions will invalidate) |
| **9** | **Volume Mount Details** | Shows `nalanda_nalanda_postgres_data` `Mountpoint` under `/var/lib/docker/volumes/...`; `nalanda_gateway_json_db` / `nalanda_gateway_uploads` `No such volume` until deployed | Confirms PostgreSQL data volume name so compose volume mapping never creates an accidental new empty PG volume |
| **10** | **Disk & Backup Space** | Several GB free on `/` and `/root` (well above `/opt/nalanda-erp` + PG volume size + uploads) | If `< 2 GB` free, free safe log/cache space or attach backup storage before taking full PG + upload backups |
| **11** | **Service Still Running** | `GATEWAY_HEALTH_STATUS=200` and `HTTP/1.1 200 OK` from `http://127.0.0.1:3950`, all 5 `nalanda_*` containers still `Up` | Confirms read-only inspection caused zero interruption to live production |

---

## Next Step

Run the single command block above in the Hostinger VPS Web Console and share the complete text output (or screenshots) here. **Do not deploy, run migrations, or restart containers until the output is reviewed.**
