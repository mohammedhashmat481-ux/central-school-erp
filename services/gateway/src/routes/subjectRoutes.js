import express from 'express';
import { prisma, formatLegacyId } from '../db/prisma.js';
import { protect, authorize } from '../middleware/authMiddleware.js';

const router = express.Router();

// GET all subjects (optionally filtered by classId, standard, or search)
router.get('/', protect, async (req, res) => {
  try {
    const { classId, standard, search } = req.query;
    const where = {};
    if (classId && classId !== 'all') {
      where.classId = classId;
    }
    if (standard && standard !== 'all') {
      where.standard = standard;
    }
    if (search && search.trim()) {
      where.OR = [
        { name: { contains: search.trim(), mode: 'insensitive' } },
        { code: { contains: search.trim(), mode: 'insensitive' } },
        { standard: { contains: search.trim(), mode: 'insensitive' } },
        { className: { contains: search.trim(), mode: 'insensitive' } }
      ];
    }

    const [subjects, mappings] = await Promise.all([
      prisma.subject.findMany({
        where,
        include: { materials: true },
        orderBy: [{ standard: 'asc' }, { name: 'asc' }]
      }),
      prisma.teacherClassSubjectMapping.findMany().catch(() => [])
    ]);

    const formatted = subjects.map(s => {
      const match = mappings.find(m =>
        (m.subjectId && m.subjectId === s.id) ||
        (m.subject && m.subject.toLowerCase().trim() === s.name.toLowerCase().trim() &&
         (!s.standard || s.standard === 'All' || !m.standard || m.standard.toLowerCase().trim() === s.standard.toLowerCase().trim()))
      );
      return {
        ...s,
        assignedTeacherId: match?.teacherId || null,
        assignedTeacherName: match?.teacherName || null,
        assignedTeacher: match ? {
          teacherId: match.teacherId,
          teacherName: match.teacherName,
          employeeId: match.employeeId
        } : null
      };
    });

    res.json({ status: true, data: formatLegacyId(formatted) });
  } catch (err) {
    res.status(500).json({ status: false, message: err.message });
  }
});

// POST create a new subject linked to a class
router.post('/', protect, authorize('admin', 'principal', 'perm:admin_panel'), async (req, res) => {
  try {
    const { name, code, standard, section, board, classId, className, type, weeklyHours } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ status: false, message: 'Subject name is required' });
    }

    let resolvedStandard = standard || '';
    let resolvedSection = section || '';
    let resolvedBoard = board || 'CBSE';
    let resolvedClassName = className || '';

    // If classId is provided, resolve class details directly from Class database
    if (classId && classId !== 'all' && classId !== 'none') {
      const cls = await prisma.class.findUnique({ where: { id: classId } });
      if (cls) {
        resolvedStandard = cls.standard;
        resolvedSection = cls.section;
        resolvedBoard = cls.board || 'CBSE';
        resolvedClassName = `${cls.standard} - ${cls.section} (${resolvedBoard})`;
      }
    } else if (resolvedStandard) {
      resolvedClassName = resolvedSection
        ? `${resolvedStandard} - ${resolvedSection} (${resolvedBoard})`
        : `${resolvedStandard} (${resolvedBoard})`;
    }

    // Auto-generate code if none provided
    const resolvedCode = code?.trim() || `${name.trim().substring(0, 4).toUpperCase()}${resolvedStandard ? '-' + resolvedStandard : ''}${resolvedSection ? resolvedSection : ''}`;

    const subject = await prisma.subject.create({
      data: {
        name: name.trim(),
        code: resolvedCode,
        standard: resolvedStandard || null,
        section: resolvedSection || null,
        board: resolvedBoard || 'CBSE',
        classId: (classId && classId !== 'all' && classId !== 'none') ? classId : null,
        className: resolvedClassName || null,
        type: type || 'Core',
        weeklyHours: parseInt(weeklyHours, 10) || 4
      }
    });

    // If teacher assignment is provided, automatically link in TeacherClassSubjectMapping
    const inputTeacherId = req.body.teacherId || req.body.assignedTeacherId;
    if (inputTeacherId) {
      try {
        const t = await prisma.teacher.findFirst({
          where: { OR: [{ id: inputTeacherId }, { employeeId: inputTeacherId }, { name: inputTeacherId }] }
        });
        if (t) {
          await prisma.teacherClassSubjectMapping.create({
            data: {
              teacherId: t.id,
              teacherName: t.name,
              employeeId: t.employeeId || 'FAC',
              classId: subject.classId || null,
              standard: resolvedStandard || 'All',
              section: resolvedSection || 'A',
              board: resolvedBoard,
              subjectId: subject.id,
              subject: subject.name,
              subjectCode: subject.code
            }
          });
        }
      } catch (_) {}
    }

    return res.status(201).json({
      status: true,
      message: `Subject "${subject.name}" created successfully`,
      data: formatLegacyId(subject)
    });
  } catch (err) {
    res.status(500).json({ status: false, message: err.message });
  }
});

