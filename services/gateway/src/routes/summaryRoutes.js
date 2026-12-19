import express from 'express';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import { prisma } from '../db/prisma.js';
import { protect, hasRole } from '../middleware/authMiddleware.js';
import { resolveUploadSubdir } from '../db/storagePaths.js';
import {
  generateTopicSummary,
  answerSummaryFollowUp,
  storeExtractedPdfSession
} from '../lib/ai/summaryGenerator.js';
import { extractPdfText } from '../lib/pdf/ragService.js';
import { sanitizeForDb } from '../lib/studyMaterial/studyMaterialService.js';
import { redactSecrets } from '../lib/ai/providers.js';

// Temporary upload folder for quick chapter PDFs (auto-deleted immediately after text extraction)
const tempSummaryUploadDir = resolveUploadSubdir('summary_tmp');

const summaryUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, tempSummaryUploadDir),
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      const safe = path.basename(file.originalname, ext).replace(/[^a-zA-Z0-9_-]/g, '_');
      cb(null, `${Date.now()}_${safe}${ext}`);
    }
  }),
  limits: { fileSize: 50 * 1024 * 1024 }, // 50 MB max
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (file.mimetype === 'application/pdf' || file.mimetype === 'text/plain' || ext === '.pdf' || ext === '.txt') {
      cb(null, true);
    } else {
      cb(new Error('Only PDF or TXT study documents are supported.'));
    }
  }
});

const handleQuickPdfUpload = (req, res, next) => {
  summaryUpload.single('file')(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      return res.status(400).json({ status: false, message: `Upload error: ${err.message}` });
    }
    if (err) {
      return res.status(400).json({ status: false, message: err.message });
    }
    next();
  });
};

const router = express.Router();

function canAccessSummary(user, summaryRecord) {
  if (!user || !summaryRecord) return false;
  if (hasRole(user, 'admin', 'principal')) return true;
  const userId = user.id || user._id;
  return Boolean(summaryRecord.userId && userId && summaryRecord.userId === userId);
}

function sendAiErrorResponse(res, err, fallbackMsg) {
  const safeDetail = redactSecrets(err.message || '').slice(0, 220);
  if (err.code === 'PDF_UNREADABLE') {
    return res.status(422).json({
      status: false,
      error: 'PDF_UNREADABLE',
      retryable: false,
      message: safeDetail
    });
  }
  if (err.code === 'AI_AUTH_ERROR' || err.status === 401 || err.status === 403) {
    return res.status(503).json({
      status: false,
      error: 'AI_AUTH_ERROR',
      retryable: false,
      message: 'Free Gemini AI configuration issue on server. Please contact school admin to verify GEMINI_API_KEY.',
      technicalDetails: safeDetail
    });
  }
  if (err.code === 'AI_RATE_LIMITED' || err.status === 429) {
    return res.status(429).json({
      status: false,
      error: 'AI_RATE_LIMITED',
      retryable: true,
      message: 'Free AI tier rate limit has been reached temporarily. Please wait 30–60 seconds and click Retry — your topic and uploaded document are preserved.',
      technicalDetails: safeDetail
    });
  }
  if (err.code === 'AI_UNAVAILABLE' || err.code === 'AI_TIMEOUT' || err.status === 503 || err.status === 504) {
    return res.status(503).json({
      status: false,
      error: err.code || 'AI_UNAVAILABLE',
      retryable: true,
      message: 'The free Gemini AI service is temporarily experiencing high demand. Your topic and document are preserved — please retry in a moment.',
      technicalDetails: safeDetail
    });
  }
  return res.status(err.status && err.status !== 401 ? err.status : 500).json({
    status: false,
    error: 'SUMMARY_ERROR',
    retryable: true,
    message: safeDetail || fallbackMsg
  });
}

/**
 * POST /api/summary/upload-pdf
 * Quick PDF/TXT extraction right inside Summary Generator (caches full extracted text for summary + follow-up Q&A)
 */
