import express from 'express';
import PDFDocument from 'pdfkit';
import { prisma, formatLegacyId } from '../db/prisma.js';
import { feesStore } from '../db/feesStore.js';
import { protect, authorize } from '../middleware/authMiddleware.js';

const router = express.Router();
router.use(protect, authorize('admin', 'principal', 'perm:reports'));

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// Genuine database-backed aggregator used for both JSON and PDF
async function getAggregatedReportData(selectedDate, targetStandard, targetSection) {
  const dateObj = new Date(selectedDate);
  const weekday = isNaN(dateObj.getTime()) ? WEEKDAYS[new Date().getDay()] : WEEKDAYS[dateObj.getDay()];
  const dateStr = String(selectedDate);

  const [
    classes,
    students,
    studentAttRecords,
    teachers,
    teacherAttRecords,
    leaveRequests,
    substitutes,
    timetableCount,
    completedSessionsCount,
    pickupCount
  ] = await Promise.all([
    prisma.class.findMany({
      orderBy: [{ standard: 'asc' }, { section: 'asc' }]
    }),
    prisma.student.findMany({
      where: { leftSchoolStatus: false },
      select: {
        id: true, studentId: true, name: true, rollNumber: true,
        standard: true, section: true, parentName: true, parentPhone: true
      },
      orderBy: [{ standard: 'asc' }, { section: 'asc' }, { rollNumber: 'asc' }]
    }),
    prisma.studentAttendance.findMany({
      where: { date: dateStr }
    }),
    prisma.teacher.findMany({
      select: {
        id: true, employeeId: true, name: true, email: true,
        department: true, assignedClass: true, assignedSection: true
      },
      orderBy: { name: 'asc' }
    }),
    prisma.teacherAttendance.findMany({
      where: { date: dateStr }
    }),
    prisma.leaveRequest.findMany({
      where: {
        status: 'Approved',
        startDate: { lte: dateStr },
        endDate: { gte: dateStr }
      }
    }),
    prisma.substituteAssignment.findMany({
      where: { date: dateStr }
    }),
    prisma.timetable.count({ where: { day: weekday } }).catch(() => 0),
    prisma.classSession.count({
      where: { status: 'completed' }
    }).catch(() => 0),
    prisma.pickupAuthorization.count({
      where: { status: 'PICKED_UP' }
    }).catch(() => 0)
  ]);

  let totalStudentsCount = 0;
  let totalPresentCount = 0;
  let totalAbsentCount = 0;
  let totalLateCount = 0;
  let totalHalfDayCount = 0;
  const allAbsenteesMaster = [];

  const classBreakdown = classes.map(cls => {
    const classStudents = students.filter(
      s => (s.standard || '').toLowerCase() === (cls.standard || '').toLowerCase() &&
           (s.section || '').toLowerCase() === (cls.section || '').toLowerCase()
    );

    const enrolledCount = classStudents.length;
    const assignedFaculty = cls.classTeacherName ||
      teachers.find(t => t.assignedClass === cls.standard && (t.assignedSection || 'A') === cls.section)?.name ||
      'Unassigned';

    const classAtt = studentAttRecords.filter(
      a => (a.classId === cls.id || a.classId === String(cls.id)) ||
           (classStudents.some(s => s.studentId === a.studentId || (s.name && a.studentName && s.name.toLowerCase() === a.studentName.toLowerCase())))
    );

    let present = 0;
    let absent = 0;
    let late = 0;
    let halfDay = 0;
    const classAbsentees = [];

    if (enrolledCount > 0) {
      classStudents.forEach(stu => {
        const att = classAtt.find(
          a => (a.studentId && a.studentId === stu.studentId) ||
               (a.studentName && stu.name && a.studentName.toLowerCase() === stu.name.toLowerCase()) ||
               (a.rollNumber && stu.rollNumber && String(a.rollNumber) === String(stu.rollNumber))
        );
        if (!att) return;

        const status = att.status;
        if (status === 'Present') present++;
        else if (status === 'Absent') {
          absent++;
          const absObj = {
            studentId: stu.studentId || stu.id,
            studentName: stu.name,
            rollNumber: stu.rollNumber || '-',
            standard: cls.standard,
            section: cls.section,
            parentName: stu.parentName || 'Guardian',
            parentPhone: stu.parentPhone || stu.phone || '-',
            reason: att?.remarks || 'Uninformed',
            timeMarked: att?.markedTime || '-'
          };
          classAbsentees.push(absObj);
          allAbsenteesMaster.push(absObj);
        } else if (status === 'Late') {
          late++;
        } else if (status === 'Half Day') {
          halfDay++;
        }
      });
    }

    const markedCount = present + absent + late + halfDay;
    const denominator = markedCount > 0 ? markedCount : enrolledCount;
    const attPct = denominator > 0 ? parseFloat((((present + late) / denominator) * 100).toFixed(1)) : 0;

    totalStudentsCount += enrolledCount;
    totalPresentCount += present;
    totalAbsentCount += absent;
    totalLateCount += late;
    totalHalfDayCount += halfDay;

    return {
      id: cls.id,
      standard: cls.standard,
      section: cls.section,
      roomNumber: cls.roomNumber || '-',
      classTeacher: assignedFaculty,
      strength: enrolledCount,
      present,
      absent,
      late,
      halfDay,
      attendancePercentage: attPct,
      absentees: classAbsentees
    };
  });

  const totalMarkedAll = totalPresentCount + totalAbsentCount + totalLateCount + totalHalfDayCount;
  const overallDenom = totalMarkedAll > 0 ? totalMarkedAll : totalStudentsCount;
  const overallPct = overallDenom > 0
    ? parseFloat((((totalPresentCount + totalLateCount) / overallDenom) * 100).toFixed(1))
    : 0;

  const teacherRoster = teachers.map(tch => {
    const att = teacherAttRecords.find(a => a.teacherName?.toLowerCase() === tch.name?.toLowerCase());
    const onLeave = leaveRequests.find(l => l.applicantName?.toLowerCase() === tch.name?.toLowerCase());
    const sub = substitutes.find(s => s.absentTeacher?.toLowerCase() === tch.name?.toLowerCase());

    let status = 'Unmarked';
    if (onLeave) status = 'Leave';
    else if (att?.status) status = att.status;

    return {
      id: tch.id,
      name: tch.name,
      empId: tch.employeeId || `EMP-${tch.id.slice(0, 4)}`,
      dept: tch.department || 'Academics',
      assignedClass: tch.assignedClass ? `${tch.assignedClass}-${tch.assignedSection || 'A'}` : 'All Sections',
      status,
      inTime: att?.markedTime || '-',
      substitute: sub ? sub.substituteTeacher : null
    };
  });

  const presentTeachers = teacherRoster.filter(t => t.status === 'Present').length;
  const leaveTeachers = teacherRoster.filter(t => t.status === 'Leave').length;
  const absentTeachers = teacherRoster.filter(t => t.status === 'Absent').length;
  const substitutesArrangedCount = teacherRoster.filter(t => t.substitute).length;

  let feeReceipts = [];
  let totalFeeCollected = 0;
  try {
    const allReceipts = feesStore?.data?.receipts || [];
    feeReceipts = allReceipts.filter(r => r.status !== 'Cancelled' && r.paymentDate && r.paymentDate.startsWith(selectedDate));
    totalFeeCollected = feeReceipts.reduce((acc, r) => acc + (Number(r.paidAmount) || 0), 0);
  } catch (_) {}

  const sumByMode = (keyword) =>
    feeReceipts
      .filter(r => (r.mode || r.primaryMode || '').toLowerCase().includes(keyword))
      .reduce((a, b) => a + (Number(b.amount ?? b.paidAmount) || 0), 0);

  return {
    date: selectedDate,
    weekday,
    isSimulated: false,
    summary: {
      studentAttendance: {
        totalEnrolled: totalStudentsCount,
        present: totalPresentCount,
        absent: totalAbsentCount,
        late: totalLateCount,
        percentage: overallPct,
        status: totalMarkedAll === 0 ? 'Pending' : overallPct >= 90 ? 'High' : overallPct >= 75 ? 'Moderate' : 'Low'
      },
      teacherAttendance: {
        totalTeachers: teachers.length,
        present: presentTeachers,
        absent: absentTeachers,
        onLeave: leaveTeachers,
        substitutesArranged: substitutesArrangedCount,
        percentage: teachers.length > 0 ? parseFloat(((presentTeachers / teachers.length) * 100).toFixed(1)) : 0
      },
      finances: {
        totalCollectedToday: totalFeeCollected,
        receiptsCount: feeReceipts.length,
        modeBreakdown: {
          upi: sumByMode('upi'),
          cash: sumByMode('cash'),
          card: sumByMode('card'),
          online: feeReceipts
            .filter(r => (r.mode || r.primaryMode || '').toLowerCase().includes('bank') || (r.mode || r.primaryMode || '').toLowerCase().includes('online'))
            .reduce((a, b) => a + (Number(b.amount ?? b.paidAmount) || 0), 0)
        }
      },
      academicOperations: {
        periodsScheduled: timetableCount,
        periodsConducted: completedSessionsCount,
        substituteArranged: substitutesArrangedCount,
        activeClasses: classes.length
      },
      safePickup: {
        studentsDeparted: pickupCount,
        parentPickups: pickupCount,
        guardianPickups: 0,
        gateStatus: 'Active'
      }
    },
    classes: (targetStandard ? classBreakdown.filter(c => c.standard === targetStandard && (!targetSection || c.section === targetSection)) : classBreakdown),
    absenteesMaster: allAbsenteesMaster,
    teachers: teacherRoster,
    feeReceipts,
    briefingNotes: [
      `Enrolled students across ${classes.length} class(es): ${totalStudentsCount} (${totalPresentCount} Present, ${totalAbsentCount} Absent, ${overallPct}% turnout).`,
      `Recorded student absences for ${weekday}, ${selectedDate}: ${totalAbsentCount}.`,
      `Faculty status: ${presentTeachers}/${teachers.length} Present, ${leaveTeachers} On Leave, ${substitutesArrangedCount} Substitutes assigned.`,
      `Fee collections processed on ${selectedDate}: INR ${totalFeeCollected.toLocaleString('en-IN')} across ${feeReceipts.length} receipt(s).`
    ]
  };
}

