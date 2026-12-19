# QELVORA SCHOOL ERP — PHASE 2 FINAL INDEPENDENT VERIFICATION REPORT

**Verification Timestamp:** 2026-12-18T19:02:00+05:30  
**Scope:** Independent non-destructive verification of all Phase 2 security fixes against live local gateway (`http://127.0.0.1:8020`), PostgreSQL (`localhost:5436`), and frontend router/component sources (`apps/web/src`). Zero code modified during verification; zero deployments, git pushes, resets, or migrations executed.

---

## Executive Verification Summary (Questions 1–10)

| # | Verification Item | Status | Summary Finding |
| :-: | :--- | :---: | :--- |
| **1** | All 28 backend route files & sensitive endpoints authenticated + role-authorized | **VERIFIED** | All 28 files under `services/gateway/src/routes/*.js` inspected. All sensitive endpoints enforce `protect` + `authorize`/`allowTeacherAndAdmin`/`requireFeesStaff`/`canManageParents`/ownership checks. Only intentionally public endpoints (`/health`, `/check-user`, `/login`, `/register`, minimal branding on `GET /auth/settings`, and disabled 403 `/face-login`) omit `protect`. |
| **2** | All 23 unauthenticated probes executed individually & responses recorded | **PASSED** | Executed all 23 sensitive probes individually + `/api/auth/face-login` + `GET /api/auth/settings` (25 individual HTTP calls): all 23 protected endpoints returned `HTTP 401`, `/api/auth/face-login` returned `HTTP 403`, and `GET /api/auth/settings` returned HTTP `200` with minimal branding keys only. |
| **3** | Student, Teacher, Parent, Accountant access restrictions | **PASSED** | 16 Student blocks (`403`), 13 Teacher admin-endpoint blocks (`403`), 5 Parent IDOR cross-student blocks (`403`) + own student read (`200`), 7 Accountant admin blocks (`403`) + `GET /api/fees/dashboard` (`200`). |
| **4** | Admin impersonation & password reset persisted in `SecurityAuditLog` | **VERIFIED** | Queried PostgreSQL `SecurityAuditLog` prior to test cleanup and observed live persisted rows for both `ADMIN_IMPERSONATION` and `ADMIN_PASSWORD_RESET`. |
| **5** | Why final database shows `auditLogs: 0` | **VERIFIED** | Both `testPhase2Security.mjs` and the independent probe record the IDs of synthetic test `SecurityAuditLog` rows into `createdAuditIds` and delete ONLY those synthetic test rows in their `finally`/cleanup blocks so the clean school database retains baseline `0` pollution. Production events are never deleted. |
| **6** | Face-login impact on legitimate workflows | **PARTIAL / CONFLICT FOUND** | Credential login + post-password `POST /api/auth/verify-face` (`200`) and staff/student attendance face workflows (`attendanceRoutes.js` `/verify-face`, `studentAttendanceRoutes.js` `/face-recognize`) remain intact for authenticated sessions. **However**, `LoginPage.jsx` still renders Mode 2 (`Face ID`) and Mode 3 (`QR Code`) tabs (`lines 532, 547, 696, 738`), which invoke `POST /api/auth/face-login` (`line 343`) — and that endpoint now returns `403` because previously it ignored biometrics and unconditionally issued an Admin JWT for `DEMO_USERS["admin@qelvora.in"]`. |
| **7** | Mandatory temporary password-change workflow | **PASSED** | Executed live 5-step trace: temp-password login returns `mustChangePassword: true`; non-exempt `/api/dashboard/teacher` returns `403 PASSWORD_CHANGE_REQUIRED`; exempt `/api/auth/me` returns `200`; `POST /api/auth/change-password` returns `200` + fresh token + `mustChangePassword: false`; old temp token returns `401`; fresh login succeeds (`mustChangePassword: false`, `dashboard=200`). Frontend `<ProtectedRoute>` enforces `<MandatoryPasswordChangeGate>` identically. |
| **8** | Cross-account private upload URL isolation | **PASSED** | Tested across accounts and classes: Student -> `expenses`/`resources`/`study-materials`/`employee_docs` returned `403`; Teacher -> `expenses` returned `403`; **Class 10 Student -> Class 12 Live Online Exam PDF (`/uploads/online_exams/...`) returned `403`**, both with `Authorization` header and `?token=`, while Class 12 Student and Teacher received `200`. |
| **9** | Frontend route protection & backend authorization both enforced | **VERIFIED** | Verified all 44 authenticated `<Route>` definitions in `apps/web/src/App.jsx` wrap pages in `<ProtectedRoute allowedRoles={...} requiredPermission={...}>`, and backend APIs enforce independent JWT + DB + `hasRole` + IDOR ownership regardless of UI routing. |
| **10** | Clarification on `17/17` test result | **CONFIRMED** | `17/17` in `testPhase2Security.mjs` represents **17 composite test groups** (`record(...)` calls), which execute **132 individual sub-assertions** internally (`25` unauth/public + `16` student + `13` teacher + `6` parent + `8` accountant + `2` forged + `1` ghost + `3` disabled + `3` revoked + `3` upload + `15` file download + `6` impersonation + `8` password + `14` self-service/workflows + `3` JWT config + `6` role logins). |

