# QELVORA SCHOOL ERP — PHASE 3A COMPLETE DATABASE & DATA RELIABILITY AUDIT

**Project:** QELVORA School ERP (Existing Single-School Architecture — `dev_inkedu-main`)  
**Phase:** Phase 3A — Complete Database & Data Reliability Audit (**Strictly Read-Only**)  
**Audit Date:** 2026-12-18  
**Compliance Statement:** Zero source code, Prisma schemas, database tables, school records, environment files, or Git branches were modified during Phase 3A. Zero synthetic bulk imports or database restores were executed against the working database.

---

## 1. Complete Storage Architecture Inspection

The application currently spreads state across **five distinct storage mechanisms** rather than a single transactional datastore:

| # | Storage System | Purpose & Modules | Connection / Exact Location | Used In | Current Reliability Risks |
|---|---|---|---|---|---|
| **1** | **PostgreSQL 18.4 (Dev) / PostgreSQL 16 (Docker)** via **Prisma ORM v5** | Core relational ERP data (53 models): `User`, `Student`, `Teacher`, `Class`, `Subject`, `Timetable`, Attendance, Examinations, Online Exams, Homework, Notices, Teacher Work, AI Papers/Summaries, `SecurityAuditLog` | Dev: `embedded-postgres` (`^18.4.0-beta.17`) on `localhost:5436`, DB `qelvora_school_crm`, files at `services/gateway/.postgres-school-data/` (`startPostgresDb.js:18`). Prod: `docker-compose.yml` service `nalanda_postgres` (`postgres:16-alpine`), DB `qelvora_school_crm`, volume `nalanda_postgres_data` | Local + Docker + Production | Zero Prisma migration history (`migrations/` absent); `server.js:227` & `deploy_droplet.sh:76` run `prisma db push --accept-data-loss`; only **19 FKs across 53 tables** (most links use untyped/FK-less strings); local `@embedded-postgres` lacks `pg_dump`/`pg_restore`. |
| **2** | **MongoDB (`mongoose` `^8.3.1`)** | Exclusively **Expense Management** (`Expense`, `ExpenseCategory`) | `services/gateway/src/config/mongo.js:13`: `MONGODB_URL` / `MONGO_URL` fallback `mongodb://127.0.0.1:27017/qelvora_school_crm_db`. Local Windows service `MongoDB` (`Server 8.3`). | Local host service (missing from Docker!) | **Absent from `docker-compose.yml` & `.env*`**: in containerized production, `127.0.0.1:27017` points inside the `gateway` container and fails unless an external Mongo URL is injected; no cross-DB transactions with Postgres `SchoolSettings`/audit. |
| **3** | **Local JSON Flat Files** (`services/gateway/src/db/*.json`) | 1. `feesData.json` (`feesStore.js`) — Fees heads, quotas, structures, adjustments, receipts, logs.<br>2. `previousBalanceData.json` (`previousBalanceStore.js`) — Arrears & payments.<br>3. `promotionData.json` (`promotionStore.js`) — Enrollment history, alumni, promo logs.<br>4. `aiSettingsData.json` (`aiSettingsStore.js`) — AI config, quotas, usage logs, API keys.<br>5. `securityStateData.json` + `.bak` (`securityStateStore.js`) — Token invalidation timestamps, `tokenVersions`, `mustChangePassword` | `services/gateway/src/db/`: `feesData.json` (1.5 KB), `previousBalanceData.json` (2.3 KB), `promotionData.json` (133 KB; **305 enrollment histories & 8 alumni orphaned while Postgres `Student=0`**), `aiSettingsData.json` (6.5 KB), `securityStateData.json` + `.bak` (1.0 KB each) | Local + Production (`Dockerfile` copies into container image) | **No Docker volume mount** for `/app/src/db` (`docker-compose.yml`) -> container rebuilds wipe fees, balances, promotions, AI settings & security state! `feesStore`/`previousBalanceStore`/`promotionStore` use 50ms debounced non-atomic `fs.promises.writeFile` (crash data loss + race risk); single-process RAM only; split-brain with Postgres. |
| **4** | **Local Disk File Uploads & Backups** | Uploaded PDFs/DOCX/images & scripts exports (`expenses/`, `online_exams/`, `resources/`, `study-materials/`, `employee_docs/`, `summary_tmp/`, `logos/`, `data/mongo_backup.json`) | `services/gateway/uploads/` (4 files currently on disk across `online_exams/` & `resources/`) | Local + Production | **No Docker volume mount** for `/app/uploads` (`docker-compose.yml`) -> uploaded exam PDFs, expense receipts & study materials vanish on container rebuild! |
| **5** | **Redis & In-Memory Cache / Ephemeral Process State** | `docker-compose.yml` runs `nalanda_redis` (`redis:7-alpine`, volume `nalanda_redis_data`) and defines `REDIS_URL`, **but Redis is 100% unused in Gateway code**. Caching & several module stores live in process RAM (`MemoryCache` in `src/lib/cache.js`, module Maps/Arrays) | Gateway RAM (`cache.js`, `TEACHER_EXTENDED_PROFILES`, `ATTENDANCE_OVERRIDES`, `DEMO_LEAVE_REQUESTS`, `DEMO_VIDEOS`, `inMemorySettings`, `global.__issuedLateNotices`, `summaryCache`, `extractedPdfStore`, `rateLimitStore`) | Local + Docker | Videos (`videoRoutes.js`), staff attendance overrides (`attendanceRoutes.js`), and partial leave state (`leaveRoutes.js`) are ephemeral in RAM and **lost on restart**; cache invalidation fails in multi-worker / multi-instance setups. |
| **6** | **Python AI Microservice (`services/ai`) & Browser Storage** | Stateless FastAPI (`main.py`, `face_engine.py`, `vidya_rag.py`, `question_paper_gen.py`) + Client `localStorage`/`sessionStorage` (`AuthContext`, `StudentExamScreen` answer backup, `PaperPage`, `DashboardPage`, `Sidebar`) | `services/ai/` (`AI_SERVICE_URL` default `localhost:5010` dev / `http://ai:5000` Docker); Browser storage | Local + Docker | `services/ai/` holds **zero disk persistence** (`face_engine.py` returns hardcoded/stub match confidence `0.96`/`0.88` without MediaPipe/ONNX inference). Client `localStorage` caches dashboards/settings. |

### Backup & Restore Requirements Summary Across Stores
- A valid system backup MUST capture **atomically in lockstep**: (1) PostgreSQL (`pg_dump -Fc`), (2) MongoDB (`mongodump --db qelvora_school_crm_db`), (3) `services/gateway/src/db/*.json*`, (4) `services/gateway/uploads/`, and (5) encrypted `.env` secrets (`JWT_SECRET`, API keys).
- Restoring **only** PostgreSQL without matching JSON stores creates immediate **split-brain inconsistency** between `Student`, `promotionData.json`, `feesData.json`, `previousBalanceData.json`, and `securityStateData.json`.

---

## 2. Complete Prisma Database Model Inventory (All 53 Models)

Live PostgreSQL inspection confirmed **53 tables**, **190 indexes**, and only **19 foreign-key constraints** in `public` schema (`services/gateway/prisma/schema.prisma`, 1,174 lines). Notice **all PKs use `String @id @default(uuid())`** (so zero auto-increment integer sequences exist to reset on restore), and schema sync lacks any `prisma/migrations/` directory.

