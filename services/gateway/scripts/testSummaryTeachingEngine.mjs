/**
 * Phase 10 Comprehensive Test Suite for QELVORA AI Summary Generator
 * Tests all 10 required scenarios live on Free-Tier Gemini + deterministic unit checks:
 *  1. Class 10 Physics (Easy Explanation)
 *  2. Class 11 Physics (Step-by-Step Learning)
 *  3. Class 12 Physics (Exam Preparation)
 *  4. Class 12 Chemistry (Easy Explanation)
 *  5. Class 12 Biology (Easy Explanation)
 *  6. Mathematics Numerical Explanations (Numerical Explanation mode)
 *  7. Long PDF Chapter Summary (multi-section + unreadable page warning, 100% readable coverage)
 *  8. Short Textbook Paragraph + Interactive Follow-Up Tutor (simpler + quiz_me keeping context)
 *  9. Difficult Scientific Terminology (glossary + simple English readability)
 * 10. Gemini Free-Tier 429 Rate-Limit & 503 Handling (retries, backoff, fallback, no mock/paid switch)
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { config as loadEnv } from 'dotenv';
import {
  generateTopicSummary,
  answerSummaryFollowUp,
  storeExtractedPdfSession,
  resetSummaryRuntimeState
} from '../src/lib/ai/summaryGenerator.js';

loadEnv({ path: './services/gateway/.env', override: true });

const metricsLog = [];

async function runLiveCase(num, label, params, assertions) {
  resetSummaryRuntimeState();
  const t0 = Date.now();
  const res = await generateTopicSummary({ ...params, skipDbSave: true });
  const ms = Date.now() - t0;

  assert.equal(res.success, true);
  assert.equal(res.provider, 'gemini', 'Must use free Gemini provider, never fake mock');
  assert.ok(res.summary && res.summary.length > 350, 'Summary must be thorough and not overly short');
  assert.ok(res.sessionId, 'Must return sessionId for interactive follow-ups');
  assert.equal(res.metrics.hasRawLatexLeak, false, 'Must not leak raw LaTeX like \\frac or $$ into student view');

  if (assertions) await assertions(res);

  const row = {
    test: num,
    label,
    ms,
    model: res.model,
    fallbackUsed: res.fallbackUsed,
    mode: res.mode,
    words: res.metrics.wordCount,
    avgWordsPerSentence: res.metrics.avgWordsPerSentence,
    readability: res.metrics.readabilityLevel,
    headings: res.metrics.headingsCount,
    steps: res.metrics.numberedStepsCount,
    formulas: res.metrics.formulaBlocksCount,
    sectionsProcessed: res.sectionsProcessed,
    sourceCoveragePct: res.sourceCoveragePercent,
    sourceKeywordCoveragePct: res.metrics.sourceKeywordCoveragePct,
    apiCalls: res.apiUsage?.calls || 1,
    inputTokens: res.apiUsage?.inputTokens || 0,
    outputTokens: res.apiUsage?.outputTokens || 0
  };
  metricsLog.push(row);
  console.log(
    `PASS [${num}/10] (${ms}ms) ${label} | ${row.model} | ${row.words}w | ${row.avgWordsPerSentence} w/s (${row.readability}) | steps=${row.steps} formulas=${row.formulas} calls=${row.apiCalls}`
  );
  return res;
}

// 1. Class 10 Physics
await runLiveCase(
  1,
  'Class 10 Physics (Ohm’s Law & Electricity – Easy Explanation)',
  {
    standard: '10th',
    board: 'CBSE',
    subject: 'Physics',
    topic: "Electricity and Ohm's Law",
    style: 'Easy Explanation'
  },
  (res) => {
    const lower = res.summary.toLowerCase();
    assert.ok(lower.includes('volt') || lower.includes('ampere') || lower.includes('ohm'), 'Must include SI units');
    assert.ok(res.metrics.numberedStepsCount >= 3, 'Must include step-by-step explanation');
    assert.ok(res.metrics.formulaBlocksCount >= 1, 'Physics summary must display formulas separately');
  }
);

// 2. Class 11 Physics
await runLiveCase(
  2,
  'Class 11 Physics (Laws of Motion – Step-by-Step Learning)',
  {
    standard: '11th',
    board: 'CBSE',
    subject: 'Physics',
    topic: 'Newton’s Laws of Motion and Inertia',
    style: 'Step-by-Step Learning'
  },
  (res) => {
    const lower = res.summary.toLowerCase();
    assert.ok(lower.includes('inertia') && (lower.includes('newton') || lower.includes('force')), 'Must cover Newton laws & inertia');
    assert.ok(res.metrics.numberedStepsCount >= 3, 'Must explain step by step');
  }
);

// 3. Class 12 Physics
await runLiveCase(
  3,
  'Class 12 Physics (Current Electricity – Exam Preparation)',
  {
    standard: '12th',
    board: 'Karnataka State Board',
    subject: 'Physics',
    topic: 'Current Electricity and Drift Velocity',
    style: 'Exam Preparation'
  },
  (res) => {
    const lower = res.summary.toLowerCase();
    assert.ok(lower.includes('drift velocity'), 'Must explain drift velocity');
    assert.ok(lower.includes('question') || lower.includes('exam') || lower.includes('mark'), 'Exam Preparation mode must include exam focus');
  }
);

// 4. Class 12 Chemistry
await runLiveCase(
  4,
  'Class 12 Chemistry (Electrochemistry – Easy Explanation)',
  {
    standard: '12th',
    board: 'CBSE',
    subject: 'Chemistry',
    topic: 'Electrochemistry: Galvanic Cell and Nernst Equation',
    style: 'Easy Explanation'
  },
  (res) => {
    const lower = res.summary.toLowerCase();
    assert.ok(lower.includes('anode') && lower.includes('cathode'), 'Must explain anode and cathode');
    assert.ok(lower.includes('oxidation') || lower.includes('reduction'), 'Must explain redox in simple English');
  }
);

// 5. Class 12 Biology
await runLiveCase(
  5,
  'Class 12 Biology (DNA Replication – Easy Explanation)',
  {
    standard: '12th',
    board: 'NEET',
    subject: 'Biology',
    topic: 'Molecular Basis of Inheritance: DNA Replication',
    style: 'Easy Explanation'
  },
  (res) => {
    const lower = res.summary.toLowerCase();
    assert.ok(lower.includes('dna polymerase') || lower.includes('helicase'), 'Must cover key enzymes accurately');
    assert.ok(res.metrics.numberedStepsCount >= 3, 'Biology process must be explained in numbered sequence');
  }
);

// 6. Mathematics Numerical Explanations
await runLiveCase(
  6,
  'Class 10 Mathematics (Quadratic Equations – Numerical Explanation)',
  {
    standard: '10th',
    board: 'CBSE',
    subject: 'Mathematics',
    topic: 'Solving Quadratic Equations by Formula and Factorization',
    style: 'Numerical Explanation'
  },
  (res) => {
    const lower = res.summary.toLowerCase();
    assert.ok(lower.includes('step 1') && lower.includes('step 2'), 'Must show step-by-step solved numericals');
    assert.ok(lower.includes('discriminant') || lower.includes('b²') || lower.includes('4ac'), 'Must include quadratic formula');
  }
);

// 7. Long Multi-Section PDF Chapter Summary (with 1 unreadable scanned page!)
{
  resetSummaryRuntimeState();
  const filler = (heading, topicFact, page) =>
    `${heading}\n\n` +
    Array.from({ length: 12 }, (_, k) =>
      `Paragraph ${k + 1} on page ${page}: ${topicFact} In school examinations, students must understand how ${heading.toLowerCase()} works in everyday devices, laboratory experiments, and standard SI measurement problems.`
    ).join('\n\n');

  const syntheticLongPdfPages = [
    { pageNumber: 1, heading: '1. Electric Charge and Coulomb Law', text: filler('Electric Charge and Coulomb Law', 'Like charges repel and unlike charges attract. Coulomb law gives force F = k q1 q2 / r^2 where k = 9 x 10^9 N m^2 C^-2.', 1) },
    { pageNumber: 2, heading: '2. Electric Field and Field Lines', text: filler('Electric Field and Field Lines', 'Electric field E = F / q is force per unit positive test charge with SI unit N/C. Field lines never intersect each other.', 2) },
    { pageNumber: 3, heading: '3. Electric Dipole and Torque', text: filler('Electric Dipole and Torque', 'An electric dipole consists of equal and opposite charges +q and -q separated by distance 2a. Dipole moment p = q * 2a.', 3) },
    { pageNumber: 4, heading: '4. Electric Flux and Gauss Law', text: filler('Electric Flux and Gauss Law', 'Gauss law states that total electric flux through a closed surface equals enclosed charge divided by permittivity epsilon_0.', 4) },
    { pageNumber: 5, heading: '5. Scanned Diagram Page', text: '' }, // Unreadable scanned page!
    { pageNumber: 6, heading: '6. Electrostatic Potential and Capacitance', text: filler('Electrostatic Potential and Capacitance', 'Capacitance C = Q / V is measured in Farad (F). For a parallel plate capacitor C = epsilon_0 * A / d.', 6) },
    { pageNumber: 7, heading: '7. Capacitors in Series and Parallel', text: filler('Capacitors in Series and Parallel', 'In parallel C_eq = C1 + C2; in series 1/C_eq = 1/C1 + 1/C2. Energy stored in a capacitor is U = 1/2 C V^2.', 7) }
  ];

  const uploaded = storeExtractedPdfSession({
    title: 'Class 12 Physics Chapter 1-2 Electrostatics Complete',
    pages: syntheticLongPdfPages,
    totalPages: 7,
    isScanned: false
  });
  assert.deepEqual(uploaded.unreadablePages, [5], 'Must detect unreadable page 5');

  const t0 = Date.now();
  const res = await generateTopicSummary({
    standard: '12th',
    board: 'CBSE',
    subject: 'Physics',
    topic: 'Electrostatics Complete Chapter',
    style: 'Detailed Notes',
    uploadedDocId: uploaded.id,
    skipDbSave: true
  });
  const ms = Date.now() - t0;

  assert.ok(res.sectionsProcessed >= 2, `Long PDF must be split into multiple sections (got ${res.sectionsProcessed})`);
  assert.equal(res.pagesRead, 6, 'Must read all 6 readable pages');
  assert.equal(res.sourceCoveragePercent, 100, 'Must cover 100% of readable chapter text');
  assert.ok(res.extractionWarnings.some(w => w.includes('5')), 'Must warn student that page 5 was unreadable');
  assert.ok(res.summary.toLowerCase().includes('coulomb') && res.summary.toLowerCase().includes('capacit'), 'Must cover BOTH beginning (Coulomb) AND end (Capacitance) of long PDF');

  metricsLog.push({
    test: 7,
    label: 'Long 7-Page PDF Chapter Summary (Multi-Section + Unreadable Page Warning)',
    ms,
    model: res.model,
    fallbackUsed: res.fallbackUsed,
    mode: res.mode,
    words: res.metrics.wordCount,
    avgWordsPerSentence: res.metrics.avgWordsPerSentence,
    readability: res.metrics.readabilityLevel,
    headings: res.metrics.headingsCount,
    steps: res.metrics.numberedStepsCount,
    formulas: res.metrics.formulaBlocksCount,
    sectionsProcessed: res.sectionsProcessed,
    sourceCoveragePct: res.sourceCoveragePercent,
    sourceKeywordCoveragePct: res.metrics.sourceKeywordCoveragePct,
    apiCalls: res.apiUsage?.calls || 1,
    inputTokens: res.apiUsage?.inputTokens || 0,
    outputTokens: res.apiUsage?.outputTokens || 0
  });
  console.log(
    `PASS [7/10] (${ms}ms) Long 7-Page PDF (sections=${res.sectionsProcessed}, pages=${res.pagesRead}, coverage=${res.sourceCoveragePercent}%, warned page 5) | ${res.metrics.wordCount}w`
  );
}

// 8. Short Textbook Paragraph + Interactive ChatGPT-Like Follow-Up Learning (retains context!)
{
  const textbookPara = `Photosynthesis is a physicochemical autotrophic biochemical process by which photoautotrophs synthesize organic carbohydrates (glucose) from inorganic precursors carbon dioxide and water utilizing solar electromagnetic radiation absorbed by chlorophyll pigments localized in thylakoid membranes of chloroplasts, releasing molecular dioxygen as a byproduct.`;

  const res = await runLiveCase(
    8,
    'Short Dense Textbook Paragraph (Photosynthesis) + Follow-Up Tutor',
    {
      standard: '10th',
      board: 'CBSE',
      subject: 'Biology',
      topic: 'Photosynthesis',
      style: 'Easy Explanation',
      pastedText: textbookPara
    },
    async (summaryRes) => {
      const lower = summaryRes.summary.toLowerCase();
      assert.ok(lower.includes('sunlight') && lower.includes('glucose') && lower.includes('oxygen'), 'Must explain photosynthesis in simple words');
      // Test interactive follow-up WITHOUT re-uploading paragraph
      const f1 = await answerSummaryFollowUp({ sessionId: summaryRes.sessionId, action: 'another_example' });
      assert.equal(f1.success, true);
      assert.ok(f1.answer.length > 80);

      const f2 = await answerSummaryFollowUp({ sessionId: summaryRes.sessionId, action: 'quiz_me' });
      assert.equal(f2.success, true);
      assert.ok(f2.answer.toLowerCase().includes('answer'), 'Quiz follow-up should include answer check');
      console.log(`  -> Interactive Follow-Ups Verified: another_example (${f1.timings.totalMs}ms), quiz_me (${f2.timings.totalMs}ms)`);
    }
  );
  assert.ok(res.sessionId);
}

// 9. Difficult Scientific Terminology
await runLiveCase(
  9,
  'Difficult Scientific Terminology (Electromagnetic Induction & Lenz’s Law)',
  {
    standard: '12th',
    board: 'CBSE',
    subject: 'Physics',
    topic: "Electromagnetic Induction, Magnetic Flux and Lenz's Law",
    style: 'Easy Explanation'
  },
  (res) => {
    const lower = res.summary.toLowerCase();
    assert.ok(lower.includes('difficult words') || lower.includes('glossary') || lower.includes('flux'), 'Must explain difficult terminology simply');
    assert.ok(res.metrics.avgWordsPerSentence <= 24, `Sentences should remain student-readable (avg=${res.metrics.avgWordsPerSentence})`);
  }
);

// 10. Gemini Free-Tier 429 Rate-Limit & 503 Handling (Mocked fetch — verifies retry, fallback, no paid switch, no fake mock!)
{
  resetSummaryRuntimeState();
  const realFetch = globalThis.fetch;
  const origBackoff = process.env.AI_BACKOFF_BASE_MS;
  process.env.AI_BACKOFF_BASE_MS = '5';

  try {
    // 10a. Primary returns 429 three times -> switches to free fallback gemini-3.5-flash-lite and succeeds!
    const triedModels = [];
    globalThis.fetch = async (url) => {
      const m = url.match(/models\/([^:]+):generateContent/)?.[1] || 'unknown';
      triedModels.push(m);
      if (m === 'gemini-3.1-flash-lite') {
        return {
          ok: false,
          status: 429,
          headers: new Headers({ 'retry-after': '1' }),
          text: async () => 'Quota exceeded for free tier'
        };
      }
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        json: async () => ({
          candidates: [{ content: { parts: [{ text: '# Simple Gravity Notes\n\n## What Does It Mean?\nGravity is the invisible pull that keeps us on Earth.\n\n**Step 1:** Earth pulls objects toward its center.\n**Step 2:** Heavier planets pull harder.' }] } }],
          usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 60 }
        })
      };
    };

    const fbRes = await generateTopicSummary({
      standard: '9th',
      board: 'CBSE',
      subject: 'Physics',
      topic: 'Gravitation',
      style: 'Easy Explanation',
      skipDbSave: true
    });
    assert.equal(fbRes.provider, 'gemini');
    assert.equal(fbRes.model, 'gemini-3.5-flash-lite');
    assert.equal(fbRes.fallbackUsed, true);
    assert.deepEqual(triedModels, ['gemini-3.1-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.5-flash-lite']);

    // 10b. All free Gemini models return 429 -> throws clean 429 AI_RATE_LIMITED (NEVER serves fake mock or switches to paid provider!)
    resetSummaryRuntimeState();
    globalThis.fetch = async () => ({
      ok: false,
      status: 429,
      headers: new Headers({ 'retry-after': '1' }),
      text: async () => `Free tier limit reached for key ${process.env.GEMINI_API_KEY}`
    });

    await assert.rejects(
      () => generateTopicSummary({
        standard: '9th',
        board: 'CBSE',
        subject: 'Physics',
        topic: 'Gravitation',
        style: 'Easy Explanation',
        skipDbSave: true
      }),
      (err) => {
        assert.equal(err.code, 'AI_RATE_LIMITED');
        assert.equal(err.status, 429);
        assert.ok(!err.message.includes(process.env.GEMINI_API_KEY), 'API key must be redacted');
        return true;
      }
    );

    console.log('PASS [10/10] Gemini Free-Tier 429 Rate-Limit & Fallback Verified (3x backoff retries -> fallback; all-429 throws clean 429 AI_RATE_LIMITED with redacted key, zero fake mock).');
  } finally {
    globalThis.fetch = realFetch;
    if (origBackoff === undefined) delete process.env.AI_BACKOFF_BASE_MS;
    else process.env.AI_BACKOFF_BASE_MS = origBackoff;
  }
}

const summaryStats = {
  testsPassed: '10/10',
  liveRuns: metricsLog.length,
  avgGenerationMs: Math.round(metricsLog.reduce((s, r) => s + r.ms, 0) / metricsLog.length),
  avgWords: Math.round(metricsLog.reduce((s, r) => s + r.words, 0) / metricsLog.length),
  avgWordsPerSentence: Number((metricsLog.reduce((s, r) => s + r.avgWordsPerSentence, 0) / metricsLog.length).toFixed(1)),
  totalApiCalls: metricsLog.reduce((s, r) => s + r.apiCalls, 0),
  totalInputTokens: metricsLog.reduce((s, r) => s + r.inputTokens, 0),
  totalOutputTokens: metricsLog.reduce((s, r) => s + r.outputTokens, 0),
  estimatedApiCostUsd: 0,
  runs: metricsLog
};

fs.writeFileSync(
  'C:/Users/ASUS/.gemini/antigravity/brain/92ef65ca-9543-446d-8e02-70a74100f763/scratch/summary_phase10_results.json',
  JSON.stringify(summaryStats, null, 2)
);

console.log('\n=== PHASE 10 SUMMARY BENCHMARK COMPLETE ===');
console.log(JSON.stringify({ ...summaryStats, runs: undefined }, null, 2));
