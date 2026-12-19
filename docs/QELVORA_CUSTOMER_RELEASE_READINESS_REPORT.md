# QELVORA SCHOOL ERP — CUSTOMER RELEASE READINESS AUDIT
## Phase 3B.2 Code-Level Final Verification & Release Assessment

- **Project:** QELVORA School ERP (Existing Single-School Architecture)
- **Workspace:** `d:\qelvora.in\nalanda pu college\dev_inkedu-main`
- **Audit Scope:** Phase 3B.2 Code & Static Docker Verification + Application Security/E2E Regression + Database Integrity + Customer-Critical Module Audit
- **Environment Constraints:** Local Windows workstation (`DOCKER_CLI_AVAILABLE=false`, WSL2 not installed, `PyYAML` not installed). No software installed; zero changes to source code, database schema, or production VPS (`nalanda.qelvora.in`).
- **Status Legend:**
  - `PASS` — Verified successfully with live command/test or direct code proof.
  - `FAIL` — A real failure or defect was reproduced in code/data.
  - `NOT TESTED` — Could not be verified with available tools on this machine.
  - `WARNING` — Risk, limitation, demo fallback, or missing operational guard requiring attention.

---

## 1. Executive Summary

| Audit Domain | Overall Status | Key Summary |
|---|---|---|
| **Phase 3B.2 Persistent Storage Code** | **PASS** | Centralized `storagePaths.js` + `initPersistentStorage.mjs` cleanly separate `/app/persistent-db` and `/app/uploads` from `/app/src/db/` code; zero leftover old-path writes across all `5` JSON stores and `5` upload routes; `6/6` automated tests passed. |
| **Docker Configuration (Static vs Runtime)** | **WARNING** (Static `PASS` / Runtime `NOT TESTED`) | Static indentation/structure/volume/mount review of `docker-compose.yml`, `Dockerfile` (x3), and `.dockerignore` passed. Actual `docker compose config`, container build, volume creation, and container recreation are **NOT TESTED** locally (`docker` & WSL2 absent). |
| **Application Security & E2E Tests** | **PASS** | Backend syntax (`SYNTAX_FAILURES=0`), Vite frontend build (`21.23s` / `18.08s`), Phase 3B.2 (`6/6`), Phase 2 Security (`17/17`), Phase 2.1 Verification (`6/6`), and Online Exam E2E (`Tests A–G`, up to `200` concurrent students, `0%` errors) all **PASS**. |
| **Database & Backup Integrity** | **PASS** (with seeded-JSON `WARNING`) | Local PostgreSQL counts (`users:1, roles:5, classes:13, students:0, teachers:0`), `6` JSON files, `4` upload PDFs, and `21` Phase 3B.1 backup files remain byte-for-byte intact. However, tracked `previousBalanceData.json` (`3` sample students), `promotionData.json` (`8` sample alumni), and `TeacherFeedback` (`8` auto-seeded rows) still contain pre-populated demo entries. |
| **Customer-Critical Functional Audit** | **WARNING** (2 `FAIL` / 6 `WARNING` defects identified) | Core Auth, RBAC, Student/Teacher CRUD, Bulk Upload, Homework, Notices, Examination Marks/Report Cards, Fees, Promotions, Timetable, and Online Exams are implemented and wired. **Confirmed functional defects** include fabricated low-attendance alerts (`studentAttendanceRoutes.js:1698`), randomized student face recognition (`studentAttendanceRoutes.js:1158`), in-memory/mock `videoRoutes.js`, fake DB-empty report fallback (`reportRoutes.js:231`), non-transactional student/marks/attendance multi-step writes, and unverified VPS container extraction before Docker upgrade. |

**Bottom-Line Handover Verdict:** **CONDITIONAL HOLD / RISK-MANAGED RELEASE ONLY.** Security hardening, Phase 3B.2 persistent storage code, and Online Examination are verified `PASS`, **but** deploying directly to a live customer carries high risk unless (a) live VPS container data is extracted before updating Docker volumes, (b) demo/fabricated endpoints (`studentAttendanceRoutes.js` mock low-attendance + random face match, `previousBalanceData.json` / `promotionData.json` demo entries, `videoRoutes.js`) are communicated or disabled/fixed in Phase 3B.3, and (c) Docker runtime mounts are verified on the Docker host during maintenance.

