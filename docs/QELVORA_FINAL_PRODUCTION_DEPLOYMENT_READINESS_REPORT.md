# QELVORA School ERP — Final Production Deployment Readiness Audit

**Date:** 2026-12-19
**Audit Mode:** Strictly Read-Only (zero code edits, zero `git push`, zero `prisma db push` / migrations, zero VPS/Docker changes)
**Workspace:** `d:\qelvora.in\nalanda pu college\dev_inkedu-main`

---

## Executive Decision

**DECISION: `NOT READY FOR PRODUCTION DEPLOYMENT`**

While the local PostgreSQL Expense migration, security hardening, and ERP regression suites passed cleanly in isolated local testing, this read-only audit identified **multiple critical production blockers** that must be resolved before deploying to the live VPS (`187.126.116.49`, currently holding **`58` students, `64` users, `16` classes, `1` teacher, generated papers, and school settings**):

1. **`FAIL` — Automatic `--accept-data-loss` on Container Boot:** `services/gateway/server.js:230` executes `npx prisma db push --skip-generate --accept-data-loss` on startup whenever `DATABASE_URL` does not contain `localhost` or `hostname` (true for Docker `@postgres:5432`).
2. **`FAIL` — No Version-Controlled Prisma Migrations:** `services/gateway/prisma/migrations/` does not exist (`schema.prisma` only).
3. **`FAIL` / `NOT VERIFIED` — Production `JWT_SECRET` Crash Hazard:** `docker-compose.yml:59` still falls back to `super_secret_jwt_key_school_crm_platform_2026`, which `services/gateway/src/config/jwt.js:35–44` rejects with `[SECURITY FATAL]` in `NODE_ENV=production` if VPS `.env` has a weak/default secret (`NOT VERIFIED` on VPS).
4. **`NOT VERIFIED` — Live VPS Dormant MongoDB & Docker Named Volumes:** Host `/var/lib/mongodb`, `docker volume ls`, live `/app/src/db` JSON contents, and Docker container volume persistence remain unverified.
5. **`FAIL` — UI Excel/PDF Export Links Unauthenticated:** `<a href="/api/expenses/export/excel|pdf">` in `ExpenseManagementPage.jsx:1289,1303,1529` sends no `Authorization: Bearer` header, causing `401` in browser clicks (`protect` at `authMiddleware.js:116` requires Bearer auth).

---

## 12-Point Audit Findings (`PASS` / `FAIL` / `NOT VERIFIED`)

