# QELVORA School ERP — MongoDB to PostgreSQL Migration Verification

**Date:** 2026-12-19
**Audit Mode:** Strictly Read-Only (zero code edits, zero DB writes, zero migrations, zero restarts/deployments)
**Workspace:** `d:\qelvora.in\nalanda pu college\dev_inkedu-main`

---

## Executive Summary

1. **`VERIFIED` — Core ERP Was Already Migrated to PostgreSQL Before Initial Git Commit (`21b58bc`, 2026-10-26):**
   All `53` core ERP models (`User`, `Student`, `Teacher`, `Class`, `Subject`, `Timetable`, `StudentAttendance`, `Examination`, `OnlineExam`, `Homework`, `Notification`, `ParentNotice`, `Paper`, `TopicSummary`, `SchoolSettings`, etc.) run on PostgreSQL via Prisma ORM (`services/gateway/prisma/schema.prisma`), plus `4` runtime JSON stores in `services/gateway/src/db/`.
2. **`VERIFIED` — MongoDB Was Re-Introduced Later ONLY for the Expense Module (`f22e83b`, 2026-11-19):**
   Commit `f22e83b` added `services/gateway/src/config/mongo.js`, Mongoose models `Expense` and `ExpenseCategory`, `services/gateway/src/services/expenseService.js`, `services/gateway/src/routes/expenseRoutes.js` (`16` endpoints), and the frontend `ExpenseManagementPage`.
3. **`VERIFIED` — Exact Root Cause of VPS Gateway Log Spam (`ECONNREFUSED 127.0.0.1:27017`):**
   `services/gateway/server.js:247` calls `await connectMongo()` at startup; `services/gateway/src/config/mongo.js:13,24,46` falls back to `127.0.0.1:27017` (`qelvora_school_crm_db`) because neither `docker-compose.yml` nor `.env` provides a MongoDB container or `MONGODB_URL` / `MONGO_URL`, and `catch` schedules `setTimeout(connectMongo, 5000)` infinitely every ~5 seconds.
4. **`VERIFIED` — MongoDB Removal Status (`NOT SAFE TO REMOVE BLINDLY`):**
   All active non-Expense ERP modules work **100% without MongoDB**. However, **`ExpenseManagementPage` (`/expenses` -> `/api/expenses/*`) still exclusively uses Mongoose** and has no PostgreSQL/Prisma models yet. MongoDB code (`mongoose`, `mongo.js`) can only be removed cleanly after either migrating `Expense` & `ExpenseCategory` to PostgreSQL (Prisma) or explicitly disabling `/expenses` routes and UI.

---

## 1. Original MongoDB Architecture (`VERIFIED` via Repository Artifacts & Git History)

Evidence inspected:
- `services/gateway/data/mongo_backup.json` (`1,609,947` bytes, modified `2026-10-24 17:38`)
- `services/gateway/scripts/migrate_mongo_to_postgres.js` (`lines 1–104`)
- `services/gateway/src/db/prisma.js` (`lines 5–32`, `formatLegacyId`)

**Verified Findings:**
- Before initial commit `21b58bc` (`2026-10-26`), an earlier MongoDB database (`qelvora_school_crm_db`) held `10` exported collections archived in `services/gateway/data/mongo_backup.json`:
  - `users`: `44` documents
  - `schoolsettings`: `1` document
  - `roles`: `5` documents
  - `classes`: `42` documents
  - `subjects`: `7` documents
  - `teachers`: `10` documents
  - `students`: `133` documents
  - `studentattendances`: `132` documents
  - `timetables`: `2016` documents
  - `classroomvideos`: `4` documents
- `services/gateway/scripts/migrate_mongo_to_postgres.js:35` targeted those exact `10` collections for JSON export (`mongo_backup.json`), while `lines 58–88` executed Prisma upserts **only for `users`**.
- `services/gateway/src/db/prisma.js:9–32` (`formatLegacyId`) explicitly notes: *"Ensures contract compatibility with legacy Mongoose documents by attaching `_id` alias to any object or array of objects returned by Prisma queries."*
- In initial release `21b58bc`, `services/gateway/src/` contained **zero Mongoose models, zero `mongo.js`, and zero `expenseRoutes.js`** (`git ls-tree -r --name-only 21b58bc services/gateway/src/`). MongoDB had already been completely replaced by Prisma/PostgreSQL + JSON stores at `21b58bc`.

---

## 2. Current PostgreSQL Architecture (`VERIFIED`)