---

## 2. Phase 3B.2 Code Verification

| Component / File | Status | Verification Evidence |
|---|---|---|
| `services/gateway/src/db/storagePaths.js` | **PASS** | `getPersistentDbDir()` honors `PERSISTENT_DB_DIR` / `JSON_STORE_DIR` (falling back to `__dirname` locally); `getUploadsRootDir()` honors `UPLOADS_DIR` (falling back to `services/gateway/uploads`); `ensurePersistentStorage()` uses `fs.copyFileSync(..., COPYFILE_EXCL)` so existing files are never overwritten, and seeds `.bak` only on initial primary bootstrap (`!hadSecPrimaryBefore`). |
| `services/gateway/scripts/initPersistentStorage.mjs` | **PASS** | Creates all `8` required upload subdirs (`expenses`, `online_exams`, `resources`, `study-materials`, `employee_docs`, `summary_tmp`, `logos`, `avatars`), seeds missing baseline JSON non-destructively, and runs `fs.accessSync(..., R_OK | W_OK)`. |
| `feesStore.js`, `previousBalanceStore.js`, `promotionStore.js`, `aiSettingsStore.js` | **PASS** (path) / **WARNING** (non-atomic write) | All 4 resolve `DATA_FILE` exclusively via `resolveJsonStoreFile(...)`. Zero hardcoded `path.join(__dirname, '*.json')` paths remain. *Warning:* `feesStore.js`, `previousBalanceStore.js`, and `promotionStore.js` still use debounced (`50ms`) `fs.promises.writeFile` rather than atomic write-and-rename. |
| `services/gateway/src/db/securityStateStore.js` | **PASS** | Uses `resolveJsonStoreFile('securityStateData.json')`, atomic same-directory temp+`renameSync` (`EXDEV`-safe across volumes), dual `.bak` mirror, and SHA-256 checksum validation. |
| Code-wide disk write scan (`Select-String`) | **PASS** | Confirmed zero gateway routes or stores write JSON data or uploads to old or temporary paths outside `getPersistentDbDir()` / `getUploadsRootDir()`. |

---

## 3. Storage and Upload Verification

| Check | Status | Details & Evidence |
|---|---|---|
| Upload route directory consistency (`server.js`, `expenseRoutes.js`, `onlineExamRoutes.js`, `paperRoutes.js`, `studyMaterialRoutes.js`, `summaryRoutes.js`) | **PASS** | `server.js` serves `/uploads` from `getUploadsRootDir()` gated by `protectPrivateUploads`. All 5 route modules use `resolveUploadSubdir(...)` (`expenses`, `online_exams`, `resources`, `study-materials`, `summary_tmp`). `studyMaterialRoutes.js` no longer relies on `process.cwd()`. |
| Initial bootstrap & anti-overwrite (`testPhase3B2PersistentStorage.mjs`) | **PASS** | Copied `6` JSON files and `4` upload files into isolated temp dirs with exact matching SHA-256 hashes; second re-init after runtime edits copied `0` files and preserved modified hashes. |
| Subprocess JSON & security state persistence | **PASS** | Verified `aiSettingsStore` usage counter increment and `securityStateStore` (`tv=2`, `mustChange=true`) survived across fresh Node subprocess invocations. |
| Live upload/download & Gateway restart survival | **PASS** | Uploaded temporary PDF via `POST /api/online-exam/upload-paper` (`200`), downloaded byte-for-byte (`200`), revoked JWT via `POST /api/auth/logout` (`200`), stopped & restarted Gateway on port `8039`: old token stayed `401`, uploaded PDF remained `200` (exact bytes), baseline NCERT PDF returned `200`. |
| Docker named-volume read/write & container rebuild | **NOT TESTED** | Local Docker CLI / WSL2 unavailable; volume behavior inside Linux containers not executed locally. |

---

## 4. Docker Static Configuration Audit