### 1. Implementation Report & Changed Files Inspection — `PASS`
- Verified `git status -s` matches [QELVORA_EXPENSE_POSTGRESQL_IMPLEMENTATION_REPORT.md](file:///d:/qelvora.in/nalanda%20pu%20college/dev_inkedu-main/docs/QELVORA_EXPENSE_POSTGRESQL_IMPLEMENTATION_REPORT.md): `8` modified files (`schema.prisma`, `expenseService.js`, `expenseRoutes.js`, `server.js`, `package.json`, `migrate_mongo_to_postgres.js`, `testExpenseModule.js`, `testExpenseE2E.js`) and `3` deleted files (`src/config/mongo.js`, `src/models/Expense.js`, `src/models/ExpenseCategory.js`).
- *(Note: Root monorepo `package-lock.json:7750` still references `mongoose`, while `services/gateway/package.json` cleanly removed it and `services/gateway/package-lock.json` is absent.)*

### 2. Exact Prisma SQL DDL Diff — `PASS`
- **`1a3f802 -> Local` DDL Diff (`prisma migrate diff`):** Purely additive — creates only `"ExpenseCategory"`, `"Expense"`, their indexes/unique keys, and `Expense_categoryId_fkey` (`ON DELETE SET NULL`).
- **`c42b348 (Live VPS) -> Local` DDL Diff (`prisma migrate diff`):** Purely additive across `OnlineQuestion`, `OnlineExam`, `OnlineExamAttempt`, `OnlineAttemptAnswer`, `OnlineExamAuditLog` (all `online_exams = 0` / `8192 bytes` on live VPS) plus `"ExpenseCategory"` and `"Expense"`. **Zero alterations or drops on any populated live tables** (`User`, `Student`, `Teacher`, `Class`, `Role`, `Paper`, `SchoolSettings`, `Notification`, `ParentNotice`).

### 3. Version-Controlled Prisma Migrations — `FAIL`
- `services/gateway/prisma/` contains **only** `schema.prisma` (`44,339` bytes).
- **No `prisma/migrations/` directory exists.** Production updates currently rely on `prisma db push`, which lacks migration checksums, history tracking (`_prisma_migrations`), and explicit DBA review before DDL execution.

### 4. All 16 Expense Endpoints, Auth, Compatibility & Receipts — `PASS` (Backend API) / `FAIL` (UI Export Links)
- **Backend API (`PASS`):** All `16` routes in [expenseRoutes.js](file:///d:/qelvora.in/nalanda%20pu%20college/dev_inkedu-main/services/gateway/src/routes/expenseRoutes.js) enforce `protect` + `checkExpensePermission` (`401`/`403`), single-school `getSchoolId(req)`, `_id` response parity via `formatLegacyId`, `EXP-YYYYMM-XXXX` numbering, soft-delete + `auditHistory`, reports, and `.xlsx`/`.pdf` streams. Private `/uploads/expenses/*` receipts pass `uploadSecurity.js` ACLs (`200`/`401`/`403`).
- **Frontend Export Links (`FAIL`):** `ExpenseManagementPage.jsx:1289,1303,1529` renders direct `<a href={getExcelExportUrl(...)} target="_blank">` and `getPdfExportUrl(...)` links (`expenseService.js:81–89`), whereas `protect` (`authMiddleware.js:116`) only checks `Authorization: Bearer` headers (not `?token=`). Browser clicks on **Export Excel / Export PDF** will receive `401` until switched to authenticated `api.get(..., { responseType: 'blob' })` downloads.

### 5. BigInt Serialization & Financial Precision — `PASS`
- [expenseService.js](file:///d:/qelvora.in/nalanda%20pu%20college/dev_inkedu-main/services/gateway/src/services/expenseService.js) enforces `BigInt amountPaise` (`parseRupeesToPaise` decimal-string parsing, `paiseToDecimalString`, `paiseToRupeesNumber`, `paiseSharePercentage`, `bigIntToJsonSafe`, `serializeExpense`), keeping all dashboard KPIs, `SUM(amountPaise)`, report totals, and `> Int4` values (`25000000.50`) exact without float drift or `BigInt` JSON serialization errors.

### 6. Advisory Lock & Concurrent Expense Numbering — `PASS`
- `POST /api/expenses` (`expenseRoutes.js:646–685`) acquires transaction-scoped `pg_advisory_xact_lock(hashtext(yearMonthLock))` inside `prisma.$transaction`, executes length-aware sequence lookup `getNextExpenseNumber`, sets `@@unique([schoolId, expenseNumber])`, and keeps a `12`-attempt `P2002` retry loop. `10` simultaneous requests generated `10` distinct sequential numbers (`EXP-202612-0001..0010`).

### 7. MongoDB Removal & Dormant Production Records — `NOT VERIFIED`
- Live VPS runtime showed `NO_MONGO_PROCESS_FOUND` (`ECONNREFUSED 127.0.0.1:27017`), and local Mongo dumps were `0` bytes.
- However, whether the VPS host has stopped MongoDB data under `/var/lib/mongodb`, `/var/log/mongodb`, or unused Docker volumes has **not** been inspected (`NOT VERIFIED`).

### 8. Existing PostgreSQL Models & Customer Workflows — `PASS` (Locally Verified)
- All `53` existing models remain schema-compatible; local isolated runs passed `testExpenseModule`, `testExpenseE2E`, `testPreHandoverFixes` (`6/6`), `testCustomerBlockerFixes` (`5/5`), `testPhase2Security` (`17/17`), `testPhase2_1Verification` (`6/6`), `testOnlineExamE2E` (`A1–G`, `200` concurrent students), `audit_11_workflows` (`11/11`), and `testPhase3B2PersistentStorage` (`6/6`), with `0` Mongo log lines and untouched local `qelvora_school_crm`.

### 9. Dockerfile, `docker-compose.yml`, Named Volumes & Startup Behavior — `FAIL` / `NOT VERIFIED`
- **`FAIL` (`server.js:230`):** Inside Docker (`DATABASE_URL=@postgres:5432`), `initRemoteDbIfNeeded()` automatically triggers `npx prisma db push --skip-generate --accept-data-loss` on container startup.
- **`NOT VERIFIED` (Docker Volume Persistence):** [docker-compose.yml](file:///d:/qelvora.in/nalanda%20pu%20college/dev_inkedu-main/docker-compose.yml) declares `nalanda_gateway_json_db:/app/persistent-db` and `nalanda_gateway_uploads:/app/uploads`, and [Dockerfile](file:///d:/qelvora.in/nalanda%20pu%20college/dev_inkedu-main/services/gateway/Dockerfile) runs `initPersistentStorage.mjs && exec node server.js`. Docker runtime rebuilds remain unverified locally (`Docker CLI` absent), and live VPS `nalanda_gateway` currently has **zero** mounts (`/app/src/db` and `/app/uploads` live inside the container layer and must be extracted/seeded prior to upgrade).

### 10. Production `JWT_SECRET` Requirements — `FAIL` (Compose Config) / `NOT VERIFIED` (VPS `.env` Strength)
- [jwt.js](file:///d:/qelvora.in/nalanda%20pu%20college/dev_inkedu-main/services/gateway/src/config/jwt.js#L35-L44) throws `[SECURITY FATAL]` in `NODE_ENV=production` if `JWT_SECRET` is missing, `< 32` characters, or equals `super_secret_jwt_key_school_crm_platform_2026`.
- **`FAIL`:** [docker-compose.yml](file:///d:/qelvora.in/nalanda%20pu%20college/dev_inkedu-main/docker-compose.yml#L59) still defaults `JWT_SECRET` to `${JWT_SECRET:-super_secret_jwt_key_school_crm_platform_2026}`.
- **`NOT VERIFIED`:** Live VPS `.env` has a `JWT_SECRET` key, but whether its value is `>= 32` chars and distinct from that default has not been checked offline.

### 11. Complete Inventory of Data-Loss Commands — `FAIL` (Active in Repo)
1. **`services/gateway/server.js:230`:** `execSync('npx prisma db push --skip-generate --accept-data-loss', { stdio: 'inherit' })` — auto-executes on Docker container start.
2. **`deploy_droplet.sh:76`:** `$COMPOSE_CMD -p nalanda -f docker-compose.yml exec -T gateway npx prisma db push --accept-data-loss`.
3. **`deploy.sh:43`:** `npx prisma db push --skip-generate || true` — suppresses failed schema sync silently.
4. **Destructive Docker ops if run carelessly:** `docker compose down -v` (destroys `nalanda_nalanda_postgres_data` and volume data), and attaching new empty volumes (`nalanda_gateway_json_db`, `nalanda_gateway_uploads`) over populated container directories before `docker cp` extraction/seeding.

---

## 12. Production Backup, Pre-Deployment Fix, Verification & Rollback Checklist

### A. Mandatory Pre-Deploy Fixes (Authorize Locally First)
- [ ] Remove `--accept-data-loss` from `services/gateway/server.js:230` and `deploy_droplet.sh:76` (do not auto-run destructive push in `initRemoteDbIfNeeded`).
- [ ] Replace `JWT_SECRET=${JWT_SECRET:-super_secret_jwt_key_school_crm_platform_2026}` in `docker-compose.yml:59` with fail-fast `${JWT_SECRET:?JWT_SECRET must be set}` and regenerate root `package-lock.json` cleanly if needed.
- [ ] Fix Excel/PDF export downloads in `ExpenseManagementPage.jsx` / `expenseService.js` to send Bearer auth via `api.get(..., { responseType: 'blob' })` instead of raw `<a href>`.
- [ ] Initialize version-controlled `services/gateway/prisma/migrations/` baseline + `Expense`/`OnlineExam*` migrations (or prepare verified non-destructive SQL migration files).

### B. Live VPS Pre-Deploy Read-Only & Backup Checklist (Zero Modifications Until Backed Up)
- [ ] Run read-only host check on VPS: `ls -lah /var/lib/mongodb /var/log/mongodb 2>/dev/null; docker volume ls; docker ps -a`. If historical Mongo Expense data exists, dump it cleanly and run `migrate_mongo_to_postgres.js --dry-run`.
- [ ] Check VPS `.env` `JWT_SECRET` length without printing secret: `awk -F= '/^JWT_SECRET=/{print "len=" length($2)}' .env` (rotate to `openssl rand -hex 32` if `< 32` or default).
- [ ] Take native PostgreSQL backup (no `-t`):
  `docker exec nalanda_postgres sh -c 'pg_dump -U "$POSTGRES_USER" -F c -Z 6 -d "$POSTGRES_DB"' > /root/nalanda_backups/pre_deploy_pg.dump`
  and verify TOC via `pg_restore -l`.
- [ ] Extract live container stores & uploads before touching containers:
  `docker cp nalanda_gateway:/app/src/db /root/nalanda_backups/live_src_db/`
  `docker cp nalanda_gateway:/app/uploads /root/nalanda_backups/live_uploads/`
  and record `sha256sum` across all dumps, JSONs, and uploads.

### C. Controlled Production Deployment & Smoke Verification
- [ ] Pre-create & seed `nalanda_nalanda_gateway_json_db` (inspecting live `feesData.json` & `aiSettingsData.json`, excluding legacy Oct-2026 demo balance/promotion fixtures) and `nalanda_nalanda_gateway_uploads`.
- [ ] Pull approved release (`git pull origin main`), rebuild/start only `gateway` and `web` (`postgres` and `redis` remain up), apply versioned Prisma migration (`npx prisma migrate deploy`, or reviewed SQL — never `--accept-data-loss`), and run `migrate_mongo_to_postgres.js --apply` if Stage B found historical Mongo Expense rows.
- [ ] Verify `docker logs nalanda_gateway`: `[StorageReady]`, zero `[SECURITY FATAL]`, zero `MongoDB`/`27017` warnings; verify live counts (`58` students, `64` users, `16` classes, `1` teacher), Expense CRUD + export download (`200`), Report Card `PENDING` state, and upload ACLs (`401`/`200`).

### D. Rollback Procedure
- [ ] If any issue occurs: stop new `gateway`/`web`, restore PostgreSQL via `pg_restore --clean --if-exists -d qelvora_school_crm pre_deploy_pg.dump` (if DB altered), re-checkout/rebuild `c42b348`, restore `live_src_db` & `live_uploads` backups, and verify `58` students + `64` users intact.
