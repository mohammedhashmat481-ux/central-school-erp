# QELVORA SCHOOL ERP — PHASE 2.1 FINAL FIX & VERIFICATION REPORT

**Project:** QELVORA School ERP (Single-School Architecture — `dev_inkedu-main`)  
**Phase:** Phase 2.1 Final Security & Functional Fixes  
**Date:** 2026-12-18  
**Deployment Status:** Local verification only (NOT pushed to Git, NOT deployed to production, NO Prisma migrations run)

---

## 1. Exact Files Modified & Created in Phase 2.1

### Files Modified in Phase 2.1
1. `apps/web/src/pages/LoginPage.jsx` — Disabled passwordless Face ID and QR Scan quick-login tabs, added temporary-unavailability explanatory notice, removed `faceLogin` call path while keeping credential login, post-password `verifyFace` (`step === 'face-verify'`), and attendance face verification intact.
2. `services/gateway/src/middleware/uploadSecurity.js` — Fixed student `online_exams` PDF/file authorization to use Prisma fields `exam.startDateTime` and `exam.endDateTime`, `paperVerificationStatus === 'APPROVED'`, `status` in `['PUBLISHED', 'ACTIVE', 'LIVE']`, and `resolveAuthenticatedStudent` + `isStudentEligibleForExam`.
3. `services/gateway/src/routes/summaryRoutes.js` — Enforced consistent `canAccessSummary(user, summaryRecord)` ownership (`record.userId === userId`) or `admin`/`principal` access across `GET /api/summary/:id`, `PUT /api/summary/:id`, and `DELETE /api/summary/:id`, plus strict `userId` filtering on `GET /api/summary/history`.
4. `services/gateway/src/db/securityStateStore.js` — Upgraded runtime security state store with SHA-256 `_meta.checksum` integrity verification, dual atomic primary + `.bak` persistence (`securityStateData.json` and `securityStateData.json.bak`), fail-closed `globalRevokedBeforeMs` recovery when missing or corrupted with existing DB users, `isTokenIssuedBeforeInvalidation(userId, iat, iatMs)` sub-second + second precision checks, `createSecurityStateStore({ stateFilePath })`, and PostgreSQL `SecurityAuditLog` reconciliation (`syncSecurityStateWithDatabase`, `reconcileUserSecurityFromDb`).
5. `services/gateway/src/middleware/authMiddleware.js` — Added `reconcileUserSecurityFromDb(prisma, dbUser.id)` on auth cache miss before validating `isTokenIssuedBeforeInvalidation(decoded.id, decoded.iat, decoded.iatMs)`.
6. `services/gateway/server.js` — Calls `await syncSecurityStateWithDatabase(prisma)` during server startup (`server.listen`) without clearing existing security state.
7. `services/gateway/src/routes/authRoutes.js` — Embedded millisecond `iatMs: Date.now()` in `generateToken`, invoked `reconcileUserSecurityFromDb` during `/login`, and recorded durable `USER_PASSWORD_CHANGED` / `USER_LOGOUT` `SecurityAuditLog` events with `targetUser=<userId>`.
8. `services/gateway/src/routes/adminRoutes.js` — Embedded `iatMs: Date.now()` in `direct-login` tokens and recorded durable `ADMIN_ACCOUNT_DISABLED` / `ADMIN_PASSWORD_SET` / `ADMIN_ROLE_CHANGED` `SecurityAuditLog` events (`targetUser=<id>`).
9. `.gitignore` — Updated ignore pattern to `services/gateway/src/db/securityStateData.json*` to cover `.bak` and `.corrupt.*` mirrors.
10. `services/gateway/scripts/testPhase2Security.mjs` — Extended cleanup block to delete `ADMIN_ACCOUNT_DISABLED` / `USER_PASSWORD_CHANGED` `SecurityAuditLog` rows created for isolated `createdUserIds` test accounts.

### Files Created in Phase 2.1
1. `services/gateway/scripts/testPhase2_1Verification.mjs` — Isolated Phase 2.1 verification suite covering logins, Face/QR UI & API behavior, exam PDF access windows and eligibility, summary IDOR, token revocation, and security-state corruption/missing/stale-backup recovery.
2. `docs/QELVORA_PHASE_2_1_FINAL_FIX_REPORT.md` — This final Phase 2.1 report.

*(Note: Uncommitted Phase 2 security edits across 24 additional files remain in the local working tree awaiting Phase 2/2.1 commit approval and are excluded from production deployment.)*

---

## 2. Root Cause of Each Confirmed Issue

