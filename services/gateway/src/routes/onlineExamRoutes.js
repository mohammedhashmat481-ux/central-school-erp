import express from 'express';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import * as xlsx from 'xlsx';
import { prisma } from '../db/prisma.js';
import { protect, authorize } from '../middleware/authMiddleware.js';
import { resolveUploadSubdir } from '../db/storagePaths.js';
import {
  QUESTION_TYPES,
  OPTION_BASED_QUESTION_TYPES,
  SUBJECTIVE_QUESTION_TYPES,
  canTransitionWorkflow,
  isAdminRole,
  isStaffRole,
  computeGrade,
  validateExamConfig,
  validateQuestionPayload,
  checkTeacherExamAuthorization,
  checkDuplicateExam,
  resolveAuthenticatedStudent,
  isStudentEligibleForExam,
  isResultVisibleToStudent,
  writeExamAuditLog,
  generateSessionToken,
  computeAdvisoryLockKey
} from '../lib/onlineExam/examLifecycleService.js';
import { processUploadedQuestionPaper } from '../lib/onlineExam/paperUploadVerifier.js';
import {
  evaluateAttemptAuthoritatively,
  gradeSubjectiveAttempt
} from '../lib/onlineExam/evaluationEngine.js';
import {
  buildExamAnalytics,
  getInstitutionalAnalyticsSummary
} from '../lib/onlineExam/analyticsService.js';

const router = express.Router();

const PAPER_UPLOAD_DIR = resolveUploadSubdir('online_exams');

const ALLOWED_PAPER_EXTS = new Set(['.pdf', '.docx', '.txt', '.png', '.jpg', '.jpeg', '.webp']);
const ALLOWED_UPLOAD_EXTS = new Set(['.pdf', '.docx', '.txt', '.png', '.jpg', '.jpeg', '.webp', '.xlsx', '.xls', '.csv']);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 }, // 25 MB max
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!ALLOWED_UPLOAD_EXTS.has(ext)) {
      return cb(new Error(`Unsupported file extension "${ext}".`));
    }
    cb(null, true);
  }
});

const handleExamUpload = (req, res, next) => {
  upload.single('file')(req, res, (err) => {
    if (err) {
      return res.status(400).json({ success: false, message: err.message || 'Invalid file upload' });
    }
    next();
  });
};

// ─── Utility Helpers ──────────────────────────────────────────────────────────
function shuffleArray(array) {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function parseRandomPoolConfig(raw) {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try { return JSON.parse(raw); } catch { return {}; }
  }
  return typeof raw === 'object' ? { ...raw } : {};
}

function buildQuestionSnapshot(q, overrides = {}) {
  return {
    id: q.id,
    subject: q.subject,
    chapter: q.chapter || null,
    topic: q.topic || null,
    difficulty: q.difficulty || 'MEDIUM',
    type: q.type || 'SINGLE_CHOICE',
    questionText: q.questionText,
    questionImage: q.questionImage || null,
    diagramCaption: q.diagramCaption || null,
    correctAnswerText: q.correctAnswerText || null,
    answerTolerance: q.answerTolerance ?? null,
    matchPairs: q.matchPairs || null,
    marks: Number(overrides.marks ?? q.marks ?? 1.0),
    negativeMarks: Number(overrides.negativeMarks ?? q.negativeMarks ?? 0.0),
    explanation: q.explanation || null,
    explanationImage: q.explanationImage || null,
    options: (q.options || []).map(o => ({
      optionKey: o.optionKey,
      optionText: o.optionText,
      optionImage: o.optionImage || null,
      isCorrect: Boolean(o.isCorrect),
      orderIndex: o.orderIndex ?? 0
    }))
  };
}

function getEffectiveSecuritySettings(exam) {
  const poolConf = parseRandomPoolConfig(exam.randomPoolConfig);
  const stored = poolConf.securitySettings || {};
  return {
    securityMode: stored.securityMode || (exam.enableIntegrityShield ? 'STANDARD' : 'STANDARD'),
    requireFullscreen: Boolean(stored.requireFullscreen),
    restrictCopyPaste: Boolean(stored.restrictCopyPaste),
    monitorTabSwitch: stored.monitorTabSwitch !== false,
    maxViolations: Number(stored.maxViolations || exam.maxIntegrityViolations || 5),
    // Phase 8: Never auto-terminate or accuse students purely on browser events
    autoSubmitOnViolations: false,
    navigationMode: stored.navigationMode || exam.navigationMode || 'FREE',
    shuffleQuestions: stored.shuffleQuestions !== undefined ? Boolean(stored.shuffleQuestions) : exam.shuffleQuestions !== false,
    shuffleOptions: stored.shuffleOptions !== undefined ? Boolean(stored.shuffleOptions) : exam.shuffleOptions !== false,
    enableLiveProctoring: Boolean(stored.enableLiveProctoring),
    warningMessageTemplate: stored.warningMessageTemplate || ''
  };
}

function sanitizeFileName(originalName) {
  const ext = path.extname(originalName || '').toLowerCase();
  const base = path.basename(originalName || 'paper', ext).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
  return `${Date.now()}_${base || 'paper'}${ext}`;
}

async function resolveExamByIdOrCode(idOrCode, include = undefined) {
  const exam = await prisma.onlineExam.findFirst({
    where: { OR: [{ id: idOrCode }, { examCode: idOrCode }] },
    ...(include ? { include } : {})
  });
  return exam;
}

/**
 * Verifies attempt ownership for student endpoints (Phase 8 IDOR protection).
 * Returns { attempt, student, isStaffPreview } or sends 403/404 and returns null.
 */
async function resolveOwnedAttempt(req, res, attemptId, include = undefined) {
  const identity = await resolveAuthenticatedStudent(prisma, req);
  if (!identity) {
    res.status(403).json({
      success: false,
      message: 'Your account is not linked to an active student profile.'
    });
    return null;
  }

  const attempt = await prisma.onlineExamAttempt.findUnique({
    where: { id: attemptId },
    ...(include ? { include } : {})
  });
  if (!attempt) {
    res.status(404).json({ success: false, message: 'Examination attempt not found.' });
    return null;
  }

  if (!identity.isStaffPreview && attempt.studentId !== identity.student.id) {
    res.status(403).json({
      success: false,
      message: 'Access denied: you are not authorized to access another student\'s examination attempt.'
    });
    return null;
  }

  return { attempt, student: identity.student, isStaffPreview: identity.isStaffPreview };
}

// =============================================================================
// SECTION 1: QUESTION BANK MANAGEMENT (ADMIN & TEACHER ONLY)
// =============================================================================