---

## Detailed Verification Findings

### 1. Audit of All 28 Backend Route Files
Mounted in `services/gateway/server.js` (L122–155):
1. `adminRoutes.js`: 18/19 endpoints require `protect` + `authorize(...)`; `GET /api/auth/settings` intentionally serves ONLY non-sensitive public branding (`schoolName`, `schoolLogo`, `logoSubtext`, `academicYear`, `board`, `face_auth_enabled`, `location_auth_enabled`) when unauthenticated.
2. `aiAssistantRoutes.js`: 5/5 `protect`; `/settings`, `/config`, `/usage` require `hasRole(req.user, 'admin', 'principal', 'perm:admin_panel')`.
3. `attendanceRoutes.js`: 18/18 `protect`; consolidated report/export/status override/late notice/audit logs require `authorize('admin', 'principal', 'perm:admin_panel')`; class attendance & session endpoints require `authorize('admin', 'principal', 'teacher', 'perm:attendance')`.
4. `authRoutes.js`: Public by design: `/health`, `/check-user`, `/login`, `/register` (self-registration restricted to non-admin roles & `isActive: false`); `/face-login` disabled (`403`); all 11 authenticated endpoints (`/change-password`, `/logout`, `/profile`, `/me`, `/teacher/profile`, `/attendance*`, `/kiosk*`, `/verify-face`) require `protect`.
5. `dashboardRoutes.js`: 4/4 `protect` + `authorize(...)`.
6. `examinationRoutes.js`: `/my-marks` enforces `protect` + student/parent ownership; `router.use(protect)` + `router.use(authorize('admin', 'principal', 'head', 'director', 'teacher', 'educator'))` covers all remaining 30 routes, with structural/publish routes restricted to `admin`/`principal`.
7. `expenseRoutes.js`: `router.use(protect, checkExpensePermission)` covers all 16 endpoints.
8. `feedbackRoutes.js`: 6/6 `protect`; analytics requires `admin/principal/teacher`; `/admin/all`, `PUT`, `DELETE` require `admin/principal/perm:admin_panel`.
9. `feesRoutes.js`: 31/31 `protect`; 29 finance routes require `authorize('admin', 'principal', 'accountant', 'bursar', 'perm:fees_management')`; `/collection/student-details/:studentId` & `/receipts/:id` enforce student/parent ownership for non-finance roles.
10. `homeworkRoutes.js`: 5/5 `protect`; teacher mutations guarded by `authorize(...)`.
11. `leaveRoutes.js`: 6/6 `protect`; `/my-requests` & `/request` restricted to staff roles; `/requests`, `/substitute-suggestions`, `/approve/:id`, `/assign-substitute-directly` restricted to `authorize('admin', 'principal', 'perm:admin_panel')`.
12. `noticeRoutes.js`: 3/3 `protect`; `POST /` requires `authorize('admin', 'principal')`.
13. `onlineExamRoutes.js`: 51/51 `protect`; 43 admin/teacher endpoints enforce `authorize('admin', 'teacher')` or `authorize('admin')`; 8 student attempt endpoints enforce session/student ownership & server-authoritative timers.
14. `paperRoutes.js`: 18/18 `protect` + `allowTeacherAndAdmin`.
15. `parentNoticeRoutes.js`: `router.use(protect)` across all 9 routes; 7 management routes enforce `canManageParents`; `/my` & `/:id/acknowledge` check `resolveStudentForUser`.
16. `previousBalanceRoutes.js`: `router.use(protect, authorize('admin', 'principal', 'accountant', 'bursar', 'perm:fees_management'))` across all 7 routes.
17. `promotionRoutes.js`: 10/10 `protect`; 9 admin promotion/alumni routes enforce `requirePromotionAccess`; `/student-history/:studentId` enforces ownership.
18. `reportRoutes.js`: `router.use(protect, authorize('admin', 'principal', 'perm:reports'))` across all endpoints.
19. `settingsRoutes.js`: 2/2 `protect`; `PUT /` enforces `authorize('admin', 'principal', 'perm:admin_panel')`.
20. `studentAttendanceRoutes.js`: 22/22 `protect`; staff operations use `requireStudentAttStaff`, sensitive deletions/settings/retries/audits use `requireStudentAttAdmin`, and `/reports/student-history/:studentId` enforces student/parent ownership.
21. `studentRoutes.js`: 10/10 `protect`; 7 staff endpoints enforce `authorize(...)`; `/me` and `GET /:id` enforce ownership.
22. `studyMaterialRoutes.js`: 5/5 `protect` + `allowTeacherAndAdmin`.
23. `subjectRoutes.js`: 9/9 `protect`; all 6 write routes enforce `authorize('admin', 'principal', 'perm:admin_panel')`.
24. `summaryRoutes.js`: 8/8 `protect`; `PUT/DELETE /summary/:id` check `existing.userId === req.user.id`. *(Note: `GET /summary/:id` currently checks `protect` without `userId` check — logged under Remaining Security Risks).*
25. `teacherWorkRoutes.js`: 8/8 `protect`; 5 teacher routes enforce `allowTeacherAndAdmin`; 3 `/admin/*` routes enforce `isUserAdmin(req.user)`.
26. `timetableRoutes.js`: 5/5 `protect`; all 4 write routes enforce `authorize('admin', 'principal', 'perm:admin_panel')`.
27. `videoRoutes.js`: 3/3 `protect`; `POST`/`DELETE` enforce `authorize('admin', 'principal', 'teacher')`.
28. `vidyaProxyRoutes.js`: `router.all('/*', protect, ...)`.

