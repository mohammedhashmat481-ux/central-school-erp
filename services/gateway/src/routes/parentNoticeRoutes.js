import express from 'express';
import { prisma, formatLegacyId } from '../db/prisma.js';
import { protect } from '../middleware/authMiddleware.js';

const router = express.Router();

const getStandardVariants = (std) => {
  if (!std) return [];
  const raw = String(std).trim();
  const streamMatch = raw.match(/^(11|12)(?:st|nd|rd|th)?\s+(science|commerce|arts)$/i);
  if (streamMatch) {
    const num = streamMatch[1];
    const stream = streamMatch[2].charAt(0).toUpperCase() + streamMatch[2].slice(1).toLowerCase();
    return [...new Set([raw, `${num}th ${stream}`, `${num} ${stream}`, `Class ${num} ${stream}`, `Grade ${num} ${stream}`])];
  }
  const num = raw.replace(/\D/g, '');
  if (!num) return [raw];
  const suffix = num === '1' ? 'st' : num === '2' ? 'nd' : num === '3' ? 'rd' : 'th';
  return [...new Set([raw, num, `${num}${suffix}`, `Class ${num}`, `Grade ${num}`])];
};

// For student inbox matching: a student in "11th Science" should also receive notices sent to "11th"
const getStudentMatchStandards = (std) => {
  const variants = getStandardVariants(std);
  const raw = String(std || '').trim();
  const streamMatch = raw.match(/^(11|12)(?:st|nd|rd|th)?\s+(science|commerce|arts)$/i);
  if (streamMatch) {
    const num = streamMatch[1];
    variants.push(num, `${num}th`, `Class ${num}`, `Grade ${num}`);
  }
  return [...new Set(variants)];
};

const canManageParents = (req, res, next) => {
  const role = (req.user?.role || '').toLowerCase();
  const perms = Array.isArray(req.user?.permissions) ? req.user.permissions : [];
  const allowed =
    role.includes('admin') ||
    role.includes('principal') ||
    role === 'superadmin' ||
    perms.includes('all') ||
    perms.includes('parents_management');

  if (!allowed) {
    return res.status(403).json({
      status: false,
      message: `Access denied for role ${req.user?.role || 'guest'}. Principal or Admin privilege required.`
    });
  }
  next();
};

const resolveStudentForUser = async (user) => {
  const userEmail = (user?.email || '').toLowerCase();
  let student = await prisma.student.findFirst({
    where: {
      OR: [
        { userId: user.id },
        ...(userEmail ? [{ email: { equals: userEmail, mode: 'insensitive' } }, { parentEmail: { equals: userEmail, mode: 'insensitive' } }] : [])
      ]
    }
  });
  if (!student && user?.name) {
    student = await prisma.student.findFirst({
      where: { parentName: { contains: user.name, mode: 'insensitive' } }
    });
  }
  return student;
};