router.get('/questions/metadata', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const questions = await prisma.onlineQuestion.findMany({
      where: { status: { not: 'ARCHIVED' } },
      select: { subject: true, chapter: true, topic: true, difficulty: true, type: true }
    });

    const subjects = [...new Set(questions.map(q => q.subject).filter(Boolean))].sort();
    const chapters = [...new Set(questions.map(q => q.chapter).filter(Boolean))].sort();
    const topics = [...new Set(questions.map(q => q.topic).filter(Boolean))].sort();

    res.json({
      success: true,
      data: {
        subjects,
        chapters,
        topics,
        difficulties: ['EASY', 'MEDIUM', 'HARD'],
        types: QUESTION_TYPES
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.get('/questions/template', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const format = (req.query.format || 'xlsx').toLowerCase();
    const templateRows = [
      {
        Subject: 'Physics',
        Chapter: 'Current Electricity',
        Topic: 'Ohm Law',
        Difficulty: 'MEDIUM',
        Type: 'SINGLE_CHOICE',
        'Question Text': 'What is the SI unit of electrical resistance?',
        'Option A': 'Volt',
        'Option B': 'Ohm',
        'Option C': 'Ampere',
        'Option D': 'Watt',
        'Correct Option': 'B',
        'Correct Answer Text': '',
        Marks: 1,
        'Negative Marks': 0.25,
        Explanation: 'Resistance is measured in Ohms (Ω).',
        Tags: 'physics, electricity'
      },
      {
        Subject: 'Physics',
        Chapter: 'Current Electricity',
        Topic: 'Power',
        Difficulty: 'EASY',
        Type: 'TRUE_FALSE',
        'Question Text': 'SI unit of electric current is Ampere.',
        'Option A': 'True',
        'Option B': 'False',
        'Option C': '',
        'Option D': '',
        'Correct Option': 'A',
        'Correct Answer Text': '',
        Marks: 1,
        'Negative Marks': 0,
        Explanation: 'Electric current is measured in Amperes (A).',
        Tags: 'physics, units'
      },
      {
        Subject: 'Physics',
        Chapter: 'Kinematics',
        Topic: 'Uniform Acceleration',
        Difficulty: 'MEDIUM',
        Type: 'NUMERICAL',
        'Question Text': 'A car starts from rest and accelerates at 2 m/s² for 5 s. Find its final velocity in m/s.',
        'Option A': '',
        'Option B': '',
        'Option C': '',
        'Option D': '',
        'Correct Option': '',
        'Correct Answer Text': '10',
        Marks: 2,
        'Negative Marks': 0,
        Explanation: 'v = u + at = 0 + 2 × 5 = 10 m/s.',
        Tags: 'kinematics, numerical'
      },
      {
        Subject: 'Physics',
        Chapter: 'Laws of Motion',
        Topic: 'Inertia',
        Difficulty: 'MEDIUM',
        Type: 'SHORT_ANSWER',
        'Question Text': 'State Newton\'s First Law of Motion with one real-life example.',
        'Option A': '',
        'Option B': '',
        'Option C': '',
        'Option D': '',
        'Correct Option': '',
        'Correct Answer Text': 'An object remains at rest or in uniform motion unless acted upon by an unbalanced external force.',
        Marks: 3,
        'Negative Marks': 0,
        Explanation: 'Evaluated by teacher (subjective).',
        Tags: 'newton, laws'
      }
    ];

    const ws = xlsx.utils.json_to_sheet(templateRows);
    const wb = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(wb, ws, 'Questions_Template');

    if (format === 'csv') {
      const csv = xlsx.utils.sheet_to_csv(ws);
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="online_exam_question_template.csv"');
      return res.send(csv);
    }

    const buf = xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="online_exam_question_template.xlsx"');
    res.send(buf);
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.get('/questions/export', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const { subject, difficulty, status = 'ACTIVE' } = req.query;
    const where = {
      ...(status !== 'ALL' ? { status } : {}),
      ...(subject && subject !== 'ALL' ? { subject: { equals: subject, mode: 'insensitive' } } : {}),
      ...(difficulty && difficulty !== 'ALL' ? { difficulty: difficulty.toUpperCase() } : {})
    };

    const questions = await prisma.onlineQuestion.findMany({
      where,
      include: { options: { orderBy: { orderIndex: 'asc' } } },
      orderBy: { createdAt: 'desc' },
      take: 2000
    });

    const rows = questions.map(q => {
      const optMap = {};
      const correctKeys = [];
      (q.options || []).forEach(o => {
        optMap[o.optionKey] = o.optionText;
        if (o.isCorrect) correctKeys.push(o.optionKey);
      });
      return {
        Subject: q.subject,
        Chapter: q.chapter || '',
        Topic: q.topic || '',
        Difficulty: q.difficulty,
        Type: q.type,
        'Question Text': q.questionText,
        'Option A': optMap.A || '',
        'Option B': optMap.B || '',
        'Option C': optMap.C || '',
        'Option D': optMap.D || '',
        'Correct Option': correctKeys.join(','),
        'Correct Answer Text': q.correctAnswerText || '',
        Marks: q.marks,
        'Negative Marks': q.negativeMarks,
        Explanation: q.explanation || '',
        Tags: (q.tags || []).join(', ')
      };
    });

    const ws = xlsx.utils.json_to_sheet(rows);
    const wb = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(wb, ws, 'Question_Bank');
    const buf = xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="question_bank_export.xlsx"');
    res.send(buf);
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.get('/questions', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const { search, subject, chapter, difficulty, type, status = 'ACTIVE' } = req.query;

    const where = {};
    if (status && status !== 'ALL') where.status = status;
    if (subject && subject !== 'ALL') where.subject = { equals: subject, mode: 'insensitive' };
    if (chapter && chapter !== 'ALL') where.chapter = { contains: chapter, mode: 'insensitive' };
    if (difficulty && difficulty !== 'ALL') where.difficulty = difficulty.toUpperCase();
    if (type && type !== 'ALL') where.type = type.toUpperCase();
    if (search && String(search).trim()) {
      const s = String(search).trim();
      where.OR = [
        { questionText: { contains: s, mode: 'insensitive' } },
        { chapter: { contains: s, mode: 'insensitive' } },
        { topic: { contains: s, mode: 'insensitive' } },
        { subject: { contains: s, mode: 'insensitive' } }
      ];
    }

    const [total, data] = await Promise.all([
      prisma.onlineQuestion.count({ where }),
      prisma.onlineQuestion.findMany({
        where,
        include: { options: { orderBy: { orderIndex: 'asc' } } },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit
      })
    ]);

    res.json({
      success: true,
      data,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.get('/questions/:id', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const question = await prisma.onlineQuestion.findUnique({
      where: { id: req.params.id },
      include: { options: { orderBy: { orderIndex: 'asc' } } }
    });
    if (!question) return res.status(404).json({ success: false, message: 'Question not found.' });
    res.json({ success: true, data: question });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.post('/questions', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const validation = validateQuestionPayload(req.body);
    if (!validation.valid) {
      return res.status(400).json({ success: false, message: validation.errors.join(' '), errors: validation.errors });
    }

    const qText = String(req.body.questionText).trim();
    const subject = String(req.body.subject).trim();

    // Prevent accidental duplicate question creation
    if (!req.body.allowDuplicate) {
      const existingDup = await prisma.onlineQuestion.findFirst({
        where: {
          status: { not: 'ARCHIVED' },
          subject: { equals: subject, mode: 'insensitive' },
          questionText: { equals: qText, mode: 'insensitive' }
        },
        select: { id: true }
      });
      if (existingDup) {
        return res.status(409).json({
          success: false,
          message: 'An identical question already exists in the Question Bank for this subject.',
          duplicateQuestionId: existingDup.id
        });
      }
    }

    const type = validation.normalizedType;
    const optionsList = OPTION_BASED_QUESTION_TYPES.has(type)
      ? (req.body.options || [])
          .filter(o => o.optionText !== undefined && String(o.optionText).trim().length > 0)
          .map((o, idx) => ({
            optionKey: String(o.optionKey || String.fromCharCode(65 + idx)).toUpperCase(),
            optionText: String(o.optionText).trim(),
            optionImage: o.optionImage || null,
            isCorrect: Boolean(o.isCorrect),
            orderIndex: idx
          }))
      : [];

    const created = await prisma.onlineQuestion.create({
      data: {
        subject,
        chapter: req.body.chapter ? String(req.body.chapter).trim() : null,
        topic: req.body.topic ? String(req.body.topic).trim() : null,
        difficulty: String(req.body.difficulty || 'MEDIUM').toUpperCase(),
        type,
        questionText: qText,
        questionImage: req.body.questionImage || null,
        diagramCaption: req.body.diagramCaption || null,
        correctAnswerText: req.body.correctAnswerText !== undefined && req.body.correctAnswerText !== null
          ? String(req.body.correctAnswerText).trim()
          : null,
        answerTolerance: req.body.answerTolerance !== undefined && req.body.answerTolerance !== ''
          ? Number(req.body.answerTolerance)
          : null,
        matchPairs: Array.isArray(req.body.matchPairs) ? req.body.matchPairs : undefined,
        marks: Number(req.body.marks ?? 1.0),
        negativeMarks: Number(req.body.negativeMarks ?? 0.0),
        explanation: req.body.explanation ? String(req.body.explanation).trim() : null,
        explanationImage: req.body.explanationImage || null,
        tags: Array.isArray(req.body.tags) ? req.body.tags : [],
        status: req.body.status || 'ACTIVE',
        createdBy: req.user?.id || null,
        options: optionsList.length > 0 ? { create: optionsList } : undefined
      },
      include: { options: { orderBy: { orderIndex: 'asc' } } }
    });

    res.status(201).json({ success: true, data: created });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.put('/questions/:id', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const existing = await prisma.onlineQuestion.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ success: false, message: 'Question not found.' });

    const validation = validateQuestionPayload({ ...existing, ...req.body });
    if (!validation.valid) {
      return res.status(400).json({ success: false, message: validation.errors.join(' '), errors: validation.errors });
    }

    const type = validation.normalizedType;
    const optionsList = OPTION_BASED_QUESTION_TYPES.has(type) && Array.isArray(req.body.options)
      ? req.body.options
          .filter(o => o.optionText !== undefined && String(o.optionText).trim().length > 0)
          .map((o, idx) => ({
            optionKey: String(o.optionKey || String.fromCharCode(65 + idx)).toUpperCase(),
            optionText: String(o.optionText).trim(),
            optionImage: o.optionImage || null,
            isCorrect: Boolean(o.isCorrect),
            orderIndex: idx
          }))
      : null;

    const updated = await prisma.$transaction(async (tx) => {
      if (optionsList) {
        await tx.onlineQuestionOption.deleteMany({ where: { questionId: req.params.id } });
      }
      return tx.onlineQuestion.update({
        where: { id: req.params.id },
        data: {
          subject: req.body.subject ? String(req.body.subject).trim() : existing.subject,
          chapter: req.body.chapter !== undefined ? (req.body.chapter ? String(req.body.chapter).trim() : null) : existing.chapter,
          topic: req.body.topic !== undefined ? (req.body.topic ? String(req.body.topic).trim() : null) : existing.topic,
          difficulty: req.body.difficulty ? String(req.body.difficulty).toUpperCase() : existing.difficulty,
          type,
          questionText: req.body.questionText ? String(req.body.questionText).trim() : existing.questionText,
          questionImage: req.body.questionImage !== undefined ? req.body.questionImage : existing.questionImage,
          diagramCaption: req.body.diagramCaption !== undefined ? req.body.diagramCaption : existing.diagramCaption,
          correctAnswerText: req.body.correctAnswerText !== undefined ? (req.body.correctAnswerText ? String(req.body.correctAnswerText).trim() : null) : existing.correctAnswerText,
          answerTolerance: req.body.answerTolerance !== undefined && req.body.answerTolerance !== '' ? Number(req.body.answerTolerance) : existing.answerTolerance,
          matchPairs: req.body.matchPairs !== undefined ? req.body.matchPairs : existing.matchPairs,
          marks: req.body.marks !== undefined ? Number(req.body.marks) : existing.marks,
          negativeMarks: req.body.negativeMarks !== undefined ? Number(req.body.negativeMarks) : existing.negativeMarks,
          explanation: req.body.explanation !== undefined ? req.body.explanation : existing.explanation,
          tags: Array.isArray(req.body.tags) ? req.body.tags : existing.tags,
          status: req.body.status || existing.status,
          ...(optionsList && optionsList.length > 0 ? { options: { create: optionsList } } : {})
        },
        include: { options: { orderBy: { orderIndex: 'asc' } } }
      });
    });

    res.json({ success: true, data: updated });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.post('/questions/:id/duplicate', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const q = await prisma.onlineQuestion.findUnique({
      where: { id: req.params.id },
      include: { options: { orderBy: { orderIndex: 'asc' } } }
    });
    if (!q) return res.status(404).json({ success: false, message: 'Question not found.' });

    const copy = await prisma.onlineQuestion.create({
      data: {
        subject: q.subject,
        chapter: q.chapter,
        topic: q.topic,
        difficulty: q.difficulty,
        type: q.type,
        questionText: `${q.questionText} (Copy)`,
        questionImage: q.questionImage,
        diagramCaption: q.diagramCaption,
        correctAnswerText: q.correctAnswerText,
        answerTolerance: q.answerTolerance,
        matchPairs: q.matchPairs || undefined,
        marks: q.marks,
        negativeMarks: q.negativeMarks,
        explanation: q.explanation,
        tags: q.tags,
        status: 'ACTIVE',
        createdBy: req.user?.id || null,
        options: q.options.length > 0
          ? {
              create: q.options.map(o => ({
                optionKey: o.optionKey,
                optionText: o.optionText,
                optionImage: o.optionImage,
                isCorrect: o.isCorrect,
                orderIndex: o.orderIndex
              }))
            }
          : undefined
      },
      include: { options: { orderBy: { orderIndex: 'asc' } } }
    });
    res.status(201).json({ success: true, data: copy });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.delete('/questions/:id', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const usedCount = await prisma.onlineExamQuestion.count({ where: { questionId: req.params.id } });
    if (usedCount > 0) {
      await prisma.onlineQuestion.update({
        where: { id: req.params.id },
        data: { status: 'ARCHIVED' }
      });
      return res.json({ success: true, message: 'Question archived because it is linked to existing examinations.' });
    }
    await prisma.onlineQuestion.delete({ where: { id: req.params.id } });
    res.json({ success: true, message: 'Question deleted.' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Bulk Question Import (Excel / CSV) with duplicate detection
router.post('/questions/import', protect, authorize('admin', 'teacher'), handleExamUpload, async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, message: 'Please upload an Excel (.xlsx/.xls) or CSV file.' });

    const ext = path.extname(req.file.originalname || '').toLowerCase();
    if (!['.xlsx', '.xls', '.csv'].includes(ext)) {
      return res.status(400).json({
        success: false,
        message: 'Bulk question import accepts .xlsx, .xls, or .csv spreadsheets. For PDF/DOCX/Image question papers, use the Question Paper Upload endpoint.'
      });
    }

    const wb = xlsx.read(req.file.buffer, { type: 'buffer' });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const rows = xlsx.utils.sheet_to_json(sheet, { defval: '' });

    if (!rows.length) {
      return res.status(400).json({ success: false, message: 'Uploaded spreadsheet is empty.' });
    }

    const existingQuestions = await prisma.onlineQuestion.findMany({
      where: { status: { not: 'ARCHIVED' } },
      select: { subject: true, questionText: true }
    });
    const seenFingerprints = new Set(
      existingQuestions.map(q => `${q.subject.trim().toLowerCase()}::${q.questionText.trim().toLowerCase()}`)
    );

    const createdIds = [];
    const errors = [];
    let skippedDuplicates = 0;

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const rowNum = i + 2;
      const subject = String(r.Subject || r.subject || 'General').trim();
      const questionText = String(r['Question Text'] || r.questionText || r.Question || '').trim();
      const type = String(r.Type || r.type || 'SINGLE_CHOICE').trim().toUpperCase();
      const difficulty = String(r.Difficulty || r.difficulty || 'MEDIUM').trim().toUpperCase();
      const marks = parseFloat(r.Marks ?? r.marks ?? 1) || 1;
      const negativeMarks = Math.max(0, parseFloat(r['Negative Marks'] ?? r.negativeMarks ?? 0) || 0);
      const correctAnswerText = String(r['Correct Answer Text'] || r.correctAnswerText || '').trim();

      if (!questionText) {
        errors.push(`Row ${rowNum}: Missing Question Text.`);
        continue;
      }

      const fp = `${subject.toLowerCase()}::${questionText.toLowerCase()}`;
      if (seenFingerprints.has(fp)) {
        skippedDuplicates++;
        continue;
      }

      const correctSet = new Set(
        String(r['Correct Option'] || r.correctOption || '')
          .split(/[,;\s]+/)
          .map(k => k.trim().toUpperCase())
          .filter(Boolean)
      );

      const options = ['A', 'B', 'C', 'D', 'E']
        .map((key, idx) => {
          const text = String(r[`Option ${key}`] || r[`option${key}`] || '').trim();
          return text ? { optionKey: key, optionText: text, isCorrect: correctSet.has(key), orderIndex: idx } : null;
        })
        .filter(Boolean);

      const validation = validateQuestionPayload({
        subject,
        type,
        questionText,
        marks,
        negativeMarks,
        options,
        correctAnswerText
      });

      if (!validation.valid) {
        errors.push(`Row ${rowNum}: ${validation.errors.join(' ')}`);
        continue;
      }

      const created = await prisma.onlineQuestion.create({
        data: {
          subject,
          chapter: String(r.Chapter || r.chapter || '').trim() || null,
          topic: String(r.Topic || r.topic || '').trim() || null,
          difficulty: ['EASY', 'MEDIUM', 'HARD'].includes(difficulty) ? difficulty : 'MEDIUM',
          type: validation.normalizedType,
          questionText,
          correctAnswerText: correctAnswerText || null,
          marks,
          negativeMarks,
          explanation: String(r.Explanation || r.explanation || '').trim() || null,
          tags: String(r.Tags || r.tags || '').split(',').map(t => t.trim()).filter(Boolean),
          status: 'ACTIVE',
          createdBy: req.user?.id || null,
          options: options.length > 0 ? { create: options } : undefined
        }
      });

      seenFingerprints.add(fp);
      createdIds.push(created.id);
    }

    res.json({
      success: true,
      message: `Imported ${createdIds.length} question(s)${skippedDuplicates ? `, skipped ${skippedDuplicates} duplicate(s)` : ''}${errors.length ? `, ${errors.length} row error(s)` : ''}.`,
      importedCount: createdIds.length,
      skippedDuplicates,
      questionIds: createdIds,
      errors
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// =============================================================================
// SECTION 2: QUESTION PAPER UPLOAD, PREVIEW & VERIFICATION (PHASE 3)
// =============================================================================

// Standalone paper upload (preserves original file & extracts verification report)
router.post('/upload-paper', protect, authorize('admin', 'teacher'), handleExamUpload, async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'No question paper file provided.' });
    }
    const ext = path.extname(req.file.originalname || '').toLowerCase();
    if (!ALLOWED_PAPER_EXTS.has(ext)) {
      return res.status(400).json({
        success: false,
        message: `Unsupported file format "${ext}". Allowed formats: PDF, DOCX, TXT, PNG, JPG, WEBP.`
      });
    }

    const storedName = sanitizeFileName(req.file.originalname);
    const fullPath = path.join(PAPER_UPLOAD_DIR, storedName);
    fs.writeFileSync(fullPath, req.file.buffer);
    const publicUrl = `/uploads/online_exams/${storedName}`;

    let extractionReport = null;
    try {
      extractionReport = await processUploadedQuestionPaper(fullPath, {
        originalName: req.file.originalname,
        mimeType: req.file.mimetype,
        expectedSubject: req.body?.subject || '',
        expectedTotalMarks: req.body?.totalMarks ? Number(req.body.totalMarks) : null
      });
    } catch (extractErr) {
      extractionReport = {
        fileType: ext.replace('.', '').toUpperCase(),
        originalName: req.file.originalname,
        analyzedAt: new Date().toISOString(),
        extractedTextPreview: '',
        extractedCharacterCount: 0,
        pageCount: 1,
        unreadablePages: [1],
        detectedQuestionCount: 0,
        detectedQuestionNumbers: [],
        missingQuestionNumbers: [],
        duplicateQuestionNumbers: [],
        detectedTotalMarks: 0,
        extractionWarnings: [`Automatic text extraction encountered an issue: ${extractErr.message}. Original file is preserved; verify manually.`],
        detectedQuestions: [],
        manualVerificationRequired: true
      };
    }

    res.json({
      success: true,
      message: 'Question paper uploaded and analyzed. Teacher/Admin verification & approval is required before publishing.',
      data: {
        url: publicUrl,
        name: req.file.originalname,
        size: req.file.size,
        paperVerificationStatus: 'PREVIEW',
        extractionReport
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Upload & attach question paper directly to an existing examination
router.post('/exams/:id/paper/upload', protect, authorize('admin', 'teacher'), handleExamUpload, async (req, res) => {
  try {
    const exam = await resolveExamByIdOrCode(req.params.id);
    if (!exam) return res.status(404).json({ success: false, message: 'Examination not found.' });
    if (!req.file) return res.status(400).json({ success: false, message: 'No question paper file provided.' });

    const ext = path.extname(req.file.originalname || '').toLowerCase();
    if (!ALLOWED_PAPER_EXTS.has(ext)) {
      return res.status(400).json({
        success: false,
        message: `Unsupported format "${ext}". Supported formats: PDF, DOCX, TXT, PNG, JPG, WEBP.`
      });
    }

    const storedName = sanitizeFileName(req.file.originalname);
    const fullPath = path.join(PAPER_UPLOAD_DIR, storedName);
    fs.writeFileSync(fullPath, req.file.buffer);
    const publicUrl = `/uploads/online_exams/${storedName}`;

    // Transition: UPLOADED -> PROCESSING -> PREVIEW
    await prisma.onlineExam.update({
      where: { id: exam.id },
      data: {
        questionPaperUrl: publicUrl,
        questionPaperName: req.file.originalname,
        questionPaperSize: req.file.size,
        paperVerificationStatus: 'PROCESSING',
        paperApprovedBy: null,
        paperApprovedAt: null,
        workflowStage: exam.status === 'DRAFT' ? 'PAPER_UPLOADED' : exam.workflowStage
      }
    });

    let report;
    try {
      report = await processUploadedQuestionPaper(fullPath, {
        originalName: req.file.originalname,
        mimeType: req.file.mimetype,
        expectedSubject: exam.subject,
        expectedTotalMarks: exam.totalMarks
      });
    } catch (extractErr) {
      report = {
        fileType: ext.replace('.', '').toUpperCase(),
        originalName: req.file.originalname,
        analyzedAt: new Date().toISOString(),
        extractedTextPreview: '',
        extractedCharacterCount: 0,
        pageCount: 1,
        unreadablePages: [1],
        detectedQuestionCount: 0,
        detectedQuestionNumbers: [],
        missingQuestionNumbers: [],
        duplicateQuestionNumbers: [],
        detectedTotalMarks: 0,
        extractionWarnings: [`Text extraction warning: ${extractErr.message}. Original file preserved for manual verification.`],
        detectedQuestions: [],
        manualVerificationRequired: true
      };
    }

    const updated = await prisma.onlineExam.update({
      where: { id: exam.id },
      data: {
        paperVerificationStatus: 'PREVIEW',
        paperExtractionReport: report,
        workflowStage: exam.status === 'DRAFT' ? 'PAPER_UPLOADED' : exam.workflowStage
      }
    });

    await writeExamAuditLog(prisma, {
      examId: exam.id,
      action: 'PAPER_UPLOADED',
      user: req.user,
      details: {
        fileName: req.file.originalname,
        fileSize: req.file.size,
        detectedQuestions: report.detectedQuestionCount,
        warningsCount: report.extractionWarnings?.length || 0
      }
    });

    res.json({
      success: true,
      message: 'Question paper uploaded and preview generated. Please verify and explicitly approve before publishing.',
      data: {
        examId: updated.id,
        questionPaperUrl: updated.questionPaperUrl,
        questionPaperName: updated.questionPaperName,
        questionPaperSize: updated.questionPaperSize,
        paperVerificationStatus: updated.paperVerificationStatus,
        workflowStage: updated.workflowStage,
        paperExtractionReport: report
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Preview uploaded paper & extraction report
router.get('/exams/:id/paper/preview', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const exam = await resolveExamByIdOrCode(req.params.id, {
      questions: { orderBy: { orderIndex: 'asc' } }
    });
    if (!exam) return res.status(404).json({ success: false, message: 'Examination not found.' });

    res.json({
      success: true,
      data: {
        examId: exam.id,
        title: exam.title,
        subject: exam.subject,
        standard: exam.standard,
        totalMarks: exam.totalMarks,
        questionPaperUrl: exam.questionPaperUrl,
        questionPaperName: exam.questionPaperName,
        questionPaperSize: exam.questionPaperSize,
        paperVerificationStatus: exam.paperVerificationStatus,
        paperApprovedBy: exam.paperApprovedBy,
        paperApprovedAt: exam.paperApprovedAt,
        workflowStage: exam.workflowStage,
        extractionReport: exam.paperExtractionReport || null,
        attachedQuestionsCount: exam.questions.length
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Teacher/Admin manual verification & corrections of extracted paper content (Phase 3)
router.post('/exams/:id/paper/verify', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const exam = await resolveExamByIdOrCode(req.params.id);
    if (!exam) return res.status(404).json({ success: false, message: 'Examination not found.' });
    if (!exam.questionPaperUrl) {
      return res.status(400).json({ success: false, message: 'No question paper has been uploaded for this examination.' });
    }

    const { verifiedQuestions, verificationNotes, checklist, importVerifiedQuestions = false } = req.body;
    const prevReport = exam.paperExtractionReport && typeof exam.paperExtractionReport === 'object'
      ? { ...exam.paperExtractionReport }
      : {};

    const updatedReport = {
      ...prevReport,
      detectedQuestions: Array.isArray(verifiedQuestions) ? verifiedQuestions : (prevReport.detectedQuestions || []),
      verificationNotes: verificationNotes ? String(verificationNotes).trim() : (prevReport.verificationNotes || ''),
      verificationChecklist: checklist || {
        questionNumberingChecked: true,
        marksChecked: true,
        optionsChecked: true,
        diagramsAndFormulasChecked: true,
        pageOrderChecked: true
      },
      verifiedAt: new Date().toISOString(),
      verifiedBy: req.user?.name || req.user?.id || 'Reviewer'
    };

    let importedCount = 0;
    if (importVerifiedQuestions && Array.isArray(verifiedQuestions) && verifiedQuestions.length > 0) {
      const existingCount = await prisma.onlineExamQuestion.count({ where: { examId: exam.id } });
      let orderIdx = existingCount;
      for (const vq of verifiedQuestions) {
        if (!vq.questionText || !String(vq.questionText).trim()) continue;
        const qType = String(vq.type || (Array.isArray(vq.options) && vq.options.length >= 2 ? 'SINGLE_CHOICE' : 'SHORT_ANSWER')).toUpperCase();
        const opts = OPTION_BASED_QUESTION_TYPES.has(qType) && Array.isArray(vq.options)
          ? vq.options
              .filter(o => o.optionText && String(o.optionText).trim())
              .map((o, i) => ({
                optionKey: String(o.optionKey || String.fromCharCode(65 + i)).toUpperCase(),
                optionText: String(o.optionText).trim(),
                isCorrect: Boolean(o.isCorrect),
                orderIndex: i
              }))
          : [];
        const qMarks = Number(vq.marks) > 0 ? Number(vq.marks) : 1;

        const createdQ = await prisma.onlineQuestion.create({
          data: {
            subject: exam.subject,
            chapter: vq.chapter || null,
            difficulty: String(vq.difficulty || 'MEDIUM').toUpperCase(),
            type: qType,
            questionText: String(vq.questionText).trim(),
            correctAnswerText: vq.correctAnswerText ? String(vq.correctAnswerText).trim() : null,
            marks: qMarks,
            negativeMarks: Number(vq.negativeMarks) >= 0 ? Number(vq.negativeMarks) : 0,
            explanation: vq.explanation || null,
            status: 'ACTIVE',
            createdBy: req.user?.id || null,
            options: opts.length > 0 ? { create: opts } : undefined
          },
          include: { options: { orderBy: { orderIndex: 'asc' } } }
        });

        await prisma.onlineExamQuestion.create({
          data: {
            examId: exam.id,
            questionId: createdQ.id,
            orderIndex: orderIdx++,
            marks: qMarks,
            negativeMarks: createdQ.negativeMarks,
            questionSnapshot: buildQuestionSnapshot(createdQ)
          }
        });
        importedCount++;
      }
    }

    const updated = await prisma.onlineExam.update({
      where: { id: exam.id },
      data: {
        paperVerificationStatus: 'VERIFICATION',
        paperExtractionReport: updatedReport,
        workflowStage: exam.status === 'DRAFT' ? 'VERIFICATION' : exam.workflowStage
      }
    });

    await writeExamAuditLog(prisma, {
      examId: exam.id,
      action: 'PAPER_VERIFIED',
      user: req.user,
      details: { importedCount, verificationNotes: updatedReport.verificationNotes }
    });

    res.json({
      success: true,
      message: `Question paper verification saved${importedCount ? ` and ${importedCount} verified question(s) added to exam` : ''}. Proceed to explicit Approval.`,
      data: {
        examId: updated.id,
        paperVerificationStatus: updated.paperVerificationStatus,
        workflowStage: updated.workflowStage,
        importedCount,
        extractionReport: updatedReport
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Explicit Teacher/Admin Approval of uploaded Question Paper (Phase 3)
router.post('/exams/:id/paper/approve', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const exam = await resolveExamByIdOrCode(req.params.id);
    if (!exam) return res.status(404).json({ success: false, message: 'Examination not found.' });
    if (!exam.questionPaperUrl) {
      return res.status(400).json({ success: false, message: 'Cannot approve: no question paper is uploaded for this examination.' });
    }

    // Enforce explicit verification step before approval unless reviewer explicitly confirms visual check
    if (
      exam.paperVerificationStatus !== 'VERIFICATION' &&
      exam.paperVerificationStatus !== 'APPROVED' &&
      !req.body?.confirmManualReview
    ) {
      return res.status(400).json({
        success: false,
        message: 'Question paper must be manually verified (POST /paper/verify or confirmManualReview=true) before explicit approval.'
      });
    }

    const now = new Date();
    const updated = await prisma.onlineExam.update({
      where: { id: exam.id },
      data: {
        paperVerificationStatus: 'APPROVED',
        paperApprovedBy: req.user?.name || req.user?.id || 'Approver',
        paperApprovedAt: now,
        workflowStage: exam.status === 'DRAFT' ? 'APPROVED' : exam.workflowStage
      }
    });

    await writeExamAuditLog(prisma, {
      examId: exam.id,
      action: 'PAPER_APPROVED',
      user: req.user,
      details: {
        questionPaperName: exam.questionPaperName,
        approvedAt: now.toISOString(),
        approvalRemarks: req.body?.remarks || ''
      }
    });

    res.json({
      success: true,
      message: 'Question paper explicitly approved. Examination is now ready for scheduling/publishing.',
      data: {
        examId: updated.id,
        paperVerificationStatus: updated.paperVerificationStatus,
        paperApprovedBy: updated.paperApprovedBy,
        paperApprovedAt: updated.paperApprovedAt,
        workflowStage: updated.workflowStage
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// =============================================================================
// SECTION 3: EXAM CREATION, LIFECYCLE & PUBLISHING (PHASES 2, 5)
// =============================================================================

router.get(['/dashboard/stats', '/analytics/dashboard'], protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const [totalExams, activeExams, totalQuestions, evaluatedAttempts] = await Promise.all([
      prisma.onlineExam.count({ where: { status: { not: 'ARCHIVED' } } }),
      prisma.onlineExam.count({ where: { status: { in: ['ACTIVE', 'PUBLISHED'] } } }),
      prisma.onlineQuestion.count({ where: { status: 'ACTIVE' } }),
      prisma.onlineExamAttempt.findMany({
        where: { status: 'EVALUATED' },
        select: { percentage: true, isPassed: true }
      })
    ]);

    const totalSubmissions = evaluatedAttempts.length;
    const avgScorePercent = totalSubmissions > 0
      ? Math.round((evaluatedAttempts.reduce((acc, a) => acc + Number(a.percentage || 0), 0) / totalSubmissions) * 10) / 10
      : 0;
    const passRate = totalSubmissions > 0
      ? Math.round((evaluatedAttempts.filter(a => a.isPassed).length / totalSubmissions) * 1000) / 10
      : 0;

    res.json({
      success: true,
      data: { totalExams, activeExams, totalQuestions, totalSubmissions, avgScorePercent, passRate }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.get('/exams', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 15));
    const { search, status, standard, subject, workflowStage } = req.query;

    const where = {};
    if (status && status !== 'ALL') where.status = status;
    else where.status = { not: 'ARCHIVED' };
    if (workflowStage && workflowStage !== 'ALL') where.workflowStage = workflowStage;
    if (standard && standard !== 'ALL') where.standard = standard;
    if (subject && subject !== 'ALL') where.subject = { equals: subject, mode: 'insensitive' };
    if (search && String(search).trim()) {
      const s = String(search).trim();
      where.OR = [
        { title: { contains: s, mode: 'insensitive' } },
        { examCode: { contains: s, mode: 'insensitive' } },
        { subject: { contains: s, mode: 'insensitive' } }
      ];
    }

    const [total, exams] = await Promise.all([
      prisma.onlineExam.count({ where }),
      prisma.onlineExam.findMany({
        where,
        include: {
          assignments: true,
          _count: { select: { questions: true, attempts: true } }
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit
      })
    ]);

    res.json({
      success: true,
      data: exams,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.get('/exams/:id', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const exam = await resolveExamByIdOrCode(req.params.id, {
      questions: {
        orderBy: { orderIndex: 'asc' },
        include: { question: { include: { options: { orderBy: { orderIndex: 'asc' } } } } }
      },
      assignments: true,
      _count: { select: { attempts: true } }
    });
    if (!exam) return res.status(404).json({ success: false, message: 'Examination not found.' });
    res.json({ success: true, data: exam });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Phase 2: Create Exam (strict validation, teacher authorization, duplicate prevention, audit log)
router.post('/exams', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const validation = validateExamConfig(req.body);
    if (!validation.valid) {
      return res.status(400).json({ success: false, message: validation.errors.join(' '), errors: validation.errors });
    }

    const teacherAuth = await checkTeacherExamAuthorization(prisma, req.user, {
      standard: req.body.standard,
      section: req.body.section,
      subject: req.body.subject
    });
    if (!teacherAuth.authorized) {
      return res.status(403).json({ success: false, message: teacherAuth.reason });
    }

    const duplicate = await checkDuplicateExam(prisma, {
      title: req.body.title,
      standard: req.body.standard,
      section: req.body.section,
      subject: req.body.subject,
      startDateTime: req.body.startDateTime
    });
    if (duplicate) {
      return res.status(409).json({
        success: false,
        message: `A matching examination "${duplicate.title}" (${duplicate.examCode}) already exists for Class ${duplicate.standard} in this time window.`,
        duplicateExamId: duplicate.id
      });
    }

    const examCode = (req.body.examCode && String(req.body.examCode).trim())
      ? String(req.body.examCode).trim().toUpperCase()
      : `EX-${Date.now().toString(36).toUpperCase()}-${Math.floor(100 + Math.random() * 900)}`;

    const poolConf = parseRandomPoolConfig(req.body.randomPoolConfig);
    if (req.body.securitySettings) {
      poolConf.securitySettings = {
        ...req.body.securitySettings,
        autoSubmitOnViolations: false // Phase 8 policy
      };
    }

    const hasUploadedPaper = Boolean(req.body.questionPaperUrl);
    const questionIds = Array.isArray(req.body.questionIds)
      ? [...new Set(req.body.questionIds.filter(Boolean))]
      : [];

    const bankQuestions = questionIds.length > 0
      ? await prisma.onlineQuestion.findMany({
          where: { id: { in: questionIds } },
          include: { options: { orderBy: { orderIndex: 'asc' } } }
        })
      : [];

    const bankMap = new Map(bankQuestions.map(q => [q.id, q]));
    const orderedAttached = questionIds.map(id => bankMap.get(id)).filter(Boolean);

    const assignedClasses = Array.isArray(req.body.assignedClasses) && req.body.assignedClasses.length > 0
      ? req.body.assignedClasses
      : [{ standard: req.body.standard, section: req.body.section || 'All' }];

    const created = await prisma.$transaction(async (tx) => {
      const ex = await tx.onlineExam.create({
        data: {
          examCode,
          title: String(req.body.title).trim(),
          examType: String(req.body.examType || 'UNIT_TEST').toUpperCase(),
          description: req.body.description ? String(req.body.description).trim() : null,
          instructions: req.body.instructions ? String(req.body.instructions).trim() : null,
          academicYear: String(req.body.academicYear || '2026-2027').trim(),
          standard: String(req.body.standard).trim(),
          section: req.body.section ? String(req.body.section).trim() : 'All',
          subject: String(req.body.subject).trim(),
          durationMinutes: Number(req.body.durationMinutes || 60),
          totalMarks: Number(req.body.totalMarks),
          passingMarks: Number(req.body.passingMarks ?? 0),
          negativeMarking: Boolean(req.body.negativeMarking),
          negativeMarkValue: Number(req.body.negativeMarkValue ?? 0.25),
          allowPartialCredit: Boolean(req.body.allowPartialCredit),
          allowGraceMarks: Boolean(req.body.allowGraceMarks),
          gradingScale: Array.isArray(req.body.gradingScale) ? req.body.gradingScale : undefined,
          maxAttempts: Number(req.body.maxAttempts || 1),
          shuffleQuestions: req.body.shuffleQuestions !== false,
          shuffleOptions: req.body.shuffleOptions !== false,
          enableQuestionRandomization: Boolean(req.body.enableQuestionRandomization),
          randomPoolConfig: Object.keys(poolConf).length > 0 ? poolConf : undefined,
          navigationMode: req.body.navigationMode || 'FREE',
          layoutMode: req.body.layoutMode || 'PAGINATED',
          resultReleaseMode: req.body.resultReleaseMode || 'MANUAL',
          resultReleaseTime: req.body.resultReleaseTime ? new Date(req.body.resultReleaseTime) : null,
          answerKeyReleaseMode: req.body.answerKeyReleaseMode || 'WITH_RESULTS',
          enableIntegrityShield: req.body.enableIntegrityShield !== false,
          maxIntegrityViolations: Number(req.body.maxIntegrityViolations || 5),
          status: 'DRAFT',
          workflowStage: hasUploadedPaper ? 'PAPER_UPLOADED' : 'DRAFT',
          paperVerificationStatus: hasUploadedPaper ? (req.body.paperVerificationStatus || 'PREVIEW') : 'NONE',
          paperExtractionReport: req.body.paperExtractionReport || undefined,
          resultStatus: 'EVALUATION_PENDING',
          questionPaperUrl: req.body.questionPaperUrl || null,
          questionPaperName: req.body.questionPaperName || null,
          questionPaperSize: req.body.questionPaperSize ? Number(req.body.questionPaperSize) : null,
          startDateTime: new Date(req.body.startDateTime),
          endDateTime: new Date(req.body.endDateTime),
          createdBy: req.user?.id || null
        }
      });

      if (assignedClasses.length > 0) {
        await tx.onlineExamAssignment.createMany({
          data: assignedClasses.map(a => ({
            examId: ex.id,
            standard: a.standard || ex.standard,
            section: a.section || 'All',
            studentId: a.studentId || null
          }))
        });
      }

      if (orderedAttached.length > 0) {
        await tx.onlineExamQuestion.createMany({
          data: orderedAttached.map((q, idx) => ({
            examId: ex.id,
            questionId: q.id,
            orderIndex: idx,
            marks: q.marks,
            negativeMarks: q.negativeMarks,
            questionSnapshot: buildQuestionSnapshot(q)
          }))
        });
      }

      return ex;
    });

    await writeExamAuditLog(prisma, {
      examId: created.id,
      action: 'EXAM_CREATED',
      user: req.user,
      details: {
        examCode: created.examCode,
        title: created.title,
        standard: created.standard,
        subject: created.subject,
        totalMarks: created.totalMarks,
        attachedQuestions: orderedAttached.length,
        hasUploadedPaper
      }
    });

    res.status(201).json({ success: true, data: created });
  } catch (err) {
    if (err.code === 'P2002') {
      return res.status(409).json({ success: false, message: 'An examination with this examCode already exists.' });
    }
    res.status(500).json({ success: false, message: err.message });
  }
});

// Update Exam (prevents unauthorized post-publish tampering & status bypass)
router.put('/exams/:id', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const exam = await resolveExamByIdOrCode(req.params.id, { questions: true });
    if (!exam) return res.status(404).json({ success: false, message: 'Examination not found.' });

    // Prevent bypassing lifecycle endpoints by setting status directly
    if (req.body.status && req.body.status !== exam.status) {
      return res.status(400).json({
        success: false,
        message: 'Direct status modification is not allowed. Use /approve, /publish, /cancel, or /archive workflow endpoints.'
      });
    }

    // Protect published exams from non-admin modification
    const isPublishedOrLater = ['PUBLISHED', 'ACTIVE', 'COMPLETED'].includes(exam.status) || exam.isVersionLocked;
    if (isPublishedOrLater && !isAdminRole(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: 'Published examinations can only be modified by an Administrator and require an audit reason.'
      });
    }

    const validation = validateExamConfig(req.body, { existingExam: exam });
    if (!validation.valid) {
      return res.status(400).json({ success: false, message: validation.errors.join(' '), errors: validation.errors });
    }

    const poolConf = parseRandomPoolConfig(exam.randomPoolConfig);
    if (req.body.securitySettings) {
      poolConf.securitySettings = { ...req.body.securitySettings, autoSubmitOnViolations: false };
    }

    const updated = await prisma.$transaction(async (tx) => {
      const ex = await tx.onlineExam.update({
        where: { id: exam.id },
        data: {
          title: req.body.title !== undefined ? String(req.body.title).trim() : exam.title,
          examType: req.body.examType ? String(req.body.examType).toUpperCase() : exam.examType,
          description: req.body.description !== undefined ? req.body.description : exam.description,
          instructions: req.body.instructions !== undefined ? req.body.instructions : exam.instructions,
          academicYear: req.body.academicYear || exam.academicYear,
          standard: req.body.standard || exam.standard,
          section: req.body.section !== undefined ? req.body.section : exam.section,
          subject: req.body.subject || exam.subject,
          durationMinutes: req.body.durationMinutes !== undefined ? Number(req.body.durationMinutes) : exam.durationMinutes,
          totalMarks: req.body.totalMarks !== undefined ? Number(req.body.totalMarks) : exam.totalMarks,
          passingMarks: req.body.passingMarks !== undefined ? Number(req.body.passingMarks) : exam.passingMarks,
          negativeMarking: req.body.negativeMarking !== undefined ? Boolean(req.body.negativeMarking) : exam.negativeMarking,
          negativeMarkValue: req.body.negativeMarkValue !== undefined ? Number(req.body.negativeMarkValue) : exam.negativeMarkValue,
          allowPartialCredit: req.body.allowPartialCredit !== undefined ? Boolean(req.body.allowPartialCredit) : exam.allowPartialCredit,
          allowGraceMarks: req.body.allowGraceMarks !== undefined ? Boolean(req.body.allowGraceMarks) : exam.allowGraceMarks,
          maxAttempts: req.body.maxAttempts !== undefined ? Number(req.body.maxAttempts) : exam.maxAttempts,
          shuffleQuestions: req.body.shuffleQuestions !== undefined ? Boolean(req.body.shuffleQuestions) : exam.shuffleQuestions,
          shuffleOptions: req.body.shuffleOptions !== undefined ? Boolean(req.body.shuffleOptions) : exam.shuffleOptions,
          navigationMode: req.body.navigationMode || exam.navigationMode,
          resultReleaseMode: req.body.resultReleaseMode || exam.resultReleaseMode,
          resultReleaseTime: req.body.resultReleaseTime !== undefined
            ? (req.body.resultReleaseTime ? new Date(req.body.resultReleaseTime) : null)
            : exam.resultReleaseTime,
          answerKeyReleaseMode: req.body.answerKeyReleaseMode || exam.answerKeyReleaseMode,
          randomPoolConfig: Object.keys(poolConf).length > 0 ? poolConf : exam.randomPoolConfig,
          startDateTime: req.body.startDateTime ? new Date(req.body.startDateTime) : exam.startDateTime,
          endDateTime: req.body.endDateTime ? new Date(req.body.endDateTime) : exam.endDateTime,
          version: isPublishedOrLater ? exam.version + 1 : exam.version
        }
      });

      if (Array.isArray(req.body.assignedClasses) && req.body.assignedClasses.length > 0) {
        await tx.onlineExamAssignment.deleteMany({ where: { examId: exam.id } });
        await tx.onlineExamAssignment.createMany({
          data: req.body.assignedClasses.map(a => ({
            examId: exam.id,
            standard: a.standard || ex.standard,
            section: a.section || 'All',
            studentId: a.studentId || null
          }))
        });
      }

      return ex;
    });

    await writeExamAuditLog(prisma, {
      examId: exam.id,
      action: isPublishedOrLater ? 'EXAM_MODIFIED_POST_PUBLISH' : 'EXAM_UPDATED',
      user: req.user,
      details: {
        reason: req.body.auditReason || 'Configuration updated',
        version: updated.version
      }
    });

    res.json({ success: true, data: updated });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Attach questions from Question Bank to an Exam (batched & deduplicated)
router.post(['/exams/:id/questions', '/exams/:id/attach-questions'], protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const exam = await resolveExamByIdOrCode(req.params.id, { questions: true });
    if (!exam) return res.status(404).json({ success: false, message: 'Examination not found.' });
    if (exam.isVersionLocked) {
      return res.status(400).json({ success: false, message: 'Cannot modify questions of a published/locked examination.' });
    }

    const questionIds = Array.isArray(req.body.questionIds)
      ? [...new Set(req.body.questionIds.filter(Boolean))]
      : [];
    if (questionIds.length === 0) {
      return res.status(400).json({ success: false, message: 'Select at least one question to attach.' });
    }

    const existingIds = new Set(exam.questions.map(eq => eq.questionId));
    const newIds = questionIds.filter(id => !existingIds.has(id));
    if (newIds.length === 0) {
      return res.json({ success: true, message: 'All selected questions are already attached to this examination.', addedCount: 0 });
    }

    const bankQuestions = await prisma.onlineQuestion.findMany({
      where: { id: { in: newIds } },
      include: { options: { orderBy: { orderIndex: 'asc' } } }
    });

    const startOrder = exam.questions.length;
    await prisma.onlineExamQuestion.createMany({
      data: bankQuestions.map((q, idx) => ({
        examId: exam.id,
        questionId: q.id,
        orderIndex: startOrder + idx,
        marks: q.marks,
        negativeMarks: q.negativeMarks,
        questionSnapshot: buildQuestionSnapshot(q)
      })),
      skipDuplicates: true
    });

    res.json({
      success: true,
      message: `Added ${bankQuestions.length} question(s) to "${exam.title}".`,
      addedCount: bankQuestions.length
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.post('/exams/:id/randomize-pool', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const exam = await resolveExamByIdOrCode(req.params.id);
    if (!exam) return res.status(404).json({ success: false, message: 'Examination not found.' });
    if (exam.isVersionLocked) {
      return res.status(400).json({ success: false, message: 'Cannot randomize questions on a published examination.' });
    }

    const count = Math.max(1, parseInt(req.body.count, 10) || 10);
    const subject = req.body.subject || exam.subject;

    const pool = await prisma.onlineQuestion.findMany({
      where: {
        status: 'ACTIVE',
        ...(subject && subject !== 'ALL' ? { subject: { equals: subject, mode: 'insensitive' } } : {})
      },
      include: { options: { orderBy: { orderIndex: 'asc' } } }
    });

    if (pool.length === 0) {
      return res.status(400).json({ success: false, message: `No active questions available in Question Bank for subject "${subject}".` });
    }

    const picked = shuffleArray(pool).slice(0, Math.min(count, pool.length));
    const totalPickedMarks = Math.round(picked.reduce((acc, q) => acc + Number(q.marks || 1), 0) * 100) / 100;

    await prisma.$transaction([
      prisma.onlineExamQuestion.deleteMany({ where: { examId: exam.id } }),
      prisma.onlineExamQuestion.createMany({
        data: picked.map((q, idx) => ({
          examId: exam.id,
          questionId: q.id,
          orderIndex: idx,
          marks: q.marks,
          negativeMarks: q.negativeMarks,
          questionSnapshot: buildQuestionSnapshot(q)
        }))
      }),
      prisma.onlineExam.update({
        where: { id: exam.id },
        data: {
          totalMarks: totalPickedMarks,
          passingMarks: Math.min(exam.passingMarks, totalPickedMarks)
        }
      })
    ]);

    res.json({
      success: true,
      message: `Selected ${picked.length} randomized question(s) (${totalPickedMarks} total marks).`,
      count: picked.length,
      totalMarks: totalPickedMarks
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Phase 5: Explicit Examination Approval (Admin or Authorized Approver)
router.post('/exams/:id/approve', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const exam = await resolveExamByIdOrCode(req.params.id, { questions: true });
    if (!exam) return res.status(404).json({ success: false, message: 'Examination not found.' });

    if (exam.questionPaperUrl && exam.paperVerificationStatus !== 'APPROVED') {
      return res.status(400).json({
        success: false,
        message: 'Uploaded question paper must be verified and approved before approving the examination.'
      });
    }
    if (exam.questions.length === 0 && !exam.questionPaperUrl) {
      return res.status(400).json({
        success: false,
        message: 'Examination has no questions and no approved question paper.'
      });
    }

    const now = new Date();
    const updated = await prisma.onlineExam.update({
      where: { id: exam.id },
      data: {
        workflowStage: 'APPROVED',
        approvedBy: req.user?.name || req.user?.id || 'Approver',
        approvedAt: now
      }
    });

    await writeExamAuditLog(prisma, {
      examId: exam.id,
      action: 'EXAM_APPROVED',
      user: req.user,
      details: { approvedAt: now.toISOString(), remarks: req.body?.remarks || '' }
    });

    res.json({ success: true, message: 'Examination approved and ready for publishing.', data: updated });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Phase 5: Publish Examination (enforces verified paper, marks sum, snapshot freeze, blocks duplicate publish)
router.post('/exams/:id/publish', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const exam = await resolveExamByIdOrCode(req.params.id, {
      questions: {
        orderBy: { orderIndex: 'asc' },
        include: { question: { include: { options: { orderBy: { orderIndex: 'asc' } } } } }
      },
      assignments: true
    });
    if (!exam) return res.status(404).json({ success: false, message: 'Examination not found.' });

    // Prevent duplicate publication
    if (['PUBLISHED', 'ACTIVE', 'COMPLETED'].includes(exam.status) && exam.isVersionLocked) {
      return res.status(409).json({
        success: false,
        message: 'This examination is already published and locked.'
      });
    }
    if (exam.status === 'CANCELLED' || exam.status === 'ARCHIVED') {
      return res.status(400).json({
        success: false,
        message: `Cannot publish an examination in "${exam.status}" status.`
      });
    }

    // Phase 3 & 5: Unverified question papers CANNOT be published!
    if (exam.questionPaperUrl && exam.paperVerificationStatus !== 'APPROVED') {
      return res.status(400).json({
        success: false,
        message: `Uploaded question paper is in "${exam.paperVerificationStatus}" state and has NOT been explicitly approved. Verify and approve the paper first.`
      });
    }

    if (exam.questions.length === 0 && !exam.questionPaperUrl) {
      return res.status(400).json({
        success: false,
        message: 'Cannot publish an empty examination. Attach questions from Question Bank or upload & approve a question paper first.'
      });
    }

    // Validate configuration + marks sum match when structured questions are attached
    const validation = validateExamConfig(exam, {
      isPublishing: true,
      attachedQuestions: exam.questions,
      existingExam: exam
    });
    if (!validation.valid) {
      return res.status(400).json({
        success: false,
        message: validation.errors.join(' '),
        errors: validation.errors
      });
    }

    const now = new Date();
    const isCurrentlyLive = now >= new Date(exam.startDateTime) && now <= new Date(exam.endDateTime);
    const nextStatus = isCurrentlyLive ? 'ACTIVE' : 'PUBLISHED';
    const nextStage = isCurrentlyLive ? 'LIVE' : 'PUBLISHED';

    // Freeze immutable question snapshots inside one transaction
    const snapshotOps = exam.questions.map(eq => {
      const snap = eq.question
        ? buildQuestionSnapshot(eq.question, { marks: eq.marks, negativeMarks: eq.negativeMarks })
        : eq.questionSnapshot;
      return prisma.onlineExamQuestion.update({
        where: { id: eq.id },
        data: { questionSnapshot: snap }
      });
    });

    const txRes = await prisma.$transaction([
      ...snapshotOps,
      prisma.onlineExam.update({
        where: { id: exam.id },
        data: {
          status: nextStatus,
          workflowStage: nextStage,
          isVersionLocked: true,
          approvedBy: exam.approvedBy || req.user?.name || 'Publisher',
          approvedAt: exam.approvedAt || now
        }
      })
    ]);

    const publishedExam = txRes[txRes.length - 1];

    await writeExamAuditLog(prisma, {
      examId: exam.id,
      action: 'EXAM_PUBLISHED',
      user: req.user,
      details: {
        status: nextStatus,
        workflowStage: nextStage,
        questionsFrozen: exam.questions.length,
        hasApprovedPaper: Boolean(exam.questionPaperUrl && exam.paperVerificationStatus === 'APPROVED')
      }
    });

    res.json({
      success: true,
      message: isCurrentlyLive
        ? 'Examination published and is now LIVE for assigned students!'
        : 'Examination published & scheduled! Students can enter when the start time opens.',
      data: publishedExam
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Phase 5: Reschedule Exam with mandatory audit trail (Admin / Authorized)
router.post('/exams/:id/reschedule', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const exam = await resolveExamByIdOrCode(req.params.id);
    if (!exam) return res.status(404).json({ success: false, message: 'Examination not found.' });
    if (!isAdminRole(req.user.role) && exam.isVersionLocked) {
      return res.status(403).json({ success: false, message: 'Only Administrators can reschedule a published examination.' });
    }

    const { startDateTime, endDateTime, reason } = req.body;
    const startDt = new Date(startDateTime);
    const endDt = new Date(endDateTime);
    if (Number.isNaN(startDt.getTime()) || Number.isNaN(endDt.getTime()) || endDt <= startDt) {
      return res.status(400).json({ success: false, message: 'Valid startDateTime and endDateTime (end > start) are required.' });
    }
    if (!reason || !String(reason).trim()) {
      return res.status(400).json({ success: false, message: 'A reason is required for rescheduling an examination.' });
    }

    const now = new Date();
    let nextStatus = exam.status;
    let nextStage = exam.workflowStage;
    if (['PUBLISHED', 'ACTIVE', 'SCHEDULED'].includes(exam.status)) {
      nextStatus = now >= startDt && now <= endDt ? 'ACTIVE' : 'PUBLISHED';
      nextStage = now >= startDt && now <= endDt ? 'LIVE' : 'SCHEDULED';
    }

    const updated = await prisma.onlineExam.update({
      where: { id: exam.id },
      data: {
        startDateTime: startDt,
        endDateTime: endDt,
        status: nextStatus,
        workflowStage: nextStage,
        version: exam.version + 1
      }
    });

    await writeExamAuditLog(prisma, {
      examId: exam.id,
      action: 'EXAM_RESCHEDULED',
      user: req.user,
      details: {
        reason: String(reason).trim(),
        previousStart: exam.startDateTime,
        previousEnd: exam.endDateTime,
        newStart: startDt,
        newEnd: endDt
      }
    });

    res.json({ success: true, message: 'Examination rescheduled with audit trail recorded.', data: updated });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Phase 5: Cancel Exam with mandatory audit trail (Admin only)
router.post('/exams/:id/cancel', protect, authorize('admin'), async (req, res) => {
  try {
    const exam = await resolveExamByIdOrCode(req.params.id);
    if (!exam) return res.status(404).json({ success: false, message: 'Examination not found.' });
    if (!req.body?.reason || !String(req.body.reason).trim()) {
      return res.status(400).json({ success: false, message: 'A cancellation reason is required.' });
    }
    if (!canTransitionWorkflow(exam.workflowStage, 'CANCELLED')) {
      return res.status(400).json({ success: false, message: `Cannot cancel examination in "${exam.workflowStage}" stage.` });
    }

    const updated = await prisma.onlineExam.update({
      where: { id: exam.id },
      data: {
        status: 'CANCELLED',
        workflowStage: 'CANCELLED',
        cancellationReason: String(req.body.reason).trim()
      }
    });

    await writeExamAuditLog(prisma, {
      examId: exam.id,
      action: 'EXAM_CANCELLED',
      user: req.user,
      details: { reason: String(req.body.reason).trim() }
    });

    res.json({ success: true, message: 'Examination cancelled.', data: updated });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.post('/exams/:id/duplicate', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const orig = await resolveExamByIdOrCode(req.params.id, { questions: true, assignments: true });
    if (!orig) return res.status(404).json({ success: false, message: 'Examination not found.' });

    const newCode = `EX-${Date.now().toString(36).toUpperCase()}-${Math.floor(100 + Math.random() * 900)}`;
    const copy = await prisma.$transaction(async (tx) => {
      const ex = await tx.onlineExam.create({
        data: {
          examCode: newCode,
          title: `${orig.title} (Copy)`,
          examType: orig.examType,
          description: orig.description,
          instructions: orig.instructions,
          academicYear: orig.academicYear,
          standard: orig.standard,
          section: orig.section,
          subject: orig.subject,
          durationMinutes: orig.durationMinutes,
          totalMarks: orig.totalMarks,
          passingMarks: orig.passingMarks,
          negativeMarking: orig.negativeMarking,
          negativeMarkValue: orig.negativeMarkValue,
          allowPartialCredit: orig.allowPartialCredit,
          allowGraceMarks: orig.allowGraceMarks,
          maxAttempts: orig.maxAttempts,
          shuffleQuestions: orig.shuffleQuestions,
          shuffleOptions: orig.shuffleOptions,
          navigationMode: orig.navigationMode,
          resultReleaseMode: orig.resultReleaseMode,
          answerKeyReleaseMode: orig.answerKeyReleaseMode,
          randomPoolConfig: orig.randomPoolConfig || undefined,
          status: 'DRAFT',
          workflowStage: 'DRAFT',
          paperVerificationStatus: 'NONE',
          resultStatus: 'EVALUATION_PENDING',
          startDateTime: orig.startDateTime,
          endDateTime: orig.endDateTime,
          createdBy: req.user?.id || null
        }
      });

      if (orig.assignments.length > 0) {
        await tx.onlineExamAssignment.createMany({
          data: orig.assignments.map(a => ({
            examId: ex.id,
            standard: a.standard,
            section: a.section,
            studentId: a.studentId
          }))
        });
      }
      if (orig.questions.length > 0) {
        await tx.onlineExamQuestion.createMany({
          data: orig.questions.map(q => ({
            examId: ex.id,
            questionId: q.questionId,
            orderIndex: q.orderIndex,
            marks: q.marks,
            negativeMarks: q.negativeMarks,
            questionSnapshot: q.questionSnapshot
          }))
        });
      }
      return ex;
    });

    res.status(201).json({ success: true, data: copy });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.post('/exams/:id/archive', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const exam = await resolveExamByIdOrCode(req.params.id);
    if (!exam) return res.status(404).json({ success: false, message: 'Examination not found.' });
    const updated = await prisma.onlineExam.update({
      where: { id: exam.id },
      data: { status: 'ARCHIVED' }
    });
    await writeExamAuditLog(prisma, { examId: exam.id, action: 'EXAM_ARCHIVED', user: req.user });
    res.json({ success: true, data: updated });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.delete('/exams/:id', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const exam = await resolveExamByIdOrCode(req.params.id, { _count: { select: { attempts: true } } });
    if (!exam) return res.status(404).json({ success: false, message: 'Examination not found.' });
    if (exam._count.attempts > 0) {
      return res.status(400).json({ success: false, message: 'Cannot delete an examination that already has student attempts. Archive it instead.' });
    }
    await prisma.onlineExam.delete({ where: { id: exam.id } });
    res.json({ success: true, message: 'Examination draft deleted.' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.put('/exams/:id/security-settings', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const exam = await resolveExamByIdOrCode(req.params.id);
    if (!exam) return res.status(404).json({ success: false, message: 'Examination not found.' });

    const poolConf = parseRandomPoolConfig(exam.randomPoolConfig);
    poolConf.securitySettings = {
      ...req.body,
      // Phase 8 fairness rule: never auto-terminate or accuse purely from browser events
      autoSubmitOnViolations: false
    };

    const updated = await prisma.onlineExam.update({
      where: { id: exam.id },
      data: {
        randomPoolConfig: poolConf,
        enableIntegrityShield: req.body.securityMode !== 'STANDARD',
        maxIntegrityViolations: Number(req.body.maxViolations || exam.maxIntegrityViolations || 5),
        navigationMode: req.body.navigationMode || exam.navigationMode,
        shuffleQuestions: req.body.shuffleQuestions !== undefined ? Boolean(req.body.shuffleQuestions) : exam.shuffleQuestions,
        shuffleOptions: req.body.shuffleOptions !== undefined ? Boolean(req.body.shuffleOptions) : exam.shuffleOptions
      }
    });

    await writeExamAuditLog(prisma, {
      examId: exam.id,
      action: 'SECURITY_SETTINGS_UPDATED',
      user: req.user,
      details: poolConf.securitySettings
    });

    res.json({ success: true, data: updated });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// =============================================================================
// SECTION 4: SUBJECTIVE EVALUATION & RESULT LIFECYCLE (PHASES 9 & 10)
// =============================================================================

router.get('/exams/:id/evaluation-queue', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const exam = await resolveExamByIdOrCode(req.params.id, {
      questions: { orderBy: { orderIndex: 'asc' } }
    });
    if (!exam) return res.status(404).json({ success: false, message: 'Examination not found.' });

    const attempts = await prisma.onlineExamAttempt.findMany({
      where: {
        examId: exam.id,
        status: { in: ['SUBMITTED', 'AUTO_SUBMITTED', 'EVALUATION_PENDING', 'EVALUATED'] }
      },
      include: { answers: true },
      orderBy: [{ pendingSubjectiveCount: 'desc' }, { submitTime: 'asc' }]
    });

    const snapshots = exam.questions.map(eq => {
      const snap = typeof eq.questionSnapshot === 'string' ? JSON.parse(eq.questionSnapshot) : (eq.questionSnapshot || {});
      return {
        questionId: eq.questionId,
        type: snap.type || 'SINGLE_CHOICE',
        questionText: snap.questionText,
        maxMarks: Number(eq.marks ?? snap.marks ?? 1),
        correctAnswerText: snap.correctAnswerText || null,
        isSubjective: SUBJECTIVE_QUESTION_TYPES.has(String(snap.type || '').toUpperCase())
      };
    });

    const queue = attempts.map(att => {
      const ansMap = new Map(att.answers.map(a => [a.questionId, a]));
      return {
        attemptId: att.id,
        studentId: att.studentId,
        studentName: att.studentName,
        standard: att.standard,
        section: att.section,
        rollNumber: att.rollNumber,
        status: att.status,
        pendingSubjectiveCount: att.pendingSubjectiveCount,
        scoreObtained: att.scoreObtained,
        graceMarks: att.graceMarks,
        totalPossibleScore: att.totalPossibleScore,
        percentage: att.percentage,
        grade: att.grade,
        teacherRemarks: att.teacherRemarks || '',
        submitTime: att.submitTime,
        subjectiveItems: snapshots
          .filter(s => s.isSubjective)
          .map(s => {
            const ans = ansMap.get(s.questionId);
            return {
              ...s,
              answerText: ans?.answerText || '',
              marksAwarded: ans?.marksAwarded ?? 0,
              isManualGraded: Boolean(ans?.isManualGraded),
              teacherFeedback: ans?.teacherFeedback || ''
            };
          })
      };
    });

    res.json({
      success: true,
      data: {
        examId: exam.id,
        title: exam.title,
        resultStatus: exam.resultStatus,
        allowGraceMarks: exam.allowGraceMarks,
        pendingAttemptsCount: attempts.filter(a => a.status === 'EVALUATION_PENDING').length,
        queue
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.post('/admin/attempts/:attemptId/grade-subjective', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const result = await gradeSubjectiveAttempt(prisma, {
      attemptId: req.params.attemptId,
      grades: Array.isArray(req.body.grades) ? req.body.grades : [],
      graceMarks: req.body.graceMarks,
      teacherRemarks: req.body.teacherRemarks,
      user: req.user
    });
    res.json({
      success: true,
      message: result.attempt.pendingSubjectiveCount === 0
        ? 'Subjective evaluation completed and final score recalculated.'
        : `Saved marks. ${result.attempt.pendingSubjectiveCount} subjective question(s) still pending.`,
      data: result
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
});

// Phase 10: Step 1 - Generate & verify results
router.post('/exams/:id/generate-results', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const exam = await resolveExamByIdOrCode(req.params.id);
    if (!exam) return res.status(404).json({ success: false, message: 'Examination not found.' });

    const attempts = await prisma.onlineExamAttempt.findMany({
      where: {
        examId: exam.id,
        status: { in: ['SUBMITTED', 'AUTO_SUBMITTED', 'EVALUATION_PENDING', 'EVALUATED'] }
      }
    });

    // Auto-evaluate any SUBMITTED attempts that haven't run evaluation yet
    for (const att of attempts) {
      if (att.status === 'SUBMITTED' || att.status === 'AUTO_SUBMITTED') {
        await evaluateAttemptAuthoritatively(prisma, att.id, { actor: req.user });
      }
    }

    const refreshed = await prisma.onlineExamAttempt.findMany({
      where: { examId: exam.id, status: { not: 'INVALIDATED' } }
    });

    const pendingEval = refreshed.filter(a => a.status === 'EVALUATION_PENDING' || (a.pendingSubjectiveCount || 0) > 0);
    if (pendingEval.length > 0) {
      return res.status(400).json({
        success: false,
        message: `Cannot generate final results: ${pendingEval.length} student attempt(s) still have pending subjective evaluations.`,
        pendingAttempts: pendingEval.map(a => ({ attemptId: a.id, studentName: a.studentName, pendingSubjectiveCount: a.pendingSubjectiveCount }))
      });
    }

    const invalidScores = refreshed.filter(a => a.status === 'EVALUATED' && a.scoreObtained > a.totalPossibleScore + 0.01);
    if (invalidScores.length > 0) {
      return res.status(400).json({
        success: false,
        message: `Integrity check failed: ${invalidScores.length} attempt(s) have score exceeding maximum marks.`
      });
    }

    // Check duplicate evaluated results per student (for single-attempt exams)
    const perStudentCounts = new Map();
    for (const a of refreshed.filter(x => x.status === 'EVALUATED')) {
      perStudentCounts.set(a.studentId, (perStudentCounts.get(a.studentId) || 0) + 1);
    }
    const duplicateStudents = [...perStudentCounts.entries()]
      .filter(([, cnt]) => cnt > exam.maxAttempts)
      .map(([sid]) => sid);

    if (duplicateStudents.length > 0) {
      return res.status(400).json({
        success: false,
        message: `Duplicate results detected for ${duplicateStudents.length} student(s) exceeding maxAttempts (${exam.maxAttempts}).`
      });
    }

    const updated = await prisma.onlineExam.update({
      where: { id: exam.id },
      data: {
        resultStatus: 'RESULT_GENERATED',
        workflowStage: 'RESULT_READY'
      }
    });

    await writeExamAuditLog(prisma, {
      examId: exam.id,
      action: 'RESULTS_GENERATED',
      user: req.user,
      details: { evaluatedCount: refreshed.filter(a => a.status === 'EVALUATED').length }
    });

    res.json({
      success: true,
      message: 'Examination results generated and verified successfully. Ready for review.',
      data: {
        examId: updated.id,
        resultStatus: updated.resultStatus,
        workflowStage: updated.workflowStage,
        evaluatedCount: refreshed.filter(a => a.status === 'EVALUATED').length
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Phase 10: Step 2 - Review results
router.post('/exams/:id/review-results', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const exam = await resolveExamByIdOrCode(req.params.id);
    if (!exam) return res.status(404).json({ success: false, message: 'Examination not found.' });

    const pendingCount = await prisma.onlineExamAttempt.count({
      where: { examId: exam.id, status: 'EVALUATION_PENDING' }
    });
    if (pendingCount > 0) {
      return res.status(400).json({
        success: false,
        message: `Cannot mark results reviewed while ${pendingCount} subjective evaluation(s) are pending.`
      });
    }

    const now = new Date();
    const updated = await prisma.onlineExam.update({
      where: { id: exam.id },
      data: {
        resultStatus: 'RESULT_REVIEWED',
        resultsReviewedBy: req.user?.name || req.user?.id || 'Reviewer',
        resultsReviewedAt: now,
        workflowStage: 'RESULT_READY'
      }
    });

    await writeExamAuditLog(prisma, {
      examId: exam.id,
      action: 'RESULTS_REVIEWED',
      user: req.user,
      details: { reviewedAt: now.toISOString(), notes: req.body?.notes || '' }
    });

    res.json({
      success: true,
      message: 'Results reviewed and signed off for publication.',
      data: {
        examId: updated.id,
        resultStatus: updated.resultStatus,
        resultsReviewedBy: updated.resultsReviewedBy,
        resultsReviewedAt: updated.resultsReviewedAt
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Phase 10: Step 3 - Publish results (Admin or authorized examiner; full pre-publish checks)
router.post('/exams/:id/publish-results', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const exam = await resolveExamByIdOrCode(req.params.id);
    if (!exam) return res.status(404).json({ success: false, message: 'Examination not found.' });

    // Pre-publish check 1: Block if subjective evaluations are still pending
    const pendingEvalCount = await prisma.onlineExamAttempt.count({
      where: {
        examId: exam.id,
        OR: [{ status: 'EVALUATION_PENDING' }, { pendingSubjectiveCount: { gt: 0 }, status: { not: 'INVALIDATED' } }]
      }
    });
    if (pendingEvalCount > 0) {
      return res.status(400).json({
        success: false,
        message: `Cannot publish results: ${pendingEvalCount} attempt(s) still require subjective evaluation.`
      });
    }

    // Pre-publish check 2: Verify evaluated results are valid
    const evaluatedAttempts = await prisma.onlineExamAttempt.findMany({
      where: { examId: exam.id, status: 'EVALUATED' }
    });

    const badTotals = evaluatedAttempts.filter(a => a.scoreObtained > a.totalPossibleScore + 0.01);
    if (badTotals.length > 0) {
      return res.status(400).json({
        success: false,
        message: `Pre-publish validation failed: ${badTotals.length} attempt(s) exceed maximum possible marks.`
      });
    }

    const now = new Date();
    const updated = await prisma.onlineExam.update({
      where: { id: exam.id },
      data: {
        resultStatus: 'RESULT_PUBLISHED',
        workflowStage: 'RESULT_PUBLISHED',
        resultsPublishedBy: req.user?.name || req.user?.id || 'Publisher',
        resultsPublishedAt: now,
        resultsReviewedBy: exam.resultsReviewedBy || req.user?.name || 'Publisher',
        resultsReviewedAt: exam.resultsReviewedAt || now
      }
    });

    // Notify students (non-blocking best-effort)
    try {
      await prisma.parentNotice.create({
        data: {
          title: `Online Exam Result Published: ${exam.title}`,
          message: `Results and printable Report Cards for ${exam.title} (${exam.subject}) are now live in your Student Portal.`,
          category: 'Academic',
          priority: 'High',
          targetType: exam.standard === 'All' ? 'ALL' : 'CLASS',
          targetStandard: exam.standard === 'All' ? null : exam.standard,
          targetSection: exam.section && exam.section !== 'All' ? exam.section : null,
          senderName: req.user?.name || 'Examination Controller',
          senderRole: req.user?.role || 'Admin'
        }
      });
    } catch (_) {}

    await writeExamAuditLog(prisma, {
      examId: exam.id,
      action: 'RESULTS_PUBLISHED',
      user: req.user,
      details: {
        publishedAt: now.toISOString(),
        evaluatedCandidates: evaluatedAttempts.length
      }
    });

    res.json({
      success: true,
      message: `Report cards published to Student Portal for ${evaluatedAttempts.length} evaluated candidate(s)!`,
      data: {
        examId: updated.id,
        resultStatus: updated.resultStatus,
        workflowStage: updated.workflowStage,
        resultsPublishedAt: updated.resultsPublishedAt
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// =============================================================================
// SECTION 5: STUDENT EXAMINATION ENGINE (PHASES 6, 7, 8, 10, 12)
// =============================================================================

router.get('/student/my-exams', protect, async (req, res) => {
  try {
    const identity = await resolveAuthenticatedStudent(prisma, req);
    if (!identity) {
      return res.json({ success: true, data: [], student: null });
    }
    const { student, isStaffPreview } = identity;

    const exams = await prisma.onlineExam.findMany({
      where: {
        status: { in: ['PUBLISHED', 'ACTIVE', 'COMPLETED'] }
      },
      include: {
        assignments: true,
        _count: { select: { questions: true } }
      },
      orderBy: { startDateTime: 'desc' }
    });

    const eligibleExams = exams.filter(ex => isStudentEligibleForExam(student, ex, { isStaffPreview }).eligible);
    const examIds = eligibleExams.map(e => e.id);

    const attempts = examIds.length > 0
      ? await prisma.onlineExamAttempt.findMany({
          where: {
            studentId: student.id,
            examId: { in: examIds },
            status: { not: 'INVALIDATED' }
          },
          orderBy: { attemptNumber: 'desc' }
        })
      : [];

    const attemptsByExam = new Map();
    for (const a of attempts) {
      if (!attemptsByExam.has(a.examId)) attemptsByExam.set(a.examId, []);
      attemptsByExam.get(a.examId).push(a);
    }

    const now = Date.now();
    // Enforce 30-day / max 10 online exam report card display window (non-destructive filter!)
    const thirtyDaysAgo = now - 30 * 24 * 60 * 60 * 1000;
    let publishedReportCardsShown = 0;

    const mapped = eligibleExams.map(ex => {
      const exAttempts = attemptsByExam.get(ex.id) || [];
      const inProgress = exAttempts.find(a => a.status === 'IN_PROGRESS');
      const latest = exAttempts[0] || null;
      const completedCount = exAttempts.filter(a => ['SUBMITTED', 'AUTO_SUBMITTED', 'EVALUATION_PENDING', 'EVALUATED'].includes(a.status)).length;

      const startMs = new Date(ex.startDateTime).getTime();
      const endMs = new Date(ex.endDateTime).getTime();
      const canShowResult = latest ? isResultVisibleToStudent(ex, latest) : false;

      let withinReportRetention = true;
      if (canShowResult && latest) {
        const refTime = latest.submitTime ? new Date(latest.submitTime).getTime() : now;
        if (refTime < thirtyDaysAgo || publishedReportCardsShown >= 10) {
          withinReportRetention = false;
        } else {
          publishedReportCardsShown++;
        }
      }

      let studentStatus = 'UPCOMING';
      if (inProgress) {
        studentStatus = 'IN_PROGRESS';
      } else if (completedCount >= ex.maxAttempts) {
        studentStatus = latest?.status === 'EVALUATION_PENDING' ? 'EVALUATION_PENDING' : 'COMPLETED';
      } else if (now >= startMs && now <= endMs) {
        studentStatus = 'LIVE';
      } else if (now > endMs) {
        studentStatus = completedCount > 0 ? 'COMPLETED' : 'EXPIRED';
      }

      return {
        id: ex.id,
        examCode: ex.examCode,
        title: ex.title,
        examType: ex.examType,
        subject: ex.subject,
        standard: ex.standard,
        section: ex.section,
        durationMinutes: ex.durationMinutes,
        totalMarks: ex.totalMarks,
        passingMarks: ex.passingMarks,
        negativeMarking: ex.negativeMarking,
        negativeMarkValue: ex.negativeMarkValue,
        maxAttempts: ex.maxAttempts,
        questionCount: ex._count.questions,
        hasQuestionPaper: Boolean(ex.questionPaperUrl && ex.paperVerificationStatus === 'APPROVED'),
        startDateTime: ex.startDateTime,
        endDateTime: ex.endDateTime,
        resultReleaseMode: ex.resultReleaseMode,
        resultStatus: ex.resultStatus,
        studentStatus,
        attemptsUsed: exAttempts.length,
        inProgressAttemptId: inProgress?.id || null,
        latestAttemptId: latest?.id || null,
        latestAttemptStatus: latest?.status || null,
        isResultReleased: canShowResult && withinReportRetention,
        // Phase 8 & 10: NEVER leak score/percentage/isPassed before result is released!
        latestAttemptScore: canShowResult ? latest.scoreObtained : null,
        latestAttemptTotalMarks: canShowResult ? latest.totalPossibleScore : null,
        latestAttemptPercentage: canShowResult ? latest.percentage : null,
        latestAttemptGrade: canShowResult ? latest.grade : null,
        latestAttemptPassed: canShowResult ? latest.isPassed : null
      };
    });

    res.json({
      success: true,
      serverTime: new Date().toISOString(),
      student: {
        id: student.id,
        studentId: student.studentId,
        name: student.name,
        standard: student.standard,
        section: student.section
      },
      data: mapped
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Phase 6: Examination Lobby (verifies identity, class/section eligibility, schedule window, attempts)
router.get('/student/exams/:id/lobby', protect, async (req, res) => {
  try {
    const identity = await resolveAuthenticatedStudent(prisma, req);
    if (!identity) {
      return res.status(403).json({ success: false, message: 'Student profile not found for your login account.' });
    }
    const { student, isStaffPreview } = identity;

    const exam = await resolveExamByIdOrCode(req.params.id, {
      assignments: true,
      _count: { select: { questions: true } }
    });
    if (!exam) return res.status(404).json({ success: false, message: 'Examination not found.' });

    if (!['PUBLISHED', 'ACTIVE', 'COMPLETED'].includes(exam.status)) {
      return res.status(403).json({ success: false, message: 'This examination is not currently published.' });
    }

    const eligibility = isStudentEligibleForExam(student, exam, { isStaffPreview });
    if (!eligibility.eligible) {
      return res.status(403).json({ success: false, message: eligibility.reason });
    }

    const attempts = await prisma.onlineExamAttempt.findMany({
      where: { examId: exam.id, studentId: student.id, status: { not: 'INVALIDATED' } },
      orderBy: { attemptNumber: 'desc' }
    });

    const inProgress = attempts.find(a => a.status === 'IN_PROGRESS');
    const now = Date.now();
    const startMs = new Date(exam.startDateTime).getTime();
    const endMs = new Date(exam.endDateTime).getTime();

    let canStart = true;
    let blockReason = null;

    if (inProgress) {
      canStart = true;
    } else if (now < startMs) {
      canStart = false;
      blockReason = `Examination has not started yet. Scheduled start: ${new Date(exam.startDateTime).toLocaleString()}.`;
    } else if (now > endMs) {
      canStart = false;
      blockReason = 'Examination window has closed.';
    } else if (attempts.length >= exam.maxAttempts) {
      canStart = false;
      blockReason = `You have already used all ${exam.maxAttempts} permitted attempt(s).`;
    }

    res.json({
      success: true,
      serverTime: new Date().toISOString(),
      data: {
        exam: {
          id: exam.id,
          examCode: exam.examCode,
          title: exam.title,
          examType: exam.examType,
          description: exam.description,
          instructions: exam.instructions,
          subject: exam.subject,
          standard: exam.standard,
          section: exam.section,
          durationMinutes: exam.durationMinutes,
          totalMarks: exam.totalMarks,
          passingMarks: exam.passingMarks,
          negativeMarking: exam.negativeMarking,
          negativeMarkValue: exam.negativeMarkValue,
          maxAttempts: exam.maxAttempts,
          questionCount: exam._count.questions,
          startDateTime: exam.startDateTime,
          endDateTime: exam.endDateTime,
          navigationMode: exam.navigationMode,
          securitySettings: getEffectiveSecuritySettings(exam)
        },
        student: {
          id: student.id,
          studentId: student.studentId,
          name: student.name,
          standard: student.standard,
          section: student.section,
          rollNumber: student.rollNumber
        },
        attemptsUsed: attempts.length,
        inProgressAttemptId: inProgress?.id || null,
        latestAttemptId: attempts[0]?.id || null,
        canStart,
        blockReason
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Phase 6 & 7: Start or Resume Examination (Advisory-locked transaction preventing duplicate concurrent attempts)
router.post('/student/exams/:id/start', protect, async (req, res) => {
  try {
    const identity = await resolveAuthenticatedStudent(prisma, req);
    if (!identity) {
      return res.status(403).json({ success: false, message: 'Your account is not linked to an active student profile.' });
    }
    const { student, isStaffPreview } = identity;

    // Support resuming by attemptId ONLY if owned by this student
    const existingByAttemptId = await prisma.onlineExamAttempt.findUnique({
      where: { id: req.params.id },
      include: { exam: true }
    });
    if (existingByAttemptId) {
      if (!isStaffPreview && existingByAttemptId.studentId !== student.id) {
        return res.status(403).json({ success: false, message: 'Access denied: this attempt belongs to another student.' });
      }
      if (existingByAttemptId.status !== 'IN_PROGRESS') {
        return res.status(400).json({ success: false, message: 'This examination attempt has already been submitted.' });
      }
      return res.json({
        success: true,
        resumed: true,
        data: { attemptId: existingByAttemptId.id, sessionToken: existingByAttemptId.sessionToken }
      });
    }

    const exam = await resolveExamByIdOrCode(req.params.id, {
      assignments: true,
      questions: { orderBy: { orderIndex: 'asc' } }
    });
    if (!exam) return res.status(404).json({ success: false, message: 'Examination not found.' });

    if (!['PUBLISHED', 'ACTIVE'].includes(exam.status)) {
      return res.status(403).json({ success: false, message: 'This examination is not open for starting.' });
    }

    const eligibility = isStudentEligibleForExam(student, exam, { isStaffPreview });
    if (!eligibility.eligible) {
      return res.status(403).json({ success: false, message: eligibility.reason });
    }

    const now = new Date();
    if (now < new Date(exam.startDateTime)) {
      return res.status(403).json({
        success: false,
        message: `Examination has not started yet. Starts at ${new Date(exam.startDateTime).toLocaleString()}.`
      });
    }
    if (now > new Date(exam.endDateTime)) {
      return res.status(403).json({ success: false, message: 'Examination window has already ended.' });
    }

    if (exam.questions.length === 0 && !(exam.questionPaperUrl && exam.paperVerificationStatus === 'APPROVED')) {
      return res.status(400).json({
        success: false,
        message: 'This examination has no approved questions configured. Please contact your teacher.'
      });
    }

    const lockKey = computeAdvisoryLockKey(exam.id, student.id);

    const txOutcome = await prisma.$transaction(async (tx) => {
      // Serialize concurrent start clicks for the same (examId, studentId)
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${lockKey})`;

      const existingAttempts = await tx.onlineExamAttempt.findMany({
        where: { examId: exam.id, studentId: student.id, status: { not: 'INVALIDATED' } },
        orderBy: { attemptNumber: 'desc' }
      });

      const active = existingAttempts.find(a => a.status === 'IN_PROGRESS');
      if (active) {
        // Refresh sessionToken if explicit takeover requested, otherwise keep active token
        return { attempt: active, resumed: true };
      }

      if (existingAttempts.length >= exam.maxAttempts) {
        const err = new Error(`Maximum allowed attempts (${exam.maxAttempts}) already completed.`);
        err.statusCode = 403;
        throw err;
      }

      const rawQuestionIds = exam.questions.map(q => q.questionId);
      const questionOrder = exam.shuffleQuestions ? shuffleArray(rawQuestionIds) : rawQuestionIds;

      const optionOrders = {};
      for (const eq of exam.questions) {
        const snap = typeof eq.questionSnapshot === 'string' ? JSON.parse(eq.questionSnapshot) : (eq.questionSnapshot || {});
        const keys = (snap.options || []).map(o => o.optionKey);
        optionOrders[eq.questionId] = exam.shuffleOptions ? shuffleArray(keys) : keys;
      }

      const durationEnd = new Date(now.getTime() + exam.durationMinutes * 60 * 1000);
      const examWindowEnd = new Date(exam.endDateTime);
      const deadlineTime = durationEnd < examWindowEnd ? durationEnd : examWindowEnd;

      const totalPossible = exam.questions.length > 0
        ? Math.round(exam.questions.reduce((acc, q) => acc + Number(q.marks ?? q.questionSnapshot?.marks ?? 1), 0) * 100) / 100
        : exam.totalMarks;

      const nextAttemptNumber = (existingAttempts[0]?.attemptNumber || 0) + 1;
      const sessionToken = generateSessionToken();

      const attempt = await tx.onlineExamAttempt.create({
        data: {
          examId: exam.id,
          studentId: student.id,
          studentName: student.name,
          standard: student.standard || exam.standard,
          section: student.section || exam.section || 'All',
          rollNumber: student.rollNumber || null,
          attemptNumber: nextAttemptNumber,
          status: 'IN_PROGRESS',
          sessionToken,
          lastActivityAt: now,
          startTime: now,
          deadlineTime,
          shuffledQuestionOrder: questionOrder,
          shuffledOptionOrders: optionOrders,
          totalQuestions: questionOrder.length,
          unansweredCount: questionOrder.length,
          totalPossibleScore: totalPossible
        }
      });

      // Phase 12: Single batched createMany instead of N sequential inserts!
      if (questionOrder.length > 0) {
        await tx.onlineAttemptAnswer.createMany({
          data: questionOrder.map(qId => ({
            attemptId: attempt.id,
            questionId: qId,
            selectedOptionKeys: [],
            isMarkedForReview: false,
            isAnswered: false,
            clientRevision: 0
          })),
          skipDuplicates: true
        });
      }

      return { attempt, resumed: false };
    });

    if (!txOutcome.resumed) {
      await writeExamAuditLog(prisma, {
        examId: exam.id,
        action: 'STUDENT_EXAM_STARTED',
        user: req.user,
        details: {
          attemptId: txOutcome.attempt.id,
          studentId: student.id,
          studentName: student.name,
          attemptNumber: txOutcome.attempt.attemptNumber,
          deadlineTime: txOutcome.attempt.deadlineTime
        }
      });
    }

    res.json({
      success: true,
      resumed: txOutcome.resumed,
      serverTime: now.toISOString(),
      data: {
        attemptId: txOutcome.attempt.id,
        sessionToken: txOutcome.attempt.sessionToken,
        deadlineTime: txOutcome.attempt.deadlineTime,
        remainingSeconds: Math.max(0, Math.floor((new Date(txOutcome.attempt.deadlineTime).getTime() - now.getTime()) / 1000))
      }
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
});

// Phase 7 & 8: Get Live Exam Session (strict ownership, server-authoritative clock, strips ALL answer keys!)
router.get('/student/attempts/:attemptId/session', protect, async (req, res) => {
  try {
    const owned = await resolveOwnedAttempt(req, res, req.params.attemptId, {
      exam: { include: { questions: { orderBy: { orderIndex: 'asc' } } } },
      answers: true
    });
    if (!owned) return;
    const { attempt } = owned;
    const exam = attempt.exam;

    // Concurrent session validation if header is passed
    const reqSessionToken = req.headers['x-exam-session-token'] || req.query.sessionToken;
    const concurrentSessionWarning = Boolean(
      reqSessionToken && attempt.sessionToken && reqSessionToken !== attempt.sessionToken
    );

    const now = new Date();
    const deadlineMs = attempt.deadlineTime ? new Date(attempt.deadlineTime).getTime() : now.getTime();
    let remainingSeconds = Math.max(0, Math.floor((deadlineMs - now.getTime()) / 1000));

    // Auto-submit on server if deadline has already elapsed
    if (attempt.status === 'IN_PROGRESS' && remainingSeconds <= 0) {
      const claim = await prisma.onlineExamAttempt.updateMany({
        where: { id: attempt.id, status: 'IN_PROGRESS' },
        data: { status: 'AUTO_SUBMITTED', submitTime: now }
      });
      if (claim.count > 0) {
        await evaluateAttemptAuthoritatively(prisma, attempt.id, { actor: req.user, isAutoSubmit: true });
      }
      return res.json({
        success: true,
        autoSubmitted: true,
        serverTime: now.toISOString(),
        data: {
          attemptId: attempt.id,
          status: 'AUTO_SUBMITTED',
          remainingSeconds: 0
        }
      });
    }

    if (attempt.status !== 'IN_PROGRESS') {
      return res.status(400).json({
        success: false,
        message: 'This examination attempt is already completed.',
        status: attempt.status,
        attemptId: attempt.id
      });
    }

    // Build student-safe question list (STRICTLY stripping isCorrect, correctAnswerText, explanation!)
    const eqMap = new Map(exam.questions.map(eq => [eq.questionId, eq]));
    const order = Array.isArray(attempt.shuffledQuestionOrder) && attempt.shuffledQuestionOrder.length > 0
      ? attempt.shuffledQuestionOrder
      : exam.questions.map(q => q.questionId);
    const optionOrders = (attempt.shuffledOptionOrders && typeof attempt.shuffledOptionOrders === 'object')
      ? attempt.shuffledOptionOrders
      : {};

    const studentQuestions = order
      .map(qId => {
        const eq = eqMap.get(qId);
        if (!eq) return null;
        const snap = typeof eq.questionSnapshot === 'string' ? JSON.parse(eq.questionSnapshot) : (eq.questionSnapshot || {});
        const rawOptions = Array.isArray(snap.options) ? snap.options : [];
        const optOrder = Array.isArray(optionOrders[qId]) ? optionOrders[qId] : rawOptions.map(o => o.optionKey);
        const optByKey = new Map(rawOptions.map(o => [o.optionKey, o]));
        const safeOptions = optOrder
          .map(k => optByKey.get(k))
          .filter(Boolean)
          .map(o => ({
            optionKey: o.optionKey,
            optionText: o.optionText,
            optionImage: o.optionImage || null
            // NEVER include isCorrect!
          }));

        // For MATCH_FOLLOWING, send left items and shuffled right choices without pairing key
        let matchLeftItems = null;
        let matchRightChoices = null;
        if (snap.type === 'MATCH_FOLLOWING' && Array.isArray(snap.matchPairs)) {
          matchLeftItems = snap.matchPairs.map(p => ({ leftKey: p.leftKey, leftText: p.leftText }));
          matchRightChoices = shuffleArray(snap.matchPairs.map(p => ({ rightKey: p.rightKey, rightText: p.rightText })));
        }

        return {
          id: qId,
          subject: snap.subject || exam.subject,
          chapter: snap.chapter || null,
          type: snap.type || 'SINGLE_CHOICE',
          difficulty: snap.difficulty || 'MEDIUM',
          questionText: snap.questionText,
          questionImage: snap.questionImage || null,
          diagramCaption: snap.diagramCaption || null,
          marks: Number(eq.marks ?? snap.marks ?? 1.0),
          negativeMarks: exam.negativeMarking ? Number(eq.negativeMarks ?? snap.negativeMarks ?? exam.negativeMarkValue ?? 0) : 0,
          options: safeOptions,
          matchLeftItems,
          matchRightChoices
        };
      })
      .filter(Boolean);

    const savedAnswers = {};
    for (const ans of attempt.answers) {
      savedAnswers[ans.questionId] = {
        selectedOptionKeys: ans.selectedOptionKeys || [],
        answerText: ans.answerText || '',
        matchSelections: ans.matchSelections || null,
        isMarkedForReview: Boolean(ans.isMarkedForReview),
        isAnswered: Boolean(ans.isAnswered),
        clientRevision: ans.clientRevision || 0,
        lastSavedAt: ans.lastSavedAt
      };
    }

    res.json({
      success: true,
      serverTime: now.toISOString(),
      data: {
        attemptId: attempt.id,
        sessionToken: attempt.sessionToken,
        concurrentSessionWarning,
        status: attempt.status,
        startTime: attempt.startTime,
        deadlineTime: attempt.deadlineTime,
        remainingSeconds,
        integrityViolationsCount: attempt.integrityViolationsCount || 0,
        exam: {
          id: exam.id,
          examCode: exam.examCode,
          title: exam.title,
          subject: exam.subject,
          durationMinutes: exam.durationMinutes,
          totalMarks: exam.totalMarks,
          passingMarks: exam.passingMarks,
          negativeMarking: exam.negativeMarking,
          navigationMode: exam.navigationMode,
          questionPaperUrl: exam.paperVerificationStatus === 'APPROVED' ? exam.questionPaperUrl : null,
          questionPaperName: exam.paperVerificationStatus === 'APPROVED' ? exam.questionPaperName : null,
          securitySettings: getEffectiveSecuritySettings(exam)
        },
        questions: studentQuestions,
        savedAnswers
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Phase 7 & 12: High-Performance Autosave (strict ownership, optimistic revision lock, zero N+1 full-table fetches)
router.post('/student/attempts/:attemptId/answer', protect, async (req, res) => {
  try {
    const owned = await resolveOwnedAttempt(req, res, req.params.attemptId, {
      exam: { select: { id: true, endDateTime: true } }
    });
    if (!owned) return;
    const { attempt } = owned;

    if (attempt.status !== 'IN_PROGRESS') {
      return res.status(400).json({ success: false, message: 'Attempt is no longer in progress.' });
    }

    const now = new Date();
    // Server-authoritative deadline enforcement (3s network grace)
    if (attempt.deadlineTime && now.getTime() > new Date(attempt.deadlineTime).getTime() + 3000) {
      const claim = await prisma.onlineExamAttempt.updateMany({
        where: { id: attempt.id, status: 'IN_PROGRESS' },
        data: { status: 'AUTO_SUBMITTED', submitTime: now }
      });
      if (claim.count > 0) {
        await evaluateAttemptAuthoritatively(prisma, attempt.id, { actor: req.user, isAutoSubmit: true });
      }
      return res.status(409).json({
        success: false,
        expired: true,
        message: 'Examination timer has expired. Your answers have been automatically submitted.'
      });
    }

    const {
      questionId,
      selectedOptionKeys,
      answerText,
      matchSelections,
      isMarkedForReview,
      clientRevision
    } = req.body;

    if (!questionId) {
      return res.status(400).json({ success: false, message: 'questionId is required.' });
    }

    // Validate question belongs to this attempt
    const allowedQIds = Array.isArray(attempt.shuffledQuestionOrder) ? attempt.shuffledQuestionOrder : [];
    if (allowedQIds.length > 0 && !allowedQIds.includes(questionId)) {
      return res.status(400).json({ success: false, message: 'Question does not belong to this examination attempt.' });
    }

    const existingAnswer = await prisma.onlineAttemptAnswer.findUnique({
      where: { attemptId_questionId: { attemptId: attempt.id, questionId } }
    });

    const incomingRev = Number.isInteger(Number(clientRevision)) ? Number(clientRevision) : null;
    if (existingAnswer && incomingRev !== null && incomingRev > 0 && incomingRev < existingAnswer.clientRevision) {
      // Stale out-of-order request — do NOT overwrite newer confirmed answer!
      return res.json({
        success: true,
        staleIgnored: true,
        serverTime: now.toISOString(),
        data: {
          questionId,
          clientRevision: existingAnswer.clientRevision,
          lastSavedAt: existingAnswer.lastSavedAt
        }
      });
    }

    const normKeys = Array.isArray(selectedOptionKeys) ? selectedOptionKeys.map(String) : (existingAnswer?.selectedOptionKeys || []);
    const normText = answerText !== undefined ? (answerText !== null ? String(answerText) : null) : (existingAnswer?.answerText ?? null);
    const normMatch = matchSelections !== undefined ? matchSelections : (existingAnswer?.matchSelections ?? null);
    const normReview = isMarkedForReview !== undefined ? Boolean(isMarkedForReview) : Boolean(existingAnswer?.isMarkedForReview);

    const hasMatchSelection = normMatch && typeof normMatch === 'object' && Object.keys(normMatch).length > 0;
    const isAnswered = normKeys.length > 0 || Boolean(normText && normText.trim().length > 0) || Boolean(hasMatchSelection);
    const nextRevision = incomingRev !== null && incomingRev > (existingAnswer?.clientRevision || 0)
      ? incomingRev
      : ((existingAnswer?.clientRevision || 0) + 1);

    const saved = await prisma.onlineAttemptAnswer.upsert({
      where: { attemptId_questionId: { attemptId: attempt.id, questionId } },
      update: {
        selectedOptionKeys: normKeys,
        answerText: normText,
        matchSelections: normMatch || undefined,
        isMarkedForReview: normReview,
        isAnswered,
        clientRevision: nextRevision,
        lastSavedAt: now
      },
      create: {
        attemptId: attempt.id,
        questionId,
        selectedOptionKeys: normKeys,
        answerText: normText,
        matchSelections: normMatch || undefined,
        isMarkedForReview: normReview,
        isAnswered,
        clientRevision: nextRevision,
        lastSavedAt: now
      }
    });

    // Phase 12: Lightweight indexed count queries instead of loading all answers!
    const [answeredCount, markedReviewCount] = await Promise.all([
      prisma.onlineAttemptAnswer.count({ where: { attemptId: attempt.id, isAnswered: true } }),
      prisma.onlineAttemptAnswer.count({ where: { attemptId: attempt.id, isMarkedForReview: true } })
    ]);

    await prisma.onlineExamAttempt.update({
      where: { id: attempt.id },
      data: {
        answeredCount,
        markedReviewCount,
        unansweredCount: Math.max(0, attempt.totalQuestions - answeredCount),
        lastActivityAt: now
      }
    });

    const remainingSeconds = attempt.deadlineTime
      ? Math.max(0, Math.floor((new Date(attempt.deadlineTime).getTime() - now.getTime()) / 1000))
      : 0;

    res.json({
      success: true,
      serverTime: now.toISOString(),
      data: {
        questionId,
        isAnswered: saved.isAnswered,
        isMarkedForReview: saved.isMarkedForReview,
        clientRevision: saved.clientRevision,
        lastSavedAt: saved.lastSavedAt,
        answeredCount,
        markedReviewCount,
        remainingSeconds
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Phase 8: Neutral Session Event Logging (NEVER auto-terminates or accuses students based on browser events)
router.post('/student/attempts/:attemptId/integrity-event', protect, async (req, res) => {
  try {
    const owned = await resolveOwnedAttempt(req, res, req.params.attemptId);
    if (!owned) return;
    const { attempt } = owned;

    if (attempt.status !== 'IN_PROGRESS') {
      return res.json({ success: true, autoSubmitted: false, violationsCount: attempt.integrityViolationsCount });
    }

    const eventType = String(req.body.eventType || 'SESSION_EVENT').slice(0, 64);
    const details = req.body.details ? String(req.body.details).slice(0, 500) : null;

    const [, updated] = await prisma.$transaction([
      prisma.onlineExamIntegrityLog.create({
        data: { attemptId: attempt.id, eventType, details }
      }),
      prisma.onlineExamAttempt.update({
        where: { id: attempt.id },
        data: { integrityViolationsCount: { increment: 1 } }
      })
    ]);

    res.json({
      success: true,
      autoSubmitted: false, // Phase 8: Never auto-terminate purely from browser events
      violationsCount: updated.integrityViolationsCount,
      message: 'Session event logged.'
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Phase 7, 8, 9, 10: Atomic Idempotent Final Submission (never double-submits, never leaks unpublished scores)
router.post('/student/attempts/:attemptId/submit', protect, async (req, res) => {
  try {
    const owned = await resolveOwnedAttempt(req, res, req.params.attemptId, {
      exam: true
    });
    if (!owned) return;
    const { attempt } = owned;
    const exam = attempt.exam;

    const isAuto = Boolean(req.body?.isAuto);
    const now = new Date();

    // Atomic conditional update guarantees 100% idempotency even under double-click or expiry race
    const claim = await prisma.onlineExamAttempt.updateMany({
      where: { id: attempt.id, status: 'IN_PROGRESS' },
      data: {
        status: isAuto ? 'AUTO_SUBMITTED' : 'SUBMITTED',
        submitTime: now
      }
    });

    let evaluatedAttempt;
    if (claim.count > 0) {
      const evalOut = await evaluateAttemptAuthoritatively(prisma, attempt.id, {
        actor: req.user,
        isAutoSubmit: isAuto
      });
      evaluatedAttempt = evalOut.attempt;

      await writeExamAuditLog(prisma, {
        examId: exam.id,
        action: isAuto ? 'ATTEMPT_AUTO_SUBMITTED' : 'ATTEMPT_SUBMITTED',
        user: req.user,
        details: {
          attemptId: attempt.id,
          studentId: attempt.studentId,
          studentName: attempt.studentName,
          answeredCount: evaluatedAttempt.answeredCount,
          pendingSubjectiveCount: evaluatedAttempt.pendingSubjectiveCount,
          status: evaluatedAttempt.status
        }
      });
    } else {
      // Already submitted previously — return existing state safely (idempotent!)
      evaluatedAttempt = await prisma.onlineExamAttempt.findUnique({ where: { id: attempt.id } });
    }

    const canRevealScore = isResultVisibleToStudent(exam, evaluatedAttempt);

    res.json({
      success: true,
      idempotentReplay: claim.count === 0,
      message: evaluatedAttempt.pendingSubjectiveCount > 0
        ? 'Examination submitted! Subjective responses are awaiting teacher evaluation.'
        : (canRevealScore
            ? 'Examination submitted and evaluated!'
            : 'Examination submitted successfully! Results will be visible once published by your school.'),
      data: {
        attemptId: evaluatedAttempt.id,
        status: evaluatedAttempt.status,
        submitTime: evaluatedAttempt.submitTime,
        answeredCount: evaluatedAttempt.answeredCount,
        unansweredCount: evaluatedAttempt.unansweredCount,
        totalQuestions: evaluatedAttempt.totalQuestions,
        isResultReleased: canRevealScore,
        // Strictly hide scores when unpublished or evaluation pending!
        scoreObtained: canRevealScore ? evaluatedAttempt.scoreObtained : null,
        totalPossibleScore: canRevealScore ? evaluatedAttempt.totalPossibleScore : null,
        percentage: canRevealScore ? evaluatedAttempt.percentage : null,
        grade: canRevealScore ? evaluatedAttempt.grade : null,
        isPassed: canRevealScore ? evaluatedAttempt.isPassed : null
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Phase 10: Student Result & Printable Report Card (strict ownership + strict unpublished block)
router.get('/student/attempts/:attemptId/result', protect, async (req, res) => {
  try {
    const owned = await resolveOwnedAttempt(req, res, req.params.attemptId, {
      exam: { include: { questions: { orderBy: { orderIndex: 'asc' } } } },
      answers: true
    });
    if (!owned) return;
    const { attempt } = owned;
    const exam = attempt.exam;

    if (attempt.status === 'IN_PROGRESS' || attempt.status === 'NOT_STARTED') {
      return res.status(400).json({ success: false, message: 'This examination is still in progress.' });
    }
    if (attempt.status === 'INVALIDATED') {
      return res.status(403).json({
        success: false,
        message: `This examination attempt was invalidated${attempt.invalidationReason ? `: ${attempt.invalidationReason}` : '.'}`
      });
    }

    const canReveal = isResultVisibleToStudent(exam, attempt);
    if (!canReveal) {
      return res.json({
        success: true,
        isResultReleased: false,
        isPendingRelease: true,
        releaseTime: exam.resultReleaseTime || null,
        message: attempt.pendingSubjectiveCount > 0
          ? 'Your submission includes subjective answers that are currently being evaluated by your teacher.'
          : 'Your examination has been submitted. Results have not been published yet by the administrator.',
        data: {
          attemptId: attempt.id,
          status: attempt.status,
          submitTime: attempt.submitTime,
          exam: {
            id: exam.id,
            examCode: exam.examCode,
            title: exam.title,
            subject: exam.subject,
            standard: exam.standard,
            totalMarks: exam.totalMarks,
            resultReleaseMode: exam.resultReleaseMode,
            resultStatus: exam.resultStatus
          },
          student: {
            studentId: attempt.studentId,
            name: attempt.studentName,
            standard: attempt.standard,
            section: attempt.section,
            rollNumber: attempt.rollNumber
          }
        }
      });
    }

    const showAnswerKey =
      exam.answerKeyReleaseMode === 'WITH_RESULTS' ||
      (exam.answerKeyReleaseMode === 'AFTER_EXAM_END' && Date.now() >= new Date(exam.endDateTime).getTime());

    const ansByQ = new Map(attempt.answers.map(a => [a.questionId, a]));
    const subjectTotals = new Map();

    const questionBreakdown = exam.questions.map((eq, idx) => {
      const snap = typeof eq.questionSnapshot === 'string' ? JSON.parse(eq.questionSnapshot) : (eq.questionSnapshot || {});
      const ans = ansByQ.get(eq.questionId);
      const sub = snap.subject || exam.subject;
      const maxM = Number(eq.marks ?? snap.marks ?? 1);
      const earned = Number(ans?.marksAwarded ?? 0);

      if (!subjectTotals.has(sub)) {
        subjectTotals.set(sub, { subject: sub, maxMarks: 0, marksObtained: 0, right: 0, wrong: 0, left: 0, correct: 0, totalQuestions: 0 });
      }
      const st = subjectTotals.get(sub);
      st.maxMarks += maxM;
      st.marksObtained += earned;
      st.totalQuestions++;
      if (!ans?.isAnswered) st.left++;
      else if (ans?.isCorrect) { st.correct++; st.right++; }
      else st.wrong++;

      return {
        index: idx + 1,
        questionId: eq.questionId,
        subject: sub,
        type: snap.type || 'SINGLE_CHOICE',
        questionText: snap.questionText,
        maxMarks: maxM,
        selectedOptionKeys: ans?.selectedOptionKeys || [],
        studentSelectedKeys: ans?.selectedOptionKeys || [],
        answerText: ans?.answerText || '',
        isAnswered: Boolean(ans?.isAnswered),
        isCorrect: ans?.isCorrect ?? null,
        marksAwarded: earned,
        teacherFeedback: ans?.teacherFeedback || null,
        ...(showAnswerKey
          ? {
              options: snap.options || [],
              correctOptionKeys: (snap.options || []).filter(o => o.isCorrect).map(o => o.optionKey),
              correctKeys: (snap.options || []).filter(o => o.isCorrect).map(o => o.optionKey),
              correctAnswerText: snap.correctAnswerText || null,
              explanation: snap.explanation || null
            }
          : {})
      };
    });

    const subjectWisePerformance = [...subjectTotals.values()].map(s => ({
      subject: s.subject,
      right: s.right,
      wrong: s.wrong,
      left: s.left,
      maxMarks: Math.round(s.maxMarks * 100) / 100,
      marksObtained: Math.round(s.marksObtained * 100) / 100,
      percentage: s.maxMarks > 0 ? Math.round((s.marksObtained / s.maxMarks) * 10000) / 100 : 0,
      correct: s.correct,
      totalQuestions: s.totalQuestions
    }));

    const schoolProfile = await prisma.schoolSettings.findFirst().catch(() => null);
    const computedGradeVal = attempt.grade || computeGrade(attempt.percentage, exam.gradingScale, attempt.isPassed);

    res.json({
      success: true,
      isResultReleased: true,
      isPendingRelease: false,
      isAnswerKeyReleased: showAnswerKey,
      data: {
        attemptId: attempt.id,
        status: attempt.status,
        schoolName: schoolProfile?.schoolName || 'NALANDA PU COLLEGE',
        schoolLogo: schoolProfile?.logoUrl || null,
        examTitle: exam.title,
        subject: exam.subject,
        studentName: attempt.studentName,
        studentRollNumber: attempt.rollNumber,
        studentStandard: attempt.standard,
        studentSection: attempt.section,
        startTime: attempt.startTime,
        submitTime: attempt.submitTime,
        timeSpentSeconds: attempt.timeSpentSeconds,
        scoreObtained: attempt.scoreObtained,
        graceMarks: attempt.graceMarks || 0,
        totalPossibleScore: attempt.totalPossibleScore,
        percentage: attempt.percentage,
        grade: computedGradeVal,
        isPassed: attempt.isPassed,
        correctCount: attempt.correctCount,
        incorrectCount: attempt.incorrectCount,
        unansweredCount: attempt.unansweredCount,
        totalQuestions: attempt.totalQuestions,
        teacherRemarks: attempt.teacherRemarks || '',
        showAnswerKey,
        markingScheme: {
          positiveMark: exam.questions[0] ? Number(exam.questions[0].marks ?? 1) : 1,
          negativeMarking: exam.negativeMarking,
          negativeMarkValue: exam.negativeMarkValue
        },
        exam: {
          id: exam.id,
          examCode: exam.examCode,
          title: exam.title,
          examType: exam.examType,
          academicYear: exam.academicYear,
          subject: exam.subject,
          standard: exam.standard,
          section: exam.section,
          totalMarks: exam.totalMarks,
          passingMarks: exam.passingMarks,
          resultsPublishedAt: exam.resultsPublishedAt
        },
        student: {
          studentId: attempt.studentId,
          name: attempt.studentName,
          standard: attempt.standard,
          section: attempt.section,
          rollNumber: attempt.rollNumber
        },
        subjectBreakdown: subjectWisePerformance,
        subjectWisePerformance,
        questions: questionBreakdown,
        questionBreakdown
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// =============================================================================
// SECTION 6: ANALYTICS, AUDIT LOGS & ADMIN CONTROLS (PHASES 8, 11)
// =============================================================================

router.get('/analytics/exam/:examId', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const analytics = await buildExamAnalytics(prisma, req.params.examId);
    if (!analytics) return res.status(404).json({ success: false, message: 'Examination not found.' });
    res.json({ success: true, data: analytics });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.get('/analytics/summary', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const data = await getInstitutionalAnalyticsSummary(prisma, {
      period: req.query.period || 'academic_year',
      academicYear: req.query.academicYear || null,
      standard: req.query.standard || null,
      subject: req.query.subject || null
    });
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.get('/analytics/exam/:examId/export', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const analytics = await buildExamAnalytics(prisma, req.params.examId);
    if (!analytics) return res.status(404).json({ success: false, message: 'Examination not found.' });

    const rows = (analytics.rankList || []).map(c => ({
      Rank: c.rank || '-',
      'Student Name': c.studentName,
      Class: `${c.standard} - ${c.section}`,
      'Roll Number': c.rollNumber,
      Status: c.status,
      'Marks Obtained': c.scoreObtained,
      'Max Marks': c.totalPossibleScore,
      'Percentage (%)': c.percentage,
      Grade: c.grade,
      Result: c.status === 'EVALUATION_PENDING' ? 'Pending Evaluation' : (c.isPassed ? 'PASS' : 'FAIL'),
      'Time Spent (sec)': c.timeSpentSeconds,
      'Teacher Remarks': c.teacherRemarks || ''
    }));

    const ws = xlsx.utils.json_to_sheet(rows);
    const wb = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(wb, ws, 'Rank_List');
    const buf = xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${analytics.exam.examCode}_results.xlsx"`);
    res.send(buf);
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.get('/exams/:id/audit-logs', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const exam = await resolveExamByIdOrCode(req.params.id);
    if (!exam) return res.status(404).json({ success: false, message: 'Examination not found.' });

    const logs = await prisma.onlineExamAuditLog.findMany({
      where: { examId: exam.id },
      orderBy: { timestamp: 'desc' },
      take: Math.min(200, parseInt(req.query.limit, 10) || 100)
    });
    res.json({ success: true, data: logs });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.post('/admin/attempts/:attemptId/re-evaluate', protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const evalOut = await evaluateAttemptAuthoritatively(prisma, req.params.attemptId, { actor: req.user });
    await writeExamAuditLog(prisma, {
      examId: evalOut.attempt.examId,
      action: 'ATTEMPT_RE_EVALUATED',
      user: req.user,
      details: {
        attemptId: evalOut.attempt.id,
        reason: req.body?.reason || 'Manual re-evaluation',
        newScore: evalOut.attempt.scoreObtained
      }
    });
    res.json({ success: true, message: 'Attempt re-evaluated successfully.', data: evalOut });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.post('/admin/attempts/:attemptId/invalidate', protect, authorize('admin'), async (req, res) => {
  try {
    const reason = String(req.body?.reason || '').trim();
    if (!reason) return res.status(400).json({ success: false, message: 'Invalidation reason is required.' });

    const updated = await prisma.onlineExamAttempt.update({
      where: { id: req.params.attemptId },
      data: { status: 'INVALIDATED', invalidationReason: reason }
    });

    await writeExamAuditLog(prisma, {
      examId: updated.examId,
      action: 'ATTEMPT_INVALIDATED',
      user: req.user,
      details: { attemptId: updated.id, studentId: updated.studentId, reason }
    });

    res.json({ success: true, message: 'Attempt invalidated.', data: updated });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.get(['/integrity-logs', '/admin/integrity-logs'], protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const { examId, eventType, search } = req.query;

    const where = {};
    if (eventType && eventType !== 'ALL') where.eventType = eventType;
    if (examId || (search && String(search).trim())) {
      where.attempt = {
        ...(examId ? { examId } : {}),
        ...(search && String(search).trim()
          ? { studentName: { contains: String(search).trim(), mode: 'insensitive' } }
          : {})
      };
    }

    const [total, logs] = await Promise.all([
      prisma.onlineExamIntegrityLog.count({ where }),
      prisma.onlineExamIntegrityLog.findMany({
        where,
        include: {
          attempt: {
            select: {
              id: true,
              studentName: true,
              standard: true,
              section: true,
              exam: { select: { id: true, title: true, examCode: true } }
            }
          }
        },
        orderBy: { timestamp: 'desc' },
        skip: (page - 1) * limit,
        take: limit
      })
    ]);

    res.json({ success: true, data: { logs, total, page, limit } });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.get(['/attempts/:attemptId/integrity-logs', '/admin/attempts/:attemptId/integrity-logs'], protect, authorize('admin', 'teacher'), async (req, res) => {
  try {
    const attempt = await prisma.onlineExamAttempt.findUnique({
      where: { id: req.params.attemptId },
      include: {
        exam: { select: { id: true, title: true, examCode: true } },
        integrityLogs: { orderBy: { timestamp: 'asc' } }
      }
    });
    if (!attempt) return res.status(404).json({ success: false, message: 'Attempt not found.' });
    res.json({ success: true, data: { attempt, logs: attempt.integrityLogs } });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

export default router;