Static structural inspection across `docker-compose.yml` (`101` lines, `0` tab/indentation errors), `services/gateway/Dockerfile` (`15` lines), `apps/web/Dockerfile` (`19` lines), `services/ai/Dockerfile` (`18` lines), and `services/gateway/.dockerignore` (`5` lines):

| Audit Item | Status | Observed Details |
|---|---|---|
| Structural syntax & key hierarchy (`docker-compose.yml`) | **PASS** | `0` tab characters, uniform 2-space indentation; services declared: `postgres`, `redis`, `ai`, `gateway`, `web`; top-level `volumes`: `nalanda_postgres_data`, `nalanda_redis_data`, `nalanda_gateway_json_db`, `nalanda_gateway_uploads`. |
| Compose schema validation (`docker compose config`) & YAML library parse | **NOT TESTED** | No `docker` CLI, `docker-compose`, `podman`, or Node/Python YAML library (`js-yaml`/`PyYAML`) installed locally. |
| Gateway volume mounts & env alignment | **PASS** | `PERSISTENT_DB_DIR=${PERSISTENT_DB_DIR:-/app/persistent-db}` matches `nalanda_gateway_json_db:/app/persistent-db`; `UPLOADS_DIR=${UPLOADS_DIR:-/app/uploads}` matches `nalanda_gateway_uploads:/app/uploads`. |
| PostgreSQL & Redis volume preservation | **PASS** | `nalanda_postgres_data:/var/lib/postgresql/data` and `nalanda_redis_data:/data` remain unchanged. |
| `services/gateway/Dockerfile` & `.dockerignore` | **PASS** | Creates `/app/persistent-db` & `/app/uploads` during image build, runs `CMD ["sh", "-c", "node scripts/initPersistentStorage.mjs && exec node server.js"]` (non-destructive pre-boot + PID 1 `exec`), `.dockerignore` excludes `.postgres-school-data/`, `node_modules/`, `*.log`, `tmp/` while keeping tracked seed PDFs/JSON. |
| Container startup DB sync (`server.js:218-239`) | **WARNING** | In Docker (`DATABASE_URL` points to `@postgres:5432`, not `localhost`), `initRemoteDbIfNeeded()` executes `npx prisma db push --skip-generate --accept-data-loss` on every container start. Needs removal/hardening in Phase 3B.6. |
| Docker container build, `--force-recreate`, permissions (`id`/`ls -ld`), & volume persistence | **NOT TESTED** | Blocked locally (`DOCKER_CLI_AVAILABLE=false`, `wsl --status` reports WSL not installed). |

---

## 5. Security Regression Results

All automated syntax, build, security, and verification suites executed freshly in this audit session:

| Suite / Check | Status | Result Details |
|---|---|---|
| Backend syntax check (`node --check` on `server.js`, `src/`, `scripts/`) | **PASS** | `SYNTAX_FAILURES=0`. |
| Frontend production build (`npm --prefix apps/web run build`) | **PASS** | `dist/` built cleanly (`1690` modules, `18.08s` in run 2). |
| `node scripts/testPhase3B2PersistentStorage.mjs` | **PASS** | `6/6` passed (`Bootstrap`, `AntiOverwrite`, `JsonSubprocess`, `GatewayLive`, `GatewayRestart`, `WorkspaceIntegrity`). |
| `node scripts/testPhase2Security.mjs` | **PASS** | `17/17` passed (JWT config validation, 6-role logins, disabled user blocks, 23 unauth `401` checks, `face-login` `403`, student/teacher/parent/accountant RBAC & IDOR isolation, forged/ghost JWT `401`, permission cache invalidation, upload ext/auth & traversal checks, impersonation audit, password reset & no plaintext exposure, 14 role workflows). |
| `node scripts/testPhase2_1Verification.mjs` | **PASS** | `6/6` passed (role logins, Face/QR login UI/API disabled `403`, exam PDF `startDateTime`/`endDateTime`/class/eligibility rules, `/api/summary/:id` IDOR enforcement, revocation persistence, corrupt/missing/stale security-state recovery). |
| `node scripts/testOnlineExamE2E.mjs` | **PASS** | `Tests A1, A2, B, C, D, E, F, G` all passed (`E2E_EXIT=0`), including `10/50/100/200` simultaneous student load test (`100%` submission success, `0%` errors). |

