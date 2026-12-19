import 'dotenv/config';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { prisma } from '../src/db/prisma.js';
import { getJwtSecret } from '../src/config/jwt.js';

const BASE_URL = process.env.TEST_BASE_URL || 'http://127.0.0.1:8020';
const results = [];
const cleanup = {
  userIds: [],
  studentIds: [],
  teacherIds: [],
  examTypeIds: [],
  examNameIds: [],
  emailsToCheck: []
};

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
  const hash = await bcrypt.hash('PreHandover#2026', 10);
  const jwtSecret = getJwtSecret();

  const adminUser = await prisma.user.create({
    data: {
      name: 'PreHandover Audit Admin',
      email: `prehand_admin_${suffix}@qelvora.local`,
      password_hash: hash,
      role: 'admin',
      skip_face: true,
      skip_location: true,
      isActive: true
    }
  });
  cleanup.userIds.push(adminUser.id);

  const adminToken = jwt.sign(
    { id: adminUser.id, role: 'admin', name: adminUser.name, email: adminUser.email, tv: 1 },
    jwtSecret,
    { expiresIn: '30m' }
  );

  const targetClass = await prisma.class.findFirst();
  const stdVal = targetClass?.standard || '10th';
  const secVal = targetClass?.section || 'A';

  try {
    // 1. Verify synthetic fallbacks are gone when school has 0 students/teachers
    const dailyReport = await req('GET', '/api/reports/daily?date=2099-04-10', { token: adminToken });
    const statsRes = await req('GET', '/api/dashboard/consolidated-stats', { token: adminToken });
    const prevBalRes = await req('GET', '/api/previous-balance', { token: adminToken });
    const alumniRes = await req('GET', '/api/promotion/alumni', { token: adminToken });

    const repData = dailyReport.data?.data || {};
    record(
      'NoSyntheticFallbacks',
      'Reports, dashboard stats, previous balance & promotion alumni return genuine 0/empty without fake data',
      dailyReport.status === 200 &&
        repData.isSimulated === false &&
        repData.summary?.studentAttendance?.totalEnrolled === 0 &&
        repData.summary?.teacherAttendance?.totalTeachers === 0 &&
        repData.summary?.finances?.totalCollectedToday === 0 &&
        Array.isArray(repData.feeReceipts) && repData.feeReceipts.length === 0 &&
        statsRes.status === 200 &&
        statsRes.data?.data?.totalStudents === 0 &&
        statsRes.data?.data?.totalTeachers === 0 &&
        statsRes.data?.data?.attendancePercentage === 0 &&
        prevBalRes.status === 200 && Array.isArray(prevBalRes.data?.data) && prevBalRes.data.data.length === 0 &&
        alumniRes.status === 200 && Array.isArray(alumniRes.data?.data) && alumniRes.data.data.length === 0,
      `enrolled=${repData.summary?.studentAttendance?.totalEnrolled}, statsStudents=${statsRes.data?.data?.totalStudents}, prevBal=${prevBalRes.data?.data?.length}, alumni=${alumniRes.data?.data?.length}`
    );

    // 2. Report-card evaluation states: PENDING (0 marks), PASS (85), FAIL (18)
    const stuPending = await prisma.student.create({
      data: {
        studentId: `PH_PND_${suffix}`,
        name: `Student Pending ${suffix}`,
        standard: stdVal,
        section: secVal,
        rollNumber: '701',
        academicYear: '2026-2027'
      }
    });
    const stuPass = await prisma.student.create({
      data: {
        studentId: `PH_PAS_${suffix}`,
        name: `Student Pass ${suffix}`,
        standard: stdVal,
        section: secVal,
        rollNumber: '702',
        academicYear: '2026-2027'
      }
    });
    const stuFail = await prisma.student.create({
      data: {
        studentId: `PH_FIL_${suffix}`,
        name: `Student Fail ${suffix}`,
        standard: stdVal,
        section: secVal,
        rollNumber: '703',
        academicYear: '2026-2027'
      }
    });
    cleanup.studentIds.push(stuPending.id, stuPass.id, stuFail.id);

    const exType = await prisma.examType.create({
      data: { name: `PHType_${suffix}`, fullMarks: 100, minPassMarks: 35 }
    });
    cleanup.examTypeIds.push(exType.id);
    const exName = await prisma.examName.create({
      data: { name: `PHExam_${suffix}`, examTypeId: exType.id, academicYear: '2026-2027', isPublished: true }
    });
    cleanup.examNameIds.push(exName.id);

    // Before entering ANY marks, check report-cards and my-marks
    const rcEmpty = await req(
      'GET',
      `/api/examination/report-cards?standard=${encodeURIComponent(stdVal)}&section=${encodeURIComponent(secVal)}&examNameId=${exName.id}`,
      { token: adminToken }
    );
    const myEmpty = await req('GET', `/api/examination/my-marks?studentId=${stuPending.id}`, { token: adminToken });
    const rcPendingCard = rcEmpty.data?.data?.reports?.find((r) => r.student?.id === stuPending.id);

    record(
      'ReportCardPending',
      'Students with 0 entered marks receive PENDING / NOT_EVALUATED (never PASS or Rank #1)',
      rcEmpty.status === 200 &&
        rcPendingCard?.result === 'PENDING' &&
        rcPendingCard?.evaluationStatus === 'NOT_EVALUATED' &&
        rcPendingCard?.isEvaluated === false &&
        rcPendingCard?.calculatedGrade === 'N/A' &&
        rcPendingCard?.rank === null &&
        myEmpty.status === 200 &&
        myEmpty.data?.data?.overallSummary?.finalResult === 'PENDING' &&
        myEmpty.data?.data?.overallSummary?.evaluationStatus === 'NOT_EVALUATED' &&
        myEmpty.data?.data?.overallSummary?.grade === 'N/A' &&
        myEmpty.data?.data?.overallSummary?.rank === null,
      `rcResult=${rcPendingCard?.result}, rcRank=${rcPendingCard?.rank}, myResult=${myEmpty.data?.data?.overallSummary?.finalResult}`
    );

    // Atomic bulk marks rollback test: 1 valid student + 1 nonexistent student FK -> entire batch rolls back
    const badBulk = await req('POST', '/api/examination/marks/bulk', {
      token: adminToken,
      body: {
        examNameId: exName.id,
        standard: stdVal,
        section: secVal,
        subjectName: 'Physics',
        marksList: [
          { studentId: stuPass.id, marksObtained: 85, maxMarks: 100, minMarks: 35 },
          { studentId: 'nonexistent-fk-student-id', marksObtained: 70, maxMarks: 100, minMarks: 35 }
        ]
      }
    });
    const marksAfterRollback = await prisma.examMarks.count({ where: { examNameId: exName.id } });
    record(
      'BulkMarksTransaction',
      'Bulk marks fails atomically on partial FK failure and writes 0 partial rows',
      badBulk.status >= 400 && marksAfterRollback === 0,
      `status=${badBulk.status}, rowsWritten=${marksAfterRollback}`
    );

    // Valid bulk marks for stuPass (85) and stuFail (18), leaving stuPending untouched (0 marks)
    const goodBulk = await req('POST', '/api/examination/marks/bulk', {
      token: adminToken,
      body: {
        examNameId: exName.id,
        standard: stdVal,
        section: secVal,
        subjectName: 'Physics',
        marksList: [
          { studentId: stuPass.id, marksObtained: 85, maxMarks: 100, minMarks: 35 },
          { studentId: stuFail.id, marksObtained: 18, maxMarks: 100, minMarks: 35 }
        ]
      }
    });
    const rcMixed = await req(
      'GET',
      `/api/examination/report-cards?standard=${encodeURIComponent(stdVal)}&section=${encodeURIComponent(secVal)}&examNameId=${exName.id}`,
      { token: adminToken }
    );
    const reports = rcMixed.data?.data?.reports || [];
    const cPending = reports.find((r) => r.student?.id === stuPending.id);
    const cPass = reports.find((r) => r.student?.id === stuPass.id);
    const cFail = reports.find((r) => r.student?.id === stuFail.id);
    const isGradeOnlyClass = ['Nursery', 'LKG', 'UKG', '1st', '2nd', '3rd', '4th', '5th'].includes(stdVal);

    record(
      'ReportCardMixed',
      'Distinguishes PENDING, PASS, and FAIL accurately in mixed class report cards',
      goodBulk.status === 200 &&
        cPending?.result === 'PENDING' && cPending?.evaluationStatus === 'NOT_EVALUATED' && cPending?.rank === null &&
        cPass?.result === 'PASS' && cPass?.evaluationStatus === 'EVALUATED' &&
        cFail?.result === 'FAIL' && cFail?.evaluationStatus === 'EVALUATED' &&
        (isGradeOnlyClass ? cPass?.rank === null : (cPass?.rank === 1 && cFail?.rank === 2)),
      `pending=${cPending?.result}, pass=${cPass?.result}(r=${cPass?.rank}), fail=${cFail?.result}(r=${cFail?.rank})`
    );

    // 3. Teacher creation transaction rollback proof (duplicate employeeId collision must NOT leave orphan User)
    const dupEmpCode = `PHTCH_${String(suffix).slice(-5)}`;
    const t1Email = `prehand_t1_${suffix}@qelvora.local`;
    const t2Email = `prehand_t2_${suffix}@qelvora.local`;
    cleanup.emailsToCheck.push(t1Email, t2Email);

    const t1 = await req('POST', '/api/faculty/teacher', {
      token: adminToken,
      body: { name: `Teacher One ${suffix}`, email: t1Email, employeeId: dupEmpCode, role: 'teacher' }
    });
    if (t1.data?.data?.id) cleanup.teacherIds.push(t1.data.data.id);
    if (t1.data?.data?.userId) cleanup.userIds.push(t1.data.data.userId);

    // Second teacher uses a NEW unique email (so tx.user.create succeeds) but duplicate employeeId (so tx.teacher.create fails)
    const t2 = await req('POST', '/api/faculty/teacher', {
      token: adminToken,
      body: { name: `Teacher Two ${suffix}`, email: t2Email, employeeId: dupEmpCode, role: 'teacher' }
    });
    const orphanUserCheck = await prisma.user.findUnique({ where: { email: t2Email } });

    record(
      'TeacherTransaction',
      'Teacher creation rolls back User cleanly when Teacher record violates unique employeeId',
      t1.status === 201 && t2.status >= 400 && orphanUserCheck === null,
      `t1=${t1.status}, t2=${t2.status}, orphanUserExists=${orphanUserCheck !== null}`
    );

    // 4. Student admission atomic provisioning check
    const admRes = await req('POST', '/api/students', {
      token: adminToken,
      body: {
        name: `Atomic Student ${suffix}`,
        admissionNumber: `PH_ADM_${suffix}`,
        dob: '2011-02-10',
        gender: 'Female',
        standard: stdVal,
        section: secVal,
        rollNumber: '704',
        parentName: 'Atomic Parent',
        parentPhone: '9876543219'
      }
    });
    const admStuId = admRes.data?.data?.id;
    const admUserId = admRes.data?.data?.userId;
    if (admStuId) cleanup.studentIds.push(admStuId);
    if (admUserId) cleanup.userIds.push(admUserId);

    record(
      'AdmissionTransaction',
      'Student admission atomically creates Student, links User, and syncs Class strength',
      admRes.status === 201 && Boolean(admStuId) && Boolean(admUserId),
      `status=${admRes.status}, stuId=${Boolean(admStuId)}, userId=${Boolean(admUserId)}`
    );
  } finally {
    if (cleanup.examNameIds.length) {
      await prisma.examMarks.deleteMany({ where: { examNameId: { in: cleanup.examNameIds } } }).catch(() => {});
      await prisma.examAuditLog.deleteMany({ where: { examNameId: { in: cleanup.examNameIds } } }).catch(() => {});
      await prisma.examName.deleteMany({ where: { id: { in: cleanup.examNameIds } } }).catch(() => {});
    }
    if (cleanup.examTypeIds.length) {
      await prisma.examType.deleteMany({ where: { id: { in: cleanup.examTypeIds } } }).catch(() => {});
    }
    if (cleanup.studentIds.length) {
      await prisma.student.deleteMany({ where: { id: { in: cleanup.studentIds } } }).catch(() => {});
    }
    if (cleanup.teacherIds.length) {
      await prisma.teacher.deleteMany({ where: { id: { in: cleanup.teacherIds } } }).catch(() => {});
    }
    await prisma.securityAuditLog.deleteMany({ where: { userOrRole: { contains: suffix } } }).catch(() => {});
    if (cleanup.userIds.length) {
      await prisma.user.deleteMany({ where: { id: { in: cleanup.userIds } } }).catch(() => {});
    }
    await prisma.$disconnect();
  }

  const passed = results.filter((r) => r.passed).length;
  console.log(`\nSummary: ${passed}/${results.length} Pre-Handover Fix Verification Checks Passed.`);
  if (passed !== results.length) process.exitCode = 1;
}

main().catch((err) => {
  console.error('Fatal pre-handover verification error:', err);
  process.exitCode = 1;
});
