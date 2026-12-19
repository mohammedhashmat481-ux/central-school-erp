# QELVORA SCHOOL ERP — FINAL READ-ONLY CUSTOMER WORKFLOW AUDIT

- **Project:** QELVORA School ERP (Existing Single-School Architecture)
- **Workspace:** `d:\qelvora.in\nalanda pu college\dev_inkedu-main`
- **Audit Mode:** Strictly Read-Only against existing code, schema, school data, and production VPS (all live E2E workflow probes ran against an isolated Gateway instance with temporary `PERSISTENT_DB_DIR` + temporary `UPLOADS_DIR`, and all synthetic test records were cleaned up afterward).

---

## 1. Executive Summary (`11/11` Customer Workflows Executed End-to-End)

Every one of the **11** core administrator/school workflows was executed live against real API endpoints using synthetic records (`11/11 PASSED`), **and** code-level risks/edge cases inside each workflow were inspected and documented below without altering application code:

| # | Customer Workflow | Live Probe Result | Readiness Status | Key Caveats / Non-Blocker Findings |
|---|---|---|---|---|
| 1 | **Admin Login & Permissions** | **PASS** (`login=200, me=200, roles=5, createRole=200, delRole=200`) | **PASS (with Warning)** | `adminRoutes.js:121-145` auto-seeds 8 `DEMO_ROLES` if `prisma.role` is empty and falls back to `DEMO_ROLES` on DB read failure. |
| 2 | **Student Admission & Editing** | **PASS** (`create=201, userLinked=true, edit=200, tplBytes=32565`) | **PASS (with Warning)** | Creates `Student`, auto-provisions `User` with `mustChangePassword=true`, supports edit & bulk `.xlsx` template download. *Warnings:* `POST /api/students` (`studentRoutes.js:1459-1510`) creates `Student` and `User` without Prisma `$transaction`; `buildStudentLoginEmail` falls back to `@gmail.com` local-style address if email is omitted. |
| 3 | **Teacher Management** | **PASS** (`create=201, listed=true, reset=200`) | **PASS (with Warning)** | Creates `Teacher` + `User` without plaintext password exposure; admin one-time temp password reset works (`mustChangePassword` enforced). *Warning:* `POST /api/faculty/teacher` (`adminRoutes.js:1256-1290`) runs `user.create` and `teacher.create` outside `$transaction`. |
| 4 | **Student Attendance & Reports** | **PASS** (`roster=200, save=200, daily=200, lowCount=0`) | **PASS (Manual/QR) / DISABLED (Face Gate)** | Roster, manual attendance, daily/monthly reports, and genuine low-attendance alerts work with real DB records. Student face recognition (`POST /api/student-attendance/face-recognize`) intentionally remains disabled (`503`). |
| 5 | **Fees Collection & Receipt Generation** | **PASS** (`head=200, struct=200, collect=200, receipt=FEE/2026-27/00001`) | **PASS (with Warning)** | Fee heads, structures, student fee details, collection, and receipt generation work end-to-end. *Warning:* Stored in `feesData.json` via debounced `50ms` non-atomic `fs.promises.writeFile`, and `previousBalanceData.json` ships `3` pre-seeded demo balances (`Rahul Verma`, `Ananya Sharma`, `Vikram Singh`). |
| 6 | **Exams, Marks & Report Cards** | **PASS** (`type=200, name=200, marks=200, obtained=84, tpl=200`) | **PASS (with Warning)** | Exam types/names, `/marks/bulk`, `/report-cards` percentage/grade/rank, and 5 templates work cleanly. *Warnings:* `/marks/bulk` runs without `$transaction`; in `examinationRoutes.js:1183-1227`, a student with `0` entered marks evaluates `allPassed = true` -> `'PASS'` default. |
| 7 | **Online Examinations** | **PASS** (`examsEndpoint=200` + full `A1–G` E2E) | **PASS** | Full lifecycle (question bank, PDF/DOCX paper verification, approval, lobby, stale-revision guard, auto-submit, grading, report card, analytics, and `200`-student load test) verified `PASS`. |
| 8 | **Timetable & Homework** | **PASS** (`tt=201, hwCreate=201, stuSeesHw=true, submit=200`) | **PASS (with Warning)** | Timetable creation (with faculty clash check) & listing, plus homework assign -> auto-notification -> student view -> submit (after mandatory password change on new account) all work. *Warning:* `homeworkRoutes.js:58-63` lacks a fallback block if a student/parent login has `stu === null` (would skip class/section `where` filters). |
| 9 | **Notices & Parent Notifications** | **PASS** (`postNotice=201, parentPortalMatch=true, ack=200`) | **PASS** | Admin broadcast creates `Notification`, mirrors to `ParentNotice`, filters to matching student/parent in `/api/parent-notices/my`, and records read acknowledgment in `/acknowledge`. |
| 10 | **Student Promotion** | **PASS** (`settings=200, preview=200, execute=200, dest=1st`) | **PASS (with Warning)** | Preview and execution update student class cleanly in PostgreSQL and record enrollment history. *Warning:* Stored in `promotionData.json` via non-atomic `50ms` `fs.promises.writeFile`, and repo `promotionData.json` contains `8` demo alumni & `12` sample audit logs. |
| 11 | **File Uploads & Downloads** | **PASS** (`upload=200, authDl=200, unauthDl=401`) | **PASS (App) / NOT TESTED (Docker)** | Authenticated upload & byte-exact private download (`200`) and unauthenticated blocking (`401`) verified in isolated local `UPLOADS_DIR`. Linux Docker named-volume mounts still await verification on a Docker-enabled host. |

