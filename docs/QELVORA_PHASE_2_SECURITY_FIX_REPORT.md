# QELVORA SCHOOL ERP — PHASE 2 SECURITY FIXES & REGRESSION REPORT

**Date:** 2026-12-18  
**Scope:** Local codebase security remediation, RBAC hardening, upload/password security, and automated regression testing against Qelvora School ERP (single-school ERP — no SaaS/multi-tenancy changes, no production deployment, no git push, zero destructive DB changes).  
**Baseline Backup Used:** `C:\Users\ASUS\.gemini\antigravity\brain\92ef65ca-9543-446d-8e02-70a74100f763\backups\phase1_baseline_2026-12-18T12-55-51-886Z`

---

## 1. Confirmed Vulnerabilities & Root Causes

1. **Synthetic / Demo Authentication Bypass (`authMiddleware.js`):**
   - *Root Cause:* On DB query failure or missing `prisma.user`, `protect` fell back to `DEMO_USERS` or minted a synthetic `req.user` directly from unverified JWT claims (`decoded.id`, `decoded.role`). There was no check for `user.isActive === false`, `role.isActive === false`, password resets, or token revocation during the 5-minute TTL cache.
2. **Unauthenticated Admin Face-Login Bypass (`authRoutes.js`):**
   - *Root Cause:* `POST /api/auth/face-login` accepted unauthenticated requests and signed an Admin JWT for `DEMO_USERS["admin@qelvora.in"]`.
   - *Additional Auth Gap:* `POST /api/auth/register` did not restrict self-selected roles, and `getEnrichedUserProfile` fell back to picking an unrelated student from Class `10th-A` if a student/parent account lacked a direct match.
3. **Hardcoded Compromised JWT Secret Fallback (`authMiddleware.js`, `authRoutes.js`, `adminRoutes.js`, `.env`):**
   - *Root Cause:* Multiple files fell back to `'super_secret_jwt_key_school_crm_platform_2026'`, and local `.env` files held that exact leaked string. Forged tokens signed with that string verified successfully.
4. **Unauthenticated Admin Impersonation (`POST /api/auth/admin/direct-login`):**
   - *Root Cause:* `direct-login` in `adminRoutes.js` lacked `protect` and `authorize`, accepted arbitrary `role`/`email`/`employeeId` body fields, fell back to `DEMO_EMPLOYEES` or synthesized users, issued full-duration tokens, and wrote no `SecurityAuditLog`.
5. **Unprotected & Under-Protected Backend Endpoints (Across Route Files):**
   - *Root Cause:* Eleven route groups (`adminRoutes`, `attendanceRoutes`, `subjectRoutes`, `timetableRoutes`, `feedbackRoutes`, `reportRoutes`, `videoRoutes`) lacked `protect` on sensitive routes, and several protected routes (`studentRoutes`, `feesRoutes`, `previousBalanceRoutes`, `promotionRoutes`, `leaveRoutes`, `studentAttendanceRoutes`, `settingsRoutes`, `dashboardRoutes`, `teacherWorkRoutes`) enforced `protect` without `authorize(...)` or student/parent IDOR checks, allowing authenticated students to read all students, fees dashboards, previous balances, promotion summaries, leave requests, and attendance logs.
   - *Hidden Bug Discovered During Testing:* `feesStore.getEnrichedStudents()` crashed with HTTP 500 when `quotas` in `feesData.json` was `[]` (`this.data.quotas[0]` was `undefined`). `leaveRoutes.js` and `attendanceRoutes.js` admin endpoints also needed `perm:admin_panel` rather than `perm:attendance` (since Teacher roles carry `attendance`).
6. **Plaintext Password Exposure & Storage (`authRoutes.js`, `adminRoutes.js`, `studentRoutes.js`, `AdminPage.jsx`):**
   - *Root Cause:* Registration, faculty creation, bulk student upload, and employee listings read/returned `plain_password` and `password` fields or hardcoded `'Student@123'`, and `AdminPage.jsx` rendered employee passwords in plain view.