| Model | PK | Foreign Keys (`onDelete`) | Unique Constraints | Key Indexes | Critical Integrity / Schema Risks |
|---|---|---|---|---|---|
| `User` (`L11`) | `id` (UUID) | Inbound from `Student.userId`, `Teacher.userId` | `email`, `phone?` | `[email]`, `[role, isActive]` | Legacy `plain_password` column still exists in schema; `role` is unconstrained `String` (`teacher`/`admin`/`Teacher`/custom strings); `phone` nullable unique allows multiple `NULL`s but collides on shared parent phones. |
| `Student` (`L35`) | `id` (UUID) | `userId -> User.id` (`SetNull`) | `studentId` | 10 indexes (`[standard, section]`, `[name]`, `[satsNumber]`, `[parentEmail]`, `[parentPhone]`, `[rollNumber]`, `[studentStatus]`, `[academicYear]`, `[standard, section, rollNumber]`, `[leftSchoolStatus, standard, section, rollNumber]`) | **No unique `(standard, section, rollNumber)` constraint** (race duplicates); `standard`/`section` free-text (no FK to `Class` -> `"10th"` vs `"Grade 10"` drift); deleting `Student` leaves `User` active (`SetNull`) & orphans FK-less attendance/marks/fee/promotion rows. |
| `Teacher` (`L98`) | `id` (UUID) | `userId -> User.id` (`SetNull`) | `employeeId`, `email` | `[name]`, `[department]`, `[userId]` | Legacy `plain_password` exists; `assignedClass`/`assignedSection` have no FK to `Class`; `TeacherClassSubjectMapping`, `ExamAllocation`, `Timetable` have no FK to `Teacher`. |
| `NonTeachingStaff` (`L124`) | `id` (UUID) | None | `employeeId` | None extra | Zero relation to `User`; `adminRoutes.js:407` reads non-existent `nt.plain_password`; no login linkage. |
| `Role` (`L135`) | `id` (UUID) | None | None | None extra | **Duplicate naming fields** (`name`, `rolename`, `roleCode`, `isActive`, `isEnabled`, `status`) with **no `@unique`** on role name/code; connected to `User.role` only by case-insensitive string matching. |
| `Class` (`L150`) | `id` (UUID) | Outbound to `StudentAttendance` (`Cascade`) | `[standard, section]` | Unique pair index | **`classTeacherId` has no FK to `Teacher`**; deleting `Class` **cascades and destroys historical `StudentAttendance`** while leaving `Student`, `Subject`, `Timetable`, `Mapping` orphaned! |
| `Subject` (`L166`) | `id` (UUID) | Outbound to `Material` (`Cascade`) | None | `[standard, section]` | `classId` has **no FK to `Class`**; no `@unique` prevents duplicate `(standard, section, name)`; deleting `Subject` cascades `Material` only. |
| `Material` (`L184`) | `id` (UUID) | `subjectId -> Subject.id` (`Cascade`) | None | `[subjectId]` | Schema-present, **unmounted in API routes** (no upload/create/delete endpoints). |
| `StudentAttendance` (`L198`) | `id` (UUID) | `classId -> Class.id` (`Cascade`) | `[date, classId, studentName, session]` | `[date, classId]`, `[classId, date]`, `[studentId, date]`, `[date, status]` | **Unique key uses `studentName` instead of `studentId`** (two students with same name in one class collide; renaming student orphans key!); **`studentId` has no FK to `Student`**; `academicYear` unindexed; `attendanceRoutes.js:137` queries wrong unique alias (`date_classId_studentName`). |
| `TeacherAttendance` (`L230`) | `id` (UUID) | None | `[date, teacherName]` | `[date]`, `[teacherName]`, `[teacherName, date]` | **Dead/unwritten table** in `attendanceRoutes.js` (`reportRoutes.js` queries it, gets 0); keyed by `teacherName` string instead of `teacherId` FK. |
| `Timetable` (`L245`) | `id` (UUID) | None | None | `[teacherId, day]`, `[standard, section, day]`, `[classId, day]`, `[day]` | Zero FKs (`classId`, `subjectId`, `teacherId`); **no unique slot constraint** on `(standard, section, day, period)` or `(teacherId, day, period)` -> double-booking race condition possible. |
| `ClassroomVideo` (`L272`) | `id` (UUID) | None | None | `[standard]` | Read by `feedbackRoutes.js`, completely bypassed by `videoRoutes.js` (uses in-memory `DEMO_VIDEOS`!). |
| `ClassSession` (`L284`) | `id` (UUID) | None | None | `[standard, section, status]` | No `teacherId` FK; `attendanceRoutes.js:1111` closes latest `in-progress` session globally. |
| `LeaveRequest` (`L298`) | `id` (UUID) | None | None | `[applicantRole, status]`, `[status]`, `[status, startDate, endDate]` | Keyed only by free-text `applicantName` (no `teacherId`/`userId` FK!). Mixes Postgres rows with in-memory `DEMO_LEAVE_REQUESTS`. |
| `Notification` (`L313`) | `id` (UUID) | None | None | `[recipientRole, isRead]`, `[recipientId]`, `[targetStandard, targetSection]`, `[createdAt]` | Single `isRead` boolean on broadcast rows (`ALL`, `STUDENT`, `TEACHER`) instead of per-user read table -> first user clicking mark-as-read marks a broadcast notice read for **everyone** (`noticeRoutes.js:134`)! |
| `Paper` (`L332`) | `id` (UUID) | None | None | `[userId]` | No FK to `User` (`userId`); `createdAt` unindexed for sorted `/paper/history`. |
| `TopicSummary` (`L349`) | `id` (UUID) | None | None | `[userId]`, `[standard, subject, topic]` | No FK to `User` (`userId`); unused `schoolId`. |
| `QuestionPaperResource` (`L372`) | `id` (UUID) | None | None | `[board, standard, subject]`, `[documentType]`, `[status]`, `[fileHash]` | Stores large `extractedText` + `chunks` JSON inside Postgres while PDF resides on disk (`uploads/resources/` or `uploads/study-materials/`); non-atomic file+row deletes. |
| `SchoolSettings` (`L402`) | `id` (UUID) | None | None | None | **Singleton not enforced** (`findFirst()` without singleton key or lock -> duplicate rows possible on race). |
| `SubstituteAssignment` (`L433`) | `id` (UUID) | None | None | `[date]`, `[standard, section, date]` | No FKs; **no CRUD routes create rows** (only read-only in `reportRoutes.js`/`aiAssistantRoutes.js`). |
| `TeacherClassSubjectMapping` (`L448`) | `id` (UUID) | None | None | `[teacherId]`, `[standard, section]` | Zero FKs; no unique constraint on `(teacherId, standard, section, subject)` -> duplicate mappings allowed; `classId`/`subjectId` unindexed. |
| `TeacherFeedback` (`L468`) | `id` (UUID) | None | None | `[teacherName]` | Overloads `feedback` string with `[Role|Student|Class|Subject]` metadata tags; no `studentId`/`teacherId` FKs. |
| `PickupAuthorization` (`L478`) | `id` (UUID) | `studentId -> Student.id` (`Cascade`) | None | `[studentId, status]` | Read-only in `studentRoutes.js:1320`; **zero API routes exist to create/verify/expire SafePickup OTPs**. |
| `SecurityAuditLog` (`L494`) | `id` (UUID) | None | None | `[userOrRole, timestamp]`, `[timestamp]` | `details` searched via unindexed `contains: "targetUser=<id>"` in `reconcileUserSecurityFromDb`; **no `targetUserId` or `action` index**! |
| **Offline Exams (11 models):**<br>`ExamType` (`L510`), `ExamName` (`L530`), `ExamSchedule` (`L552`), `ExamAllocation` (`L573`), `ExamMarks` (`L594`), `GradeScale` (`L630`), `ExamWeightage` (`L644`), `CCESkill` (`L655`), `CCETestType` (`L668`), `StudentCCEGrade` (`L680`), `ExamAuditLog` (`L701`) | UUID each | `ExamName.examTypeId -> ExamType` (`Cascade`), `ExamSchedule/Allocation/Marks.examNameId -> ExamName` (`Cascade`), `ExamMarks.examTypeId -> ExamType` (`SetNull`) | `[name, academicYear]` (`ExamType`, `ExamName`), `[examNameId, standard, section, subjectName]` (`ExamAllocation`), `[studentId, examNameId, subjectName]` (`ExamMarks`), `grade` (`GradeScale`), `[academicYear, examTypeName]` (`ExamWeightage`), `skillName`, `testTypeName`, `[studentId, academicYear, term, skillName]` (`StudentCCEGrade`) | Comprehensive exam indexes; missing `[standard, section]` on `ExamAllocation`/`ExamMarks` for standalone subject filters | **CRITICAL CASCADE RISK**: Deleting `ExamType` cascades through `ExamName` and **wipes all `ExamSchedule`, `ExamAllocation`, and `ExamMarks`**! `ExamMarks.studentId` & `StudentCCEGrade.studentId` have no FK to `Student`. `ExamWeightage` has no routes. |
| **Online Exams (9 models):**<br>`OnlineQuestion` (`L725`), `OnlineQuestionOption` (`L758`), `OnlineExam` (`L772`), `OnlineExamQuestion` (`L840`), `OnlineExamAssignment` (`L856`), `OnlineExamAttempt` (`L871`), `OnlineAttemptAnswer` (`L923`), `OnlineExamIntegrityLog` (`L949`), `OnlineExamAuditLog` (`L961`) | UUID each | `OnlineQuestionOption.questionId -> OnlineQuestion` (`Cascade`), `OnlineExamQuestion` -> `OnlineExam` & `OnlineQuestion` (`Cascade`), `OnlineExamAssignment/Attempt.examId -> OnlineExam` (`Cascade`), `OnlineAttemptAnswer/IntegrityLog.attemptId -> OnlineExamAttempt` (`Cascade`) | `examCode` (`OnlineExam`), `[examId, questionId]` (`OnlineExamQuestion`), `[attemptId, questionId]` (`OnlineAttemptAnswer`) | Rich composite indexes (`[examId, studentId, status]`, `[examId, studentId, attemptNumber]`, `[attemptId, isAnswered]`, etc.) | **Missing unique `[examId, studentId, attemptNumber]`** (mitigated in app via `pg_advisory_xact_lock`, but DB-level unique guarantees defense-in-depth); `OnlineExamAttempt.studentId` has no FK to `Student`; `attempt.exam` cascades -> deleting a live/completed `OnlineExam` destroys all attempts & answers unless guard blocks in routes. |
| `StudentBiometric` (`L977`) | `id` (UUID) | None | `studentId` | `[consentStatus]`, `[studentId]` | Redundant `[studentId]` index alongside `@unique`; FK-less `studentId` stores custom admission `Student.studentId` (diverges from UUID `Student.id`!). |
| `AttendanceNotificationLog` (`L997`) | `id` (UUID) | None | None | `[studentId, sentAt]`, `[channel, status]` | No FK to `Student` or `StudentAttendance`. |
| `AttendanceRuleSettings` (`L1017`) | `id` (UUID) | None | None | None | Singleton via `findFirst()` without uniqueness constraint. |
| `AttendanceAuditLog` (`L1038`) | `id` (UUID) | None | None | `[date, action]` | Free-text JSON `details` string; no `studentId` index. |
| `Homework` (`L1052`) & `HomeworkSubmission` (`L1073`) | UUID each | `HomeworkSubmission.homeworkId -> Homework` (`Cascade`) | `[homeworkId, studentId]` (`Submission`) | `[standard, section]`, `[teacherId]`, `[subject]`, `[studentId]` | `Homework.teacherId` and `HomeworkSubmission.studentId` have no FKs; unindexed `dueDate`; fallback uses `user.id` when student lookup misses (`homeworkRoutes.js:181`). |
| `TeacherDailyWork` (`L1092`) | `id` (UUID) | None | None | 8 indexes (`[date]`, `[teacherId, date]`, `[employeeId, date]`, `[teacherName, date]`, `[standard, section, date]`, `[subject]`, `[academicYear]`, `[schoolId, date]`) | **No unique `(teacherId, date, standard, section, period)` constraint** -> duplicate period entries possible under retry. Zero FKs. |
| `ParentNotice` (`L1126`) & `ParentNoticeRead` (`L1157`) | UUID each | `ParentNoticeRead.noticeId -> ParentNotice` (`Cascade`) | `[noticeId, studentId]` (`Read`) | `[targetType, targetStandard, targetSection]`, `[category]`, `[priority]`, `[createdAt]`, `[academicYear]`, `[studentId]`, `[noticeId]` | `ParentNotice.targetStudentIds String[]` & `ParentNoticeRead.studentId` have no FK to `Student`; string array `has` filtering doesn't leverage B-tree equality cleanly without GIN index. |