---

## 2. Detailed Notes on Remaining Code-Level Warnings (Non-Blocking for Supervised Demo, Fix in Phase 3B.3+)

1. **Missing `$transaction` Wrappers:** Multi-step writes in `POST /api/students` (`Student` + `User`), `POST /api/faculty/teacher` (`User` + `Teacher`), and `POST /api/examination/marks/bulk` should be wrapped in `prisma.$transaction(...)` in Phase 3B.4 so partial failures roll back cleanly.
2. **Pre-Seeded Demo Files & Fallbacks Still Present (Track for Phase 3B.3):**
   - `services/gateway/src/db/previousBalanceData.json` (`3` sample records: `Rahul Verma`, `Ananya Sharma`, `Vikram Singh`).
   - `services/gateway/src/db/promotionData.json` (`8` sample alumni & `12` audit logs).
   - `services/gateway/src/routes/feedbackRoutes.js:52-61` (`ensureSeedData` inserts `8` sample evaluations if `count < 5`).
   - `services/gateway/src/routes/reportRoutes.js:231-233` (`getSimulatedDailyReport` when DB has `0` classes and `0` students).
   - `services/gateway/src/routes/dashboardRoutes.js:251, 421` (fallback demo JSON on DB exceptions).
3. **Intentionally Disabled Modules (Must Remain Disabled):**
   - Student gate face recognition (`POST /api/student-attendance/face-recognize` -> `503 BIOMETRIC_VERIFICATION_UNAVAILABLE`).
   - Classroom video create/update/delete/stream (`POST/PUT/PATCH/DELETE /api/videos`, `GET /api/videos/stream/*` -> `501`).
4. **Report Card Zero-Marks Edge Case:** In `examinationRoutes.js:1183, 1227`, when `stuMarks.length === 0`, `allPassed` remains `true`, showing `PASS` with `0%`. Should render `PENDING` / `N/A` in Phase 3B.3.
5. **Startup Schema Push & Docker Runtime:** `server.js:227` still runs `npx prisma db push --skip-generate --accept-data-loss` on non-localhost boot; local Docker runtime remains `NOT TESTED` (`DOCKER_CLI_AVAILABLE=false`), and live VPS `/app/src/db/*.json*` + `/app/uploads/.` extraction must run before deploying updated `docker-compose.yml` volumes.

---

## 3. Integrity Verification (Post-Audit)

- **Local PostgreSQL (`qelvora_school_crm`):** `users: 1`, `roles: 5`, `classes: 13`, `students: 0`, `teachers: 0`, `studentAttendance: 0`, `notification: 0`, `auditLogs: 0`.
- **Workspace JSON Stores (`6` files) & Uploads (`4` PDFs):** Exact SHA-256 hashes unchanged vs Phase 3B.1 baseline.
- **Files Modified in Codebase During This Audit:** **None (`0` workspace files modified)**.
