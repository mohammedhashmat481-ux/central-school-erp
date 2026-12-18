/**
 * Academic Accuracy Engine & Intelligent Paper Quality Verification (Phases 1, 3, 7)
 * - Deterministic checks for:
 *   1. Class / Board / Subject / Chapter relevance
 *   2. Answer key validity & MCQ single-correct enforcement
 *   3. Answer key <-> explanation consistency & numerical result cross-check
 *   4. Duplicate & semantically similar question detection (Jaccard token + bigram similarity)
 *   5. Invented official PYQ / board claim detection
 *   6. Difficulty distribution alignment
 *   7. Total marks, section marks & subject distribution accuracy
 *   8. Formatting & distractor quality compliance
 * - Computes 7 independent quality scores without ever allowing a high average to hide a critical error.
 */

const STOP_WORDS = new Set([
  'the', 'is', 'are', 'was', 'were', 'of', 'in', 'to', 'for', 'on', 'at', 'by', 'with',
  'a', 'an', 'and', 'or', 'from', 'that', 'this', 'which', 'what', 'when', 'where', 'who',
  'how', 'if', 'it', 'its', 'be', 'as', 'into', 'following', 'given', 'find', 'calculate',
  'determine', 'value', 'correct', 'statement', 'question', 'option', 'below', 'between'
]);

const LETTERS = ['A', 'B', 'C', 'D'];

