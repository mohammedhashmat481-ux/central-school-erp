import crypto from 'crypto';

// ─── Constants ────────────────────────────────────────────────────────────────
export const WORKFLOW_STAGES = [
  'DRAFT',
  'PAPER_UPLOADED',
  'VERIFICATION',
  'APPROVED',
  'SCHEDULED',
  'PUBLISHED',
  'LIVE',
  'COMPLETED',
  'EVALUATION',
  'RESULT_READY',
  'RESULT_PUBLISHED',
  'CANCELLED'
];

export const PAPER_VERIFICATION_STATUSES = [
  'NONE',
  'UPLOADED',
  'PROCESSING',
  'PREVIEW',
  'VERIFICATION',
  'APPROVED'
];

export const RESULT_STATUSES = [
  'EVALUATION_PENDING',
  'EVALUATION_COMPLETED',
  'RESULT_GENERATED',
  'RESULT_REVIEWED',
  'RESULT_PUBLISHED'
];

export const QUESTION_TYPES = [
  'SINGLE_CHOICE',
  'MULTIPLE_CHOICE',
  'TRUE_FALSE',
  'FILL_IN_BLANK',
  'SHORT_ANSWER',
  'LONG_ANSWER',
  'NUMERICAL',
  'MATCH_FOLLOWING',
  'IMAGE_BASED',
  'DIAGRAM_BASED'
];

export const OBJECTIVE_QUESTION_TYPES = new Set([
  'SINGLE_CHOICE',
  'MULTIPLE_CHOICE',
  'TRUE_FALSE',
  'FILL_IN_BLANK',
  'NUMERICAL',
  'MATCH_FOLLOWING',
  'IMAGE_BASED'
]);

export const SUBJECTIVE_QUESTION_TYPES = new Set([
  'SHORT_ANSWER',
  'LONG_ANSWER',
  'DIAGRAM_BASED'
]);

export const OPTION_BASED_QUESTION_TYPES = new Set([
  'SINGLE_CHOICE',
  'MULTIPLE_CHOICE',
  'TRUE_FALSE',
  'IMAGE_BASED'
]);

export const DEFAULT_GRADING_SCALE = [
  { grade: 'A+', minPercent: 90, label: 'Outstanding' },
  { grade: 'A', minPercent: 80, label: 'Excellent' },
  { grade: 'B+', minPercent: 70, label: 'Very Good' },
  { grade: 'B', minPercent: 60, label: 'Good' },
  { grade: 'C', minPercent: 50, label: 'Satisfactory' },
  { grade: 'D', minPercent: 35, label: 'Pass' },
  { grade: 'F', minPercent: 0, label: 'Needs Improvement' }
];

// Allowed backend-enforced workflow transitions
const ALLOWED_WORKFLOW_TRANSITIONS = {
  DRAFT: ['DRAFT', 'PAPER_UPLOADED', 'VERIFICATION', 'APPROVED', 'SCHEDULED', 'PUBLISHED', 'LIVE', 'CANCELLED'],
  PAPER_UPLOADED: ['PAPER_UPLOADED', 'VERIFICATION', 'DRAFT', 'CANCELLED'],
  VERIFICATION: ['VERIFICATION', 'APPROVED', 'PAPER_UPLOADED', 'DRAFT', 'CANCELLED'],
  APPROVED: ['APPROVED', 'SCHEDULED', 'PUBLISHED', 'LIVE', 'CANCELLED'],
  SCHEDULED: ['SCHEDULED', 'PUBLISHED', 'LIVE', 'CANCELLED'],
  PUBLISHED: ['PUBLISHED', 'LIVE', 'COMPLETED', 'EVALUATION', 'RESULT_READY', 'RESULT_PUBLISHED', 'CANCELLED'],
  LIVE: ['LIVE', 'COMPLETED', 'EVALUATION', 'RESULT_READY', 'RESULT_PUBLISHED', 'CANCELLED'],
  COMPLETED: ['COMPLETED', 'EVALUATION', 'RESULT_READY', 'RESULT_PUBLISHED'],
  EVALUATION: ['EVALUATION', 'RESULT_READY', 'RESULT_PUBLISHED'],
  RESULT_READY: ['RESULT_READY', 'RESULT_PUBLISHED', 'EVALUATION'],
  RESULT_PUBLISHED: ['RESULT_PUBLISHED'],
  CANCELLED: ['CANCELLED', 'DRAFT']
};

export function canTransitionWorkflow(currentStage, targetStage) {
  const from = String(currentStage || 'DRAFT').toUpperCase();
  const to = String(targetStage || '').toUpperCase();
  const allowed = ALLOWED_WORKFLOW_TRANSITIONS[from];
  if (!allowed) return false;
  return allowed.includes(to);
}

