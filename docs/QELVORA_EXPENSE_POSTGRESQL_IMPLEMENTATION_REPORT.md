# QELVORA School ERP — Expense Module PostgreSQL Migration Implementation Report

**Date:** 2026-12-19
**Workspace:** `d:\qelvora.in\nalanda pu college\dev_inkedu-main`
**Plan Executed:** [QELVORA_EXPENSE_POSTGRESQL_MIGRATION_PLAN_FINAL.md](file:///d:/qelvora.in/nalanda%20pu%20college/dev_inkedu-main/docs/QELVORA_EXPENSE_POSTGRESQL_MIGRATION_PLAN_FINAL.md)
**Live VPS Status:** **UNTOUCHED** (no SSH writes, no deployments, no Git pushes, no live restarts)

---

## 1. Files Modified & Deleted

### Modified Files (`8`)
1. [schema.prisma](file:///d:/qelvora.in/nalanda%20pu%20college/dev_inkedu-main/services/gateway/prisma/schema.prisma) — Added `ExpenseCategory` (`nameNormalized` case-insensitive uniqueness, `legacyMongoId`) and `Expense` (`BigInt amountPaise`, `Decimal(14,2) amount`, nullable FK `categoryId`, `@@unique([schoolId, expenseNumber])`, reporting indexes) leaving all `53` existing models untouched.
2. [expenseService.js](file:///d:/qelvora.in/nalanda%20pu%20college/dev_inkedu-main/services/gateway/src/services/expenseService.js) — Ported `ensureDefaultCategories` (`createMany` idempotent seed) and length-aware SQL `getNextExpenseNumber` to Prisma; implemented exact integer/string `parseRupeesToPaise`, `paiseToDecimalString`, `paiseToRupeesNumber`, `paiseSharePercentage`, `bigIntToJsonSafe`, dual-ID resolvers (`findCategoryByAnyId`, `findExpenseByAnyId`), and `serializeExpense`/`serializeCategory` (`formatLegacyId` preserving `_id`).
3. [expenseRoutes.js](file:///d:/qelvora.in/nalanda%20pu%20college/dev_inkedu-main/services/gateway/src/routes/expenseRoutes.js) — Ported all `16` Expense endpoints (`/dashboard`, `/categories`, `/`, `/reports/daily|weekly|monthly|custom`, `/export/excel|pdf`, `/:id`) to Prisma, including UTC-pinned monthly trend SQL (`AT TIME ZONE 'UTC'`), transactional category rename (`prisma.$transaction`), `pg_advisory_xact_lock` + `P2002` retry loop for concurrent `EXP-YYYYMM-XXXX`, exact `BigInt` paise aggregations, receipt upload cleanup on validation failure, and preserved RBAC (`protect`, `checkExpensePermission`).
4. [server.js](file:///d:/qelvora.in/nalanda%20pu%20college/dev_inkedu-main/services/gateway/server.js) — Removed `import connectMongo` and `await connectMongo()` startup retry loop.
5. [package.json](file:///d:/qelvora.in/nalanda%20pu%20college/dev_inkedu-main/services/gateway/package.json) — Removed `"mongoose": "^8.3.1"` dependency.
6. [migrate_mongo_to_postgres.js](file:///d:/qelvora.in/nalanda%20pu%20college/dev_inkedu-main/services/gateway/scripts/migrate_mongo_to_postgres.js) — Replaced legacy `users`-only script with an idempotent Expense Migration & Reconciliation CLI (`--dry-run` default, `--apply`, `legacyMongoId` upsert inside `prisma.$transaction`, count & `SUM(amountPaise)` reconciliation).
7. [testExpenseModule.js](file:///d:/qelvora.in/nalanda%20pu%20college/dev_inkedu-main/services/gateway/scripts/testExpenseModule.js) — Ported to Prisma; tests `BigInt` precision (`100.50`, `1250.75`, `19.99`, `25000000.50 > Int4`), `P2002` case-insensitive category constraint, sequential `EXP-YYYYMM-XXXX`, date boundaries, and dry-run + idempotent double-apply migration reconciliation.
8. [testExpenseE2E.js](file:///d:/qelvora.in/nalanda%20pu%20college/dev_inkedu-main/services/gateway/scripts/testExpenseE2E.js) — Ported to Prisma + Phase 2 JWT auth; covers all `16` API behaviors, special-char case-insensitive category duplicates (`400`), category rename/delete guards, receipt upload & RBAC (`200`/`401`/`403`/`404`), Daily/Weekly/Monthly/Custom reports, Excel/PDF exports, `10`-request parallel burst concurrency, and dual-ID (`UUID` + `legacyMongoId`) `BigInt` edit/soft-delete workflows.

### Deleted Files (`3`)
1. `services/gateway/src/config/mongo.js` — Obsolete MongoDB connection manager and `5000ms` infinite retry loop.
2. `services/gateway/src/models/Expense.js` — Obsolete Mongoose Expense schema.
3. `services/gateway/src/models/ExpenseCategory.js` — Obsolete Mongoose ExpenseCategory schema (`src/models/` directory removed as empty).

---

## 2. Additive Prisma Schema & Rollback SQL

- **Additive Schema DDL (`npx prisma migrate diff` verified against local DB):**
  - Creates only `"ExpenseCategory"` (with `ExpenseCategory_legacyMongoId_key`, `ExpenseCategory_schoolId_isActive_idx`, `ExpenseCategory_schoolId_nameNormalized_key`), `"Expense"` (with `Expense_legacyMongoId_key`, `Expense_schoolId_isDeleted_date_idx`, `Expense_schoolId_isDeleted_dateString_idx`, `Expense_schoolId_isDeleted_category_idx`, `Expense_schoolId_isDeleted_paymentMethod_idx`, `Expense_schoolId_expenseNumber_key`), and foreign key `Expense_categoryId_fkey` (`ON DELETE SET NULL`).
  - Zero alterations or drops on any of the existing `53` PostgreSQL tables.
- **Migration Script:** [migrate_mongo_to_postgres.js](file:///d:/qelvora.in/nalanda%20pu%20college/dev_inkedu-main/services/gateway/scripts/migrate_mongo_to_postgres.js) (`node scripts/migrate_mongo_to_postgres.js --dir <export_dir>` for `--dry-run`, `--apply` for transactional idempotent import + reconciliation).
- **Additive Schema Rollback DDL (if ever required prior to production traffic cutover):**
  ```sql
  ALTER TABLE "Expense" DROP CONSTRAINT IF EXISTS "Expense_categoryId_fkey";
  DROP TABLE IF EXISTS "Expense";
  DROP TABLE IF EXISTS "ExpenseCategory";
  ```
  *(Full rollback relies on restoring the pre-cutover native `pg_dump` backup `pre_deploy_pg.dump`.)*

---

## 3. Complete Post-Final-Edit Test Results (Isolated Local DB: `qelvora_expense_isolated_test`)

All checks below were executed cleanly **after our final code edit** using a cloned isolated PostgreSQL test database (`qelvora_expense_isolated_test`), temporary `PERSISTENT_DB_DIR` & `UPLOADS_DIR`, `REDIS_URL=""`, and gateway `http://127.0.0.1:8020`, then dropping `qelvora_expense_isolated_test`:

| # | Test / Check | Result | Details |
| :- | :--- | :--- | :--- |
| 1 | `npx prisma validate` & `npx prisma generate` | **PASS** | Valid schema; `@prisma/client` v5.22.0 generated (`363ms`) |
| 2 | Additive `npx prisma db push --skip-generate` (NO `--accept-data-loss`) | **PASS** | Cleanly applied to `qelvora_expense_isolated_test` in `226ms` |
| 3 | Backend Syntax & Gateway Build | **PASS** | `107/107` JS/MJS files passed (`FAILED: 0`); `npm run build` exited `0` |
| 4 | Frontend Production Build (`npm --prefix apps/web run build`) | **PASS** | `1690 modules transformed`, `built in 9.77s` |
| 5 | Unit, Precision & Idempotent Migration (`testExpenseModule.js`) | **PASS** | `BigInt` paise (`100.50->10050`, `1250.75->125075`, `19.99->1999`, `25000000.50->2500000050n`), `P2002` case-insensitive category constraint, `EXP-202612-0001..0002`, date helpers, dry-run & idempotent double-apply (`135125` paise exact match) |
| 6 | Expense API E2E, RBAC, Concurrency & Exports (`testExpenseE2E.js`) | **PASS (8/8)** | `20` categories seed + special-char case-dup `400`, invalid amounts `400`, paise + multipart receipt ACL (`200`/`401`/`403`), atomic rename & delete guard, single-school spoofing/RBAC (`401`/`403`/`404`), Daily/Weekly/Monthly/Custom reports (`₹1351.25`), `.xlsx`/`.pdf` exports, `10` simultaneous POST burst (`EXP-202612-0001..0010`), dual-ID (`UUID` + `legacyMongoId`) & `BigInt` `25000001.25` serialization |
| 7 | Gateway Startup Logs (`MONGO_LOG_LINES`) | **PASS** | `MONGO_LOG_LINES=0` (zero `mongo` / `27017` retry lines) |
| 8 | Pre-Handover Fix Verification (`testPreHandoverFixes.mjs`) | **PASS (6/6)** | NoSyntheticFallbacks, ReportCardPending, BulkMarksTransaction, ReportCardMixed, TeacherTransaction, AdmissionTransaction |
| 9 | Customer Blocker Verification (`testCustomerBlockerFixes.mjs`) | **PASS (5/5)** | LowAttendance, FaceRecognition (`503`), ManualAttendance (`200`), VideoRoutes (`501`) |
| 10 | Phase 2 Security & Regression (`testPhase2Security.mjs`) | **PASS (17/17)** | JWT startup validation, role logins, 401/403 RBAC, IDOR checks, forged tokens, upload ACLs, impersonation audit, password reset |
| 11 | Phase 2.1 Verification (`testPhase2_1Verification.mjs`) | **PASS (6/6)** | Role logins, Face/QR safely disabled, ExamPDF date/assignment rules, SummaryIDOR, revocation, security-state recovery |
| 12 | Online Examination E2E & Load (`testOnlineExamE2E.mjs`) | **PASS (A1–G)** | Up to `200` simultaneous students (`100%` submission success, `0%` error rate) |
| 13 | 11 Customer Workflows Audit (`audit_11_workflows.mjs`) | **PASS (11/11)** | Admissions, teacher mgmt, attendance, fees, exams/report cards, online exams, timetable/homework, notices, promotion, uploads |
| 14 | Phase 3B.2 Persistent Storage (`testPhase3B2PersistentStorage.mjs`) | **PASS (6/6)** | Persistent JSON, uploads, revocation across restarts, workspace integrity |

**Failed / Incomplete Checks:**
- **Docker Runtime Container Rebuild:** `NOT TESTED` locally (Docker Desktop / WSL2 is unavailable on this Windows workstation).
- **Live Browser Manual UI Walkthrough (`ExpenseManagementPage.jsx`):** Frontend compiled cleanly via Vite (`ExpenseManagementPage-Cd9WtsmE.js`), API JSON `_id` / `amount` / `amountPaise` / `receiptUrl` contracts matched 1:1 in `testExpenseE2E.js`, while interactive browser rendering was not manually clicked.

---

## 4. Database, File & Production Preservation Confirmation

- **Original Local Database (`qelvora_school_crm` on `127.0.0.1:5436`) Untouched:**
  Verified identical pre- and post-test baseline counts (`users: 1`, `roles: 5`, `classes: 13`, `students: 0`, `teachers: 0`, `studentAttendance: 0`, `examTypes: 0`, `examNames: 0`, `examMarks: 0`, `onlineExams: 0`, `homeworks: 0`, `timetables: 0`, `notices: 0`, `parentNotices: 0`, `teacherFeedback: 8`, `schoolSettings: 1`, `attendanceRuleSettings: 1`, `auditLogs: 0`). *(Note: `qelvora_school_crm` itself still holds the `53` original tables cleanly because all Expense tests ran against the temporary cloned `qelvora_expense_isolated_test` DB, which was cleanly dropped afterward.)*
- **Workspace JSON Stores (`services/gateway/src/db/`) & Upload PDFs (`services/gateway/uploads/`) Unchanged:**
  - All `6` JSON stores and all `4` original PDFs (`uploads/online_exams/1797595639201_E2E_1797595638369_physics.pdf` and `3` NCERT/CBSE PDFs in `uploads/resources/`) retain identical byte lengths and SHA-256 checksums.
- **Production VPS:** Not connected to, modified, restarted, rebuilt, or deployed.

---

## 5. Exact Remaining Production Deployment Prerequisites (Before Live Release)

Local testing does **not** establish production readiness on its own. Before deploying to the live VPS (`187.126.116.49`):

1. **Read-Only VPS Host MongoDB Check:** Verify `/var/lib/mongodb`, `docker ps -a`, and `docker volume ls` on the VPS; if dormant MongoDB Expense records exist, export them and run `node scripts/migrate_mongo_to_postgres.js --dry-run` then `--apply` + reconciliation **before** decommissioning.
2. **Full Native Live Backups:** Take native `pg_dump -U postgres -F c -Z 6 -d qelvora_school_crm` (without `-t`) plus `docker cp` backups of live `nalanda_gateway:/app/src/db` and `/app/uploads` (preserving any uploaded `/app/uploads/expenses/*` and real JSON records).
3. **Verify Live `.env` `JWT_SECRET` & Fix `docker-compose.yml` Fallback:** Ensure `.env` `JWT_SECRET` is `>= 32` chars and not `super_secret_jwt_key_school_crm_platform_2026`, and remove the insecure fallback from [docker-compose.yml](file:///d:/qelvora.in/nalanda%20pu%20college/dev_inkedu-main/docker-compose.yml#L59).
4. **Volume Pre-Seeding & Additive Schema Sync on Deploy:** Seed `nalanda_nalanda_gateway_json_db` and `nalanda_nalanda_gateway_uploads` prior to container recreation; apply `npx prisma db push --skip-generate` (strictly **without** `--accept-data-loss`) to add `ExpenseCategory`, `Expense`, and `OnlineExam*` additions safely.
5. **Post-Deploy Live Smoke Verification:** Confirm `docker logs nalanda_gateway` shows `[StorageReady]`, zero `MongoDB` / `27017` retries, `58` students & `64` users preserved, and Expense + ERP endpoints working cleanly.