### Issue 1: Face ID and QR Login UI Broken Against Hardened Backend
- **Root Cause:** `apps/web/src/pages/LoginPage.jsx` exposed `Face ID` and `QR Scan` tabs whose submission handler called `POST /api/auth/face-login`. After Phase 2 hardened `/api/auth/face-login` to return HTTP `403` because passwordless biometric login lacked cryptographic credential binding and previously allowed unauthenticated Admin access, end users clicking those tabs hit a hard `403` error.

### Issue 2: Online Exam PDF Date Validation Mismatch
- **Root Cause:** `services/gateway/src/middleware/uploadSecurity.js` referenced a non-existent Prisma property (`exam.startTime`) while querying `OnlineExam` records (`services/gateway/prisma/schema.prisma` defines `startDateTime` and `endDateTime`). As a result, date/window checks could evaluate against `undefined`, and class/section/student assignment rules needed to share the exact lifecycle logic used by exam endpoints.

### Issue 3: `GET /api/summary/:id` IDOR Vulnerability
- **Root Cause:** In `services/gateway/src/routes/summaryRoutes.js`, `PUT /api/summary/:id` and `DELETE /api/summary/:id` verified record ownership, whereas `GET /api/summary/:id` only checked authentication (`protect`). Any authenticated teacher or student could fetch another user's private summary by substituting its `id` parameter.

### Issue 4: Fragile File-Only Security Runtime State
- **Root Cause:** Token revocation (`tokensInvalidatedAfter`), `tokenVersions`, and mandatory password-reset flags (`mustChangePassword`) lived only in `services/gateway/src/db/securityStateData.json`. If `securityStateData.json` went missing (e.g., fresh container without volume mount), got corrupted on disk, or was overwritten by an older backup snapshot:
  - Previously invalidated JWTs could be accepted again.
  - Pending `mustChangePassword` enforcement for admin-reset temporary passwords could silently clear.
  - Sub-second revocations could miss `iat` second-granularity checks if `iatMs` was absent.

---

## 3. Fixes Implemented

1. **Face ID & QR Login UI (`apps/web/src/pages/LoginPage.jsx`)**
   - Passwordless `Face ID` and `QR Scan` login buttons are visibly disabled in the login mode selector, and an explicit banner explains they are temporarily unavailable pending secure hardware-bound credential binding.
   - Removed the broken `faceLogin` call path from `LoginPage.jsx` while keeping credential login (`POST /api/auth/login`), optional post-password `verifyFace` (`step === 'face-verify'`), and staff/student attendance biometric endpoints untouched.

2. **Online Exam PDF Access & Date Validation (`services/gateway/src/middleware/uploadSecurity.js`)**
   - For `online_exams`, authorized school staff (`admin`, `principal`, `teacher`) retain direct preview access.
   - For `student` tokens, middleware queries `prisma.onlineExam` matching `questionPaperUrl` ending with the requested filename, `paperVerificationStatus: 'APPROVED'`, and `status: { in: ['PUBLISHED', 'ACTIVE', 'LIVE'] }`.
   - Reuses `resolveAuthenticatedStudent(prisma, req)` and `isStudentEligibleForExam(identity.student, exam, { isStaffPreview: false })` from `examLifecycleService.js` to validate active student identity, class/section, and per-student assignments.
   - Enforces `exam.startDateTime` (`now < startDateTime` → `403`) and `exam.endDateTime` (`now > endDateTime` → `403`).

3. **Consistent Summary Ownership (`services/gateway/src/routes/summaryRoutes.js`)**
   - Added unified `canAccessSummary(user, summaryRecord)` helper permitting only the record creator (`summaryRecord.userId === user.id`) or `admin` / `principal` roles.
   - Enforced `canAccessSummary` consistently across `GET /api/summary/:id`, `PUT /api/summary/:id`, and `DELETE /api/summary/:id` (returning `403` for unauthorized access, including orphan `userId: null` records accessed by non-admin/non-principal users), alongside strict `userId` scoping on `GET /api/summary/history`.

4. **Resilient Security Runtime State (`securityStateStore.js`, `authMiddleware.js`, `server.js`, `authRoutes.js`, `adminRoutes.js`)**
   - Stored dual SHA-256 checksummed state files (`securityStateData.json` and `securityStateData.json.bak` with `schemaVersion: 2`) using atomic writes without altering or wiping existing production `tokenVersions`.
   - Implemented startup PostgreSQL reconciliation (`syncSecurityStateWithDatabase(prisma)`) and per-user auth cache-miss reconciliation (`reconcileUserSecurityFromDb(prisma, userId)`) reading durable `SecurityAuditLog` events (`ADMIN_PASSWORD_RESET`, `ADMIN_PASSWORD_SET`, `USER_PASSWORD_CHANGED`, `USER_LOGOUT`, `ADMIN_ACCOUNT_DISABLED`, `ADMIN_ROLE_CHANGED`).
   - Added `iatMs` millisecond timestamp checks alongside second-level `iat` in `isTokenIssuedBeforeInvalidation(userId, iat, iatMs)`.
   - Configured fail-closed recovery (`globalRevokedBeforeMs`) whenever state files are missing while DB users already exist, or when both primary and `.bak` files fail validation.