// ─── Normalization Helpers ────────────────────────────────────────────────────
export function normalizeStd(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/^(class|std|grade)\s*/i, '')
    .replace(/(\d+)(st|nd|rd|th)\b/gi, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeSection(s) {
  return String(s || '').trim().toLowerCase();
}

export function isStaffRole(role) {
  const r = String(role || '').toLowerCase();
  return (
    r === 'admin' ||
    r === 'super admin' ||
    r === 'principal' ||
    r === 'teacher' ||
    r.includes('admin') ||
    r.includes('teacher')
  );
}

export function isAdminRole(role) {
  const r = String(role || '').toLowerCase();
  return r === 'admin' || r === 'super admin' || r === 'principal' || r.includes('admin');
}

export function computeGrade(percentage, gradingScale = null, isPassed = true) {
  if (!isPassed) return 'F';
  const pct = Number(percentage) || 0;
  const scale = Array.isArray(gradingScale) && gradingScale.length > 0
    ? [...gradingScale].sort((a, b) => Number(b.minPercent) - Number(a.minPercent))
    : DEFAULT_GRADING_SCALE;

  for (const band of scale) {
    if (pct >= Number(band.minPercent)) {
      return band.grade;
    }
  }
  return 'F';
}

// ─── Phase 2: Exam Configuration Validation ───────────────────────────────────
export function validateExamConfig(payload, { isPublishing = false, attachedQuestions = null, existingExam = null } = {}) {
  const errors = [];

  const title = String(payload.title ?? existingExam?.title ?? '').trim();
  const subject = String(payload.subject ?? existingExam?.subject ?? '').trim();
  const standard = String(payload.standard ?? existingExam?.standard ?? '').trim();
  const startRaw = payload.startDateTime ?? existingExam?.startDateTime;
  const endRaw = payload.endDateTime ?? existingExam?.endDateTime;

  const durationMinutes = Number(payload.durationMinutes ?? existingExam?.durationMinutes ?? 0);
  const totalMarks = Number(payload.totalMarks ?? existingExam?.totalMarks ?? 0);
  const passingMarks = Number(payload.passingMarks ?? existingExam?.passingMarks ?? 0);
  const maxAttempts = Number(payload.maxAttempts ?? existingExam?.maxAttempts ?? 1);
  const negativeMarkValue = Number(payload.negativeMarkValue ?? existingExam?.negativeMarkValue ?? 0);

  if (!title || title.length < 3) {
    errors.push('Examination title is required and must be at least 3 characters.');
  }
  if (!subject) {
    errors.push('Subject is required.');
  }
  if (!standard) {
    errors.push('Class / Standard is required.');
  }

  const startDt = startRaw ? new Date(startRaw) : null;
  const endDt = endRaw ? new Date(endRaw) : null;
  if (!startDt || Number.isNaN(startDt.getTime())) {
    errors.push('A valid examination start date & time is required.');
  }
  if (!endDt || Number.isNaN(endDt.getTime())) {
    errors.push('A valid examination end date & time is required.');
  }
  if (startDt && endDt && !Number.isNaN(startDt.getTime()) && !Number.isNaN(endDt.getTime())) {
    if (endDt.getTime() <= startDt.getTime()) {
      errors.push('End date & time must be strictly after start date & time.');
    }
  }

  if (!Number.isFinite(durationMinutes) || durationMinutes < 1 || durationMinutes > 480) {
    errors.push('Duration must be between 1 and 480 minutes.');
  }
  if (!Number.isFinite(totalMarks) || totalMarks <= 0) {
    errors.push('Total marks must be greater than 0.');
  }
  if (!Number.isFinite(passingMarks) || passingMarks < 0) {
    errors.push('Passing marks cannot be negative.');
  }
  if (Number.isFinite(totalMarks) && Number.isFinite(passingMarks) && passingMarks > totalMarks) {
    errors.push(`Passing marks (${passingMarks}) cannot exceed total marks (${totalMarks}).`);
  }
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 20) {
    errors.push('Maximum attempts must be an integer between 1 and 20.');
  }
  if (!Number.isFinite(negativeMarkValue) || negativeMarkValue < 0) {
    errors.push('Negative mark penalty cannot be negative.');
  }

  if (attachedQuestions && Array.isArray(attachedQuestions) && attachedQuestions.length > 0) {
    const sumMarks = Math.round(
      attachedQuestions.reduce((acc, q) => acc + (Number(q.marks) || Number(q.questionSnapshot?.marks) || 0), 0) * 100
    ) / 100;

    if (isPublishing && Math.abs(sumMarks - totalMarks) > 0.01) {
      errors.push(
        `Question marks total (${sumMarks}) does not match configured exam total marks (${totalMarks}). Update total marks or adjust question marks before publishing.`
      );
    }
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

// ─── Phase 2: Teacher Permission Enforcement ──────────────────────────────────
export async function checkTeacherExamAuthorization(prisma, user, { standard, section, subject }) {
  if (!user) {
    return { authorized: false, reason: 'User is not authenticated.' };
  }
  if (isAdminRole(user.role)) {
    return { authorized: true };
  }

  const roleLower = String(user.role || '').toLowerCase();
  if (!roleLower.includes('teacher')) {
    return { authorized: false, reason: 'Only administrators and authorized teachers can manage examinations.' };
  }

  const teacher = await prisma.teacher.findFirst({
    where: {
      OR: [
        ...(user.id ? [{ userId: user.id }] : []),
        ...(user.email ? [{ email: { equals: user.email, mode: 'insensitive' } }] : [])
      ]
    }
  });

  // If teacher profile does not have explicit class/subject restrictions assigned, allow
  if (!teacher) {
    return { authorized: true };
  }

  const assignedClass = String(teacher.assignedClass || '').trim();
  const assignedSection = String(teacher.assignedSection || '').trim();
  const primarySubject = String(teacher.primary_subject || '').trim();
  const secondarySubject = String(teacher.secondary_subject || '').trim();

  if (assignedClass && assignedClass.toLowerCase() !== 'all' && standard && standard.toLowerCase() !== 'all') {
    const allowedClasses = assignedClass.split(/[,;/]+/).map(c => normalizeStd(c)).filter(Boolean);
    const reqStd = normalizeStd(standard);
    if (allowedClasses.length > 0 && !allowedClasses.includes(reqStd)) {
      return {
        authorized: false,
        reason: `Teacher is only permitted to create examinations for assigned class (${assignedClass}), not ${standard}.`
      };
    }
  }

  if (
    assignedSection &&
    assignedSection.toLowerCase() !== 'all' &&
    section &&
    section.toLowerCase() !== 'all'
  ) {
    const allowedSections = assignedSection.split(/[,;/]+/).map(s => normalizeSection(s)).filter(Boolean);
    const reqSec = normalizeSection(section);
    if (allowedSections.length > 0 && !allowedSections.includes(reqSec)) {
      return {
        authorized: false,
        reason: `Teacher is only permitted for assigned section (${assignedSection}), not section ${section}.`
      };
    }
  }

  const permittedSubjects = [primarySubject, secondarySubject]
    .flatMap(s => String(s || '').split(/[,;/]+/))
    .map(s => s.trim().toLowerCase())
    .filter(Boolean);

  if (permittedSubjects.length > 0 && subject) {
    const reqSub = String(subject).trim().toLowerCase();
    const matchesSubject = permittedSubjects.some(ps => ps === reqSub || ps.includes(reqSub) || reqSub.includes(ps));
    if (!matchesSubject) {
      return {
        authorized: false,
        reason: `Teacher is not authorized to create exams for subject "${subject}". Permitted subjects: ${[primarySubject, secondarySubject].filter(Boolean).join(', ')}.`
      };
    }
  }

  return { authorized: true, teacher };
}

// ─── Phase 2: Duplicate Exam Prevention ───────────────────────────────────────
export async function checkDuplicateExam(prisma, { title, standard, section, subject, startDateTime, excludeExamId = null }) {
  if (!title || !standard || !subject || !startDateTime) return null;

  const startDt = new Date(startDateTime);
  if (Number.isNaN(startDt.getTime())) return null;

  const windowStart = new Date(startDt.getTime() - 12 * 60 * 60 * 1000);
  const windowEnd = new Date(startDt.getTime() + 12 * 60 * 60 * 1000);

  const candidates = await prisma.onlineExam.findMany({
    where: {
      ...(excludeExamId ? { id: { not: excludeExamId } } : {}),
      status: { notIn: ['ARCHIVED', 'CANCELLED'] },
      title: { equals: String(title).trim(), mode: 'insensitive' },
      subject: { equals: String(subject).trim(), mode: 'insensitive' },
      startDateTime: { gte: windowStart, lte: windowEnd }
    },
    select: { id: true, examCode: true, title: true, standard: true, section: true, startDateTime: true }
  });

  const targetStd = normalizeStd(standard);
  const targetSec = normalizeSection(section || 'all');

  return candidates.find(c => {
    const cStd = normalizeStd(c.standard);
    const cSec = normalizeSection(c.section || 'all');
    return cStd === targetStd && (cSec === targetSec || cSec === 'all' || targetSec === 'all');
  }) || null;
}

// ─── Phase 6 & 8: Strict Student Identity Resolution (NO IDOR / NO DEMO FALLBACK) ─
export async function resolveAuthenticatedStudent(prisma, req) {
  const user = req.user;
  if (!user) return null;

  const staff = isStaffRole(user.role);

  // Only staff previewing the simulator may pass an explicit studentId override
  if (staff) {
    const explicitId = req.query?.studentId || req.body?.studentId;
    if (explicitId) {
      const byExplicit = await prisma.student.findFirst({
        where: {
          OR: [{ id: String(explicitId) }, { studentId: String(explicitId) }]
        }
      });
      if (byExplicit) return { student: byExplicit, isStaffPreview: true };
    }
    return {
      student: {
        id: `preview-${user.id}`,
        studentId: 'STAFF-PREVIEW',
        name: `${user.name || 'Staff'} (Preview)`,
        standard: 'All',
        section: 'All',
        rollNumber: '00'
      },
      isStaffPreview: true
    };
  }

  // Strictly match ONLY the authenticated student's own record (ignore req.query.studentId / req.body.studentId!)
  const userEmail = String(user.email || '').trim();
  const userPhone = String(user.phone || '').trim();
  const userName = String(user.name || '').trim();
  const emailPrefix = userEmail.includes('@') ? userEmail.split('@')[0] : '';

  const orConditions = [];
  if (user.id) orConditions.push({ userId: user.id });
  if (userEmail) {
    orConditions.push({ email: { equals: userEmail, mode: 'insensitive' } });
    orConditions.push({ parentEmail: { equals: userEmail, mode: 'insensitive' } });
    orConditions.push({ studentId: { equals: userEmail, mode: 'insensitive' } });
  }
  if (emailPrefix && emailPrefix.length >= 3) {
    orConditions.push({ studentId: { equals: emailPrefix, mode: 'insensitive' } });
  }
  if (userPhone) {
    orConditions.push({ phone: userPhone });
    orConditions.push({ parentPhone: userPhone });
  }
  if (userName) {
    orConditions.push({ name: { equals: userName, mode: 'insensitive' } });
  }

  if (orConditions.length === 0) return null;

  const student = await prisma.student.findFirst({
    where: {
      leftSchoolStatus: false,
      OR: orConditions
    }
  });

  if (!student) return null;
  return { student, isStaffPreview: false };
}

// ─── Phase 6: Strict Student Eligibility Check ────────────────────────────────
export function isStudentEligibleForExam(student, exam, { isStaffPreview = false } = {}) {
  if (isStaffPreview) return { eligible: true };
  if (!student || !exam) return { eligible: false, reason: 'Invalid student or examination record.' };

  const stuStd = normalizeStd(student.standard);
  const stuSec = normalizeSection(student.section);

  const assignments = Array.isArray(exam.assignments) ? exam.assignments : [];

  if (assignments.length > 0) {
    const matched = assignments.some(a => {
      if (a.studentId) {
        return a.studentId === student.id || a.studentId === student.studentId;
      }
      const aStd = normalizeStd(a.standard);
      const aSec = normalizeSection(a.section);
      const stdMatch = !aStd || aStd === 'all' || aStd === stuStd;
      const secMatch = !aSec || aSec === 'all' || aSec === stuSec;
      return stdMatch && secMatch;
    });

    if (matched) return { eligible: true };
    return {
      eligible: false,
      reason: `This examination is not assigned to Class ${student.standard}${student.section ? ` (${student.section})` : ''}.`
    };
  }

  const examStd = normalizeStd(exam.standard);
  const examSec = normalizeSection(exam.section);
  const stdMatch = !examStd || examStd === 'all' || examStd === stuStd;
  const secMatch = !examSec || examSec === 'all' || examSec === stuSec;

  if (stdMatch && secMatch) return { eligible: true };
  return {
    eligible: false,
    reason: `This examination is assigned to Class ${exam.standard}${exam.section && exam.section !== 'All' ? ` - ${exam.section}` : ''}.`
  };
}

// ─── Phase 10: Result Visibility Policy ───────────────────────────────────────
export function isResultVisibleToStudent(exam, attempt) {
  if (!exam || !attempt) return false;
  if (attempt.status === 'INVALIDATED' || attempt.status === 'IN_PROGRESS' || attempt.status === 'NOT_STARTED') {
    return false;
  }
  if (attempt.status === 'EVALUATION_PENDING' || (attempt.pendingSubjectiveCount || 0) > 0) {
    return false;
  }

  // Explicit published result status ALWAYS unlocks result
  if (exam.resultStatus === 'RESULT_PUBLISHED' || exam.workflowStage === 'RESULT_PUBLISHED') {
    return true;
  }

  // Manual release mode MUST remain hidden until explicitly published
  if (exam.resultReleaseMode === 'MANUAL') {
    return false;
  }

  // Scheduled release mode unlocks only after configured release timestamp
  if (exam.resultReleaseMode === 'SCHEDULED') {
    if (!exam.resultReleaseTime) return false;
    return Date.now() >= new Date(exam.resultReleaseTime).getTime();
  }

  // IMMEDIATE release mode unlocks as soon as attempt is fully evaluated
  return attempt.status === 'EVALUATED';
}

// ─── Phase 8: Standardized Audit Logging ──────────────────────────────────────
export async function writeExamAuditLog(prisma, { examId = null, action, user = null, details = {} }) {
  try {
    await prisma.onlineExamAuditLog.create({
      data: {
        examId: examId || null,
        action: String(action),
        actorId: user?.id || null,
        actorName: user?.name || 'System',
        actorRole: user?.role || 'system',
        details
      }
    });
  } catch (err) {
    console.warn(`[OnlineExamAuditLog] Failed to write audit "${action}":`, err.message);
  }
}

// ─── Concurrency Helpers ──────────────────────────────────────────────────────
export function generateSessionToken() {
  return crypto.randomBytes(24).toString('hex');
}

/**
 * Computes a stable 32-bit signed integer lock key for PostgreSQL pg_advisory_xact_lock
 * so concurrent attempt start requests for the same (examId, studentId) serialize cleanly.
 */
export function computeAdvisoryLockKey(examId, studentId) {
  const hash = crypto.createHash('sha256').update(`${examId}:${studentId}`).digest();
  return hash.readInt32BE(0);
}

// ─── Question Validation (Phase 4) ────────────────────────────────────────────
export function validateQuestionPayload(payload) {
  const errors = [];
  const type = String(payload.type || 'SINGLE_CHOICE').toUpperCase();

  if (!QUESTION_TYPES.includes(type)) {
    errors.push(`Unsupported question type "${type}". Supported: ${QUESTION_TYPES.join(', ')}`);
  }
  if (!payload.subject || !String(payload.subject).trim()) {
    errors.push('Subject is required.');
  }
  if (!payload.questionText || !String(payload.questionText).trim()) {
    errors.push('Question text is required.');
  }

  const marks = Number(payload.marks ?? 1);
  const negativeMarks = Number(payload.negativeMarks ?? 0);
  if (!Number.isFinite(marks) || marks <= 0) {
    errors.push('Marks must be greater than 0.');
  }
  if (!Number.isFinite(negativeMarks) || negativeMarks < 0) {
    errors.push('Negative marks cannot be negative.');
  }

  if (OPTION_BASED_QUESTION_TYPES.has(type)) {
    const options = Array.isArray(payload.options) ? payload.options : [];
    const minOptions = type === 'TRUE_FALSE' ? 2 : 2;
    if (options.length < minOptions) {
      errors.push(`${type} questions require at least ${minOptions} options.`);
    } else {
      const validOpts = options.filter(o => o.optionText !== undefined && String(o.optionText).trim().length > 0);
      if (validOpts.length < minOptions) {
        errors.push(`At least ${minOptions} non-empty options are required.`);
      }
      const correctOpts = options.filter(o => Boolean(o.isCorrect));
      if (correctOpts.length === 0) {
        errors.push('At least one option must be marked as correct.');
      }
      if ((type === 'SINGLE_CHOICE' || type === 'TRUE_FALSE') && correctOpts.length > 1) {
        errors.push(`${type} questions must have exactly one correct option.`);
      }
    }
  } else if (type === 'NUMERICAL') {
    const ans = String(payload.correctAnswerText ?? '').trim();
    if (!ans || Number.isNaN(Number(ans))) {
      errors.push('NUMERICAL questions require a valid numeric correctAnswerText.');
    }
  } else if (type === 'FILL_IN_BLANK') {
    if (!String(payload.correctAnswerText ?? '').trim()) {
      errors.push('FILL_IN_BLANK questions require a correctAnswerText (pipe-separate acceptable variants).');
    }
  } else if (type === 'MATCH_FOLLOWING') {
    const pairs = Array.isArray(payload.matchPairs) ? payload.matchPairs : [];
    if (pairs.length < 2) {
      errors.push('MATCH_FOLLOWING questions require at least 2 matchPairs entries.');
    }
  }

  return { valid: errors.length === 0, errors, normalizedType: type };
}