router.post('/summary/upload-pdf', protect, handleQuickPdfUpload, async (req, res) => {
  const uploadedPath = req.file?.path;
  try {
    if (!req.file) {
      return res.status(400).json({ status: false, message: 'Please select a PDF or TXT document to upload.' });
    }

    const extracted = await extractPdfText(uploadedPath);
    const title = req.body.title || req.file.originalname.replace(/\.(pdf|txt)$/i, '');
    const stored = storeExtractedPdfSession({
      title,
      pages: extracted.pages || [],
      totalPages: extracted.totalPages || 0,
      isScanned: extracted.isScanned,
      userId: req.user?.id || req.user?._id || null
    });

    if (stored.isScanned || stored.readablePages === 0) {
      return res.status(422).json({
        status: false,
        error: 'PDF_UNREADABLE',
        message: `Could not extract text from "${stored.title}" (${stored.totalPages} pages appear to be scanned images). Please upload a text-based PDF or paste the paragraph directly.`
      });
    }

    return res.json({
      status: true,
      success: true,
      data: {
        docId: stored.id,
        title: stored.title,
        totalPages: stored.totalPages,
        readablePages: stored.readablePages,
        unreadablePages: stored.unreadablePages,
        warning: stored.unreadablePages.length > 0
          ? `Page(s) ${stored.unreadablePages.join(', ')} could not be read (likely scanned images/diagrams) and will not be invented.`
          : null
      }
    });
  } catch (err) {
    console.error('Quick PDF extraction error:', redactSecrets(err.message));
    return res.status(500).json({
      status: false,
      message: `Failed to read PDF: ${redactSecrets(err.message)}`
    });
  } finally {
    if (uploadedPath && fs.existsSync(uploadedPath)) {
      try { fs.unlinkSync(uploadedPath); } catch (_) {}
    }
  }
});

/**
 * POST /api/summary/generate & POST /api/summary
 * Generate ChatGPT-like simple-English topic/chapter summary
 */
const handleGenerateSummary = async (req, res) => {
  try {
    const userId = req.user?.id || req.user?._id;
    const schoolId = req.user?.schoolId || null;

    const {
      standard = '10th',
      board = req.body.syllabus || 'CBSE',
      syllabus,
      subject = 'Science',
      topic = '',
      style = 'Easy Explanation',
      mode,
      teacherInstructions = req.body.instructions || '',
      selectedResourceIds = [],
      uploadedDocId = null,
      pastedText = ''
    } = req.body;

    if (!String(topic || '').trim() && !uploadedDocId && !String(pastedText || '').trim() && (!Array.isArray(selectedResourceIds) || selectedResourceIds.length === 0)) {
      return res.status(400).json({ status: false, message: 'Please enter a topic name, upload a PDF, or paste textbook text.' });
    }

    const result = await generateTopicSummary({
      standard,
      board: syllabus || board,
      subject,
      topic: String(topic || '').trim(),
      style: mode || style,
      mode: mode || style,
      teacherInstructions,
      selectedResourceIds,
      uploadedDocId,
      pastedText,
      userId,
      schoolId
    });

    return res.json({
      status: true,
      success: true,
      data: result,
      id: result.id,
      sessionId: result.sessionId,
      title: result.title,
      summary: result.summary,
      topic: result.topic,
      standard: result.standard,
      board: result.board,
      subject: result.subject,
      mode: result.mode,
      style: result.style,
      sourcesUsed: result.sourcesUsed,
      sectionsProcessed: result.sectionsProcessed,
      pagesRead: result.pagesRead,
      sourceCoveragePercent: result.sourceCoveragePercent,
      extractionWarnings: result.extractionWarnings,
      metrics: result.metrics,
      provider: result.provider,
      model: result.model,
      fallbackUsed: result.fallbackUsed,
      cached: result.cached,
      timings: result.timings
    });
  } catch (err) {
    console.error('Error in topic summary generation:', redactSecrets(err.message));
    return sendAiErrorResponse(res, err, 'Failed to generate topic summary.');
  }
};

/**
 * POST /api/summary/followup
 * ChatGPT-like interactive follow-up Q&A preserving chapter context
 */
router.post('/summary/followup', protect, async (req, res) => {
  try {
    const { sessionId, action, question, selectedExcerpt, fallbackContext } = req.body || {};
    const result = await answerSummaryFollowUp({
      sessionId,
      action,
      question,
      selectedExcerpt,
      fallbackContext: fallbackContext ? { ...fallbackContext, userId: req.user?.id || req.user?._id } : null
    });

    return res.json({
      status: true,
      success: true,
      ...result
    });
  } catch (err) {
    console.error('Error in summary follow-up:', redactSecrets(err.message));
    return sendAiErrorResponse(res, err, 'Failed to answer follow-up question.');
  }
});

/**
 * Handle Save or Generate for POST /api/summary
 */