*(Plus MongoDB Mongoose models: `Expense` [`Expense.js`, compound indexes, **no unique index on `expenseNumber`**] and `ExpenseCategory` [`ExpenseCategory.js`, unique index `{ schoolId: 1, name: 1 }`].)*

---

## 3. Complete Module-by-Module Data Flow & Consistency Analysis

| Module | Frontend Page(s) | Backend Route(s) & Store/Service | Data Model / Store | Create / Update / Delete / Report Flows & Data Consistency Risks |
|---|---|---|---|---|
| **Users & Authentication** | `LoginPage.jsx`, `RegisterPage.jsx`, `LoginHistoryPage.jsx`, `Navbar.jsx` | `authRoutes.js`, `authMiddleware.js`, `securityStateStore.js` | PG: `User`, `Teacher`, `Role`, `SecurityAuditLog`; JSON: `securityStateData.json` | `/register` writes `User` + best-effort `Teacher` (swallowed catch creates orphan `User`); `/verify-face` is a stub returning `verified: true` without AI verification; `/attendance` returns hardcoded logs; `/login-history` has no pagination. |
| **Admin Master / Staff / Classes / Settings** | `AdminPage.jsx`, `AccessPrivilegePage.jsx` | `adminRoutes.js`, `settingsRoutes.js` | PG: `Role`, `Teacher`, `NonTeachingStaff`, `User`, `Class`, `SchoolSettings`, `SecurityAuditLog`; RAM: `DEMO_ROLES`, `inMemorySettings` | `/classes` PUT/DELETE do NOT update or protect `Student`, `Timetable`, `Subject`, `Teacher`; `/employee/:id/upload-document` is a stub; `settingsRoutes.js` & `adminRoutes.js` keep desynchronized caches; `employee/:id` delete omits tx & leaves teacher schedules/allocations orphaned. |
| **Students & Admissions** | `AcademicManagementPage.jsx`, `AdminPage.jsx`, `StudentProfilePage.jsx` | `studentRoutes.js` | PG: `Student`, `User`, `Class`, `PickupAuthorization`; JSON: `securityStateData.json` | Single create, `/me`, PUT, DELETE, and `/bulk-upload` exist. **No `$transaction`** across `Student` <-> `User` <-> `Class.strength`. `Class.strength` counts `leftSchoolStatus: true` on PUT/DELETE; `/next-admission-number` uses `count() + 1` (collides after deletion); deleting a student orphans `User`, `ExamMarks`, attendance, & JSON fee/promotion stores. `AcademicManagementPage.jsx` pulls `limit: 5000` unpaginated. |
| **Subjects & Mappings** | `AdminPage.jsx` | `subjectRoutes.js` | PG: `Subject`, `Material`, `TeacherClassSubjectMapping` | Creating/updating `Subject` writes mapping outside tx; `POST /mappings` swallows partial failure & returns fake `'map-...'` IDs; `DELETE /:id` leaves timetable, marks, daily-work & mappings pointing to deleted `Subject`; `Material` has no CRUD endpoints. |
| **Timetable & Substitutes** | `DashboardPage.jsx`, `AdminPage.jsx` | `timetableRoutes.js` | PG: `Timetable`, `Class`, `Subject`, `Teacher` | Joins normalized tables in memory (`cache.js`). `POST /bulk` runs sequential non-tx queries skipping slot-conflict checks; no DB unique constraint stops concurrent teacher/class double-booking; `SubstituteAssignment` has zero CRUD endpoints. |
| **Student Attendance & Biometrics** | `StudentAttendancePage.jsx` | `studentAttendanceRoutes.js`, `attendanceRoutes.js`, `telephonyService.js` | PG: `StudentAttendance`, `StudentBiometric`, `AttendanceNotificationLog`, `AttendanceAuditLog`, `AttendanceRuleSettings` | `/roster` & `/save-manual` batch-upsert; on error `/save-manual` fabricates fake `'ATT_...'` IDs. `POST /face-recognize` picks a random enrolled student if `studentId` omitted & fails Class FK on `'DEFAULT_CLASS'`. `attendanceRoutes.js:135` fails every write (wrong unique key `date_classId_studentName`). `GET /reports/low-attendance` injects mock data when empty. |
| **Staff Attendance & Class Sessions** | `AttendancePage.jsx`, `TeacherSectionPage.jsx`, `DashboardPage.jsx`, `LogoutKioskPage.jsx` | `attendanceRoutes.js`, `authRoutes.js` | PG: `Teacher`, `NonTeachingStaff`, `ClassSession`, `Notification`; RAM: `ATTENDANCE_OVERRIDES`, `global.__issuedLateNotices` | **Never reads/writes `TeacherAttendance` table**; attendance status/punches live in RAM (`ATTENDANCE_OVERRIDES`) or return synthesized counts; `POST /class-logout` stops the wrong class session concurrently (`findFirst` without teacher filter); `/verify-face` proxies `services/ai` which returns stub confidence. |
| **Fees & Collections** | `FeesManagementPage.jsx`, `StudentFeesPage.jsx` | `feesRoutes.js`, `feesStore.js` | JSON: `feesData.json`; PG read: `Student` | **100% stored in `feesData.json`** (no Docker volume mount, 50ms debounced non-atomic `writeFile`); `ensureSeedReceipts` auto-inserts sample receipts on startup when receipts empty & students exist; `feesRoutes.js:1106/1130` crashes on undefined `feesStore.data.students`; `getNextReceiptNumber` races under concurrency. |
| **Previous Balances** | `PreviousYearBalancePage.jsx` | `previousBalanceRoutes.js`, `previousBalanceStore.js` | JSON: `previousBalanceData.json`; PG read: `Student` | Auto-seeds 3 demo students if missing/corrupt; **`GET /students` (`L60`) selects non-existent `admissionNumber` column -> 500 error**; **completely split from `feesRoutes.js` previous-balance adjustment route (`L1006`)** which writes to `feesData.json` instead! |
| **Expenses** | `ExpenseManagementPage.jsx` | `expenseRoutes.js`, `expenseService.js` | MongoDB (`Expense`, `ExpenseCategory`), Disk `uploads/expenses/`, PG `SchoolSettings` | Soft delete, server pagination, Excel/PDF exports. Missing Mongo container in `docker-compose.yml`; `getNextExpenseNumber` has check-then-increment race + non-unique index; receipt files & Mongo writes lack compensating cleanup; `Expense.updateMany` runs before `category.save()` without tx. |
| **Offline Exams & Report Cards** | `ExaminationPage.jsx`, `StudentExaminationPage.jsx`, `TeacherSectionPage.jsx` | `examinationRoutes.js` | PG: `ExamType`, `ExamName`, `ExamSchedule`, `ExamAllocation`, `ExamMarks`, `ExamAuditLog`, `CCESkill`, `CCETestType`, `StudentCCEGrade`, `GradeScale`, `SchoolSettings`, `OnlineExamAttempt` | Bulk marks uses `Promise.allSettled` outside `$transaction`; CCE bulk save loops sequentially; `ExamType` delete cascades and destroys all marks; `POST /grades` fails to invalidate `master:gradeScales` 30m cache; `ExamWeightage` unused; `/my-marks` includes `OnlineExamAttempt` where `status='EVALUATED'` even if `resultStatus !== 'RESULT_PUBLISHED'` (needs alignment check). |
| **Online Exams & Results** | `OnlineExamManagementPage.jsx`, `StudentOnlineExamPage.jsx`, `StudentExamLobbyPage.jsx`, `StudentExamScreen.jsx`, `StudentExamResultPage.jsx` | `onlineExamRoutes.js`, `evaluationEngine.js`, `examLifecycleService.js`, `analyticsService.js`, `paperUploadVerifier.js` | PG: 9 OnlineExam models + `ParentNotice`; Disk: `uploads/online_exams/`; Client `localStorage` | Best-engineered module (`$transaction` + `pg_advisory_xact_lock` + monotonic `clientRevision` + Phase 2.1 PDF `startDateTime`/`endDateTime` gate). Gaps: `attempt/answer` updates `answeredCount` outside tx (stale count race); `/paper/verify` & `/questions/import` loop non-tx; `analyticsService.countRegisteredStudentsForExam` scans all students; `uploads/online_exams/` not Docker-volume-mounted. |
| **Student Promotion & Alumni** | `StudentPromotionPage.jsx` | `promotionRoutes.js`, `promotionStore.js` | PG: `Student`, `Class`; JSON: `promotionData.json` | Sequential `prisma.student.update` per student without `$transaction` while writing `promotionData.json` (`setTimeout` 50ms); `GET /class-summary` & `GET /students` mutate `enrollmentHistory` during reads; **`promotionData.json` currently has 305 orphaned history entries & 8 alumni while Postgres `Student=0`**; never syncs `Class.strength`. |
| **Homework & Teacher Daily Work** | `TeacherSectionPage.jsx`, `StudentHomeworkPage.jsx`, `TeacherDailyWorkPage.jsx`, `AdminTeachersWorkDonePage.jsx` | `homeworkRoutes.js`, `teacherWorkRoutes.js` | PG: `Homework`, `HomeworkSubmission`, `Notification`, `TeacherDailyWork`, `Timetable`, `LeaveRequest` | Homework create + notify not transacted; student homework submit doesn't verify class/section membership; TeacherDailyWork lacks unique `(teacherId, date, standard, section, period)` guard -> duplicate entries on retry. |
| **Notices & Parent Notices** | `ParentsManagementPage.jsx`, `StudentNoticesPage.jsx`, `Sidebar.jsx` | `noticeRoutes.js`, `parentNoticeRoutes.js` | PG: `Notification`, `ParentNotice`, `ParentNoticeRead` | `Notification.isRead` single boolean marks broadcasts read globally; `ParentNotice` create + `Notification` fan-out runs without `$transaction`; `/parents` directory caps at `take: 1000` before post-filtering. |
| **Leaves** | `DashboardPage.jsx`, `TeacherSectionPage.jsx` | `leaveRoutes.js` | PG: `LeaveRequest`; RAM: `DEMO_LEAVE_REQUESTS` | Dual-state DB + RAM array; `/my-requests` matches first-name substring (`contains`); `/substitute-suggestions` returns hardcoded dummy periods (`10th-A Physics`, etc.); `/assign-substitute-directly` is a stub. |
| **Reports & Dashboards** | `DailyReportsPage.jsx`, `DashboardPage.jsx` | `reportRoutes.js`, `dashboardRoutes.js` | PG (7+ tables); JSON (`feesData.json`); `cache.js` | **`reportRoutes.js` fabricates fake students (`SUPPLEMENTAL_ABSENTEES`), fake teachers, fake receipts & hardcoded `safePickup: 48` whenever live counts are partial/empty**; `dashboardRoutes.js` returns hardcoded `96.2%` & dummy individual teacher stats; unbounded full-table loads into `cache.js`. |
| **Safe Pickup & Videos** | `SafePickupPage.jsx`, `StudentSafePickupPage.jsx`, `VideosPage.jsx`, `VideoPlayerPage.jsx` | *(Missing for Pickup)*; `videoRoutes.js` | PG (`PickupAuthorization`, `ClassroomVideo` **unused by API!**); RAM (`DEMO_VIDEOS`); Local React state | `SafePickup` has zero backend create/verify API endpoints (UI operates purely in local state); `Videos` edits/deletes are ephemeral in RAM (`DEMO_VIDEOS`). |
| **Feedback** | `AdminPage.jsx`, `TeacherSectionPage.jsx`, `VideoPlayerPage.jsx` | `feedbackRoutes.js` | PG: `TeacherFeedback` | `ensureSeedData()` inserts 8 fake demo evaluations whenever DB count `< 5`; overloaded string tag parsing `[Parent|...]` instead of structured columns/FKs; static teacher->subject map fallback. |
| **Study Materials & AI (Paper, Summary, Assistant, Vidya)** | `PaperPage.jsx`, `SummaryPage.jsx`, `AiAssistPage.jsx`, `GlobalAiAssistant.jsx`, `VidyaAiModule.jsx` | `studyMaterialRoutes.js`, `paperRoutes.js`, `summaryRoutes.js`, `aiAssistantRoutes.js`, `vidyaProxyRoutes.js` | PG: `QuestionPaperResource`, `Paper`, `TopicSummary`; JSON: `aiSettingsData.json`; Disk: `uploads/{resources,study-materials,summary_tmp}/`; RAM Maps; `${AI_SERVICE_URL}` | `aiAssistantRoutes.js` tool calls crash on missing Prisma/store fields (`studentAttendance.standard`, `feesStore.getAll()`, `entry.schedule[day]`) and silently return fake mock data; `aiSettingsStore.js` stores plaintext API keys in JSON; `VidyaAiModule.jsx` calls unmounted `/api/ai/chat` URL. |