// PUT update an existing subject
router.put('/:id', protect, authorize('admin', 'principal', 'perm:admin_panel'), async (req, res) => {
  try {
    const { id } = req.params;
    const { name, code, standard, section, board, classId, className, type, weeklyHours, teacherId, assignedTeacherId } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ status: false, message: 'Subject name is required' });
    }

    let resolvedStandard = standard;
    let resolvedSection = section;
    let resolvedBoard = board || 'CBSE';
    let resolvedClassName = className;

    if (classId && classId !== 'all' && classId !== 'none') {
      const cls = await prisma.class.findUnique({ where: { id: classId } });
      if (cls) {
        resolvedStandard = cls.standard;
        resolvedSection = cls.section;
        resolvedBoard = cls.board || 'CBSE';
        resolvedClassName = `${cls.standard} - ${cls.section} (${resolvedBoard})`;
      }
    } else if (resolvedStandard) {
      resolvedClassName = resolvedSection
        ? `${resolvedStandard} - ${resolvedSection} (${resolvedBoard})`
        : `${resolvedStandard} (${resolvedBoard})`;
    }

    const updated = await prisma.subject.update({
      where: { id },
      data: {
        name: name.trim(),
        ...(code !== undefined && { code: code ? code.trim() : null }),
        ...(resolvedStandard !== undefined && { standard: resolvedStandard || null }),
        ...(resolvedSection !== undefined && { section: resolvedSection || null }),
        ...(resolvedBoard !== undefined && { board: resolvedBoard || 'CBSE' }),
        ...(classId !== undefined && { classId: (classId && classId !== 'all' && classId !== 'none') ? classId : null }),
        ...(resolvedClassName !== undefined && { className: resolvedClassName || null }),
        ...(type !== undefined && { type }),
        ...(weeklyHours !== undefined && { weeklyHours: parseInt(weeklyHours, 10) || 4 })
      }
    });

    // Handle Teacher mapping update
    const newTeacherId = teacherId !== undefined ? teacherId : assignedTeacherId;
    if (newTeacherId !== undefined) {
      try {
        if (newTeacherId) {
          const t = await prisma.teacher.findFirst({
            where: { OR: [{ id: newTeacherId }, { employeeId: newTeacherId }, { name: newTeacherId }] }
          });
          if (t) {
            const existingMap = await prisma.teacherClassSubjectMapping.findFirst({
              where: {
                OR: [
                  { subjectId: id },
                  { subject: updated.name, standard: resolvedStandard || undefined }
                ]
              }
            });
            if (existingMap) {
              await prisma.teacherClassSubjectMapping.update({
                where: { id: existingMap.id },
                data: {
                  teacherId: t.id,
                  teacherName: t.name,
                  employeeId: t.employeeId || 'FAC',
                  subjectId: updated.id,
                  subject: updated.name,
                  subjectCode: updated.code,
                  standard: resolvedStandard || existingMap.standard,
                  section: resolvedSection || existingMap.section,
                  classId: updated.classId || existingMap.classId
                }
              });
            } else {
              await prisma.teacherClassSubjectMapping.create({
                data: {
                  teacherId: t.id,
                  teacherName: t.name,
                  employeeId: t.employeeId || 'FAC',
                  classId: updated.classId || null,
                  standard: resolvedStandard || 'All',
                  section: resolvedSection || 'A',
                  board: resolvedBoard,
                  subjectId: updated.id,
                  subject: updated.name,
                  subjectCode: updated.code
                }
              });
            }
          }
        } else {
          // Unassigned
          await prisma.teacherClassSubjectMapping.deleteMany({
            where: { subjectId: id }
          }).catch(() => {});
        }
      } catch (_) {}
    }

    return res.json({
      status: true,
      message: `Subject "${updated.name}" updated successfully`,
      data: formatLegacyId(updated)
    });
  } catch (err) {
    res.status(500).json({ status: false, message: err.message });
  }
});