7. **Unauthenticated Private Uploads & Missing Bulk Multer Filter (`server.js`, `studentRoutes.js`, `onlineExamRoutes.js`):**
   - *Root Cause:* `app.use('/uploads', express.static(...))` exposed `/uploads/expenses`, `/uploads/online_exams`, `/uploads/resources`, `/uploads/study-materials`, `/uploads/employee_docs`, and `/uploads/summary_tmp` publicly without auth or `X-Content-Type-Options: nosniff`. `studentRoutes.js` `/bulk-upload` had no `fileFilter`, and `onlineExamRoutes.js` multer `fileFilter` errors returned 500 rather than 400.
8. **Missing Frontend Route Authorization (`apps/web/src/App.jsx`):**
   - *Root Cause:* All 44 authenticated routes inside `<Routes>` rendered without a `<ProtectedRoute>` guard, relying solely on Sidebar visibility.
9. **Simulated Report Fallbacks (`reportRoutes.js`, `aiAssistantRoutes.js`, `attendanceRoutes.js`):**
   - *Root Cause:* Daily reports substituted hardcoded student count (`387`), fabricated names (`Rahul Student`, `Vikram Singh`, `Priya Patel`), and `verify-face` returned `verified: true (99.4%)` when the AI service was unreachable.

---

## 2. Files Changed

### Created Files
- `services/gateway/src/config/jwt.js` — Centralized JWT secret loading, startup config validation (`validateSecurityConfig`), token expiry helper, and targeted auth cache tracking/invalidation.
- `services/gateway/src/db/securityStateStore.js` — Atomic JSON store tracking per-user `mustChangePassword` flags and `tokenVersion` counters (`tv`) for instant sub-second token revocation without modifying Prisma schema.
- `services/gateway/src/middleware/uploadSecurity.js` — Path-traversal sanitizer and `protectPrivateUploads` middleware enforcing JWT + directory role/ownership checks on private `/uploads/*` directories while keeping public branding/avatars accessible.
- `apps/web/src/components/auth/ProtectedRoute.jsx` — Reusable React Router guard enforcing authentication, mandatory temporary-password change flow, role/permission checks, and a clean 403 Access Denied screen.
- `services/gateway/scripts/testPhase2Security.mjs` — Automated 17-group Phase 2 security & functional regression suite.
- `docs/QELVORA_PHASE_2_SECURITY_FIX_REPORT.md` — This completion report.

### Modified Files
- **Backend Core & Config:** `services/gateway/server.js`, `services/gateway/src/middleware/authMiddleware.js`, `services/gateway/src/db/feesStore.js`, `.gitignore`, `.env` (gitignored), `services/gateway/.env` (gitignored).
- **Backend Routes:** `adminRoutes.js`, `aiAssistantRoutes.js`, `attendanceRoutes.js`, `authRoutes.js`, `dashboardRoutes.js`, `examinationRoutes.js`, `feedbackRoutes.js`, `feesRoutes.js`, `leaveRoutes.js`, `onlineExamRoutes.js`, `previousBalanceRoutes.js`, `promotionRoutes.js`, `reportRoutes.js`, `settingsRoutes.js`, `studentAttendanceRoutes.js`, `studentRoutes.js`, `subjectRoutes.js`, `teacherWorkRoutes.js`, `timetableRoutes.js`, `videoRoutes.js`.
- **Frontend:** `apps/web/src/App.jsx`, `apps/web/src/context/AuthContext.jsx`, `apps/web/src/services/api.js`, `apps/web/src/pages/AdminPage.jsx`, `apps/web/src/pages/ExpenseManagementPage.jsx`, `apps/web/src/pages/OnlineExamManagementPage.jsx`, `apps/web/src/pages/student/StudentExamScreen.jsx`.
- **Tests:** `services/gateway/scripts/testOnlineExamE2E.mjs` (updated to load `.env` & `getJwtSecret()` instead of hardcoded legacy secret).

*(Verified clean: routes `expenseRoutes.js`, `homeworkRoutes.js`, `noticeRoutes.js`, `paperRoutes.js`, `parentNoticeRoutes.js`, `studyMaterialRoutes.js`, `summaryRoutes.js`, and `vidyaProxyRoutes.js` were inspected; all active endpoints in those files already enforced `protect` and role/ownership middleware.)*

---

