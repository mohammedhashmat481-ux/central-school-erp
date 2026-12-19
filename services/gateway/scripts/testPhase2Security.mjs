import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { fileURLToPath } from 'url';
import { prisma } from '../src/db/prisma.js';
import { getJwtSecret, validateSecurityConfig } from '../src/config/jwt.js';
import { clearPasswordResetRequired } from '../src/db/securityStateStore.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BASE_URL = process.env.TEST_BASE_URL || 'http://127.0.0.1:8020';

const results = [];
const createdUserIds = [];
const createdTeacherIds = [];
const createdStudentIds = [];
const createdRoleIds = [];
const createdAuditIds = [];
const createdFiles = [];

function record(category, name, passed, details = '') {
  results.push({ category, name, passed: Boolean(passed), details });
  const icon = passed ? 'PASS' : 'FAIL';
  console.log(`[${icon}] [${category}] ${name}${details ? ` — ${details}` : ''}`);
  if (!passed) {
    process.exitCode = 1;
  }
}

async function req(method, endpoint, { token, body, headers = {}, formData } = {}) {
  const finalHeaders = { ...headers };
  if (token) finalHeaders['Authorization'] = `Bearer ${token}`;
  let payloadBody;
  if (formData) {
    payloadBody = formData;
  } else if (body !== undefined) {
    finalHeaders['Content-Type'] = 'application/json';
    payloadBody = JSON.stringify(body);
  }
  const res = await fetch(`${BASE_URL}${endpoint}`, {
    method,
    headers: finalHeaders,
    body: payloadBody
  });
  const ct = res.headers.get('content-type') || '';
  let data = null;
  if (ct.includes('application/json')) {
    data = await res.json().catch(() => null);
  } else {
    data = await res.text().catch(() => '');
  }
  return { status: res.status, data, headers: res.headers };
}

async function loginAs(email, password) {
  const r = await req('POST', '/api/auth/login', { body: { email, password } });
  return { status: r.status, token: r.data?.access_token || r.data?.token, data: r.data };
}

async function waitForServer(maxAttempts = 25) {
  for (let i = 0; i < maxAttempts; i++) {
    try {
      const r = await fetch(`${BASE_URL}/api/auth/health`);
      if (r.ok) return true;
    } catch {}
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`Gateway at ${BASE_URL} did not become healthy in time`);
}

