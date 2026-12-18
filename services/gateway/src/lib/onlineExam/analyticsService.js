import { normalizeStd, normalizeSection, computeGrade } from './examLifecycleService.js';

function round2(val) {
  return Math.round((Number(val) || 0) * 100) / 100;
}

/**
 * Counts real active students eligible for an examination based on its assignments.
 * Zero dummy/hardcoded statistics.
 */
export async function countRegisteredStudentsForExam(prisma, exam) {
  const assignments = Array.isArray(exam.assignments) ? exam.assignments : [];

  const allActiveStudents = await prisma.student.findMany({
    where: { leftSchoolStatus: false },
    select: { id: true, studentId: true, standard: true, section: true }
  });

  if (assignments.length === 0) {
    const eStd = normalizeStd(exam.standard);
    const eSec = normalizeSection(exam.section);
    return allActiveStudents.filter(s => {
      const stdMatch = !eStd || eStd === 'all' || normalizeStd(s.standard) === eStd;
      const secMatch = !eSec || eSec === 'all' || normalizeSection(s.section) === eSec;
      return stdMatch && secMatch;
    }).length;
  }

  const matchedIds = new Set();
  for (const s of allActiveStudents) {
    const sStd = normalizeStd(s.standard);
    const sSec = normalizeSection(s.section);
    const isMatch = assignments.some(a => {
      if (a.studentId) return a.studentId === s.id || a.studentId === s.studentId;
      const aStd = normalizeStd(a.standard);
      const aSec = normalizeSection(a.section);
      return (!aStd || aStd === 'all' || aStd === sStd) && (!aSec || aSec === 'all' || aSec === sSec);
    });
    if (isMatch) matchedIds.add(s.id);
  }
  return matchedIds.size;
}

/**
 * Phase 11: Real DB-backed Examination Analytics
 */