## 3. Endpoints Secured (28-File Coverage Summary)

| Route File | Auth Enforcement | Role / Permission / Ownership Rules Applied |
| :--- | :--- | :--- |
| `authRoutes.js` | `protect` on `/change-password`, `/logout`, `/me`, `/profile`, `/teacher/profile`, `/attendance*`, `/kiosk*`, `/verify-face` | Removed `DEMO_USERS`, blocked `/face-login` bypass (403), restricted self-register roles, removed random 10th-A student fallback, revoked old `tv` on logout & password change |
| `adminRoutes.js` | `protect` on all admin/role/employee/class/faculty/settings-POST routes; `GET /auth/settings` returns public branding subset unauthenticated | `authorize('admin', 'perm:admin_panel')` + impersonation block on role mutations & password resets; `authorize('admin')` on `/direct-login` with real DB user check & `SecurityAuditLog`; invalidates auth cache on role/employee updates |
| `attendanceRoutes.js` | `protect` on all 18 endpoints | Staff attendance/class sessions: `admin`, `principal`, `teacher`, `perm:attendance`; Consolidated report/export/late notice/override/audit logs: `admin`, `principal`, `perm:admin_panel`; fail-closed 503 on `/verify-face` AI failure |
| `subjectRoutes.js` | `protect` on all 9 endpoints | Read/mappings for authenticated users; CRUD/mapping writes restricted to `admin`, `principal`, `perm:admin_panel` |
| `timetableRoutes.js` | `protect` on all 5 endpoints | Read for authenticated users; POST/PUT/bulk/DELETE restricted to `admin`, `principal`, `perm:admin_panel` |
| `feedbackRoutes.js` | `protect` on all 6 endpoints | Submit/video read for authenticated users; analytics for `admin`, `principal`, `teacher`; admin list & PUT/DELETE restricted to `admin`, `principal`, `perm:admin_panel`; auto-seed call removed |
| `reportRoutes.js` | `router.use(protect, authorize('admin', 'principal', 'perm:reports'))` | Admin/Principal/Reports-permitted users only; fake simulated fallback data removed |
| `videoRoutes.js` | `protect` on all 3 endpoints | Read for authenticated users; upload/delete restricted to `admin`, `principal`, `teacher` |
| `studentRoutes.js` | `protect` on all 10 endpoints + strict `fileFilter` on `/bulk-upload` | Admission/bulk/list/edit: `admin`, `principal`, `teacher`, `accountant`, `perm:admin_panel`; Delete: `admin`, `principal`, `perm:admin_panel`; `/me` & `GET /:id` enforce strict self/parent ownership (mock `std-me-101` fallback removed) |
| `feesRoutes.js` | `protect` on all 31 endpoints | 29 finance/admin routes guarded by `authorize('admin', 'principal', 'accountant', 'bursar', 'perm:fees_management')`; `/collection/student-details/:studentId` & `/receipts/:id` allow Finance staff OR owning Student/Parent only |
| `previousBalanceRoutes.js` | `router.use(protect, authorize(...))` on all 7 endpoints | Restricted to `admin`, `principal`, `accountant`, `bursar`, `perm:fees_management` |
| `promotionRoutes.js` | `protect` on all 10 endpoints | Promotion settings/preview/execute/alumni/history restricted to `admin`, `principal`, `perm:student_promotion`; `/student-history/:studentId` enforces ownership for non-staff |
| `leaveRoutes.js` | `protect` on all 6 endpoints | `/my-requests` & `/request` restricted to staff roles; `/requests`, `/substitute-suggestions`, `/approve/:id`, `/assign-substitute-directly` restricted to `admin`, `principal`, `perm:admin_panel` |
| `studentAttendanceRoutes.js` | `protect` on all 22 endpoints | Attendance marking/scanning/biometrics/reports restricted to `admin`, `principal`, `teacher`, `perm:student_attendance`; `/reports/student-history/:studentId` allows owning Student/Parent; `DELETE /biometrics/:studentId`, `PUT /settings`, `GET /audit-logs`, `POST /notifications/retry` restricted to Admin/Principal |
| `settingsRoutes.js` | `protect` on both endpoints | `PUT /` restricted to `admin`, `principal`, `perm:admin_panel` |
| `dashboardRoutes.js` | `protect` on all 4 endpoints | `/teacher` & `/individual-stats` require `admin`/`principal`/`teacher`; `/admin` & `/consolidated-stats` require `admin`/`principal`/`accountant`/`perm:dashboard` |
| `aiAssistantRoutes.js` | `protect` on all 5 endpoints | `/settings`, `/config`, `/usage` use `hasRole(req.user, 'admin', 'principal', 'perm:admin_panel')`; fake `387` enrolled / demo names removed from `getDailyReportTool` |
| `teacherWorkRoutes.js` | `protect` on all 8 endpoints | Teacher endpoints guarded by `allowTeacherAndAdmin` + owner checks; `/admin/*` guarded by `isUserAdmin` |
| `examinationRoutes.js` | `protect` on all 31 endpoints | `/my-marks` rejects cross-student `?studentId` queries with 403 and removes loose `parentName` substring matching; staff exam routes guarded by `router.use(authorize(...))` |
| `onlineExamRoutes.js`, `paperRoutes.js`, `studyMaterialRoutes.js`, `expenseRoutes.js`, `homeworkRoutes.js`, `noticeRoutes.js`, `parentNoticeRoutes.js`, `summaryRoutes.js`, `vidyaProxyRoutes.js` | Already protected with `protect` and module/role checks | `onlineExamRoutes.js` additionally enhanced with multer `handleExamUpload` returning clean `400` on invalid extensions |

