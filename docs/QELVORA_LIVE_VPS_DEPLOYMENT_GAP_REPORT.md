# QELVORA School ERP — Live Production vs Local Deployment Gap Audit

**Date:** 2026-12-19
**Customer:** Nalanda PU College (Customer handover: Pending; live on VPS since `2026-12-15`)
**Local Workspace:** `d:\qelvora.in\nalanda pu college\dev_inkedu-main`
**Production VPS Details (verified from supplied VPS console output):**
- Deployment directory: `/opt/nalanda-erp`
- Docker Compose project: `nalanda`
- Gateway container: `nalanda_gateway` (built/started `2026-12-18T11:14:42Z` / `11:14:53Z`)
- PostgreSQL container: `nalanda_postgres` (`postgres:16-alpine`, created/started `2026-12-15T14:01:57Z`)
- Active internal web bind: `127.0.0.1:3950->80/tcp` (`nalanda_web`)

---

## 1. Executive Summary

| Audit Area | Status | Verified Verdict |
| :--- | :--- | :--- |
| Production Version & Containers | **FAIL (OUTDATED)** | Live `/opt/nalanda-erp` is on `origin/main` commit `c42b348` (clean working tree). It is **2 pushed commits behind `origin/main`** (`49e3596`, `1a3f802`) and missing **all uncommitted local Phase 2, Phase 2.1, Phase 3B.2, Customer Blocker, and Pre-Handover fixes**. |
| Security Hardening in Production | **FAIL (MISSING)** | Verified inside `nalanda_gateway`: `/app/src/config/jwt.js`, `/app/src/middleware/uploadSecurity.js`, `/app/src/db/securityStateStore.js`, and `/app/src/db/storagePaths.js` **do not exist** (`No such file or directory`). |
| Live PostgreSQL Data | **PASS (POPULATED — PROTECT!)** | `nalanda_postgres` uses persistent volume `nalanda_nalanda_postgres_data`, has `53` tables, and contains **live Nalanda PU College data**: **`64` users, `58` students, `1` teacher, `16` classes, `5` roles, `2` notifications, `288 kB` in `Paper`, `112 kB` in `SchoolSettings`, and `ParentNotice`/`ParentNoticeRead` (`16 kB` each)**. |
| Live JSON & Upload Volume Persistence | **FAIL (EPHEMERAL LAYER)** | `nalanda_gateway` has **zero Docker mounts** (`docker inspect` returned empty). `/app/persistent-db` does not exist; `/app/src/db` (`228K`) and `/app/uploads` (`24K`, writable-layer dirs `expenses/`, `study-materials/`) live inside the container's image/writable layer and **will be lost or hidden on rebuild unless copied out and migrated cleanly**. |
| Live MongoDB / Expense Module | **WARNING (UNAVAILABLE)** | `NO_MONGO_PROCESS_FOUND` on VPS; `nalanda_gateway` logs spam `ECONNREFUSED 127.0.0.1:27017/qelvora_school_crm_db` continuously. Note: this log loop crowded out earlier HTTP/API status lines in `--tail 100`. |
| Production `.env` & `JWT_SECRET` | **WARNING (VERIFY VALUE)** | `.env` (`1.2K`, Dec 18 11:14) includes `JWT_SECRET`, `GEMINI_API_KEY`, `DATABASE_URL`, `REDIS_URL`, `NODE_ENV`, etc. Exact `JWT_SECRET` value was safely excluded — operator must verify length `>= 32` and `!= super_secret_jwt_key_school_crm_platform_2026` offline before deploying Phase 2 `jwt.js`. |
| Deployment Readiness Right Now | **FAIL (BACKUP & MIGRATE FIRST)** | Local code is ready after regression verification, but live VPS deployment MUST wait until full native backups (`pg_dump` + `docker cp`), `JWT_SECRET` strength verification, volume seeding, and `MONGO_URI` / log review are completed. |

---

## 2. Production Version (Verified Live Output)

- **Git Branch & Status (`/opt/nalanda-erp`):** `## main...origin/main` (zero uncommitted changes on VPS).
- **Production Git `HEAD`:** `c42b348` — *"Upgrade AI Question Paper Generator: academic accuracy engine, board blueprints, curriculum grounding, concurrent speed & 7-axis quality scoring"*.
- **Earlier Commits Observed in VPS `git log -10`:**
  `c42b348`, `84c3b21`, `a4dcf99`, `f38299f`, `(6712d59, 6ac0f27 in range)`, `cc0bf90`, `1bf5469`, `792ace1`, `b61caca`.