export async function buildExamAnalytics(prisma, examId) {
  const exam = await prisma.onlineExam.findUnique({
    where: { id: examId },
    include: {
      assignments: true,
      questions: { orderBy: { orderIndex: 'asc' } }
    }
  });
  if (!exam) return null;

  const [registeredStudents, allAttempts] = await Promise.all([
    countRegisteredStudentsForExam(prisma, exam),
    prisma.onlineExamAttempt.findMany({
      where: { examId },
      include: { answers: true },
      orderBy: [{ scoreObtained: 'desc' }, { timeSpentSeconds: 'asc' }]
    })
  ]);

  const startedStudentIds = new Set();
  const completedStudentIds = new Set();
  const pendingSubmissionStudentIds = new Set();
  let pendingEvaluationsCount = 0;

  const evaluatedAttempts = [];
  const submittedOrEvaluatedAttempts = [];

  for (const att of allAttempts) {
    if (att.status === 'INVALIDATED') continue;
    if (att.status !== 'NOT_STARTED') startedStudentIds.add(att.studentId);
    if (att.status === 'IN_PROGRESS') pendingSubmissionStudentIds.add(att.studentId);
    if (att.status === 'EVALUATION_PENDING') {
      pendingEvaluationsCount++;
      completedStudentIds.add(att.studentId);
      submittedOrEvaluatedAttempts.push(att);
    }
    if (att.status === 'SUBMITTED' || att.status === 'AUTO_SUBMITTED' || att.status === 'EVALUATED') {
      completedStudentIds.add(att.studentId);
      submittedOrEvaluatedAttempts.push(att);
      if (att.status === 'EVALUATED') evaluatedAttempts.push(att);
    }
  }

  const startedCount = startedStudentIds.size;
  const completedCount = completedStudentIds.size;
  const pendingSubmissionsCount = pendingSubmissionStudentIds.size;
  const absentStudentsCount = Math.max(0, registeredStudents - startedCount);

  // Score metrics across evaluated attempts
  const scores = evaluatedAttempts.map(a => Number(a.scoreObtained || 0));
  const percentages = evaluatedAttempts.map(a => Number(a.percentage || 0));
  const passCount = evaluatedAttempts.filter(a => a.isPassed).length;
  const failCount = evaluatedAttempts.length - passCount;

  const averageMarks = scores.length > 0 ? round2(scores.reduce((a, b) => a + b, 0) / scores.length) : 0;
  const highestMarks = scores.length > 0 ? round2(Math.max(...scores)) : 0;
  const lowestMarks = scores.length > 0 ? round2(Math.min(...scores)) : 0;
  const averagePercentage = percentages.length > 0 ? round2(percentages.reduce((a, b) => a + b, 0) / percentages.length) : 0;
  const passPercentage = evaluatedAttempts.length > 0 ? round2((passCount / evaluatedAttempts.length) * 100) : 0;
  const failPercentage = evaluatedAttempts.length > 0 ? round2((failCount / evaluatedAttempts.length) * 100) : 0;

  // Score distribution buckets
  const distribution = {
    '0-20%': 0,
    '21-40%': 0,
    '41-60%': 0,
    '61-80%': 0,
    '81-100%': 0
  };
  for (const a of evaluatedAttempts) {
    const p = Number(a.percentage || 0);
    if (p <= 20) distribution['0-20%']++;
    else if (p <= 40) distribution['21-40%']++;
    else if (p <= 60) distribution['41-60%']++;
    else if (p <= 80) distribution['61-80%']++;
    else distribution['81-100%']++;
  }

  // Class-wise performance
  const classBuckets = new Map();
  for (const a of evaluatedAttempts) {
    const key = `${a.standard || exam.standard}${a.section ? ` - ${a.section}` : ''}`;
    if (!classBuckets.has(key)) {
      classBuckets.set(key, { classLabel: key, count: 0, passed: 0, totalScore: 0, totalPct: 0, highest: -Infinity, lowest: Infinity });
    }
    const b = classBuckets.get(key);
    b.count++;
    if (a.isPassed) b.passed++;
    b.totalScore += Number(a.scoreObtained || 0);
    b.totalPct += Number(a.percentage || 0);
    b.highest = Math.max(b.highest, Number(a.scoreObtained || 0));
    b.lowest = Math.min(b.lowest, Number(a.scoreObtained || 0));
  }
  const classWisePerformance = [...classBuckets.values()].map(b => ({
    classLabel: b.classLabel,
    studentsEvaluated: b.count,
    passCount: b.passed,
    passPercentage: b.count > 0 ? round2((b.passed / b.count) * 100) : 0,
    averageMarks: b.count > 0 ? round2(b.totalScore / b.count) : 0,
    averagePercentage: b.count > 0 ? round2(b.totalPct / b.count) : 0,
    highestMarks: b.count > 0 ? round2(b.highest) : 0,
    lowestMarks: b.count > 0 ? round2(b.lowest) : 0
  }));

  // Question-wise, Subject-wise & Difficulty-wise performance
  const qStatsMap = new Map();
  const diffStatsMap = new Map([
    ['EASY', { difficulty: 'EASY', questionCount: 0, totalAttempts: 0, correct: 0, totalMarksAwarded: 0, maxMarksTotal: 0 }],
    ['MEDIUM', { difficulty: 'MEDIUM', questionCount: 0, totalAttempts: 0, correct: 0, totalMarksAwarded: 0, maxMarksTotal: 0 }],
    ['HARD', { difficulty: 'HARD', questionCount: 0, totalAttempts: 0, correct: 0, totalMarksAwarded: 0, maxMarksTotal: 0 }]
  ]);
  const subjectStatsMap = new Map();

  for (const eq of exam.questions) {
    const snap = typeof eq.questionSnapshot === 'string' ? JSON.parse(eq.questionSnapshot) : (eq.questionSnapshot || {});
    const diff = String(snap.difficulty || 'MEDIUM').toUpperCase();
    const sub = String(snap.subject || exam.subject || 'General').trim();
    const maxM = Number(eq.marks ?? snap.marks ?? 1);

    qStatsMap.set(eq.questionId, {
      questionId: eq.questionId,
      questionText: String(snap.questionText || '').slice(0, 120),
      type: snap.type || 'SINGLE_CHOICE',
      subject: sub,
      difficulty: diff,
      maxMarks: maxM,
      totalAnswered: 0,
      correctAnswers: 0,
      incorrectAnswers: 0,
      unansweredCount: 0,
      totalMarksAwarded: 0
    });

    if (diffStatsMap.has(diff)) diffStatsMap.get(diff).questionCount++;
    if (!subjectStatsMap.has(sub)) {
      subjectStatsMap.set(sub, { subject: sub, questionCount: 0, totalAnswers: 0, correctAnswers: 0, earnedMarks: 0, possibleMarks: 0 });
    }
    subjectStatsMap.get(sub).questionCount++;
  }

  for (const att of submittedOrEvaluatedAttempts) {
    const ansByQ = new Map(att.answers.map(a => [a.questionId, a]));
    for (const [qId, qStat] of qStatsMap.entries()) {
      const ans = ansByQ.get(qId);
      const subStat = subjectStatsMap.get(qStat.subject);
      const diffStat = diffStatsMap.get(qStat.difficulty);

      if (subStat) subStat.possibleMarks += qStat.maxMarks;
      if (diffStat) diffStat.maxMarksTotal += qStat.maxMarks;

      if (!ans || !ans.isAnswered) {
        qStat.unansweredCount++;
        continue;
      }

      qStat.totalAnswered++;
      qStat.totalMarksAwarded += Number(ans.marksAwarded || 0);
      if (ans.isCorrect === true) qStat.correctAnswers++;
      else if (ans.isCorrect === false) qStat.incorrectAnswers++;

      if (subStat) {
        subStat.totalAnswers++;
        if (ans.isCorrect === true) subStat.correctAnswers++;
        subStat.earnedMarks += Math.max(0, Number(ans.marksAwarded || 0));
      }
      if (diffStat) {
        diffStat.totalAttempts++;
        if (ans.isCorrect === true) diffStat.correct++;
        diffStat.totalMarksAwarded += Math.max(0, Number(ans.marksAwarded || 0));
      }
    }
  }

  const questionAccuracy = [...qStatsMap.values()].map(qs => ({
    ...qs,
    accuracyPercent: qs.totalAnswered > 0 ? round2((qs.correctAnswers / qs.totalAnswered) * 100) : 0,
    averageMarks: qs.totalAnswered > 0 ? round2(qs.totalMarksAwarded / qs.totalAnswered) : 0
  }));

  const subjectWisePerformance = [...subjectStatsMap.values()].map(ss => ({
    subject: ss.subject,
    questionCount: ss.questionCount,
    totalAnswered: ss.totalAnswers,
    correctAnswers: ss.correctAnswers,
    accuracyPercent: ss.totalAnswers > 0 ? round2((ss.correctAnswers / ss.totalAnswers) * 100) : 0,
    averageScorePercent: ss.possibleMarks > 0 ? round2((ss.earnedMarks / ss.possibleMarks) * 100) : 0
  }));

  const difficultyWisePerformance = [...diffStatsMap.values()]
    .filter(ds => ds.questionCount > 0)
    .map(ds => ({
      difficulty: ds.difficulty,
      questionCount: ds.questionCount,
      totalAnswered: ds.totalAttempts,
      correctAnswers: ds.correct,
      accuracyPercent: ds.totalAttempts > 0 ? round2((ds.correct / ds.totalAttempts) * 100) : 0
    }));

  // Rank list includes evaluated AND evaluation-pending attempts so teachers can grade right from Results tab
  const rankList = submittedOrEvaluatedAttempts.map((a, idx) => ({
    rank: a.status === 'EVALUATED' ? idx + 1 : null,
    attemptId: a.id,
    studentId: a.studentId,
    studentName: a.studentName,
    standard: a.standard,
    section: a.section,
    rollNumber: a.rollNumber || '-',
    status: a.status,
    pendingSubjectiveCount: a.pendingSubjectiveCount || 0,
    scoreObtained: a.scoreObtained,
    graceMarks: a.graceMarks || 0,
    totalPossibleScore: a.totalPossibleScore,
    percentage: a.percentage,
    grade: a.grade || computeGrade(a.percentage, exam.gradingScale, a.isPassed),
    isPassed: a.isPassed,
    teacherRemarks: a.teacherRemarks || '',
    timeSpentSeconds: a.timeSpentSeconds,
    submitTime: a.submitTime,
    integrityViolationsCount: a.integrityViolationsCount
  }));

  return {
    exam: {
      id: exam.id,
      title: exam.title,
      examCode: exam.examCode,
      examType: exam.examType,
      subject: exam.subject,
      standard: exam.standard,
      section: exam.section,
      totalMarks: exam.totalMarks,
      passingMarks: exam.passingMarks,
      status: exam.status,
      workflowStage: exam.workflowStage,
      resultStatus: exam.resultStatus,
      resultReleaseMode: exam.resultReleaseMode,
      resultsPublishedAt: exam.resultsPublishedAt
    },
    summary: {
      registeredStudents,
      startedStudents: startedCount,
      completedStudents: completedCount,
      absentStudents: absentStudentsCount,
      pendingSubmissions: pendingSubmissionsCount,
      pendingEvaluations: pendingEvaluationsCount,
      evaluatedCount: evaluatedAttempts.length,
      passCount,
      failCount,
      passPercentage,
      failPercentage,
      averageMarks,
      highestMarks,
      lowestMarks,
      averagePercentage
    },
    totalAttempts: evaluatedAttempts.length,
    rankList,
    distribution,
    classWisePerformance,
    subjectWisePerformance,
    difficultyWisePerformance,
    questionAccuracy
  };
}