- **Primary Database & ORM:** PostgreSQL 16 (`postgres:16-alpine` on live VPS; embedded PostgreSQL `18.4` locally) accessed via `@prisma/client` (`5.14.0`) singleton in `services/gateway/src/db/prisma.js:3`.
- **Database Schema (`services/gateway/prisma/schema.prisma`):** **`53` Prisma models**:
  - Core Identity & RBAC: `User`, `Role`, `SecurityAuditLog`
  - People & Academics: `Student`, `Teacher`, `NonTeachingStaff`, `Class`, `Subject`, `Material`, `Timetable`, `ClassSession`, `SubstituteAssignment`, `TeacherClassSubjectMapping`
  - Attendance & Kiosk: `StudentAttendance`, `TeacherAttendance`, `StudentBiometric`, `AttendanceNotificationLog`, `AttendanceRuleSettings`, `AttendanceAuditLog`, `PickupAuthorization`, `LeaveRequest`
  - Homework, Notices, Feedback & Media: `Homework`, `HomeworkSubmission`, `TeacherDailyWork`, `Notification`, `ParentNotice`, `ParentNoticeRead`, `TeacherFeedback`, `ClassroomVideo`
  - AI Studio & Settings: `Paper`, `TopicSummary`, `QuestionPaperResource`, `SchoolSettings`
  - Examination & CCE: `ExamType`, `ExamName`, `ExamSchedule`, `ExamAllocation`, `ExamMarks`, `GradeScale`, `ExamWeightage`, `CCESkill`, `CCETestType`, `StudentCCEGrade`, `ExamAuditLog`
  - Online Examinations: `OnlineQuestion`, `OnlineQuestionOption`, `OnlineExam`, `OnlineExamQuestion`, `OnlineExamAssignment`, `OnlineExamAttempt`, `OnlineAttemptAnswer`, `OnlineExamIntegrityLog`, `OnlineExamAuditLog`
- **File/JSON Complementary Stores (`services/gateway/src/db/`):**
  - `feesStore.js`, `previousBalanceStore.js`, `promotionStore.js`, `aiSettingsStore.js`, `securityStateStore.js` (zero MongoDB usage).
- **Live VPS PostgreSQL Status (`VERIFIED` from prior read-only VPS check):**
  `qelvora_school_crm` contains all `53` tables on persistent volume `nalanda_nalanda_postgres_data`, with **`64` users, `58` students, `16` classes, `5` roles, `1` teacher, `2` notifications, `288 kB` in `Paper`, `112 kB` in `SchoolSettings`**.

---

## 3. Modules Migrated vs Expense Module Still Using MongoDB

### A. Migrated / Non-MongoDB Modules (`VERIFIED` — Zero Mongoose Calls)
All core ERP route modules under `services/gateway/src/routes/` (27 of 28 route files) run purely on Prisma/PostgreSQL and/or `src/db/*.js` JSON stores + disk uploads:
- `authRoutes.js`, `adminRoutes.js`, `studentRoutes.js`, `attendanceRoutes.js`, `studentAttendanceRoutes.js`, `subjectRoutes.js`, `timetableRoutes.js`, `settingsRoutes.js`, `dashboardRoutes.js`, `leaveRoutes.js`, `videoRoutes.js`, `feedbackRoutes.js`, `feesRoutes.js`, `promotionRoutes.js`, `previousBalanceRoutes.js`, `paperRoutes.js`, `summaryRoutes.js`, `studyMaterialRoutes.js`, `examinationRoutes.js`, `onlineExamRoutes.js`, `reportRoutes.js`, `aiAssistantRoutes.js`, `homeworkRoutes.js`, `noticeRoutes.js`, `teacherWorkRoutes.js`, `parentNoticeRoutes.js`, `vidyaProxyRoutes.js`.

### B. Module Still Requiring MongoDB (`VERIFIED`)
- **Expense Management (`expenseRoutes.js` + `expenseService.js` + `Expense.js` + `ExpenseCategory.js`):**
  Added in commit `f22e83b` (`2026-11-19`) on top of Mongoose (`mongoose` `^8.3.1`), **not** Prisma. `schema.prisma` contains **no** `Expense` or `ExpenseCategory` model.
  - Note: `services/gateway/src/services/expenseService.js:3,142` mixes MongoDB (`Expense`, `ExpenseCategory`) with PostgreSQL (`prisma.schoolSettings.findFirst()`).

---

## 4. Remaining MongoDB Dependencies & Exact File/Line Locations (`VERIFIED`)

Static codebase scan across all `.js`, `.mjs`, `.jsx`, `.json`, `.prisma`, `.yml`, `.sh`, `.env.example` files found **exact** MongoDB/Mongoose occurrences in these `9` files:

| File | Exact Lines | Role & Observed Behavior | Status |
| :--- | :--- | :--- | :--- |
| `services/gateway/package.json` | `L29` | Declares `"mongoose": "^8.3.1"` dependency | Active for Expense module |
| `services/gateway/src/config/mongo.js` | `L1, L13–49` | `MONGODB_URL` env lookup (`MONGODB_URL` \| `MONGO_URL` \| localhost `:27017` `qelvora_school_crm_db` fallback); `connectMongo()` runs `mongoose.connect(...)` (`serverSelectionTimeoutMS: 5000`); **`catch` (`L43–47`) logs warning and calls `setTimeout(connectMongo, 5000)` unconditionally** | **EXACT SOURCE OF INFINITE RETRY LOG SPAM** |
| `services/gateway/server.js` | `L36, L39, L158, L247` | Imports `expenseRoutes` (`L36`) and `connectMongo` (`L39`), mounts `/api/expenses` (`L158`), calls `await connectMongo()` (`L247`) inside `server.listen` callback | Active startup call |
| `services/gateway/src/models/Expense.js` | `L1–149` | Mongoose schemas `AuditHistorySchema` (`L3–29`) and `ExpenseSchema` (`L31–148`, `Expense` model) | Active Expense data model |
| `services/gateway/src/models/ExpenseCategory.js` | `L1–56` | Mongoose schema `ExpenseCategorySchema` (`L3–55`, unique `{ schoolId, name }`) | Active Category data model |
| `services/gateway/src/services/expenseService.js` | `L1–2, L37, L48, L66–69` | Calls `ExpenseCategory.countDocuments`, `ExpenseCategory.insertMany`, and `Expense.findOne` (while `L142` reads `prisma.schoolSettings.findFirst()`) | Active Expense helper |
| `services/gateway/src/routes/expenseRoutes.js` | `L8–9, L98–1265` | `16` routes (`GET /dashboard`, CRUD `/categories`, CRUD `/`, `/reports/daily|weekly|monthly|custom`, `/export/excel|pdf`) calling `Expense.aggregate/find/countDocuments/create/findOne/updateMany` and `ExpenseCategory.find/findOne/create/deleteOne` | Active Expense API; breaks if MongoDB offline |
| `services/gateway/scripts/testExpenseE2E.js` | `L5–8, L48` | Imports `connectMongo`, `Expense`, `ExpenseCategory` and runs Expense E2E against MongoDB | Test script (Expense) |
| `services/gateway/scripts/testExpenseModule.js` | `L1–3, L15–55` | Imports `connectMongo`, `Expense`, `ExpenseCategory` for Expense unit/integration check | Test script (Expense) |
| `services/gateway/scripts/migrate_mongo_to_postgres.js` | `L5, L14–104` | Legacy one-off script exporting `10` Mongo collections to `data/mongo_backup.json` and migrating only `users` to Prisma | **Obsolete** legacy migration script |

*(Also `services/gateway/src/db/prisma.js:6` references Mongoose only in a JSDoc comment for `formatLegacyId`.)*
- **Frontend Consumers of `/api/expenses`:** `apps/web/src/services/expenseService.js`, `apps/web/src/pages/ExpenseManagementPage.jsx`, `apps/web/src/App.jsx:29,213–215`, `apps/web/src/components/ui/Sidebar.jsx:1101–1140`, plus `'expense_management'` permission string in `services/gateway/src/routes/authRoutes.js:210`.

---

## 5. Impact of MongoDB Failures on Active ERP Functionality (`VERIFIED`)

1. **Core ERP Modules (`VERIFIED` — Unaffected Functionally):**
   Because `connectMongo()` catches errors (`mongo.js:43–47`) and returns `null` without crashing `server.js`, PostgreSQL modules (Admissions, Users/RBAC, Attendance, Fees, Report Cards, Question Paper AI, Summary AI, Online Exams, Timetable, Homework, Notices, Promotion) continue operating normally.
2. **Gateway Log & Event-Loop Noise (`VERIFIED`):**
   Every `5` seconds (plus `5000ms` server selection timeout), `connectMongo()` retries `127.0.0.1:27017` and prints two warning lines, saturating `docker logs nalanda_gateway` and hiding HTTP error logs.
3. **Expense Management Module (`VERIFIED` — Non-Functional When MongoDB Is Down):**
   With MongoDB absent on the live VPS (`NO_MONGO_PROCESS_FOUND`), `/api/expenses/*` requests hang/buffer up to Mongoose `bufferTimeoutMS` (`10s` default) or fail with Mongo selection/buffering errors. `GET /expenses/dashboard`, `/categories`, `/`, and exports cannot succeed without MongoDB.

---

## 6. MongoDB Data Migration Verification & Missing Evidence (`VERIFIED` vs `NOT VERIFIED`)