---

## 4. Consolidated Permission Matrix

| Capability / Module | Admin / SuperAdmin (`grantAdminPrivilege`) | Principal | Teacher / Educator | Accountant / Bursar | Student / Parent |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Public Branding (`GET /api/auth/settings` minimal) | Allow | Allow | Allow | Allow | Allow |
| Roles, Settings, Direct-Login Impersonation, Admin Password Reset | Allow (`direct-login` Admin-only, non-impersonated) | Read Roles (`PUT` Settings Admin/Principal) | Deny (`403`) | Deny (`403`) | Deny (`403`) |
| Employee Directory & Management | Allow | Allow | Deny (`403`) | Deny (`403`) | Deny (`403`) |
| Staff Attendance Marking / Class Sessions | Allow | Allow | Own / Sessions (`403` on Admin Overrides & Consolidated Report) | Deny (`403`) | Deny (`403`) |
| Student Management (`/api/students*`) | Full CRUD + Bulk Upload | Full CRUD + Bulk Upload | List / Add / Edit (`403` Delete) | List (`403` Bulk/Delete) | Own `/me` & Linked `/:id` Only (`403` Others) |
| Student Attendance & Biometrics | Full + Settings/Delete | Full + Settings/Delete | Mark / Reports / Roster | Deny (`403`) | Own Student History Only (`403` Others) |
| Fees & Previous Year Balances | Full | Full | Deny (`403`) | Full | Own Fee Details & Receipt Only (`403` Others) |
| Expense Management (`/api/expenses*`) | Full | Full | Deny (`403`) | Full | Deny (`403`) |
| Promotion & Alumni (`/api/promotion*`) | Full | Full | Deny (`403`) | Deny (`403`) | Own Promotion History Only (`403` Others) |
| Offline & Online Examinations | Full | Full | Create / Manage / Evaluate | Deny (`403`) | Own Marks & Eligible Live Exams Only (`403` Admin) |
| Leave Management | Approve / Assign Substitutes + Own | Approve / Assign Substitutes + Own | Apply & View Own (`403` All/Approve) | Apply & View Own (`403` All/Approve) | Deny (`403`) |
| Daily Operations Reports (`/api/reports/daily*`) | Allow | Allow | Deny (`403`) | Deny (`403`) | Deny (`403`) |
| Private Uploads (`/uploads/expenses`, `resources`, `study-materials`, `employee_docs`, `online_exams`) | Allow | Allow | `resources`/`study-materials`/`online_exams`/`employee_docs` (`403` on `expenses`) | `expenses` ONLY (`403` others) | Eligible Live `online_exams` ONLY (`403` others) |

---

## 5. Password & Upload Security Changes