const buildStudentFilterWhere = ({
  standard,
  section,
  academicYear,
  status,
  transport,
  hostel,
  hasContact,
  gender,
  search
}) => {
  const where = {};

  if (standard && standard !== 'ALL') {
    where.standard = { in: getStandardVariants(standard) };
  }
  if (section && section !== 'ALL') {
    where.section = section;
  }
  if (academicYear && academicYear !== 'ALL') {
    where.academicYear = academicYear;
  }
  if (status === 'Left') {
    where.leftSchoolStatus = true;
  } else if (!status || status === 'Active') {
    where.leftSchoolStatus = false;
  }
  if (transport === 'YES') where.transportRequired = true;
  else if (transport === 'NO') where.transportRequired = false;

  if (hostel === 'YES') where.hostelRequired = true;
  else if (hostel === 'NO') where.hostelRequired = false;

  if (gender && gender !== 'ALL') {
    where.gender = { equals: gender, mode: 'insensitive' };
  }

  const andClauses = [];
  if (hasContact === 'PHONE') {
    andClauses.push({ parentPhone: { not: null } }, { parentPhone: { not: '' } });
  } else if (hasContact === 'EMAIL') {
    andClauses.push({ parentEmail: { not: null } }, { parentEmail: { not: '' } });
  } else if (hasContact === 'WHATSAPP') {
    andClauses.push({ parentWhatsapp: { not: null } }, { parentWhatsapp: { not: '' } });
  }

  if (search && String(search).trim()) {
    const q = String(search).trim();
    andClauses.push({
      OR: [
        { name: { contains: q, mode: 'insensitive' } },
        { studentId: { contains: q, mode: 'insensitive' } },
        { rollNumber: { contains: q, mode: 'insensitive' } },
        { parentName: { contains: q, mode: 'insensitive' } },
        { fatherName: { contains: q, mode: 'insensitive' } },
        { motherName: { contains: q, mode: 'insensitive' } },
        { guardianName: { contains: q, mode: 'insensitive' } },
        { parentPhone: { contains: q, mode: 'insensitive' } },
        { parentEmail: { contains: q, mode: 'insensitive' } },
        { parentWhatsapp: { contains: q, mode: 'insensitive' } }
      ]
    });
  }

  if (andClauses.length > 0) where.AND = andClauses;
  return where;
};

// All routes require authentication
router.use(protect);

