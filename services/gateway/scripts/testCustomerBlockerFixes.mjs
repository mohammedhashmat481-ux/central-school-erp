import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { fileURLToPath } from 'url';
import { prisma } from '../src/db/prisma.js';
import { getJwtSecret } from '../src/config/jwt.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BASE_URL = process.env.TEST_BASE_URL || 'http://127.0.0.1:8020';

const results = [];
const createdUserIds = [];
const createdStudentIds = [];
const createdBiometricStudentCodes = [];

function record(category, name, passed, details = '') {
  results.push({ category, name, passed: Boolean(passed), details });
  console.log(`[${passed ? 'PASS' : 'FAIL'}] [${category}] ${name}${details ? ` — ${details}` : ''}`);
  if (!passed) process.exitCode = 1;
}

async function req(method, endpoint, { token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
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

async function main() {
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const hash = await bcrypt.hash('TempBlocker123!', 10);
  const jwtSecret = getJwtSecret();

  const adminUser = await prisma.user.create({
    data: {
      name: 'Blocker Test Admin',
      email: `blocker_admin_${suffix}@qelvora.local`,
      password_hash: hash,
      role: 'admin',
      isActive: true
    }
  });
  const studentUser = await prisma.user.create({
    data: {
      name: 'Blocker Test Student',
      email: `blocker_stu_${suffix}@qelvora.local`,
      password_hash: hash,
      role: 'student',
      isActive: true
    }
  });
  createdUserIds.push(adminUser.id, studentUser.id);

  const adminToken = jwt.sign(
    { id: adminUser.id, role: 'admin', name: adminUser.name, email: adminUser.email, tv: 1 },
    jwtSecret,
    { expiresIn: '30m' }
  );
  const studentToken = jwt.sign(
    { id: studentUser.id, role: 'student', name: studentUser.name, email: studentUser.email, tv: 1 },
    jwtSecret,
    { expiresIn: '30m' }
  );

  const targetClass = await prisma.class.findFirst();
  if (!targetClass) {
    throw new Error('Expected at least one Class row in local PostgreSQL for test setup');
  }
  const classId = targetClass.id;
  const stdVal = targetClass.standard || '10th';
  const secVal = targetClass.section || 'A';

  const stuACode = `BLK_A_${suffix}`;
  const stuBCode = `BLK_B_${suffix}`;
  const stuA = await prisma.student.create({
    data: {
      studentId: stuACode,
      name: `Blocker Student A ${suffix}`,
      standard: stdVal,
      section: secVal,
      rollNumber: '901',
      academicYear: '2026-2027',
      leftSchoolStatus: false
    }
  });
  const stuB = await prisma.student.create({
    data: {
      studentId: stuBCode,
      name: `Blocker Student B ${suffix}`,
      standard: stdVal,
      section: secVal,
      rollNumber: '902',
      academicYear: '2026-2027',
      leftSchoolStatus: false
    }
  });
  createdStudentIds.push(stuA.id, stuB.id);

  try {
    // 1. Low-attendance alerts must NEVER fabricate rows when students have 100% or 0 records
    const dates = ['2099-01-01', '2099-01-02', '2099-01-03', '2099-01-04'];
    for (const d of dates) {
      await prisma.studentAttendance.create({
        data: {
          date: d,
          classId,
          studentId: stuACode,
          studentName: stuA.name,
          rollNumber: '901',
          status: 'Present',
          academicYear: '2026-2027',
          session: 'FULL_DAY'
        }
      });
    }

    const lowEmpty = await req('GET', '/api/student-attendance/reports/low-attendance', { token: adminToken });
    record(
      'LowAttendance',
      'Returns genuine empty alert list (0 fabricated rows) when no student is below threshold',
      lowEmpty.status === 200 &&
        lowEmpty.data?.status === true &&
        lowEmpty.data?.count === 0 &&
        Array.isArray(lowEmpty.data?.data) &&
        lowEmpty.data.data.length === 0,
      `status=${lowEmpty.status}, count=${lowEmpty.data?.count}`
    );

    // Add real low attendance (1 Present, 3 Absent = 25%) for stuB and confirm exact real calculation
    for (let i = 0; i < dates.length; i++) {
      await prisma.studentAttendance.create({
        data: {
          date: dates[i],
          classId,
          studentId: stuBCode,
          studentName: stuB.name,
          rollNumber: '902',
          status: i === 0 ? 'Present' : 'Absent',
          academicYear: '2026-2027',
          session: 'FULL_DAY'
        }
      });
    }

    const lowReal = await req('GET', '/api/student-attendance/reports/low-attendance', { token: adminToken });
    const matchB = Array.isArray(lowReal.data?.data) ? lowReal.data.data.find((x) => x.studentId === stuBCode) : null;
    record(
      'LowAttendance',
      'Computes shortage alerts strictly from actual DB attendance records',
      lowReal.status === 200 &&
        lowReal.data?.count === 1 &&
        matchB?.studentId === stuBCode &&
        matchB?.totalClasses === 4 &&
        matchB?.attendedClasses === 1 &&
        matchB?.percentage === 25,
      `count=${lowReal.data?.count}, pct=${matchB?.percentage}, total=${matchB?.totalClasses}, attended=${matchB?.attendedClasses}`
    );

    // 2. Unsafe face recognition must be blocked safely without picking random students or marking attendance
    await prisma.studentBiometric.create({
      data: {
        studentId: stuACode,
        consentStatus: 'CONSENT_GRANTED',
        faceTemplate: '[0.1,0.2,0.3]',
        isActive: true
      }
    });
    createdBiometricStudentCodes.push(stuACode);

    const attCountBefore = await prisma.studentAttendance.count();
    const faceNoImg = await req('POST', '/api/student-attendance/face-recognize', {
      token: adminToken,
      body: {}
    });
    const faceGateMode = await req('POST', '/api/student-attendance/face-recognize', {
      token: adminToken,
      body: { currentImage: 'data:image/jpeg;base64,/9j/4AAQ', date: '2099-01-05', session: 'FULL_DAY' }
    });
    const faceById = await req('POST', '/api/student-attendance/face-recognize', {
      token: adminToken,
      body: { studentId: stuACode, currentImage: 'data:image/jpeg;base64,/9j/4AAQ', date: '2099-01-05', session: 'FULL_DAY' }
    });
    const faceUnauthorized = await req('POST', '/api/student-attendance/face-recognize', {
      token: studentToken,
      body: { currentImage: 'data:image/jpeg;base64,/9j/4AAQ' }
    });
    const attCountAfter = await prisma.studentAttendance.count();

    record(
      'FaceRecognition',
      'Fails safely (503) without random match or fake attendance creation; preserves RBAC (403) & validation (400)',
      faceNoImg.status === 400 &&
        faceGateMode.status === 503 &&
        faceGateMode.data?.matched === false &&
        faceGateMode.data?.verified === false &&
        faceGateMode.data?.code === 'BIOMETRIC_VERIFICATION_UNAVAILABLE' &&
        faceById.status === 503 &&
        faceById.data?.matched === false &&
        faceUnauthorized.status === 403 &&
        attCountBefore === attCountAfter,
      `noImg=${faceNoImg.status}, gate=${faceGateMode.status}, byId=${faceById.status}, unauthRole=${faceUnauthorized.status}, dbDelta=${attCountAfter - attCountBefore}`
    );

    // Confirm ordinary manual attendance still works properly
    const manualSave = await req('POST', '/api/student-attendance/save-manual', {
      token: adminToken,
      body: {
        date: '2099-01-06',
        classId,
        standard: stdVal,
        section: secVal,
        session: 'FULL_DAY',
        records: [{ studentId: stuACode, studentName: stuA.name, rollNumber: '901', status: 'Present' }]
      }
    });
    record(
      'ManualAttendance',
      'Ordinary manual student attendance save continues working cleanly',
      manualSave.status === 200 && manualSave.data?.status === true,
      `status=${manualSave.status}`
    );

    // 3. Video routes must not return stock demo videos or report false create/update/delete success
    const vidUnauth = await req('GET', '/api/videos');
    const vidList = await req('GET', '/api/videos', { token: adminToken });
    const vidCreate = await req('POST', '/api/videos', {
      token: adminToken,
      body: { title: 'Test Recording', standard: '10th', subject: 'Physics' }
    });
    const vidPut = await req('PUT', '/api/videos/v1', { token: adminToken, body: { title: 'Edit' } });
    const vidPatch = await req('PATCH', '/api/videos/v1', { token: adminToken, body: { title: 'Edit' } });
    const vidDel = await req('DELETE', '/api/videos/v1', { token: adminToken });
    const vidStream = await req('GET', '/api/videos/stream/test.mp4', { token: adminToken });
    const vidStuCreate = await req('POST', '/api/videos', { token: studentToken, body: { title: 'Nope' } });

    const serializedList = JSON.stringify(vidList.data || {});
    const noStockLeak = !serializedList.includes('w3schools') && !serializedList.includes('mov_bbb') && !serializedList.includes('Rajesh Sharma');

    record(
      'VideoRoutes',
      'Removes stock demo videos and returns 501 for unsupported create/update/delete/stream operations',
      vidUnauth.status === 401 &&
        vidList.status === 200 &&
        Array.isArray(vidList.data?.data) &&
        vidList.data.data.length === 0 &&
        noStockLeak &&
        vidCreate.status === 501 && vidCreate.data?.status === false &&
        vidPut.status === 501 && vidPut.data?.status === false &&
        vidPatch.status === 501 && vidPatch.data?.status === false &&
        vidDel.status === 501 && vidDel.data?.status === false &&
        vidStream.status === 501 && vidStream.data?.status === false &&
        vidStuCreate.status === 403,
      `unauth=${vidUnauth.status}, listCount=${vidList.data?.data?.length}, post=${vidCreate.status}, put=${vidPut.status}, del=${vidDel.status}, stream=${vidStream.status}, stuPost=${vidStuCreate.status}`
    );
  } finally {
    // Clean up all synthetic test records without touching any pre-existing data
    await prisma.studentAttendance.deleteMany({
      where: { OR: [{ studentId: { in: [stuACode, stuBCode] } }, { date: { startsWith: '2099-' } }] }
    }).catch(() => {});
    await prisma.attendanceAuditLog.deleteMany({
      where: { date: { startsWith: '2099-' } }
    }).catch(() => {});
    if (createdBiometricStudentCodes.length > 0) {
      await prisma.studentBiometric.deleteMany({
        where: { studentId: { in: createdBiometricStudentCodes } }
      }).catch(() => {});
    }
    if (createdStudentIds.length > 0) {
      await prisma.student.deleteMany({ where: { id: { in: createdStudentIds } } }).catch(() => {});
    }
    if (createdUserIds.length > 0) {
      await prisma.securityAuditLog.deleteMany({
        where: { userOrRole: { startsWith: 'blocker_' } }
      }).catch(() => {});
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } }).catch(() => {});
    }
    await prisma.$disconnect();
  }

  const passed = results.filter((r) => r.passed).length;
  console.log(`\nSummary: ${passed}/${results.length} Customer Blocker Verification Checks Passed.`);
  if (passed !== results.length) process.exitCode = 1;
}

main().catch((err) => {
  console.error('Fatal blocker test error:', err);
  process.exitCode = 1;
});
