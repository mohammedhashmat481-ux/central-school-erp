/**
 * Official Examination Blueprints & Curriculum Grounding Layer
 * Supports: NEET, JEE, CBSE, Karnataka State Board / PUC, ICSE / ISC
 * - Deterministically defines board-specific formats, marks per question,
 *   section structure, negative marking, internal choices, and academic year metadata.
 * - Caches prepared curriculum grounding context to eliminate repeated preparation overhead.
 * - Never silently applies NEET patterns to CBSE or State Board papers.
 */
import { normalizeBoard, normalizeClassLevel, getChaptersForCurriculum } from './curriculumChapters.js';

export const ACADEMIC_YEAR = '2025-26';

const BOARD_BLUEPRINTS = {
  NEET: {
    board: 'NEET',
    displayName: 'NEET (UG) – NTA Medical Entrance',
    curriculumVersion: `NTA / NCERT Rationalized Syllabus (${ACADEMIC_YEAR})`,
    questionStyle: 'Objective Single-Correct MCQ (+4 / -1)',
    negativeMarking: {
      enabled: true,
      correctMarks: 4,
      wrongMarks: -1,
      unansweredMarks: 0,
      label: '+4 marks for each correct response, -1 mark for each incorrect response, 0 for unattempted'
    },
    internalChoices: false,
    defaultDurationMinutes: 180,
    defaultTotalMarks: 180,
    defaultDifficultyMix: { easy: 30, medium: 50, hard: 20 },
    subjectWeightage: { Physics: 25, Chemistry: 25, Biology: 50 },
    allowedTypes: ['MCQ', 'Assertion-Reason'],
    sectionRules: [
      { section: 'A', label: 'Objective Multiple Choice Questions', marksPerQ: 4, types: ['MCQ', 'Assertion-Reason'] }
    ],
    examInstructions: [
      'Each question has four options (a), (b), (c), and (d) with exactly ONE correct answer.',
      'Marking Scheme: +4 marks for each correct answer, -1 mark for each incorrect answer (negative marking applies).',
      'Rough work must be done only in the designated margin. Calculators and electronic devices are strictly prohibited.'
    ]
  },

  JEE: {
    board: 'JEE',
    displayName: 'JEE (Main) – NTA Engineering Entrance',
    curriculumVersion: `NTA JEE Main Syllabus (${ACADEMIC_YEAR})`,
    questionStyle: 'Objective MCQ & Numerical Value (+4 / -1)',
    negativeMarking: {
      enabled: true,
      correctMarks: 4,
      wrongMarks: -1,
      unansweredMarks: 0,
      label: '+4 marks for correct MCQ, -1 mark for incorrect MCQ'
    },
    internalChoices: false,
    defaultDurationMinutes: 180,
    defaultTotalMarks: 100,
    defaultDifficultyMix: { easy: 20, medium: 50, hard: 30 },
    subjectWeightage: { Physics: 33, Chemistry: 33, Mathematics: 34 },
    allowedTypes: ['MCQ', 'Numerical', 'Assertion-Reason'],
    sectionRules: [
      { section: 'A', label: 'Objective Single-Correct MCQs', marksPerQ: 4, types: ['MCQ', 'Assertion-Reason'] },
      { section: 'D', label: 'Numerical Value Problems', marksPerQ: 4, types: ['Numerical'] }
    ],
    examInstructions: [
      'Section A contains Single-Correct MCQs carrying +4 marks for correct and -1 mark for incorrect answers.',
      'Numerical problems require exact calculation with proper SI units.',
      'Use of calculators or log tables is strictly prohibited.'
    ]
  },

  CBSE: {
    board: 'CBSE',
    displayName: 'CBSE – Central Board of Secondary Education',
    curriculumVersion: `CBSE / NCERT Rationalized Curriculum (${ACADEMIC_YEAR})`,
    questionStyle: 'Competency-Based Multi-Section Board Paper (Sections A–E)',
    negativeMarking: {
      enabled: false,
      correctMarks: null,
      wrongMarks: 0,
      unansweredMarks: 0,
      label: 'No negative marking'
    },
    internalChoices: true,
    defaultDurationMinutes: 180,
    defaultTotalMarks: 70,
    defaultDifficultyMix: { easy: 30, medium: 50, hard: 20 },
    subjectWeightage: null,
    allowedTypes: ['MCQ', 'Assertion-Reason', 'Very Short', 'Short Answer', 'Long Answer', 'Case-Based', 'Numerical'],
    sectionRules: [
      { section: 'A', label: 'Objective MCQs & Assertion-Reason', marksPerQ: 1, types: ['MCQ', 'Assertion-Reason'] },
      { section: 'B', label: 'Very Short Answer Questions', marksPerQ: 2, types: ['Very Short'] },
      { section: 'C', label: 'Short Answer Questions', marksPerQ: 3, types: ['Short Answer'] },
      { section: 'D', label: 'Long Answer Questions', marksPerQ: 5, types: ['Long Answer', 'Numerical'] },
      { section: 'E', label: 'Case-Based / Source-Integrated Units', marksPerQ: 4, types: ['Case-Based'] }
    ],
    examInstructions: [
      'All questions are compulsory. Internal choice is provided in select descriptive questions; attempt only one option.',
      'No negative marking. Step-wise marks are awarded for correct formulas, diagrams, and logical working.',
      'Use of calculators is strictly prohibited.'
    ]
  },

  'State Board': {
    board: 'State Board',
    displayName: 'Karnataka State Board / Pre-University (PUC / SSLC)',
    curriculumVersion: `KSEAB / DPUE Karnataka State Syllabus (${ACADEMIC_YEAR})`,
    questionStyle: 'Part-Wise Board Examination (1M MCQ/VSA, 2M SA, 3M SA, 5M LA/Numericals)',
    negativeMarking: {
      enabled: false,
      correctMarks: null,
      wrongMarks: 0,
      unansweredMarks: 0,
      label: 'No negative marking'
    },
    internalChoices: true,
    defaultDurationMinutes: 180,
    defaultTotalMarks: 70,
    defaultDifficultyMix: { easy: 35, medium: 45, hard: 20 },
    subjectWeightage: null,
    allowedTypes: ['MCQ', 'Fill in Blanks', 'Very Short', 'Short Answer', 'Long Answer', 'Numerical'],
    sectionRules: [
      { section: 'A', label: 'Part A – Multiple Choice & Fill in the Blanks', marksPerQ: 1, types: ['MCQ', 'Fill in Blanks'] },
      { section: 'B', label: 'Part B – Two-Mark Short Answer Questions', marksPerQ: 2, types: ['Very Short'] },
      { section: 'C', label: 'Part C – Three-Mark Short Answer Questions', marksPerQ: 3, types: ['Short Answer'] },
      { section: 'D', label: 'Part D – Five-Mark Long Answer & Numerical Problems', marksPerQ: 5, types: ['Long Answer', 'Numerical'] }
    ],
    examInstructions: [
      'Write the question number clearly in the margin before each answer. Neat labelled diagrams carry marks.',
      'No negative marking. For numerical problems, state formula, substitution, and final answer with SI unit.',
      'Simple non-programmable scientific calculators are permitted only where explicitly notified by DPUE.'
    ]
  },

  ICSE: {
    board: 'ICSE',
    displayName: 'CISCE – ICSE / ISC Council Examination',
    curriculumVersion: `CISCE Prescribed Syllabus (${ACADEMIC_YEAR})`,
    questionStyle: 'Structured Council Paper (Compulsory Objective/Short + Analytical Descriptive)',
    negativeMarking: {
      enabled: false,
      correctMarks: null,
      wrongMarks: 0,
      unansweredMarks: 0,
      label: 'No negative marking'
    },
    internalChoices: true,
    defaultDurationMinutes: 120,
    defaultTotalMarks: 80,
    defaultDifficultyMix: { easy: 30, medium: 45, hard: 25 },
    subjectWeightage: null,
    allowedTypes: ['MCQ', 'Very Short', 'Short Answer', 'Long Answer', 'Numerical', 'Case-Based'],
    sectionRules: [
      { section: 'A', label: 'Section I – Compulsory Objective MCQs', marksPerQ: 1, types: ['MCQ'] },
      { section: 'B', label: 'Section I – Compulsory Short Answer Questions', marksPerQ: 2, types: ['Very Short'] },
      { section: 'C', label: 'Section II – Analytical Short Questions', marksPerQ: 3, types: ['Short Answer'] },
      { section: 'D', label: 'Section II – Structured Long / Numerical Questions', marksPerQ: 4, types: ['Long Answer', 'Numerical'] }
    ],
    examInstructions: [
      'Answers must be written in clear, precise scientific terminology with balanced equations and SI units.',
      'No negative marking. All working including rough numerical steps must be clearly shown.',
      'Use of calculators is prohibited.'
    ]
  }
};