const handleSaveOrGenerateSummary = async (req, res) => {
  if (req.body.summary && typeof req.body.summary === 'string' && req.body.summary.trim().length > 0) {
    try {
      const userId = req.user?.id || req.user?._id;
      const schoolId = req.user?.schoolId || null;
      const {
        standard = '10th',
        board = 'CBSE',
        subject = 'Science',
        topic = 'Untitled Topic',
        style = 'Easy Explanation',
        title,
        summary,
        teacherInstructions = '',
        sourcesUsed = []
      } = req.body;

      const safeTitle = sanitizeForDb(title || `${topic} - ${style}`);
      const safeSummary = sanitizeForDb(summary);
      const safeTopic = sanitizeForDb(topic);
      const safeInstructions = sanitizeForDb(teacherInstructions);

      const saved = await prisma.topicSummary.create({
        data: {
          userId,
          schoolId,
          standard,
          board,
          subject,
          topic: safeTopic,
          style,
          title: safeTitle,
          summary: safeSummary,
          teacherInstructions: safeInstructions,
          sourcesUsed: sourcesUsed || [],
          provider: 'user-saved',
          model: 'custom'
        }
      });

      return res.status(201).json({
        status: true,
        message: 'Summary saved successfully',
        data: saved
      });
    } catch (saveErr) {
      console.error('Error saving summary:', saveErr.message);
      return res.status(500).json({ status: false, message: 'Failed to save summary: ' + saveErr.message });
    }
  }

  return handleGenerateSummary(req, res);
};

router.post('/summary/generate', protect, handleGenerateSummary);
router.post('/summary', protect, handleSaveOrGenerateSummary);

/**
 * GET /api/summary/history
 * List past generated topic summaries for the signed-in user
 */
router.get('/summary/history', protect, async (req, res) => {
  try {
    const userId = req.user?.id || req.user?._id;
    if (!userId) {
      return res.status(401).json({ status: false, message: 'Not authorized' });
    }

    const summaries = await prisma.topicSummary.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 40
    });

    return res.json({ status: true, data: summaries });
  } catch (err) {
    console.error('Error fetching summary history:', err.message);
    return res.status(500).json({ status: false, message: err.message });
  }
});

/**
 * GET /api/summary/:id
 * Retrieve specific saved summary (owner or Admin/Principal only)
 */
router.get('/summary/:id', protect, async (req, res) => {
  try {
    const { id } = req.params;
    const summary = await prisma.topicSummary.findUnique({ where: { id } });
    if (!summary) {
      return res.status(404).json({ status: false, message: 'Summary not found.' });
    }
    if (!canAccessSummary(req.user, summary)) {
      return res.status(403).json({ status: false, message: 'Unauthorized to access this summary.' });
    }
    return res.json({ status: true, data: summary });
  } catch (err) {
    return res.status(500).json({ status: false, message: err.message });
  }
});

/**
 * PUT /api/summary/:id
 * Update / Edit saved summary content (owner or Admin/Principal only)
 */
router.put('/summary/:id', protect, async (req, res) => {
  try {
    const { id } = req.params;
    const { title, summary } = req.body;

    const existing = await prisma.topicSummary.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ status: false, message: 'Summary not found.' });
    }

    if (!canAccessSummary(req.user, existing)) {
      return res.status(403).json({ status: false, message: 'Unauthorized to modify this summary.' });
    }

    const safeTitle = title ? sanitizeForDb(title) : existing.title;
    const safeSummary = summary ? sanitizeForDb(summary) : existing.summary;

    const updated = await prisma.topicSummary.update({
      where: { id },
      data: {
        title: safeTitle,
        summary: safeSummary
      }
    });

    return res.json({ status: true, message: 'Summary updated successfully.', data: updated });
  } catch (err) {
    return res.status(500).json({ status: false, message: err.message });
  }
});

/**
 * DELETE /api/summary/:id
 * Remove summary
 */
router.delete('/summary/:id', protect, async (req, res) => {
  try {
    const { id } = req.params;

    const existing = await prisma.topicSummary.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ status: false, message: 'Summary not found.' });
    }

    if (!canAccessSummary(req.user, existing)) {
      return res.status(403).json({ status: false, message: 'Unauthorized to delete this summary.' });
    }

    await prisma.topicSummary.delete({ where: { id } });
    return res.json({ status: true, message: 'Summary deleted successfully.' });
  } catch (err) {
    return res.status(500).json({ status: false, message: err.message });
  }
});

export default router;