/**
 * Phase 11: Daily / Monthly / Academic-Year Institutional Reporting
 */
export async function getInstitutionalAnalyticsSummary(prisma, { period = 'academic_year', academicYear = null, standard = null, subject = null } = {}) {
  const now = new Date();
  let sinceDate = null;

  if (period === 'daily') {
    sinceDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  } else if (period === 'monthly') {
    sinceDate = new Date(now.getFullYear(), now.getMonth(), 1);
  }

  const examWhere = {
    status: { not: 'ARCHIVED' },
    ...(academicYear ? { academicYear } : {}),
    ...(standard && standard !== 'ALL' ? { standard } : {}),
    ...(subject && subject !== 'ALL' ? { subject } : {}),
    ...(sinceDate ? { startDateTime: { gte: sinceDate } } : {})
  };

  const exams = await prisma.onlineExam.findMany({
    where: examWhere,
    select: { id: true, title: true, standard: true, subject: true, status: true, workflowStage: true, resultStatus: true, totalMarks: true }
  });
  const examIds = exams.map(e => e.id);

  const attempts = examIds.length > 0
    ? await prisma.onlineExamAttempt.findMany({
        where: { examId: { in: examIds }, status: { not: 'INVALIDATED' } },
        select: { examId: true, studentId: true, standard: true, status: true, scoreObtained: true, totalPossibleScore: true, percentage: true, isPassed: true }
      })
    : [];

  const evaluated = attempts.filter(a => a.status === 'EVALUATED');
  const pendingEval = attempts.filter(a => a.status === 'EVALUATION_PENDING');
  const inProgress = attempts.filter(a => a.status === 'IN_PROGRESS');
  const passed = evaluated.filter(a => a.isPassed);

  const avgPercent = evaluated.length > 0
    ? round2(evaluated.reduce((acc, a) => acc + Number(a.percentage || 0), 0) / evaluated.length)
    : 0;
  const passRate = evaluated.length > 0
    ? round2((passed.length / evaluated.length) * 100)
    : 0;

  // Subject breakdown across exams
  const examMap = new Map(exams.map(e => [e.id, e]));
  const bySubject = new Map();
  const byClass = new Map();

  for (const a of evaluated) {
    const ex = examMap.get(a.examId);
    const sub = ex?.subject || 'General';
    const cls = a.standard || ex?.standard || 'General';

    if (!bySubject.has(sub)) bySubject.set(sub, { subject: sub, attempts: 0, passed: 0, totalPct: 0 });
    const sObj = bySubject.get(sub);
    sObj.attempts++;
    if (a.isPassed) sObj.passed++;
    sObj.totalPct += Number(a.percentage || 0);

    if (!byClass.has(cls)) byClass.set(cls, { standard: cls, attempts: 0, passed: 0, totalPct: 0 });
    const cObj = byClass.get(cls);
    cObj.attempts++;
    if (a.isPassed) cObj.passed++;
    cObj.totalPct += Number(a.percentage || 0);
  }

  return {
    period,
    academicYear: academicYear || 'ALL',
    totalExams: exams.length,
    liveExams: exams.filter(e => e.status === 'ACTIVE' || e.workflowStage === 'LIVE').length,
    publishedResultExams: exams.filter(e => e.resultStatus === 'RESULT_PUBLISHED').length,
    totalAttempts: attempts.length,
    evaluatedAttempts: evaluated.length,
    pendingEvaluations: pendingEval.length,
    activeInProgress: inProgress.length,
    averagePercentage: avgPercent,
    passPercentage: passRate,
    failPercentage: evaluated.length > 0 ? round2(100 - passRate) : 0,
    subjectPerformance: [...bySubject.values()].map(s => ({
      subject: s.subject,
      attempts: s.attempts,
      averagePercentage: s.attempts > 0 ? round2(s.totalPct / s.attempts) : 0,
      passPercentage: s.attempts > 0 ? round2((s.passed / s.attempts) * 100) : 0
    })),
    classPerformance: [...byClass.values()].map(c => ({
      standard: c.standard,
      attempts: c.attempts,
      averagePercentage: c.attempts > 0 ? round2(c.totalPct / c.attempts) : 0,
      passPercentage: c.attempts > 0 ? round2((c.passed / c.attempts) * 100) : 0
    }))
  };
}