---

## 4. Before-and-After Test Results

### Before Phase 2.1 Fixes
- **Face/QR UI:** `LoginPage.jsx` rendered clickable Face ID and QR Scan buttons wired to `POST /api/auth/face-login`, resulting in HTTP `403` errors upon submission.
- **Exam PDF Date Guard:** `uploadSecurity.js` checked `exam.startTime` (`undefined` on Prisma `OnlineExam`), failing to enforce `startDateTime` / `endDateTime` windows against the database schema.
- **Summary Endpoint:** `GET /api/summary/:id` lacked ownership verification, allowing cross-user reads of private summaries.
- **Runtime Security State:** Single un-checksummed JSON file without `.bak` mirror, DB audit reconciliation, or fail-closed recovery on missing/corrupted state.

### After Phase 2.1 Fixes (All Commands Re-Run Against Live `http://127.0.0.1:8020`)

| Check / Suite | Command | Result | Verified Observed Evidence |
| :--- | :--- | :--- | :--- |
| **Backend Syntax Checks** | `node --check` on gateway JS files | **PASS (0 errors)** | `Syntax failures: 0` |
| **Frontend Production Build** | `npm --prefix apps/web run build` (`vite build`) | **PASS** | `✓ 1690 modules transformed`, `✓ built in 10.38s` |
| **Phase 2.1 Verification Suite** | `node services/gateway/scripts/testPhase2_1Verification.mjs` | **PASS (6/6)** | `[Login]`, `[Face-QR]` (`uiClean=true, faceLogin=403, verifyFace=200, attFaceStaff=503`), `[ExamPDF]` (`future=403, activeOk=200, wrongSec=403, expired=403, tgtA=200, tgtB=403`), `[SummaryIDOR]` (`ownerGet=200, otherGet=403, stuGet=403, adminGet=200, orphanTch2=403`), `[Revocation]` (`logout=401, reset=401, gate=403, chg=200, reused=401`), `[StateResilience]` (`bak=true, corruptFailClosed=true, missingDbSync=true, staleReconcile=true`) |
| **Phase 2 Security Regression Suite** | `node services/gateway/scripts/testPhase2Security.mjs` | **PASS (17/17)** | All 17 security & role workflow checks passed (`Config`, `Section9`, `Security-1`..`Security-14/Reg`); DB audit logs cleaned |
| **Online Exam E2E & Load Suite** | `node services/gateway/scripts/testOnlineExamE2E.mjs` | **PASS (Tests A–G)** | Tests A1, A2, B, C, D, E, F & Test G (10, 50, 100, 200 concurrent students: `submissionSuccessRate: 100%`, `errorRate: 0%`) all passed |
| **Live Server Restart Persistence Test** | Triggered `nodemon` restart of `server.js` after admin password reset | **PASS** | Gateway restarted (`BeforeRestartUptime: 237s` → `AfterRestartUptime: 5s`): `AfterRestartPreTokenStatus: 401`, `AfterRestartTempLogin: 200 mustChangePassword: true`, `AfterRestartGatedEndpoint: 403 code: PASSWORD_CHANGE_REQUIRED`, `AfterRestartChangePw: 200 mustChangePassword: false` |
| **Live State File Integrity Check** | Inspected `securityStateStore.getSecurityStateStatus()` & JSON metadata | **PASS** | `mode: "primary_ok"`, `schemaVersion: 2`, valid SHA-256 `checksum`, `tokenVersionsKeysCount: 7`, matching `securityStateData.json` and `securityStateData.json.bak` (`795` bytes each) |

---

## 5. Security-State Recovery and Backup Behavior

### How Recovery Works in Each Failure Mode
1. **Primary `securityStateData.json` corrupted or tampered (checksum/JSON mismatch):**
   - `securityStateStore.js` quarantines the invalid file, loads `securityStateData.json.bak`, verifies its SHA-256 `_meta.checksum`, restores the valid primary file, and preserves all revocations, `tokenVersions`, and `mustChangePassword` entries.
2. **Both `securityStateData.json` and `securityStateData.json.bak` corrupted:**
   - Fails closed: resets in-memory runtime state safely and sets `globalRevokedBeforeMs = Date.now()`, forcing all previously issued JWTs to re-authenticate against DB + `SecurityAuditLog` reconciliation.
