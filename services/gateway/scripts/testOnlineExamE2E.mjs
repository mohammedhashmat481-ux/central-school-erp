import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import PDFDocument from 'pdfkit';
import { prisma } from '../src/db/prisma.js';

const BASE_URL = process.env.E2E_BASE_URL || 'http://localhost:8020';
const JWT_SECRET = process.env.JWT_SECRET || 'super_secret_jwt_key_school_crm_platform_2026';
const RUN_TAG = `E2E_${Date.now()}`;

const results = [];
const cleanup = {
  userIds: [],
  studentIds: [],
  teacherIds: [],
  examIds: [],
  questionIds: [],
  uploadedFiles: []
};

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

function signToken(user) {
  return jwt.sign(
    { id: user.id, name: user.name, email: user.email, role: user.role },
    JWT_SECRET,
    { expiresIn: '2h' }
  );
}

async function apiReq(method, urlPath, { token = null, body = null, headers = {} } = {}) {
  const start = performance.now();
  const h = { ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  let payload;
  if (body instanceof FormData) {
    payload = body;
  } else if (body !== null && body !== undefined) {
    h['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const resp = await fetch(`${BASE_URL}${urlPath}`, { method, headers: h, body: payload });
  const latencyMs = Math.round((performance.now() - start) * 10) / 10;
  let data = null;
  try {
    data = await resp.json();
  } catch {
    data = null;
  }
  return { status: resp.status, ok: resp.ok, data, latencyMs };
}

function percentile(arr, p) {
  if (!arr.length) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Math.round(sorted[idx] * 10) / 10;
}

// Helper: Generate a real valid PDF buffer using pdfkit
function generateTestPdfBuffer(lines) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument();
    const chunks = [];
    doc.on('data', c => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.fontSize(12);
    for (const line of lines) {
      doc.text(line);
      doc.moveDown(0.3);
    }
    doc.end();
  });
}

// Helper: Build a real minimal valid OOXML .docx buffer (ZIP containing word/document.xml)
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function generateTestDocxBuffer(lines) {
  const xmlParagraphs = lines
    .map(l => `<w:p><w:r><w:t>${String(l).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</w:t></w:r></w:p>`)
    .join('');
  const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${xmlParagraphs}</w:body></w:document>`;
  const raw = Buffer.from(docXml, 'utf8');
  const compressed = zlib.deflateRawSync(raw);
  const nameBuf = Buffer.from('word/document.xml', 'utf8');
  const crc = crc32(raw);

  // Local file header
  const lfh = Buffer.alloc(30);
  lfh.writeUInt32LE(0x04034b50, 0);
  lfh.writeUInt16LE(20, 4);
  lfh.writeUInt16LE(0, 6);
  lfh.writeUInt16LE(8, 8); // deflate
  lfh.writeUInt32LE(crc, 14);
  lfh.writeUInt32LE(compressed.length, 18);
  lfh.writeUInt32LE(raw.length, 22);
  lfh.writeUInt16LE(nameBuf.length, 26);
  lfh.writeUInt16LE(0, 28);

  const localPart = Buffer.concat([lfh, nameBuf, compressed]);

  // Central directory header
  const cdh = Buffer.alloc(46);
  cdh.writeUInt32LE(0x02014b50, 0);
  cdh.writeUInt16LE(20, 4);
  cdh.writeUInt16LE(20, 6);
  cdh.writeUInt16LE(0, 8);
  cdh.writeUInt16LE(8, 10);
  cdh.writeUInt32LE(crc, 16);
  cdh.writeUInt32LE(compressed.length, 20);
  cdh.writeUInt32LE(raw.length, 24);
  cdh.writeUInt16LE(nameBuf.length, 28);
  cdh.writeUInt32LE(0, 42); // offset of local header

  const cdPart = Buffer.concat([cdh, nameBuf]);

  // End of central directory
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(cdPart.length, 12);
  eocd.writeUInt32LE(localPart.length, 16);

  return Buffer.concat([localPart, cdPart, eocd]);
}

async function runStep(name, fn) {
  const t0 = performance.now();
  try {
    const details = await fn();
    const ms = Math.round(performance.now() - t0);
    results.push({ name, status: 'PASS', ms, details });
    console.log(`✅ [PASS] ${name} (${ms}ms)`, details ? JSON.stringify(details) : '');
  } catch (err) {
    const ms = Math.round(performance.now() - t0);
    results.push({ name, status: 'FAIL', ms, error: err.message });
    console.error(`❌ [FAIL] ${name} (${ms}ms): ${err.message}`);
    throw err;
  }
}

async function main() {
  console.log(`\n🚀 Starting QELVORA Online Examination E2E Audit & Load Suite (${RUN_TAG}) against ${BASE_URL}\n`);

  const pwHash = await bcrypt.hash('TestPass@123', 6);
  const now = new Date();
  const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000).toISOString();
  const twoHoursLater = new Date(now.getTime() + 2 * 60 * 60 * 1000).toISOString();
  const tomorrowStart = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
  const tomorrowEnd = new Date(now.getTime() + 26 * 60 * 60 * 1000).toISOString();

  // Create isolated test users: Admin, Teacher (12th Physics), Student A (12th A), Student B (12th A), Student C (11th A - wrong class)
  const adminUser = await prisma.user.create({
    data: { name: `${RUN_TAG} Admin`, email: `${RUN_TAG.toLowerCase()}_admin@test.local`, password_hash: pwHash, role: 'admin', isActive: true }
  });
  cleanup.userIds.push(adminUser.id);
  const adminToken = signToken(adminUser);

  const teacherUser = await prisma.user.create({
    data: { name: `${RUN_TAG} Physics Teacher`, email: `${RUN_TAG.toLowerCase()}_teacher@test.local`, password_hash: pwHash, role: 'teacher', isActive: true }
  });
  cleanup.userIds.push(teacherUser.id);
  const teacherRec = await prisma.teacher.create({
    data: {
      userId: teacherUser.id,
      employeeId: `EMP_${RUN_TAG}`,
      name: teacherUser.name,
      email: teacherUser.email,
      assignedClass: '12th',
      assignedSection: 'A',
      primary_subject: 'Physics'
    }
  });
  cleanup.teacherIds.push(teacherRec.id);
  const teacherToken = signToken(teacherUser);

  async function createTestStudent(suffix, standard, section, roll) {
    const u = await prisma.user.create({
      data: {
        name: `${RUN_TAG} Student ${suffix}`,
        email: `${RUN_TAG.toLowerCase()}_stu_${String(suffix).toLowerCase()}@test.local`,
        password_hash: pwHash,
        role: 'student',
        isActive: true
      }
    });
    cleanup.userIds.push(u.id);
    const s = await prisma.student.create({
      data: {
        userId: u.id,
        studentId: `STU_${RUN_TAG}_${suffix}`,
        name: u.name,
        email: u.email,
        standard,
        section,
        rollNumber: String(roll)
      }
    });
    cleanup.studentIds.push(s.id);
    return { user: u, student: s, token: signToken(u) };
  }

  const stuA = await createTestStudent('A', '12th', 'A', '101');
  const stuB = await createTestStudent('B', '12th', 'A', '102');
  const stuWrongClass = await createTestStudent('C', '11th', 'A', '201');

  // Shared variables across tests
  let qMcq1, qMcq2, qTrueFalse, qNumerical, qFillBlank, qSubjective;
  let mainExamId, paperExamId, futureExamId;
  let stuAAttemptId;

  try {
    // ═══════════════════════════════════════════════════════════════════════
    // TEST A: EXAM CREATION & QUESTION BANK
    // ═══════════════════════════════════════════════════════════════════════
    await runStep('TEST A1: Question Bank (6 question types + duplicate prevention)', async () => {
      const r1 = await apiReq('POST', '/api/online-exam/questions', {
        token: adminToken,
        body: {
          subject: 'Physics', chapter: 'Electricity', difficulty: 'EASY', type: 'SINGLE_CHOICE',
          questionText: `[${RUN_TAG}] What is the SI unit of electrical resistance?`,
          marks: 4, negativeMarks: 1,
          options: [
            { optionKey: 'A', optionText: 'Volt', isCorrect: false },
            { optionKey: 'B', optionText: 'Ohm', isCorrect: true },
            { optionKey: 'C', optionText: 'Ampere', isCorrect: false },
            { optionKey: 'D', optionText: 'Watt', isCorrect: false }
          ]
        }
      });
      assert(r1.status === 201, `Expected 201 for MCQ1, got ${r1.status}: ${JSON.stringify(r1.data)}`);
      qMcq1 = r1.data.data;
      cleanup.questionIds.push(qMcq1.id);

      // Duplicate question blocked
      const dupR = await apiReq('POST', '/api/online-exam/questions', {
        token: adminToken,
        body: {
          subject: 'Physics', type: 'SINGLE_CHOICE',
          questionText: `[${RUN_TAG}] What is the SI unit of electrical resistance?`,
          marks: 4,
          options: [
            { optionKey: 'A', optionText: 'Volt', isCorrect: false },
            { optionKey: 'B', optionText: 'Ohm', isCorrect: true }
          ]
        }
      });
      assert(dupR.status === 409, `Expected 409 duplicate question block, got ${dupR.status}`);

      const createMore = async (body) => {
        const res = await apiReq('POST', '/api/online-exam/questions', { token: adminToken, body });
        assert(res.status === 201, `Create question failed: ${res.status} ${JSON.stringify(res.data)}`);
        cleanup.questionIds.push(res.data.data.id);
        return res.data.data;
      };

      qMcq2 = await createMore({
        subject: 'Physics', chapter: 'Optics', difficulty: 'MEDIUM', type: 'SINGLE_CHOICE',
        questionText: `[${RUN_TAG}] Which lens converges parallel rays of light?`,
        marks: 4, negativeMarks: 1,
        options: [
          { optionKey: 'A', optionText: 'Convex lens', isCorrect: true },
          { optionKey: 'B', optionText: 'Concave lens', isCorrect: false }
        ]
      });
      qTrueFalse = await createMore({
        subject: 'Physics', chapter: 'Units', difficulty: 'EASY', type: 'TRUE_FALSE',
        questionText: `[${RUN_TAG}] Electric current is a scalar quantity.`,
        marks: 1, negativeMarks: 0,
        options: [
          { optionKey: 'A', optionText: 'True', isCorrect: true },
          { optionKey: 'B', optionText: 'False', isCorrect: false }
        ]
      });
      qNumerical = await createMore({
        subject: 'Physics', chapter: 'Kinematics', difficulty: 'HARD', type: 'NUMERICAL',
        questionText: `[${RUN_TAG}] If u=0, a=2 m/s^2, t=5 s, find velocity v in m/s.`,
        correctAnswerText: '10', answerTolerance: 0.01, marks: 2, negativeMarks: 0
      });
      qFillBlank = await createMore({
        subject: 'Physics', chapter: 'Electricity', difficulty: 'EASY', type: 'FILL_IN_BLANK',
        questionText: `[${RUN_TAG}] The instrument used to measure electric current is ____.`,
        correctAnswerText: 'Ammeter|ammeter', marks: 1, negativeMarks: 0
      });
      qSubjective = await createMore({
        subject: 'Physics', chapter: 'Laws of Motion', difficulty: 'MEDIUM', type: 'SHORT_ANSWER',
        questionText: `[${RUN_TAG}] State Ohm's Law and mention one limitation.`,
        correctAnswerText: 'V is proportional to I at constant temperature.', marks: 5, negativeMarks: 0
      });
      return { createdTypes: 6, totalMarks: 17 };
    });

    await runStep('TEST A2: Exam Creation Validation, Teacher RBAC, Draft & Duplicate Prevention', async () => {
      // Invalid: passingMarks > totalMarks
      const inv1 = await apiReq('POST', '/api/online-exam/exams', {
        token: adminToken,
        body: { title: `${RUN_TAG} Bad1`, subject: 'Physics', standard: '12th', section: 'A', totalMarks: 10, passingMarks: 15, durationMinutes: 30, startDateTime: oneHourAgo, endDateTime: twoHoursLater }
      });
      assert(inv1.status === 400, `Expected 400 for passingMarks>totalMarks, got ${inv1.status}`);

      // Invalid: endDateTime <= startDateTime
      const inv2 = await apiReq('POST', '/api/online-exam/exams', {
        token: adminToken,
        body: { title: `${RUN_TAG} Bad2`, subject: 'Physics', standard: '12th', section: 'A', totalMarks: 10, passingMarks: 4, durationMinutes: 30, startDateTime: twoHoursLater, endDateTime: oneHourAgo }
      });
      assert(inv2.status === 400, `Expected 400 for end<=start, got ${inv2.status}`);

      // Unauthorized teacher creating exam for Biology / Class 10th (teacher is only 12th A Physics)
      const unauthT = await apiReq('POST', '/api/online-exam/exams', {
        token: teacherToken,
        body: { title: `${RUN_TAG} Wrong Class`, subject: 'Biology', standard: '10th', section: 'B', totalMarks: 20, passingMarks: 8, durationMinutes: 30, startDateTime: oneHourAgo, endDateTime: twoHoursLater }
      });
      assert(unauthT.status === 403, `Expected 403 for unauthorized teacher class/subject, got ${unauthT.status}`);

      // Authorized teacher creates valid draft exam (totalMarks = 17 matching our 6 questions)
      const okT = await apiReq('POST', '/api/online-exam/exams', {
        token: teacherToken,
        body: {
          title: `${RUN_TAG} Physics Comprehensive Test`,
          subject: 'Physics',
          standard: '12th',
          section: 'A',
          examType: 'MID_TERM',
          totalMarks: 17,
          passingMarks: 7,
          durationMinutes: 30,
          negativeMarking: true,
          negativeMarkValue: 1,
          maxAttempts: 1,
          resultReleaseMode: 'MANUAL',
          startDateTime: oneHourAgo,
          endDateTime: twoHoursLater,
          questionIds: [qMcq1.id, qMcq2.id, qTrueFalse.id, qNumerical.id, qFillBlank.id, qSubjective.id]
        }
      });
      assert(okT.status === 201, `Authorized teacher exam creation failed: ${okT.status} ${JSON.stringify(okT.data)}`);
      assert(okT.data.data.status === 'DRAFT' && okT.data.data.workflowStage === 'DRAFT', 'Must start as DRAFT');
      mainExamId = okT.data.data.id;
      cleanup.examIds.push(mainExamId);

      // Duplicate exam prevention
      const dupExam = await apiReq('POST', '/api/online-exam/exams', {
        token: teacherToken,
        body: {
          title: `${RUN_TAG} Physics Comprehensive Test`,
          subject: 'Physics', standard: '12th', section: 'A', totalMarks: 17, passingMarks: 7,
          durationMinutes: 30, startDateTime: oneHourAgo, endDateTime: twoHoursLater
        }
      });
      assert(dupExam.status === 409, `Expected 409 for duplicate exam, got ${dupExam.status}`);

      // Admin publishes mainExam
      const pubRes = await apiReq('POST', `/api/online-exam/exams/${mainExamId}/publish`, { token: adminToken });
      assert(pubRes.status === 200, `Publish failed: ${pubRes.status} ${JSON.stringify(pubRes.data)}`);

      // Duplicate publication rejected
      const dupPub = await apiReq('POST', `/api/online-exam/exams/${mainExamId}/publish`, { token: adminToken });
      assert(dupPub.status === 409, `Expected 409 on duplicate publish, got ${dupPub.status}`);

      // Create future scheduled exam to verify pre-start block
      const fut = await apiReq('POST', '/api/online-exam/exams', {
        token: adminToken,
        body: {
          title: `${RUN_TAG} Future Exam`, subject: 'Physics', standard: '12th', section: 'A',
          totalMarks: 4, passingMarks: 2, durationMinutes: 20, startDateTime: tomorrowStart, endDateTime: tomorrowEnd,
          questionIds: [qMcq1.id]
        }
      });
      futureExamId = fut.data.data.id;
      cleanup.examIds.push(futureExamId);
      const futPub = await apiReq('POST', `/api/online-exam/exams/${futureExamId}/publish`, { token: adminToken });
      assert(futPub.status === 200, `Future exam publish failed: ${futPub.status}`);

      return { mainExamId, futureExamId, duplicateBlocked: true, unauthorizedTeacherBlocked: true };
    });

    // ═══════════════════════════════════════════════════════════════════════
    // TEST B: QUESTION PAPER PDF & DOCX UPLOAD, PREVIEW, VERIFY, APPROVE
    // ═══════════════════════════════════════════════════════════════════════
    await runStep('TEST B: PDF & DOCX Question Paper Upload, Preview, Verification & Unverified Publish Block', async () => {
      const exRes = await apiReq('POST', '/api/online-exam/exams', {
        token: adminToken,
        body: {
          title: `${RUN_TAG} Paper Upload Verification Exam`,
          subject: 'Physics', standard: '12th', section: 'A',
          totalMarks: 10, passingMarks: 4, durationMinutes: 30,
          startDateTime: oneHourAgo, endDateTime: twoHoursLater
        }
      });
      paperExamId = exRes.data.data.id;
      cleanup.examIds.push(paperExamId);

      // 1. Upload real PDF
      const pdfBuf = await generateTestPdfBuffer([
        'NALANDA PU COLLEGE - PHYSICS TEST',
        '1. Define Ohm Law and electric current resistance. [2 Marks]',
        'A) Voltage formula',
        'B) Resistance formula',
        '2. Calculate force on 2 kg mass at acceleration 5 m/s^2. [3 Marks]',
        '3. Explain refraction through a convex lens. [5 Marks]'
      ]);
      const pdfForm = new FormData();
      pdfForm.append('file', new Blob([pdfBuf], { type: 'application/pdf' }), `${RUN_TAG}_physics.pdf`);
      const pdfUp = await apiReq('POST', `/api/online-exam/exams/${paperExamId}/paper/upload`, {
        token: teacherToken, body: pdfForm
      });
      assert(pdfUp.status === 200, `PDF upload failed: ${pdfUp.status} ${JSON.stringify(pdfUp.data)}`);
      assert(pdfUp.data.data.paperVerificationStatus === 'PREVIEW', 'Paper must NOT be auto-approved');
      assert(pdfUp.data.data.paperExtractionReport.detectedQuestionCount >= 3, 'Should detect 3 questions in PDF');
      cleanup.uploadedFiles.push(pdfUp.data.data.questionPaperUrl);

      // 2. Upload real DOCX (with intentional missing Q#2 to test missing-number detection!)
      const docxBuf = generateTestDocxBuffer([
        'PHYSICS ASSESSMENT PAPER',
        '1. State Newton second law of force and acceleration. [5 Marks]',
        '3. Derive formula for kinetic energy and velocity. [5 Marks]'
      ]);
      const docxForm = new FormData();
      docxForm.append('file', new Blob([docxBuf], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), `${RUN_TAG}_physics.docx`);
      const docxUp = await apiReq('POST', `/api/online-exam/exams/${paperExamId}/paper/upload`, {
        token: teacherToken, body: docxForm
      });
      assert(docxUp.status === 200, `DOCX upload failed: ${docxUp.status} ${JSON.stringify(docxUp.data)}`);
      assert(docxUp.data.data.paperExtractionReport.missingQuestionNumbers.includes(2), 'DOCX should flag missing question #2');
      cleanup.uploadedFiles.push(docxUp.data.data.questionPaperUrl);

      // 3. Preview endpoint returns original file + extraction report
      const prev = await apiReq('GET', `/api/online-exam/exams/${paperExamId}/paper/preview`, { token: teacherToken });
      assert(prev.status === 200 && prev.data.data.extractionReport.fileType === 'DOCX', 'Preview failed');

      // 4. Reject publishing UNVERIFIED paper!
      const blockedPub = await apiReq('POST', `/api/online-exam/exams/${paperExamId}/publish`, { token: adminToken });
      assert(blockedPub.status === 400, `Expected 400 when publishing unverified paper, got ${blockedPub.status}`);

      // 5. Reject direct approval before manual verification!
      const blockedApprove = await apiReq('POST', `/api/online-exam/exams/${paperExamId}/paper/approve`, { token: adminToken, body: {} });
      assert(blockedApprove.status === 400, `Expected 400 approving before verify, got ${blockedApprove.status}`);

      // 6. Teacher verifies & corrects extracted content
      const ver = await apiReq('POST', `/api/online-exam/exams/${paperExamId}/paper/verify`, {
        token: teacherToken,
        body: {
          verificationNotes: 'Fixed numbering and confirmed total marks = 10.',
          verifiedQuestions: [
            { questionNumber: 1, questionText: 'State Newton second law.', marks: 5 },
            { questionNumber: 2, questionText: 'Derive formula for kinetic energy.', marks: 5 }
          ]
        }
      });
      assert(ver.status === 200 && ver.data.data.paperVerificationStatus === 'VERIFICATION', 'Verify step failed');

      // 7. Admin explicitly approves paper -> Publish now SUCCEEDS!
      const app = await apiReq('POST', `/api/online-exam/exams/${paperExamId}/paper/approve`, {
        token: adminToken, body: { remarks: 'Verified against syllabus.' }
      });
      assert(app.status === 200 && app.data.data.paperVerificationStatus === 'APPROVED', 'Approve failed');

      const pubOk = await apiReq('POST', `/api/online-exam/exams/${paperExamId}/publish`, { token: adminToken });
      assert(pubOk.status === 200, `Publish after explicit approval failed: ${pubOk.status}`);

      return {
        pdfQuestionsDetected: pdfUp.data.data.paperExtractionReport.detectedQuestionCount,
        docxMissingDetected: docxUp.data.data.paperExtractionReport.missingQuestionNumbers,
        unverifiedPublishBlocked: true,
        approvedPublishSucceeded: true
      };
    });

    // ═══════════════════════════════════════════════════════════════════════
    // TEST C: STUDENT ACCESS, AUTH, ELIGIBILITY & IDOR ISOLATION
    // ═══════════════════════════════════════════════════════════════════════
    await runStep('TEST C: Student Login, Wrong Credentials, RBAC Block, Class Eligibility & IDOR Isolation', async () => {
      // Valid student login
      const loginOk = await apiReq('POST', '/api/auth/login', {
        body: { email: stuA.user.email, password: 'TestPass@123' }
      });
      assert(loginOk.status === 200 && loginOk.data.token, `Student valid login failed: ${loginOk.status}`);

      // Invalid password rejected
      const loginBad = await apiReq('POST', '/api/auth/login', {
        body: { email: stuA.user.email, password: 'WrongPassword!' }
      });
      assert(loginBad.status === 401 || loginBad.status === 400, `Invalid login should fail, got ${loginBad.status}`);

      // Student blocked from Question Bank & Exam Details (answer keys!)
      const stuQBank = await apiReq('GET', '/api/online-exam/questions', { token: stuA.token });
      assert(stuQBank.status === 403, `Student accessed question bank! Got ${stuQBank.status}`);
      const stuExamAdmin = await apiReq('GET', `/api/online-exam/exams/${mainExamId}`, { token: stuA.token });
      assert(stuExamAdmin.status === 403, `Student accessed exam answer keys! Got ${stuExamAdmin.status}`);

      // Wrong class student (11th) blocked from 12th exam lobby & start
      const wrongLobby = await apiReq('GET', `/api/online-exam/student/exams/${mainExamId}/lobby`, { token: stuWrongClass.token });
      assert(wrongLobby.status === 403, `Wrong-class student accessed lobby! Got ${wrongLobby.status}`);
      const wrongStart = await apiReq('POST', `/api/online-exam/student/exams/${mainExamId}/start`, { token: stuWrongClass.token });
      assert(wrongStart.status === 403, `Wrong-class student started exam! Got ${wrongStart.status}`);

      // Eligible student blocked before exam startTime
      const earlyStart = await apiReq('POST', `/api/online-exam/student/exams/${futureExamId}/start`, { token: stuA.token });
      assert(earlyStart.status === 403, `Student started exam before start time! Got ${earlyStart.status}`);

      // Eligible Student A starts live exam (test concurrent double-start idempotency too!)
      const [s1, s2] = await Promise.all([
        apiReq('POST', `/api/online-exam/student/exams/${mainExamId}/start`, { token: stuA.token }),
        apiReq('POST', `/api/online-exam/student/exams/${mainExamId}/start`, { token: stuA.token })
      ]);
      assert(s1.status === 200 && s2.status === 200, 'Concurrent start failed');
      assert(s1.data.data.attemptId === s2.data.data.attemptId, 'Duplicate concurrent attempt created!');
      stuAAttemptId = s1.data.data.attemptId;

      // IDOR Attack: Student B tries to read Student A's session, overwrite answer, and submit!
      const idorSess = await apiReq('GET', `/api/online-exam/student/attempts/${stuAAttemptId}/session`, { token: stuB.token });
      const idorAns = await apiReq('POST', `/api/online-exam/student/attempts/${stuAAttemptId}/answer`, {
        token: stuB.token, body: { questionId: qMcq1.id, selectedOptionKeys: ['A'] }
      });
      const idorSub = await apiReq('POST', `/api/online-exam/student/attempts/${stuAAttemptId}/submit`, { token: stuB.token });
      assert(idorSess.status === 403 && idorAns.status === 403 && idorSub.status === 403, 'IDOR protection FAILED!');

      // Concurrent session header check
      const concCheck = await apiReq('GET', `/api/online-exam/student/attempts/${stuAAttemptId}/session`, {
        token: stuA.token, headers: { 'x-exam-session-token': 'different-device-token' }
      });
      assert(concCheck.status === 200 && concCheck.data.data.concurrentSessionWarning === true, 'Concurrent session warning failed');

      return { idorBlocked: true, concurrentStartDeduplicated: true, wrongClassBlocked: true, earlyStartBlocked: true };
    });

    // ═══════════════════════════════════════════════════════════════════════
    // TEST D: LIVE EXAM ENGINE (AUTOSAVE, REVISION LOCK, REFRESH, AUTO-SUBMIT)
    // ═══════════════════════════════════════════════════════════════════════
    await runStep('TEST D: Live Exam Session, All Question Types, Stale Revision Guard, Refresh & Expiry Auto-Submit', async () => {
      const sess = await apiReq('GET', `/api/online-exam/student/attempts/${stuAAttemptId}/session`, { token: stuA.token });
      assert(sess.status === 200, `Session load failed: ${sess.status}`);
      assert(typeof sess.data.data.remainingSeconds === 'number' && sess.data.data.remainingSeconds > 0, 'Missing server remainingSeconds');
      // Verify NO answer keys leaked
      for (const q of sess.data.data.questions) {
        assert(q.correctAnswerText === undefined, 'correctAnswerText leaked!');
        for (const o of q.options || []) {
          assert(o.isCorrect === undefined, 'isCorrect leaked to student!');
        }
      }

      // Save answers:
      // qMcq1 (+4): correct B, rev=2
      await apiReq('POST', `/api/online-exam/student/attempts/${stuAAttemptId}/answer`, {
        token: stuA.token, body: { questionId: qMcq1.id, selectedOptionKeys: ['B'], isMarkedForReview: true, clientRevision: 2 }
      });
      // Stale out-of-order network packet rev=1 trying to overwrite B with wrong A -> MUST BE IGNORED!
      const stale = await apiReq('POST', `/api/online-exam/student/attempts/${stuAAttemptId}/answer`, {
        token: stuA.token, body: { questionId: qMcq1.id, selectedOptionKeys: ['A'], clientRevision: 1 }
      });
      assert(stale.data.staleIgnored === true, 'Stale revision should be ignored');

      // qMcq2 (+4/-1): WRONG B -> should deduct -1
      await apiReq('POST', `/api/online-exam/student/attempts/${stuAAttemptId}/answer`, {
        token: stuA.token, body: { questionId: qMcq2.id, selectedOptionKeys: ['B'], clientRevision: 1 }
      });
      // qTrueFalse (+1): UNANSWERED -> should score 0 (NO negative!)
      // qNumerical (+2): correct 10
      await apiReq('POST', `/api/online-exam/student/attempts/${stuAAttemptId}/answer`, {
        token: stuA.token, body: { questionId: qNumerical.id, answerText: '10', clientRevision: 1 }
      });
      // qFillBlank (+1): correct ammeter (case-insensitive)
      await apiReq('POST', `/api/online-exam/student/attempts/${stuAAttemptId}/answer`, {
        token: stuA.token, body: { questionId: qFillBlank.id, answerText: 'ammeter', clientRevision: 1 }
      });
      // qSubjective (+5): written response
      await apiReq('POST', `/api/online-exam/student/attempts/${stuAAttemptId}/answer`, {
        token: stuA.token, body: { questionId: qSubjective.id, answerText: 'At constant temperature, V = IR. Non-ohmic conductors like diodes are a limitation.', clientRevision: 1 }
      });

      // Verify neutral session log does NOT terminate exam
      const ev = await apiReq('POST', `/api/online-exam/student/attempts/${stuAAttemptId}/integrity-event`, {
        token: stuA.token, body: { eventType: 'TAB_VISIBILITY_CHANGE', details: 'Brief tab switch' }
      });
      assert(ev.status === 200 && ev.data.autoSubmitted === false, 'Browser event must NOT auto-terminate student');

      // Simulate browser refresh: reload session and verify confirmed answers survived & stale rev didn't clobber qMcq1
      const refreshSess = await apiReq('GET', `/api/online-exam/student/attempts/${stuAAttemptId}/session`, { token: stuA.token });
      assert(refreshSess.data.data.savedAnswers[qMcq1.id].selectedOptionKeys[0] === 'B', 'Refresh recovery failed or stale rev overwrote answer!');
      assert(refreshSess.data.data.savedAnswers[qMcq1.id].isMarkedForReview === true, 'Mark for review lost on refresh!');

      // Submit manually + test idempotent double-submit!
      const [sub1, sub2] = await Promise.all([
        apiReq('POST', `/api/online-exam/student/attempts/${stuAAttemptId}/submit`, { token: stuA.token, body: { isAuto: false } }),
        apiReq('POST', `/api/online-exam/student/attempts/${stuAAttemptId}/submit`, { token: stuA.token, body: { isAuto: false } })
      ]);
      assert(sub1.status === 200 && sub2.status === 200, 'Idempotent submit failed');
      assert(sub1.data.data.scoreObtained === null && sub1.data.data.isResultReleased === false, 'Unpublished score leaked on submit!');

      // Verify completed exam cannot be restarted (maxAttempts=1)
      const restartBlocked = await apiReq('POST', `/api/online-exam/student/exams/${mainExamId}/start`, { token: stuA.token });
      assert(restartBlocked.status === 403, `Completed exam allowed restart! Got ${restartBlocked.status}`);

      // Verify Automatic Submission on Timer Expiry (Student B starts, we simulate expired server deadline, next call auto-submits!)
      const sbStart = await apiReq('POST', `/api/online-exam/student/exams/${mainExamId}/start`, { token: stuB.token });
      const sbAttemptId = sbStart.data.data.attemptId;
      await apiReq('POST', `/api/online-exam/student/attempts/${sbAttemptId}/answer`, {
        token: stuB.token, body: { questionId: qMcq1.id, selectedOptionKeys: ['B'], clientRevision: 1 }
      });
      await prisma.onlineExamAttempt.update({
        where: { id: sbAttemptId },
        data: { deadlineTime: new Date(Date.now() - 10000) }
      });
      const expCheck = await apiReq('GET', `/api/online-exam/student/attempts/${sbAttemptId}/session`, { token: stuB.token });
      assert(expCheck.status === 200 && expCheck.data.autoSubmitted === true, 'Expired attempt did not auto-submit!');

      return { staleRevisionIgnored: true, refreshRecovered: true, idempotentSubmit: true, expiryAutoSubmit: true, sbAttemptId };
    });

    // ═══════════════════════════════════════════════════════════════════════
    // TEST E: OBJECTIVE + NEGATIVE MARKING + SUBJECTIVE EVALUATION
    // ═══════════════════════════════════════════════════════════════════════
    await runStep('TEST E: Evaluation Accuracy (MCQ, Negative Marking, Unanswered, Partial/Full/Zero Subjective & Max Cap)', async () => {
      // Check Student A's objective preliminary evaluation:
      // qMcq1 (+4), qMcq2 (-1), qTrueFalse (0), qNumerical (+2), qFillBlank (+1) => Objective Subtotal = 4 - 1 + 0 + 2 + 1 = 6
      const beforeGrade = await prisma.onlineExamAttempt.findUnique({ where: { id: stuAAttemptId } });
      assert(beforeGrade.status === 'EVALUATION_PENDING', `Expected EVALUATION_PENDING, got ${beforeGrade.status}`);
      assert(beforeGrade.pendingSubjectiveCount === 1, `Expected 1 pending subjective, got ${beforeGrade.pendingSubjectiveCount}`);
      assert(Math.abs(beforeGrade.scoreObtained - 6) < 0.01, `Objective subtotal mismatch: expected 6, got ${beforeGrade.scoreObtained}`);

      // Reject subjective marks > maxMarks (6 > 5)
      const overCap = await apiReq('POST', `/api/online-exam/admin/attempts/${stuAAttemptId}/grade-subjective`, {
        token: teacherToken,
        body: { grades: [{ questionId: qSubjective.id, marksAwarded: 6 }] }
      });
      assert(overCap.status === 400, `Expected 400 for marks > maxMarks, got ${overCap.status}`);

      // Grade with PARTIAL marks (3.5 / 5) -> Total = 6 + 3.5 = 9.5 / 17 (55.88%, PASS >= 7, Grade C)
      const partialGrade = await apiReq('POST', `/api/online-exam/admin/attempts/${stuAAttemptId}/grade-subjective`, {
        token: teacherToken,
        body: {
          grades: [{ questionId: qSubjective.id, marksAwarded: 3.5, feedback: 'Clear statement; mention temperature condition.' }],
          teacherRemarks: 'Good effort on conceptual questions.'
        }
      });
      assert(partialGrade.status === 200, `Partial grading failed: ${partialGrade.status}`);
      const gradedA = partialGrade.data.data.attempt;
      assert(gradedA.status === 'EVALUATED', `Expected EVALUATED, got ${gradedA.status}`);
      assert(Math.abs(gradedA.scoreObtained - 9.5) < 0.01, `Expected final score 9.5, got ${gradedA.scoreObtained}`);
      assert(gradedA.isPassed === true && gradedA.grade === 'C', `Expected PASS Grade C, got passed=${gradedA.isPassed} grade=${gradedA.grade}`);

      // Also grade Student B with 0 subjective marks so no pending evaluations block Test F
      const sbAtt = await prisma.onlineExamAttempt.findFirst({ where: { examId: mainExamId, studentId: stuB.student.id } });
      const zeroGrade = await apiReq('POST', `/api/online-exam/admin/attempts/${sbAtt.id}/grade-subjective`, {
        token: teacherToken,
        body: { grades: [{ questionId: qSubjective.id, marksAwarded: 0 }], teacherRemarks: 'Needs revision.' }
      });
      assert(zeroGrade.status === 200 && zeroGrade.data.data.attempt.scoreObtained === 4 && zeroGrade.data.data.attempt.isPassed === false, 'Zero subjective grading mismatch');

      return { stuAFinalScore: gradedA.scoreObtained, stuAGrade: gradedA.grade, maxMarksCapEnforced: true, stuBZeroSubjectiveScore: 4 };
    });

    // ═══════════════════════════════════════════════════════════════════════
    // TEST F: RESULT LIFECYCLE, UNPUBLISHED BLOCK, REPORT CARD & ANALYTICS
    // ═══════════════════════════════════════════════════════════════════════
    await runStep('TEST F: Result Workflow, Unauthorized Publish Block, Report Card & Real Analytics', async () => {
      // Student A CANNOT view unpublished result yet
      const unpubView = await apiReq('GET', `/api/online-exam/student/attempts/${stuAAttemptId}/result`, { token: stuA.token });
      assert(unpubView.status === 200 && unpubView.data.isResultReleased === false, 'Student saw unpublished result!');
      assert(unpubView.data.data.scoreObtained === undefined, 'Score leaked in unpublished result payload!');

      // Student CANNOT publish results
      const stuPub = await apiReq('POST', `/api/online-exam/exams/${mainExamId}/publish-results`, { token: stuA.token });
      assert(stuPub.status === 403, `Student published results! Got ${stuPub.status}`);

      // Generate -> Review -> Publish
      const gen = await apiReq('POST', `/api/online-exam/exams/${mainExamId}/generate-results`, { token: adminToken });
      assert(gen.status === 200 && gen.data.data.resultStatus === 'RESULT_GENERATED', 'Generate results failed');

      const rev = await apiReq('POST', `/api/online-exam/exams/${mainExamId}/review-results`, { token: adminToken, body: { notes: 'Verified all marks' } });
      assert(rev.status === 200 && rev.data.data.resultStatus === 'RESULT_REVIEWED', 'Review results failed');

      const pub = await apiReq('POST', `/api/online-exam/exams/${mainExamId}/publish-results`, { token: adminToken });
      assert(pub.status === 200 && pub.data.data.resultStatus === 'RESULT_PUBLISHED', 'Publish results failed');

      // Student A views published printable Report Card
      const pubView = await apiReq('GET', `/api/online-exam/student/attempts/${stuAAttemptId}/result`, { token: stuA.token });
      assert(pubView.status === 200 && pubView.data.isResultReleased === true, 'Published report card not visible!');
      assert(pubView.data.data.scoreObtained === 9.5 && pubView.data.data.grade === 'C', 'Report card score/grade mismatch');
      assert(pubView.data.data.teacherRemarks === 'Good effort on conceptual questions.', 'Teacher remarks missing on report card');

      // Student B still BLOCKED from viewing Student A's published report card (IDOR check!)
      const idorRes = await apiReq('GET', `/api/online-exam/student/attempts/${stuAAttemptId}/result`, { token: stuB.token });
      assert(idorRes.status === 403, 'IDOR on published report card!');

      // Verify Real Analytics & Audit Logs
      const ana = await apiReq('GET', `/api/online-exam/analytics/exam/${mainExamId}`, { token: adminToken });
      assert(ana.status === 200, 'Analytics failed');
      const sum = ana.data.data.summary;
      assert(sum.startedStudents === 2 && sum.completedStudents === 2 && sum.passCount === 1 && sum.failCount === 1, `Analytics mismatch: ${JSON.stringify(sum)}`);
      assert(sum.highestMarks === 9.5 && sum.lowestMarks === 4, 'High/Low marks mismatch');

      const audit = await apiReq('GET', `/api/online-exam/exams/${mainExamId}/audit-logs`, { token: adminToken });
      const actions = new Set((audit.data.data || []).map(l => l.action));
      assert(actions.has('EXAM_CREATED') && actions.has('EXAM_PUBLISHED') && actions.has('STUDENT_EXAM_STARTED') && actions.has('RESULTS_PUBLISHED'), `Missing audit actions: ${[...actions]}`);

      return {
        unpublishedBlocked: true,
        publishedReportCardOk: true,
        analyticsSummary: sum,
        auditEventsRecorded: actions.size
      };
    });

    // ═══════════════════════════════════════════════════════════════════════
    // TEST G: CONCURRENCY & LOAD SIMULATION (10, 50, 100, 200 STUDENTS)
    // ═══════════════════════════════════════════════════════════════════════
    await runStep('TEST G: Concurrency & Load Benchmark (10, 50, 100, and 200 Simultaneous Students)', async () => {
      const loadClass = `LOAD_${RUN_TAG}`;
      // Create 1 load exam with 4 objective questions (totalMarks = 10)
      const loadExamRes = await apiReq('POST', '/api/online-exam/exams', {
        token: adminToken,
        body: {
          title: `${RUN_TAG} Concurrency Benchmark Exam`,
          subject: 'Physics', standard: loadClass, section: 'A',
          totalMarks: 10, passingMarks: 4, durationMinutes: 30,
          negativeMarking: true, negativeMarkValue: 1, maxAttempts: 1,
          resultReleaseMode: 'IMMEDIATE',
          startDateTime: oneHourAgo, endDateTime: twoHoursLater,
          questionIds: [qMcq1.id, qMcq2.id, qTrueFalse.id, qFillBlank.id]
        }
      });
      assert(loadExamRes.status === 201, `Load exam create failed: ${loadExamRes.status}`);
      const loadExamId = loadExamRes.data.data.id;
      cleanup.examIds.push(loadExamId);
      const loadPub = await apiReq('POST', `/api/online-exam/exams/${loadExamId}/publish`, { token: adminToken });
      assert(loadPub.status === 200, `Load exam publish failed: ${loadPub.status}`);

      // Pre-create 200 isolated test students in bulk (fast!)
      const totalLoadStudents = 200;
      const loadUsers = [];
      for (let i = 1; i <= totalLoadStudents; i++) {
        loadUsers.push({
          name: `${RUN_TAG} LoadStu ${i}`,
          email: `${RUN_TAG.toLowerCase()}_load_${i}@test.local`,
          password_hash: pwHash,
          role: 'student',
          isActive: true
        });
      }
      await prisma.user.createMany({ data: loadUsers });
      const createdLoadUsers = await prisma.user.findMany({
        where: { email: { startsWith: `${RUN_TAG.toLowerCase()}_load_` } },
        orderBy: { email: 'asc' }
      });
      createdLoadUsers.forEach(u => cleanup.userIds.push(u.id));

      await prisma.student.createMany({
        data: createdLoadUsers.map((u, idx) => ({
          userId: u.id,
          studentId: `LOAD_${RUN_TAG}_${idx + 1}`,
          name: u.name,
          email: u.email,
          standard: loadClass,
          section: 'A',
          rollNumber: String(idx + 1)
        }))
      });
      const createdLoadStudents = await prisma.student.findMany({
        where: { studentId: { startsWith: `LOAD_${RUN_TAG}_` } }
      });
      createdLoadStudents.forEach(s => cleanup.studentIds.push(s.id));

      const tokens = createdLoadUsers.map(u => signToken(u));
      const tiers = [10, 50, 100, 200];
      const tierReports = [];

      for (const tierSize of tiers) {
        // Clear previous tier attempts on loadExam so each tier runs fresh from 0 attempts
        await prisma.onlineExamAttempt.deleteMany({ where: { examId: loadExamId } });

        const tierTokens = tokens.slice(0, tierSize);
        const startLatencies = [];
        const saveLatencies = [];
        const submitLatencies = [];
        let errors = 0;
        let submittedOk = 0;

        const tStart = performance.now();
        await Promise.all(
          tierTokens.map(async (tok, idx) => {
            try {
              const st = await apiReq('POST', `/api/online-exam/student/exams/${loadExamId}/start`, { token: tok });
              startLatencies.push(st.latencyMs);
              if (!st.ok) { errors++; return; }
              const attId = st.data.data.attemptId;

              const sess = await apiReq('GET', `/api/online-exam/student/attempts/${attId}/session`, { token: tok });
              startLatencies.push(sess.latencyMs);
              if (!sess.ok) { errors++; return; }

              // 2 concurrent answer saves per student
              const a1 = await apiReq('POST', `/api/online-exam/student/attempts/${attId}/answer`, {
                token: tok, body: { questionId: qMcq1.id, selectedOptionKeys: ['B'], clientRevision: 1 }
              });
              const a2 = await apiReq('POST', `/api/online-exam/student/attempts/${attId}/answer`, {
                token: tok, body: { questionId: qMcq2.id, selectedOptionKeys: [idx % 2 === 0 ? 'A' : 'B'], clientRevision: 1 }
              });
              saveLatencies.push(a1.latencyMs, a2.latencyMs);
              if (!a1.ok || !a2.ok) { errors++; return; }

              const sub = await apiReq('POST', `/api/online-exam/student/attempts/${attId}/submit`, { token: tok, body: { isAuto: false } });
              submitLatencies.push(sub.latencyMs);
              if (sub.ok && sub.data.success) submittedOk++;
              else errors++;
            } catch {
              errors++;
            }
          })
        );
        const totalMs = Math.round(performance.now() - tStart);
        const health = await apiReq('GET', '/health');

        const report = {
          students: tierSize,
          totalElapsedMs: totalMs,
          startLoadP50Ms: percentile(startLatencies, 50),
          startLoadP95Ms: percentile(startLatencies, 95),
          answerSaveP50Ms: percentile(saveLatencies, 50),
          answerSaveP95Ms: percentile(saveLatencies, 95),
          submitP50Ms: percentile(submitLatencies, 50),
          submitP95Ms: percentile(submitLatencies, 95),
          submissionSuccessRate: `${Math.round((submittedOk / tierSize) * 1000) / 10}%`,
          errorRate: `${Math.round((errors / tierSize) * 1000) / 10}%`,
          gatewayMemory: health.data?.memory || null
        };
        tierReports.push(report);
        console.log(`   📊 Load Tier ${tierSize} students:`, JSON.stringify(report));
        assert(submittedOk === tierSize && errors === 0, `Tier ${tierSize} had failures: ok=${submittedOk}, errors=${errors}`);
      }

      return { tierReports };
    });

    console.log('\n🎉 ALL E2E TESTS A–G PASSED WITH ZERO FAILURES!\n');
  } finally {
    // 100% CLEANUP of all isolated test records & files
    console.log('🧹 Cleaning up all isolated E2E test records and temporary files...');
    try {
      if (cleanup.examIds.length > 0) {
        await prisma.onlineExamAuditLog.deleteMany({ where: { examId: { in: cleanup.examIds } } });
        await prisma.onlineExam.deleteMany({ where: { id: { in: cleanup.examIds } } });
      }
      if (cleanup.questionIds.length > 0) {
        await prisma.onlineQuestion.deleteMany({ where: { id: { in: cleanup.questionIds } } });
      }
      if (cleanup.studentIds.length > 0) {
        await prisma.student.deleteMany({ where: { id: { in: cleanup.studentIds } } });
      }
      if (cleanup.teacherIds.length > 0) {
        await prisma.teacher.deleteMany({ where: { id: { in: cleanup.teacherIds } } });
      }
      if (cleanup.userIds.length > 0) {
        await prisma.user.deleteMany({ where: { id: { in: cleanup.userIds } } });
      }
      await prisma.parentNotice.deleteMany({ where: { title: { contains: RUN_TAG } } });

      for (const pubUrl of cleanup.uploadedFiles) {
        if (!pubUrl) continue;
        const diskPath = path.resolve(process.cwd(), 'uploads', 'online_exams', path.basename(pubUrl));
        if (fs.existsSync(diskPath)) fs.unlinkSync(diskPath);
      }
      console.log('✅ Cleanup complete — database & uploads directory restored to clean state.');
    } catch (cleanErr) {
      console.error('⚠️ Cleanup warning:', cleanErr.message);
    }
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('\n💥 E2E Suite failed:', err);
  process.exit(1);
});