---

## 4. Database Transaction and Data Consistency Audit

### 4.1 Observed `$transaction` Coverage
- Recursive code search confirmed **exactly 10 `prisma.$transaction` calls across the entire repository**, ALL inside the Online Exam module (`onlineExamRoutes.js` × 8, `evaluationEngine.js` × 2).
- **Zero (0) transactions exist in all other 27 backend route files and 5 JSON stores.**

### 4.2 High-Risk Multi-Step Operations Without Transactions
1. **Student Admission & Bulk Upload (`studentRoutes.js:712, 1344`):** Creates `Student` records, then provisions `User` logins (`user.createMany`), updates `Student.userId`, marks `securityStateData.json`, and updates `Class.strength`. Mid-flight crash leaves students without login accounts or orphaned `User` records.
2. **Faculty Creation & Deletion (`adminRoutes.js:639, 1224`):** `POST /faculty/teacher` creates `User` then `Teacher` then updates `Class` outside `$transaction`. If `Teacher` creation hits unique `employeeId` violation, an orphaned login `User` persists in Postgres. Deleting an employee deletes `User` then `Teacher` un-transacted and leaves class/timetable/allocation links dangling.
3. **Student Promotion (`promotionStore.js:402`):** Sequential `prisma.student.update` loop across dozens/hundreds of students + asynchronous debounced write to `promotionData.json` (`L73`). Partial DB error mid-batch promotes half a class while leaving the rest in the prior standard.
4. **Fee Collection & Previous Balance (`feesRoutes.js:900`, `previousBalanceRoutes.js:147`):** Receipt numbering (`nextReceiptNumber`), receipt insertion, balance math, and audit logs occur in JS RAM with 50ms debounced `fs.promises.writeFile`. Process crash/restart inside 50ms loses paid receipts permanently.
5. **Offline Marks & CCE Entry (`examinationRoutes.js:892, 1029, 1101, 1341`):** Bulk marks (`Promise.allSettled`) + audit logging + lock toggling + sequential CCE upserts lack atomicity (`PUT /marks/modify/:id` writes `ExamAuditLog` before updating `ExamMarks`).
6. **Student Attendance (`studentAttendanceRoutes.js:317`):** Swallows upsert errors and fabricates `'ATT_...'` success objects; runs external WhatsApp/SMS HTTP calls synchronously inside the request loop after DB writes.
7. **Live Exam Answer Counter (`onlineExamRoutes.js:2919-2960`):** `onlineAttemptAnswer.upsert` + 2 `count()` queries + `onlineExamAttempt.update` happen outside `$transaction`, permitting race drift on `answeredCount`/`markedReviewCount` when a student clicks rapidly between questions.
8. **File + DB Operations (`expenseRoutes.js`, `studyMaterialService.js`, `onlineExamRoutes.js`):** Filesystem writes/deletes and Postgres/Mongo writes are not compensated cleanly when one side fails.

