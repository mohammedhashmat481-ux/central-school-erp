import express from 'express';
import axios from 'axios';
import { prisma } from '../db/prisma.js';
import { feesStore } from '../db/feesStore.js';
import { previousBalanceStore } from '../db/previousBalanceStore.js';
import { promotionStore } from '../db/promotionStore.js';
import { protect, hasRole } from '../middleware/authMiddleware.js';
import { aiSettingsStore } from '../db/aiSettingsStore.js';
import {
  paiseToRupeesNumber,
  getFinancialYearRange,
  getMonthRange
} from '../services/expenseService.js';
import {
  getGeminiModelChain,
  isProviderConfigured,
  redactSecrets
} from '../lib/ai/providers.js';

const router = express.Router();

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function getTodayStr() {
  return new Date().toISOString().split('T')[0];
}

function getTodayWeekday() {
  return WEEKDAYS[new Date().getDay()] || 'Monday';
}

function formatInr(val) {
  return `₹${Number(val || 0).toLocaleString('en-IN')}`;
}

// Helper to sanitize text for natural speech (remove markdown symbols, asterisks, hashes, etc.)
function cleanForSpeech(text) {
  if (!text) return '';
  return String(text)
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/#{1,6}\s?/g, '')
    .replace(/`{1,3}(.*?)`{1,3}/g, '$1')
    .replace(/[•\-]\s+/g, '')
    .replace(/₹\s?/g, 'rupees ')
    .replace(/&/g, ' and ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Strip PII (phone numbers, personal addresses) before sending prompts to external LLMs
function stripPii(text) {
  if (!text) return '';
  return String(text)
    .replace(/(?:\+?\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/g, '[contact omitted]')
    .replace(/\b\d{10}\b/g, '[contact omitted]')
    .replace(/\b\d+[\w\s,]+(?:Street|St|Road|Rd|Avenue|Ave|Nagar|Layout|Colony|Lane|Block)\b/gi, '[location omitted]');
}

// Helper to segment text into complete sentences for low-latency streaming
function splitIntoSentences(text) {
  if (!text) return [];
  const matches = text.match(/[^.!?।]+[.!?।]+(\s+|$)|[^.!?।]+$/g);
  if (!matches) return [text];
  return matches.map(s => s.trim()).filter(Boolean);
}

// Extract class standard and optional section from natural language against real school classes
async function extractStandardAndSection(lowerText) {
  const classes = await prisma.class.findMany({
    select: { id: true, standard: true, section: true }
  }).catch(() => []);

  // Sort longest standard names first (e.g., "11th Science" before "11th")
  const knownStandards = Array.from(new Set(classes.map(c => c.standard).filter(Boolean)))
    .sort((a, b) => b.length - a.length);

  for (const std of knownStandards) {
    const stdLower = std.toLowerCase();
    const escaped = stdLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(?:^|\\b)${escaped}(?:\\s*[-\\s]*section\\s*([a-z0-9]+)|\\s+([a-e]))?(?:\\b|$)`, 'i');
    const match = lowerText.match(regex);
    if (match) {
      const sec = (match[1] || match[2] || '').toUpperCase() || null;
      return { standard: std, section: sec };
    }
  }

  // Fallback parser for numeric / named classes like "class 10 a", "12th commerce", "nursery", "lkg", "ukg"
  const namedMatch = lowerText.match(/\b(nursery|lkg|ukg)\b(?:\s*[- ]*\s*([a-e]))?/i);
  if (namedMatch) {
    return {
      standard: namedMatch[1].toLowerCase() === 'nursery' ? 'Nursery' : namedMatch[1].toUpperCase(),
      section: namedMatch[2] ? namedMatch[2].toUpperCase() : null
    };
  }

  const streamMatch = lowerText.match(/\b(11|12)(?:th)?\s*(science|commerce|arts)\b/i);
  if (streamMatch) {
    const stream = streamMatch[2].charAt(0).toUpperCase() + streamMatch[2].slice(1).toLowerCase();
    return { standard: `${streamMatch[1]}th ${stream}`, section: null };
  }

  const numMatch = lowerText.match(/(?:class|std|grade|कक्षा|ತರಗತಿ)\s*(\d{1,2})(?:st|nd|rd|th)?(?:\s*[- ]*\s*(?:sec(?:tion)?\s*)?([a-e]))?\b/i);
  if (numMatch) {
    const n = parseInt(numMatch[1], 10);
    const suffix = n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`;
    return {
      standard: suffix,
      section: numMatch[2] ? numMatch[2].toUpperCase() : null
    };
  }

  return { standard: null, section: null };
}

function getSchoolIdFromUser(user) {
  return user?.schoolId || user?.school_id || user?.school?.id || 'default_school';
}

function isFeeAuthorized(user) {
  if (!user) return false;
  const role = String(user.role || '').toLowerCase();
  const perms = Array.isArray(user.permissions) ? user.permissions : [];
  return (
    role.includes('admin') ||
    role === 'principal' ||
    role === 'management' ||
    role === 'accountant' ||
    Boolean(user.isAdmin) ||
    Boolean(user.grantAdminPrivilege) ||
    perms.includes('all') ||
    perms.includes('fees') ||
    perms.includes('admin_panel')
  );
}

// -----------------------------------------------------------------------------
// READ-ONLY SCHOOL-WIDE DATABASE TOOLS (ZERO HARDCODED DEMO FALLBACKS)
// -----------------------------------------------------------------------------

// 0. Daily Operations Report Tool (aligned cleanly with reportRoutes.js)
async function getDailyReportTool(user, params = {}) {
  const targetDate = params.date || getTodayStr();
  const dateObj = new Date(targetDate);
  const weekday = isNaN(dateObj.getTime()) ? getTodayWeekday() : WEEKDAYS[dateObj.getDay()];
  const cacheKey = `tool:daily_report:${targetDate}`;
  const cached = aiSettingsStore.getCachedTool(cacheKey);
  if (cached) return cached;

  try {
    const [
      schoolSettings,
      classes,
      activeStudents,
      studentAtt,
      teachers,
      teacherAtt,
      leaves,
      subs,
      timetableCount,
      completedSessionsCount,
      pickupCount
    ] = await Promise.all([
      prisma.schoolSettings.findFirst().catch(() => null),
      prisma.class.findMany({ orderBy: [{ standard: 'asc' }, { section: 'asc' }] }).catch(() => []),
      prisma.student.findMany({
        where: { leftSchoolStatus: false },
        select: { id: true, studentId: true, name: true, rollNumber: true, standard: true, section: true }
      }).catch(() => []),
      prisma.studentAttendance.findMany({ where: { date: targetDate } }).catch(() => []),
      prisma.teacher.findMany({ select: { id: true, name: true, employeeId: true, department: true, assignedClass: true, assignedSection: true } }).catch(() => []),
      prisma.teacherAttendance.findMany({ where: { date: targetDate } }).catch(() => []),
      prisma.leaveRequest.findMany({
        where: { status: 'Approved', startDate: { lte: targetDate }, endDate: { gte: targetDate } }
      }).catch(() => []),
      prisma.substituteAssignment.findMany({ where: { date: targetDate } }).catch(() => []),
      prisma.timetable.count({ where: { day: weekday } }).catch(() => 0),
      prisma.classSession.count({ where: { status: 'completed' } }).catch(() => 0),
      prisma.pickupAuthorization.count({ where: { status: 'PICKED_UP' } }).catch(() => 0)
    ]);

    const classById = new Map(classes.map(c => [c.id, c]));
    const totalEnrolled = activeStudents.length;
    const absentRecords = studentAtt.filter(a => a.status === 'Absent');
    const presentRecords = studentAtt.filter(a => a.status === 'Present' || a.status === 'Late');
    const lateCount = studentAtt.filter(a => a.status === 'Late').length;
    const markedCount = studentAtt.length;
    const studentDenom = markedCount > 0 ? markedCount : totalEnrolled;
    const studentTurnout = studentDenom > 0
      ? parseFloat(((presentRecords.length / studentDenom) * 100).toFixed(1))
      : 0;

    const absenteesList = absentRecords.map(a => {
      const cls = classById.get(a.classId);
      return {
        name: a.studentName || 'Student',
        rollNumber: a.rollNumber || '-',
        standard: cls?.standard || '',
        section: cls?.section || '',
        reason: a.remarks || 'Uninformed'
      };
    });

    const totalFaculty = teachers.length;
    const leaveNames = leaves.map(l => l.applicantName).filter(Boolean);
    const absentAttNames = teacherAtt.filter(a => a.status === 'Absent').map(a => a.teacherName).filter(Boolean);
    const absentFacultyNames = Array.from(new Set([...absentAttNames, ...leaveNames]));
    const presentAttNames = teacherAtt.filter(a => a.status === 'Present').map(a => a.teacherName).filter(Boolean);
    const facultyPresent = presentAttNames.length > 0
      ? presentAttNames.length
      : Math.max(0, totalFaculty - absentFacultyNames.length);
    const facultyTurnout = totalFaculty > 0
      ? parseFloat(((facultyPresent / totalFaculty) * 100).toFixed(1))
      : 0;
    const subDescriptions = subs.map(s => `${s.substituteTeacher} covering ${s.absentTeacher} (${s.standard}-${s.section} P${s.period})`);

    let totalFee = 0;
    let receiptsCount = 0;
    const modes = { upi: 0, cash: 0, card: 0, online: 0 };
    try {
      const receipts = (feesStore?.data?.receipts || []).filter(
        r => r.status !== 'Cancelled' && r.paymentDate && r.paymentDate.startsWith(targetDate)
      );
      receiptsCount = receipts.length;
      for (const r of receipts) {
        const amt = Number(r.paidAmount || r.amount || 0);
        totalFee += amt;
        const m = String(r.primaryMode || r.mode || '').toLowerCase();
        if (m.includes('upi')) modes.upi += amt;
        else if (m.includes('cash')) modes.cash += amt;
        else if (m.includes('card')) modes.card += amt;
        else if (m.includes('bank') || m.includes('online') || m.includes('neft') || m.includes('cheque')) modes.online += amt;
      }
    } catch (_) {}

    const result = {
      type: 'daily_report',
      schoolName: schoolSettings?.schoolName || 'Qelvora School',
      date: targetDate,
      weekday,
      studentAttendance: {
        totalEnrolled,
        markedCount,
        present: presentRecords.length,
        absent: absentRecords.length,
        late: lateCount,
        turnoutPercentage: studentTurnout
      },
      facultyAttendance: {
        totalFaculty,
        present: facultyPresent,
        absent: absentFacultyNames.length,
        absentNames: absentFacultyNames,
        substitutesCount: subs.length,
        substituteArranged: subDescriptions.join('; ') || (subs.length > 0 ? `${subs.length} assigned` : 'None assigned'),
        turnoutPercentage: facultyTurnout
      },
      finance: {
        totalCollectedToday: totalFee,
        receiptsCount,
        modes
      },
      academicOperations: {
        activeClasses: classes.length,
        periodsScheduled: timetableCount,
        periodsConducted: completedSessionsCount,
        safeDepartures: pickupCount
      },
      topAbsentees: absenteesList.slice(0, 15)
    };

    aiSettingsStore.setCachedTool(cacheKey, result);
    return result;
  } catch (err) {
    console.error('getDailyReportTool error:', err);
    return {
      type: 'daily_report',
      error: 'Unable to load daily school report from database',
      date: targetDate,
      weekday
    };
  }
}

// 1. Whole-School 360° Executive Overview Tool (Covers ALL ERP modules)
async function getWholeSchoolOverviewTool(user) {
  const targetDate = getTodayStr();
  const weekday = getTodayWeekday();
  const schoolId = getSchoolIdFromUser(user);
  const cacheKey = `tool:whole_school_overview:${schoolId}:${targetDate}`;
  const cached = aiSettingsStore.getCachedTool(cacheKey);
  if (cached) return cached;

  const now = new Date();
  const monthRange = getMonthRange(now.getFullYear(), now.getMonth() + 1);
  const fyRange = getFinancialYearRange(now);

  const [
    schoolSettings,
    classes,
    students,
    teachers,
    nonTeachingStaff,
    studentAttToday,
    teacherAttToday,
    leavesAll,
    substitutesToday,
    timetableTodayCount,
    timetableTotalCount,
    subjectsCount,
    examNames,
    upcomingSchedules,
    onlineExams,
    homeworkCount,
    dailyWorkTodayCount,
    parentNoticesCount,
    notificationsCount,
    activePickupsCount,
    pickedUpTodayCount,
    papersCount,
    summariesCount,
    resourcesCount,
    expenseMonthAgg,
    expenseFyAgg,
    expenseCatGroups,
    feesSummary,
    prevBalanceSummary
  ] = await Promise.all([
    prisma.schoolSettings.findFirst().catch(() => null),
    prisma.class.findMany({ orderBy: [{ standard: 'asc' }, { section: 'asc' }] }).catch(() => []),
    prisma.student.findMany({
      select: {
        id: true, standard: true, section: true, gender: true, satsNumber: true,
        leftSchoolStatus: true, transportRequired: true, hostelRequired: true, academicYear: true
      }
    }).catch(() => []),
    prisma.teacher.findMany({
      select: { id: true, name: true, department: true, assignedClass: true, assignedSection: true, primary_subject: true }
    }).catch(() => []),
    prisma.nonTeachingStaff.findMany({ select: { id: true, name: true, role: true } }).catch(() => []),
    prisma.studentAttendance.findMany({ where: { date: targetDate }, select: { status: true, studentName: true } }).catch(() => []),
    prisma.teacherAttendance.findMany({ where: { date: targetDate }, select: { teacherName: true, status: true } }).catch(() => []),
    prisma.leaveRequest.findMany({ orderBy: { createdAt: 'desc' }, take: 100 }).catch(() => []),
    prisma.substituteAssignment.findMany({ where: { date: targetDate } }).catch(() => []),
    prisma.timetable.count({ where: { day: weekday } }).catch(() => 0),
    prisma.timetable.count().catch(() => 0),
    prisma.subject.count().catch(() => 0),
    prisma.examName.findMany({ include: { examType: true }, orderBy: { createdAt: 'desc' }, take: 20 }).catch(() => []),
    prisma.examSchedule.findMany({ where: { examDate: { gte: targetDate } }, orderBy: { examDate: 'asc' }, take: 20 }).catch(() => []),
    prisma.onlineExam.findMany({ orderBy: { startDateTime: 'desc' }, take: 20 }).catch(() => []),
    prisma.homework.count().catch(() => 0),
    prisma.teacherDailyWork.count({ where: { date: targetDate } }).catch(() => 0),
    prisma.parentNotice.count().catch(() => 0),
    prisma.notification.count().catch(() => 0),
    prisma.pickupAuthorization.count({ where: { status: 'Active' } }).catch(() => 0),
    prisma.pickupAuthorization.count({ where: { status: 'PICKED_UP' } }).catch(() => 0),
    prisma.paper.count().catch(() => 0),
    prisma.topicSummary.count().catch(() => 0),
    prisma.questionPaperResource.count().catch(() => 0),
    prisma.expense.aggregate({ where: { schoolId, isDeleted: false, date: { gte: monthRange.start, lte: monthRange.end } }, _sum: { amountPaise: true }, _count: { id: true } }).catch(() => null),
    prisma.expense.aggregate({ where: { schoolId, isDeleted: false, date: { gte: fyRange.start, lte: fyRange.end } }, _sum: { amountPaise: true }, _count: { id: true } }).catch(() => null),
    prisma.expense.groupBy({ by: ['category'], where: { schoolId, isDeleted: false, date: { gte: fyRange.start, lte: fyRange.end } }, _sum: { amountPaise: true }, _count: { id: true }, orderBy: { _sum: { amountPaise: 'desc' } }, take: 5 }).catch(() => []),
    isFeeAuthorized(user) ? feesStore.getDashboardSummary().catch(() => null) : Promise.resolve(null),
    isFeeAuthorized(user) ? previousBalanceStore.getSummary('all').catch(() => null) : Promise.resolve(null)
  ]);

  const activeStudents = students.filter(s => !s.leftSchoolStatus);
  const transferredStudents = students.filter(s => s.leftSchoolStatus);
  const boys = activeStudents.filter(s => String(s.gender || '').toLowerCase().startsWith('m')).length;
  const girls = activeStudents.filter(s => String(s.gender || '').toLowerCase().startsWith('f')).length;
  const satsRegistered = activeStudents.filter(s => s.satsNumber && String(s.satsNumber).trim()).length;
  const transportUsers = activeStudents.filter(s => s.transportRequired).length;
  const hostelUsers = activeStudents.filter(s => s.hostelRequired).length;

  // Compute class-wise strength from live Student table (and merge empty classes from Class table)
  const classCounts = new Map();
  for (const c of classes) {
    const key = `${c.standard}|||${c.section}`;
    classCounts.set(key, {
      standard: c.standard,
      section: c.section,
      board: c.board,
      classTeacher: c.classTeacherName || 'Unassigned',
      roomNumber: c.roomNumber || '-',
      students: 0
    });
  }
  for (const s of activeStudents) {
    const key = `${s.standard || 'Unassigned'}|||${s.section || 'A'}`;
    if (!classCounts.has(key)) {
      classCounts.set(key, {
        standard: s.standard || 'Unassigned',
        section: s.section || 'A',
        board: schoolSettings?.board || 'CBSE',
        classTeacher: 'Unassigned',
        roomNumber: '-',
        students: 0
      });
    }
    classCounts.get(key).students += 1;
  }

  // Group by standard summary too
  const standardTotals = new Map();
  for (const entry of classCounts.values()) {
    standardTotals.set(entry.standard, (standardTotals.get(entry.standard) || 0) + entry.students);
  }

  const departmentCounts = {};
  for (const t of teachers) {
    const dept = t.department || 'General';
    departmentCounts[dept] = (departmentCounts[dept] || 0) + 1;
  }

  const stuPresent = studentAttToday.filter(a => a.status === 'Present' || a.status === 'Late').length;
  const stuAbsent = studentAttToday.filter(a => a.status === 'Absent').length;
  const stuLate = studentAttToday.filter(a => a.status === 'Late').length;

  const approvedLeavesToday = leavesAll.filter(l => l.status === 'Approved' && l.startDate <= targetDate && l.endDate >= targetDate);
  const pendingLeaves = leavesAll.filter(l => l.status === 'Pending');
  const absentTeacherNames = Array.from(new Set([
    ...teacherAttToday.filter(a => a.status === 'Absent').map(a => a.teacherName),
    ...approvedLeavesToday.map(l => l.applicantName)
  ].filter(Boolean)));

  const alumniCount = Array.isArray(promotionStore?.data?.alumniRecords) ? promotionStore.data.alumniRecords.length : 0;
  const promotionBatches = Array.isArray(promotionStore?.data?.auditLogs) ? promotionStore.data.auditLogs.length : 0;

  const result = {
    type: 'school_overview',
    date: targetDate,
    weekday,
    institution: {
      schoolName: schoolSettings?.schoolName || 'Qelvora School',
      board: schoolSettings?.board || 'CBSE',
      boardsList: schoolSettings?.boardsList || ['CBSE', 'STATE', 'ICSE'],
      academicYear: schoolSettings?.academicYear || '2026-2027',
      schoolType: schoolSettings?.schoolType || 'Co-Educational'
    },
    students: {
      activeTotal: activeStudents.length,
      transferredOrLeft: transferredStudents.length,
      boys,
      girls,
      satsRegistered,
      transportUsers,
      hostelUsers,
      totalClassesConfigured: classCounts.size,
      standardBreakdown: Array.from(standardTotals.entries()).map(([standard, count]) => ({ standard, count })),
      classSectionBreakdown: Array.from(classCounts.values()).filter(c => c.students > 0 || classes.length <= 25).slice(0, 30)
    },
    staff: {
      totalTeachers: teachers.length,
      nonTeachingCount: nonTeachingStaff.length,
      totalEmployees: teachers.length + nonTeachingStaff.length,
      departments: departmentCounts,
      classTeachersAssigned: teachers.filter(t => t.assignedClass).length
    },
    attendanceToday: {
      studentMarked: studentAttToday.length,
      studentPresent: stuPresent,
      studentAbsent: stuAbsent,
      studentLate: stuLate,
      studentTurnoutPct: studentAttToday.length > 0 ? Number(((stuPresent / studentAttToday.length) * 100).toFixed(1)) : 0,
      teacherMarked: teacherAttToday.length,
      teachersAbsentOrLeaveCount: absentTeacherNames.length,
      absentTeacherNames,
      substitutesAssignedToday: substitutesToday.length
    },
    fees: feesSummary ? {
      academicYear: feesSummary.academicYear,
      collectedToday: feesSummary.collectedToday,
      collectedThisMonth: feesSummary.collectedThisMonth,
      totalCollected: feesSummary.totalCollected,
      totalDemand: feesSummary.totalDemand,
      totalPending: feesSummary.totalPending,
      studentsWithDues: feesSummary.studentsWithDues,
      collectionRatePct: feesSummary.collectionRate,
      previousYearOutstanding: prevBalanceSummary?.totalOutstanding || 0,
      previousYearPendingStudents: (prevBalanceSummary?.countPending || 0) + (prevBalanceSummary?.countPartial || 0)
    } : null,
    expenses: {
      thisMonthAmount: paiseToRupeesNumber(expenseMonthAgg?._sum?.amountPaise || 0n),
      thisMonthCount: expenseMonthAgg?._count?.id || 0,
      fyLabel: fyRange.label,
      fyAmount: paiseToRupeesNumber(expenseFyAgg?._sum?.amountPaise || 0n),
      fyCount: expenseFyAgg?._count?.id || 0,
      topCategories: expenseCatGroups.map(g => ({
        category: g.category,
        amount: paiseToRupeesNumber(g._sum?.amountPaise || 0n),
        count: g._count?.id || 0
      }))
    },
    academicsAndExams: {
      subjectsCount,
      timetablePeriodsToday: timetableTodayCount,
      timetableTotalPeriods: timetableTotalCount,
      offlineExamsCount: examNames.length,
      publishedExamsCount: examNames.filter(e => e.isPublished).length,
      upcomingScheduledPapers: upcomingSchedules.length,
      onlineExamsCount: onlineExams.length,
      onlineExamsLiveOrPublished: onlineExams.filter(e => ['LIVE', 'PUBLISHED', 'ACTIVE'].includes(e.status)).length,
      homeworkTotal: homeworkCount,
      teacherDailyWorkToday: dailyWorkTodayCount,
      aiPapersGenerated: papersCount,
      aiSummariesGenerated: summariesCount,
      knowledgeLibraryDocs: resourcesCount
    },
    administrationAndSafety: {
      pendingLeaveRequests: pendingLeaves.length,
      approvedLeavesToday: approvedLeavesToday.length,
      parentNoticesCount,
      broadcastNotificationsCount: notificationsCount,
      activePickupPasses: activePickupsCount,
      completedPickups: pickedUpTodayCount,
      promotionBatches,
      alumniCount
    }
  };

  aiSettingsStore.setCachedTool(cacheKey, result);
  return result;
}

// 2. Classes & Students Roster Tool
async function getClassesAndStudentsTool(user, params = {}) {
  const { standard, section, search } = params;
  const cacheKey = `tool:classes_students:${standard || 'all'}:${section || 'all'}:${search || ''}`;
  const cached = aiSettingsStore.getCachedTool(cacheKey);
  if (cached) return cached;

  const studentWhere = { leftSchoolStatus: false };
  if (standard) studentWhere.standard = standard;
  if (section) studentWhere.section = section;
  if (search) {
    studentWhere.OR = [
      { name: { contains: search, mode: 'insensitive' } },
      { studentId: { contains: search, mode: 'insensitive' } },
      { rollNumber: { contains: search, mode: 'insensitive' } },
      { satsNumber: { contains: search, mode: 'insensitive' } }
    ];
  }

  const [classes, students, allActiveCount, schoolSettings] = await Promise.all([
    prisma.class.findMany({ orderBy: [{ standard: 'asc' }, { section: 'asc' }] }).catch(() => []),
    prisma.student.findMany({
      where: studentWhere,
      select: {
        id: true, studentId: true, name: true, gender: true, standard: true, section: true,
        rollNumber: true, satsNumber: true, transportRequired: true, hostelRequired: true,
        studentStatus: true, academicYear: true
      },
      orderBy: [{ standard: 'asc' }, { section: 'asc' }, { rollNumber: 'asc' }, { name: 'asc' }]
    }).catch(() => []),
    prisma.student.count({ where: { leftSchoolStatus: false } }).catch(() => 0),
    prisma.schoolSettings.findFirst().catch(() => null)
  ]);

  const classMap = new Map();
  if (!standard && !section && !search) {
    for (const c of classes) {
      classMap.set(`${c.standard}|||${c.section}`, {
        standard: c.standard,
        section: c.section,
        board: c.board,
        classTeacher: c.classTeacherName || 'Unassigned',
        roomNumber: c.roomNumber || '-',
        count: 0
      });
    }
  }
  for (const s of students) {
    const key = `${s.standard}|||${s.section}`;
    if (!classMap.has(key)) {
      const matchedCls = classes.find(c => c.standard === s.standard && c.section === s.section);
      classMap.set(key, {
        standard: s.standard,
        section: s.section,
        board: matchedCls?.board || schoolSettings?.board || 'CBSE',
        classTeacher: matchedCls?.classTeacherName || 'Unassigned',
        roomNumber: matchedCls?.roomNumber || '-',
        count: 0
      });
    }
    classMap.get(key).count += 1;
  }

  const result = {
    type: 'classes_students',
    filterStandard: standard || 'All Classes',
    filterSection: section || 'All Sections',
    totalSchoolActiveStudents: allActiveCount,
    matchedCount: students.length,
    boys: students.filter(s => String(s.gender || '').toLowerCase().startsWith('m')).length,
    girls: students.filter(s => String(s.gender || '').toLowerCase().startsWith('f')).length,
    satsRegistered: students.filter(s => s.satsNumber && String(s.satsNumber).trim()).length,
    transportUsers: students.filter(s => s.transportRequired).length,
    hostelUsers: students.filter(s => s.hostelRequired).length,
    classesSummary: Array.from(classMap.values()),
    studentsSample: students.slice(0, 25).map(s => ({
      name: s.name,
      admissionNo: s.studentId,
      standard: s.standard,
      section: s.section,
      rollNumber: s.rollNumber || '-',
      gender: s.gender || '-'
    }))
  };

  aiSettingsStore.setCachedTool(cacheKey, result);
  return result;
}

// 3. Teacher & Staff Attendance / Roster Tool (NO hardcoded fake names)
async function getTeacherAttendanceTool(user, params = {}) {
  const targetDate = params.date || getTodayStr();
  const cacheKey = `tool:teacher_attendance:${targetDate}`;
  const cached = aiSettingsStore.getCachedTool(cacheKey);
  if (cached) return cached;

  try {
    const [teachers, nonTeachingStaff, attendance, leaves, substitutes] = await Promise.all([
      prisma.teacher.findMany({
        select: { id: true, name: true, employeeId: true, department: true, designation: true, assignedClass: true, assignedSection: true, primary_subject: true },
        orderBy: { name: 'asc' }
      }),
      prisma.nonTeachingStaff.findMany({ select: { id: true, name: true, employeeId: true, role: true } }).catch(() => []),
      prisma.teacherAttendance.findMany({ where: { date: targetDate } }),
      prisma.leaveRequest.findMany({
        where: { status: 'Approved', startDate: { lte: targetDate }, endDate: { gte: targetDate } }
      }),
      prisma.substituteAssignment.findMany({ where: { date: targetDate } })
    ]);

    const total = teachers.length;
    const leaveNames = leaves.map(l => l.applicantName).filter(Boolean);
    const absentRecords = attendance.filter(a => a.status === 'Absent').map(a => a.teacherName).filter(Boolean);
    const presentRecords = attendance.filter(a => a.status === 'Present').map(a => a.teacherName).filter(Boolean);
    const absentNames = Array.from(new Set([...absentRecords, ...leaveNames]));

    const presentCount = presentRecords.length > 0
      ? presentRecords.length
      : Math.max(0, total - absentNames.length);

    const subList = substitutes.map(s => `${s.substituteTeacher} covering for ${s.absentTeacher} (Class ${s.standard}-${s.section}, Period ${s.period})`);

    const result = {
      type: 'teacher_attendance',
      date: targetDate,
      totalTeachers: total,
      nonTeachingCount: nonTeachingStaff.length,
      markedCount: attendance.length,
      presentTeachers: presentCount,
      absentTeachers: absentNames.length,
      leaveTeachers: leaveNames.length,
      absentNames,
      substitutes: subList,
      teachersDirectory: teachers.slice(0, 30).map(t => ({
        name: t.name,
        employeeId: t.employeeId,
        department: t.department || 'Academics',
        subject: t.primary_subject || '-',
        classTeacherOf: t.assignedClass ? `${t.assignedClass}-${t.assignedSection || 'A'}` : '-'
      }))
    };
    aiSettingsStore.setCachedTool(cacheKey, result);
    return result;
  } catch (err) {
    console.error('getTeacherAttendanceTool error:', err);
    return {
      type: 'teacher_attendance',
      date: targetDate,
      totalTeachers: 0,
      nonTeachingCount: 0,
      markedCount: 0,
      presentTeachers: 0,
      absentTeachers: 0,
      leaveTeachers: 0,
      absentNames: [],
      substitutes: [],
      teachersDirectory: [],
      error: 'Unable to fetch faculty records'
    };
  }
}

// 4. Absent Students & Student Attendance Tool (FIXED: resolves classId from Class table)
async function getAbsentStudentsTool(user, params = {}) {
  const targetDate = params.date || getTodayStr();
  const standard = params.standard || null;
  const section = params.section || null;
  const cacheKey = `tool:absent_students:${standard || 'all'}:${section || 'all'}:${targetDate}`;
  const cached = aiSettingsStore.getCachedTool(cacheKey);
  if (cached) return cached;

  try {
    const classWhere = {};
    if (standard) classWhere.standard = String(standard);
    if (section) classWhere.section = String(section);

    const [matchingClasses, allClasses, enrolledCount] = await Promise.all([
      prisma.class.findMany({ where: classWhere }).catch(() => []),
      prisma.class.findMany().catch(() => []),
      prisma.student.count({
        where: {
          leftSchoolStatus: false,
          ...(standard ? { standard: String(standard) } : {}),
          ...(section ? { section: String(section) } : {})
        }
      }).catch(() => 0)
    ]);

    const classById = new Map(allClasses.map(c => [c.id, c]));
    const classIds = matchingClasses.map(c => c.id);

    // If user asked for a specific class that doesn't exist in Class table
    const attWhere = { date: targetDate };
    if (standard || section) {
      attWhere.classId = { in: classIds.length > 0 ? classIds : ['__NONE__'] };
    }

    const allAttToday = await prisma.studentAttendance.findMany({
      where: attWhere,
      select: { classId: true, studentName: true, rollNumber: true, status: true, remarks: true, markedTime: true }
    });

    const absentees = allAttToday.filter(a => a.status === 'Absent').map(a => {
      const cls = classById.get(a.classId);
      return {
        name: a.studentName,
        rollNumber: a.rollNumber || '-',
        standard: cls?.standard || standard || '-',
        section: cls?.section || section || '-',
        reason: a.remarks || 'Uninformed'
      };
    });

    const presentCount = allAttToday.filter(a => a.status === 'Present').length;
    const lateCount = allAttToday.filter(a => a.status === 'Late').length;

    const result = {
      type: 'student_attendance',
      date: targetDate,
      scope: standard ? `${standard}${section ? `-${section}` : ''}` : 'Whole School',
      enrolledStudents: enrolledCount,
      markedCount: allAttToday.length,
      presentCount,
      lateCount,
      count: absentees.length,
      absentees: absentees.slice(0, 30)
    };
    aiSettingsStore.setCachedTool(cacheKey, result);
    return result;
  } catch (err) {
    console.error('getAbsentStudentsTool error:', err);
    return {
      type: 'student_attendance',
      date: targetDate,
      scope: standard ? `${standard}${section ? `-${section}` : ''}` : 'Whole School',
      enrolledStudents: 0,
      markedCount: 0,
      presentCount: 0,
      lateCount: 0,
      count: 0,
      absentees: []
    };
  }
}

// 5. Fees & Pending Dues Tool (FIXED: uses feesStore.getEnrichedStudents + getDashboardSummary + previousBalanceStore)
async function getFeeDefaultersTool(user) {
  if (!isFeeAuthorized(user)) {
    return {
      restricted: true,
      message: 'Access restricted. Fee collections and defaulter records can only be accessed by Administrators, Principals, or Accountants.'
    };
  }

  const cacheKey = 'tool:fee_defaulters_full';
  const cached = aiSettingsStore.getCachedTool(cacheKey);
  if (cached) return cached;

  try {
    const [summary, enrichedStudents, prevSummary, prevRecords] = await Promise.all([
      feesStore.getDashboardSummary(),
      feesStore.getEnrichedStudents(),
      previousBalanceStore.getSummary('all').catch(() => null),
      previousBalanceStore.getAll({ academicYear: 'all' }).catch(() => [])
    ]);

    const defaulters = enrichedStudents
      .filter(s => Number(s.totalDue || 0) > 0 && !s.leftSchoolStatus)
      .sort((a, b) => Number(b.totalDue || 0) - Number(a.totalDue || 0))
      .map(s => ({
        name: s.name,
        admissionNo: s.studentId,
        standard: s.standard,
        section: s.section,
        annualPayable: Number(s.annualPayable || 0),
        totalPaid: Number(s.totalPaid || 0),
        pendingAmount: Number(s.totalDue || 0),
        status: s.status
      }));

    const prevPendingList = (prevRecords || []).filter(r => Number(r.outstanding || 0) > 0);

    const result = {
      type: 'fees_ledger',
      academicYear: summary.academicYear,
      collectedToday: summary.collectedToday,
      collectedThisMonth: summary.collectedThisMonth,
      totalCollected: summary.totalCollected,
      totalDemand: summary.totalDemand,
      totalOverdueAmount: summary.totalPending,
      collectionRatePct: summary.collectionRate,
      totalDefaulters: defaulters.length,
      totalStudentsCount: summary.totalStudentsCount,
      defaulters: defaulters.slice(0, 20),
      classBreakdown: (summary.classBreakdown || []).slice(0, 15),
      previousBalance: {
        totalOpening: prevSummary?.totalOpening || 0,
        totalCollected: prevSummary?.totalCollected || 0,
        totalOutstanding: prevSummary?.totalOutstanding || 0,
        pendingStudentsCount: prevPendingList.length,
        topPending: prevPendingList.slice(0, 10).map(r => ({
          name: r.studentName,
          standard: r.standard,
          section: r.section,
          outstanding: Number(r.outstanding || 0)
        }))
      }
    };
    aiSettingsStore.setCachedTool(cacheKey, result);
    return result;
  } catch (err) {
    console.error('getFeeDefaultersTool error:', err);
    return {
      type: 'fees_ledger',
      error: 'Unable to load fee ledger',
      totalDefaulters: 0,
      totalOverdueAmount: 0,
      defaulters: []
    };
  }
}

// 6. Expenses & Spending Summary Tool (Real PostgreSQL Expense records)
async function getExpensesSummaryTool(user) {
  if (!isFeeAuthorized(user)) {
    return {
      restricted: true,
      message: 'Access restricted. Expense records can only be accessed by Administrators, Principals, or Accountants.'
    };
  }

  const schoolId = getSchoolIdFromUser(user);
  const cacheKey = `tool:expenses_summary:${schoolId}`;
  const cached = aiSettingsStore.getCachedTool(cacheKey);
  if (cached) return cached;

  const now = new Date();
  const todayStr = getTodayStr();
  const month = getMonthRange(now.getFullYear(), now.getMonth() + 1);
  const fy = getFinancialYearRange(now);
  const baseWhere = { schoolId, isDeleted: false };

  const [todayAgg, monthAgg, fyAgg, categoryGroups, paymentGroups, recentRows] = await Promise.all([
    prisma.expense.aggregate({ where: { ...baseWhere, dateString: todayStr }, _sum: { amountPaise: true }, _count: { id: true } }).catch(() => null),
    prisma.expense.aggregate({ where: { ...baseWhere, date: { gte: month.start, lte: month.end } }, _sum: { amountPaise: true }, _count: { id: true } }).catch(() => null),
    prisma.expense.aggregate({ where: { ...baseWhere, date: { gte: fy.start, lte: fy.end } }, _sum: { amountPaise: true }, _count: { id: true } }).catch(() => null),
    prisma.expense.groupBy({
      by: ['category'],
      where: { ...baseWhere, date: { gte: fy.start, lte: fy.end } },
      _sum: { amountPaise: true },
      _count: { id: true },
      orderBy: { _sum: { amountPaise: 'desc' } }
    }).catch(() => []),
    prisma.expense.groupBy({
      by: ['paymentMethod'],
      where: { ...baseWhere, date: { gte: fy.start, lte: fy.end } },
      _sum: { amountPaise: true },
      _count: { id: true }
    }).catch(() => []),
    prisma.expense.findMany({
      where: baseWhere,
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      take: 12,
      select: { expenseNumber: true, dateString: true, category: true, paidTo: true, paymentMethod: true, amountPaise: true, description: true }
    }).catch(() => [])
  ]);

  const result = {
    type: 'expenses_summary',
    fyLabel: fy.label,
    today: { amount: paiseToRupeesNumber(todayAgg?._sum?.amountPaise || 0n), count: todayAgg?._count?.id || 0 },
    thisMonth: { amount: paiseToRupeesNumber(monthAgg?._sum?.amountPaise || 0n), count: monthAgg?._count?.id || 0 },
    financialYear: { amount: paiseToRupeesNumber(fyAgg?._sum?.amountPaise || 0n), count: fyAgg?._count?.id || 0 },
    byCategory: categoryGroups.map(g => ({
      category: g.category,
      amount: paiseToRupeesNumber(g._sum?.amountPaise || 0n),
      count: g._count?.id || 0
    })),
    byPaymentMethod: paymentGroups.map(g => ({
      method: g.paymentMethod,
      amount: paiseToRupeesNumber(g._sum?.amountPaise || 0n),
      count: g._count?.id || 0
    })),
    recentExpenses: recentRows.map(r => ({
      expenseNumber: r.expenseNumber,
      date: r.dateString,
      category: r.category,
      paidTo: r.paidTo,
      paymentMethod: r.paymentMethod,
      amount: paiseToRupeesNumber(r.amountPaise || 0n)
    }))
  };

  aiSettingsStore.setCachedTool(cacheKey, result);
  return result;
}

// 7. Timetable Tool (FIXED: reads individual Timetable rows from PostgreSQL)
async function getTimetableTool(user, params = {}) {
  const dayRaw = params.day || getTodayWeekday();
  const dayNormalized = dayRaw.charAt(0).toUpperCase() + dayRaw.slice(1).toLowerCase();
  const standard = params.standard || null;
  const section = params.section || null;
  const cacheKey = `tool:timetable:${standard || 'all'}:${section || 'all'}:${dayNormalized}`;
  const cached = aiSettingsStore.getCachedTool(cacheKey);
  if (cached) return cached;

  try {
    const where = {};
    if (standard) where.standard = String(standard);
    if (section) where.section = String(section);
    if (dayNormalized !== 'All') {
      where.day = { equals: dayNormalized, mode: 'insensitive' };
    }

    let entries = await prisma.timetable.findMany({
      where,
      orderBy: [{ standard: 'asc' }, { section: 'asc' }, { period: 'asc' }]
    });

    // If Sunday or no periods on today's exact weekday, check all weekdays so user gets real school schedule summary
    let fallbackNote = '';
    if (entries.length === 0 && dayNormalized !== 'All') {
      const anyWhere = {};
      if (standard) anyWhere.standard = String(standard);
      if (section) anyWhere.section = String(section);
      entries = await prisma.timetable.findMany({
        where: anyWhere,
        orderBy: [{ day: 'asc' }, { standard: 'asc' }, { section: 'asc' }, { period: 'asc' }]
      });
      if (entries.length > 0) {
        fallbackNote = `No periods scheduled specifically for ${dayNormalized}; showing active weekly timetable summary.`;
      }
    }

    // Group by class-section for clear school-wide summary
    const groupedByClass = new Map();
    for (const e of entries) {
      const key = `${e.standard} ${e.section}`.trim();
      if (!groupedByClass.has(key)) groupedByClass.set(key, []);
      groupedByClass.get(key).push({
        day: e.day,
        period: e.period,
        subject: e.subject,
        teacher: e.teacher,
        timeSlot: e.timeSlot || (e.startTime && e.endTime ? `${e.startTime} - ${e.endTime}` : `Period ${e.period}`),
        room: e.room || '-'
      });
    }

    const result = {
      type: 'timetable',
      day: dayNormalized,
      scope: standard ? `${standard}${section ? `-${section}` : ''}` : 'All Classes',
      totalPeriodsFound: entries.length,
      classesScheduledCount: groupedByClass.size,
      note: fallbackNote,
      classesSummary: Array.from(groupedByClass.entries()).map(([className, periods]) => ({
        className,
        periodCount: periods.length,
        periods: periods.slice(0, 10)
      })).slice(0, 12),
      schedule: entries.slice(0, 20).map(e => ({
        standard: e.standard,
        section: e.section,
        day: e.day,
        period: e.period,
        subject: e.subject,
        teacher: e.teacher,
        timeSlot: e.timeSlot || (e.startTime && e.endTime ? `${e.startTime} - ${e.endTime}` : `Period ${e.period}`),
        room: e.room || '-'
      }))
    };

    aiSettingsStore.setCachedTool(cacheKey, result);
    return result;
  } catch (err) {
    console.error('getTimetableTool error:', err);
    return {
      type: 'timetable',
      day: dayNormalized,
      scope: standard ? `${standard}${section ? `-${section}` : ''}` : 'All Classes',
      totalPeriodsFound: 0,
      classesScheduledCount: 0,
      classesSummary: [],
      schedule: []
    };
  }
}

// 8. Examinations & Results Tool (Real offline ExamName/ExamSchedule/ExamMarks + OnlineExam)
async function getExamScheduleTool(user, params = {}) {
  const standard = params.standard || null;
  const cacheKey = `tool:exam_schedule:${standard || 'all'}`;
  const cached = aiSettingsStore.getCachedTool(cacheKey);
  if (cached) return cached;

  const todayStr = getTodayStr();
  const [examNames, schedules, marksAgg, marksPassCount, marksTotalCount, onlineExams, onlineAttemptsCount] = await Promise.all([
    prisma.examName.findMany({ include: { examType: true }, orderBy: { createdAt: 'desc' }, take: 20 }).catch(() => []),
    prisma.examSchedule.findMany({
      where: standard ? { standard } : {},
      include: { examName: { select: { name: true, academicYear: true } } },
      orderBy: { examDate: 'asc' },
      take: 30
    }).catch(() => []),
    prisma.examMarks.aggregate({ _avg: { marksObtained: true, maxMarks: true }, _count: { id: true } }).catch(() => null),
    prisma.examMarks.count({ where: { isPassed: true } }).catch(() => 0),
    prisma.examMarks.count().catch(() => 0),
    prisma.onlineExam.findMany({
      where: standard ? { OR: [{ standard }, { standard: 'All' }] } : {},
      orderBy: { startDateTime: 'desc' },
      take: 20,
      include: { _count: { select: { attempts: true, questions: true } } }
    }).catch(() => []),
    prisma.onlineExamAttempt.count().catch(() => 0)
  ]);

  const result = {
    type: 'exams_results',
    today: todayStr,
    offlineExams: examNames.map(e => ({
      name: e.name,
      examType: e.examType?.name || '-',
      academicYear: e.academicYear,
      startDate: e.startDate || '-',
      endDate: e.endDate || '-',
      isPublished: e.isPublished
    })),
    upcomingSchedules: schedules.map(s => ({
      examName: s.examName?.name || 'Exam',
      standard: s.standard,
      section: s.section,
      subject: s.subjectName,
      examDate: s.examDate || '-',
      time: s.startTime && s.endTime ? `${s.startTime}-${s.endTime}` : '-',
      maxMarks: s.maxMarks
    })),
    offlineResultsSummary: {
      totalMarksEntries: marksTotalCount,
      passedEntries: marksPassCount,
      passRatePct: marksTotalCount > 0 ? Number(((marksPassCount / marksTotalCount) * 100).toFixed(1)) : 0
    },
    onlineExams: onlineExams.map(oe => ({
      title: oe.title,
      examCode: oe.examCode,
      standard: oe.standard,
      section: oe.section || 'All',
      subject: oe.subject,
      status: oe.status,
      workflowStage: oe.workflowStage,
      totalMarks: oe.totalMarks,
      durationMinutes: oe.durationMinutes,
      questionsCount: oe._count?.questions || 0,
      attemptsCount: oe._count?.attempts || 0,
      startDateTime: oe.startDateTime
    })),
    totalOnlineAttempts: onlineAttemptsCount
  };

  aiSettingsStore.setCachedTool(cacheKey, result);
  return result;
}

// 9. Leave Requests Tool
async function getLeavesSummaryTool() {
  const cacheKey = 'tool:leaves_summary';
  const cached = aiSettingsStore.getCachedTool(cacheKey);
  if (cached) return cached;

  const todayStr = getTodayStr();
  const leaves = await prisma.leaveRequest.findMany({ orderBy: { createdAt: 'desc' }, take: 50 }).catch(() => []);
  const pending = leaves.filter(l => l.status === 'Pending');
  const approvedActive = leaves.filter(l => l.status === 'Approved' && l.endDate >= todayStr);
  const rejected = leaves.filter(l => l.status === 'Rejected');

  const result = {
    type: 'leaves',
    today: todayStr,
    totalCount: leaves.length,
    pendingCount: pending.length,
    approvedActiveCount: approvedActive.length,
    rejectedCount: rejected.length,
    pendingList: pending.slice(0, 15).map(l => ({
      applicantName: l.applicantName,
      role: l.applicantRole,
      startDate: l.startDate,
      endDate: l.endDate,
      reason: l.reason
    })),
    approvedList: approvedActive.slice(0, 15).map(l => ({
      applicantName: l.applicantName,
      role: l.applicantRole,
      startDate: l.startDate,
      endDate: l.endDate,
      reason: l.reason
    }))
  };

  aiSettingsStore.setCachedTool(cacheKey, result);
  return result;
}

// 10. Homework & Teacher Daily Work Tool
async function getHomeworkAndWorkTool(params = {}) {
  const todayStr = getTodayStr();
  const standard = params.standard || null;
  const cacheKey = `tool:homework_work:${standard || 'all'}:${todayStr}`;
  const cached = aiSettingsStore.getCachedTool(cacheKey);
  if (cached) return cached;

  const [homeworks, submissionCount, dailyWorkRecent, dailyWorkTodayCount] = await Promise.all([
    prisma.homework.findMany({
      where: standard ? { standard } : {},
      orderBy: { createdAt: 'desc' },
      take: 20,
      include: { _count: { select: { submissions: true } } }
    }).catch(() => []),
    prisma.homeworkSubmission.count().catch(() => 0),
    prisma.teacherDailyWork.findMany({
      where: standard ? { standard } : {},
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      take: 20
    }).catch(() => []),
    prisma.teacherDailyWork.count({ where: { date: todayStr } }).catch(() => 0)
  ]);

  const result = {
    type: 'homework_work',
    today: todayStr,
    totalHomeworkCount: homeworks.length,
    totalSubmissionsCount: submissionCount,
    teacherDailyWorkTodayCount: dailyWorkTodayCount,
    recentHomework: homeworks.slice(0, 15).map(h => ({
      title: h.title,
      standard: h.standard,
      section: h.section,
      subject: h.subject,
      teacher: h.teacherName,
      dueDate: h.dueDate,
      submissions: h._count?.submissions || 0
    })),
    recentTeacherDailyWork: dailyWorkRecent.slice(0, 15).map(w => ({
      date: w.date,
      teacher: w.teacherName,
      standard: w.standard,
      section: w.section,
      subject: w.subject,
      topicTaught: w.topicTaught,
      status: w.status
    }))
  };

  aiSettingsStore.setCachedTool(cacheKey, result);
  return result;
}

// 11. Notices, Announcements, Safe Pickup & Transport/Hostel Tool
async function getNoticesAndPickupTool() {
  const cacheKey = 'tool:notices_pickup';
  const cached = aiSettingsStore.getCachedTool(cacheKey);
  if (cached) return cached;

  const [parentNotices, notifications, pickups, transportCount, hostelCount] = await Promise.all([
    prisma.parentNotice.findMany({ orderBy: { createdAt: 'desc' }, take: 15 }).catch(() => []),
    prisma.notification.findMany({ orderBy: { createdAt: 'desc' }, take: 15 }).catch(() => []),
    prisma.pickupAuthorization.findMany({
      orderBy: { createdAt: 'desc' },
      take: 20,
      include: { student: { select: { name: true, standard: true, section: true } } }
    }).catch(() => []),
    prisma.student.count({ where: { leftSchoolStatus: false, transportRequired: true } }).catch(() => 0),
    prisma.student.count({ where: { leftSchoolStatus: false, hostelRequired: true } }).catch(() => 0)
  ]);

  const result = {
    type: 'notices_pickup',
    parentNoticesCount: parentNotices.length,
    notificationsCount: notifications.length,
    recentParentNotices: parentNotices.slice(0, 10).map(n => ({
      title: n.title,
      category: n.category,
      priority: n.priority,
      target: n.targetType === 'CLASS' ? `${n.targetStandard} ${n.targetSection}`.trim() : n.targetType,
      date: n.createdAt
    })),
    recentBroadcasts: notifications.slice(0, 10).map(n => ({
      title: n.title,
      recipientRole: n.recipientRole,
      priority: n.priority,
      date: n.createdAt
    })),
    safePickup: {
      activePasses: pickups.filter(p => p.status === 'Active').length,
      pickedUpCount: pickups.filter(p => p.status === 'PICKED_UP').length,
      recentPickups: pickups.slice(0, 10).map(p => ({
        studentName: p.student?.name || 'Student',
        class: p.student ? `${p.student.standard}-${p.student.section}` : '-',
        authorizedPerson: p.authorizedPersonName,
        status: p.status
      }))
    },
    transportStudentsCount: transportCount,
    hostelStudentsCount: hostelCount
  };

  aiSettingsStore.setCachedTool(cacheKey, result);
  return result;
}

// -----------------------------------------------------------------------------
// DETERMINISTIC MULTILINGUAL FORMATTERS (COMPLETE SCHOOL DATA, ZERO FAKE DATA)
// -----------------------------------------------------------------------------
function formatSchoolOverviewResponse(data, language) {
  const inst = data.institution;
  const stu = data.students;
  const stf = data.staff;
  const att = data.attendanceToday;
  const fin = data.fees;
  const exp = data.expenses;
  const acad = data.academicsAndExams;
  const adm = data.administrationAndSafety;

  const classLines = (stu.standardBreakdown || []).slice(0, 12)
    .map(c => `${c.standard}: ${c.count}`)
    .join(' | ');

  const feeSummaryLine = fin
    ? `Collected Today: ${formatInr(fin.collectedToday)} | This Month: ${formatInr(fin.collectedThisMonth)} | Total Collected: ${formatInr(fin.totalCollected)} | Pending Dues: ${formatInr(fin.totalPending)} (${fin.studentsWithDues} students, Collection Rate: ${fin.collectionRatePct}%) | Prev Balance Due: ${formatInr(fin.previousYearOutstanding)}`
    : 'Fee summary restricted to finance roles.';

  const expSummaryLine = `This Month: ${formatInr(exp.thisMonthAmount)} (${exp.thisMonthCount} entries) | ${exp.fyLabel}: ${formatInr(exp.fyAmount)} (${exp.fyCount} entries)`;

  if (language === 'hi') {
    const displayText = `### 🏫 ${inst.schoolName} — संपूर्ण विद्यालय विवरण (${inst.academicYear})
- **संस्था एवं बोर्ड**: ${inst.board} • ${inst.schoolType} • सक्रिय कक्षाएं/सेक्शन: ${stu.totalClassesConfigured}
- **कुल छात्र संख्या**: **${stu.activeTotal}** सक्रिय छात्र (${stu.boys} छात्र, ${stu.girls} छात्राएं • स्थानांतरित: ${stu.transferredOrLeft} • SATS: ${stu.satsRegistered} • ट्रांसपोर्ट: ${stu.transportUsers} • हॉस्टल: ${stu.hostelUsers})
${classLines ? `- **कक्षावार छात्र संख्या**: ${classLines}` : ''}
- **शिक्षक एवं कर्मचारी**: **${stf.totalTeachers} शिक्षक** और **${stf.nonTeachingCount} नॉन-टीचिंग स्टाफ** (आज अनुपस्थित/अवकाश: ${att.teachersAbsentOrLeaveCount})
- **आज की छात्र उपस्थिति**: ${att.studentMarked > 0 ? `${att.studentPresent}/${att.studentMarked} उपस्थित (${att.studentTurnoutPct}%) • अनुपस्थित: ${att.studentAbsent}` : 'आज की उपस्थिति अभी दर्ज नहीं हुई है'}
- **फीस एवं बकाया**: ${fin ? `आज संग्रह: ${formatInr(fin.collectedToday)} | कुल संग्रह: ${formatInr(fin.totalCollected)} | बकाया: ${formatInr(fin.totalPending)} (${fin.studentsWithDues} छात्र)` : 'प्रबंधक द्वारा देखने योग्य'}
- **विद्यालय खर्च**: इस माह: ${formatInr(exp.thisMonthAmount)} | वित्त वर्ष: ${formatInr(exp.fyAmount)}
- **शैक्षणिक एवं परीक्षा**: विषय: ${acad.subjectsCount} • आज के पीरियड: ${acad.timetablePeriodsToday} • ऑफलाइन परीक्षाएं: ${acad.offlineExamsCount} • ऑनलाइन परीक्षाएं: ${acad.onlineExamsCount} • होमवर्क: ${acad.homeworkTotal}
- **प्रशासन एवं सुरक्षा**: लंबित अवकाश अनुरोध: ${adm.pendingLeaveRequests} • नोटिस: ${adm.parentNoticesCount + adm.broadcastNotificationsCount} • सक्रिय सेफ पिकअप पास: ${adm.activePickupPasses} • पूर्व छात्र: ${adm.alumniCount}`;

    return {
      answerText: `${inst.schoolName} में कुल ${stu.activeTotal} सक्रिय छात्र ${stu.totalClassesConfigured} कक्षाओं में हैं और ${stf.totalTeachers} शिक्षक कार्यरत हैं। आज फीस संग्रह ${fin ? formatInr(fin.collectedToday) : 'शून्य'} और कुल बकाया ${fin ? formatInr(fin.totalPending) : 'शून्य'} है।`,
      displayText,
      data
    };
  }

  if (language === 'kn') {
    const displayText = `### 🏫 ${inst.schoolName} — ಸಂಪೂರ್ಣ ಶಾಲಾ ವಿವರ (${inst.academicYear})
- **ಸಂಸ್ಥೆ ಮತ್ತು ಬೋರ್ಡ್**: ${inst.board} • ಸಕ್ರಿಯ ತರಗತಿಗಳು: ${stu.totalClassesConfigured}
- **ಒಟ್ಟು ವಿದ್ಯಾರ್ಥಿಗಳು**: **${stu.activeTotal}** ಸಕ್ರಿಯ (${stu.boys} ಬಾಲಕರು, ${stu.girls} ಬಾಲಕಿಯರು • SATS: ${stu.satsRegistered} • ಸಾರಿಗೆ: ${stu.transportUsers} • ಹಾಸ್ಟೆಲ್: ${stu.hostelUsers})
${classLines ? `- **ತರಗತಿವಾರು ಸಂಖ್ಯೆ**: ${classLines}` : ''}
- **ಬೋಧಕ ಮತ್ತು ಸಿಬ್ಬಂದಿ**: **${stf.totalTeachers} ಶಿಕ್ಷಕರು** + **${stf.nonTeachingCount} ಬೋಧಕೇತರ ಸಿಬ್ಬಂದಿ** (ರಜೆ/ಗೈರು: ${att.teachersAbsentOrLeaveCount})
- **ಇಂದಿನ ಹಾಜರಾತಿ**: ${att.studentMarked > 0 ? `${att.studentPresent}/${att.studentMarked} ಹಾಜರು (${att.studentTurnoutPct}%)` : 'ಇಂದಿನ ಹಾಜರಾತಿ ಇನ್ನೂ ದಾಖಲಾಗಿಲ್ಲ'}
- **ಶುಲ್ಕ ಮತ್ತು ಬಾಕಿ**: ${fin ? `ಇಂದಿನ ಸಂಗ್ರಹ: ${formatInr(fin.collectedToday)} | ಬಾಕಿ: ${formatInr(fin.totalPending)} (${fin.studentsWithDues} ವಿದ್ಯಾರ್ಥಿಗಳು)` : 'ನಿರ್ಬಂಧಿತ'}
- **ಶಾಲಾ ವೆಚ್ಚಗಳು**: ಈ ತಿಂಗಳು: ${formatInr(exp.thisMonthAmount)} | ಹಣಕಾಸು ವರ್ಷ: ${formatInr(exp.fyAmount)}
- **ಪರೀಕ್ಷೆ ಮತ್ತು ಪಠ್ಯ**: ವಿಷಯಗಳು: ${acad.subjectsCount} • ಆಫ್‌ಲೈನ್ ಪರೀಕ್ಷೆಗಳು: ${acad.offlineExamsCount} • ಆನ್‌ಲೈನ್ ಪರೀಕ್ಷೆಗಳು: ${acad.onlineExamsCount} • ಹೋಮ್‌ವರ್ಕ್: ${acad.homeworkTotal}
- **ಆಡಳಿತ**: ಬಾಕಿ ರಜೆ ಅರ್ಜಿಗಳು: ${adm.pendingLeaveRequests} • ಪ್ರಕಟಣೆಗಳು: ${adm.parentNoticesCount + adm.broadcastNotificationsCount} • ಪಿಕಪ್ ಪಾಸ್: ${adm.activePickupPasses}`;

    return {
      answerText: `${inst.schoolName} ನಲ್ಲಿ ${stu.totalClassesConfigured} ತರಗತಿಗಳಲ್ಲಿ ಒಟ್ಟು ${stu.activeTotal} ಸಕ್ರಿಯ ವಿದ್ಯಾರ್ಥಿಗಳು ಮತ್ತು ${stf.totalTeachers} ಶಿಕ್ಷಕರಿದ್ದಾರೆ. ಇಂದಿನ ಶುಲ್ಕ ಸಂಗ್ರಹ ${fin ? formatInr(fin.collectedToday) : '0'} ಆಗಿದೆ.`,
      displayText,
      data
    };
  }

  const displayText = `### 🏫 ${inst.schoolName} — Whole School 360° Overview (${inst.academicYear})
- **Institution & Setup**: ${inst.board} (${inst.boardsList.join(', ')}) • ${inst.schoolType} • **${stu.totalClassesConfigured}** Class-Sections • **${acad.subjectsCount}** Subjects
- **Student Strength**: **${stu.activeTotal} Active Students** (${stu.boys} Boys, ${stu.girls} Girls • Left/Transferred: ${stu.transferredOrLeft} • SATS: ${stu.satsRegistered} • Transport: ${stu.transportUsers} • Hostel: ${stu.hostelUsers})
${classLines ? `- **Class-wise Strength**: ${classLines}` : ''}
- **Faculty & Employees**: **${stf.totalTeachers} Teachers** (${stf.classTeachersAssigned} Class Teachers) + **${stf.nonTeachingCount} Non-Teaching Staff**
- **Today's Attendance (${data.date})**: Students — ${att.studentMarked > 0 ? `**${att.studentPresent}/${att.studentMarked} Present** (${att.studentTurnoutPct}%, Absent: ${att.studentAbsent}, Late: ${att.studentLate})` : 'Not marked yet today'} | Teachers Absent/On Leave: **${att.teachersAbsentOrLeaveCount}**${att.absentTeacherNames.length ? ` (${att.absentTeacherNames.join(', ')})` : ''} • Substitutes: **${att.substitutesAssignedToday}**
- **Fees & Previous Balances**: ${feeSummaryLine}
- **School Expenses**: ${expSummaryLine}
- **Academics & Examinations**: Timetable Periods Today (${data.weekday}): **${acad.timetablePeriodsToday}** (Total: ${acad.timetableTotalPeriods}) • Offline Exams: **${acad.offlineExamsCount}** (${acad.publishedExamsCount} published) • Online Exams: **${acad.onlineExamsCount}** (${acad.onlineExamsLiveOrPublished} active/published) • Homework: **${acad.homeworkTotal}** • Teacher Daily Work Today: **${acad.teacherDailyWorkToday}**
- **Leaves, Notices & Campus Safety**: Pending Leaves: **${adm.pendingLeaveRequests}** • Approved Leaves Today: **${adm.approvedLeavesToday}** • Notices: **${adm.parentNoticesCount + adm.broadcastNotificationsCount}** • Safe Pickup Passes: **${adm.activePickupPasses} Active / ${adm.completedPickups} Picked Up** • Alumni: **${adm.alumniCount}**`;

  return {
    answerText: `${inst.schoolName} currently has ${stu.activeTotal} active students across ${stu.totalClassesConfigured} class sections, ${stf.totalTeachers} teachers, and ${stf.nonTeachingCount} non-teaching staff. ${fin ? `Total fees collected is ${formatInr(fin.totalCollected)} with ${formatInr(fin.totalPending)} pending across ${fin.studentsWithDues} students.` : ''} Financial year expenses stand at ${formatInr(exp.fyAmount)}.`,
    displayText,
    data
  };
}

// -----------------------------------------------------------------------------
// NATURAL INTENT & MULTI-MODULE QUERY ROUTER
// -----------------------------------------------------------------------------
async function handleIntentOrQuery(message, user, language = 'en') {
  const lower = message.toLowerCase().trim();
  const { standard, section } = await extractStandardAndSection(lower);

  // 0. Whole-School Overview / General Institution Inquiry
  const isWholeSchoolQuery =
    lower.includes('whole school') ||
    lower.includes('entire school') ||
    lower.includes('full school') ||
    lower.includes('school overview') ||
    lower.includes('complete overview') ||
    lower.includes('complete detail') ||
    lower.includes('all details') ||
    lower.includes('dashboard') ||
    lower.includes('everything') ||
    lower.includes('school status') ||
    lower.includes('संपूर्ण') ||
    lower.includes('पूरा स्कूल') ||
    lower.includes('ಸಂಪೂರ್ಣ ಶಾಲೆ');

  if (isWholeSchoolQuery) {
    const data = await getWholeSchoolOverviewTool(user);
    return formatSchoolOverviewResponse(data, language);
  }

  // 1. Daily Operations Report
  const isReportQuery =
    lower.includes('daily report') ||
    lower.includes('daily operations') ||
    lower.includes('operations report') ||
    lower.includes('audit report') ||
    lower.includes('principal desk') ||
    lower.includes('briefing') ||
    lower.includes('report') ||
    lower.includes('रिपोर्ट') ||
    lower.includes('ವರದಿ');

  if (isReportQuery && !lower.includes('expense') && !lower.includes('fee')) {
    const data = await getDailyReportTool(user);
    if (data.error) {
      return { answerText: data.error, displayText: data.error, data };
    }
    const stu = data.studentAttendance;
    const fac = data.facultyAttendance;
    const ops = data.academicOperations;
    const fin = data.finance;

    if (language === 'hi') {
      return {
        answerText: `आज (${data.date}) की दैनिक रिपोर्ट: ${stu.markedCount > 0 ? `${stu.present} में से ${stu.markedCount} छात्र उपस्थित (${stu.turnoutPercentage}%)` : 'आज छात्रों की उपस्थिति अभी दर्ज नहीं हुई है'}। शिक्षक उपस्थिति ${fac.present}/${fac.totalFaculty} (${fac.turnoutPercentage}%) है। आज ${formatInr(fin.totalCollectedToday)} फीस जमा हुई (${fin.receiptsCount} रसीदें)।`,
        displayText: `### 📋 आधिकारिक दैनिक परिचालन रिपोर्ट (${data.weekday}, ${data.date})
- **छात्र उपस्थिति**: **${stu.turnoutPercentage}%** (${stu.present} उपस्थित, ${stu.absent} अनुपस्थित, ${stu.late} देर से • कुल नामांकित: ${stu.totalEnrolled})
- **शिक्षक उपस्थिति**: **${fac.turnoutPercentage}%** (${fac.present}/${fac.totalFaculty} उपस्थित • अनुपस्थित/अवकाश: ${fac.absentNames.join(', ') || 'कोई नहीं'})
- **सब्स्टीट्यूट व्यवस्था**: ${fac.substituteArranged}
- **दैनिक फीस संग्रह**: **${formatInr(fin.totalCollectedToday)}** (${fin.receiptsCount} रसीदें)
- **शैक्षणिक संचालन**: सक्रिय कक्षाएं: ${ops.activeClasses} • आज के पीरियड: ${ops.periodsScheduled} • सेफ पिकअप पूर्ण: ${ops.safeDepartures}`,
        data
      };
    }

    if (language === 'kn') {
      return {
        answerText: `ಇಂದಿನ (${data.date}) ದೈನಂದಿನ ವರದಿ: ಒಟ್ಟು ${stu.totalEnrolled} ವಿದ್ಯಾರ್ಥಿಗಳಲ್ಲಿ ${stu.present} ಹಾಜರಿದ್ದಾರೆ (${stu.turnoutPercentage}%). ಶಿಕ್ಷಕರು ${fac.present}/${fac.totalFaculty} ಹಾಜರಿದ್ದಾರೆ. ಇಂದು ${formatInr(fin.totalCollectedToday)} ಶುಲ್ಕ ಸಂಗ್ರಹವಾಗಿದೆ.`,
        displayText: `### 📋 ಅಧಿಕೃತ ದೈನಂದಿನ ವರದಿ (${data.weekday}, ${data.date})
- **ವಿದ್ಯಾರ್ಥಿ ಹಾಜರಾತಿ**: **${stu.turnoutPercentage}%** (${stu.present} ಹಾಜರು, ${stu.absent} ಗೈರು, ${stu.late} ತಡ • ಒಟ್ಟು: ${stu.totalEnrolled})
- **ಶಿಕ್ಷಕರ ಹಾಜರಾತಿ**: **${fac.turnoutPercentage}%** (${fac.present}/${fac.totalFaculty} ಹಾಜರು • ಗೈರು/ರಜೆ: ${fac.absentNames.join(', ') || 'ಯಾರೂ ಇಲ್ಲ'})
- **ಬದಲಿ ನಿಯೋಜನೆ**: ${fac.substituteArranged}
- **ಇಂದಿನ ಶುಲ್ಕ ಸಂಗ್ರಹ**: **${formatInr(fin.totalCollectedToday)}** (${fin.receiptsCount} ರಸೀದಿಗಳು)
- **ಕಾರ್ಯಾಚರಣೆ**: ಸಕ್ರಿಯ ತರಗತಿಗಳು: ${ops.activeClasses} • ಇಂದಿನ ಅವಧಿಗಳು: ${ops.periodsScheduled}`,
        data
      };
    }

    return {
      answerText: `Daily Operations Report for ${data.weekday}, ${data.date}: ${stu.markedCount > 0 ? `Student attendance is ${stu.turnoutPercentage}% with ${stu.present} present and ${stu.absent} absent out of ${stu.totalEnrolled} enrolled students.` : `Total enrolled students are ${stu.totalEnrolled}; today's student attendance has not been marked yet.`} Faculty attendance is ${fac.present} of ${fac.totalFaculty} teachers (${fac.turnoutPercentage}%), with ${fac.absent} absent or on leave. Fee collections today total ${formatInr(fin.totalCollectedToday)} across ${fin.receiptsCount} receipt(s).`,
      displayText: `### 📋 Official Daily Operations & Attendance Audit (${data.weekday}, ${data.date})
- **Student Body**: **${stu.turnoutPercentage}% Turnout** (${stu.present} Present, ${stu.absent} Absent, ${stu.late} Late • Marked: ${stu.markedCount} • Enrolled: ${stu.totalEnrolled})
- **Faculty Roster**: **${fac.turnoutPercentage}%** (${fac.present}/${fac.totalFaculty} Present • Absent/On Leave: ${fac.absentNames.join(', ') || 'None'})
- **Substitutions Today**: ${fac.substituteArranged}
- **Fee Collections Today**: **${formatInr(fin.totalCollectedToday)}** across **${fin.receiptsCount}** receipt(s) (UPI: ${formatInr(fin.modes.upi)}, Cash: ${formatInr(fin.modes.cash)}, Card: ${formatInr(fin.modes.card)}, Online/Bank: ${formatInr(fin.modes.online)})
- **Campus Operations**: **${ops.activeClasses}** Active Classes • **${ops.periodsScheduled}** Timetable Periods Today • **${ops.periodsConducted}** Completed Sessions • **${ops.safeDepartures}** Pickups Logged`,
      data
    };
  }

  // 2. Expenses & Spending Summary
  if (lower.includes('expense') || lower.includes('spending') || lower.includes('expenditure') || lower.includes('spent') || lower.includes('खर्च') || lower.includes('ವೆಚ್ಚ')) {
    const data = await getExpensesSummaryTool(user);
    if (data.restricted) return { answerText: data.message, displayText: data.message, data: null };

    const catList = (data.byCategory || []).slice(0, 6).map(c => `${c.category}: ${formatInr(c.amount)} (${c.count})`).join(' | ') || 'No categorized expenses yet';
    const recentList = (data.recentExpenses || []).slice(0, 5).map(r => `${r.date} • ${r.category} (${r.paidTo}): ${formatInr(r.amount)}`).join('\n');

    return {
      answerText: `School expenses for ${data.fyLabel} total ${formatInr(data.financialYear.amount)} across ${data.financialYear.count} records. This month's spending is ${formatInr(data.thisMonth.amount)} (${data.thisMonth.count} entries), and today's spending is ${formatInr(data.today.amount)}.`,
      displayText: `### 💸 School Expenses & Spending Summary (${data.fyLabel})
- **Today**: **${formatInr(data.today.amount)}** (${data.today.count} entries)
- **This Month**: **${formatInr(data.thisMonth.amount)}** (${data.thisMonth.count} entries)
- **Financial Year Total**: **${formatInr(data.financialYear.amount)}** (${data.financialYear.count} entries)
- **Top Categories**: ${catList}${recentList ? `\n- **Recent Expenses**:\n${recentList}` : ''}`,
      data
    };
  }

  // 3. Fee Defaulters, Collections & Previous Balances
  if (lower.includes('fee') || lower.includes('defaulter') || lower.includes('dues') || lower.includes('collection') || lower.includes('receipt') || lower.includes('previous balance') || lower.includes('फीस') || lower.includes('बकाया') || lower.includes('ಶುಲ್ಕ') || lower.includes('ಬಾಕಿ')) {
    const data = await getFeeDefaultersTool(user);
    if (data.restricted) return { answerText: data.message, displayText: data.message, data: null };

    const topDefaulters = (data.defaulters || []).slice(0, 8)
      .map(d => `- ${d.name} (${d.standard}-${d.section}): Pending **${formatInr(d.pendingAmount)}** (Paid: ${formatInr(d.totalPaid)} / Demand: ${formatInr(d.annualPayable)})`)
      .join('\n') || '- No students currently have pending current-year fees.';

    return {
      answerText: `Fee Ledger (${data.academicYear}): Collected today ${formatInr(data.collectedToday)}, this month ${formatInr(data.collectedThisMonth)}, and total collected ${formatInr(data.totalCollected)} (${data.collectionRatePct}%). Currently ${data.totalDefaulters} students have pending fees totaling ${formatInr(data.totalOverdueAmount)}, plus ${formatInr(data.previousBalance?.totalOutstanding || 0)} in previous year balance dues.`,
      displayText: `### 💰 Fee Collections & Pending Dues Ledger (${data.academicYear})
- **Collected Today / Month / Total**: **${formatInr(data.collectedToday)}** today • **${formatInr(data.collectedThisMonth)}** this month • **${formatInr(data.totalCollected)}** overall (${data.collectionRatePct}% of ${formatInr(data.totalDemand)})
- **Pending Current-Year Dues**: **${formatInr(data.totalOverdueAmount)}** across **${data.totalDefaulters}** of ${data.totalStudentsCount} student(s)
- **Previous Year Balance Dues**: **${formatInr(data.previousBalance?.totalOutstanding || 0)}** pending across **${data.previousBalance?.pendingStudentsCount || 0}** student(s)
- **Students with Pending Dues**:\n${topDefaulters}`,
      data
    };
  }

  // 4. Leave Requests
  if (lower.includes('leave request') || lower.includes('pending leave') || lower.includes('approved leave') || lower.includes('leaves') || lower.includes('छुट्टी') || lower.includes('ಅರ್ಜಿ')) {
    const data = await getLeavesSummaryTool();
    const pendingLines = data.pendingList.map(l => `- ${l.applicantName} (${l.role}): ${l.startDate} to ${l.endDate} — ${l.reason}`).join('\n') || '- No pending leave requests.';
    const approvedLines = data.approvedList.map(l => `- ${l.applicantName} (${l.role}): ${l.startDate} to ${l.endDate} — ${l.reason}`).join('\n') || '- No active approved leaves.';

    return {
      answerText: `There are currently ${data.pendingCount} pending leave requests and ${data.approvedActiveCount} active approved leaves.`,
      displayText: `### 🗓️ Leave Management Summary
- **Pending Requests**: **${data.pendingCount}** | **Active Approved Leaves**: **${data.approvedActiveCount}** | **Rejected**: **${data.rejectedCount}**
- **Pending Approvals**:\n${pendingLines}
- **Active Approved Leaves**:\n${approvedLines}`,
      data
    };
  }

  // 5. Homework & Teacher Daily Work (must precede generic teacher/student checks)
  if (lower.includes('homework') || lower.includes('assignment') || lower.includes('daily work') || lower.includes('classwork') || lower.includes('taught')) {
    const data = await getHomeworkAndWorkTool({ standard });
    const hwLines = data.recentHomework.slice(0, 8)
      .map(h => `- **${h.title}** (${h.standard}-${h.section} • ${h.subject}) by ${h.teacher} • Due: ${h.dueDate} (${h.submissions} submissions)`)
      .join('\n') || '- No homework posted yet.';
    const dwLines = data.recentTeacherDailyWork.slice(0, 8)
      .map(w => `- [${w.date}] **${w.teacher}** (${w.standard}-${w.section} ${w.subject}): ${w.topicTaught}`)
      .join('\n') || '- No daily classwork logs submitted yet.';

    return {
      answerText: `There are ${data.totalHomeworkCount} recent homework assignments (${data.totalSubmissionsCount} submissions) and ${data.teacherDailyWorkTodayCount} teacher daily work entries submitted today.`,
      displayText: `### 📚 Homework & Teacher Daily Classwork
- **Homework Assignments**: **${data.totalHomeworkCount}** recent • **Total Submissions**: **${data.totalSubmissionsCount}** • **Teacher Work Logged Today**: **${data.teacherDailyWorkTodayCount}**
- **Recent Homework**:\n${hwLines}
- **Recent Daily Classwork Logs**:\n${dwLines}`,
      data
    };
  }

  // 6. Timetable & Periods (must precede generic teacher/class checks)
  if (lower.includes('timetable') || lower.includes('schedule') || lower.includes('period') || lower.includes('टाइमटेबल') || lower.includes('समय सारणी') || lower.includes('ವೇಳಾಪಟ್ಟಿ')) {
    const dayMatch = lower.match(/\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i);
    const data = await getTimetableTool(user, {
      standard,
      section,
      day: dayMatch ? dayMatch[1] : getTodayWeekday()
    });

    const summaryLines = data.classesSummary.slice(0, 10).map(cls => {
      const periods = cls.periods.slice(0, 6).map(p => `P${p.period}: ${p.subject} (${p.teacher})`).join(' • ');
      return `- **${cls.className}** (${cls.periodCount} periods): ${periods}`;
    }).join('\n') || '- No timetable entries configured in database yet.';

    return {
      answerText: data.totalPeriodsFound > 0
        ? `Timetable for ${data.day} (${data.scope}): ${data.totalPeriodsFound} scheduled periods across ${data.classesScheduledCount} class sections.`
        : `No timetable entries are configured in the database for ${data.scope}.`,
      displayText: `### 🕒 School Timetable — ${data.day} (${data.scope})
- **Total Periods Found**: **${data.totalPeriodsFound}** across **${data.classesScheduledCount}** class sections${data.note ? `\n- *Note: ${data.note}*` : ''}
- **Schedule Breakdown**:\n${summaryLines}`,
      data
    };
  }

  // 7. Examinations & Results (Offline + Online)
  if (lower.includes('exam') || lower.includes('result') || lower.includes('marks') || lower.includes('test') || lower.includes('assessment') || lower.includes('परीक्षा') || lower.includes('ಪರೀಕ್ಷೆ')) {
    const data = await getExamScheduleTool(user, { standard });
    const offlineLines = data.offlineExams.slice(0, 6)
      .map(e => `- **${e.name}** (${e.examType}, ${e.academicYear}) • ${e.startDate} to ${e.endDate} • ${e.isPublished ? 'Published' : 'Draft'}`)
      .join('\n') || '- No offline exam cycles created yet.';
    const onlineLines = data.onlineExams.slice(0, 6)
      .map(e => `- **${e.title}** (${e.examCode}) • ${e.standard}-${e.section} • ${e.subject} • Status: ${e.status} (${e.attemptsCount} attempts)`)
      .join('\n') || '- No online exams created yet.';

    return {
      answerText: `The school has ${data.offlineExams.length} offline exam cycles (${data.offlineResultsSummary.totalMarksEntries} marks entries, ${data.offlineResultsSummary.passRatePct}% pass rate) and ${data.onlineExams.length} online exams (${data.totalOnlineAttempts} student attempts).`,
      displayText: `### 🏆 Examinations & Results Overview
- **Offline Exam Cycles**: **${data.offlineExams.length}** • **Upcoming Date Sheets**: **${data.upcomingSchedules.length}** • **Marks Entered**: ${data.offlineResultsSummary.totalMarksEntries} (${data.offlineResultsSummary.passRatePct}% Pass)
- **Online Examinations**: **${data.onlineExams.length}** exams • **${data.totalOnlineAttempts}** total student attempts
- **Offline Exams**:\n${offlineLines}
- **Online Exams**:\n${onlineLines}`,
      data
    };
  }

  // 8. Notices, Announcements, Safe Pickup & Transport
  if (lower.includes('notice') || lower.includes('announcement') || lower.includes('circular') || lower.includes('pickup') || lower.includes('gate') || lower.includes('security')) {
    const data = await getNoticesAndPickupTool();
    const noticeLines = data.recentParentNotices.slice(0, 6)
      .map(n => `- [${n.priority}] **${n.title}** (${n.category} • Target: ${n.target})`)
      .join('\n') || '- No parent notices sent yet.';
    const pickupLines = data.safePickup.recentPickups.slice(0, 5)
      .map(p => `- ${p.studentName} (${p.class}) • Authorized: ${p.authorizedPerson} • Status: ${p.status}`)
      .join('\n') || '- No pickup passes recorded.';

    return {
      answerText: `There are ${data.parentNoticesCount} parent notices and ${data.notificationsCount} broadcast notifications. Gate Safe Pickup has ${data.safePickup.activePasses} active passes and ${data.safePickup.pickedUpCount} completed pickups.`,
      displayText: `### 🔔 Notices, Announcements & Gate Safe Pickup
- **Parent Notices**: **${data.parentNoticesCount}** • **Broadcast Notifications**: **${data.notificationsCount}**
- **Safe Pickup**: **${data.safePickup.activePasses}** Active • **${data.safePickup.pickedUpCount}** Completed • Transport Students: **${data.transportStudentsCount}** • Hostel: **${data.hostelStudentsCount}**
- **Recent Parent Notices**:\n${noticeLines}
- **Recent Safe Pickup Passes**:\n${pickupLines}`,
      data
    };
  }

  // 9. Teachers / Faculty Attendance & Directory
  const isTeacherQuery = lower.includes('teacher') || lower.includes('faculty') || lower.includes('staff') || lower.includes('employee') || lower.includes('शिक्षक') || lower.includes('अध्यापक') || lower.includes('ಶಿಕ್ಷಕ');
  const isAbsentOrLeave = lower.includes('absent') || lower.includes('leave') || lower.includes('attendance') || lower.includes('present') || lower.includes('substitute') || lower.includes('अनुपस्थित') || lower.includes('उपस्थिति') || lower.includes('ಗೈರು');

  if (isTeacherQuery) {
    const data = await getTeacherAttendanceTool(user);
    const names = data.absentNames.join(', ') || 'None';
    const subsText = data.substitutes.length > 0 ? data.substitutes.join('; ') : 'No substitute assignments logged today';
    const directoryPreview = data.teachersDirectory.slice(0, 12)
      .map(t => `- ${t.name} (${t.employeeId}) • ${t.department}${t.subject !== '-' ? ` • ${t.subject}` : ''}${t.classTeacherOf !== '-' ? ` • Class Teacher: ${t.classTeacherOf}` : ''}`)
      .join('\n') || '- No teachers registered in database yet.';

    return {
      answerText: `School has ${data.totalTeachers} teachers and ${data.nonTeachingCount} non-teaching staff. Today (${data.date}), ${data.presentTeachers} teachers are present and ${data.absentTeachers} are absent or on leave${data.absentTeachers > 0 ? `: ${names}` : ''}. Substitutes: ${subsText}.`,
      displayText: `### 👩‍🏫 Faculty & Staff Status (${data.date})
- **Total Teaching Staff**: **${data.totalTeachers}** • **Non-Teaching Staff**: **${data.nonTeachingCount}**
- **Attendance Today**: **${data.presentTeachers} Present** • **${data.absentTeachers} Absent / On Leave** (Marked records: ${data.markedCount})
- **Absent / Leave Faculty**: ${names}
- **Substitutions Today**: ${subsText}
- **Faculty Roster**:\n${directoryPreview}`,
      data
    };
  }

  // 10. Student Absenteeism & Attendance
  const isStudentQuery = lower.includes('student') || lower.includes('strength') || lower.includes('class') || lower.includes('admission') || lower.includes('roster') || lower.includes('छात्र') || lower.includes('विद्यार्थी') || lower.includes('ವಿದ್ಯಾರ್ಥಿ');
  if ((isStudentQuery || standard) && isAbsentOrLeave) {
    const data = await getAbsentStudentsTool(user, { standard, section });
    const absText = data.absentees.length > 0
      ? data.absentees.map(s => `- ${s.name} (Class ${s.standard}-${s.section}, Roll ${s.rollNumber}) — ${s.reason}`).join('\n')
      : `- No students marked absent in ${data.scope} for ${data.date}.`;

    return {
      answerText: `${data.scope} attendance on ${data.date}: ${data.enrolledStudents} enrolled students, ${data.markedCount} marked today (${data.presentCount} present, ${data.count} absent, ${data.lateCount} late).`,
      displayText: `### 📅 Student Attendance & Absentees — ${data.scope} (${data.date})
- **Enrolled**: **${data.enrolledStudents}** • **Marked Today**: **${data.markedCount}** (${data.presentCount} Present, **${data.count} Absent**, ${data.lateCount} Late)
- **Absentee List**:\n${absText}`,
      data
    };
  }

  // 11. Classes, Sections & Student Strength
  if (isStudentQuery || standard || lower.includes('promotion') || lower.includes('alumni') || lower.includes('sats') || lower.includes('transport') || lower.includes('hostel')) {
    const data = await getClassesAndStudentsTool(user, { standard, section });
    const clsLines = data.classesSummary.slice(0, 20)
      .map(c => `- **${c.standard} - ${c.section}** (${c.board}): **${c.count}** student(s) • Class Teacher: ${c.classTeacher}`)
      .join('\n') || '- No classes or active students found in database yet.';

    return {
      answerText: `The school has ${data.totalSchoolActiveStudents} active students overall (${data.boys} boys, ${data.girls} girls in ${data.filterStandard}). ${data.satsRegistered} have SATS IDs, ${data.transportUsers} use school transport, and ${data.hostelUsers} use hostel facilities.`,
      displayText: `### 🎓 Classes & Student Strength (${data.filterStandard})
- **Matched Active Students**: **${data.matchedCount}** (Total School Active: **${data.totalSchoolActiveStudents}**)
- **Demographics & Services**: ${data.boys} Boys • ${data.girls} Girls • SATS Registered: ${data.satsRegistered} • Transport: ${data.transportUsers} • Hostel: ${data.hostelUsers}
- **Class-wise Breakdown**:\n${clsLines}`,
      data
    };
  }

  // 12. Default General School Question -> Always attach complete Whole-School 360° snapshot!
  const overviewData = await getWholeSchoolOverviewTool(user);
  return formatSchoolOverviewResponse(overviewData, language);
}

// -----------------------------------------------------------------------------
// CALL LLM WITH VERIFIED GEMINI MODEL CHAIN + GROQ FALLBACK (x-goog-api-key header)
// -----------------------------------------------------------------------------
async function callGeminiLlm({ activeModel, apiKey, prompt, history = [], isFreeTier = true }) {
  const { models: fallbackChain } = getGeminiModelChain();
  const modelChain = Array.from(new Set([activeModel, ...fallbackChain].filter(Boolean)));

  const recentHistory = (history || []).slice(-6).map(h => ({
    role: h.role === 'user' ? 'user' : 'model',
    parts: [{ text: stripPii(h.content || h.text || '') }]
  }));

  const contents = [
    ...recentHistory,
    { role: 'user', parts: [{ text: prompt }] }
  ];

  const payload = {
    contents,
    generationConfig: {
      temperature: 0.2,
      maxOutputTokens: 1200
    }
  };

  let lastErr = null;

  for (const model of modelChain) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
    const maxAttempts = isFreeTier ? 2 : 3;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const res = await axios.post(url, payload, {
          timeout: 20000,
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey
          }
        });
        const text = res.data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text && text.trim()) {
          return {
            text: text.trim(),
            modelUsed: model,
            promptTokens: res.data?.usageMetadata?.promptTokenCount || null,
            completionTokens: res.data?.usageMetadata?.candidatesTokenCount || null
          };
        }
      } catch (err) {
        lastErr = err;
        const status = err.response?.status;
        if (status === 401 || status === 403) {
          throw new Error(`AUTH_ERROR:${status}`);
        }
        if (status === 404) {
          // Try next fallback model immediately
          break;
        }
        if (status === 429 || status === 500 || status === 502 || status === 503 || status === 504) {
          if (attempt < maxAttempts) {
            await new Promise(r => setTimeout(r, 700 * attempt));
            continue;
          }
          break; // try next fallback model
        }
        break;
      }
    }
  }

  // Optional Groq Fallback if configured in env
  if (isProviderConfigured('groq')) {
    try {
      const groqModel = (process.env.GROQ_MODEL || 'llama-3.3-70b-versatile').trim();
      const groqMessages = [
        ...(history || []).slice(-6).map(h => ({
          role: h.role === 'user' ? 'user' : 'assistant',
          content: stripPii(h.content || h.text || '')
        })),
        { role: 'user', content: prompt }
      ];
      const groqRes = await axios.post(
        'https://api.groq.com/openai/v1/chat/completions',
        { model: groqModel, messages: groqMessages, temperature: 0.2, max_tokens: 1200 },
        {
          timeout: 20000,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${process.env.GROQ_API_KEY.trim()}`
          }
        }
      );
      const groqText = groqRes.data?.choices?.[0]?.message?.content;
      if (groqText && groqText.trim()) {
        return {
          text: groqText.trim(),
          modelUsed: groqModel,
          promptTokens: groqRes.data?.usage?.prompt_tokens || null,
          completionTokens: groqRes.data?.usage?.completion_tokens || null
        };
      }
    } catch (groqErr) {
      console.warn('AI Assistant Groq fallback error:', redactSecrets(groqErr.message));
    }
  }

  if (lastErr?.response?.status === 429) {
    throw new Error('QUOTA_EXCEEDED');
  }
  throw lastErr || new Error('LLM_UNAVAILABLE');
}

// -----------------------------------------------------------------------------
// POST /api/ai-assistant/chat — Multi-mode Whole-School AI Chat Endpoint
// -----------------------------------------------------------------------------
router.post('/chat', protect, async (req, res) => {
  try {
    if (!hasRole(req.user, 'admin', 'principal', 'management', 'accountant', 'perm:ai_assist', 'perm:admin_panel')) {
      return res.status(403).json({
        status: false,
        message: 'Forbidden. School-wide AI Assistant is restricted to Principals and Administrators.'
      });
    }

    const { message, language = 'en', replyMode = 'voice_and_text', conversationHistory = [] } = req.body;

    if (!message || !message.trim()) {
      return res.status(400).json({ status: false, message: 'Message is required' });
    }

    const user = req.user;
    const cleanMessage = stripPii(message.trim());

    // 1. Cost Control: Check daily limit
    const limitCheck = aiSettingsStore.checkDailyLimit(user.id);
    if (!limitCheck.allowed) {
      const busyAnswer = limitCheck.message;
      return res.json({
        status: true,
        answerText: busyAnswer,
        displayText: busyAnswer,
        sentences: [busyAnswer],
        data: null,
        limitReached: true,
        language,
        replyMode,
        tier: aiSettingsStore.getSettings().tier,
        timestamp: new Date().toISOString()
      });
    }

    // 2. Fetch dynamic settings (with env API key fallback preserved)
    const settings = aiSettingsStore.getSettings();
    const isPremium = settings.tier === 'premium';
    const activeModel = isPremium ? settings.llmModelPremium : settings.llmModelFree;

    // 3. Execute live database tools across the requested school module or whole school
    const result = await handleIntentOrQuery(cleanMessage, user, language);

    let finalDisplayText = result.displayText || result.answerText;
    let finalSpokenSource = result.answerText || result.displayText;
    let usedModel = activeModel;
    let promptTokens = Math.ceil(cleanMessage.length / 4);
    let completionTokens = Math.ceil(finalDisplayText.length / 4);

    // 4. Invoke Gemini LLM grounded strictly on complete live school data
    const effectiveGeminiKey = settings.geminiApiKey || process.env.GEMINI_API_KEY || '';
    const hasValidGeminiKey = Boolean(effectiveGeminiKey && !effectiveGeminiKey.includes('your_gemini_api_key'));

    if (hasValidGeminiKey || isProviderConfigured('groq')) {
      const targetLangName = language === 'hi' ? 'Hindi (हिन्दी)' : language === 'kn' ? 'Kannada (ಕನ್ನಡ)' : 'English';
      const systemInstruction = [
        `You are the Qelvora School Executive AI Assistant for ${result.data?.schoolName || result.data?.institution?.schoolName || 'the school'}.`,
        `You have LIVE, COMPLETE read-only database access to all school modules (Students, Classes, Teachers, Attendance, Fees, Previous Balances, Expenses, Timetable, Offline & Online Exams, Homework, Daily Work, Leave Requests, Notices, Safe Pickup, Promotions & Alumni).`,
        `Rules:`,
        `1. Answer THOROUGHLY and COMPLETELY using ALL relevant facts from the Live School Data below — do NOT cut the answer short to 2-3 items when the school has more information.`,
        `2. Organize your reply clearly with clean section headings and bullet points covering every requested module or the whole school.`,
        `3. STRICT GROUNDING: Only state numbers, names, classes, and amounts present in Live School Data. If a count is 0 or a list is empty, state clearly that 0 records are recorded yet — NEVER invent sample names or figures.`,
        `4. Respond in ${targetLangName}.`,
        `Live School Data (${getTodayStr()}): ${JSON.stringify(result.data || {})}`
      ].join('\n');

      const llmPrompt = `${systemInstruction}\n\nPrincipal/Admin Question: ${cleanMessage}`;

      try {
        const llmResponse = await callGeminiLlm({
          activeModel,
          apiKey: effectiveGeminiKey,
          prompt: llmPrompt,
          history: conversationHistory,
          isFreeTier: !isPremium
        });

        if (llmResponse?.text) {
          finalDisplayText = llmResponse.text;
          finalSpokenSource = llmResponse.text;
          usedModel = llmResponse.modelUsed || activeModel;
          if (llmResponse.promptTokens) promptTokens = llmResponse.promptTokens;
          if (llmResponse.completionTokens) completionTokens = llmResponse.completionTokens;
        }
      } catch (llmErr) {
        // Always fall back cleanly to deterministic live DB report rather than failing the request!
        console.warn('AI Assistant LLM fallback to structured DB answer:', redactSecrets(llmErr.message));
      }
    }

    // 5. Sanitize text for natural speech while keeping rich structured displayText
    const cleanSpoken = cleanForSpeech(finalSpokenSource);
    const sentences = splitIntoSentences(cleanSpoken);
    const ttsChars = replyMode === 'text_only' ? 0 : cleanSpoken.length;

    // 6. Increment usage counters & log query
    aiSettingsStore.incrementDailyLimit(user.id);
    aiSettingsStore.logUsage({
      userId: user.id,
      userName: user.name || 'User',
      userRole: user.role || 'admin',
      tier: settings.tier,
      model: usedModel,
      promptTokens,
      completionTokens,
      ttsChars,
      status: 'success',
      querySnippet: cleanMessage
    });

    res.json({
      status: true,
      answerText: cleanSpoken,
      displayText: finalDisplayText,
      sentences,
      firstSentence: sentences[0] || cleanSpoken,
      data: result.data || null,
      language,
      replyMode,
      tier: settings.tier,
      model: usedModel,
      voiceConfig: {
        provider: isPremium ? settings.ttsProviderPremium : settings.ttsProviderFree,
        voice: settings.voices[language] || settings.voices.en,
        pitch: isPremium ? 1.0 : 1.05,
        rate: isPremium ? 0.98 : 1.0
      },
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    console.error('AI Assistant Chat Error:', err);
    res.status(500).json({
      status: false,
      message: 'Unable to process AI Assistant query.',
      answerText: 'I encountered an issue reading the school database. Please try again in a moment.'
    });
  }
});

// -----------------------------------------------------------------------------
// POST /api/ai-assistant/tts — Text to Speech Audio Stream / Metadata
// -----------------------------------------------------------------------------
router.post('/tts', protect, async (req, res) => {
  try {
    const { text, language = 'en', replyMode = 'voice_and_text' } = req.body;
    if (!text || !text.trim()) {
      return res.status(400).json({ status: false, message: 'Text is required for TTS' });
    }

    if (replyMode === 'text_only') {
      return res.json({ status: true, skipped: true, message: 'TTS skipped for text_only mode' });
    }

    const settings = aiSettingsStore.getSettings();
    const isPremium = settings.tier === 'premium';
    const provider = isPremium ? settings.ttsProviderPremium : settings.ttsProviderFree;
    const voice = settings.voices[language] || settings.voices.en;
    const clean = cleanForSpeech(text);

    if (isPremium && provider === 'elevenlabs' && settings.elevenLabsApiKey) {
      try {
        const voiceId = settings.elevenLabsVoiceId || '21m00Tcm4TlvDq8ikWAM';
        const elevenUrl = `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`;
        const ttsResponse = await axios.post(
          elevenUrl,
          {
            text: clean,
            model_id: 'eleven_multilingual_v2',
            voice_settings: { stability: 0.5, similarity_boost: 0.75 }
          },
          {
            headers: {
              'xi-api-key': settings.elevenLabsApiKey,
              'Content-Type': 'application/json'
            },
            responseType: 'arraybuffer',
            timeout: 5000
          }
        );

        res.set({
          'Content-Type': 'audio/mpeg',
          'Content-Length': ttsResponse.data.length
        });
        return res.send(ttsResponse.data);
      } catch (elevenErr) {
        console.warn('ElevenLabs TTS failed, falling back to browser synthesis:', elevenErr.message);
      }
    }

    res.json({
      status: true,
      provider: 'browser_speech_synthesis',
      tier: settings.tier,
      voiceConfig: {
        lang: language === 'hi' ? 'hi-IN' : language === 'kn' ? 'kn-IN' : 'en-IN',
        voiceName: voice,
        pitch: isPremium ? 1.0 : 1.05,
        rate: isPremium ? 0.98 : 1.0,
        pauseBetweenSentencesMs: isPremium ? 260 : 100
      },
      text: clean
    });
  } catch (err) {
    res.status(500).json({ status: false, message: err.message });
  }
});

// -----------------------------------------------------------------------------
// ADMIN MANAGEMENT & USAGE ENDPOINTS
// -----------------------------------------------------------------------------

router.get(['/settings', '/config'], protect, async (req, res) => {
  try {
    if (!hasRole(req.user, 'admin', 'principal', 'perm:admin_panel')) {
      return res.status(403).json({ status: false, message: 'Forbidden. Admin privileges required.' });
    }

    const currentSettings = aiSettingsStore.getSettings();
    const safeSettings = {
      ...currentSettings,
      hasGeminiApiKey: Boolean(currentSettings.geminiApiKey),
      hasElevenLabsApiKey: Boolean(currentSettings.elevenLabsApiKey),
      geminiApiKey: currentSettings.geminiApiKey ? '••••••••••••••••' : '',
      elevenLabsApiKey: currentSettings.elevenLabsApiKey ? '••••••••••••••••' : ''
    };

    res.json({
      status: true,
      settings: safeSettings
    });
  } catch (err) {
    res.status(500).json({ status: false, message: err.message });
  }
});

router.put('/settings', protect, async (req, res) => {
  try {
    if (!hasRole(req.user, 'admin', 'principal', 'perm:admin_panel')) {
      return res.status(403).json({ status: false, message: 'Forbidden. Admin privileges required.' });
    }

    const updated = aiSettingsStore.updateSettings(req.body);
    const safeSettings = {
      ...updated,
      hasGeminiApiKey: Boolean(updated.geminiApiKey),
      hasElevenLabsApiKey: Boolean(updated.elevenLabsApiKey),
      geminiApiKey: updated.geminiApiKey ? '••••••••••••••••' : '',
      elevenLabsApiKey: updated.elevenLabsApiKey ? '••••••••••••••••' : ''
    };

    res.json({
      status: true,
      message: `AI Tier successfully updated to ${updated.tier.toUpperCase()}`,
      settings: safeSettings
    });
  } catch (err) {
    res.status(500).json({ status: false, message: err.message });
  }
});

router.get('/usage', protect, async (req, res) => {
  try {
    if (!hasRole(req.user, 'admin', 'principal', 'perm:admin_panel')) {
      return res.status(403).json({ status: false, message: 'Forbidden. Admin privileges required.' });
    }

    const stats = aiSettingsStore.getUsageStats();
    const settings = aiSettingsStore.getSettings();

    res.json({
      status: true,
      tier: settings.tier,
      model: settings.tier === 'premium' ? settings.llmModelPremium : settings.llmModelFree,
      stats
    });
  } catch (err) {
    res.status(500).json({ status: false, message: err.message });
  }
});

export default router;