---

## 6. Database Integrity Results

| Store / Asset | Status | Observed Counts & Integrity |
|---|---|---|
| **Local PostgreSQL (`qelvora_school_crm` on `127.0.0.1:5436`)** | **PASS** | Unchanged after all test runs: `users: 1`, `roles: 5`, `classes: 13`, `students: 0`, `teachers: 0`, `schoolSettings: 1`, `attendanceRuleSettings: 1`, `teacherFeedback: 8`, `auditLogs: 0`, `onlineExams: 0`, `parentNotices: 0`. Zero Prisma migrations or `db push` executed. |
| **Workspace JSON Stores (`services/gateway/src/db/*.json*`)** | **PASS** | All `6` files retain exact Phase 3B.1 SHA-256 hashes (`aiSettingsData.json` `6546 B`, `feesData.json` `1549 B`, `previousBalanceData.json` `2330 B`, `promotionData.json` `133115 B`, `securityStateData.json` `1007 B`, `securityStateData.json.bak` `1007 B`). |
| **Workspace Uploads (`services/gateway/uploads/`)** | **PASS** | All `4` files retain exact Phase 3B.1 SHA-256 hashes (`online_exams/...physics.pdf`, `resources/CBSE_Class_10_Science_2023_Board_PYQ.pdf`, `NCERT_Class_10_Physics_Electricity.pdf`, `NCERT_Class_10_Physics_Light_Refraction.pdf`). |
| **Phase 3B.1 Local Backup Artifacts** | **PASS** | All `21` files verified intact under `phase3b1_local_verified_2026-12-19T10-03-10` (e.g., `postgres\qelvora_school_crm.dump` = `142492 B`, SHA-256 `CAA100ACEBCBDC2906AC0E9CE51CAC594DDAE72FB80C7F7086024BC3DAD96090`). |
| **Shipped Pre-Seeded Demo Content inside JSON / Feedback** | **WARNING** | `previousBalanceData.json` contains `3` sample balances (`Rahul Verma: 8000`, `Ananya Sharma: 6800`, `Vikram Singh: 0`); `promotionData.json` contains `8` demo alumni (`Rahul Student`, `Aarav Sharma`, etc.) & `12` audit logs; `TeacherFeedback` contains `8` auto-seeded evaluations (`Dr. Rajesh Sharma`, etc.). |

---

## 7. Core Module Audit Results

