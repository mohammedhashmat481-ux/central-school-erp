import 'dotenv/config';
import fs from 'fs';
import os from 'os';
import path from 'path';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { fileURLToPath } from 'url';
import { prisma } from '../src/db/prisma.js';
import { getJwtSecret } from '../src/config/jwt.js';
import { clearPasswordResetRequired, createSecurityStateStore } from '../src/db/securityStateStore.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BASE_URL = process.env.TEST_BASE_URL || 'http://127.0.0.1:8020';

const results = [];
const createdUserIds = [];
const createdTeacherIds = [];
const createdStudentIds = [];
const createdExamIds = [];
const createdSummaryIds = [];
const createdAuditIds = [];
const createdFiles = [];
const tempDirs = [];

function record(category, name, passed, details = '') {
  results.push({ category, name, passed: Boolean(passed), details });
  console.log(`[${passed ? 'PASS' : 'FAIL'}] [${category}] ${name}${details ? ` — ${details}` : ''}`);
  if (!passed) process.exitCode = 1;
}

async function req(method, endpoint, { token, body } = {}) {
  const headers = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;
  let payload;
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const r = await fetch(`${BASE_URL}${endpoint}`, { method, headers, body: payload });
  const text = await r.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: r.status, data };
}

async function waitForServer(maxAttempts = 25) {
  for (let i = 0; i < maxAttempts; i++) {
    try {
      const r = await fetch(`${BASE_URL}/api/auth/health`);
      if (r.ok) return true;
    } catch {}
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`Gateway at ${BASE_URL} did not become healthy`);
}