- **Active Docker Containers (`docker compose -p nalanda -f docker-compose.yml ps`):**
  - `nalanda_ai` (`nalanda-ai`, `5000/tcp`, Up 22 hours, healthy)
  - `nalanda_gateway` (`nalanda-gateway`, `8000/tcp`, Up 20 hours, Created `2026-12-18T11:14:42.676669614Z`, Started `2026-12-18T11:14:53.287910953Z`)
  - `nalanda_web` (`nalanda-web`, `127.0.0.1:3950->80/tcp`, Up 20 hours)
  - `nalanda_postgres` (`postgres:16-alpine`, `5432/tcp`, Up 3 days, healthy, Created/Started `2026-12-15T14:01:57Z`)
  - `nalanda_redis` (`redis:7-alpine`, `6379/tcp`, Up 3 days, healthy)
- **Source vs Built Image:** Production rebuilt `nalanda-gateway`, `nalanda-web`, and `nalanda-ai` from `c42b348` on `2026-12-18 11:14 UTC`; `nalanda_postgres` and `nalanda_redis` have remained running continuously since `2026-12-15 14:01 UTC`.

---

## 3. Local Development Version (Verified)

- **Git `HEAD`:** `1a3f802` (`origin/main` — *"Audit, harden, and upgrade Online Examination System..."*, with `49e3596` AI Summary upgrade underneath).
- **Uncommitted Local Workspace Changes Above `1a3f802`:**
  - `47` modified tracked files (`+1,931 / -6,562` lines via `git diff --stat origin/main`), plus newly created security, persistent-storage, and test files (`apps/web/src/components/auth/`, `services/gateway/src/config/jwt.js`, `services/gateway/src/db/securityStateStore.js`, `services/gateway/src/db/storagePaths.js`, `services/gateway/src/middleware/uploadSecurity.js`, `services/gateway/scripts/initPersistentStorage.mjs`, `services/gateway/scripts/test*.mjs`, `docs/*.md`).
  - Locally verified with `110/110` syntax checks, `npm --prefix apps/web run build`, `6/6` storage tests, `6/6` pre-handover tests, `5/5` customer blocker tests, `17/17` Phase 2 security tests, `6/6` Phase 2.1 tests, Online Exam E2E (`A1–G`), and `11/11` customer workflows.

---

## 4. Code Differences (Live VPS `c42b348` vs Local Workspace)

Verified missing from live `nalanda_gateway` (`No such file or directory` on `/app/src/config/jwt.js`, `/app/src/middleware/uploadSecurity.js`, `/app/src/db/securityStateStore.js`, `/app/src/db/storagePaths.js`):

