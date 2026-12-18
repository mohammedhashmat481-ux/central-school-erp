/**
 * 5x Live End-to-End Verification Suite
 * Verifies:
 *  - Class & Board specific chapter mapping (zero Class 8 fallback for Class 12th Science)
 *  - Pre-generation AI Requirement Analysis (analyzePaperRequirements + generateBlueprintPlan)
 *  - All 9 UI features from the user's screenshots across 5 LIVE Gemini API generations
 */
import assert from 'node:assert/strict';
import { config as loadEnv } from 'dotenv';
import { getChaptersForCurriculum } from '../src/lib/ai/curriculumChapters.js';
import {
  analyzePaperRequirements,
  generateBlueprintPlan,
  generateMultiSubjectPaper,
  resetAiRuntimeState
} from '../src/lib/ai/providers.js';

loadEnv({ path: './services/gateway/.env', override: true });
process.env.ENABLE_MOCK_AI = 'false';

console.log('=== PHASE A: Class & Board Chapter Catalog Verification ===');

const c12NeetPhy = getChaptersForCurriculum('Class 12th Science', 'Physics', 'NEET');
assert.equal(c12NeetPhy.grade, '12th');
assert.equal(c12NeetPhy.board, 'NEET');
assert.ok(c12NeetPhy.lessons.includes('Current Electricity'), '12th Science NEET Physics must include Current Electricity');
assert.ok(!c12NeetPhy.lessons.includes('Sound and Resonance'), '12th Science NEET Physics must NEVER show Class 8 chapters');
assert.ok(!c12NeetPhy.lessons.includes('Chemical Effects of Electric Current'), '12th Science NEET Physics must NEVER show Class 8 chapters');

const c12StatePhy = getChaptersForCurriculum('12th Science', 'Physics', 'State Board');
assert.equal(c12StatePhy.grade, '12th');
assert.equal(c12StatePhy.board, 'State Board');
assert.ok(c12StatePhy.lessons.some(c => c.includes('PUC II')), 'State Board 12th should return PUC II chapters');

const c12JeeMath = getChaptersForCurriculum('12th Science', 'Mathematics', 'JEE');
assert.equal(c12JeeMath.grade, '12th');
assert.equal(c12JeeMath.board, 'JEE');
assert.ok(c12JeeMath.lessons.includes('Differential Equations'));

const c10IcsePhy = getChaptersForCurriculum('10th', 'Physics', 'ICSE');
assert.equal(c10IcsePhy.grade, '10th');
assert.equal(c10IcsePhy.board, 'ICSE');
assert.ok(c10IcsePhy.lessons.includes('Calorimetry'));

const c11CbseChem = getChaptersForCurriculum('11th Science', 'Chemistry', 'CBSE');
assert.equal(c11CbseChem.grade, '11th');
assert.ok(c11CbseChem.lessons.includes('Chemical Bonding and Molecular Structure'));

const c8CbsePhy = getChaptersForCurriculum('8th', 'Physics', 'CBSE');
assert.equal(c8CbsePhy.grade, '8th');
assert.ok(c8CbsePhy.lessons.includes('Force and Pressure'));

console.log('CHAPTER_CATALOG_VERIFIED: 6/6 class+board mappings exact.\n');

console.log('=== PHASE B: 5 Full Live Real-Gemini End-to-End Paper Generation Tests ===');