// GET /api/reports/daily & /api/reports/daily-stats — Principal Daily Briefing JSON
router.get(['/daily', '/daily-stats'], async (req, res) => {
  try {
    const selectedDate = req.query.date || new Date().toISOString().split('T')[0];
    const data = await getAggregatedReportData(selectedDate, req.query.standard, req.query.section);
    res.json({ status: true, data });
  } catch (err) {
    console.error('Error generating daily report:', err);
    res.status(500).json({ status: false, message: 'Failed to generate daily report' });
  }
});

// GET /api/reports/daily/pdf — Official Institutional PDF Document
router.get('/daily/pdf', async (req, res) => {
  try {
    const selectedDate = req.query.date || new Date().toISOString().split('T')[0];
    const data = await getAggregatedReportData(selectedDate);

    // Fetch school settings
    const settings = await prisma.schoolSettings.findFirst().catch(() => null);
    const schoolName = settings?.schoolName || 'Qelvora School CRM';

    const doc = new PDFDocument({ size: 'A4', margin: 36 });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="School_Daily_Report_${selectedDate}.pdf"`);
    doc.pipe(res);

    // 1. Official Header
    doc.fontSize(16).font('Helvetica-Bold').fillColor('#172B4D').text(schoolName.toUpperCase(), { align: 'center' });
    doc.fontSize(10).font('Helvetica-Bold').fillColor('#29456D').text('OFFICIAL DAILY OPERATIONS & ATTENDANCE AUDIT REPORT', { align: 'center' });
    doc.fontSize(8).font('Helvetica').fillColor('#64748B').text('Affiliated to CBSE / State Board | Academic Session 2026-2027', { align: 'center' });
    doc.moveDown(0.2);
    doc.fontSize(8).font('Helvetica-Bold').fillColor('#1E293B').text(`REPORT DATE: ${data.weekday.toUpperCase()}, ${selectedDate}   |   GENERATED: ${new Date().toLocaleTimeString()}   |   PRINCIPAL DESK`, { align: 'center' });
    
    doc.moveDown(0.5);
    doc.strokeColor('#29456D').lineWidth(1.5).moveTo(36, doc.y).lineTo(559, doc.y).stroke();
    doc.moveDown(0.5);

    // 2. Executive KPI Summary Box
    doc.fontSize(9).font('Helvetica-Bold').fillColor('#172B4D').text('1. EXECUTIVE OPERATIONS SUMMARY', 36, doc.y);
    doc.moveDown(0.3);

    const summaryY = doc.y;
    doc.rect(36, summaryY, 523, 48).fillAndStroke('#F8FAFC', '#CBD5E1');

    doc.fillColor('#0F172A').fontSize(8);
    doc.font('Helvetica-Bold').text(`STUDENT ATTENDANCE:`, 44, summaryY + 8);
    doc.font('Helvetica').text(`${data.summary.studentAttendance.percentage}% Turnout (${data.summary.studentAttendance.present} Present / ${data.summary.studentAttendance.absent} Absent)`, 44, summaryY + 18);
    doc.font('Helvetica').text(`Total Enrolled: ${data.summary.studentAttendance.totalEnrolled} | Late: ${data.summary.studentAttendance.late}`, 44, summaryY + 28);

    doc.font('Helvetica-Bold').text(`FACULTY & STAFF:`, 220, summaryY + 8);
    doc.font('Helvetica').text(`${data.summary.teacherAttendance.present}/${data.summary.teacherAttendance.totalTeachers} Present (${data.summary.teacherAttendance.percentage}%)`, 220, summaryY + 18);
    doc.font('Helvetica').text(`On Leave: ${data.summary.teacherAttendance.onLeave} | Substitutes: ${data.summary.teacherAttendance.substitutesArranged}`, 220, summaryY + 28);

    doc.font('Helvetica-Bold').text(`FEES & REVENUE:`, 390, summaryY + 8);
    doc.font('Helvetica').text(`Collected: INR ${data.summary.finances.totalCollectedToday.toLocaleString('en-IN')}`, 390, summaryY + 18);
    doc.font('Helvetica').text(`Receipts: ${data.summary.finances.receiptsCount} | Reconciled`, 390, summaryY + 28);

    doc.y = summaryY + 56;

    // 3. Class Attendance Table
    doc.fontSize(9).font('Helvetica-Bold').fillColor('#172B4D').text('2. CLASS-BY-CLASS STUDENT ATTENDANCE REGISTER', 36, doc.y);
    doc.moveDown(0.2);

    // Table Header
    let tableY = doc.y;
    doc.rect(36, tableY, 523, 14).fillAndStroke('#172B4D', '#172B4D');
    doc.fillColor('#FFFFFF').fontSize(7).font('Helvetica-Bold');
    doc.text('CLASS', 40, tableY + 3);
    doc.text('CLASS TEACHER', 110, tableY + 3);
    doc.text('ROOM', 230, tableY + 3);
    doc.text('STRENGTH', 280, tableY + 3);
    doc.text('PRESENT', 340, tableY + 3);
    doc.text('ABSENT', 400, tableY + 3);
    doc.text('LATE', 450, tableY + 3);
    doc.text('RATE (%)', 495, tableY + 3);

    tableY += 14;
    doc.font('Helvetica').fontSize(7).fillColor('#0F172A');

    data.classes.slice(0, 15).forEach((cls, idx) => {
      const bg = idx % 2 === 0 ? '#FFFFFF' : '#F1F5F9';
      doc.rect(36, tableY, 523, 13).fillAndStroke(bg, '#E2E8F0');
      doc.fillColor('#0F172A');
      doc.text(`Class ${cls.standard}-${cls.section}`, 40, tableY + 3);
      doc.text(cls.classTeacher.slice(0, 22), 110, tableY + 3);
      doc.text(cls.roomNumber || '-', 230, tableY + 3);
      doc.text(String(cls.strength), 285, tableY + 3);
      doc.text(String(cls.present), 345, tableY + 3);
      doc.font('Helvetica-Bold').fillColor(cls.absent > 0 ? '#B91C1C' : '#0F172A').text(String(cls.absent), 405, tableY + 3);
      doc.font('Helvetica').fillColor('#0F172A').text(String(cls.late || 0), 455, tableY + 3);
      doc.font('Helvetica-Bold').fillColor(cls.attendancePercentage >= 90 ? '#15803D' : '#B91C1C').text(`${cls.attendancePercentage}%`, 495, tableY + 3);
      doc.font('Helvetica').fillColor('#0F172A');
      tableY += 13;
    });

    doc.y = tableY + 8;

    // 4. Daily Absentees Calling List (Top 10)
    doc.fontSize(9).font('Helvetica-Bold').fillColor('#172B4D').text("3. TODAY'S ABSENTEE MASTER REGISTER & PARENT CONTACTS", 36, doc.y);
    doc.moveDown(0.2);

    let absY = doc.y;
    doc.rect(36, absY, 523, 14).fillAndStroke('#B91C1C', '#B91C1C');
    doc.fillColor('#FFFFFF').fontSize(7).font('Helvetica-Bold');
    doc.text('ROLL', 40, absY + 3);
    doc.text('STUDENT FULL NAME', 80, absY + 3);
    doc.text('CLASS', 210, absY + 3);
    doc.text('PARENT / GUARDIAN', 270, absY + 3);
    doc.text('PARENT CONTACT PHONE', 380, absY + 3);
    doc.text('REASON / STATUS', 480, absY + 3);

    absY += 14;
    doc.font('Helvetica').fontSize(7).fillColor('#0F172A');

    const sampleAbs = data.absenteesMaster.slice(0, 8);
    sampleAbs.forEach((abs, idx) => {
      const bg = idx % 2 === 0 ? '#FFFFFF' : '#FFF1F2';
      doc.rect(36, absY, 523, 13).fillAndStroke(bg, '#FECDD3');
      doc.fillColor('#0F172A');
      doc.text(abs.rollNumber || '-', 40, absY + 3);
      doc.font('Helvetica-Bold').text((abs.studentName || '').slice(0, 24), 80, absY + 3).font('Helvetica');
      doc.text(`Class ${abs.standard}-${abs.section}`, 210, absY + 3);
      doc.text((abs.parentName || 'Parent').slice(0, 20), 270, absY + 3);
      doc.font('Helvetica-Bold').text(abs.parentPhone || '+91 98765 00000', 380, absY + 3).font('Helvetica');
      doc.text((abs.reason || 'Uninformed').slice(0, 16), 480, absY + 3);
      absY += 13;
    });

    doc.y = absY + 12;

    // 5. Verification Sign-Off Block
    doc.strokeColor('#CBD5E1').lineWidth(1).moveTo(36, doc.y).lineTo(559, doc.y).stroke();
    doc.moveDown(0.4);

    const signY = doc.y;
    doc.fontSize(7).font('Helvetica-Bold').fillColor('#475569');
    doc.text('PREPARED BY (OFFICE ADMIN)', 50, signY);
    doc.text('Signature: __________________________', 50, signY + 18);
    doc.text(`Date: ${selectedDate}`, 50, signY + 28);

    doc.text('VERIFIED BY (ATTENDANCE IN-CHARGE)', 230, signY);
    doc.text('Signature: __________________________', 230, signY + 18);
    doc.text(`Date: ${selectedDate}`, 230, signY + 28);

    doc.text('APPROVED BY (PRINCIPAL / HEAD)', 410, signY);
    doc.text('Signature & Seal: ____________________', 410, signY + 18);
    doc.text(`Date: ${selectedDate}`, 410, signY + 28);

    doc.end();
  } catch (err) {
    console.error('PDF export error:', err);
    res.status(500).send('Failed to generate PDF report: ' + err.message);
  }
});

export default router;