| Scope | Finding | Classification | Evidence / Gap |
| :--- | :--- | :--- | :--- |
| **Live VPS MongoDB Data** | No MongoDB process or container runs on the VPS (`NO_MONGO_PROCESS_FOUND`; `ECONNREFUSED 127.0.0.1:27017`). | **VERIFIED** | Confirmed live Expense records on VPS MongoDB = **none actively served**; *(whether an offline Mongo data directory ever existed under `/var/lib/mongodb` on the VPS host was **NOT VERIFIED**)*. |
| **Local MongoDB `Expense` / `ExpenseCategory`** | Local Phase 3B.1 MongoDB dump (`2026-12-19T10:03:10`) has `expenses.bson = 0 bytes`, `expensecategories.bson = 0 bytes`. | **VERIFIED** | Local `qelvora_school_crm_db` contains `0` Expense/Category documents. |
| **Legacy `mongo_backup.json` (`2026-10-24`)** | Contains `users: 44, classes: 42, students: 133, timetables: 2016`, etc. `migrate_mongo_to_postgres.js` **only** had upsert code for `users` (ignoring the other `9` collections). | **VERIFIED** | Those `2026-10-24` records appear to be pre-Nalanda development/demo data (later replaced by Nalanda's fresh PostgreSQL seed & `58` real admissions), **NOT VERIFIED** whether any non-demo record from those `9` October collections was ever manually migrated. |
| **Original MongoDB Schemas vs PostgreSQL Models** | Old Mongoose models for `users`, `students`, etc., are not present in git (`21b58bc` began directly with `prisma/schema.prisma`), leaving `mongo_backup.json` as the only structural evidence of the original 10 collections. Only `Expense` & `ExpenseCategory` Mongoose schemas exist in the repo. | **VERIFIED / PARTIAL** | `users`, `schoolsettings`, `roles`, `classes`, `subjects`, `teachers`, `students`, `studentattendances`, `timetables`, `classroomvideos` correspond directly to `User`, `SchoolSettings`, `Role`, `Class`, `Subject`, `Teacher`, `Student`, `StudentAttendance`, `Timetable`, `ClassroomVideo` in `schema.prisma`. |

---

## 7. Can MongoDB Be Safely Removed?

- **VERIFIED Answer: NOT WITHOUT ADDRESSING THE EXPENSE MODULE FIRST.**
  - Removing `mongoose` / `connectMongo()` while leaving `/expenses` active causes runtime errors whenever an admin or accountant opens **Expense Management**.
  - **Yes**, MongoDB can be **100% cleanly eliminated from the infrastructure** once `Expense` and `ExpenseCategory` (or disabled stubs) are migrated to PostgreSQL via Prisma — leaving PostgreSQL + Redis + disk uploads/JSON stores as the sole data tier.

---

## 8. Recommended Cleanup Steps (`RECOMMENDATION` — Not Executed)

Do **not** implement these during this audit; plan them cleanly after the live VPS pre-deployment backup:

1. **Check VPS Host Once (Read-Only) for Any Dormant `/var/lib/mongodb`:** Confirm there are no stopped host Mongo files before decommissioning Mongo references permanently.
2. **Decide Between Two Clean Paths for Expense Management (`f22e83b`):**
   - **Option A (Recommended — Full PostgreSQL Consolidation):** Add `Expense`, `ExpenseCategory`, and `ExpenseAuditLog` (or JSON `auditHistory` / normalized table) to `services/gateway/prisma/schema.prisma`, rewrite `expenseService.js` & `expenseRoutes.js` queries using `prisma` + `formatLegacyId` (preserving `/api/expenses/*` API contracts and `/uploads/expenses` receipts), remove `mongoose`, `src/config/mongo.js`, `src/models/`, and `await connectMongo()` from `server.js`.
   - **Option B (Temporary Clean Disable Until Migrated):** Keep `server.js` from retrying MongoDB infinitely when `MONGODB_URL` / `MONGO_URL` is unset (skip `connectMongo()` when unconfigured, return `503` on `/api/expenses` with a clear configuration message), eliminating the `ECONNREFUSED` log spam immediately without changing `schema.prisma` right before customer handover.
3. **Archive / Retire Obsolete Legacy Script:** Remove or archive `services/gateway/scripts/migrate_mongo_to_postgres.js` and `services/gateway/data/mongo_backup.json` (only after verifying nothing in `mongo_backup.json` is needed and confirming `.gitignore`/repo hygiene).
4. **Verify Removal:** Ensure `docker logs nalanda_gateway` shows zero `27017` retries and run Expense E2E tests (under Option A) or `503` safe-disable checks (under Option B) before deployment.