3. **`securityStateData.json` missing while PostgreSQL already has user accounts (`syncSecurityStateWithDatabase`):**
   - Detects existing DB users alongside missing runtime state (`missingRecoveredFailClosed`), sets `globalRevokedBeforeMs = Date.now()` to block replay of older JWTs, and replays PostgreSQL `SecurityAuditLog` events (`ADMIN_PASSWORD_RESET`, `USER_PASSWORD_CHANGED`, `USER_LOGOUT`, etc.) to rebuild pending `mustChangePassword` gates and per-user invalidation timestamps.
4. **Old/stale backup of `securityStateData.json` restored after a recent password reset or logout:**
   - On server startup (`syncSecurityStateWithDatabase`) and cache-miss authentication (`reconcileUserSecurityFromDb`), `SecurityAuditLog` timestamps are merged forward via monotonic max (`Math.max`), ensuring newer DB-recorded revocations and pending password-reset flags override older state snapshots.

### Backup & Restoration Procedures
- **What Must Be Backed Up Together:**
  1. PostgreSQL database (`pg_dump`), including `SecurityAuditLog`.
  2. Runtime security state files: `services/gateway/src/db/securityStateData.json` and `services/gateway/src/db/securityStateData.json.bak`.
  3. Uploaded files under `services/gateway/uploads/` and JSON/Mongo stores.
- **Safe Restoration Steps:**
  1. Stop the Gateway service before restoring files or database dumps.
  2. Restore the PostgreSQL backup first (ensuring `SecurityAuditLog` is current).
  3. Copy both `securityStateData.json` and `securityStateData.json.bak` from the matching backup snapshot. (If restoring only the database without matching JSON files, leave `securityStateData.json` absent rather than restoring a stale one so startup reconciliation fails closed and rebuilds state from `SecurityAuditLog`.)
  4. Start the Gateway service and confirm startup logs show database connection and `syncSecurityStateWithDatabase` completion (`mode: "primary_ok"` or safe recovery without errors).

---

## 6. Failed, Skipped, and Blocked Tests

- **Failed Tests:** `0` across `node --check`, `vite build`, `testPhase2_1Verification.mjs` (6/6), `testPhase2Security.mjs` (17/17), `testOnlineExamE2E.mjs` (A–G), and live Gateway restart persistence verification.
- **Service Dependency Observation (`attFaceStaff=503`):** During `[Face-QR]` in `testPhase2_1Verification.mjs`, `POST /api/attendance/face-recognize` returned `503` because the Python AI microservice (`services/ai`) is not launched by Node-only test execution; this confirms authentication & role middleware still allow authorized staff requests through to the attendance AI proxy without rejecting legitimate staff.
- **Not Executed / Out of Scope:** Interactive browser UI clicking via headless Playwright was not executed (`LoginPage.jsx` verified via static source checks in `testPhase2_1Verification.mjs` + `vite build`); MongoDB Expense service and Python AI microservice end-to-end execution were not targeted in this Phase 2.1 scope.

---

## 7. Database Record Preservation Confirmation

Post-testing PostgreSQL row counts were verified directly against Prisma and match the untouched pre-test baseline:

```json
{
  "users": 1,
  "teachers": 0,
  "students": 0,
  "roles": 5,
  "classes": 13,
  "auditLogs": 0,
  "onlineExams": 0,
  "topicSummaries": 0
}
```

- Existing `services/gateway/src/db/securityStateData.json` runtime state was **not** deleted or reset (`tokenVersionsKeysCount: 7` preserved).
- Zero tables were truncated, zero migrations were run, and zero legacy columns (`plain_password`, etc.) were altered.

---

## 8. Remaining Risks & Pre-Production Requirements

1. **Uncommitted Phase 2 & 2.1 Security Changes:** All security and bug fixes remain local only until reviewed, committed, and explicitly approved for deployment.
2. **Legacy Data Migration (Deferred by Instruction):** `User.plain_password` and `Teacher.plain_password` schema columns remain untouched per Phase 2 instructions; removing them cleanly requires an approved DB backup + Prisma migration in a future phase.
3. **Production Environment Secrets & Persistent Volumes:** Before production deployment on VPS (`Docker Compose`), ensure a strong ≥32-char `JWT_SECRET` is configured in `.env` and `services/gateway/src/db/` (or dedicated state volume) is mounted persistently alongside PostgreSQL backups.
4. **Python AI Service Integration Check:** Attendance face recognition UI/endpoints should be re-verified alongside the running `services/ai` container during full integration testing in Phase 3.
5. **Pre-Existing Orphan Test File:** One older test PDF (`1797595639201_E2E_1797595638369_physics.pdf`, from an earlier run prior to Phase 2.1) exists in `services/gateway/uploads/online_exams/` on local disk and can be cleaned up before packaging if desired.