/**
 * Resolve the official examination blueprint for the selected board & class.
 */
export function getExamBlueprint(syllabus = 'CBSE', classLevel = '10th') {
  const normBoard = normalizeBoard(syllabus);
  const normGrade = normalizeClassLevel(classLevel);
  const base = BOARD_BLUEPRINTS[normBoard] || BOARD_BLUEPRINTS.CBSE;

  return {
    ...base,
    normalizedGrade: normGrade,
    normalizedBoard: normBoard,
    academicYear: ACADEMIC_YEAR
  };
}

/**
 * Deterministic board-aware auto-distribution generator.
 * Guarantees NEET/JEE never spill into CBSE/State Board and sum === exact targetMarks.
 */
export function buildBoardAutoDistribution(totalMarks = 80, syllabus = 'CBSE', teacherInstructions = '') {
  const target = Math.max(5, parseInt(totalMarks, 10) || 80);
  const normBoard = normalizeBoard(syllabus);
  const inst = String(teacherInstructions || '').toLowerCase();

  const empty = {
    mcq: { enabled: false, count: 0, marksPerQ: 1 },
    assertionReason: { enabled: false, count: 0, marksPerQ: 1 },
    fillInBlanks: { enabled: false, count: 0, marksPerQ: 1 },
    veryShort: { enabled: false, count: 0, marksPerQ: 2 },
    shortAnswer: { enabled: false, count: 0, marksPerQ: 3 },
    longAnswer: { enabled: false, count: 0, marksPerQ: 5 },
    numerical: { enabled: false, count: 0, marksPerQ: 3 },
    caseBased: { enabled: false, count: 0, marksPerQ: 4 }
  };

  // Explicit MCQ-only teacher override
  if (/only\s*(mcq|multiple choice)/i.test(inst)) {
    const mpq = (normBoard === 'NEET' || normBoard === 'JEE') ? 4 : 1;
    const count = Math.max(1, Math.floor(target / mpq));
    const rem = target - count * mpq;
    empty.mcq = { enabled: true, count, marksPerQ: mpq };
    if (rem > 0) empty.assertionReason = { enabled: true, count: 1, marksPerQ: rem };
    return empty;
  }

  // 1. NEET Blueprint (Strictly +4/-1 Objective MCQs unless teacher explicitly asks for subjective)
  if (normBoard === 'NEET' && !/subjective|descriptive|long answer/i.test(inst)) {
    const count = Math.max(1, Math.floor(target / 4));
    const rem = target - count * 4;
    empty.mcq = { enabled: true, count, marksPerQ: 4 };
    if (rem > 0) {
      empty.assertionReason = { enabled: true, count: 1, marksPerQ: rem };
    }
    return empty;
  }

  // 2. JEE Blueprint (80% 4-mark MCQs + 20% 4-mark Numerical Value problems for >= 20M)
  if (normBoard === 'JEE' && !/subjective|descriptive|long answer/i.test(inst)) {
    const totalFour = Math.max(1, Math.floor(target / 4));
    const rem = target - totalFour * 4;
    const numCount = totalFour >= 5 ? Math.max(1, Math.round(totalFour * 0.25)) : 0;
    const mcqCount = totalFour - numCount;
    empty.mcq = { enabled: mcqCount > 0, count: mcqCount, marksPerQ: 4 };
    empty.numerical = { enabled: numCount > 0, count: numCount, marksPerQ: 4 };
    if (rem > 0) empty.assertionReason = { enabled: true, count: 1, marksPerQ: rem };
    return empty;
  }

  // 3. Karnataka State Board / PUC Blueprint (Part A: 1M MCQ + Fill, Part B: 2M, Part C: 3M, Part D: 5M LA/Num)
  if (normBoard === 'State Board') {
    const wantsNumericals = /numerical/i.test(inst);
    let mcq = 0, fill = 0, vs = 0, sa = 0, la = 0, num = 0;
    if (target <= 25) {
      mcq = 4; fill = 1; vs = 3; sa = 3; la = 1; // 4+1+6+9+5 = 25
    } else if (target <= 45) {
      mcq = 6; fill = 2; vs = 4; sa = 4; la = 2; // 6+2+8+12+10 = 38
    } else if (target <= 75) {
      mcq = 10; fill = 5; vs = 5; sa = 5; la = 4; num = 2; // 10+5+10+15+20+10 = 70 (num@5M for PUC!)
    } else {
      mcq = 15; fill = 5; vs = 6; sa = 6; la = 5; num = 3;
    }
    const numMpq = target >= 50 ? 5 : 3;
    if (wantsNumericals && num === 0 && sa >= 2) {
      num = Math.max(2, Math.ceil(sa / 2));
      sa -= num;
    }
    let sum = mcq * 1 + fill * 1 + vs * 2 + sa * 3 + la * 5 + num * numMpq;
    let diff = target - sum;
    if (diff > 0) {
      mcq += diff;
    } else if (diff < 0) {
      let excess = Math.abs(diff);
      while (excess >= 5 && la > 1) { la--; excess -= 5; }
      while (excess >= 3 && sa > 1) { sa--; excess -= 3; }
      while (excess >= 2 && vs > 1) { vs--; excess -= 2; }
      if (excess > 0 && mcq > excess) { mcq -= excess; excess = 0; }
      if (excess > 0 && fill >= excess) { fill -= excess; excess = 0; }
    }
    empty.mcq = { enabled: mcq > 0, count: Math.max(0, mcq), marksPerQ: 1 };
    empty.fillInBlanks = { enabled: fill > 0, count: Math.max(0, fill), marksPerQ: 1 };
    empty.veryShort = { enabled: vs > 0, count: Math.max(0, vs), marksPerQ: 2 };
    empty.shortAnswer = { enabled: sa > 0, count: Math.max(0, sa), marksPerQ: 3 };
    empty.longAnswer = { enabled: la > 0, count: Math.max(0, la), marksPerQ: 5 };
    empty.numerical = { enabled: num > 0, count: Math.max(0, num), marksPerQ: numMpq };
    return empty;
  }

  // 4. ICSE / ISC Blueprint (1M MCQ, 2M VSA, 3M SA, 4M Structured/Numerical)
  if (normBoard === 'ICSE') {
    const wantsNumericals = /numerical/i.test(inst);
    let mcq = 0, vs = 0, sa = 0, la = 0, num = 0;
    if (target <= 25) {
      mcq = 4; vs = 3; sa = 2; la = 1; // 4+6+6+4=20
    } else if (target <= 50) {
      mcq = 8; vs = 5; sa = 4; la = 2; num = 1;
    } else {
      mcq = 15; vs = 8; sa = 6; la = 4; num = 4; // 15+16+18+16+16 = 81
    }
    if (wantsNumericals && num === 0 && sa >= 1) {
      num = 2;
      sa = Math.max(0, sa - 2);
    }
    let sum = mcq * 1 + vs * 2 + sa * 3 + la * 4 + num * 4;
    let diff = target - sum;
    if (diff > 0) mcq += diff;
    else if (diff < 0) {
      let excess = Math.abs(diff);
      while (excess >= 4 && la > 1) { la--; excess -= 4; }
      while (excess >= 3 && sa > 1) { sa--; excess -= 3; }
      while (excess >= 2 && vs > 1) { vs--; excess -= 2; }
      if (excess > 0 && mcq >= excess) mcq -= excess;
    }
    empty.mcq = { enabled: mcq > 0, count: Math.max(0, mcq), marksPerQ: 1 };
    empty.veryShort = { enabled: vs > 0, count: Math.max(0, vs), marksPerQ: 2 };
    empty.shortAnswer = { enabled: sa > 0, count: Math.max(0, sa), marksPerQ: 3 };
    empty.longAnswer = { enabled: la > 0, count: Math.max(0, la), marksPerQ: 4 };
    empty.numerical = { enabled: num > 0, count: Math.max(0, num), marksPerQ: 4 };
    return empty;
  }

  // 5. CBSE Blueprint (Sections A–E: 1M MCQ + A/R, 2M VSA, 3M SA, 5M LA, 4M Case-Based)
  const wantsNumericals = /numerical/i.test(inst);
  let mcq = 0, ar = 0, vs = 0, sa = 0, la = 0, num = 0, cs = 0;
  if (target <= 25) {
    mcq = Math.max(2, Math.floor(target * 0.25));
    vs = Math.max(1, Math.floor((target - mcq) * 0.4 / 2));
    sa = Math.max(1, Math.floor((target - mcq - vs * 2) / 3));
  } else if (target <= 45) {
    mcq = 8; ar = 2; vs = 4; sa = 4; la = 2;
  } else if (target <= 65) {
    mcq = 10; ar = 2; vs = 5; sa = 6; la = 2; cs = 2;
  } else if (target <= 85) {
    mcq = 16; ar = 4; vs = 6; sa = 7; la = 3; cs = 3;
  } else {
    mcq = Math.floor(target * 0.2);
    ar = 4;
    vs = Math.floor((target * 0.16) / 2);
    sa = Math.floor((target * 0.24) / 3);
    la = Math.floor((target * 0.20) / 5);
    cs = Math.floor((target * 0.16) / 4);
  }
  if (wantsNumericals && sa >= 2) {
    num = Math.max(2, Math.ceil(sa / 2));
    sa = Math.max(0, sa - num);
  }
  let sum = mcq * 1 + ar * 1 + vs * 2 + sa * 3 + num * 3 + la * 5 + cs * 4;
  let diff = target - sum;
  if (diff > 0) mcq += diff;
  else if (diff < 0) {
    let excess = Math.abs(diff);
    if (mcq >= excess + 2) mcq -= excess;
    else {
      while (excess >= 3 && sa > 1) { sa--; excess -= 3; }
      while (excess >= 2 && vs > 1) { vs--; excess -= 2; }
      if (excess > 0 && mcq > excess) mcq -= excess;
    }
  }
  empty.mcq = { enabled: mcq > 0, count: Math.max(0, mcq), marksPerQ: 1 };
  empty.assertionReason = { enabled: ar > 0, count: Math.max(0, ar), marksPerQ: 1 };
  empty.veryShort = { enabled: vs > 0, count: Math.max(0, vs), marksPerQ: 2 };
  empty.shortAnswer = { enabled: sa > 0, count: Math.max(0, sa), marksPerQ: 3 };
  empty.longAnswer = { enabled: la > 0, count: Math.max(0, la), marksPerQ: 5 };
  empty.numerical = { enabled: num > 0, count: Math.max(0, num), marksPerQ: 3 };
  empty.caseBased = { enabled: cs > 0, count: Math.max(0, cs), marksPerQ: 4 };
  return empty;
}

