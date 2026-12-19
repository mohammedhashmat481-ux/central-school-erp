import express from 'express';
import { prisma } from '../db/prisma.js';
import { protect, authorize } from '../middleware/authMiddleware.js';

const router = express.Router();

const UNSUPPORTED_VIDEO_MSG =
  'Classroom video upload and management are currently disabled because persistent video storage and streaming are not configured.';

// GET /api/videos - Return only genuine persisted classroom video records
router.get('/', protect, async (req, res) => {
  try {
    const videos = await prisma.classroomVideo.findMany({
      orderBy: { createdAt: 'desc' }
    });
    const formatted = videos.map((v) => ({
      id: v.id,
      _id: v.id,
      title: v.title,
      url: v.url,
      videoUrl: v.url,
      standard: v.standard,
      subject: v.subject,
      description: v.description,
      createdAt: v.createdAt
    }));
    return res.json({ status: true, data: formatted });
  } catch (err) {
    return res.status(500).json({ status: false, message: 'Failed to load classroom videos' });
  }
});

// GET /api/videos/stream/* - Streaming unsupported until persistent video storage is configured
router.get('/stream/*', protect, (req, res) => {
  return res.status(501).json({
    status: false,
    code: 'VIDEO_STREAMING_NOT_IMPLEMENTED',
    message: 'Classroom video streaming is unavailable because persistent video storage is not configured.'
  });
});

// POST /api/videos - Disabled rather than falsely pretending a video was saved
router.post('/', protect, authorize('admin', 'principal', 'teacher'), (req, res) => {
  return res.status(501).json({
    status: false,
    code: 'VIDEO_STORAGE_NOT_IMPLEMENTED',
    message: UNSUPPORTED_VIDEO_MSG
  });
});

// PUT /api/videos/:id - Disabled rather than falsely pretending a video was updated
router.put('/:id', protect, authorize('admin', 'principal', 'teacher'), (req, res) => {
  return res.status(501).json({
    status: false,
    code: 'VIDEO_STORAGE_NOT_IMPLEMENTED',
    message: UNSUPPORTED_VIDEO_MSG
  });
});

// PATCH /api/videos/:id - Disabled rather than falsely pretending a video was updated
router.patch('/:id', protect, authorize('admin', 'principal', 'teacher'), (req, res) => {
  return res.status(501).json({
    status: false,
    code: 'VIDEO_STORAGE_NOT_IMPLEMENTED',
    message: UNSUPPORTED_VIDEO_MSG
  });
});

// DELETE /api/videos/:id - Disabled rather than falsely pretending a video was deleted
router.delete('/:id', protect, authorize('admin', 'principal', 'teacher'), (req, res) => {
  return res.status(501).json({
    status: false,
    code: 'VIDEO_STORAGE_NOT_IMPLEMENTED',
    message: UNSUPPORTED_VIDEO_MSG
  });
});

export default router;