async function run() {
  console.log(`\n=== QELVORA PHASE 2.1 REGRESSION & VERIFICATION SUITE (${BASE_URL}) ===\n`);
  await waitForServer();

  const ts = Date.now();
  const pwd = 'Verify21#Password';
  const pwdHash = await bcrypt.hash(pwd, 10);

  const mkUser = async (name, email, role) => {
    const u = await prisma.user.create({
      data: { name, email, password_hash: pwdHash, plain_password: null, role, skip_face: true, skip_location: true, isActive: true }
    });
    createdUserIds.push(u.id);
    return u;
  };

  const adminU = await mkUser('P21 Admin', `p21_admin_${ts}@test.local`, 'admin');
  const prinU = await mkUser('P21 Principal', `p21_prin_${ts}@test.local`, 'principal');
  const tch1U = await mkUser('P21 Teacher1', `p21_tch1_${ts}@test.local`, 'teacher');
  const tch2U = await mkUser('P21 Teacher2', `p21_tch2_${ts}@test.local`, 'teacher');
  const accU = await mkUser('P21 Accountant', `p21_acc_${ts}@test.local`, 'accountant');
  const stu10AU = await mkUser('P21 Stu10A', `p21_stu10a_${ts}@test.local`, 'student');
  const stu10BU = await mkUser('P21 Stu10B', `p21_stu10b_${ts}@test.local`, 'student');
  const parU = await mkUser('P21 Parent', `p21_par_${ts}@test.local`, 'parent');

  const tch1Profile = await prisma.teacher.create({
    data: { userId: tch1U.id, employeeId: `P21T_${String(ts).slice(-5)}`, name: 'P21 Teacher1', email: tch1U.email, designation: 'Teacher', plain_password: null }
  });
  createdTeacherIds.push(tch1Profile.id);

  const stu10A = await prisma.student.create({
    data: { studentId: `P21S10A-${String(ts).slice(-5)}`, name: 'P21 Student 10A', standard: '10th', section: 'A', rollNumber: '101', email: stu10AU.email, parentName: 'P21 Parent', parentEmail: parU.email, userId: stu10AU.id }
  });
  const stu10B = await prisma.student.create({
    data: { studentId: `P21S10B-${String(ts).slice(-5)}`, name: 'P21 Student 10B', standard: '10th', section: 'B', rollNumber: '102', email: stu10BU.email, parentName: 'Other Guard', parentEmail: `other_${ts}@test.local`, userId: stu10BU.id }
  });
  createdStudentIds.push(stu10A.id, stu10B.id);

  const login = async (email, password = pwd) => {
    const r = await req('POST', '/api/auth/login', { body: { email, password } });
    return { status: r.status, token: r.data?.access_token || r.data?.token, data: r.data };
  };

  // 1. All 6 Role Logins
  const lAdmin = await login(adminU.email);
  const lPrin = await login(prinU.email);
  const lTch1 = await login(tch1U.email);
  const lTch2 = await login(tch2U.email);
  const lAcc = await login(accU.email);
  const lStu10A = await login(stu10AU.email);
  const lStu10B = await login(stu10BU.email);
  const lPar = await login(parU.email);
  record('Login', 'Admin, Principal, Teacher, Accountant, Student & Parent logins succeed',
    Boolean(lAdmin.token && lPrin.token && lTch1.token && lTch2.token && lAcc.token && lStu10A.token && lStu10B.token && lPar.token));

  // 2. Face ID / QR Login UI & Attendance Face Verification Checks
  const loginPageSrc = fs.readFileSync(path.resolve(__dirname, '../../../apps/web/src/pages/LoginPage.jsx'), 'utf8');
  const faceLoginUiClean = !loginPageSrc.includes('faceLogin(') &&
    loginPageSrc.includes('Passwordless Face ID &amp; QR quick-login are temporarily unavailable') &&
    loginPageSrc.includes('verifyFace(');
  const faceLoginBlocked = await req('POST', '/api/auth/face-login', { body: { user_id: adminU.id } });
  const verifyFaceOk = await req('POST', '/api/auth/verify-face', { token: lTch1.token, body: {} });
  const attFaceStuDenied = await req('POST', '/api/attendance/verify-face', { token: lStu10A.token, body: {} });
  const attFaceStaffReachable = await req('POST', '/api/attendance/verify-face', { token: lTch1.token, body: { current_image: 'invalid' } });
  const stuAttFaceDenied = await req('POST', '/api/student-attendance/face-recognize', { token: lStu10A.token, body: {} });
  record('Face-QR', 'Face/QR quick-login safely disabled in UI & API (403); post-login verify-face (200) & staff attendance face checks preserved',
    faceLoginUiClean &&
    faceLoginBlocked.status === 403 &&
    verifyFaceOk.status === 200 &&
    attFaceStuDenied.status === 403 &&
    [200, 400, 503].includes(attFaceStaffReachable.status) &&
    stuAttFaceDenied.status === 403,
    `uiClean=${faceLoginUiClean}, faceLogin=${faceLoginBlocked.status}, verifyFace=${verifyFaceOk.status}, attFaceStaff=${attFaceStaffReachable.status}`);

  // 3. Exam PDF Access Restrictions & Date Validation (Before, During, After, Targeted Assignment, Wrong Class)
  const uploadsRoot = process.env.UPLOADS_DIR ? path.resolve(process.env.UPLOADS_DIR) : path.resolve(__dirname, '../uploads');
  const mkExamFile = (name, content) => {
    const abs = path.join(uploadsRoot, 'online_exams', name);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, 'utf8');
    createdFiles.push(abs);
    return `/uploads/online_exams/${name}`;
  };

  const urlFuture = mkExamFile(`p21_future_${ts}.txt`, 'FUTURE_PAPER');
  const urlActive = mkExamFile(`p21_active_${ts}.txt`, 'ACTIVE_PAPER');
  const urlExpired = mkExamFile(`p21_expired_${ts}.txt`, 'EXPIRED_PAPER');
  const urlAssigned = mkExamFile(`p21_assigned_${ts}.txt`, 'TARGETED_PAPER');

  const futureExam = await prisma.onlineExam.create({
    data: {
      examCode: `P21FUT-${String(ts).slice(-5)}`, title: 'Future Exam', subject: 'Math', standard: '10th', section: 'A',
      durationMinutes: 60, status: 'PUBLISHED', paperVerificationStatus: 'APPROVED', questionPaperUrl: urlFuture,
      startDateTime: new Date(Date.now() + 3600_000), endDateTime: new Date(Date.now() + 7200_000)
    }
  });
  const activeExam = await prisma.onlineExam.create({
    data: {
      examCode: `P21ACT-${String(ts).slice(-5)}`, title: 'Active Exam', subject: 'Math', standard: '10th', section: 'A',
      durationMinutes: 60, status: 'PUBLISHED', paperVerificationStatus: 'APPROVED', questionPaperUrl: urlActive,
      startDateTime: new Date(Date.now() - 60_000), endDateTime: new Date(Date.now() + 3600_000)
    }
  });
  const expiredExam = await prisma.onlineExam.create({
    data: {
      examCode: `P21EXP-${String(ts).slice(-5)}`, title: 'Expired Exam', subject: 'Math', standard: '10th', section: 'A',
      durationMinutes: 60, status: 'PUBLISHED', paperVerificationStatus: 'APPROVED', questionPaperUrl: urlExpired,
      startDateTime: new Date(Date.now() - 7200_000), endDateTime: new Date(Date.now() - 60_000)
    }
  });
  const targetedExam = await prisma.onlineExam.create({
    data: {
      examCode: `P21TGT-${String(ts).slice(-5)}`, title: 'Targeted Exam', subject: 'Math', standard: '10th', section: 'All',
      durationMinutes: 60, status: 'ACTIVE', paperVerificationStatus: 'APPROVED', questionPaperUrl: urlAssigned,
      startDateTime: new Date(Date.now() - 60_000), endDateTime: new Date(Date.now() + 3600_000),
      assignments: { create: [{ studentId: stu10A.id, standard: '10th', section: 'A' }] }
    }
  });
  createdExamIds.push(futureExam.id, activeExam.id, expiredExam.id, targetedExam.id);

  const pFutureStu = await req('GET', urlFuture, { token: lStu10A.token });
  const pActiveStuOk = await req('GET', urlActive, { token: lStu10A.token });
  const pActiveWrongSec = await req('GET', urlActive, { token: lStu10B.token });
  const pActiveTchOk = await req('GET', urlActive, { token: lTch1.token });
  const pExpiredStu = await req('GET', urlExpired, { token: lStu10A.token });
  const pTargetStuA = await req('GET', urlAssigned, { token: lStu10A.token });
  const pTargetStuB = await req('GET', urlAssigned, { token: lStu10B.token });

  record('ExamPDF', 'Enforces startDateTime, endDateTime, class/section & student assignment rules',
    pFutureStu.status === 403 &&
    pActiveStuOk.status === 200 &&
    pActiveWrongSec.status === 403 &&
    pActiveTchOk.status === 200 &&
    pExpiredStu.status === 403 &&
    pTargetStuA.status === 200 &&
    pTargetStuB.status === 403,
    `future=${pFutureStu.status}, activeOk=${pActiveStuOk.status}, wrongSec=${pActiveWrongSec.status}, expired=${pExpiredStu.status}, tgtA=${pTargetStuA.status}, tgtB=${pTargetStuB.status}`);

  // 4. Summary Ownership / IDOR across GET, PUT, DELETE
  const privSum = await prisma.topicSummary.create({
    data: { userId: tch1U.id, standard: '10th', subject: 'Physics', topic: 'Optics', title: 'Private Optics', summary: 'Teacher1 private notes' }
  });
  const orphanSum = await prisma.topicSummary.create({
    data: { userId: null, standard: '10th', subject: 'Chemistry', topic: 'Acids', title: 'Orphan Legacy', summary: 'Null owner summary' }
  });
  createdSummaryIds.push(privSum.id, orphanSum.id);

  const sumOwnerGet = await req('GET', `/api/summary/${privSum.id}`, { token: lTch1.token });
  const sumOtherTchGet = await req('GET', `/api/summary/${privSum.id}`, { token: lTch2.token });
  const sumStuGet = await req('GET', `/api/summary/${privSum.id}`, { token: lStu10A.token });
  const sumOtherTchPut = await req('PUT', `/api/summary/${privSum.id}`, { token: lTch2.token, body: { title: 'Tampered' } });
  const sumOtherTchDel = await req('DELETE', `/api/summary/${privSum.id}`, { token: lTch2.token });
  const sumAdminGet = await req('GET', `/api/summary/${privSum.id}`, { token: lAdmin.token });
  const sumPrinGet = await req('GET', `/api/summary/${privSum.id}`, { token: lPrin.token });
  const sumOrphanTch2 = await req('GET', `/api/summary/${orphanSum.id}`, { token: lTch2.token });
  const sumOrphanAdmin = await req('GET', `/api/summary/${orphanSum.id}`, { token: lAdmin.token });
  const sumOwnerPut = await req('PUT', `/api/summary/${privSum.id}`, { token: lTch1.token, body: { title: 'Updated Optics' } });
  const sumOwnerDel = await req('DELETE', `/api/summary/${privSum.id}`, { token: lTch1.token });

  record('SummaryIDOR', 'Consistent ownership & Admin/Principal authorization across GET, PUT, DELETE /api/summary/:id',
    sumOwnerGet.status === 200 &&
    sumOtherTchGet.status === 403 &&
    sumStuGet.status === 403 &&
    sumOtherTchPut.status === 403 &&
    sumOtherTchDel.status === 403 &&
    sumAdminGet.status === 200 &&
    sumPrinGet.status === 200 &&
    sumOrphanTch2.status === 403 &&
    sumOrphanAdmin.status === 200 &&
    sumOwnerPut.status === 200 &&
    sumOwnerDel.status === 200,
    `ownerGet=${sumOwnerGet.status}, otherGet=${sumOtherTchGet.status}, stuGet=${sumStuGet.status}, adminGet=${sumAdminGet.status}, orphanTch2=${sumOrphanTch2.status}`);

  // 5. Token Revocation on Logout & Password Reset + Durable SecurityAuditLog Reconciliation
  await req('POST', '/api/auth/logout', { token: lTch2.token });
  const tch2AfterLogout = await req('GET', '/api/dashboard/teacher', { token: lTch2.token });
  const resetRes = await req('POST', `/api/auth/admin/employee/${tch1Profile.id}/reset-password`, { token: lAdmin.token, body: {} });
  const tempPwd = resetRes.data?.temporaryPassword;
  const tch1AfterReset = await req('GET', '/api/dashboard/teacher', { token: lTch1.token });
  const tempLogin = await login(tch1U.email, tempPwd);
  const preChangeGate = await req('GET', '/api/dashboard/teacher', { token: tempLogin.token });
  const chgRes = await req('POST', '/api/auth/change-password', { token: tempLogin.token, body: { old_password: tempPwd, new_password: 'FinalP21#Password' } });
  const postChangeDash = await req('GET', '/api/dashboard/teacher', { token: chgRes.data?.token });
  const oldTempReused = await req('GET', '/api/dashboard/teacher', { token: tempLogin.token });

  record('Revocation', 'Logout, Admin Reset, Mandatory Temp Password Gate & Audit Logs enforce revocation cleanly',
    tch2AfterLogout.status === 401 &&
    resetRes.status === 200 && Boolean(tempPwd) &&
    tch1AfterReset.status === 401 &&
    tempLogin.data?.mustChangePassword === true &&
    preChangeGate.status === 403 &&
    chgRes.status === 200 &&
    postChangeDash.status === 200 &&
    oldTempReused.status === 401,
    `logout=${tch2AfterLogout.status}, reset=${tch1AfterReset.status}, gate=${preChangeGate.status}, chg=${chgRes.status}, reused=${oldTempReused.status}`);

  // Collect created audit logs for cleanup AFTER testing DB reconciliation
  // 6. Isolated Security State Resilience Tests (Corrupt, Missing, Old Backup Restore — WITHOUT touching real securityStateData.json)
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qelvora-sec-test-'));
  tempDirs.push(tmpDir);
  const simStateFile = path.join(tmpDir, 'simState.json');

  // 6a: Write valid state for a test user -> corrupt primary -> verify auto-recovery from .bak preserves tokenVersion & mustChangePassword
  const storeA = createSecurityStateStore({ stateFilePath: simStateFile });
  storeA.markPasswordResetRequired('sim-user-1');
  storeA.incrementUserTokenVersion('sim-user-1');
  const expectedVer = storeA.getUserTokenVersion('sim-user-1');
  fs.writeFileSync(simStateFile, '{ CORRUPT_JSON !!!', 'utf8');
  const storeB = createSecurityStateStore({ stateFilePath: simStateFile });
  const recoveredFromBakOk = storeB.getUserTokenVersion('sim-user-1') === expectedVer &&
    storeB.isPasswordResetRequired('sim-user-1') === true &&
    storeB.getSecurityStateStatus().mode === 'restored_from_verified_backup';

  // 6b: Corrupt BOTH primary AND .bak -> verify fail-closed global revocation epoch blocks older tokens
  fs.writeFileSync(simStateFile, '{ BROKEN_PRIMARY', 'utf8');
  fs.writeFileSync(`${simStateFile}.bak`, '{ BROKEN_BACKUP', 'utf8');
  const storeC = createSecurityStateStore({ stateFilePath: simStateFile });
  const oldTimeSec = Math.floor((Date.now() - 10_000) / 1000);
  const corruptFailClosedOk = storeC.getSecurityStateStatus().mode === 'corrupt_fail_closed' &&
    storeC.isTokenIssuedBeforeInvalidation('sim-user-1', oldTimeSec) === true;

  // 6c: Missing primary AND missing .bak on existing populated DB + Stale backup restore reconciliation
  const missingFile = path.join(tmpDir, 'missingState.json');
  const freshUser = await mkUser('P21 MissingStateUser', `p21_ms_${ts}@test.local`, 'teacher');
  const freshTeacher = await prisma.teacher.create({
    data: { userId: freshUser.id, employeeId: `P21MS_${String(ts).slice(-4)}`, name: 'P21 MS', email: freshUser.email, designation: 'Teacher', plain_password: null }
  });
  createdTeacherIds.push(freshTeacher.id);
  await prisma.securityAuditLog.create({
    data: {
      userOrRole: adminU.email,
      action: 'ADMIN_PASSWORD_RESET',
      details: `Admin ${adminU.id} reset password for targetUser=${freshUser.id}`,
      ipAddress: '127.0.0.1'
    }
  });
  const preResetTokenTimeSec = Math.floor((Date.now() - 5000) / 1000);
  const storeMissing = createSecurityStateStore({ stateFilePath: missingFile });
  const syncRes = await storeMissing.syncSecurityStateWithDatabase(prisma);
  const missingHydratedOk = syncRes.missingRecoveredFailClosed === true &&
    storeMissing.isPasswordResetRequired(freshUser.id) === true &&
    storeMissing.isTokenIssuedBeforeInvalidation(freshUser.id, preResetTokenTimeSec) === true;

  // 6d: Simulate stale backup overwrite for freshUser, then reconcileUserSecurityFromDb restores mandatory password change & revocation!
  const staleSnapFile = path.join(tmpDir, 'staleSnap.json');
  fs.writeFileSync(staleSnapFile, JSON.stringify({ mustChangePassword: {}, tokensInvalidatedAfter: {}, tokenVersions: {} }), 'utf8');
  const storeStale = createSecurityStateStore({ stateFilePath: staleSnapFile });
  const beforeReconcile = storeStale.isPasswordResetRequired(freshUser.id);
  await storeStale.reconcileUserSecurityFromDb(prisma, freshUser.id);
  const staleReconciledOk = beforeReconcile === false &&
    storeStale.isPasswordResetRequired(freshUser.id) === true &&
    storeStale.isTokenIssuedBeforeInvalidation(freshUser.id, preResetTokenTimeSec) === true;

  record('StateResilience', 'Security runtime state recovers safely from corrupt primary, corrupt dual files, missing state & stale backup restore',
    recoveredFromBakOk && corruptFailClosedOk && missingHydratedOk && staleReconciledOk,
    `bak=${recoveredFromBakOk}, corruptFailClosed=${corruptFailClosedOk}, missingDbSync=${missingHydratedOk}, staleReconcile=${staleReconciledOk}`);

  // Gather audit log IDs generated by this test run only
  const auditLogs = await prisma.securityAuditLog.findMany({
    where: {
      OR: createdUserIds.map(id => ({ details: { contains: id } }))
    },
    select: { id: true }
  });
  auditLogs.forEach(a => createdAuditIds.push(a.id));

  const passed = results.filter(r => r.passed).length;
  console.log(`\nSummary: ${passed}/${results.length} Phase 2.1 Regression Checks Passed.\n`);
}

run().catch(async (err) => {
  console.error('Fatal verification error:', err);
  process.exitCode = 1;
}).finally(async () => {
  for (const uid of createdUserIds) clearPasswordResetRequired(uid);
  if (createdAuditIds.length) await prisma.securityAuditLog.deleteMany({ where: { id: { in: createdAuditIds } } }).catch(() => {});
  if (createdSummaryIds.length) await prisma.topicSummary.deleteMany({ where: { id: { in: createdSummaryIds } } }).catch(() => {});
  if (createdExamIds.length) await prisma.onlineExam.deleteMany({ where: { id: { in: createdExamIds } } }).catch(() => {});
  if (createdStudentIds.length) await prisma.student.deleteMany({ where: { id: { in: createdStudentIds } } }).catch(() => {});
  if (createdTeacherIds.length) await prisma.teacher.deleteMany({ where: { id: { in: createdTeacherIds } } }).catch(() => {});
  if (createdUserIds.length) await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } }).catch(() => {});
  for (const f of createdFiles) { try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch {} }
  for (const d of tempDirs) { try { fs.rmSync(d, { recursive: true, force: true }); } catch {} }
  await prisma.$disconnect();
});