### Password Security
- Stopped storing plaintext passwords (`plain_password: null`) on `/api/auth/register`, `POST /api/faculty/teacher`, `POST /api/faculty/non-teaching`, and bulk student provisioning (`studentRoutes.js`).
- Removed `plain_password` and `password` from API JSON responses (`getAdminEmployees`, `authRoutes` `getEnrichedUserProfile`, employee updates), sanitized `req.user` in `authMiddleware.js`, and removed plaintext password display badges from `AdminPage.jsx`.
- Implemented secure Admin Password Reset (`POST /api/auth/admin/employee/:id/reset-password`): generates a random cryptographic temporary password (`Tmp#...`), hashes via `bcryptjs`, records `ADMIN_PASSWORD_RESET` in `SecurityAuditLog`, increments `tokenVersion` + invalidates auth cache, marks `mustChangePassword: true` in `securityStateStore.js`, and returns the temporary password **once** to the Admin UI.
- Enforced mandatory temporary password change on the backend (`protect` returns `403 PASSWORD_CHANGE_REQUIRED` for all routes outside `/api/auth/change-password`, `/me`, `/profile`, `/logout`) and on the frontend (`ProtectedRoute` renders `<MandatoryPasswordChangeGate>`).
- **Schema Preservation:** Existing `User.plain_password` and `Teacher.plain_password` database columns and legacy DB rows were **NOT** dropped or cleared per project rules; a separate approved migration plan is required before dropping those columns.