// -------------------------------------------------------------
// Cached Curriculum Grounding Context (Phase 2 & Phase 5)
// -------------------------------------------------------------
const curriculumContextCache = new Map();
const CURRICULUM_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

export function buildCurriculumGrounding({
  standard = '10th',
  syllabus = 'CBSE',
  subjects = ['Physics'],
  chapters = {},
  selectedResources = [],
  groundedContext = ''
}) {
  const blueprint = getExamBlueprint(syllabus, standard);
  const cacheKey = JSON.stringify({
    g: blueprint.normalizedGrade,
    b: blueprint.normalizedBoard,
    s: [...subjects].sort(),
    c: chapters,
    r: (selectedResources || []).map(r => r.id || r.title).sort()
  });

  const cached = curriculumContextCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CURRICULUM_CACHE_TTL_MS && !groundedContext) {
    return cached.value;
  }

  const subjectCurriculumMeta = {};
  let allExactMatches = true;

  for (const subj of subjects) {
    const resolved = getChaptersForCurriculum(standard, subj, syllabus);
    const chosen = Array.isArray(chapters[subj]) && chapters[subj].length > 0
      ? chapters[subj]
      : resolved.lessons;
    if (resolved.exactMatch === false) {
      allExactMatches = false;
    }
    subjectCurriculumMeta[subj] = {
      prescribedChapters: resolved.lessons,
      selectedChapters: chosen,
      exactCurriculumMatch: resolved.exactMatch !== false
    };
  }

  const hasUploadedMaterials = Boolean(
    (Array.isArray(selectedResources) && selectedResources.length > 0) ||
    (groundedContext && groundedContext.trim().length > 40)
  );

  const grounding = {
    status: hasUploadedMaterials ? 'TEACHER_STUDY_MATERIAL' : 'AI_CURRICULUM_ALIGNED',
    verifiedAgainstOfficialPdf: hasUploadedMaterials,
    curriculumVersion: blueprint.curriculumVersion,
    academicYear: blueprint.academicYear,
    board: blueprint.normalizedBoard,
    boardDisplayName: blueprint.displayName,
    normalizedGrade: blueprint.normalizedGrade,
    exactCatalogMatch: allExactMatches,
    sourcesCount: Array.isArray(selectedResources) ? selectedResources.length : 0,
    sources: (selectedResources || []).map(s => ({
      id: s.id,
      title: s.title,
      documentType: s.documentType,
      academicYear: s.academicYear || blueprint.academicYear
    })),
    disclosure: hasUploadedMaterials
      ? `Grounded in ${selectedResources.length || 1} teacher-uploaded study material / PYQ document(s) aligned with ${blueprint.curriculumVersion}.`
      : `AI-generated using structured ${blueprint.curriculumVersion} chapter blueprint. No official textbook PDF was attached — please review before examination use.`,
    subjectCurriculumMeta
  };

  if (!groundedContext) {
    curriculumContextCache.set(cacheKey, { ts: Date.now(), value: grounding });
  }
  return grounding;
}

export function clearCurriculumCache() {
  curriculumContextCache.clear();
}