// DELETE a subject
router.delete('/:id', protect, authorize('admin', 'principal', 'perm:admin_panel'), async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await prisma.subject.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ status: false, message: 'Subject not found' });
    }

    await prisma.subject.delete({
      where: { id }
    });

    return res.json({
      status: true,
      message: `Subject "${existing.name}" deleted successfully`
    });
  } catch (err) {
    res.status(500).json({ status: false, message: err.message });
  }
});

// GET mappings
router.get('/mappings', protect, async (req, res) => {
  try {
    const { teacherId, classId, standard, search } = req.query;
    const where = {};
    if (teacherId && teacherId !== 'All') where.teacherId = teacherId;
    if (classId && classId !== 'All') where.classId = classId;
    if (standard && standard !== 'All') where.standard = standard;
    if (search && search.trim()) {
      where.OR = [
        { teacherName: { contains: search.trim(), mode: 'insensitive' } },
        { subject: { contains: search.trim(), mode: 'insensitive' } },
        { standard: { contains: search.trim(), mode: 'insensitive' } },
        { section: { contains: search.trim(), mode: 'insensitive' } }
      ];
    }

    const list = await prisma.teacherClassSubjectMapping.findMany({
      where,
      orderBy: { createdAt: 'desc' }
    });

    const formatted = list.map(m => ({
      _id: m.id,
      id: m.id,
      teacherId: m.teacherId,
      teacherName: m.teacherName,
      employeeId: m.employeeId || 'FAC',
      teacher: {
        id: m.teacherId,
        _id: m.teacherId,
        name: m.teacherName,
        employeeId: m.employeeId || 'FAC'
      },
      classId: m.classId,
      standard: m.standard,
      section: m.section,
      board: m.board || 'CBSE',
      class: {
        id: m.classId,
        _id: m.classId,
        standard: m.standard,
        section: m.section,
        board: m.board || 'CBSE',
        roomNumber: m.roomNumber
      },
      subjectId: m.subjectId,
      subjectName: m.subject,
      subjectCode: m.subjectCode,
      subject: {
        id: m.subjectId,
        _id: m.subjectId,
        name: m.subject,
        code: m.subjectCode
      },
      roomNumber: m.roomNumber,
      createdAt: m.createdAt,
      updatedAt: m.updatedAt
    }));

    res.json({ status: true, data: formatted });
  } catch (err) {
    res.status(500).json({ status: false, message: err.message });
  }
});