---

## 5. Data Integrity Risks Summary

1. **Foreign-Key Deficit (19 FKs / 53 Tables):** Student/Teacher/Class/Subject relationships rely on unvalidated string names and mixed ID formats (`Student.id` UUID in `ExamMarks`/`OnlineExamAttempt` vs `Student.studentId` admission string in `StudentBiometric`/`AttendanceNotificationLog`/`StudentAttendance`).
2. **Stale & Seeded JSON Orphan State Already Present Locally:** Despite PostgreSQL holding `students: 0`, local disk currently contains `promotionData.json` with **305 enrollment history keys, 8 alumni records, and 12 batch audit logs**, plus `previousBalanceData.json` with **3 demo students**.
3. **Production Deployment `--accept-data-loss` + Missing Migration History:** `prisma/migrations/` does not exist; both `server.js:227` and `deploy_droplet.sh:76` execute `prisma db push --accept-data-loss`, which can silently drop columns/data on schema drift in production.
4. **Fabricated Data in Reports/Tools:** `reportRoutes.js` (`SUPPLEMENTAL_ABSENTEES`, fake receipts, hardcoded `safePickup: 48`, `overallPct: 95.8%`), `dashboardRoutes.js:460-483` (`96.2%`), `feedbackRoutes.js:52` (auto-seeding fake reviews), `feesStore.js:583` (`ensureSeedReceipts` auto-seeding sample receipts when students exist), and `aiAssistantRoutes.js` (crashing into fake mock replies).
5. **Broken Prisma/Store Queries Causing Silent Failures or 500s:** `previousBalanceRoutes.js:60` (`admissionNumber`), `attendanceRoutes.js:137` (`date_classId_studentName`), `feesRoutes.js:1106,1130` (`feesStore.data.students`), `aiAssistantRoutes.js:194,240,293,355`, `adminRoutes.js:407` (`nt.plain_password`).

---

## 6. Genuine Backup, Restore & Environment Assessment

### 6.1 Backup & Tooling Inventory (Verified on Host)
- **PostgreSQL Engine:** Local dev runs `@embedded-postgres` (**PostgreSQL 18.4**, `127.0.0.1:5436`, DB `qelvora_school_crm`); production Docker runs `postgres:16-alpine` (`nalanda_postgres`).
- **Installed Windows Host Binaries Found:**
  - `node_modules/@embedded-postgres/windows-x64/native/bin/` contains `initdb.exe`, `pg_ctl.exe`, `postgres.exe` (**no `pg_dump.exe` or `pg_restore.exe`**).
  - System service `postgresql-x64-17` (`D:\Program Files\PostgreSQL\17\bin\pg_dump.exe` **v17.12**).
  - System service `MongoDB` (`Server 8.3`) + `C:\Program Files\MongoDB\Tools\100\bin\mongodump.exe`.
  - Docker Desktop: **Not installed** on local workstation; WSL: **Not installed**.

### 6.2 Required Production Backup Strategy (All 5 Layers)
1. **PostgreSQL Native Custom-Format (`pg_dump -Fc`):**
   - Custom compressed dump (`pg_dump -Fc -Z 6`): enables parallel table-level & schema/data selective restore via `pg_restore`.
   - Schema-only (`pg_dump -s`), Data-only (`pg_dump -a`), Integrity check (`pg_restore --list <file>.dump`).
   - Production Docker command: `docker exec -t nalanda_postgres pg_dump -U postgres -F c -Z 6 -d qelvora_school_crm > backup_pg_$(date +%F_%H%M).dump`
2. **MongoDB Native BSON (`mongodump`):**
   - `mongodump --uri="$MONGODB_URL" --archive=backup_mongo_$(date +%F_%H%M).archive.gz --gzip`
3. **JSON Data Stores (`services/gateway/src/db/*.json*`):**
   - Stop/quiesce gateway or use atomic copy of `feesData.json`, `previousBalanceData.json`, `promotionData.json`, `aiSettingsData.json`, `securityStateData.json`, and `securityStateData.json.bak` alongside DB backup timestamp.