async function run() {
  console.log(`\n=== QELVORA PHASE 2 SECURITY & REGRESSION SUITE (${BASE_URL}) ===\n`);
  await waitForServer();

  const ts = Date.now();
  const pwd = 'TestUser#2026';
  const pwdHash = await bcrypt.hash(pwd, 10);

  // Create isolated test roles & users (all prefixed p2sec_)
  const tempRole = await prisma.role.create({
    data: {
      roleCode: `P2SEC_${String(ts).slice(-4)}`,
      rolename: `P2TestCustomRole_${ts}`,
      name: `P2TestCustomRole_${ts}`,
      grantAdminPrivilege: false,
      permissions: ['admin_panel', 'dashboard'],
      status: 'Active',
      isActive: true,
      isEnabled: true
    }
  });
  createdRoleIds.push(tempRole.id);

  const createTestUser = async ({ name, email, role, isActive = true }) => {
    const u = await prisma.user.create({
      data: {
        name,
        email,
        password_hash: pwdHash,
        plain_password: null,
        role,
        skip_face: true,
        skip_location: true,
        isActive
      }
    });
    createdUserIds.push(u.id);
    return u;
  };

  const adminUser = await createTestUser({ name: 'P2 Admin', email: `p2_admin_${ts}@test.local`, role: 'admin' });
  const principalUser = await createTestUser({ name: 'P2 Principal', email: `p2_principal_${ts}@test.local`, role: 'principal' });
  const teacherUser = await createTestUser({ name: 'P2 Teacher', email: `p2_teacher_${ts}@test.local`, role: 'teacher' });
  const accountantUser = await createTestUser({ name: 'P2 Accountant', email: `p2_acc_${ts}@test.local`, role: 'accountant' });
  const studentAUser = await createTestUser({ name: 'P2 Student A', email: `p2_stu_a_${ts}@test.local`, role: 'student' });
  const parentAUser = await createTestUser({ name: 'P2 Parent A', email: `p2_par_a_${ts}@test.local`, role: 'parent' });
  const disabledUser = await createTestUser({ name: 'P2 Disabled', email: `p2_disabled_${ts}@test.local`, role: 'teacher', isActive: false });
  const customRoleUser = await createTestUser({ name: 'P2 Custom', email: `p2_custom_${ts}@test.local`, role: tempRole.name });

  const teacherProfile = await prisma.teacher.create({
    data: {
      userId: teacherUser.id,
      employeeId: `P2TCH_${String(ts).slice(-5)}`,
      name: 'P2 Teacher',
      email: teacherUser.email,
      designation: 'Teacher',
      plain_password: null
    }
  });
  createdTeacherIds.push(teacherProfile.id);

  const studentA = await prisma.student.create({
    data: {
      studentId: `P2ADM-A-${String(ts).slice(-5)}`,
      name: 'P2 Student Alpha',
      standard: '10th',
      section: 'A',
      rollNumber: '901',
      email: studentAUser.email,
      parentName: 'P2 Parent A',
      parentEmail: parentAUser.email,
      parentPhone: '9800000001',
      userId: studentAUser.id
    }
  });
  createdStudentIds.push(studentA.id);

  const studentB = await prisma.student.create({
    data: {
      studentId: `P2ADM-B-${String(ts).slice(-5)}`,
      name: 'P2 Student Beta',
      standard: '10th',
      section: 'B',
      rollNumber: '902',
      email: `p2_stu_b_${ts}@test.local`,
      parentName: 'Other Parent',
      parentEmail: `other_par_${ts}@test.local`,
      parentPhone: '9800000002'
    }
  });
  createdStudentIds.push(studentB.id);

  // Create test upload files in private & public upload dirs
  const uploadsRoot = process.env.UPLOADS_DIR ? path.resolve(process.env.UPLOADS_DIR) : path.resolve(__dirname, '../uploads');
  const ensureTestFile = (relPath, content) => {
    const abs = path.join(uploadsRoot, relPath);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, 'utf8');
    createdFiles.push(abs);
    return `/uploads/${relPath.replace(/\\/g, '/')}`;
  };
  const expFileUrl = ensureTestFile(`expenses/p2_test_receipt_${ts}.txt`, 'CONFIDENTIAL_RECEIPT');
  const resFileUrl = ensureTestFile(`resources/p2_test_resource_${ts}.txt`, 'CONFIDENTIAL_RESOURCE');
  const matFileUrl = ensureTestFile(`study-materials/p2_test_mat_${ts}.txt`, 'CONFIDENTIAL_MATERIAL');
  const empDocUrl = ensureTestFile(`employee_docs/p2_test_doc_${ts}.txt`, 'CONFIDENTIAL_EMPDOC');
  const examFileUrl = ensureTestFile(`online_exams/p2_test_exam_${ts}.txt`, 'CONFIDENTIAL_EXAM_UNPUBLISHED');
  const publicLogoUrl = ensureTestFile(`logos/p2_test_logo_${ts}.txt`, 'PUBLIC_BRANDING_ASSET');

  // Step 0: Unit Check JWT Config Startup Validation
  {
    const prevEnv = process.env.NODE_ENV;
    const prevSecret = process.env.JWT_SECRET;
    let prodMissingThrew = false;
    let prodBadSecretThrew = false;
    let prodValidPassed = false;
    try {
      process.env.NODE_ENV = 'production';
      process.env.JWT_SECRET = '';
      try { validateSecurityConfig(); } catch { prodMissingThrew = true; }
      process.env.JWT_SECRET = 'super_secret_jwt_key_school_crm_platform_2026';
      try { validateSecurityConfig(); } catch { prodBadSecretThrew = true; }
      process.env.JWT_SECRET = 'x'.repeat(40);
      try { prodValidPassed = validateSecurityConfig().ok; } catch {}
    } finally {
      process.env.NODE_ENV = prevEnv;
      process.env.JWT_SECRET = prevSecret;
    }
    record('Config', 'JWT startup validation rejects missing/compromised prod secrets & accepts 40-char secret', prodMissingThrew && prodBadSecretThrew && prodValidPassed);
  }

  // Login all valid test actors
  const adminLogin = await loginAs(adminUser.email, pwd);
  const principalLogin = await loginAs(principalUser.email, pwd);
  const teacherLogin = await loginAs(teacherUser.email, pwd);
  const accountantLogin = await loginAs(accountantUser.email, pwd);
  const studentLogin = await loginAs(studentAUser.email, pwd);
  const parentLogin = await loginAs(parentAUser.email, pwd);
  const disabledLogin = await loginAs(disabledUser.email, pwd);
  const customLogin = await loginAs(customRoleUser.email, pwd);

  record('Section9', 'All valid role logins succeed (Admin, Principal, Teacher, Accountant, Student, Parent)',
    Boolean(adminLogin.token && principalLogin.token && teacherLogin.token && accountantLogin.token && studentLogin.token && parentLogin.token));

  // TEST 8 (login check + token check)
  record('Security-8', 'Disabled account login is rejected with 403', disabledLogin.status === 403 && !disabledLogin.token);

  // TEST 1: Unauthenticated requests return 401 on protected endpoints
  const unauthEndpoints = [
    ['GET', '/api/roles'],
    ['GET', '/api/auth/admin/employees'],
    ['GET', '/api/attendance'],
    ['GET', '/api/attendance/report/consolidated'],
    ['GET', '/api/subjects'],
    ['GET', '/api/timetable'],
    ['GET', '/api/feedback/admin/all'],
    ['GET', '/api/reports/daily'],
    ['GET', '/api/videos'],
    ['GET', '/api/students'],
    ['GET', '/api/fees/dashboard'],
    ['GET', '/api/previous-balance'],
    ['GET', '/api/promotion/class-summary'],
    ['GET', '/api/leaves/requests'],
    ['GET', '/api/student-attendance/dashboard'],
    ['GET', '/api/settings'],
    ['GET', '/api/dashboard/admin'],
    ['GET', '/api/ai-assistant/settings'],
    ['GET', '/api/teacher-work/admin/overview'],
    ['GET', '/api/examination/types'],
    ['GET', '/api/online-exam/exams'],
    ['GET', '/api/paper/history'],
    ['GET', '/api/study-materials']
  ];
  const unauthFails = [];
  for (const [m, ep] of unauthEndpoints) {
    const r = await req(m, ep);
    if (r.status !== 401) unauthFails.push(`${m} ${ep}->${r.status}`);
  }
  const faceLoginRes = await req('POST', '/api/auth/face-login', { body: { user_id: 'admin-uuid-101' } });
  const settingsPublic = await req('GET', '/api/auth/settings');
  record('Security-1', `Unauthenticated requests return 401 across ${unauthEndpoints.length} routes & face-login returns 403`,
    unauthFails.length === 0 && faceLoginRes.status === 403 && settingsPublic.status === 200 && !settingsPublic.data?.data?.timings,
    unauthFails.length ? `Failed: ${unauthFails.join(', ')}` : `face-login=${faceLoginRes.status}`);

  // TEST 2: Student tokens cannot access admin/staff-only endpoints (403)
  const studentForbidden = [
    ['GET', '/api/roles'],
    ['GET', '/api/auth/admin/employees'],
    ['GET', '/api/students'],
    ['GET', '/api/fees/dashboard'],
    ['GET', '/api/previous-balance'],
    ['GET', '/api/promotion/class-summary'],
    ['GET', '/api/leaves/requests'],
    ['GET', '/api/student-attendance/dashboard'],
    ['GET', '/api/attendance/report/consolidated'],
    ['GET', '/api/reports/daily'],
    ['GET', '/api/ai-assistant/settings'],
    ['GET', '/api/online-exam/exams'],
    ['GET', '/api/paper/history'],
    ['PUT', '/api/settings', { schoolName: 'Hacked' }],
    ['POST', '/api/subjects', { name: 'HackSubj' }],
    ['POST', '/api/timetable', {}]
  ];
  const stuFails = [];
  for (const [m, ep, body] of studentForbidden) {
    const r = await req(m, ep, { token: studentLogin.token, body });
    if (r.status !== 403) stuFails.push(`${m} ${ep}->${r.status}`);
  }
  record('Security-2', `Student token receives 403 on ${studentForbidden.length} staff/admin endpoints`, stuFails.length === 0, stuFails.join(', '));

  // TEST 3: Teachers cannot access administrator-only endpoints (403)
  const teacherForbidden = [
    ['POST', '/api/roles', { rolename: 'Rogue' }],
    ['DELETE', `/api/auth/admin/employee/${adminUser.id}`],
    ['POST', `/api/auth/admin/employee/${adminUser.id}/reset-password`, {}],
    ['POST', '/api/auth/admin/direct-login', { email: adminUser.email }],
    ['POST', '/api/auth/settings', { schoolName: 'Hacked' }],
    ['PUT', '/api/settings', { schoolName: 'Hacked' }],
    ['GET', '/api/reports/daily'],
    ['POST', '/api/promotion/execute', {}],
    ['GET', '/api/fees/dashboard'],
    ['GET', '/api/previous-balance'],
    ['GET', '/api/leaves/requests'],
    ['GET', '/api/ai-assistant/settings'],
    ['GET', '/api/teacher-work/admin/overview']
  ];
  const tchFails = [];
  for (const [m, ep, body] of teacherForbidden) {
    const r = await req(m, ep, { token: teacherLogin.token, body });
    if (r.status !== 403) tchFails.push(`${m} ${ep}->${r.status}`);
  }
  record('Security-3', `Teacher token receives 403 on ${teacherForbidden.length} admin-only endpoints`, tchFails.length === 0, tchFails.join(', '));

  // TEST 4: Parents cannot access unrelated student records (IDOR check)
  const idorChecks = [
    ['GET', `/api/students/${studentB.id}`],
    ['GET', `/api/fees/collection/student-details/${studentB.id}`],
    ['GET', `/api/promotion/student-history/${studentB.id}`],
    ['GET', `/api/student-attendance/reports/student-history/${studentB.studentId}`],
    ['GET', `/api/examination/my-marks?studentId=${studentB.id}`]
  ];
  const idorFails = [];
  for (const [m, ep] of idorChecks) {
    const r = await req(m, ep, { token: parentLogin.token });
    if (r.status !== 403) idorFails.push(`${m} ${ep}->${r.status}`);
  }
  // Own child access should succeed
  const ownStudentRead = await req('GET', `/api/students/${studentA.id}`, { token: parentLogin.token });
  record('Security-4', 'Parent blocked (403) from unrelated Student Beta records while allowed on own Student Alpha',
    idorFails.length === 0 && ownStudentRead.status === 200,
    idorFails.length ? idorFails.join(', ') : `ownRead=${ownStudentRead.status}`);

  // TEST 5: Accountants cannot access restricted administrator settings (403)
  const accForbidden = [
    ['POST', '/api/roles', { rolename: 'Rogue' }],
    ['GET', '/api/auth/admin/employees'],
    ['POST', '/api/auth/settings', { schoolName: 'Hacked' }],
    ['PUT', '/api/settings', { schoolName: 'Hacked' }],
    ['GET', '/api/ai-assistant/settings'],
    ['POST', '/api/auth/admin/direct-login', { email: adminUser.email }],
    ['POST', '/api/promotion/execute', {}]
  ];
  const accFails = [];
  for (const [m, ep, body] of accForbidden) {
    const r = await req(m, ep, { token: accountantLogin.token, body });
    if (r.status !== 403) accFails.push(`${m} ${ep}->${r.status}`);
  }
  const accFeesOk = await req('GET', '/api/fees/dashboard', { token: accountantLogin.token });
  record('Security-5', 'Accountant blocked (403) from restricted admin settings while keeping Fees access (200)',
    accFails.length === 0 && accFeesOk.status === 200,
    accFails.length ? accFails.join(', ') : `fees=${accFeesOk.status}`);

  // TEST 6: Forged JWT tokens are rejected
  const forgedOldSecret = jwt.sign({ id: adminUser.id, email: adminUser.email, role: 'admin' }, 'super_secret_jwt_key_school_crm_platform_2026', { expiresIn: '1h' });
  const forgedWrongSecret = jwt.sign({ id: adminUser.id, email: adminUser.email, role: 'admin' }, 'wrong_secret_forged_jwt_key', { expiresIn: '1h' });
  const rForged1 = await req('GET', '/api/roles', { token: forgedOldSecret });
  const rForged2 = await req('GET', '/api/roles', { token: forgedWrongSecret });
  record('Security-6', 'Forged JWT tokens (historical secret & wrong secret) rejected with 401',
    rForged1.status === 401 && rForged2.status === 401, `old=${rForged1.status}, wrong=${rForged2.status}`);

  // TEST 7: Nonexistent database users rejected (synthetic token bypass fixed)
  const ghostToken = jwt.sign({ id: 'nonexistent-ghost-id-9999', email: 'ghost@qelvora.in', role: 'admin', tv: 1 }, getJwtSecret(), { expiresIn: '1h' });
  const rGhost = await req('GET', '/api/roles', { token: ghostToken });
  record('Security-7', 'Token for nonexistent DB user rejected with 401 (no synthetic fallback)', rGhost.status === 401, `status=${rGhost.status}`);

  // TEST 8b: Disable previously active account mid-session -> immediate rejection via cache invalidation
  const tempDisableRes = await req('PUT', `/api/auth/admin/employee/${teacherProfile.id}/settings`, {
    token: adminLogin.token,
    body: { is_enabled: false }
  });
  const teacherAfterDisable = await req('GET', '/api/dashboard/teacher', { token: teacherLogin.token });
  // Re-enable right after check
  await req('PUT', `/api/auth/admin/employee/${teacherProfile.id}/settings`, {
    token: adminLogin.token,
    body: { is_enabled: true }
  });
  const freshTeacherLogin = await loginAs(teacherUser.email, pwd);
  record('Security-8b', 'Disabled account mid-session immediately blocked (401/403), re-enabled restores login',
    tempDisableRes.status === 200 && [401, 403].includes(teacherAfterDisable.status) && Boolean(freshTeacherLogin.token),
    `disabledCall=${teacherAfterDisable.status}`);

  // TEST 9: Revoked role permissions take effect immediately
  const beforeRevoke = await req('GET', '/api/auth/admin/employees', { token: customLogin.token });
  const revokeRes = await req('PUT', `/api/roles/${tempRole.id}`, {
    token: adminLogin.token,
    body: { permissions: ['dashboard'] }
  });
  const afterRevoke = await req('GET', '/api/auth/admin/employees', { token: customLogin.token });
  record('Security-9', 'Revoked role permissions take effect immediately without stale cache',
    beforeRevoke.status === 200 && revokeRes.status === 200 && afterRevoke.status === 403,
    `before=${beforeRevoke.status}, after=${afterRevoke.status}`);

  // TEST 10: Unauthorized uploads & disallowed file extensions rejected
  const badForm1 = new FormData();
  badForm1.append('file', new Blob(['dummy'], { type: 'application/octet-stream' }), 'evil.exe');
  const studentBulkUpload = await req('POST', '/api/students/bulk-upload', { token: studentLogin.token, formData: badForm1 });
  const badForm2 = new FormData();
  badForm2.append('file', new Blob(['MZ_FAKE_EXE'], { type: 'application/x-msdownload' }), 'malware.exe');
  const adminBadExtBulk = await req('POST', '/api/students/bulk-upload', { token: adminLogin.token, formData: badForm2 });
  const adminBadExtPaper = await req('POST', '/api/online-exam/upload-paper', { token: adminLogin.token, formData: badForm2 });
  record('Security-10', 'Unauthorized uploads (403) and forbidden .exe extensions (400) are rejected',
    studentBulkUpload.status === 403 && adminBadExtBulk.status === 400 && adminBadExtPaper.status === 400,
    `stuBulk=${studentBulkUpload.status}, badExtBulk=${adminBadExtBulk.status}, badExtPaper=${adminBadExtPaper.status}`);

  // TEST 11: Unauthorized file downloads rejected + path traversal blocked + public logos work
  const dlUnauthExp = await req('GET', expFileUrl);
  const dlUnauthExam = await req('GET', examFileUrl);
  const dlUnauthRes = await req('GET', resFileUrl);
  const dlUnauthMat = await req('GET', matFileUrl);
  const dlUnauthDoc = await req('GET', empDocUrl);
  const dlStuExp = await req('GET', expFileUrl, { token: studentLogin.token });
  const dlTchExp = await req('GET', expFileUrl, { token: freshTeacherLogin.token });
  const dlStuRes = await req('GET', resFileUrl, { token: studentLogin.token });
  const dlStuMat = await req('GET', matFileUrl, { token: studentLogin.token });
  const dlStuDoc = await req('GET', empDocUrl, { token: studentLogin.token });
  const dlStuUnpubExam = await req('GET', examFileUrl, { token: studentLogin.token });
  const dlTraversal = await req('GET', '/uploads/expenses/..%2f..%2f.env', { token: adminLogin.token });
  const dlAccExpOk = await req('GET', expFileUrl, { token: accountantLogin.token });
  const dlAdminQueryTokenOk = await req('GET', `${expFileUrl}?token=${encodeURIComponent(adminLogin.token)}`);
  const dlPublicLogoOk = await req('GET', publicLogoUrl);
  record('Security-11', 'Private uploads block unauth (401) & unauthorized roles (403), block traversal (400/404), allow authorized & public logos',
    [dlUnauthExp, dlUnauthExam, dlUnauthRes, dlUnauthMat, dlUnauthDoc].every(r => r.status === 401) &&
    [dlStuExp, dlTchExp, dlStuRes, dlStuMat, dlStuDoc, dlStuUnpubExam].every(r => r.status === 403) &&
    [400, 404].includes(dlTraversal.status) &&
    dlAccExpOk.status === 200 &&
    dlAdminQueryTokenOk.status === 200 &&
    dlPublicLogoOk.status === 200,
    `accExp=${dlAccExpOk.status}, pubLogo=${dlPublicLogoOk.status}, trav=${dlTraversal.status}`);

  // TEST 12: Direct impersonation security
  const impUnauth = await req('POST', '/api/auth/admin/direct-login', { body: { email: teacherUser.email } });
  const impTeacher = await req('POST', '/api/auth/admin/direct-login', { token: freshTeacherLogin.token, body: { email: adminUser.email } });
  const impGhost = await req('POST', '/api/auth/admin/direct-login', { token: adminLogin.token, body: { email: `missing_${ts}@nowhere.local` } });
  const impValid = await req('POST', '/api/auth/admin/direct-login', { token: adminLogin.token, body: { employeeId: teacherProfile.id } });
  const impToken = impValid.data?.access_token;
  const impNested = impToken ? await req('POST', '/api/auth/admin/direct-login', { token: impToken, body: { email: studentAUser.email } }) : { status: 0 };
  const impLog = await prisma.securityAuditLog.findFirst({ where: { action: 'ADMIN_IMPERSONATION', details: { contains: adminUser.id } }, orderBy: { timestamp: 'desc' } });
  if (impLog) createdAuditIds.push(impLog.id);
  record('Security-12', 'Direct-login impersonation requires admin, rejects ghost users, blocks nested impersonation, and writes audit log',
    impUnauth.status === 401 && impTeacher.status === 403 && impGhost.status === 404 && impValid.status === 200 && Boolean(impToken) && impNested.status === 403 && Boolean(impLog),
    `unauth=${impUnauth.status}, tch=${impTeacher.status}, ghost=${impGhost.status}, valid=${impValid.status}, nested=${impNested.status}`);

  // TEST 13: Password security — no plaintext passwords returned, temp password issued once & change enforced
  const empListRes = await req('GET', '/api/auth/admin/employees', { token: adminLogin.token });
  const hasLeakedPwdField = JSON.stringify(empListRes.data || {}).includes('plain_password') ||
    (Array.isArray(empListRes.data?.data) && empListRes.data.data.some(e => e.password && String(e.password).length > 0));
  const resetTempRes = await req('POST', `/api/auth/admin/employee/${teacherProfile.id}/reset-password`, { token: adminLogin.token, body: {} });
  const issuedTemp = resetTempRes.data?.temporaryPassword;
  const resetAudit = await prisma.securityAuditLog.findFirst({ where: { action: 'ADMIN_PASSWORD_RESET', details: { contains: teacherUser.id } }, orderBy: { timestamp: 'desc' } });
  if (resetAudit) createdAuditIds.push(resetAudit.id);

  const oldTokenBlockedAfterReset = await req('GET', '/api/dashboard/teacher', { token: freshTeacherLogin.token });
  const tempLoginRes = issuedTemp ? await loginAs(teacherUser.email, issuedTemp) : { status: 0 };
  const blockedBeforePwdChange = tempLoginRes.token ? await req('GET', '/api/dashboard/teacher', { token: tempLoginRes.token }) : { status: 0 };
  const changePwdRes = tempLoginRes.token ? await req('POST', '/api/auth/change-password', {
    token: tempLoginRes.token,
    body: { old_password: issuedTemp, new_password: 'NewTeacher#2026' }
  }) : { status: 0 };
  const postChangeToken = changePwdRes.data?.token;
  const teacherAllowedAfterPwdChange = postChangeToken ? await req('GET', '/api/dashboard/teacher', { token: postChangeToken }) : { status: 0 };
  const oldTempTokenRevoked = tempLoginRes.token ? await req('GET', '/api/dashboard/teacher', { token: tempLoginRes.token }) : { status: 0 };

  record('Security-13', 'No plaintext passwords exposed; temp reset invalidates old tokens & enforces password change before access',
    !hasLeakedPwdField &&
    resetTempRes.status === 200 &&
    Boolean(issuedTemp) &&
    oldTokenBlockedAfterReset.status === 401 &&
    tempLoginRes.data?.mustChangePassword === true &&
    blockedBeforePwdChange.status === 403 &&
    changePwdRes.status === 200 &&
    teacherAllowedAfterPwdChange.status === 200 &&
    oldTempTokenRevoked.status === 401,
    `leaked=${hasLeakedPwdField}, blockedBefore=${blockedBeforePwdChange.status}, after=${teacherAllowedAfterPwdChange.status}`);

  // TEST 14 & Section 9: Legitimate Self-Service & Functional Role Workflows
  const wfChecks = {
    studentProfileMe: (await req('GET', '/api/students/me', { token: studentLogin.token })).status === 200,
    studentOwnFees: (await req('GET', `/api/fees/collection/student-details/${studentA.id}`, { token: studentLogin.token })).status === 200,
    studentOwnMarks: (await req('GET', '/api/examination/my-marks', { token: studentLogin.token })).status === 200,
    studentOwnOnlineExams: (await req('GET', '/api/online-exam/student/my-exams', { token: studentLogin.token })).status === 200,
    parentOwnNotices: (await req('GET', '/api/parent-notices/my', { token: parentLogin.token })).status === 200,
    parentOwnFees: (await req('GET', `/api/fees/collection/student-details/${studentA.id}`, { token: parentLogin.token })).status === 200,
    teacherClasses: (await req('GET', '/api/classes', { token: postChangeToken })).status === 200,
    teacherSubjects: (await req('GET', '/api/subjects', { token: postChangeToken })).status === 200,
    teacherStudentAttendance: (await req('GET', '/api/student-attendance/dashboard', { token: postChangeToken })).status === 200,
    teacherExamTypes: (await req('GET', '/api/examination/types', { token: postChangeToken })).status === 200,
    teacherOnlineExams: (await req('GET', '/api/online-exam/exams', { token: postChangeToken })).status === 200,
    adminReportsDaily: (await req('GET', '/api/reports/daily', { token: adminLogin.token })).status === 200,
    principalReportsDaily: (await req('GET', '/api/reports/daily', { token: principalLogin.token })).status === 200,
    accountantPreviousBal: (await req('GET', '/api/previous-balance', { token: accountantLogin.token })).status === 200
  };
  const wfFailed = Object.entries(wfChecks).filter(([, ok]) => !ok).map(([k]) => k);
  record('Security-14/Reg', `All ${Object.keys(wfChecks).length} self-service & Section 9 role workflows pass`, wfFailed.length === 0, wfFailed.join(', '));

  // Cleanup all isolated test DB records & test files
  console.log('\nCleaning up isolated test records & files...');
  for (const uid of createdUserIds) {
    clearPasswordResetRequired(uid);
    await prisma.securityAuditLog.deleteMany({ where: { details: { contains: uid } } }).catch(() => {});
  }
  if (createdAuditIds.length) await prisma.securityAuditLog.deleteMany({ where: { id: { in: createdAuditIds } } }).catch(() => {});
  if (createdStudentIds.length) await prisma.student.deleteMany({ where: { id: { in: createdStudentIds } } }).catch(() => {});
  if (createdTeacherIds.length) await prisma.teacher.deleteMany({ where: { id: { in: createdTeacherIds } } }).catch(() => {});
  if (createdUserIds.length) await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } }).catch(() => {});
  if (createdRoleIds.length) await prisma.role.deleteMany({ where: { id: { in: createdRoleIds } } }).catch(() => {});
  for (const f of createdFiles) {
    try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch {}
  }

  const passedCount = results.filter(r => r.passed).length;
  console.log(`\nSummary: ${passedCount}/${results.length} Phase 2 Security & Regression Checks Passed.`);
  await prisma.$disconnect();
}

run().catch(async (err) => {
  console.error('Fatal suite error:', err);
  process.exitCode = 1;
  try {
    if (createdAuditIds.length) await prisma.securityAuditLog.deleteMany({ where: { id: { in: createdAuditIds } } }).catch(() => {});
    if (createdStudentIds.length) await prisma.student.deleteMany({ where: { id: { in: createdStudentIds } } }).catch(() => {});
    if (createdTeacherIds.length) await prisma.teacher.deleteMany({ where: { id: { in: createdTeacherIds } } }).catch(() => {});
    if (createdUserIds.length) await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } }).catch(() => {});
    if (createdRoleIds.length) await prisma.role.deleteMany({ where: { id: { in: createdRoleIds } } }).catch(() => {});
    await prisma.$disconnect();
  } catch {}
});