| Module / Area | Production (`c42b348`, Verified Live) | Local Workspace (Verified Fixed) | Gap Status |
| :--- | :--- | :--- | :--- |
| **AI Summary & Online Exam Engine** | Pre-`49e3596` / Pre-`1a3f802` | `49e3596` ChatGPT-style Summary Tutor + `1a3f802` hardened Online Exam lifecycle & 200-student concurrency | **FAIL (Missing on VPS)** |
| **JWT & Auth Middleware** | Missing `jwt.js`; `c42b348` uses legacy `authMiddleware.js` (contains default secret fallback / legacy patterns) | Strict `validateSecurityConfig()`, DB status + `tokenVersion` verification, cache invalidation, no synthetic fallback | **FAIL (Missing on VPS)** |
| **Employee Password Visibility (`1bf5469`)** | Commit `1bf5469` (*Show teachers/staff login ID and registered password in Admin Employee Directory*) is **live in VPS git history!** | Phase 2 removed plaintext password leaks from APIs, enforces single-display temp password + mandatory reset | **FAIL (Critical Exposure on VPS)** |
| **Face / QR Login & Impersonation** | Pre-Phase-2 / Pre-2.1 `authRoutes.js` & `LoginPage.jsx` | `/api/auth/face-login` blocked (`403`), Face/QR tabs removed from `LoginPage.jsx`, `/direct-login` admin-gated + audited | **FAIL (Missing on VPS)** |
| **Route-Level RBAC & Summary IDOR** | Missing Phase 2 endpoint matrix & Phase 2.1 `GET /api/summary/:id` ownership fix | All 28 route files protected; Summary `GET/PUT/DELETE` enforce consistent ownership/Admin rules | **FAIL (Missing on VPS)** |
| **Upload Access Control** | Missing `uploadSecurity.js`; `/app/uploads` has no security middleware | Auth + role/ownership + exam `startDateTime`/`endDateTime` + traversal protection | **FAIL (Missing on VPS)** |
| **Attendance & Classroom Videos** | `c42b348` `studentAttendanceRoutes.js` & `videoRoutes.js` | Fake low-attendance alerts removed; random `Math.random()` face matching replaced with `503`; mock video CRUD returns `501` | **FAIL (Missing on VPS)** |
| **Report Cards & Prisma Transactions** | Pre-handover bugs (`0` marks could pass/rank #1; no `$transaction` on admission, teacher creation, bulk marks) | `PENDING` / `NOT_EVALUATED` / `PASS` / `FAIL` states + atomic `prisma.$transaction` on all 3 multi-step workflows | **FAIL (Missing on VPS)** |
| **JSON Demo Fixtures** | Live `/app/src/db/previousBalanceData.json` (`2.3K`) and `promotionData.json` (`125.7K`) still contain pre-cleanup demo files | `INITIAL_BALANCES` & synthetic fallbacks removed across `adminRoutes`, `feedbackRoutes`, `dashboardRoutes`, `reportRoutes`, `previousBalanceStore` | **FAIL (Demo files live on VPS)** |
| **Persistent Volumes & Init** | Zero volumes on `nalanda_gateway`; `/app/persistent-db` does not exist; old `Dockerfile` & `docker-compose.yml` | `initPersistentStorage.mjs`, `storagePaths.js`, `nalanda_gateway_json_db`, `nalanda_gateway_uploads` | **FAIL (Missing on VPS)** |

---

## 5. Security Differences

1. **CRITICAL — Plaintext Credential Commit `1bf5469` Live:** Live `git log` confirms `1bf5469` is deployed on production, while Phase 2/2.1 security files (`jwt.js`, `uploadSecurity.js`, `securityStateStore.js`) are **absent** (`No such file or directory`).
2. **WARNING — `.env` `JWT_SECRET` Verification Required Before Upgrade:** Live `.env` (`1.2K`) contains a `JWT_SECRET` entry (verified via key-only output). However, its value/strength was not inspected. Because local [jwt.js](file:///d:/qelvora.in/nalanda%20pu%20college/dev_inkedu-main/services/gateway/src/config/jwt.js#L35-L44) throws `[SECURITY FATAL]` if `JWT_SECRET` is `< 32` chars or equals `super_secret_jwt_key_school_crm_platform_2026` in `NODE_ENV=production`, and local [docker-compose.yml](file:///d:/qelvora.in/nalanda%20pu%20college/dev_inkedu-main/docker-compose.yml#L59) still declares that insecure default as a shell fallback, **verify `JWT_SECRET` length & entropy on VPS `.env` first and remove the insecure fallback from `docker-compose.yml`**.
3. **WARNING — Domain Alignment Check:** Audit brief referenced `school.qelvora.in` (earlier deployment used `nalanda.qelvora.in`); Nginx server block / `VITE_API_BASE_URL` routing was **NOT TESTED** in this console batch and should be confirmed during pre-deploy checklist.

---

## 6. PostgreSQL Status (Verified Live Output — `PASS` with Real Data)

- **Database:** `qelvora_school_crm` (owner `postgres`, `53` tables verified via `\dt+`).
- **Observed Live Row Counts (Verified Query):**
  - `users`: **`64`** (`48 kB`)
  - `roles`: **`5`** (`16 kB`)
  - `classes`: **`16`** (`16 kB`)
  - `students`: **`58`** (`56 kB`)
  - `teachers`: **`1`** (`16 kB`)
  - `attendance`: **`0`** (`8192 bytes`)
  - `exam_marks`: **`0`** (`8192 bytes`)
  - `online_exams`: **`0`** (`8192 bytes`)
  - `notices`: **`2`** (`8192 bytes` / `ParentNotice` `16 kB`)
- **Additional Non-Empty Tables Observed via `\dt+` Heap Size (`> 8192 bytes`):**
  - `Paper` (`288 kB`) — real generated question papers
  - `SchoolSettings` (`112 kB`) — school branding/configuration
  - `ParentNotice` (`16 kB`) and `ParentNoticeRead` (`16 kB`)
- **Schema Diff & Preservation Note (`c42b348` -> Local):**
  - `git diff c42b348 -- services/gateway/prisma/schema.prisma` shows changes ONLY in `OnlineQuestion`, `OnlineExam`, `OnlineExamAttempt`, `OnlineAttemptAnswer`, and `OnlineExamAuditLog` (`+141 / -99` lines across lines `723–978`, all belonging to `OnlineExam*` tables where live `online_exams = 0` and all table sizes are `8192 bytes`).
  - **Zero** schema changes affect populated live tables (`User`, `Student`, `Teacher`, `Class`, `Role`, `Paper`, `SchoolSettings`, `Notification`, `ParentNotice`).
  - However, deploying `1a3f802`+ `onlineExamRoutes.js` **requires** applying these new `OnlineExam*` columns/indexes (`npx prisma db push --skip-generate`, never `--accept-data-loss`) **after** completing native `pg_dump` backup.

---

## 7. MongoDB Status (Verified Live Output — `WARNING`)

- **Process Check:** `NO_MONGO_PROCESS_FOUND` (no `mongod` host process and no Mongo Docker container).
- **Gateway Log Behavior (`WARNING`):** All 100 tailed lines of `nalanda_gateway` logs consist exclusively of continuous reconnect failures:
  `Connecting to MongoDB for Expense & Document store at: mongodb://127.0.0.1:27017/qelvora_school_crm_db`
  `Primary MongoDB connection failed (connect ECONNREFUSED 127.0.0.1:27017). Expense module will retry automatically.`
- **Impact:** There are no live MongoDB Expense records on the VPS; however, the Expense module is non-functional without MongoDB, and the tight reconnect log loop masks normal API `401/403/404/500` traffic inside `docker logs --tail 100`.
  - *HTTP error status codes (401/403/404/500) during live runtime:* **NOT TESTED** because the Mongo retry loop filled the entire `--tail 100` log buffer.

---

## 8. JSON Storage Status (Verified Live Output)

Observed inside `nalanda_gateway` at `/app/src/db` (all dated `Dec 15 13:56`, total dir `228K`; `/app/persistent-db` absent):
- `aiSettingsData.json` — `6.4K`
- `feesData.json` — `1.5K`
- `previousBalanceData.json` — `2.3K` *(matches pre-cleanup seeded `INITIAL_BALANCES` size)*
- `promotionData.json` — `125.7K` *(matches pre-cleanup seeded 4,364-line demo file)*
- `securityStateData.json` / `.bak` — **Not present** (Phase 2.1 module not deployed)
- **Container Diff:** `docker diff nalanda_gateway` showed **no** `/app/src/db/*` mutations since container creation (`2026-12-18 11:14 UTC`). However, **before overwriting**, we must `docker cp nalanda_gateway:/app/src/db` and inspect exact live JSON contents (`feesData.json` receipts, `aiSettingsData.json`, etc.) rather than assuming emptiness.

---

## 9. Upload Storage Status (Verified Live Output)

Observed inside `nalanda_gateway` at `/app/uploads` (`24K`):
- Writable-layer additions (`docker diff nalanda_gateway`):
  - `C /app/uploads`
  - `A /app/uploads/expenses` (`Dec 18 11:14`, empty)
  - `A /app/uploads/study-materials` (`Dec 18 11:14`, empty)
- Baked resources observed in `find /app/uploads -maxdepth 3 -type f`:
  - `/app/uploads/resources/NCERT_Class_10_Physics_Electricity.pdf`
  - `/app/uploads/resources/NCERT_Class_10_Physics_Light_Refraction.pdf`
  - `/app/uploads/resources/CBSE_Class_10_Science_2023_Board_PYQ.pdf`
- Note: Verify `ls -laR /app/uploads` and `Student.photoUrl` / `SchoolSettings` logo paths during backup so any files outside depth 3 or stored elsewhere inside the container are captured cleanly.

---

## 10. Docker Volume Status (Verified Live Output)

- **`nalanda_postgres` Mount (`PASS`):**
  `nalanda_nalanda_postgres_data /var/lib/docker/volumes/nalanda_nalanda_postgres_data/_data -> /var/lib/postgresql/data`
- **`nalanda_gateway` Mounts (`FAIL`):**
  **Empty** — zero named volumes or bind mounts attached.
- **Volume-Naming Caution:** Running `docker compose -p nalanda -f docker-compose.yml` prefixes compose volumes with `nalanda_` (producing `nalanda_nalanda_gateway_json_db` and `nalanda_nalanda_gateway_uploads`). Ensure volume seeding targets the exact `nalanda_` prefixed volume names created by `-p nalanda`.

---

## 11. Missing Production Fixes (Confirmed via Live Container & Git Check)

Production is confirmed missing **all** of the following:
1. Commits `49e3596` (AI Summary Tutor) and `1a3f802` (Online Exam System hardening).
2. Phase 2 security fixes (`jwt.js`, `authMiddleware.js`, all 28 route RBAC protections, `/admin/direct-login` hardening, plaintext password removal / `1bf5469` remediation, `ProtectedRoute` UI).
3. Phase 2.1 fixes (Face/QR quick-login removal, Online Exam PDF `startDateTime` guard, `GET /api/summary/:id` IDOR guard, fail-closed `securityStateStore.js`).
4. Phase 3B.2 persistent storage (`PERSISTENT_DB_DIR`, `UPLOADS_DIR`, `initPersistentStorage.mjs`, named volumes).
5. Customer Blocker fixes (fake low-attendance alerts removal, `503` fail-closed face attendance, `501` unsupported video routes).
6. Pre-Handover fixes (`PENDING`/`NOT_EVALUATED` report cards, Prisma `$transaction` on admission/teacher/bulk marks, synthetic fallback cleanup).

---

## 12. Risks to the Five Days of Production Data (`64` Users, `58` Students, `16` Classes, `1` Teacher, `Paper`, `SchoolSettings`)

1. **CRITICAL — Schema Sync Requirement on `OnlineExam*` Models:** Between `c42b348` and local, `schema.prisma` adds columns/indexes to `OnlineQuestion`, `OnlineExam`, `OnlineExamAttempt`, `OnlineAttemptAnswer`, and `OnlineExamAuditLog` (`+141 / -99` lines, zero changes to `User`/`Student`/`Teacher`/`Class`/`Paper`/`SchoolSettings`). Deploying updated `onlineExamRoutes.js` without syncing those columns will fail Online Exam queries, whereas running `--accept-data-loss` blindly is unsafe — always back up via `pg_dump` first, run `npx prisma db push --skip-generate` (without `--accept-data-loss`), and abort if any destructive warning appears.
2. **HIGH — Gateway Startup Crash if `JWT_SECRET` in `.env` Is Weak/Default:** `validateSecurityConfig()` will fail-fast in `NODE_ENV=production` if the existing `.env` `JWT_SECRET` is `< 32` chars or `super_secret_jwt_key_school_crm_platform_2026`.
3. **HIGH — Container JSON & Upload Shadowing:** Attaching named volumes (`nalanda_gateway_json_db:/app/persistent-db` and `nalanda_gateway_uploads:/app/uploads`) without first backing up and pre-populating them hides existing `/app/uploads/*` files and resets container state.
4. **MEDIUM — Live Demo JSON Files (`previousBalanceData.json` `2.3K`, `promotionData.json` `125.7K`):** Ensure we back up live `/app/src/db` first, verify if any real fees (`feesData.json`) or custom AI settings (`aiSettingsData.json`) were saved, and avoid accidentally carrying forward old Oct-2026 demo promotion/balance entries while preserving real school settings.
5. **LOW/MEDIUM — MongoDB Retry Loop Noise:** Without MongoDB (or disabling/configuring Mongo cleanly), gateway logs will remain flooded by `ECONNREFUSED 127.0.0.1:27017` retries.

---

## 13. Required Backups Before Deployment

Execute **in exact order** on the VPS before pulling or rebuilding anything:

1. **Native PostgreSQL Binary Dump (no `-t` TTY flag):**
   ```bash
   mkdir -p /root/nalanda_backups/pre_deploy_$(date +%F_%H%M)
   docker exec nalanda_postgres sh -c 'pg_dump -U "$POSTGRES_USER" -F c -Z 6 -d "$POSTGRES_DB"' > /root/nalanda_backups/pre_deploy_pg.dump
   ```
   Verify dump TOC immediately:
   ```bash
   docker exec -i nalanda_postgres pg_restore -l < /root/nalanda_backups/pre_deploy_pg.dump | head -n 40
   ```
2. **Extract Live Gateway `/app/src/db` and `/app/uploads`:**
   ```bash
   docker cp nalanda_gateway:/app/src/db /root/nalanda_backups/live_src_db/
   docker cp nalanda_gateway:/app/uploads /root/nalanda_backups/live_uploads/
   ```
3. **Back Up `.env` and `docker-compose.yml` + Record Checksums:**
   ```bash
   cp /opt/nalanda-erp/.env /opt/nalanda-erp/docker-compose.yml /root/nalanda_backups/
   sha256sum /root/nalanda_backups/pre_deploy_pg.dump /root/nalanda_backups/live_src_db/*.json* > /root/nalanda_backups/SHA256SUMS.txt
   ```

---

## 14. Safe Deployment Sequence (For Approval After Backups)

1. **Verify Pre-Deployment Blockers Locally First:**
   - Remove the insecure fallback `:-super_secret_jwt_key_school_crm_platform_2026` from local `docker-compose.yml` (`JWT_SECRET=${JWT_SECRET:?...}`).
   - Verify on VPS (without printing the value) that `.env`'s `JWT_SECRET` length is `>= 32` and not the default secret (rotate if needed before starting new `gateway`).
2. **Run Section 13 Backups on VPS & Inspect Backed-Up JSONs (`feesData.json`, `aiSettingsData.json`):** Confirm zero real fee receipts are overwritten and remove old Oct-2026 demo entries in `previousBalanceData.json` / `promotionData.json`.
3. **Push Tested Local Code cleanly to Git (`origin/main`)** only after user approval.
4. **Pull & Pre-Seed Docker Named Volumes Before Container Start:**
   - Create `nalanda_nalanda_gateway_json_db` and `nalanda_nalanda_gateway_uploads`, seed verified JSON stores + backed-up uploads into them so persistent storage boots populated rather than empty.
5. **Rebuild & Start Only `gateway` and `web` (`postgres` and `redis` stay untouched on `nalanda_nalanda_postgres_data`)**:
   - Run `npx prisma db push --skip-generate` inside `gateway` (strictly **without** `--accept-data-loss`) to apply only the new `OnlineExam*` fields/indexes added after `c42b348`.
   - Check `nalanda_gateway` logs for clean `[StorageReady]` and **no** `[SECURITY FATAL]` crash.
   - Verify `Student` (`58`), `User` (`64`), `Class` (`16`), `Teacher` (`1`), `Paper`, `SchoolSettings`, and uploads remain intact.
   - Test live login (verifying forced temp-password or existing password login works cleanly), report card `PENDING` status (since `exam_marks=0`), and file downloads.

---

## 15. Final Production Deployment Recommendation

- **Current Verdict:** **DO NOT DEPLOY YET — LIVE VPS AUDIT COMPLETE (`FAIL` on live security & volume persistence; `PASS` on live PostgreSQL data presence)**.
- **Why:** Production genuinely contains **58 real students, 64 users, 1 teacher, 16 classes, generated question papers, and school settings**, while running outdated commit `c42b348` without Phase 2/2.1 security fixes, Phase 3B.2 volumes, or Pre-Handover fixes.
- **Immediate Next Step Before Deployment:**
  1. *(Already verified locally: `schema.prisma` changes since `c42b348` touch only empty `OnlineExam*` models — zero changes to populated tables.)* Remove the insecure `JWT_SECRET` default fallback in `docker-compose.yml`.
  2. Check offline on VPS whether `.env` `JWT_SECRET` meets length `>= 32` and differs from the repo default (without printing it).
  3. Execute Section 13 native backups (`pg_dump` + `docker cp`) and review backed-up `/app/src/db/*.json` before authorizing deployment.