4. **Uploaded Documents & Images (`services/gateway/uploads/`):**
   - Archive directory tree (`tar -czf uploads_$(date +%F_%H%M).tar.gz services/gateway/uploads/`).
5. **Environment & Deployment Configuration:**
   - Encrypt/vault `.env`, `services/gateway/.env`, nginx site configs (`/etc/nginx/sites-available/*`), `docker-compose.yml` — noting **`render.yaml:52-55` currently contains hardcoded SMTP credentials in Git** and **`docker-compose.yml:59` has a compromised fallback `JWT_SECRET`** if `.env` omits it.
6. **Retention Strategy:** Hourly/pre-deploy snapshots (keep 48h), daily encrypted backups (keep 14–30 days off-server), monthly academic-term archives (keep 1–7 years).

---

## 7. Native Backup Execution Evidence

### 7.1 PostgreSQL Native `pg_dump` Result (Unavailable for Local PG 18.4)
- **Attempted Command:**
  ```powershell
  D:\Program Files\PostgreSQL\17\bin\pg_dump.exe -h 127.0.0.1 -p 5436 -U postgres -w -F c -b -v -f "...\qelvora_school_crm.dump" qelvora_school_crm
  ```
- **Observed Result (`exit code 1`):**
  ```text
  pg_dump (PostgreSQL) 17.12
  pg_dump: error: aborting because of server version mismatch
  pg_dump: detail: server version: 18.4; pg_dump version: 17.12
  ```
- **Honest Finding:** A native `pg_dump` backup of the local dev PostgreSQL 18.4 server could **not** be created because neither `@embedded-postgres` nor the Windows host provides `pg_dump` ≥18.4. No synthetic/JSON dump was substituted as a native backup. Installing PostgreSQL 18 command-line tools on Windows (or running `pg_dump` inside the `postgres:16-alpine` Docker container in VPS production) resolves this immediately.

### 7.2 MongoDB Native `mongodump` Evidence (Succeeded Read-Only)
- **Executed Command:**
  ```powershell
  "C:\Program Files\MongoDB\Tools\100\bin\mongodump.exe" --host 127.0.0.1 --port 27017 --db qelvora_school_crm_db --out "...\backups\phase3a_mongo_dump"
  ```
- **Observed Output (`exit code 0`, `2026-12-18T19:42:29+0530`):**
  - Database: `qelvora_school_crm_db`
  - Collections dumped: `expenses` (0 documents; `expenses.bson` 0 B, `expenses.metadata.json` 1,757 B), `expensecategories` (0 documents; `expensecategories.bson` 0 B, `expensecategories.metadata.json` 534 B), `prelude.json` (50 B).

### 7.3 Isolated Restore Verification Plan (Temporary DB Only)
Once `pg_dump` ≥18.4 is installed (or against `postgres:16-alpine` in Docker):
1. Create an isolated scratch DB (e.g., `CREATE DATABASE qelvora_restore_verify;`) — **never** target `qelvora_school_crm`.
2. Restore schema + data: `pg_restore -h 127.0.0.1 -p <port> -U postgres -d qelvora_restore_verify --no-owner --no-privileges --exit-on-error <dump_file>.dump`.
3. Verify structure & counts via automated SQL assertions:
   - Confirm `pg_tables` count = **53**, `pg_indexes` count = **190**, `information_schema` FK count = **19** (`delete_rule` matches).
   - Compare row counts across all 53 tables (`User`, `Student`, `Teacher`, `Class`, `ExamMarks`, `OnlineExamAttempt`, `StudentAttendance`, `SecurityAuditLog`, etc.) against pre-backup manifest.
   - Inspect `pg_get_serial_sequence` / sequences (expect 0 active serial sequences since PKs use UUIDs; verify future serial additions if any).
   - Restore matching `mongorestore --nsInclude="qelvora_school_crm_db.*"` into a temp Mongo DB (`qelvora_restore_verify_db`) and compare collection counts/indexes.
   - Verify `securityStateData.json` + `.bak` checksums and ensure startup `syncSecurityStateWithDatabase` reconciles `SecurityAuditLog` without allowing revoked JWTs.
4. Drop `qelvora_restore_verify` and `qelvora_restore_verify_db` after verification.

---

## 8. Database & Query Performance Bottlenecks (At 2k / 5k / 10k Students & Multi-Year History)

1. **159 of 181 `prisma.*.findMany()` Calls Lack Pagination (`take`/`skip`):** Only 22 `findMany` queries use `take:`, and several endpoints (`AcademicManagementPage.jsx:233` `limit: 5000`, `feesStore.js:420`, `analyticsService.js:14`, `reportRoutes.js:198`) load every student across the school into JS RAM with all columns.
2. **Fee Calculations Scale as $O(N \times M)$ (`feesStore.js:420-496`):** Every dashboard, receipt, or collection call fetches 100% of `prisma.student` rows and performs a nested `.filter()` across all historical receipts in `feesData.json`, serializing the entire multi-MB JSON file synchronously/debounced on every payment. At 10,000 students × 50,000 receipts = ~500M JS iterations per call + event-loop blocking.
3. **Student Bulk Upload `bcrypt` Timeout (`studentRoutes.js:75`):** `provisionStudentUserAccounts` hashes passwords sequentially (`rounds=10`, ~70ms/hash): ~140s for 2,000 students, ~350s for 5,000, ~700s for 10,000 — breaching `server.timeout = 185000` (185s) at ~2,600+ rows and failing mid-transaction.
4. **Multi-Year Attendance Scans (`studentAttendanceRoutes.js`, `reportRoutes.js`):** 10,000 students × 220 school days/yr = ~2.2M rows/year. `GET /reports/low-attendance` (`L1644`), `monthly` (`L1565`), `daily` (`reportRoutes.js:206`), and `student-history` (`L1747`) query unbounded historical attendance without academic-year filtering or cursor pagination.
5. **N+1 Query Loops:** Confirmed in `examinationRoutes.js:1480` (2 sequential counts per allocation), `L1348` (sequential CCE upserts), `timetableRoutes.js:435` (up to 6 queries/slot in `/bulk`), `promotionStore.js:343,456` (sequential per-student updates), `studentAttendanceRoutes.js:317` (sequential external HTTP notifications in request path), and `parentNoticeRoutes.js:834` (sequential notification inserts).
6. **Unused Redis + UI Over-Polling:** Redis (`nalanda_redis`) sits idle while multi-process deployments suffer cache desync in `cache.js` & `authMiddleware.js`. Meanwhile, `Sidebar.jsx:417` polls 3 endpoints every 25s even on hidden tabs & re-fetches on every route change, `AdminPage.jsx:2041` polls every 60s, and `FeesManagementPage.jsx:447-500` makes duplicate dashboard/quota calls per tab switch.
7. **Unindexed Text Substring Search:** `reconcileUserSecurityFromDb` (`securityStateStore.js:281`) filters `SecurityAuditLog.details` with `contains: "targetUser=<id>"`, forcing sequential table scans as `SecurityAuditLog` grows over years.

---

## 9. Isolated Data Integrity Synthetic Test Strategy

To safely validate Phase 3B fixes **without touching working/production records**, create an automated test harness (`services/gateway/scripts/testPhase3DataIntegrity.mjs` with deterministic `P3_` prefix + isolated PostgreSQL schema or guaranteed `try/finally` cleanup, and separate temp Mongo DB/JSON store paths):