### Upload & Download Security
- Added `protectPrivateUploads` middleware in `services/gateway/server.js` before `express.static('/uploads')`, setting `X-Content-Type-Options: nosniff` and `Cache-Control: private, no-store` on private directories (`expenses`, `online_exams`, `resources`, `study-materials`, `employee_docs`, `summary_tmp`) while keeping public logos/branding cacheable.
- Enforced directory-level JWT + RBAC/student-exam ownership checks and path-traversal rejection (`..`, `\`, `%00`).
- Added `getSecureUploadUrl(url)` in `apps/web/src/services/api.js` and updated `StudentExamScreen.jsx`, `ExpenseManagementPage.jsx`, and `OnlineExamManagementPage.jsx` so authenticated `<a>` downloads and `<iframe>` PDF previews continue working seamlessly.
- Added strict spreadsheet `fileFilter` (`.xlsx`, `.xls`, `.csv`) and 10MB cap on `studentRoutes.js` `/bulk-upload`, plus `handleExamUpload` returning clean HTTP `400` on disallowed upload extensions in `onlineExamRoutes.js`.

---

## 6. Automated Security, Functional Regression & Build Results

All automated checks ran **after the final code edits** against the live local server (`http://127.0.0.1:8020`) and isolated PostgreSQL database (`localhost:5436`), and all isolated test records/files were cleaned up afterward (`users: 1, teachers: 0, students: 0, roles: 5, classes: 13, auditLogs: 0`).

1. **`node scripts/testPhase2Security.mjs` — `17/17 PASSED (Exit Code 0)`:**
   - Startup JWT validation rejects missing/weak/compromised production secrets and accepts strong 40-char secrets (`PASS`).
   - All valid role logins succeed (`Admin`, `Principal`, `Teacher`, `Accountant`, `Student`, `Parent`) (`PASS`).
   - All 23 unauthenticated sensitive endpoints return `401`; `/api/auth/face-login` returns `403`; unauthenticated `GET /api/auth/settings` returns minimal branding (`PASS`).
   - Student token receives `403` across 16 admin/staff endpoints (`PASS`).
   - Teacher token receives `403` across 13 admin-only endpoints (`PASS`).
   - Parent IDOR blocked (`403`) across unrelated student profile, fees, promotion history, attendance history, and marks, while own student read succeeds (`200`) (`PASS`).
   - Accountant blocked (`403`) across admin settings/roles/employees/direct-login/promotion while keeping `GET /api/fees/dashboard` (`200`) (`PASS`).
   - Forged JWTs (historical default secret & wrong secret) and nonexistent DB user tokens rejected (`401`) (`PASS`).
   - Disabled account login rejected (`403`); mid-session account disable immediately blocks existing tokens (`401`) (`PASS`).
   - Revoked role permissions take effect immediately (`200 -> 403`) without cache delay (`PASS`).
   - Unauthorized student bulk-upload (`403`) and `.exe` uploads (`400`) rejected (`PASS`).
   - Private `/uploads/*` directories return `401` unauthenticated, `403` for unauthorized roles, `400`/`404` on traversal, `200` for authorized staff/token, and `200` for public `/uploads/logos/*` (`PASS`).
   - Direct impersonation requires Admin, rejects Teacher/unauth (`403`/`401`), rejects nonexistent DB users (`404`), blocks nested impersonation (`403`), and records `ADMIN_IMPERSONATION` in `SecurityAuditLog` (`PASS`).
   - Zero `plain_password`/`password` leakage in employee APIs; temporary reset invalidates old tokens (`401`), blocks portal routes (`403`) until `/api/auth/change-password`, then issues a fresh working token and revokes the temporary token (`PASS`).
   - All 14 Section 9 self-service & cross-module functional endpoints return `200` (`PASS`).
2. **`node scripts/testOnlineExamE2E.mjs` — `ALL TESTS A–G PASSED (Exit Code 0)`:**
   - Verified Question Bank CRUD, Exam Creation/Teacher RBAC, PDF/DOCX paper verification, Student Lobby & IDOR isolation, Live Exam autosave/submit, Authoritative Evaluation & negative marking, Result Publishing & Analytics, and 10/50/100/200 concurrent student load benchmarks (`100%` submission success rate, `0%` error rate).
3. **Backend Syntax Check (`node --check` across `server.js` + all `src/**/*.js`) — `0 failures` (`PASS`).**
4. **Frontend Production Build (`npm --prefix apps/web run build`) — `✓ 1690 modules transformed`, built in `8.25s` with `0` errors (`PASS`).**

---

## 7. Remaining Risks & Pre-Production Notes

1. **Production `.env` `JWT_SECRET` Rotation Required Before Deploy:** Because `validateSecurityConfig()` now refuses to start in `NODE_ENV=production` if `JWT_SECRET` matches the historical `'super_secret_jwt_key_school_crm_platform_2026'` or is under 32 characters, the VPS `.env` must be updated to a newly generated >=32-character secret prior to deploying these Phase 2 changes (active user sessions will simply re-authenticate once).
2. **Legacy `plain_password` Database Columns:** Columns `User.plain_password` and `Teacher.plain_password` still exist in PostgreSQL (`schema.prisma`) and retain any historical pre-Phase-2 values until a user-approved DB migration drops/nulls them in Phase 3/cleanup.
3. **Browser UI Execution vs Build Verification:** Frontend `ProtectedRoute`, `AdminPage.jsx`, and upload preview changes were verified via full Vite production build (`1690` modules) and code inspection; per workspace `AGENTS.md` (no screenshots), no headless browser visual capture was executed.
4. **In-Memory Modules Outside Phase 2 Security Scope:** `videoRoutes.js` still stores uploaded metadata in memory, and legacy biometric face-matching / fee payment gateway integrations remain for Phase 3 functional hardening.

---

## 8. Database Changes & Rollback Instructions

- **Database Schema Changes:** **None.** Zero Prisma schema edits or migrations were run; no rows were truncated or deleted.
- **Added File-Backed Runtime State:** `services/gateway/src/db/securityStateData.json` (gitignored) stores per-user `tokenVersion` and `mustChangePassword` state. Deleting this file cleanly resets runtime temporary password flags without harming DB integrity.
- **Rollback Instructions:**
  1. Restore original files via Git (`git checkout -- apps/ services/` and remove the newly created files `services/gateway/src/config/jwt.js`, `services/gateway/src/db/securityStateStore.js`, `services/gateway/src/middleware/uploadSecurity.js`, `apps/web/src/components/auth/ProtectedRoute.jsx`, `services/gateway/scripts/testPhase2Security.mjs`, `docs/QELVORA_PHASE_2_SECURITY_FIX_REPORT.md`).
  2. Restore PostgreSQL / JSON / `.env` files from the Phase 1 verified baseline backup (`phase1_baseline_2026-12-18T12-55-51-886Z`) if needed.