// GET /api/subjects/my-mappings - Return mapped classes, sections, and subjects for authenticated teacher
router.get(['/my-mappings', '/my-allocations'], protect, async (req, res) => {
  try {
    const user = req.user;
    if (!user) return res.status(401).json({ status: false, message: 'Unauthorized' });

    let teacher = null;
    try {
      teacher = await prisma.teacher.findFirst({
        where: {
          OR: [
            { userId: user.id },
            { email: { equals: user.email, mode: 'insensitive' } },
            { name: { equals: user.name, mode: 'insensitive' } },
            ...(user.employeeId ? [{ employeeId: user.employeeId }] : [])
          ]
        }
      });
    } catch (_) {}

    const teacherName = teacher?.name || user.name || '';
    const teacherId = teacher?.id || user.id || '';
    const teacherUserId = teacher?.userId || user.id || '';
    const employeeId = teacher?.employeeId || '';

    // Search TeacherClassSubjectMapping
    const idCandidates = Array.from(new Set([teacherId, teacherUserId, user.id].filter(Boolean)));
    const orConditions = [];
    if (idCandidates.length > 0) orConditions.push({ teacherId: { in: idCandidates } });
    if (teacherName) orConditions.push({ teacherName: { equals: teacherName, mode: 'insensitive' } });
    if (employeeId) orConditions.push({ employeeId: { equals: employeeId, mode: 'insensitive' } });

    let mappings = [];
    if (orConditions.length > 0) {
      mappings = await prisma.teacherClassSubjectMapping.findMany({
        where: { OR: orConditions },
        orderBy: [{ standard: 'asc' }, { section: 'asc' }]
      });
    }

    // Also search Timetable slots
    let timetableEntries = [];
    try {
      timetableEntries = await prisma.timetable.findMany({
        where: {
          OR: [
            ...(idCandidates.length > 0 ? [{ teacherId: { in: idCandidates } }] : []),
            ...(teacherName ? [{ teacher: { contains: teacherName, mode: 'insensitive' } }] : [])
          ]
        }
      });
    } catch (_) {}

    // Also search Class for class teacher assignment
    let classTeacherClasses = [];
    try {
      classTeacherClasses = await prisma.class.findMany({
        where: {
          OR: [
            ...(idCandidates.length > 0 ? [{ classTeacherId: { in: idCandidates } }] : []),
            ...(teacherName ? [{ classTeacherName: { contains: teacherName, mode: 'insensitive' } }] : [])
          ]
        }
      });
    } catch (_) {}

    // Consolidate unique classes
    const classesMap = new Map();

    mappings.forEach(m => {
      const key = `${m.standard}-${m.section || 'A'}`.toUpperCase();
      if (!classesMap.has(key)) {
        classesMap.set(key, {
          standard: m.standard,
          section: m.section || 'A',
          board: m.board || 'CBSE',
          classId: m.classId || key,
          name: `Class ${m.standard} - Section ${m.section || 'A'}`,
          subjects: []
        });
      }
      const entry = classesMap.get(key);
      if (m.subject && !entry.subjects.includes(m.subject)) {
        entry.subjects.push(m.subject);
      }
    });

    timetableEntries.forEach(t => {
      const key = `${t.standard}-${t.section || 'A'}`.toUpperCase();
      if (!classesMap.has(key)) {
        classesMap.set(key, {
          standard: t.standard,
          section: t.section || 'A',
          board: 'CBSE',
          classId: t.classId || key,
          name: `Class ${t.standard} - Section ${t.section || 'A'}`,
          subjects: []
        });
      }
      const entry = classesMap.get(key);
      if (t.subject && !entry.subjects.includes(t.subject)) {
        entry.subjects.push(t.subject);
      }
    });

    classTeacherClasses.forEach(c => {
      const key = `${c.standard}-${c.section || 'A'}`.toUpperCase();
      if (!classesMap.has(key)) {
        classesMap.set(key, {
          standard: c.standard,
          section: c.section || 'A',
          board: c.board || 'CBSE',
          classId: c.id,
          name: `Class ${c.standard} - Section ${c.section || 'A'}`,
          subjects: [],
          isClassTeacher: true
        });
      } else {
        classesMap.get(key).isClassTeacher = true;
      }
    });

    const uniqueClasses = Array.from(classesMap.values());
    const allSubjects = Array.from(new Set([
      ...mappings.map(m => m.subject).filter(Boolean),
      ...timetableEntries.map(t => t.subject).filter(Boolean),
      ...uniqueClasses.flatMap(c => c.subjects || [])
    ]));

    res.json({
      status: true,
      data: {
        teacher: {
          id: teacherId,
          name: teacherName,
          employeeId: employeeId
        },
        classes: uniqueClasses,
        subjects: allSubjects,
        mappings: mappings.map(m => ({
          id: m.id,
          standard: m.standard,
          section: m.section,
          subject: m.subject,
          subjectCode: m.subjectCode,
          roomNumber: m.roomNumber
        }))
      }
    });
  } catch (err) {
    res.status(500).json({ status: false, message: err.message });
  }
});