| Module | Status | Assessment & Evidence |
|---|---|---|
| **Admin Login & Role Permissions** | **PASS** (with `WARNING`) | Verified via `testPhase2Security.mjs` (`17/17`). Auth fail-closed; RBAC enforced on backend & frontend. *Warning:* `adminRoutes.js:121-145` auto-seeds `8` `DEMO_ROLES` if `prisma.role` is empty and falls back to `DEMO_ROLES` on DB error. |
| **Student & Teacher Management / Admission** | **WARNING** | Validation, unique admission/roll check, bulk Excel template/upload (`studentRoutes.js:493, 712`), and user auto-provisioning exist. *Warning:* `POST /api/students` (`studentRoutes.js:1459-1510`) creates `Student` and `User` without `$transaction`, risking orphan `Student` without login if user creation fails. |
| **Attendance (Staff & Student)** | **FAIL** (Mock/Random Bugs) | Staff attendance & manual student attendance work, **but** `POST /api/student-attendance/face-recognize` (`studentAttendanceRoutes.js:1152-1161`) ignores facial features and picks a random enrolled student (`Math.floor(Math.random() * enrolledList.length)`), and `GET /api/student-attendance/reports/low-attendance` (`1698-1717`) fabricates fake `27/40 (67.5%)` alert items for up to `3` real students whenever `lowList.length === 0`. |
| **Fees & Receipts + Previous Balance** | **WARNING** | Endpoints (`feesRoutes.js`), receipts, late-fine calculation, and Excel/PDF workflows are implemented. *Warning:* Backed by `feesData.json` & `previousBalanceData.json` with debounced non-atomic `writeFile` (`50ms`), and `previousBalanceData.json` ships `3` pre-seeded demo student balances. |
| **Examinations & Marks** | **PASS** (with `WARNING`) | Schedules, allocations, `/marks/bulk` validation (`0..maxMarks`), grade calculation, lock/publish toggles, audit logs, and 5 report card templates exist (`examinationRoutes.js`). *Warning:* Bulk marks upserts run without a wrapping `$transaction`; `GET /api/examination/analytics` & bulk entry lack pagination on large datasets. |
| **Online Examination** | **PASS** | Full workflow (question bank, upload verification, approval, lobby, auto-save, revision guard, auto-submit, objective+subjective grading, report card, analytics) verified live via `testOnlineExamE2E.mjs` (`Tests A–G`, up to `200` concurrent users). |
| **Homework & Assignments** | **WARNING** | Role filtering & submissions work (`homeworkRoutes.js:23-112`). *Warning:* If a Student/Parent user has no matching `Student` row (`stu === null`), lines `58-63` skip setting `where.standard` / `where.section`, returning homework across all classes. |
| **Notices & Parent Notifications** | **PASS** | `noticeRoutes.js` mirrors broadcasts (`ALL`/`STUDENT`/`PARENT`) into `ParentNotice`, and `parentNoticeRoutes.js:330-450` scopes `/my` and `/acknowledge` strictly to `resolveStudentForUser(req.user)`. |
| **Timetable** | **PASS** | Protected CRUD & bulk save (`timetableRoutes.js:9-481`). |
| **Reports & Dashboards** | **WARNING** | Real queries cached for 15s (`dashboardRoutes.js`). *Warning:* `GET /api/reports/daily` (`reportRoutes.js:231-233`) returns `getSimulatedDailyReport` (`isSimulated: true`) when `classes.length === 0 && students.length === 0`, and `dashboardRoutes.js:251, 421` returns synthetic `Dr. Rajesh Sharma` fallback on DB errors. |
| **Student Promotion** | **WARNING** | Workflow implemented via `promotionStore.js`, but stores data in JSON with non-atomic debounced writes and ships `8` demo alumni in `promotionData.json`. |
| **Expenses (`expenseRoutes.js`)** | **WARNING** | Auth & receipt uploads (`/uploads/expenses`) secured; however, depends on MongoDB (`MONGODB_URL`/`MONGO_URL`), which is not declared in `docker-compose.yml` (verified empty/local on workstation). |
| **Recorded Classroom Videos (`videoRoutes.js`)** | **FAIL** | Pure in-memory `DEMO_VIDEOS` array with hardcoded `w3schools.com/html/mov_bbb.mp4` (`videoRoutes.js:6-64`); uploads do not persist across restarts and ignore `ClassroomVideo` in PostgreSQL. |
| **File Uploads & Downloads** | **PASS** | `protectPrivateUploads` (`uploadSecurity.js`) enforces auth, RBAC, exam eligibility/window, and traversal checks; Phase 2/2.1/3B.2 suites verified `200`/`401`/`403`/`404` behavior. |

---

## 8. Critical Customer-Blocking Issues

1. **[FAIL — Fabricated Low-Attendance Alerts]** `services/gateway/src/routes/studentAttendanceRoutes.js:1698-1717` (`GET /api/student-attendance/reports/low-attendance`):
   - **Impact:** When real students exist and none have low attendance (`lowList.length === 0`), the API invents fake `27/40 (67.5%)` low-attendance alerts on the first `3` real students (`parent@example.com` fallback), potentially triggering false parent alarms or wrong administrative reports.
2. **[FAIL — Randomized Student Face Recognition]** `services/gateway/src/routes/studentAttendanceRoutes.js:1114-1163` (`POST /api/student-attendance/face-recognize`):
   - **Impact:** Gate scanner mode ignores facial features in `currentImage` and randomly selects an enrolled student (`Math.floor(Math.random() * enrolledList.length)`), marking attendance for the wrong student. (Note: staff attendance uses the Python AI service instead.)
