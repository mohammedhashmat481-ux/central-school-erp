import path from 'path';
import { prisma } from '../db/prisma.js';
import { protect, hasRole } from './authMiddleware.js';
import { resolveAuthenticatedStudent, isStudentEligibleForExam } from '../lib/onlineExam/examLifecycleService.js';

const PRIVATE_UPLOAD_DIRS = new Set([
  'expenses',
  'online_exams',
  'resources',
  'study-materials',
  'employee_docs',
  'summary_tmp'
]);

const STAFF_ONLY_DIRS = new Set(['resources', 'study-materials', 'employee_docs', 'summary_tmp']);

/**
 * Safely normalizes a requested relative upload path and guards against traversal.
 */
export function resolveSafeUploadRelativePath(rawUrlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(String(rawUrlPath || ''));
  } catch {
    return { valid: false, reason: 'Malformed URL encoding in path' };
  }

  if (decoded.includes('\0') || decoded.includes('\\')) {
    return { valid: false, reason: 'Illegal characters in file path' };
  }

  const normalized = path.posix.normalize(decoded).replace(/^\/+/, '');
  if (!normalized || normalized.startsWith('..') || normalized.split('/').includes('..')) {
    return { valid: false, reason: 'Path traversal detected' };
  }

  const segments = normalized.split('/').filter(Boolean);
  return {
    valid: true,
    normalized,
    topDir: (segments[0] || '').toLowerCase(),
    fileName: segments[segments.length - 1] || ''
  };
}

export function isPrivateUploadDir(topDir) {
  return PRIVATE_UPLOAD_DIRS.has(String(topDir || '').toLowerCase());
}

/**
 * Express middleware gating /uploads before static file serving.
 * Intentionally public directories (e.g. logos, avatars, branding) remain public;
 * private directories require a verified JWT + role/ownership authorization.
 */
export const protectPrivateUploads = async (req, res, next) => {
  const pathCheck = resolveSafeUploadRelativePath(req.path);
  if (!pathCheck.valid) {
    return res.status(400).json({ status: false, message: pathCheck.reason });
  }

  // Always send nosniff on static uploads
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (!isPrivateUploadDir(pathCheck.topDir)) {
    return next();
  }

  // Allow Bearer header OR explicit short-lived query token for authenticated <iframe>/<a> previews
  if (!req.headers.authorization && typeof req.query?.token === 'string' && req.query.token.trim()) {
    req.headers.authorization = `Bearer ${req.query.token.trim()}`;
  }

  return protect(req, res, async () => {
    const dir = pathCheck.topDir;
    const user = req.user;

    if (dir === 'expenses') {
      if (!hasRole(user, 'admin', 'principal', 'accountant', 'bursar', 'perm:expense_management')) {
        return res.status(403).json({
          status: false,
          message: 'Access denied: Expense receipts are restricted to Finance & Admin staff.'
        });
      }
      return next();
    }

    if (STAFF_ONLY_DIRS.has(dir)) {
      if (!hasRole(user, 'admin', 'principal', 'teacher', 'perm:admin_panel')) {
        return res.status(403).json({
          status: false,
          message: `Access denied: '${dir}' files are restricted to authorized school staff.`
        });
      }
      return next();
    }

    if (dir === 'online_exams') {
      if (hasRole(user, 'admin', 'principal', 'teacher')) {
        return next();
      }
      // For students: enforce approved paper + active published exam + student/class eligibility + startDateTime/endDateTime window
      if (hasRole(user, 'student')) {
        try {
          const exam = await prisma.onlineExam.findFirst({
            where: {
              questionPaperUrl: { endsWith: `/${pathCheck.fileName}` },
              paperVerificationStatus: 'APPROVED',
              status: { in: ['PUBLISHED', 'ACTIVE', 'LIVE'] }
            },
            include: { assignments: true }
          });
          if (!exam) {
            return res.status(403).json({
              status: false,
              message: 'Access denied: Approved published examination paper not available.'
            });
          }

          const identity = await resolveAuthenticatedStudent(prisma, req);
          if (!identity || !identity.student) {
            return res.status(403).json({ status: false, message: 'Access denied: Linked active student record required.' });
          }

          const eligibility = isStudentEligibleForExam(identity.student, exam, { isStaffPreview: false });
          if (!eligibility.eligible) {
            return res.status(403).json({
              status: false,
              message: eligibility.reason || 'Access denied: This examination is not assigned to your class or section.'
            });
          }

          const now = new Date();
          if (exam.startDateTime && now < new Date(exam.startDateTime)) {
            return res.status(403).json({
              status: false,
              message: 'Access denied: Examination has not started yet.'
            });
          }
          if (exam.endDateTime && now > new Date(exam.endDateTime)) {
            return res.status(403).json({
              status: false,
              message: 'Access denied: Examination window has already ended.'
            });
          }

          return next();
        } catch (err) {
          return res.status(500).json({ status: false, message: 'Failed to verify examination file access.' });
        }
      }
      return res.status(403).json({ status: false, message: 'Access denied for this resource.' });
    }

    return res.status(403).json({ status: false, message: 'Access denied for private upload directory.' });
  });
};