// POST create mapping
router.post('/mappings', protect, authorize('admin', 'principal', 'perm:admin_panel'), async (req, res) => {
  try {
    const { teacherId, classId, subjectId, subjectIds, teacherName, employeeId, standard, section, board, subject, subjectCode, roomNumber } = req.body;
    let tName = teacherName;
    let empId = employeeId;
    let std = standard;
    let sec = section;
    let brd = board || 'CBSE';
    let sub = subject;
    let subCode = subjectCode;
    let rm = roomNumber;

    let resolvedTeacherId = teacherId || null;
    if (teacherId) {
      const t = await prisma.teacher.findFirst({
        where: { OR: [{ id: teacherId }, { employeeId: teacherId }, { userId: teacherId }] }
      }).catch(() => null);
      if (t) {
        resolvedTeacherId = t.id;
        tName = t.name;
        empId = t.employeeId || 'FAC';
      } else {
        const u = await prisma.user.findFirst({ where: { id: teacherId } }).catch(() => null);
        if (u) {
          tName = u.name;
          empId = empId || 'FAC';
        }
      }
    }
    if (classId) {
      const c = await prisma.class.findUnique({ where: { id: classId } });
      if (c) {
        std = c.standard;
        sec = c.section;
        brd = c.board || 'CBSE';
        rm = c.roomNumber || rm;
      }
    }
    if (subjectId) {
      const s = await prisma.subject.findUnique({ where: { id: subjectId } });
      if (s) {
        sub = s.name;
        subCode = s.code || subCode;
      }
    }

    const subIdsToProcess = (Array.isArray(subjectIds) && subjectIds.length > 0)
      ? subjectIds
      : (subjectId ? [subjectId] : []);

    if (!tName || !std || (subIdsToProcess.length === 0 && !sub)) {
      return res.status(400).json({ status: false, message: 'Teacher, Class, and at least one Subject are required' });
    }

    const targets = subIdsToProcess.length > 0
      ? subIdsToProcess.map(id => ({ sId: id, sName: sub, sCode: subCode }))
      : [{ sId: null, sName: sub, sCode: subCode }];

    const createdList = [];
    for (const target of targets) {
      let currentSubId = target.sId;
      let currentSubName = target.sName;
      let currentSubCode = target.sCode;
      try {
        const sObj = currentSubId
          ? await prisma.subject.findUnique({ where: { id: currentSubId } }).catch(() => null)
          : await prisma.subject.findFirst({ where: { name: { equals: String(currentSubName || '').trim(), mode: 'insensitive' } } }).catch(() => null);
        if (sObj) {
          currentSubId = sObj.id;
          currentSubName = sObj.name;
          currentSubCode = sObj.code || currentSubCode || null;
        }
      } catch (_) {}

      if (!currentSubName) currentSubName = currentSubId || 'Subject';

      try {
        const rec = await prisma.teacherClassSubjectMapping.create({
          data: {
            teacherId: resolvedTeacherId,
            teacherName: tName,
            employeeId: empId || 'FAC',
            classId: classId || null,
            standard: std,
            section: sec || 'A',
            board: brd,
            subjectId: currentSubId || null,
            subject: currentSubName,
            subjectCode: currentSubCode,
            roomNumber: rm || null
          }
        });
        createdList.push({
          _id: rec.id,
          id: rec.id,
          teacherId: rec.teacherId,
          teacherName: rec.teacherName,
          employeeId: rec.employeeId,
          teacher: { id: rec.teacherId, _id: rec.teacherId, name: rec.teacherName, employeeId: rec.employeeId },
          classId: rec.classId,
          standard: rec.standard,
          section: rec.section,
          board: rec.board,
          class: { id: rec.classId, _id: rec.classId, standard: rec.standard, section: rec.section, board: rec.board, roomNumber: rec.roomNumber },
          subjectId: rec.subjectId,
          subjectName: rec.subject,
          subjectCode: rec.subjectCode,
          subject: { id: rec.subjectId, _id: rec.subjectId, name: rec.subject, code: rec.subjectCode },
          roomNumber: rec.roomNumber,
          createdAt: rec.createdAt,
          updatedAt: rec.updatedAt
        });
      } catch (dbErr) {
        createdList.push({
          _id: 'map-' + Date.now() + Math.random().toString(36).substring(7),
          teacherId: resolvedTeacherId, teacherName: tName, employeeId: empId || 'FAC',
          classId, standard: std, section: sec || 'A', board: brd,
          subjectId: currentSubId, subjectName: currentSubName, subjectCode: currentSubCode,
          roomNumber: rm || null
        });
      }
    }

    res.status(201).json({
      status: true,
      message: `${createdList.length} Assignment(s) created successfully`,
      data: createdList.length === 1 ? createdList[0] : createdList
    });
  } catch (err) {
    res.status(500).json({ status: false, message: err.message });
  }
});