### 2. AuditLog Verification Proof (Before Cleanup) & Why DB Ends at `auditLogs: 0`
During live verification (after calling `POST /api/auth/admin/direct-login` and `POST /api/auth/admin/employee/:id/reset-password`), PostgreSQL contained:
```text
AUDIT_ROW | action=ADMIN_PASSWORD_RESET | userOrRole=v_admin_1797600753490@test.local | details=Admin 42d12f97-2075-4068-b107-a2433ff466eb reset password for targetUser=7a524197-f91e-4add-b3d8-a6bb7fe74834 | ts=2026-12-18T13:32:34.335Z
AUDIT_ROW | action=ADMIN_IMPERSONATION | userOrRole=v_admin_1797600753490@test.local | details=Actor 42d12f97-2075-4068-b107-a2433ff466eb (admin) impersonated 7a524197-f91e-4add-b3d8-a6bb7fe74834 (v_teacher_1797600753490@test.local, role=teacher) | ts=2026-12-18T13:32:34.258Z
```
Why `auditLogs: 0` at completion: `services/gateway/scripts/testPhase2Security.mjs` (lines 286, 297, 353) and the independent probe deliberately track the test-generated `SecurityAuditLog` row IDs in `createdAuditIds` and remove ONLY those synthetic test rows in cleanup (`prisma.securityAuditLog.deleteMany({ where: { id: { in: createdAuditIds } } })`), leaving the live school database clean with zero test residue.