// ─────────────────────────────────────────────────────────────────────────────
// 1. ADMIN / PRINCIPAL: Overview KPIs & Filter Metadata
// ─────────────────────────────────────────────────────────────────────────────
router.get('/overview', canManageParents, async (req, res) => {
  try {
    const [
      activeStudents,
      studentsWithPhone,
      totalNotices,
      ptmNotices,
      urgentNotices,
      ackRequiredNotices,
      classesRaw,
      studentClassGroups,
      academicYearsRaw
    ] = await Promise.all([
      prisma.student.count({ where: { leftSchoolStatus: false } }),
      prisma.student.count({ where: { leftSchoolStatus: false, parentPhone: { not: '' } } }),
      prisma.parentNotice.count(),
      prisma.parentNotice.count({ where: { category: 'PTM' } }),
      prisma.parentNotice.count({ where: { priority: 'URGENT' } }),
      prisma.parentNotice.count({ where: { requiresAck: true } }),
      prisma.class.findMany({ orderBy: [{ standard: 'asc' }, { section: 'asc' }] }),
      prisma.student.groupBy({
        by: ['standard', 'section'],
        where: { leftSchoolStatus: false },
        _count: true
      }),
      prisma.student.findMany({
        distinct: ['academicYear'],
        select: { academicYear: true }
      })
    ]);

    const classCountMap = {};
    studentClassGroups.forEach(g => {
      classCountMap[`${g.standard}__${g.section}`] = g._count;
    });

    const classOptionsMap = {};
    classesRaw.forEach(c => {
      if (!classOptionsMap[c.standard]) classOptionsMap[c.standard] = new Set();
      if (c.section) classOptionsMap[c.standard].add(c.section);
    });
    studentClassGroups.forEach(g => {
      if (!classOptionsMap[g.standard]) classOptionsMap[g.standard] = new Set();
      if (g.section) classOptionsMap[g.standard].add(g.section);
    });

    const classes = Object.entries(classOptionsMap).map(([standard, secsSet]) => {
      const sections = [...secsSet].sort();
      const totalInClass = sections.reduce((sum, s) => sum + (classCountMap[`${standard}__${s}`] || 0), 0);
      return {
        standard,
        sections,
        strength: totalInClass,
        sectionCounts: sections.reduce((acc, s) => {
          acc[s] = classCountMap[`${standard}__${s}`] || 0;
          return acc;
        }, {})
      };
    });

    const academicYears = [...new Set([
      '2026-2027',
      ...academicYearsRaw.map(a => a.academicYear).filter(Boolean)
    ])];

    res.json({
      status: true,
      data: {
        stats: {
          activeStudents,
          studentsWithPhone,
          totalNotices,
          ptmNotices,
          urgentNotices,
          ackRequiredNotices
        },
        classes,
        academicYears
      }
    });
  } catch (err) {
    console.error('Parent notice overview error:', err);
    res.status(500).json({ status: false, message: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. ADMIN / PRINCIPAL: Filterable Parents & Students Directory (Server-Side)
// ─────────────────────────────────────────────────────────────────────────────
router.get('/parents', canManageParents, async (req, res) => {
  try {
    const {
      standard = 'ALL',
      section = 'ALL',
      academicYear = 'ALL',
      status = 'Active',
      transport = 'ALL',
      hostel = 'ALL',
      hasContact = 'ALL',
      gender = 'ALL',
      search = '',
      sortBy = 'standard',
      sortDir = 'asc',
      page = '1',
      limit = '25',
      idsOnly = 'false'
    } = req.query;

    const where = buildStudentFilterWhere({
      standard, section, academicYear, status, transport, hostel, hasContact, gender, search
    });

    if (idsOnly === 'true') {
      const matched = await prisma.student.findMany({
        where,
        select: { id: true, studentId: true, name: true, standard: true, section: true, parentName: true, parentPhone: true },
        orderBy: [{ standard: 'asc' }, { section: 'asc' }, { rollNumber: 'asc' }],
        take: 1000
      });
      return res.json({ status: true, total: matched.length, data: formatLegacyId(matched) });
    }

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(200, Math.max(1, parseInt(limit, 10) || 25));
    const dir = sortDir === 'desc' ? 'desc' : 'asc';

    let orderBy = [{ standard: 'asc' }, { section: 'asc' }, { rollNumber: 'asc' }, { name: 'asc' }];
    if (sortBy === 'name') orderBy = [{ name: dir }];
    else if (sortBy === 'rollNumber') orderBy = [{ rollNumber: dir }, { name: 'asc' }];
    else if (sortBy === 'createdAt') orderBy = [{ createdAt: dir }];
    else if (sortBy === 'standard') orderBy = [{ standard: dir }, { section: 'asc' }, { rollNumber: 'asc' }];

    const [total, students] = await Promise.all([
      prisma.student.count({ where }),
      prisma.student.findMany({
        where,
        orderBy,
        skip: (pageNum - 1) * limitNum,
        take: limitNum,
        select: {
          id: true,
          studentId: true,
          name: true,
          standard: true,
          section: true,
          rollNumber: true,
          gender: true,
          academicYear: true,
          studentStatus: true,
          leftSchoolStatus: true,
          parentName: true,
          fatherName: true,
          motherName: true,
          guardianName: true,
          guardianRelation: true,
          parentPhone: true,
          parentWhatsapp: true,
          parentEmail: true,
          emergencyContact: true,
          transportRequired: true,
          transportRoute: true,
          hostelRequired: true
        }
      })
    ]);

    res.json({
      status: true,
      data: formatLegacyId(students),
      pagination: {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.max(1, Math.ceil(total / limitNum))
      }
    });
  } catch (err) {
    console.error('Parent directory fetch error:', err);
    res.status(500).json({ status: false, message: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. STUDENT / PARENT PORTAL: View Notices Applicable to Logged-In Student/Parent
// ─────────────────────────────────────────────────────────────────────────────
router.get('/my', async (req, res) => {
  try {
    const student = await resolveStudentForUser(req.user);
    if (!student) {
      return res.json({
        status: true,
        data: [],
        unreadCount: 0,
        student: null
      });
    }

    const { category = 'ALL', priority = 'ALL', search = '', unreadOnly = 'false' } = req.query;
    const stdVariants = getStudentMatchStandards(student.standard);
    const secClean = String(student.section || '').trim();

    const where = {
      AND: [
        {
          OR: [
            { targetType: 'ALL' },
            {
              targetType: 'CLASS',
              targetStandard: { in: stdVariants },
              OR: [
                { targetSection: '' },
                ...(secClean ? [{ targetSection: { equals: secClean, mode: 'insensitive' } }] : [])
              ]
            },
            {
              targetType: 'STUDENT',
              targetStudentIds: { has: student.id }
            }
          ]
        }
      ]
    };

    if (category && category !== 'ALL') {
      where.AND.push({ category });
    }
    if (priority && priority !== 'ALL') {
      where.AND.push({ priority });
    }
    if (search && String(search).trim()) {
      const q = String(search).trim();
      where.AND.push({
        OR: [
          { title: { contains: q, mode: 'insensitive' } },
          { message: { contains: q, mode: 'insensitive' } },
          { senderName: { contains: q, mode: 'insensitive' } },
          { venue: { contains: q, mode: 'insensitive' } }
        ]
      });
    }

    const notices = await prisma.parentNotice.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        reads: {
          where: { studentId: student.id },
          take: 1
        }
      }
    });

    let mapped = notices.map(n => {
      const myRead = n.reads?.[0] || null;
      return {
        id: n.id,
        targetType: n.targetType,
        targetStandard: n.targetStandard,
        targetSection: n.targetSection,
        category: n.category,
        priority: n.priority,
        title: n.title,
        message: n.message,
        meetingDate: n.meetingDate,
        meetingTime: n.meetingTime,
        venue: n.venue,
        requiresAck: n.requiresAck,
        academicYear: n.academicYear,
        senderName: n.senderName,
        senderRole: n.senderRole,
        createdAt: n.createdAt,
        isRead: Boolean(myRead),
        readAt: myRead?.readAt || null,
        acknowledged: Boolean(myRead?.acknowledged),
        acknowledgedAt: myRead?.acknowledgedAt || null
      };
    });

    const unreadCount = mapped.filter(n => !n.isRead).length;
    if (unreadOnly === 'true') {
      mapped = mapped.filter(n => !n.isRead);
    }

    res.json({
      status: true,
      student: formatLegacyId({
        id: student.id,
        studentId: student.studentId,
        name: student.name,
        standard: student.standard,
        section: student.section,
        rollNumber: student.rollNumber,
        parentName: student.parentName || student.fatherName || student.motherName || 'Parent / Guardian'
      }),
      unreadCount,
      data: mapped
    });
  } catch (err) {
    console.error('Fetch my parent notices error:', err);
    res.status(500).json({ status: false, message: err.message });
  }
});

// Student / Parent Mark Read or Acknowledge
router.post('/:id/acknowledge', async (req, res) => {
  try {
    const student = await resolveStudentForUser(req.user);
    if (!student) {
      return res.status(404).json({ status: false, message: 'No linked student profile found for this account' });
    }

    const notice = await prisma.parentNotice.findUnique({ where: { id: req.params.id } });
    if (!notice) {
      return res.status(404).json({ status: false, message: 'Notice not found' });
    }

    const stdVariants = getStudentMatchStandards(student.standard);
    const isEligible =
      notice.targetType === 'ALL' ||
      (notice.targetType === 'CLASS' &&
        stdVariants.includes(notice.targetStandard) &&
        (!notice.targetSection || notice.targetSection.toLowerCase() === String(student.section || '').toLowerCase())) ||
      (notice.targetType === 'STUDENT' && notice.targetStudentIds.includes(student.id));

    if (!isEligible) {
      return res.status(403).json({ status: false, message: 'You are not a recipient of this notice' });
    }

    const wantAck = req.body?.acknowledge !== false;
    const now = new Date();

    const readRecord = await prisma.parentNoticeRead.upsert({
      where: {
        noticeId_studentId: { noticeId: notice.id, studentId: student.id }
      },
      update: {
        readByUserId: req.user.id,
        readByName: req.user.name || student.parentName || student.name,
        ...(wantAck ? { acknowledged: true, acknowledgedAt: now } : {})
      },
      create: {
        noticeId: notice.id,
        studentId: student.id,
        readByUserId: req.user.id,
        readByName: req.user.name || student.parentName || student.name,
        acknowledged: wantAck,
        readAt: now,
        acknowledgedAt: wantAck ? now : null
      }
    });

    res.json({ status: true, message: wantAck ? 'Notice acknowledged' : 'Marked as read', data: readRecord });
  } catch (err) {
    console.error('Acknowledge notice error:', err);
    res.status(500).json({ status: false, message: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. ADMIN / PRINCIPAL: Filterable Sent Notices List
// ─────────────────────────────────────────────────────────────────────────────
router.get('/', canManageParents, async (req, res) => {
  try {
    const {
      targetType = 'ALL_SCOPES',
      standard = 'ALL',
      section = 'ALL',
      studentId = '',
      category = 'ALL',
      priority = 'ALL',
      academicYear = 'ALL',
      requiresAck = 'ALL',
      fromDate = '',
      toDate = '',
      search = '',
      sortBy = 'newest',
      page = '1',
      limit = '20'
    } = req.query;

    const andClauses = [];

    if (targetType && targetType !== 'ALL_SCOPES' && targetType !== 'ALL_FILTER') {
      andClauses.push({ targetType });
    }

    // If filtering by Class or Section, match both ALL-school broadcasts? Or strictly matching that class/section + student-wise notices in that class?
    // When admin picks a Class filter (e.g. "10th"), show notices targeted specifically at Class 10th OR targeted at students in Class 10th.
    if (standard && standard !== 'ALL') {
      const stdVariants = getStandardVariants(standard);
      const classStudentIds = await prisma.student.findMany({
        where: {
          standard: { in: stdVariants },
          ...(section && section !== 'ALL' ? { section } : {})
        },
        select: { id: true }
      }).then(rows => rows.map(r => r.id));

      andClauses.push({
        OR: [
          {
            targetType: 'CLASS',
            targetStandard: { in: stdVariants },
            ...(section && section !== 'ALL' ? { OR: [{ targetSection: '' }, { targetSection: section }] } : {})
          },
          ...(classStudentIds.length > 0 ? [{
            targetType: 'STUDENT',
            targetStudentIds: { hasSome: classStudentIds }
          }] : [])
        ]
      });
    } else if (section && section !== 'ALL') {
      andClauses.push({ targetSection: section });
    }

    if (studentId && studentId !== 'ALL') {
      const stu = await prisma.student.findUnique({
        where: { id: studentId },
        select: { id: true, standard: true, section: true }
      });
      if (stu) {
        const stdVariants = getStandardVariants(stu.standard);
        andClauses.push({
          OR: [
            { targetType: 'ALL' },
            {
              targetType: 'CLASS',
              targetStandard: { in: stdVariants },
              OR: [{ targetSection: '' }, { targetSection: stu.section }]
            },
            { targetType: 'STUDENT', targetStudentIds: { has: stu.id } }
          ]
        });
      } else {
        andClauses.push({ targetStudentIds: { has: studentId } });
      }
    }

    if (category && category !== 'ALL') {
      andClauses.push({ category });
    }
    if (priority && priority !== 'ALL') {
      andClauses.push({ priority });
    }
    if (academicYear && academicYear !== 'ALL') {
      andClauses.push({ academicYear });
    }
    if (requiresAck === 'true') {
      andClauses.push({ requiresAck: true });
    } else if (requiresAck === 'false') {
      andClauses.push({ requiresAck: false });
    }
    if (fromDate) {
      const start = new Date(`${fromDate}T00:00:00.000Z`);
      if (!Number.isNaN(start.getTime())) andClauses.push({ createdAt: { gte: start } });
    }
    if (toDate) {
      const end = new Date(`${toDate}T23:59:59.999Z`);
      if (!Number.isNaN(end.getTime())) andClauses.push({ createdAt: { lte: end } });
    }
    if (search && String(search).trim()) {
      const q = String(search).trim();
      const matchingStudents = await prisma.student.findMany({
        where: {
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { studentId: { contains: q, mode: 'insensitive' } },
            { parentName: { contains: q, mode: 'insensitive' } },
            { fatherName: { contains: q, mode: 'insensitive' } },
            { parentPhone: { contains: q, mode: 'insensitive' } }
          ]
        },
        select: { id: true },
        take: 100
      });
      const matchedIds = matchingStudents.map(s => s.id);
      andClauses.push({
        OR: [
          { title: { contains: q, mode: 'insensitive' } },
          { message: { contains: q, mode: 'insensitive' } },
          { senderName: { contains: q, mode: 'insensitive' } },
          { venue: { contains: q, mode: 'insensitive' } },
          { targetStandard: { contains: q, mode: 'insensitive' } },
          ...(matchedIds.length > 0 ? [{ targetStudentIds: { hasSome: matchedIds } }] : [])
        ]
      });
    }

    const where = andClauses.length > 0 ? { AND: andClauses } : {};
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));

    let orderBy = { createdAt: 'desc' };
    if (sortBy === 'oldest') orderBy = { createdAt: 'asc' };
    else if (sortBy === 'priority') orderBy = [{ priority: 'desc' }, { createdAt: 'desc' }];
    else if (sortBy === 'meetingDate') orderBy = [{ meetingDate: 'desc' }, { createdAt: 'desc' }];

    const [total, notices] = await Promise.all([
      prisma.parentNotice.count({ where }),
      prisma.parentNotice.findMany({
        where,
        orderBy,
        skip: (pageNum - 1) * limitNum,
        take: limitNum,
        include: {
          reads: { select: { acknowledged: true } }
        }
      })
    ]);

    // Batch-resolve target students for STUDENT-scoped notices
    const allStudentIds = [...new Set(notices.flatMap(n => n.targetStudentIds || []))];
    const studentMap = {};
    if (allStudentIds.length > 0) {
      const stuRows = await prisma.student.findMany({
        where: { id: { in: allStudentIds } },
        select: { id: true, studentId: true, name: true, standard: true, section: true, rollNumber: true, parentName: true, parentPhone: true }
      });
      stuRows.forEach(s => { studentMap[s.id] = s; });
    }

    const enriched = notices.map(n => {
      const readCount = n.reads.length;
      const acknowledgedCount = n.reads.filter(r => r.acknowledged).length;
      const targetStudents = (n.targetStudentIds || []).map(id => studentMap[id]).filter(Boolean);
      const { reads, ...rest } = n;
      return {
        ...rest,
        readCount,
        acknowledgedCount,
        targetStudents: formatLegacyId(targetStudents)
      };
    });

    res.json({
      status: true,
      data: formatLegacyId(enriched),
      pagination: {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.max(1, Math.ceil(total / limitNum))
      }
    });
  } catch (err) {
    console.error('List parent notices error:', err);
    res.status(500).json({ status: false, message: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 5. ADMIN / PRINCIPAL: Inspect Recipients & Read Receipts of a Notice
// ─────────────────────────────────────────────────────────────────────────────
router.get('/:id/recipients', canManageParents, async (req, res) => {
  try {
    const notice = await prisma.parentNotice.findUnique({
      where: { id: req.params.id },
      include: { reads: true }
    });
    if (!notice) {
      return res.status(404).json({ status: false, message: 'Notice not found' });
    }

    let whereStudent = { leftSchoolStatus: false };
    if (notice.targetType === 'CLASS') {
      whereStudent = {
        leftSchoolStatus: false,
        standard: { in: getStandardVariants(notice.targetStandard) },
        ...(notice.targetSection ? { section: notice.targetSection } : {})
      };
    } else if (notice.targetType === 'STUDENT') {
      whereStudent = { id: { in: notice.targetStudentIds || [] } };
    }

    const students = await prisma.student.findMany({
      where: whereStudent,
      orderBy: [{ standard: 'asc' }, { section: 'asc' }, { rollNumber: 'asc' }],
      select: {
        id: true,
        studentId: true,
        name: true,
        standard: true,
        section: true,
        rollNumber: true,
        parentName: true,
        fatherName: true,
        motherName: true,
        parentPhone: true,
        parentWhatsapp: true,
        parentEmail: true
      }
    });

    const readMap = {};
    notice.reads.forEach(r => { readMap[r.studentId] = r; });

    const recipients = students.map(s => {
      const r = readMap[s.id] || null;
      return {
        ...s,
        isRead: Boolean(r),
        readAt: r?.readAt || null,
        acknowledged: Boolean(r?.acknowledged),
        acknowledgedAt: r?.acknowledgedAt || null,
        readByName: r?.readByName || ''
      };
    });

    res.json({
      status: true,
      data: {
        notice: formatLegacyId(notice),
        recipients: formatLegacyId(recipients),
        summary: {
          total: recipients.length,
          read: recipients.filter(r => r.isRead).length,
          acknowledged: recipients.filter(r => r.acknowledged).length
        }
      }
    });
  } catch (err) {
    console.error('Get notice recipients error:', err);
    res.status(500).json({ status: false, message: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 6. ADMIN / PRINCIPAL: Send New Notice to Parents (All / Class-Wise / Student-Wise)
// ─────────────────────────────────────────────────────────────────────────────
router.post('/', canManageParents, async (req, res) => {
  try {
    const {
      targetType = 'CLASS',
      targetStandard = '',
      targetSection = '',
      targetStudentIds = [],
      category = 'ANNOUNCEMENT',
      priority = 'NORMAL',
      title,
      message,
      meetingDate = '',
      meetingTime = '',
      venue = '',
      requiresAck = false,
      academicYear = '2026-2027'
    } = req.body;

    if (!title || !String(title).trim() || !message || !String(message).trim()) {
      return res.status(400).json({ status: false, message: 'Notice title and message are required.' });
    }

    const normTargetType = String(targetType).toUpperCase();
    if (!['ALL', 'CLASS', 'STUDENT'].includes(normTargetType)) {
      return res.status(400).json({ status: false, message: 'targetType must be ALL, CLASS, or STUDENT.' });
    }

    let resolvedStudentIds = [];
    let resolvedStandard = normTargetType === 'CLASS' ? String(targetStandard || '').trim() : '';
    let resolvedSection = normTargetType === 'CLASS' ? String(targetSection || '').trim() : '';
    let totalRecipients = 0;

    if (normTargetType === 'ALL') {
      totalRecipients = await prisma.student.count({ where: { leftSchoolStatus: false } });
    } else if (normTargetType === 'CLASS') {
      if (!resolvedStandard) {
        return res.status(400).json({ status: false, message: 'Please select a Class for class-wise notice.' });
      }
      totalRecipients = await prisma.student.count({
        where: {
          leftSchoolStatus: false,
          standard: { in: getStandardVariants(resolvedStandard) },
          ...(resolvedSection && resolvedSection !== 'ALL' ? { section: resolvedSection } : {})
        }
      });
      if (resolvedSection === 'ALL') resolvedSection = '';
    } else if (normTargetType === 'STUDENT') {
      resolvedStudentIds = [...new Set((Array.isArray(targetStudentIds) ? targetStudentIds : []).filter(Boolean))];
      if (resolvedStudentIds.length === 0) {
        return res.status(400).json({ status: false, message: 'Please select at least one student for student-wise notice.' });
      }
      const verifiedStudents = await prisma.student.findMany({
        where: { id: { in: resolvedStudentIds } },
        select: { id: true }
      });
      resolvedStudentIds = verifiedStudents.map(s => s.id);
      totalRecipients = resolvedStudentIds.length;
    }

    const created = await prisma.parentNotice.create({
      data: {
        targetType: normTargetType,
        targetStandard: resolvedStandard,
        targetSection: resolvedSection,
        targetStudentIds: resolvedStudentIds,
        category: String(category || 'ANNOUNCEMENT').toUpperCase(),
        priority: String(priority || 'NORMAL').toUpperCase(),
        title: String(title).trim(),
        message: String(message).trim(),
        meetingDate: String(meetingDate || '').trim(),
        meetingTime: String(meetingTime || '').trim(),
        venue: String(venue || '').trim(),
        requiresAck: Boolean(requiresAck),
        academicYear: String(academicYear || '2026-2027'),
        senderId: req.user?.id || null,
        senderName: req.user?.name || 'Principal',
        senderRole: req.user?.role || 'Principal',
        totalRecipients
      }
    });

    // Also mirror to Notification table so the header bell icon updates for the exact targeted recipients
    if (normTargetType === 'STUDENT' && resolvedStudentIds.length > 0) {
      const stuUsers = await prisma.student.findMany({
        where: { id: { in: resolvedStudentIds } },
        select: { id: true, userId: true }
      }).catch(() => []);
      for (const su of stuUsers) {
        await prisma.notification.create({
          data: {
            title: String(title).trim(),
            message: String(message).trim(),
            recipientRole: 'STUDENT',
            recipientId: su.userId || su.id,
            senderName: req.user?.name || 'Principal',
            priority: String(priority || 'NORMAL').toUpperCase()
          }
        }).catch(() => {});
      }
    } else {
      await prisma.notification.create({
        data: {
          title: String(title).trim(),
          message: String(message).trim(),
          recipientRole: normTargetType === 'ALL' ? 'ALL' : 'STUDENT',
          targetStandard: resolvedStandard,
          targetSection: resolvedSection,
          senderName: req.user?.name || 'Principal',
          priority: String(priority || 'NORMAL').toUpperCase()
        }
      }).catch(() => {});
    }

    res.status(201).json({
      status: true,
      message: `Notice dispatched to ${totalRecipients} student/parent recipient(s).`,
      data: formatLegacyId(created)
    });
  } catch (err) {
    console.error('Create parent notice error:', err);
    res.status(500).json({ status: false, message: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 7. ADMIN / PRINCIPAL: Update or Delete a Notice
// ─────────────────────────────────────────────────────────────────────────────
router.put('/:id', canManageParents, async (req, res) => {
  try {
    const existing = await prisma.parentNotice.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ status: false, message: 'Notice not found' });

    const { title, message, category, priority, meetingDate, meetingTime, venue, requiresAck } = req.body;
    const updated = await prisma.parentNotice.update({
      where: { id: req.params.id },
      data: {
        ...(title !== undefined ? { title: String(title).trim() } : {}),
        ...(message !== undefined ? { message: String(message).trim() } : {}),
        ...(category !== undefined ? { category: String(category).toUpperCase() } : {}),
        ...(priority !== undefined ? { priority: String(priority).toUpperCase() } : {}),
        ...(meetingDate !== undefined ? { meetingDate: String(meetingDate) } : {}),
        ...(meetingTime !== undefined ? { meetingTime: String(meetingTime) } : {}),
        ...(venue !== undefined ? { venue: String(venue) } : {}),
        ...(requiresAck !== undefined ? { requiresAck: Boolean(requiresAck) } : {})
      }
    });

    res.json({ status: true, message: 'Notice updated successfully', data: formatLegacyId(updated) });
  } catch (err) {
    res.status(500).json({ status: false, message: err.message });
  }
});

router.delete('/:id', canManageParents, async (req, res) => {
  try {
    const existing = await prisma.parentNotice.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ status: false, message: 'Notice not found' });

    await prisma.parentNotice.delete({ where: { id: req.params.id } });
    res.json({ status: true, message: 'Notice removed successfully' });
  } catch (err) {
    res.status(500).json({ status: false, message: err.message });
  }
});

export default router;