const liveCases = [
  {
    name: 'Live Run 1: Class 12th Science NEET Physics (60M / 80m, Auto AI, 44/39/17% Mix, Numericals + No Theory)',
    config: {
      standard: '12th Science',
      syllabus: 'NEET',
      subjects: ['Physics'],
      chapters: {
        Physics: [
          'Electrostatics: Electric Charges and Fields',
          'Current Electricity'
        ]
      },
      pattern: 'NEET-Style Medical Entrance (MCQ)',
      totalMarks: 60,
      durationMinutes: 80,
      questionDistribution: { isAuto: true },
      difficulty: { easy: 44, medium: 39, hard: 17 },
      options: {
        includeAnswerKey: true,
        includeStepWiseSolutions: true,
        includeMarkingScheme: true,
        shuffleOptions: false,
        schoolName: 'nalanda pu college',
        paperTitle: 'Class 12th Science NEET Physics Evaluation'
      },
      teacherInstructions: 'Focus 50% on numericals. Avoid overly theoretical questions'
    },
    verify: (res) => {
      assert.equal(res.isMock, false);
      assert.equal(res.syllabus, 'NEET');
      assert.equal(res.requirementAnalysis.parsedFlags.numericalFocus, true);
      assert.equal(res.requirementAnalysis.parsedFlags.avoidTheoretical, true);
      assert.equal(res.requirementAnalysis.totalQuestions, 15);
      const qs = res.structuredData.allQuestions;
      assert.equal(qs.reduce((s, q) => s + q.marks, 0), 60);
      assert.ok(qs.every(q => ['Electrostatics: Electric Charges and Fields', 'Current Electricity'].includes(q.chapter)));
      assert.ok(res.paper.includes('NALANDA PU COLLEGE'));
      assert.ok(res.paper.includes('CLASS 12TH SCIENCE NEET PHYSICS EVALUATION'));
      assert.ok(res.answerKey.includes('OFFICIAL ANSWER KEY'));
      assert.ok(res.markingScheme.includes('OFFICIAL EVALUATION RUBRIC'));
    }
  },
  {
    name: 'Live Run 2: Multi-Subject NEET (Physics + Chemistry, 32M / 45m, Real-World Applications)',
    config: {
      standard: '12th Science',
      syllabus: 'NEET',
      subjects: ['Physics', 'Chemistry'],
      chapters: {
        Physics: ['Ray Optics and Optical Instruments'],
        Chemistry: ['Solutions', 'Electrochemistry']
      },
      pattern: 'NEET-Style Medical Entrance (MCQ)',
      totalMarks: 32,
      durationMinutes: 45,
      questionDistribution: { isAuto: true },
      difficulty: { easy: 30, medium: 50, hard: 20 },
      options: {
        includeAnswerKey: true,
        includeStepWiseSolutions: true,
        includeMarkingScheme: true,
        schoolName: 'Nalanda PU College',
        paperTitle: 'NEET Physics & Chemistry Sprint Test'
      },
      teacherInstructions: 'Include real-world application questions'
    },
    verify: (res) => {
      assert.equal(res.isMock, false);
      assert.equal(res.requirementAnalysis.parsedFlags.realWorldApplication, true);
      const qs = res.structuredData.allQuestions;
      assert.equal(qs.reduce((s, q) => s + q.marks, 0), 32);
      const phy = qs.filter(q => q.subject === 'Physics');
      const chem = qs.filter(q => q.subject === 'Chemistry');
      assert.ok(phy.length >= 1 && chem.length >= 1, 'Both Physics and Chemistry questions must be present');
      assert.ok(phy.every(q => q.chapter === 'Ray Optics and Optical Instruments'));
      assert.ok(chem.every(q => ['Solutions', 'Electrochemistry'].includes(q.chapter)));
    }
  },
  {
    name: 'Live Run 3: CBSE Class 12 Physics Custom Matrix (23M, Sections A-E, 2026 Board Sample Style)',
    config: {
      standard: '12th',
      syllabus: 'CBSE',
      subjects: ['Physics'],
      chapters: {
        Physics: ['Semiconductor Electronics: Materials, Devices and Simple Circuits']
      },
      pattern: 'Standard Custom Pattern',
      totalMarks: 23,
      durationMinutes: 60,
      questionDistribution: {
        mcq: { enabled: true, count: 4, marksPerQ: 1 },
        assertionReason: { enabled: false, count: 0, marksPerQ: 1 },
        fillInBlanks: { enabled: false, count: 0, marksPerQ: 1 },
        veryShort: { enabled: true, count: 2, marksPerQ: 2 },
        shortAnswer: { enabled: true, count: 2, marksPerQ: 3 },
        longAnswer: { enabled: true, count: 1, marksPerQ: 5 },
        numerical: { enabled: false, count: 0, marksPerQ: 3 },
        caseBased: { enabled: true, count: 1, marksPerQ: 4 }
      },
      difficulty: { easy: 30, medium: 50, hard: 20 },
      options: {
        includeAnswerKey: true,
        includeStepWiseSolutions: true,
        includeMarkingScheme: true,
        schoolName: 'Nalanda PU College',
        paperTitle: 'CBSE Class 12 Semiconductors Custom Paper'
      },
      teacherInstructions: 'Follow official 2026 Board sample paper style'
    },
    verify: (res) => {
      assert.equal(res.isMock, false);
      assert.equal(res.requirementAnalysis.parsedFlags.boardSampleStyle, true);
      assert.equal(res.requirementAnalysis.distributionMode, 'custom');
      const qs = res.structuredData.allQuestions;
      assert.equal(qs.reduce((s, q) => s + q.marks, 0), 23);
      assert.ok(qs.every(q => q.chapter === 'Semiconductor Electronics: Materials, Devices and Simple Circuits'));
    }
  },
  {
    name: 'Live Run 4: State Board 2nd PUC Biology (25M Diagnostic Test, Priority Chapters + Shuffle Options)',
    config: {
      standard: '12th Science',
      syllabus: 'State Board',
      subjects: ['Biology'],
      chapters: {
        Biology: [
          'Human Reproduction (PUC II - Ch 2)',
          'Molecular Basis of Inheritance (PUC II - Ch 5)'
        ]
      },
      pattern: 'Class Unit Diagnostic Test',
      totalMarks: 25,
      durationMinutes: 45,
      questionDistribution: { isAuto: true },
      difficulty: { easy: 40, medium: 40, hard: 20 },
      options: {
        includeAnswerKey: true,
        includeStepWiseSolutions: true,
        includeMarkingScheme: true,
        shuffleOptions: true,
        schoolName: 'Nalanda PU College',
        paperTitle: '2nd PUC Biology Diagnostic Test'
      },
      teacherInstructions: 'Prioritize Chapter 1 & 2 concepts'
    },
    verify: (res) => {
      assert.equal(res.isMock, false);
      assert.equal(res.syllabus, 'State Board');
      assert.equal(res.requirementAnalysis.parsedFlags.prioritizeEarlyChapters, true);
      assert.equal(res.requirementAnalysis.optionsApplied.shuffleOptions, true);
      const qs = res.structuredData.allQuestions;
      assert.equal(qs.reduce((s, q) => s + q.marks, 0), 25);
      assert.ok(qs.every(q => [
        'Human Reproduction (PUC II - Ch 2)',
        'Molecular Basis of Inheritance (PUC II - Ch 5)'
      ].includes(q.chapter)));
    }
  },
  {
    name: 'Live Run 5: ICSE Class 10 Physics (20M, Blueprint + Paper + Answer Key + Marking Scheme)',
    config: {
      standard: '10th',
      syllabus: 'ICSE',
      subjects: ['Physics'],
      chapters: {
        Physics: [
          'Force (Turning Forces & Uniform Circular Motion)',
          'Calorimetry'
        ]
      },
      pattern: 'Standard Custom Pattern',
      totalMarks: 20,
      durationMinutes: 40,
      questionDistribution: { isAuto: true },
      difficulty: { easy: 35, medium: 45, hard: 20 },
      options: {
        includeAnswerKey: true,
        includeStepWiseSolutions: true,
        includeMarkingScheme: true,
        schoolName: 'Nalanda PU College',
        paperTitle: 'ICSE Class 10 Physics Unit Evaluation'
      },
      teacherInstructions: 'Focus 50% on numericals'
    },
    verify: (res) => {
      assert.equal(res.isMock, false);
      assert.equal(res.syllabus, 'ICSE');
      const qs = res.structuredData.allQuestions;
      assert.equal(qs.reduce((s, q) => s + q.marks, 0), 20);
      assert.ok(qs.every(q => [
        'Force (Turning Forces & Uniform Circular Motion)',
        'Calorimetry'
      ].includes(q.chapter)));
      assert.ok(res.paper.includes('ICSE CLASS 10 PHYSICS UNIT EVALUATION'));
    }
  }
];