---

## Exact Changed File List (From `git status -s` & `git diff --stat`)
**Modified (32 files, +1,100 / -757 lines):**
- `.gitignore`
- `apps/web/src/App.jsx`
- `apps/web/src/context/AuthContext.jsx`
- `apps/web/src/pages/AdminPage.jsx`
- `apps/web/src/pages/ExpenseManagementPage.jsx`
- `apps/web/src/pages/OnlineExamManagementPage.jsx`
- `apps/web/src/pages/student/StudentExamScreen.jsx`
- `apps/web/src/services/api.js`
- `services/gateway/scripts/testOnlineExamE2E.mjs`
- `services/gateway/server.js`
- `services/gateway/src/db/feesStore.js`
- `services/gateway/src/middleware/authMiddleware.js`
- `services/gateway/src/routes/adminRoutes.js`
- `services/gateway/src/routes/aiAssistantRoutes.js`
- `services/gateway/src/routes/attendanceRoutes.js`
- `services/gateway/src/routes/authRoutes.js`
- `services/gateway/src/routes/dashboardRoutes.js`
- `services/gateway/src/routes/examinationRoutes.js`
- `services/gateway/src/routes/feedbackRoutes.js`
- `services/gateway/src/routes/feesRoutes.js`
- `services/gateway/src/routes/leaveRoutes.js`
- `services/gateway/src/routes/onlineExamRoutes.js`
- `services/gateway/src/routes/previousBalanceRoutes.js`
- `services/gateway/src/routes/promotionRoutes.js`
- `services/gateway/src/routes/reportRoutes.js`
- `services/gateway/src/routes/settingsRoutes.js`
- `services/gateway/src/routes/studentAttendanceRoutes.js`
- `services/gateway/src/routes/studentRoutes.js`
- `services/gateway/src/routes/subjectRoutes.js`
- `services/gateway/src/routes/teacherWorkRoutes.js`
- `services/gateway/src/routes/timetableRoutes.js`
- `services/gateway/src/routes/videoRoutes.js`

**Created:**
- `apps/web/src/components/auth/ProtectedRoute.jsx`
- `services/gateway/src/config/jwt.js`
- `services/gateway/src/db/securityStateStore.js`
- `services/gateway/src/middleware/uploadSecurity.js`
- `services/gateway/scripts/testPhase2Security.mjs`
- `docs/QELVORA_PHASE_2_SECURITY_FIX_REPORT.md`
- `docs/QELVORA_PHASE_2_FINAL_VERIFICATION.md`
- Untracked runtime/local-only ignored files: `.env`, `services/gateway/.env` (local `JWT_SECRET` rotated), `services/gateway/src/db/securityStateData.json` (gitignored).

---

## Actual Test Commands Executed & Detailed Output

