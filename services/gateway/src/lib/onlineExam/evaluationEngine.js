import {
  SUBJECTIVE_QUESTION_TYPES,
  computeGrade,
  writeExamAuditLog
} from './examLifecycleService.js';

function round2(val) {
  return Math.round((Number(val) || 0) * 100) / 100;
}

/**
 * Evaluates a single student answer against the immutable questionSnapshot.
 * Never trusts any score/correctness submitted by the frontend.
 */
export function evaluateSingleAnswer(snapshot, answer, exam) {
  const qType = String(snapshot?.type || 'SINGLE_CHOICE').toUpperCase();
  const qMarks = Number(snapshot?.marks ?? 1.0);
  const qNeg = exam.negativeMarking
    ? Number(snapshot?.negativeMarks ?? exam.negativeMarkValue ?? 0)
    : 0;

  // Subjective questions require teacher evaluation
  if (SUBJECTIVE_QUESTION_TYPES.has(qType)) {
    const hasText = Boolean(answer?.answerText && String(answer.answerText).trim().length > 0);
    if (answer?.isManualGraded) {
      const clamped = Math.max(0, Math.min(qMarks, Number(answer.marksAwarded) || 0));
      return {
        isSubjective: true,
        isPendingEvaluation: false,
        isAnswered: hasText || Boolean(answer.isAnswered),
        isCorrect: clamped >= qMarks * 0.5 && clamped > 0,
        marksAwarded: round2(clamped),
        earnedMarks: round2(clamped),
        negativeDeduction: 0
      };
    }
    return {
      isSubjective: true,
      isPendingEvaluation: true,
      isAnswered: hasText || Boolean(answer?.isAnswered),
      isCorrect: null,
      marksAwarded: 0,
      earnedMarks: 0,
      negativeDeduction: 0
    };
  }

  // Objective question evaluation
  if (qType === 'NUMERICAL') {
    const studentText = String(answer?.answerText ?? '').trim();
    if (!studentText) {
      return { isSubjective: false, isPendingEvaluation: false, isAnswered: false, isCorrect: null, marksAwarded: 0, earnedMarks: 0, negativeDeduction: 0 };
    }
    const stuVal = Number(studentText);
    const correctVal = Number(snapshot?.correctAnswerText);
    const tol = Number(snapshot?.answerTolerance ?? 0.001);
    const isCorrect = Number.isFinite(stuVal) && Number.isFinite(correctVal) && Math.abs(stuVal - correctVal) <= tol;
    return {
      isSubjective: false,
      isPendingEvaluation: false,
      isAnswered: true,
      isCorrect,
      marksAwarded: isCorrect ? round2(qMarks) : round2(-qNeg),
      earnedMarks: isCorrect ? round2(qMarks) : 0,
      negativeDeduction: isCorrect ? 0 : round2(qNeg)
    };
  }

  if (qType === 'FILL_IN_BLANK') {
    const studentText = String(answer?.answerText ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (!studentText) {
      return { isSubjective: false, isPendingEvaluation: false, isAnswered: false, isCorrect: null, marksAwarded: 0, earnedMarks: 0, negativeDeduction: 0 };
    }
    const accepted = String(snapshot?.correctAnswerText || '')
      .split('|')
      .map(s => s.trim().toLowerCase().replace(/\s+/g, ' '))
      .filter(Boolean);
    const isCorrect = accepted.includes(studentText);
    return {
      isSubjective: false,
      isPendingEvaluation: false,
      isAnswered: true,
      isCorrect,
      marksAwarded: isCorrect ? round2(qMarks) : round2(-qNeg),
      earnedMarks: isCorrect ? round2(qMarks) : 0,
      negativeDeduction: isCorrect ? 0 : round2(qNeg)
    };
  }

  if (qType === 'MATCH_FOLLOWING') {
    const pairs = Array.isArray(snapshot?.matchPairs) ? snapshot.matchPairs : [];
    const selections = answer?.matchSelections && typeof answer.matchSelections === 'object'
      ? answer.matchSelections
      : null;

    if (!selections || Object.keys(selections).length === 0) {
      return { isSubjective: false, isPendingEvaluation: false, isAnswered: false, isCorrect: null, marksAwarded: 0, earnedMarks: 0, negativeDeduction: 0 };
    }

    let matchedCount = 0;
    for (const pair of pairs) {
      const leftKey = String(pair.leftKey ?? pair.left ?? '');
      const expectedRight = String(pair.rightKey ?? pair.right ?? '').trim().toLowerCase();
      const chosenRight = String(selections[leftKey] ?? '').trim().toLowerCase();
      if (expectedRight && chosenRight === expectedRight) {
        matchedCount++;
      }
    }

    if (pairs.length > 0 && matchedCount === pairs.length) {
      return { isSubjective: false, isPendingEvaluation: false, isAnswered: true, isCorrect: true, marksAwarded: round2(qMarks), earnedMarks: round2(qMarks), negativeDeduction: 0 };
    }
    if (exam.allowPartialCredit && pairs.length > 0 && matchedCount > 0) {
      const partial = round2((matchedCount / pairs.length) * qMarks);
      return { isSubjective: false, isPendingEvaluation: false, isAnswered: true, isCorrect: false, marksAwarded: partial, earnedMarks: partial, negativeDeduction: 0 };
    }
    return {
      isSubjective: false,
      isPendingEvaluation: false,
      isAnswered: true,
      isCorrect: false,
      marksAwarded: round2(-qNeg),
      earnedMarks: 0,
      negativeDeduction: round2(qNeg)
    };
  }

  // Option-based objective questions: SINGLE_CHOICE, MULTIPLE_CHOICE, TRUE_FALSE, IMAGE_BASED
  const selected = Array.isArray(answer?.selectedOptionKeys) ? answer.selectedOptionKeys : [];
  if (selected.length === 0) {
    return { isSubjective: false, isPendingEvaluation: false, isAnswered: false, isCorrect: null, marksAwarded: 0, earnedMarks: 0, negativeDeduction: 0 };
  }

  const options = Array.isArray(snapshot?.options) ? snapshot.options : [];
  const correctKeys = options.filter(o => o.isCorrect).map(o => String(o.optionKey)).sort();
  const selSorted = [...selected].map(String).sort();

  if (qType === 'MULTIPLE_CHOICE') {
    const isExactMatch = selSorted.length === correctKeys.length && selSorted.every((val, i) => val === correctKeys[i]);
    if (isExactMatch) {
      return { isSubjective: false, isPendingEvaluation: false, isAnswered: true, isCorrect: true, marksAwarded: round2(qMarks), earnedMarks: round2(qMarks), negativeDeduction: 0 };
    }
    if (exam.allowPartialCredit && correctKeys.length > 0) {
      const hasWrongSelection = selSorted.some(k => !correctKeys.includes(k));
      if (!hasWrongSelection) {
        const matchedCount = selSorted.filter(k => correctKeys.includes(k)).length;
        const partial = round2((matchedCount / correctKeys.length) * qMarks);
        return { isSubjective: false, isPendingEvaluation: false, isAnswered: true, isCorrect: false, marksAwarded: partial, earnedMarks: partial, negativeDeduction: 0 };
      }
    }
    return {
      isSubjective: false,
      isPendingEvaluation: false,
      isAnswered: true,
      isCorrect: false,
      marksAwarded: round2(-qNeg),
      earnedMarks: 0,
      negativeDeduction: round2(qNeg)
    };
  }

  // SINGLE_CHOICE / TRUE_FALSE / IMAGE_BASED
  const isCorrect = selSorted.length === 1 && correctKeys.length === 1 && selSorted[0] === correctKeys[0];
  return {
    isSubjective: false,
    isPendingEvaluation: false,
    isAnswered: true,
    isCorrect,
    marksAwarded: isCorrect ? round2(qMarks) : round2(-qNeg),
    earnedMarks: isCorrect ? round2(qMarks) : 0,
    negativeDeduction: isCorrect ? 0 : round2(qNeg)
  };
}

/**
 * Authoritative Server Evaluation Engine (Phase 9)
 * Uses frozen questionSnapshot + batched Prisma $transaction (zero N+1 loops).
 * Total Score = Earned Marks - Applicable Negative Marks + Authorized Grace Marks
 */
export async function evaluateAttemptAuthoritatively(prisma, attemptId, { actor = null, isAutoSubmit = false } = {}) {
  const attempt = await prisma.onlineExamAttempt.findUnique({
    where: { id: attemptId },
    include: {
      exam: {
        include: {
          questions: { orderBy: { orderIndex: 'asc' } }
        }
      },
      answers: true
    }
  });

  if (!attempt) throw new Error('Attempt not found');
  const exam = attempt.exam;

  // Build snapshot lookup map
  const snapshotMap = new Map();
  let computedTotalPossible = 0;

  for (const eq of exam.questions) {
    const snap = typeof eq.questionSnapshot === 'string'
      ? JSON.parse(eq.questionSnapshot)
      : (eq.questionSnapshot || {});
    const effectiveMarks = Number(eq.marks ?? snap.marks ?? 1.0);
    const effectiveNeg = Number(eq.negativeMarks ?? snap.negativeMarks ?? exam.negativeMarkValue ?? 0);
    snapshotMap.set(eq.questionId, {
      ...snap,
      marks: effectiveMarks,
      negativeMarks: effectiveNeg
    });
    computedTotalPossible += effectiveMarks;
  }

  // Respect attempt's shuffledQuestionOrder subset if pool randomization was used
  const orderedIds = Array.isArray(attempt.shuffledQuestionOrder) && attempt.shuffledQuestionOrder.length > 0
    ? attempt.shuffledQuestionOrder
    : exam.questions.map(q => q.questionId);

  if (orderedIds.length > 0 && orderedIds.length < exam.questions.length) {
    computedTotalPossible = orderedIds.reduce((acc, qId) => acc + (snapshotMap.get(qId)?.marks || 0), 0);
  }

  const totalPossible = computedTotalPossible > 0 ? round2(computedTotalPossible) : round2(exam.totalMarks || 100);
  const answerByQId = new Map(attempt.answers.map(a => [a.questionId, a]));

  let earnedMarksTotal = 0;
  let negativeDeductionTotal = 0;
  let correctCount = 0;
  let incorrectCount = 0;
  let unansweredCount = 0;
  let answeredCount = 0;
  let pendingSubjectiveCount = 0;

  const now = new Date();
  const answerUpdateOps = [];

  for (const qId of orderedIds) {
    const snap = snapshotMap.get(qId);
    if (!snap) continue;
    const ans = answerByQId.get(qId);
    const evalRes = evaluateSingleAnswer(snap, ans, exam);

    if (evalRes.isAnswered) answeredCount++;
    else unansweredCount++;

    if (evalRes.isPendingEvaluation) {
      pendingSubjectiveCount++;
    } else if (evalRes.isAnswered) {
      if (evalRes.isCorrect === true) correctCount++;
      else if (evalRes.isCorrect === false) incorrectCount++;
    }

    earnedMarksTotal += evalRes.earnedMarks;
    negativeDeductionTotal += evalRes.negativeDeduction;

    if (ans) {
      answerUpdateOps.push(
        prisma.onlineAttemptAnswer.update({
          where: { id: ans.id },
          data: {
            isAnswered: evalRes.isAnswered,
            isCorrect: evalRes.isCorrect,
            marksAwarded: evalRes.marksAwarded,
            evaluatedAt: evalRes.isPendingEvaluation ? null : now
          }
        })
      );
    }
  }

  // Total Score = Earned Marks - Applicable Negative Marks + Authorized Grace Marks
  const grace = exam.allowGraceMarks ? Math.max(0, Number(attempt.graceMarks || 0)) : 0;
  const rawScore = round2(earnedMarksTotal - negativeDeductionTotal + grace);
  const scoreObtained = Math.min(totalPossible, rawScore);
  const percentage = totalPossible > 0 ? round2((scoreObtained / totalPossible) * 100) : 0;
  const isPassed = pendingSubjectiveCount === 0 && scoreObtained >= Number(exam.passingMarks || 0);
  const grade = pendingSubjectiveCount === 0
    ? computeGrade(percentage, exam.gradingScale, isPassed)
    : 'PENDING';

  const submitTime = attempt.submitTime || now;
  const timeSpentSeconds = attempt.startTime
    ? Math.max(0, Math.floor((submitTime.getTime() - new Date(attempt.startTime).getTime()) / 1000))
    : (attempt.timeSpentSeconds || 0);

  const nextStatus = pendingSubjectiveCount > 0 ? 'EVALUATION_PENDING' : 'EVALUATED';

  // Execute all answer updates + attempt summary atomically in one transaction
  const txResult = await prisma.$transaction([
    ...answerUpdateOps,
    prisma.onlineExamAttempt.update({
      where: { id: attempt.id },
      data: {
        status: nextStatus,
        submitTime,
        timeSpentSeconds,
        totalQuestions: orderedIds.length,
        answeredCount,
        correctCount,
        incorrectCount,
        unansweredCount,
        pendingSubjectiveCount,
        scoreObtained,
        totalPossibleScore: totalPossible,
        percentage,
        grade,
        isPassed,
        evaluatedBy: pendingSubjectiveCount === 0 ? (actor?.name || 'Automated Engine') : attempt.evaluatedBy,
        evaluatedAt: pendingSubjectiveCount === 0 ? now : null
      }
    })
  ]);

  const updatedAttempt = txResult[txResult.length - 1];

  return {
    attempt: updatedAttempt,
    breakdown: {
      earnedMarks: round2(earnedMarksTotal),
      negativeMarksDeducted: round2(negativeDeductionTotal),
      graceMarks: round2(grace),
      totalScore: scoreObtained,
      totalPossibleScore: totalPossible,
      percentage,
      grade,
      isPassed,
      pendingSubjectiveCount,
      isAutoSubmit
    }
  };
}

/**
 * Teacher/Admin Subjective Question Grading (Phase 9)
 * Supports partial marks, enforces 0 <= marks <= maxMarks, recalculates total,
 * supports optional authorized grace marks, and logs full audit record.
 */
export async function gradeSubjectiveAttempt(prisma, { attemptId, grades = [], graceMarks = null, teacherRemarks = null, user }) {
  const attempt = await prisma.onlineExamAttempt.findUnique({
    where: { id: attemptId },
    include: {
      exam: { include: { questions: true } },
      answers: true
    }
  });

  if (!attempt) {
    const err = new Error('Attempt not found');
    err.statusCode = 404;
    throw err;
  }

  if (attempt.status === 'IN_PROGRESS' || attempt.status === 'NOT_STARTED') {
    const err = new Error('Cannot grade an attempt that has not been submitted yet.');
    err.statusCode = 400;
    throw err;
  }

  if (attempt.exam.resultStatus === 'RESULT_PUBLISHED') {
    const err = new Error('Results for this examination are already published. Reopen/re-evaluate via audit override if authorized.');
    err.statusCode = 400;
    throw err;
  }

  const snapshotMap = new Map();
  for (const eq of attempt.exam.questions) {
    const snap = typeof eq.questionSnapshot === 'string'
      ? JSON.parse(eq.questionSnapshot)
      : (eq.questionSnapshot || {});
    snapshotMap.set(eq.questionId, {
      ...snap,
      marks: Number(eq.marks ?? snap.marks ?? 1.0)
    });
  }

  const answerMap = new Map(attempt.answers.map(a => [a.questionId, a]));
  const now = new Date();
  const ops = [];

  for (const g of grades) {
    const qId = g.questionId;
    const snap = snapshotMap.get(qId);
    if (!snap) {
      const err = new Error(`Question ${qId} does not belong to this examination.`);
      err.statusCode = 400;
      throw err;
    }

    const maxMarks = Number(snap.marks);
    const awarded = Number(g.marksAwarded);
    if (!Number.isFinite(awarded) || awarded < 0) {
      const err = new Error(`Marks for question ${qId} cannot be negative.`);
      err.statusCode = 400;
      throw err;
    }
    if (awarded > maxMarks + 0.0001) {
      const err = new Error(`Awarded marks (${awarded}) exceed maximum marks (${maxMarks}) for question ${qId}.`);
      err.statusCode = 400;
      throw err;
    }

    const existingAns = answerMap.get(qId);
    const isCorrect = awarded >= maxMarks * 0.5 && awarded > 0;
    if (existingAns) {
      ops.push(
        prisma.onlineAttemptAnswer.update({
          where: { id: existingAns.id },
          data: {
            marksAwarded: round2(awarded),
            isCorrect,
            isManualGraded: true,
            gradedBy: user?.name || user?.id || 'Teacher',
            teacherFeedback: g.feedback !== undefined ? String(g.feedback) : existingAns.teacherFeedback,
            evaluatedAt: now
          }
        })
      );
    } else {
      ops.push(
        prisma.onlineAttemptAnswer.create({
          data: {
            attemptId: attempt.id,
            questionId: qId,
            selectedOptionKeys: [],
            isAnswered: false,
            marksAwarded: round2(awarded),
            isCorrect,
            isManualGraded: true,
            gradedBy: user?.name || user?.id || 'Teacher',
            teacherFeedback: g.feedback ? String(g.feedback) : null,
            evaluatedAt: now
          }
        })
      );
    }
  }

  // Validate optional grace marks
  const extraAttemptData = {};
  if (graceMarks !== null && graceMarks !== undefined) {
    const gm = Number(graceMarks);
    if (!Number.isFinite(gm) || gm < 0) {
      const err = new Error('Grace marks must be a non-negative number.');
      err.statusCode = 400;
      throw err;
    }
    if (gm > 0 && !attempt.exam.allowGraceMarks) {
      const err = new Error('Grace marks are not enabled for this examination.');
      err.statusCode = 403;
      throw err;
    }
    extraAttemptData.graceMarks = round2(gm);
  }
  if (teacherRemarks !== null && teacherRemarks !== undefined) {
    extraAttemptData.teacherRemarks = String(teacherRemarks).trim();
  }

  if (ops.length > 0 || Object.keys(extraAttemptData).length > 0) {
    if (Object.keys(extraAttemptData).length > 0) {
      ops.push(
        prisma.onlineExamAttempt.update({
          where: { id: attempt.id },
          data: extraAttemptData
        })
      );
    }
    await prisma.$transaction(ops);
  }

  // Re-run authoritative total calculation
  const evalOut = await evaluateAttemptAuthoritatively(prisma, attempt.id, { actor: user });

  // Check if all submitted attempts for this exam are now fully evaluated
  const stillPending = await prisma.onlineExamAttempt.count({
    where: {
      examId: attempt.examId,
      status: 'EVALUATION_PENDING'
    }
  });
  if (stillPending === 0 && attempt.exam.resultStatus === 'EVALUATION_PENDING') {
    await prisma.onlineExam.update({
      where: { id: attempt.examId },
      data: {
        resultStatus: 'EVALUATION_COMPLETED',
        workflowStage: attempt.exam.workflowStage === 'EVALUATION' ? 'RESULT_READY' : attempt.exam.workflowStage
      }
    });
  }

  await writeExamAuditLog(prisma, {
    examId: attempt.examId,
    action: 'SUBJECTIVE_EVALUATION_GRADED',
    user,
    details: {
      attemptId: attempt.id,
      studentId: attempt.studentId,
      studentName: attempt.studentName,
      gradedCount: grades.length,
      graceMarks: extraAttemptData.graceMarks,
      newScore: evalOut.attempt.scoreObtained,
      pendingSubjectiveCount: evalOut.attempt.pendingSubjectiveCount
    }
  });

  return evalOut;
}