let livePassed = 0;
for (let i = 0; i < liveCases.length; i++) {
  resetAiRuntimeState();
  const tc = liveCases[i];
  const t0 = Date.now();
  // Verify pre-generation blueprint & analysis first
  const analysis = analyzePaperRequirements(tc.config);
  const blueprint = await generateBlueprintPlan({
    ...tc.config,
    distributionMode: tc.config.questionDistribution?.isAuto ? 'ai_auto' : 'custom'
  }, `live-user-${i + 1}`);
  assert.equal(blueprint.totalMarks, tc.config.totalMarks, 'Blueprint marks must match target');
  assert.ok(analysis.directives.length > 0, 'Pre-generation analysis must produce directives');

  const res = await generateMultiSubjectPaper(tc.config, `live-user-${i + 1}`);
  tc.verify(res);
  livePassed++;
  console.log(`PASS [${i + 1}/5] (${Date.now() - t0}ms) | ${tc.name}`);
  console.log(`  -> Provider: ${res.provider} (${res.model}) | Fallback: ${res.fallbackUsed} | Qs: ${res.structuredData.allQuestions.length} | Marks: ${res.structuredData.allQuestions.reduce((s, q) => s + q.marks, 0)}/${tc.config.totalMarks} | Chapters: ${[...new Set(res.structuredData.allQuestions.map(q => q.chapter))].join(', ')}`);
}

console.log(`\nALL_5_LIVE_END_TO_END_RUNS_PASSED (${livePassed}/5)`);