### Command A: `node "...\scratch\independent_p2_verify.mjs"`
```text
=== 1. INDIVIDUAL UNAUTHENTICATED PROBES (25 ENDPOINTS) ===
UNAUTH | GET  | /api/roles                               | HTTP 401 | Not authorized, no token
UNAUTH | GET  | /api/auth/admin/employees                | HTTP 401 | Not authorized, no token
UNAUTH | GET  | /api/attendance                          | HTTP 401 | Not authorized, no token
UNAUTH | GET  | /api/attendance/report/consolidated      | HTTP 401 | Not authorized, no token
UNAUTH | GET  | /api/subjects                            | HTTP 401 | Not authorized, no token
UNAUTH | GET  | /api/timetable                           | HTTP 401 | Not authorized, no token
UNAUTH | GET  | /api/feedback/admin/all                  | HTTP 401 | Not authorized, no token
UNAUTH | GET  | /api/reports/daily                       | HTTP 401 | Not authorized, no token
UNAUTH | GET  | /api/videos                              | HTTP 401 | Not authorized, no token
UNAUTH | GET  | /api/students                            | HTTP 401 | Not authorized, no token
UNAUTH | GET  | /api/fees/dashboard                      | HTTP 401 | Not authorized, no token
UNAUTH | GET  | /api/previous-balance                    | HTTP 401 | Not authorized, no token
UNAUTH | GET  | /api/promotion/class-summary             | HTTP 401 | Not authorized, no token
UNAUTH | GET  | /api/leaves/requests                     | HTTP 401 | Not authorized, no token
UNAUTH | GET  | /api/student-attendance/dashboard        | HTTP 401 | Not authorized, no token
UNAUTH | GET  | /api/settings                            | HTTP 401 | Not authorized, no token
UNAUTH | GET  | /api/dashboard/admin                     | HTTP 401 | Not authorized, no token
UNAUTH | GET  | /api/ai-assistant/settings               | HTTP 401 | Not authorized, no token
UNAUTH | GET  | /api/teacher-work/admin/overview         | HTTP 401 | Not authorized, no token
UNAUTH | GET  | /api/examination/types                   | HTTP 401 | Not authorized, no token
UNAUTH | GET  | /api/online-exam/exams                   | HTTP 401 | Not authorized, no token
UNAUTH | GET  | /api/paper/history                       | HTTP 401 | Not authorized, no token
UNAUTH | GET  | /api/study-materials                     | HTTP 401 | Not authorized, no token
UNAUTH | POST | /api/auth/face-login                     | HTTP 403 | Direct passwordless face-login is disabled for security. Please authenticate using your credentials.
UNAUTH | GET  | /api/auth/settings                       | HTTP 200 | keys=schoolName,schoolLogo,logoSubtext,academicYear,board,face_auth_enabled,location_auth_enabled

=== 2. GRANULAR ROLE RESTRICTION PROBES ===
STUDENT | GET  | /api/roles                               | HTTP 403 | Access denied for role 'student'.
STUDENT | GET  | /api/auth/admin/employees                | HTTP 403 | Access denied for role 'student'.
STUDENT | GET  | /api/students                            | HTTP 403 | Access denied for role 'student'.
STUDENT | GET  | /api/fees/dashboard                      | HTTP 403 | Access denied for role 'student'.
STUDENT | GET  | /api/previous-balance                    | HTTP 403 | Access denied for role 'student'.
STUDENT | GET  | /api/promotion/class-summary             | HTTP 403 | Access denied for role 'student'.
STUDENT | GET  | /api/leaves/requests                     | HTTP 403 | Access denied for role 'student'.
STUDENT | GET  | /api/student-attendance/dashboard        | HTTP 403 | Access denied for role 'student'.
STUDENT | GET  | /api/attendance/report/consolidated      | HTTP 403 | Access denied for role 'student'.
STUDENT | GET  | /api/reports/daily                       | HTTP 403 | Access denied for role 'student'.
STUDENT | GET  | /api/ai-assistant/settings               | HTTP 403 | Forbidden. Admin privileges required.
STUDENT | GET  | /api/online-exam/exams                   | HTTP 403 | Access denied for role 'student'.
STUDENT | GET  | /api/paper/history                       | HTTP 403 | User role "student" is not authorized to access question paper management
STUDENT | PUT  | /api/settings                            | HTTP 403 | Access denied for role 'student'.
STUDENT | POST | /api/subjects                            | HTTP 403 | Access denied for role 'student'.
STUDENT | POST | /api/timetable                           | HTTP 403 | Access denied for role 'student'.
TEACHER | POST   | /api/roles                                              | HTTP 403 | Access denied for role 'teacher'.
TEACHER | DELETE | /api/auth/admin/employee/42d12f97-...                   | HTTP 403 | Access denied for role 'teacher'.
TEACHER | POST   | /api/auth/admin/employee/42d12f97-.../reset-password    | HTTP 403 | Access denied for role 'teacher'.
TEACHER | POST   | /api/auth/admin/direct-login                            | HTTP 403 | Access denied for role 'teacher'.
TEACHER | POST   | /api/auth/settings                                      | HTTP 403 | Access denied for role 'teacher'.
TEACHER | PUT    | /api/settings                                           | HTTP 403 | Access denied for role 'teacher'.
TEACHER | GET    | /api/reports/daily                                      | HTTP 403 | Access denied for role 'teacher'.
TEACHER | POST   | /api/promotion/execute                                  | HTTP 403 | Access denied for role 'teacher'.
TEACHER | GET    | /api/fees/dashboard                                     | HTTP 403 | Access denied for role 'teacher'.
TEACHER | GET    | /api/previous-balance                                   | HTTP 403 | Access denied for role 'teacher'.
TEACHER | GET    | /api/leaves/requests                                    | HTTP 403 | Access denied for role 'teacher'.
TEACHER | GET    | /api/ai-assistant/settings                              | HTTP 403 | Forbidden. Admin privileges required.
TEACHER | GET    | /api/teacher-work/admin/overview                        | HTTP 403 | Admin access required
PARENT | GET  | /api/students/defc2753-... (Student 12)                        | HTTP 403 | Access denied for this student record
PARENT | GET  | /api/fees/collection/student-details/defc2753-... (Student 12) | HTTP 403 | Access denied: You can only view fee records for your own registered student
PARENT | GET  | /api/promotion/student-history/defc2753-... (Student 12)       | HTTP 403 | Access denied for this student record
PARENT | GET  | /api/student-attendance/reports/student-history/VADM12-53490   | HTTP 403 | Access denied for this student attendance history
PARENT | GET  | /api/examination/my-marks?studentId=defc2753-... (Student 12)  | HTTP 403 | Access denied: You can only view examination results for your own linked student.
PARENT | GET  | /api/students/fb26f581-... (Own Student 10)                    | HTTP 200 | OK
ACCOUNTANT | POST | /api/roles                               | HTTP 403 | Access denied for role 'accountant'.
ACCOUNTANT | GET  | /api/auth/admin/employees                | HTTP 403 | Access denied for role 'accountant'.
ACCOUNTANT | POST | /api/auth/settings                       | HTTP 403 | Access denied for role 'accountant'.
ACCOUNTANT | PUT  | /api/settings                            | HTTP 403 | Access denied for role 'accountant'.
ACCOUNTANT | GET  | /api/ai-assistant/settings               | HTTP 403 | Forbidden. Admin privileges required.
ACCOUNTANT | POST | /api/auth/admin/direct-login             | HTTP 403 | Access denied for role 'accountant'.
ACCOUNTANT | POST | /api/promotion/execute                   | HTTP 403 | Access denied for role 'accountant'.
ACCOUNTANT | GET  | /api/fees/dashboard                      | HTTP 200 | OK

=== 4. MANDATORY PASSWORD CHANGE WORKFLOW TRACE ===
STEP1 Login w/ temp password | HTTP 200 | mustChangePassword=true
STEP2a Blocked non-exempt (/api/dashboard/teacher) | HTTP 403 | code=PASSWORD_CHANGE_REQUIRED | msg=Temporary password change required before accessing this resource.
STEP2b Exempt (/api/auth/me) | HTTP 200 | mustChangePassword=true
STEP3 Change password | HTTP 200 | mustChangePassword=false | newToken=true
STEP4 Old temp token invalidated | HTTP 401 | Session expired or revoked. Please log in again.
STEP5 Fresh login after update | login=200, mustChangePassword=false, dashboard=200

=== 5. CROSS-ACCOUNT PRIVATE UPLOAD ISOLATION ===
UPLOAD | unauth -> expenses                                 | HTTP 401
UPLOAD | student10 -> expenses                              | HTTP 403
UPLOAD | teacher -> expenses                                | HTTP 403
UPLOAD | accountant -> expenses                             | HTTP 200
UPLOAD | student10 -> resources                             | HTTP 403
UPLOAD | student10 -> study-materials                       | HTTP 403
UPLOAD | student10 -> employee_docs                         | HTTP 403
UPLOAD | student10 (Class 10) -> Class 12 Live Exam Paper   | HTTP 403
UPLOAD | student12 (Class 12) -> Class 12 Live Exam Paper   | HTTP 200
UPLOAD | teacher -> Class 12 Live Exam Paper                | HTTP 200
UPLOAD | student10 (?token=) -> Class 12 Live Exam Paper    | HTTP 403
```