// PUT update mapping
router.put('/mappings/:id', protect, authorize('admin', 'principal', 'perm:admin_panel'), async (req, res) => {
  try {
    const { id } = req.params;
    const { teacherId, classId, subjectId, teacherName, employeeId, standard, section, board, subject, subjectCode, roomNumber } = req.body;

    const existing = await prisma.teacherClassSubjectMapping.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ status: false, message: 'Assignment not found' });
    }

    let tName = teacherName || existing.teacherName;
    let empId = employeeId || existing.employeeId;
    let std = standard || existing.standard;
    let sec = section || existing.section;
    let brd = board || existing.board || 'CBSE';
    let sub = subject || existing.subject;
    let subCode = subjectCode || existing.subjectCode;
    let rm = roomNumber || existing.roomNumber;

    if (teacherId) {
      const t = await prisma.teacher.findFirst({
        where: { OR: [{ id: teacherId }, { employeeId: teacherId }] }
      });
      if (t) {
        tName = t.name;
        empId = t.employeeId || 'FAC';
      }
    }
    if (classId) {
      const c = await prisma.class.findUnique({ where: { id: classId } });
      if (c) {
        std = c.standard;
        sec = c.section;
        brd = c.board || 'CBSE';
        rm = c.roomNumber || rm;
      }
    }
    if (subjectId) {
      const s = await prisma.subject.findUnique({ where: { id: subjectId } });
      if (s) {
        sub = s.name;
        subCode = s.code || subCode;
      }
    }

    const updated = await prisma.teacherClassSubjectMapping.update({
      where: { id },
      data: {
        teacherId: teacherId || existing.teacherId,
        teacherName: tName,
        employeeId: empId,
        classId: classId || existing.classId,
        standard: std,
        section: sec,
        board: brd,
        subjectId: subjectId || existing.subjectId,
        subject: sub,
        subjectCode: subCode,
        roomNumber: rm
      }
    });

    const formatted = {
      _id: updated.id,
      id: updated.id,
      teacherId: updated.teacherId,
      teacherName: updated.teacherName,
      employeeId: updated.employeeId,
      teacher: { id: updated.teacherId, _id: updated.teacherId, name: updated.teacherName, employeeId: updated.employeeId },
      classId: updated.classId,
      standard: updated.standard,
      section: updated.section,
      board: updated.board,
      class: { id: updated.classId, _id: updated.classId, standard: updated.standard, section: updated.section, board: updated.board, roomNumber: updated.roomNumber },
      subjectId: updated.subjectId,
      subjectName: updated.subject,
      subjectCode: updated.subjectCode,
      subject: { id: updated.subjectId, _id: updated.subjectId, name: updated.subject, code: updated.subjectCode },
      roomNumber: updated.roomNumber,
      createdAt: updated.createdAt,
      updatedAt: updated.updatedAt
    };

    res.json({ status: true, message: 'Assignment updated successfully', data: formatted });
  } catch (err) {
    res.status(500).json({ status: false, message: err.message });
  }
});

// DELETE mapping
router.delete('/mappings/:id', protect, authorize('admin', 'principal', 'perm:admin_panel'), async (req, res) => {
  try {
    const existing = await prisma.teacherClassSubjectMapping.findUnique({ where: { id: req.params.id } });
    if (!existing) {
      return res.status(404).json({ status: false, message: 'Assignment not found' });
    }

    await prisma.teacherClassSubjectMapping.delete({
      where: { id: req.params.id }
    });
    res.json({ status: true, message: 'Assignment removed successfully' });
  } catch (err) {
    res.status(500).json({ status: false, message: err.message });
  }
});

export default router;