1. **Duplicate Student & Admission Numbers:** Concurrent `POST /api/students` with identical `studentId` and identical `(standard, section, rollNumber)` -> verify DB rejects duplicates cleanly with 400/409 (not silent duplicate rows); verify deleted admission number doesn't collide with `/next-admission-number`.
2. **Invalid Class / Section & Rename Propagation:** Reject invalid/nonexistent class-section links or verify `PUT /classes/:id` rename atomically updates linked `Student`, `Timetable`, `Subject`, `TeacherClassSubjectMapping` without dropping `StudentAttendance`. Guard `DELETE /classes/:id` when active students/attendance exist.
3. **Missing / Orphaned Student References:** Attempt creating `ExamMarks`, `StudentAttendance`, `HomeworkSubmission`, or Fee payments for nonexistent `studentId` -> verify rejection; verify deleting/deactivating test student deactivates linked `User` and cleans/blocks orphan references.
4. **Invalid Fee Amounts & Duplicate Collections:** Send negative/zero/over-due amounts, mismatched split payment modes, and rapid concurrent `POST /collection/collect` (same idempotency key or counter) -> verify zero duplicate receipt numbers and zero lost receipts across immediate process restart.
5. **Split Previous Balance Reconciliation:** Verify creating/updating/paying previous balances writes to a single unified canonical store rather than diverging across `feesData.json` and `previousBalanceData.json`.
6. **Invalid Attendance References & Unique Constraint Alignment:** Exercise `POST /api/attendance/students`, `POST /api/student-attendance/save-manual`, and `scan-qr` against same `(date, classId, session)` including two different students who share an identical full name (`studentName` uniqueness trap!).
7. **Incorrect Academic-Year Associations:** Promote Year 1 (`2026-2027`) cohort into Year 2 (`2027-2028`), graduate terminal class (`12th`), and verify Year 1 report cards, attendance, and fees remain queryable by Year 1 without contamination from Year 2; simulate partial failure mid-batch -> verify rollback leaves **0** half-promoted students.
8. **Inconsistent Report Totals:** Compare raw SQL sums (`ExamMarks`, `StudentAttendance`, fee receipts, expenses) against `GET /api/reports/daily`, `/api/fees/dashboard`, `/api/examination/analytics`, and `/api/expenses/dashboard` -> verify exact match and **zero fabricated sample names/totals** on empty classes.
9. **Concurrent Updates:** Concurrent `PUT /api/students/:id`, concurrent `POST /api/online-exam/student/attempts/:id/answer` across 5 different questions (check `answeredCount`), and concurrent `POST /api/expenses` (check sequential `expenseNumber` uniqueness).
10. **Scaling Benchmark (Isolated Synthetic Fixture Only):** Seed 2,000 / 5,000 / 10,000 synthetic students ONLY in a dedicated scratch DB (not working DB) to benchmark bulk upload latency, pagination queries, `getEnrichedStudents`, and attendance report latency.

---

## 10. Security-State & Backup Consistency Assessment

1. **Assessment of `securityStateData.json` + `.bak` SHA-256 Checksum Design (`securityStateStore.js:10-42`):**
   - **What it protects well:** Detects accidental partial writes, disk corruption, truncation, or naive manual edits via canonical JSON payload hashing + atomic temp-file rename (`writeJsonAtomic`) + `.bak` mirror + DB `SecurityAuditLog` forward reconciliation.
   - **Cryptographic Weakness Identified:** `computePayloadChecksum` uses **unkeyed SHA-256** (`crypto.createHash('sha256')`). An attacker who gains write access to the filesystem can modify `mustChangePassword` or `tokensInvalidatedAfter` and recompute a valid SHA-256 digest cleanly, bypassing tamper detection. **Upgrade Recommendation (Phase 3B):** Replace unkeyed SHA-256 with **HMAC-SHA256 keyed from an application secret** (`crypto.createHmac('sha256', deriveStateKey(getJwtSecret()))`, rejecting unsigned v2 files unless migrating intentionally).
2. **Backup Restore Scenarios & Token Replay Risk:**
   - **Scenario A — Restoring Current DB + Old `securityStateData.json`:** Protected by `syncSecurityStateWithDatabase` + `reconcileUserSecurityFromDb` **for events logged to `SecurityAuditLog`** (`ADMIN_PASSWORD_RESET`, `USER_PASSWORD_CHANGED`, `USER_LOGOUT`, etc.).
   - **Scenario B — Restoring Old DB + Old `securityStateData.json` (Point-in-Time Rollback):** **HIGH RISK!** If both Postgres (and its `SecurityAuditLog`) AND `securityStateData.json` are rolled back to a backup from T-24h, any JWT minted between T-24h and T-0h that has not yet expired (`JWT_EXPIRES_IN`, e.g., 7d) remains cryptographically valid with the rolled-back DB/JSON unless either `JWT_SECRET` is rotated or a fresh post-restore `globalRevokedBeforeMs = Date.now()` revocation stamp is written upon restore!
   - **Scenario C — Container Rebuild (`docker-compose.yml`):** Currently `securityStateData.json` is stored inside the container image filesystem (`/app/src/db/`). Every image rebuild deletes it; because existing DB users exist (`user.count() > 0`), Phase 2.1's `syncSecurityStateWithDatabase` fails closed (`globalRevokedBeforeMs = Date.now()`), forcing all users to re-login unnecessarily on every deploy until a persistent volume is mounted.

---

## 11. Prioritized Findings (Critical, High, Medium, Low)

### CRITICAL Priority
1. **No Docker Persistent Volumes for JSON Stores & Disk Uploads (`docker-compose.yml`):** Rebuilding `gateway` wipes `feesData.json`, `previousBalanceData.json`, `promotionData.json`, `aiSettingsData.json`, `securityStateData.json`, and all uploaded files (`uploads/*`).
2. **`--accept-data-loss` + Missing Prisma Migrations (`server.js:227`, `deploy_droplet.sh:76`):** Schema drift runs destructive `db push --accept-data-loss` at startup/deploy with zero rollback history.
3. **MongoDB Omitted from `docker-compose.yml` (`Expense` Module Broken in Docker):** No Mongo service/env var wired; `expenseNumber` lacks a unique index/atomic counter.
4. **Fabricated Data Returned as Live Operations (`reportRoutes.js`, `feedbackRoutes.js`, `feesStore.js`, `dashboardRoutes.js`, `leaveRoutes.js`, `studentAttendanceRoutes.js`, `aiAssistantRoutes.js`):** Empty or partial tables display hardcoded demo students, teachers, attendance %, pickup metrics, and receipts.
5. **Broken Prisma/Store Queries Causing 500 Errors or Silent Drops:** `previousBalanceRoutes.js:60` (`admissionNumber`), `attendanceRoutes.js:137` (`date_classId_studentName`), `feesRoutes.js:1106,1130` (`feesStore.data.students`), `aiAssistantRoutes.js:194,240,293,355`, `adminRoutes.js:407`.
6. **JSON Flat-File Persistence for Financial & Promotion Data (`feesStore.js`, `previousBalanceStore.js`, `promotionStore.js`):** 50ms debounced non-atomic writes risk receipt loss on crash; split previous-balance truth; `promotionData.json` already contains **305 orphaned student records** disconnected from Postgres.

### HIGH Priority
7. **Zero `$transaction` Usage Outside Online Exams:** Student admission/bulk upload, employee creation/deletion, promotion batches, offline marks, attendance, and notices leave partial/orphaned state on errors.
8. **Severe Scaling Bottlenecks (`feesStore.js` $O(N \times M)$, Sequential Bulk `bcrypt`, 159/181 Unbounded `findMany`):** Bulk imports >2,600 students exceed the 185s HTTP timeout; unpaginated attendance/fees/student queries fail at 2k–10k students.
9. **Destructive FK Cascades & Missing FKs/Uniques:** Deleting `ExamType` wipes all `ExamMarks`; deleting `Class` wipes all `StudentAttendance`; missing unique constraints on `Student(standard, section, rollNumber)`, `Timetable` slots, `TeacherDailyWork` periods, and `StudentAttendance` using `studentName` instead of `studentId`.
10. **Production Security/Deployment Risks:** `docker-compose.yml:59` fallback `JWT_SECRET`; `render.yaml:52-55` hardcoded SMTP secrets in repo; local Windows host lacks PostgreSQL 18 `pg_dump`.
11. **Ephemeral In-Memory Modules & Unused Redis:** `videoRoutes.js` (`DEMO_VIDEOS`), `attendanceRoutes.js` (`ATTENDANCE_OVERRIDES` / dead `TeacherAttendance` table), `leaveRoutes.js` (`DEMO_LEAVE_REQUESTS`), `SafePickup` missing APIs, and `Notification.isRead` single-boolean bug on broadcast notices.