3. **[WARNING — Pre-Upgrade VPS Container Data Risk]** Production `nalanda_gateway` currently holds live JSON & uploads in its unmounted container layer; running `docker compose up -d --build gateway` without extracting `/app/src/db/*.json*` and `/app/uploads/.` first (per `QELVORA_PHASE_3B_2_PERSISTENT_STORAGE_REPORT.md` Section 10) will lose those live container files.
4. **[WARNING — Pre-Seeded Demo Balances & Alumni in Tracked JSON]** `services/gateway/src/db/previousBalanceData.json` (`3` students, INR `14,800` outstanding) and `services/gateway/src/db/promotionData.json` (`8` alumni, `12` logs) ship demo entries in repo JSON files, and `feedbackRoutes.js:52-61` seeds `8` fake evaluations into PostgreSQL whenever `count < 5`.

---

## 9. Non-Critical Issues

1. **[FAIL — In-Memory Classroom Videos]** `services/gateway/src/routes/videoRoutes.js:6-64` (`GET/POST/DELETE /api/videos`) mutates `DEMO_VIDEOS` in RAM using a stock sample `.mp4` URL and does not persist to Prisma `ClassroomVideo`.
2. **[WARNING — Simulated Report & Dashboard DB-Error Fallbacks]** `reportRoutes.js:231-233` (`GET /api/reports/daily`) returns `isSimulated: true` fake class/teacher data if `classes === 0 && students === 0`; `dashboardRoutes.js:251, 421` returns synthetic `Dr. Rajesh Sharma` payload on DB query exceptions instead of surfacing a clean error.
3. **[WARNING — Missing `$transaction` Wrappers Outside Online Exams]** `studentRoutes.js` (admission `Student` + `User` creation), `examinationRoutes.js` (`/marks/bulk`), and `adminRoutes.js` (staff creation) perform multi-step writes without Prisma `$transaction`.
4. **[WARNING — Non-Atomic JSON Writes in Financial/Promotion Stores]** `feesStore.js`, `previousBalanceStore.js`, and `promotionStore.js` use debounced `fs.promises.writeFile` instead of atomic temp+`rename` writes.
5. **[WARNING — Homework Null-Student Guard]** `homeworkRoutes.js:58-63` omits class/section filters if a student/parent login lacks a linked `Student` row.
6. **[WARNING — Auto `prisma db push --accept-data-loss` on Container Boot]** `services/gateway/server.js:227` runs `--accept-data-loss` on startup when `DATABASE_URL` is non-localhost.
7. **[WARNING — `MongoDB` Expense Dependency Not Bundled in Compose]** `docker-compose.yml` does not run a MongoDB container; Expense persistence relies on external/host `MONGODB_URL`.
8. **[NOT TESTED — Local Docker Runtime]** Docker Desktop / WSL2 is absent on this Windows machine; Docker volume creation and container recreation remain unverified locally.

---

## 10. Final Customer Release Recommendation

- **If handover is strictly for an initial Pilot / Controlled Launch (no biometric student face gate, no classroom video module, and admin clears/replaces `previousBalanceData` before assigning balances):**
  1. **Approve with Explicit Conditions** OR **apply a targeted 15-minute pre-release patch before push** (fixing `studentAttendanceRoutes.js` fake low-attendance loop & random face match, clearing `previousBalanceData.json` / `promotionData.json` demo entries, and hiding/warning on `videoRoutes.js`) — **only with your approval**, since Phase 3B.3 is paused.
  2. **Never deploy blindly to VPS:** Extract `/app/src/db/*.json*`, `/app/uploads/.`, PostgreSQL (`pg_dump` without `-t`), and MongoDB from the running VPS **before** applying `docker-compose.yml` volume mounts, and verify `nalanda_gateway_json_db` + `nalanda_gateway_uploads` immediately after container recreation on the VPS.
- **If customer expects Student Face Attendance Gate, Classroom Videos, Attendance Shortage Alerts, and zero demo records on Day 1:**
  - **DO NOT hand over as "fully production-ready" today.** Complete Phase 3B.2 Docker runtime verification + Phase 3B.3 (remove fake fallbacks & mock attendance/reports) first.