export function normalizeText(str = '') {
  return String(str || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9.\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeForSimilarity(text = '') {
  const words = normalizeText(text)
    .split(' ')
    .filter(w => w.length > 2 && !STOP_WORDS.has(w));
  const tokens = new Set(words);
  for (let i = 0; i < words.length - 1; i++) {
    tokens.add(`${words[i]}_${words[i + 1]}`);
  }
  return tokens;
}

export function jaccardSimilarity(setA, setB) {
  if (!setA.size || !setB.size) return 0;
  let intersection = 0;
  for (const t of setA) {
    if (setB.has(t)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

/**
 * Resolve an MCQ's correctAnswer to canonical letter 'A' | 'B' | 'C' | 'D'
 * Returns { valid, letter, reason }
 */
export function resolveMcqCorrectAnswer(question) {
  const options = Array.isArray(question.options) ? question.options.map(o => String(o || '').trim()) : [];
  if (options.length < 4) {
    return { valid: false, letter: null, reason: `MCQ must have 4 options (found ${options.length}).` };
  }

  // Check for placeholder or duplicate options
  const normOpts = options.map(o => normalizeText(o));
  const uniqueOpts = new Set(normOpts.filter(Boolean));
  if (uniqueOpts.size < 4) {
    return { valid: false, letter: null, reason: 'MCQ contains duplicate or empty options.' };
  }
  if (options.some(o => /^option\s*[a-d]$/i.test(o))) {
    return { valid: false, letter: null, reason: 'MCQ contains generic placeholder option text.' };
  }

  const rawAns = String(question.correctAnswer || '').trim();
  if (!rawAns) {
    return { valid: false, letter: null, reason: 'Missing correctAnswer in MCQ.' };
  }

  // Detect ambiguous multi-answer key unless question explicitly allows multiple answers
  const allowsMultiple = /more than one|multiple correct|select all|one or more/i.test(question.question || '');
  if (!allowsMultiple && /^\(?[A-Da-d]\)?\s*(?:,|and|&|\/)\s*\(?[A-Da-d]\)?$/i.test(rawAns)) {
    return { valid: false, letter: null, reason: `Multiple answers ("${rawAns}") given for single-correct MCQ.` };
  }

  // Direct letter match: "A", "(a)", "Option B", "B.", "B) 10 m/s"
  const directLetterMatch = rawAns.match(/^(?:option\s*)?\(?([A-Da-d])\)?(?:[\s).:-]|$)/i);
  if (directLetterMatch) {
    const letter = directLetterMatch[1].toUpperCase();
    // If trailing text is also present, verify it doesn't match a DIFFERENT option
    const trailing = rawAns.slice(directLetterMatch[0].length).trim();
    if (trailing.length >= 2) {
      const normTrailing = normalizeText(trailing);
      const exactIdx = normOpts.findIndex(o => o === normTrailing);
      if (exactIdx !== -1 && LETTERS[exactIdx] !== letter) {
        return {
          valid: false,
          letter: null,
          reason: `Answer key "${rawAns}" conflicts with option ${LETTERS[exactIdx]} ("${options[exactIdx]}").`
        };
      }
    }
    return { valid: true, letter, reason: null };
  }

  // Exact option text match
  const normAns = normalizeText(rawAns);
  const textMatchIdx = normOpts.findIndex(o => o === normAns);
  if (textMatchIdx !== -1) {
    return { valid: true, letter: LETTERS[textMatchIdx], reason: null };
  }

  return { valid: false, letter: null, reason: `MCQ correctAnswer "${rawAns}" does not match any of options A–D.` };
}

/**
 * Extract numeric tokens (including decimals & scientific notation like 2.5e-3) from text
 */
function extractNumbers(text = '') {
  const matches = String(text || '').match(/-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g);
  if (!matches) return [];
  return matches.map(Number).filter(n => Number.isFinite(n));
}

/**
 * Detect whether a question is a quantitative/numerical calculation problem
 */
export function isNumericalQuestion(q) {
  if (!q) return false;
  const typeLower = String(q.type || '').toLowerCase();
  if (typeLower.includes('numerical')) return true;
  const text = `${q.question || ''}`;
  const nums = extractNumbers(text);
  const hasCalcVerb = /\b(calculate|compute|find the|determine the|magnitude|ratio|value of|how much|how many|velocity|acceleration|current|resistance|voltage|capacitance|focal length|wavelength|frequency|molarity|molality|ph\b|enthalpy|pressure|volume|mass|force|energy|power|work done|charge|field|flux|potential|half-life)\b/i.test(text);
  return nums.length >= 2 && hasCalcVerb;
}

/**
 * Deterministic cross-check between MCQ answer letter and its explanation text
 */
function checkExplanationConsistency(q, resolvedLetter) {
  const exp = String(q.explanation || '');
  if (!exp || !resolvedLetter) return null;

  // Check if explanation explicitly declares a different option letter
  const explicitMatch = exp.match(/(?:correct\s+(?:answer|option)\s*(?:is|:)\s*|hence\s+option\s+)\(?([A-Da-d])\)?(?:\b|$)/i);
  if (explicitMatch) {
    const expLetter = explicitMatch[1].toUpperCase();
    if (expLetter !== resolvedLetter) {
      return `Explanation states option ${expLetter} while correctAnswer is ${resolvedLetter}.`;
    }
  }

  // Numerical final-value cross-check: if explanation ends with "= <number>" and exactly ONE option contains that number, it must be the declared answer!
  if (isNumericalQuestion(q) && Array.isArray(q.options) && q.options.length === 4) {
    const eqMatches = [...exp.matchAll(/=\s*(-?\d+(?:\.\d+)?)/g)];
    if (eqMatches.length > 0) {
      const finalVal = Number(eqMatches[eqMatches.length - 1][1]);
      if (Number.isFinite(finalVal)) {
        const matchingOptionIndices = [];
        q.options.forEach((opt, idx) => {
          const optNums = extractNumbers(opt);
          if (optNums.some(n => Math.abs(n - finalVal) <= Math.max(1e-6, Math.abs(finalVal) * 0.005))) {
            matchingOptionIndices.push(idx);
          }
        });
        const declaredIdx = LETTERS.indexOf(resolvedLetter);
        if (matchingOptionIndices.length === 1 && matchingOptionIndices[0] !== declaredIdx) {
          return `Numerical calculation ends at ${finalVal} (matches option ${LETTERS[matchingOptionIndices[0]]}), but correctAnswer is ${resolvedLetter}.`;
        }
      }
    }
  }

  return null;
}

/**
 * Detect invented official board / PYQ claims when no PYQ document was uploaded
 */
function hasFabricatedPyqClaim(q, hasUploadedPyq = false) {
  if (hasUploadedPyq) return false;
  const text = `${q.question || ''} ${q.explanation || ''}`;
  return /(?:\basked\s+in\s+(?:neet|jee|cbse|icse|puc|board)\s*20\d{2}|\[(?:neet|jee|cbse|icse|puc|aiims)\s*20\d{2}\]|\((?:neet|jee|cbse|icse|puc|board)\s*(?:pyq|20\d{2})\)|\bofficial\s+previous\s+year\s+question\s+from\s+20\d{2})/i.test(text);
}

/**
 * Detect duplicate and semantically similar questions across the full paper
 */
export function detectDuplicateQuestions(questions = [], similarityThreshold = 0.72) {
  const duplicates = [];
  const tokenSets = questions.map(q => tokenizeForSimilarity(q.question || ''));
  const normStems = questions.map(q => normalizeText(q.question || ''));

  for (let i = 0; i < questions.length; i++) {
    for (let j = i + 1; j < questions.length; j++) {
      const isExact = normStems[i] && normStems[i] === normStems[j];
      const sim = isExact ? 1.0 : jaccardSimilarity(tokenSets[i], tokenSets[j]);
      if (isExact || sim >= similarityThreshold) {
        duplicates.push({
          qIndex: j,
          qNumber: questions[j].qNumber || j + 1,
          duplicateOfIndex: i,
          duplicateOfQNumber: questions[i].qNumber || i + 1,
          similarity: Number(sim.toFixed(2)),
          reason: isExact ? 'Exact duplicate question' : `High semantic overlap (${Math.round(sim * 100)}%) with Q${questions[i].qNumber || i + 1}`
        });
        break; // Flag each duplicate question once
      }
    }
  }

  return duplicates;
}

/**
 * Run complete deterministic paper quality verification & compute independent 7-axis scores.
 */
export function verifyPaperQuality({
  questions = [],
  subjects = [],
  chapters = {},
  totalMarks = 80,
  syllabus = 'CBSE',
  difficulty = { easy: 30, medium: 50, hard: 20 },
  examBlueprint = null,
  hasUploadedPyq = false,
  teacherInstructions = '',
  externalNumericalIssues = []
}) {
  const criticalFailures = [];
  const warnings = [];
  const repairTargets = new Map(); // qIndex -> Set<reason>

  const flagCritical = (qIdx, qNum, code, message) => {
    criticalFailures.push({ qIndex: qIdx, qNumber: qNum, code, message });
    if (qIdx !== null && qIdx >= 0) {
      if (!repairTargets.has(qIdx)) repairTargets.set(qIdx, new Set());
      repairTargets.get(qIdx).add(`${code}: ${message}`);
    }
  };

  const flagWarning = (qIdx, qNum, code, message) => {
    warnings.push({ qIndex: qIdx, qNumber: qNum, code, message });
  };

  const totalQ = questions.length;
  if (totalQ === 0) {
    flagCritical(null, null, 'EMPTY_PAPER', 'Paper contains zero questions.');
  }

  // Flatten selected chapters by subject (normalized)
  const selectedChaptersBySubject = {};
  let allSelectedChaptersFlat = [];
  for (const subj of subjects) {
    const list = Array.isArray(chapters[subj]) ? chapters[subj].filter(Boolean) : [];
    selectedChaptersBySubject[subj] = list.map(c => ({ original: c, norm: normalizeText(c) }));
    allSelectedChaptersFlat = allSelectedChaptersFlat.concat(list);
  }

  let curriculumHits = 0;
  let answerValidCount = 0;
  let formatValidCount = 0;
  const coveredChapters = new Set();
  const diffCounts = { easy: 0, medium: 0, hard: 0 };
  const subjectCounts = {};
  subjects.forEach(s => { subjectCounts[s] = 0; });

  const isStrictObjectiveBoard = ['NEET'].includes(examBlueprint?.normalizedBoard || syllabus) &&
    !/subjective|descriptive|long answer/i.test(teacherInstructions || '');

  questions.forEach((q, idx) => {
    const qNum = q.qNumber || idx + 1;
    const subj = q.subject || subjects[0] || 'General';
    subjectCounts[subj] = (subjectCounts[subj] || 0) + 1;

    // 1. Curriculum & Chapter Relevance
    const allowedForSubj = selectedChaptersBySubject[subj] || [];
    const normQCh = normalizeText(q.chapter || '');
    if (allowedForSubj.length > 0) {
      const matched = allowedForSubj.find(c => c.norm === normQCh || c.norm.includes(normQCh) || normQCh.includes(c.norm));
      if (matched) {
        curriculumHits++;
        coveredChapters.add(matched.original);
      } else {
        flagCritical(idx, qNum, 'UNSELECTED_CHAPTER', `Question chapter "${q.chapter}" is outside selected chapters for ${subj}.`);
      }
    } else {
      curriculumHits++;
      if (q.chapter) coveredChapters.add(q.chapter);
    }

    // 2. Invented official board PYQ claims
    if (hasFabricatedPyqClaim(q, hasUploadedPyq)) {
      flagWarning(idx, qNum, 'INVENTED_PYQ_CLAIM', `Q${qNum} claims to be an official previous-year board question without an uploaded PYQ source.`);
      if (!repairTargets.has(idx)) repairTargets.set(idx, new Set());
      repairTargets.get(idx).add('INVENTED_PYQ_CLAIM: Remove fabricated official board year attribution.');
    }

    // 3. Answer Key & MCQ Single-Correct Integrity
    const isMcq = /mcq|assertion/i.test(q.type || '');
    let answerOk = true;
    if (isMcq) {
      const res = resolveMcqCorrectAnswer(q);
      if (!res.valid) {
        answerOk = false;
        flagCritical(idx, qNum, 'INVALID_MCQ_ANSWER', res.reason);
      } else {
        // Normalize clean letter onto question object
        q.correctAnswer = res.letter;
        const consistencyErr = checkExplanationConsistency(q, res.letter);
        if (consistencyErr) {
          answerOk = false;
          flagCritical(idx, qNum, 'ANSWER_EXPLANATION_MISMATCH', consistencyErr);
        }
      }
    } else {
      if (!q.correctAnswer || String(q.correctAnswer).trim().length < 2) {
        answerOk = false;
        flagCritical(idx, qNum, 'MISSING_ANSWER', `Q${qNum} is missing a valid answer key.`);
      }
    }
    if (answerOk) answerValidCount++;

    // 4. Formatting & Board Compliance
    let formatOk = true;
    if (!q.question || String(q.question).trim().length < 10) {
      formatOk = false;
      flagCritical(idx, qNum, 'SHORT_QUESTION', `Q${qNum} text is too short or incomplete.`);
    }
    if (!q.marks || Number(q.marks) < 1) {
      formatOk = false;
      flagCritical(idx, qNum, 'INVALID_MARKS', `Q${qNum} has invalid marks (${q.marks}).`);
    }
    if (isStrictObjectiveBoard && !isMcq) {
      formatOk = false;
      flagWarning(idx, qNum, 'BOARD_FORMAT_MISMATCH', `Q${qNum} (${q.type}) does not match NEET objective MCQ format.`);
    }
    if (formatOk) formatValidCount++;

    // 5. Difficulty Classification
    const dLower = String(q.difficulty || 'medium').toLowerCase();
    if (dLower.includes('easy')) diffCounts.easy++;
    else if (dLower.includes('hard')) diffCounts.hard++;
    else diffCounts.medium++;
  });

  // 6. Incorporate external numerical verifier failures (from targeted AI verification step)
  for (const numIssue of (externalNumericalIssues || [])) {
    const idx = typeof numIssue.qIndex === 'number' ? numIssue.qIndex : (numIssue.qNumber - 1);
    const qNum = numIssue.qNumber || idx + 1;
    flagCritical(idx, qNum, 'NUMERICAL_VERIFICATION_FAILED', numIssue.reason || 'Numerical calculation/answer verification failed.');
  }

  // 7. Duplicate & Semantic Similarity Check
  const duplicates = detectDuplicateQuestions(questions);
  for (const dup of duplicates) {
    flagCritical(dup.qIndex, dup.qNumber, 'DUPLICATE_QUESTION', dup.reason);
  }

  // 8. Total Marks & Subject Coverage Check
  const actualTotalMarks = questions.reduce((sum, q) => sum + (parseInt(q.marks, 10) || 0), 0);
  const marksDelta = Math.abs(actualTotalMarks - Number(totalMarks));
  if (marksDelta > 0) {
    flagCritical(null, null, 'MARKS_TOTAL_MISMATCH', `Total paper marks (${actualTotalMarks}) does not match target (${totalMarks}).`);
  }

  const missingSubjects = subjects.filter(s => (subjectCounts[s] || 0) === 0);
  if (missingSubjects.length > 0) {
    flagCritical(null, null, 'MISSING_SUBJECT', `No questions generated for selected subject(s): ${missingSubjects.join(', ')}.`);
  }

  // 9. Compute 7 Independent Scores (0-100 each)
  const curriculumRelevance = totalQ > 0 ? Math.round((curriculumHits / totalQ) * 100) : 0;
  const answerCorrectness = totalQ > 0
    ? Math.max(0, Math.round(((answerValidCount - (externalNumericalIssues?.length || 0)) / totalQ) * 100))
    : 0;

  // Chapter coverage: proportion of selected chapters represented (capped if more chapters than questions)
  const expectedCoverable = Math.min(allSelectedChaptersFlat.length, totalQ);
  const chapterCoverage = expectedCoverable > 0
    ? Math.min(100, Math.round((coveredChapters.size / expectedCoverable) * 100))
    : 100;

  const marksAccuracy = marksDelta === 0
    ? 100
    : Math.max(0, Math.round(100 - (marksDelta / Math.max(1, Number(totalMarks))) * 100));

  // Difficulty alignment: 100 minus average percentage deviation across Easy / Medium / Hard
  let difficultyDistribution = 100;
  if (totalQ > 0) {
    const actualEasyPct = (diffCounts.easy / totalQ) * 100;
    const actualMedPct = (diffCounts.medium / totalQ) * 100;
    const actualHardPct = (diffCounts.hard / totalQ) * 100;
    const avgDev = (
      Math.abs(actualEasyPct - Number(difficulty?.easy ?? 30)) +
      Math.abs(actualMedPct - Number(difficulty?.medium ?? 50)) +
      Math.abs(actualHardPct - Number(difficulty?.hard ?? 20))
    ) / 3;
    difficultyDistribution = Math.max(0, Math.round(100 - avgDev));
  }

  const questionUniqueness = totalQ > 0
    ? Math.max(0, Math.round(((totalQ - duplicates.length) / totalQ) * 100))
    : 100;

  const formattingCompliance = totalQ > 0 ? Math.round((formatValidCount / totalQ) * 100) : 0;

  const scores = {
    curriculumRelevance,
    answerCorrectness,
    chapterCoverage,
    marksAccuracy,
    difficultyDistribution,
    questionUniqueness,
    formattingCompliance
  };

  // Critical failures ALWAYS block publication regardless of average score
  const blockedForPublication = criticalFailures.length > 0;
  const verificationStatus = blockedForPublication
    ? 'NEEDS_REVIEW_BLOCKED'
    : (warnings.length > 0 ? 'REVIEW_RECOMMENDED' : 'VERIFIED_READY');

  const statusMessage = blockedForPublication
    ? `${criticalFailures.length} critical validation issue(s) detected — please review or regenerate flagged questions before printing.`
    : warnings.length > 0
      ? `Passed all critical automated checks (${warnings.length} advisory note${warnings.length > 1 ? 's' : ''}). Teacher review recommended before exam use.`
      : 'Passed all automated academic, marks, uniqueness & answer-key checks. Teacher review recommended prior to printing.';

  return {
    verificationStatus,
    statusMessage,
    readyForPublication: !blockedForPublication,
    blockedForPublication,
    scores,
    metrics: {
      totalQuestions: totalQ,
      actualTotalMarks,
      targetTotalMarks: Number(totalMarks),
      duplicateCount: duplicates.length,
      numericalCount: questions.filter(isNumericalQuestion).length,
      subjectDistribution: subjectCounts,
      difficultyActual: diffCounts,
      chaptersCovered: Array.from(coveredChapters)
    },
    criticalFailures,
    warnings,
    repairQuestionIndices: Array.from(repairTargets.keys()),
    repairReasonsByIndex: Object.fromEntries(
      Array.from(repairTargets.entries()).map(([k, v]) => [k, Array.from(v)])
    )
  };
}