### MEDIUM Priority
12. **Security-State Integrity Upgrade:** Replace unkeyed SHA-256 checksum in `securityStateStore.js` with HMAC-SHA256 + add `targetUserId`/`action` columns/index on `SecurityAuditLog` to replace `details: { contains }` text scans; document mandatory `globalRevokedBeforeMs` bump after full DB point-in-time restores.
13. **Stale Cache & Query Bugs:** `examinationRoutes.js:1536` doesn't invalidate `master:gradeScales`; `adminRoutes.js:1101` class rename doesn't invalidate `master:classes*` or sync child tables; `subjectRoutes.js` doesn't invalidate `dashboardRoutes.js` caches.
14. **Answer Count Race & Offline AI Stub:** `onlineExamRoutes.js:2945` `answeredCount` race under rapid concurrent saves; `services/ai/face_engine.py` stub implementation; `VidyaAiModule.jsx` calls unmounted `/api/ai/chat`.
15. **Frontend Polling & Unbounded Fetches:** `Sidebar.jsx` 25s timer ignores `document.hidden` & re-fetches per route; `AcademicManagementPage.jsx` requests `limit: 5000`; `FeesManagementPage.jsx` duplicates dashboard/quota requests.

### LOW Priority
16. **Unused/Dead Artifacts in Repo:** Unused files `AdminPage_HEAD.jsx`, `AdminPage_patch_test.jsx`, `StudentPage.jsx`, legacy unused `backend/` & `vidya-ai/` folders, duplicate `Role` fields (`rolename`/`name`/`roleCode`), redundant `[studentId]` index on `StudentBiometric`, and orphan PDF `1797595639201_E2E_1797595638369_physics.pdf` in `uploads/online_exams/`.

---

## 12. Recommended Phase 3B Fixes

1. **Infrastructure & Schema Safety First:**
   - Initialize baseline Prisma migration history (`prisma migrate`) and remove `--accept-data-loss` from `server.js` and `deploy_droplet.sh`.
   - Update `docker-compose.yml`: add persistent volumes for `/app/uploads` & `/app/src/db`, remove compromised `JWT_SECRET` fallback, and either add a `mongo` service + volume or migrate `Expense` cleanly after backup & explicit approval.
   - Provision PostgreSQL 18 `pg_dump`/`pg_restore` tools for local backups and establish automated encrypted off-server `pg_dump -Fc` + `mongodump` + upload/state backup scripts + isolated restore test.
2. **Data Reliability, Transactions & Integrity Fixes:**
   - Wrap multi-step operations in `prisma.$transaction` (student admission + user + class strength, faculty create/delete, offline marks + audit, promotion + rollback, homework/notices, online exam `answeredCount`).
   - Add missing DB constraints/indexes (after cleaning/checking data): `Student(standard, section, rollNumber)` unique, `Timetable` slot uniques, `TeacherDailyWork` period unique, `StudentAttendance` identity via `studentId` rather than `studentName`, explicit `targetUserId`/`action` index on `SecurityAuditLog`, and guard `ExamType`/`Class` deletes against destroying historical marks/attendance.
   - Replace JSON `feesStore` / `previousBalanceStore` / `promotionStore` / `aiSettingsStore` (either migrate cleanly into normalized PostgreSQL tables via an approved migration plan, or enforce atomic temp-file+rename with proper synchronization & reconcile/clean the 305 orphaned `promotionData.json` rows & 3 demo `previousBalanceData.json` rows). Fix `previousBalanceRoutes.js:60`, `feesRoutes.js:1106,1130`, `attendanceRoutes.js:137`, `adminRoutes.js:407`, and `aiAssistantRoutes.js` tool queries.
3. **Eliminate Fake Fallbacks & Wire Stubs:**
   - Remove hardcoded demo fallback arrays/numbers from `reportRoutes.js`, `dashboardRoutes.js`, `feedbackRoutes.js`, `feesStore.js`, `leaveRoutes.js`, and `studentAttendanceRoutes.js`, returning honest empty/zero states.
   - Persist `ClassroomVideo` (`videoRoutes.js`), `TeacherAttendance` (`attendanceRoutes.js`), `PickupAuthorization` (`SafePickup`), `SubstituteAssignment` (`leaveRoutes`), and per-user broadcast notification read receipts.
4. **Performance & Security Hardening:**
   - Add server-side pagination (`page`/`limit`) to remaining unbounded `findMany` queries, replace `feesStore` $O(N \times M)$ scans, offload bulk student password hashing (`bcrypt` concurrency worker / lower bounded concurrency + async job progress instead of 185s HTTP timeout), wire `ioredis` (`REDIS_URL`) for shared cache, upgrade `securityStateStore.js` from SHA-256 to HMAC-SHA256, and remove exposed SMTP secrets from `render.yaml`.

---

## 13. Exact Files Likely Needing Modification in Phase 3B

- **Infra & Deployment:** `docker-compose.yml`, `deploy_droplet.sh`, `render.yaml`, `services/gateway/server.js`, `services/gateway/scripts/startPostgresDb.js`
- **Schema & Migrations:** `services/gateway/prisma/schema.prisma` (+ new `services/gateway/prisma/migrations/`)
- **Data Stores & Security State:** `services/gateway/src/db/securityStateStore.js`, `feesStore.js`, `previousBalanceStore.js`, `promotionStore.js`, `aiSettingsStore.js`, `services/gateway/src/lib/cache.js`
- **Backend Routes & Services:** `studentRoutes.js`, `adminRoutes.js`, `authRoutes.js`, `attendanceRoutes.js`, `studentAttendanceRoutes.js`, `feesRoutes.js`, `previousBalanceRoutes.js`, `promotionRoutes.js`, `expenseRoutes.js`, `expenseService.js`, `models/Expense.js`, `examinationRoutes.js`, `onlineExamRoutes.js`, `reportRoutes.js`, `dashboardRoutes.js`, `subjectRoutes.js`, `timetableRoutes.js`, `homeworkRoutes.js`, `leaveRoutes.js`, `noticeRoutes.js`, `parentNoticeRoutes.js`, `videoRoutes.js`, `feedbackRoutes.js`, `teacherWorkRoutes.js`, `aiAssistantRoutes.js` (+ new pickup/substitute/material routes if completed)
- **AI Service & Frontend Callers:** `services/ai/face_engine.py`, `apps/web/src/components/Sidebar.jsx`, `apps/web/src/pages/AcademicManagementPage.jsx`, `apps/web/src/pages/FeesManagementPage.jsx`, `apps/web/src/pages/AdminPage.jsx`, `apps/web/src/components/VidyaAiModule.jsx`

---

## 14. Tests & Actions Not Executed in Phase 3A (and Why)

1. **Native PostgreSQL `pg_dump` & Isolated `pg_restore` Execution:** Blocked locally because embedded PostgreSQL is v18.4 (`@embedded-postgres` bundles no `pg_dump`/`pg_restore`), Windows host `pg_dump` is v17.12 (`server version mismatch` exit code 1), and neither Docker Desktop nor WSL is installed on this workstation.
2. **Synthetic Data Integrity & 2k–10k Load Mutations:** Not executed against the working database per strict Phase 3A read-only rules prohibiting table modifications, synthetic bulk imports, or destructive actions.
3. **Database Schema Edits / Prisma Migrations:** Explicitly prohibited in Phase 3A (`STOP` and await Phase 3B approval).
4. **Live End-to-End MongoDB Expense & Python AI Tests:** Read-only `mongodump` succeeded (0 documents), while write/transaction tests against MongoDB and `services/ai` were deferred to Phase 3B per read-only audit rules.