### Command B: `node services/gateway/scripts/testPhase2Security.mjs`
- Result: **`17/17` test groups passed (`0` failed, `0` skipped), encompassing 132 individual security & functional sub-assertions.**

### Command C: `node services/gateway/scripts/testOnlineExamE2E.mjs`
- Result: **`ALL TESTS A–G PASSED WITH ZERO FAILURES`** (`10`, `50`, `100`, `200` simultaneous student load tiers at `100%` submission success rate, `0%` error rate).

### Command D: `node --check` & `npm --prefix apps/web run build`
- `Syntax failures: 0` across `services/gateway/server.js` and all `src/**/*.js`.
- `vite build`: `✓ 1690 modules transformed` in `8.25s`, `0` errors.

---

## Remaining Security Risks Identified During Independent Verification
1. **`LoginPage.jsx` Mode 2 (`Face ID`) & Mode 3 (`QR Code`) UI Conflict:** `LoginPage.jsx` (`line 343`) calls `POST /api/auth/face-login`, which now returns `403` after removing the hardcoded Admin bypass. Until real biometric/QR credential verification backed by `User.face_embeddings` and the Python AI service is enabled (or those two UI tabs are removed/hidden), passwordless Face ID/QR login from the login page will error with `403`. *(Second-factor post-password `verify-face` works normally.)*
2. **Pre-Start Window Field Typo in `uploadSecurity.js:95`:** `protectPrivateUploads` checks `exam.startTime` instead of Prisma column `exam.startDateTime` when deciding whether a `PUBLISHED` exam paper PDF can be opened by an eligible student in that class. Consequently, a student in the target class could open the raw PDF URL as soon as an exam reaches `PUBLISHED` before `startDateTime` (live exam `/start` & `/lobby` endpoints still strictly block before `startDateTime`).
3. **`GET /api/summary/:id` Missing Ownership Check:** While `PUT` and `DELETE /api/summary/:id` verify `existing.userId === req.user.id`, `GET /api/summary/:id` (`summaryRoutes.js:346`) checks `protect` only without enforcing owner/admin check on `summary.userId`.
4. **In-Memory `/uploads/*` Query-Token Delivery:** For browser `<a>`/`<iframe>` compatibility (`getSecureUploadUrl`), query `?token=` is accepted by `protectPrivateUploads`. Passing a full session JWT in query URLs can appear in reverse-proxy logs; moving to short-lived single-purpose download tokens is recommended before production hardening.
5. **Legacy `plain_password` Columns & Production `JWT_SECRET` Rotation:** Columns remain in PostgreSQL (`schema.prisma`) until an approved migration clears/drops them, and the production `.env` `JWT_SECRET` must be rotated to >=32 random characters prior to deployment.
6. **Headless Browser UI Tests Not Run:** Frontend guards (`ProtectedRoute.jsx`, `AdminPage.jsx`) were verified by source inspection and production `vite build`, not headless browser interaction (per `AGENTS.md` strict no-screenshot policy).

---

## Database & School Records Preservation Confirmation
Final PostgreSQL verification immediately after cleanup:
`{"users":1,"teachers":0,"students":0,"roles":5,"classes":13,"auditLogs":0}`  
Confirmed identical to the Phase 1 clean baseline (`users: 1`, `teachers: 0`, `students: 0`, `classes: 13`, `roles: 5`) with all pre-existing JSON stores and upload fixtures intact.
