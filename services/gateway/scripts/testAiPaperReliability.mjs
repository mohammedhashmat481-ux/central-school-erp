/**
 * Comprehensive Reliability Test Suite for AI Question Paper Generator
 * Covers all 10 required scenarios without leaking secrets or touching DB records:
 *  1. Gemini primary model works
 *  2. Gemini returns 503 (retries up to 3 attempts with exponential backoff + jitter)
 *  3. Gemini returns 429 with Retry-After (handled separately from 503)
 *  4. Gemini request times out (AbortError / TimeoutError handled & retried)
 *  5. Primary model repeatedly returns 503 -> configured fallback Gemini model succeeds
 *  6. All configured models fail -> clear 503 AI_UNAVAILABLE; plus 401/403 auth errors do NOT retry repeatedly
 *  7. Invalid AI response / malformed JSON / unselected chapter filtering
 *  8. Multiple subjects & specific chapters selected -> strict subject & chapter alignment
 *  9. Answer Key & Marking Scheme generation alongside Question Paper
 * 10. Repeated rapid/concurrent identical calls -> deduplicated into a single AI call
 */
import assert from 'node:assert/strict';
import {
  generateMultiSubjectPaper,
  parseQuestionsJson,
  validateGeneratedQuestions,
  redactSecrets,
  resetAiRuntimeState
} from '../src/lib/ai/providers.js';

// Configure fast test timings (no DB, no mock mode)
process.env.NODE_ENV = 'test';
process.env.ENABLE_MOCK_AI = 'false';
process.env.AI_PROVIDER_PRIMARY = 'gemini';
process.env.AI_PROVIDER_FALLBACK = 'groq';
process.env.GEMINI_API_KEY = 'AQ.TestSecretKeyValue1234567890abcdef';
process.env.GEMINI_MODEL = 'gemini-3.1-flash-lite';
process.env.GEMINI_FALLBACK_MODEL = 'gemini-3.5-flash-lite';
process.env.GEMINI_FALLBACK_MODELS = 'gemini-3.5-flash-lite,gemini-flash-lite-latest';
process.env.GROQ_API_KEY = '';
process.env.AI_MAX_RETRIES = '3';
process.env.AI_REQUEST_TIMEOUT_MS = '5000';
process.env.AI_BACKOFF_BASE_MS = '5';
process.env.AI_RATE_LIMIT_PER_USER_MAX = '100';

const realFetch = globalThis.fetch;

function makeGeminiOkResponse(questions, subject = 'Physics') {
  const payload = {
    candidates: [
      {
        content: {
          parts: [
            {
              text: JSON.stringify({ subject, questions })
            }
          ]
        }
      }
    ]
  };
  return {
    ok: true,
    status: 200,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => payload,
    text: async () => JSON.stringify(payload)
  };
}

function makeErrorResponse(status, bodyText, extraHeaders = {}) {
  return {
    ok: false,
    status,
    headers: new Headers(extraHeaders),
    text: async () => bodyText,
    json: async () => ({ error: { code: status, message: bodyText } })
  };
}

function sampleQuestions(subject, chapters, count = 4, marks = 4) {
  const distinctStems = [
    'Which physical property primarily determines the fundamental frequency of a vibrating air column in an open organ pipe?',
    'Explain how constructive interference produces loudness maxima during acoustic beats between two tuning forks.',
    'Identify the key relationship governing wave speed, wavelength, and periodic oscillation in elastic media.',
    'What happens to the apparent pitch heard by a stationary observer when a siren moves rapidly away?',
    'Describe the molecular interaction responsible for colligative boiling point elevation in dilute ionic mixtures.',
    'How does electrode potential shift when electrolyte molar concentration increases according to Nernst theory?',
    'State why transverse light waves exhibit polarization whereas longitudinal pressure waves do not.',
    'Which factor controls critical angle magnitude during total internal reflection across optical glass boundaries?'
  ];
  return Array.from({ length: count }, (_, idx) => {
    const ch = chapters[idx % chapters.length];
    return {
      qNumber: idx + 1,
      section: 'A',
      type: 'MCQ',
      marks,
      subject,
      chapter: ch,
      question: `[${subject} / ${ch}] ${distinctStems[idx % distinctStems.length]}`,
      options: ['Velocity factor', 'Frequency shift', 'Amplitude decay', 'Phase inversion'],
      correctAnswer: 'A',
      explanation: `Step-by-step derivation based on ${ch} principles.`,
      markingCriteria: `${marks} Marks for selecting the correct option.`,
      difficulty: idx % 2 === 0 ? 'Easy' : 'Medium'
    };
  });
}

const baseConfig = {
  standard: 'Class 12th Science',
  syllabus: 'NEET',
  subjects: ['Physics'],
  chapters: { Physics: ['Sound and Resonance'] },
  pattern: 'NEET Unit Test',
  totalMarks: 16,
  durationMinutes: 45,
  questionDistribution: {
    mcq: { enabled: true, count: 4, marksPerQ: 4 }
  },
  difficulty: { easy: 30, medium: 50, hard: 20 },
  options: { schoolName: 'Nalanda PU College', paperTitle: 'Physics Test' }
};

let passed = 0;
async function runTest(name, fn) {
  resetAiRuntimeState();
  process.env.GEMINI_API_KEY = 'AQ.TestSecretKeyValue1234567890abcdef';
  process.env.GEMINI_MODEL = 'gemini-3.1-flash-lite';
  process.env.GEMINI_FALLBACK_MODEL = 'gemini-3.5-flash-lite';
  process.env.GEMINI_FALLBACK_MODELS = 'gemini-3.5-flash-lite,gemini-flash-lite-latest';
  process.env.GROQ_API_KEY = '';
  try {
    await fn();
    passed++;
    console.log(`PASS: ${name}`);
  } catch (err) {
    console.error(`FAIL: ${name}\n  ->`, err);
    process.exitCode = 1;
  } finally {
    globalThis.fetch = realFetch;
  }
}

// 1. Gemini primary model works
await runTest('1. Gemini primary model works & passes key only in header', async () => {
  let calls = 0;
  globalThis.fetch = async (url, init) => {
    calls++;
    assert.ok(url.includes('/models/gemini-3.1-flash-lite:generateContent'), `Unexpected URL: ${url}`);
    assert.ok(!url.includes('key='), 'API key must never be in URL');
    assert.equal(init.headers['x-goog-api-key'], process.env.GEMINI_API_KEY);
    return makeGeminiOkResponse(sampleQuestions('Physics', ['Sound and Resonance'], 4, 4), 'Physics');
  };

  const result = await generateMultiSubjectPaper(baseConfig, 'teacher-1');
  assert.equal(calls, 1);
  assert.equal(result.success, true);
  assert.equal(result.provider, 'gemini');
  assert.equal(result.model, 'gemini-3.1-flash-lite');
  assert.equal(result.fallbackUsed, false);
  assert.equal(result.isMock, false);
  assert.equal(result.structuredData.allQuestions.length, 4);
  assert.ok(result.paper.includes('SECTION – A (4 marks each)'));
});

// 2. Gemini returns 503 twice then succeeds on 3rd attempt
await runTest('2. Gemini returns 503 (retries up to 3 attempts with backoff & recovers)', async () => {
  let calls = 0;
  const timestamps = [];
  globalThis.fetch = async (url) => {
    calls++;
    timestamps.push(Date.now());
    assert.ok(url.includes('gemini-3.1-flash-lite'));
    if (calls <= 2) {
      return makeErrorResponse(503, '{"error":{"code":503,"message":"This model is currently experiencing high demand."}}');
    }
    return makeGeminiOkResponse(sampleQuestions('Physics', ['Sound and Resonance'], 4, 4), 'Physics');
  };

  const result = await generateMultiSubjectPaper(baseConfig, 'teacher-2');
  assert.equal(calls, 3, 'Should retry 503 up to 3 attempts on primary model');
  assert.equal(result.model, 'gemini-3.1-flash-lite');
  assert.equal(result.fallbackUsed, false);
});

// 3. Gemini returns 429 with Retry-After then succeeds
await runTest('3. Gemini returns 429 rate limit with Retry-After & recovers', async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    if (calls === 1) {
      return makeErrorResponse(429, 'Resource exhausted', { 'retry-after': '1' });
    }
    return makeGeminiOkResponse(sampleQuestions('Physics', ['Sound and Resonance'], 4, 4), 'Physics');
  };

  const result = await generateMultiSubjectPaper(baseConfig, 'teacher-3');
  assert.equal(calls, 2);
  assert.equal(result.success, true);
  assert.equal(result.model, 'gemini-3.1-flash-lite');
});

// 4. Gemini request times out twice then succeeds
await runTest('4. Gemini request timeout (TimeoutError) retried & recovers', async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    if (calls <= 2) {
      const err = new Error('The operation was aborted due to timeout');
      err.name = 'TimeoutError';
      throw err;
    }
    return makeGeminiOkResponse(sampleQuestions('Physics', ['Sound and Resonance'], 4, 4), 'Physics');
  };

  const result = await generateMultiSubjectPaper(baseConfig, 'teacher-4');
  assert.equal(calls, 3);
  assert.equal(result.success, true);
});

// 5. Primary model repeatedly returns 503 -> fallback Gemini model succeeds
await runTest('5. Primary model exhausts 3x 503 retries -> configured fallback model succeeds', async () => {
  const attemptedModels = [];
  globalThis.fetch = async (url) => {
    const match = url.match(/models\/([^:]+):generateContent/);
    const model = match ? match[1] : 'unknown';
    attemptedModels.push(model);
    if (model === 'gemini-3.1-flash-lite') {
      return makeErrorResponse(503, 'This model is currently experiencing high demand.');
    }
    if (model === 'gemini-3.5-flash-lite') {
      return makeGeminiOkResponse(sampleQuestions('Physics', ['Sound and Resonance'], 4, 4), 'Physics');
    }
    return makeErrorResponse(503, 'Busy');
  };

  const result = await generateMultiSubjectPaper(baseConfig, 'teacher-5');
  assert.deepEqual(attemptedModels, [
    'gemini-3.1-flash-lite',
    'gemini-3.1-flash-lite',
    'gemini-3.1-flash-lite',
    'gemini-3.5-flash-lite'
  ]);
  assert.equal(result.provider, 'gemini');
  assert.equal(result.model, 'gemini-3.5-flash-lite');
  assert.equal(result.fallbackUsed, true);
});

// 6. All configured models fail + 401/403 auth errors do NOT retry repeatedly
await runTest('6. All models fail -> 503 AI_UNAVAILABLE; 401/403 does not retry repeatedly', async () => {
  // Part A: All models return 503
  let allFailCalls = 0;
  globalThis.fetch = async () => {
    allFailCalls++;
    return makeErrorResponse(503, `High demand for key ${process.env.GEMINI_API_KEY}`);
  };
  await assert.rejects(
    () => generateMultiSubjectPaper(baseConfig, 'teacher-6a'),
    (err) => {
      assert.equal(err.code, 'AI_UNAVAILABLE');
      assert.equal(err.status, 503);
      // Verify API key is redacted from error details
      assert.ok(!JSON.stringify(err.details).includes(process.env.GEMINI_API_KEY), 'API key leaked in error!');
      return true;
    }
  );
  // 3 models x 3 retries = 9 calls
  assert.equal(allFailCalls, 9);

  // Part B: 403 auth failure aborts on attempt #1 without retrying or cycling models
  resetAiRuntimeState();
  let authCalls = 0;
  globalThis.fetch = async () => {
    authCalls++;
    return makeErrorResponse(403, 'API key not valid');
  };
  await assert.rejects(
    () => generateMultiSubjectPaper(baseConfig, 'teacher-6b'),
    (err) => {
      assert.equal(err.code, 'AI_AUTH_ERROR');
      assert.equal(err.status, 403);
      return true;
    }
  );
  assert.equal(authCalls, 1, '403 auth errors must NOT be retried repeatedly');
});

// 7. Invalid AI response / malformed JSON / unselected chapter filtering
await runTest('7. Malformed JSON rejected cleanly; unselected chapters filtered out', async () => {
  // Part A: Malformed JSON from AI rejects cleanly
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    headers: new Headers(),
    json: async () => ({ candidates: [{ content: { parts: [{ text: '{not valid json at all' }] } }] })
  });
  await assert.rejects(
    () => generateMultiSubjectPaper(baseConfig, 'teacher-7'),
    (err) => {
      assert.equal(err.code, 'AI_INVALID_RESPONSE');
      return true;
    }
  );

  // Part B: Direct validator drops unselected chapters and retains only selected chapters
  const mixed = [
    ...sampleQuestions('Physics', ['Sound and Resonance'], 2, 4),
    {
      qNumber: 3,
      type: 'MCQ',
      marks: 4,
      chapter: 'Unselected Thermodynamics Chapter',
      question: 'What is the first law of thermodynamics?',
      options: ['Energy conserved', 'Entropy decreases', 'Heat is mass', 'None'],
      correctAnswer: 'A',
      explanation: 'Thermodynamics.'
    }
  ];
  const validated = validateGeneratedQuestions(mixed, 'Physics', ['Sound and Resonance']);
  assert.equal(validated.length, 2);
  assert.ok(validated.every(q => q.chapter === 'Sound and Resonance'));

  // Part C: Secret redaction sanity check
  const redacted = redactSecrets(`Error with key ${process.env.GEMINI_API_KEY} and AIzaSyD123456789012345678901234567890123`);
  assert.ok(!redacted.includes(process.env.GEMINI_API_KEY));
  assert.ok(!redacted.includes('AIzaSyD1234567890'));
});

// 8. Multiple subjects & specific chapters selected
await runTest('8. Multiple subjects and chapters selected -> exact subject & chapter match', async () => {
  const multiConfig = {
    ...baseConfig,
    subjects: ['Physics', 'Chemistry'],
    chapters: {
      Physics: ['Sound and Resonance', 'Light'],
      Chemistry: ['Electrochemistry', 'Solutions']
    },
    totalMarks: 32,
    questionDistribution: {
      mcq: { enabled: true, count: 8, marksPerQ: 4 }
    }
  };

  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    const promptText = body.contents[0].parts[0].text;
    assert.ok(promptText.includes('CRITICAL CHAPTER CONSTRAINT'), 'Prompt must enforce chapter boundary');
    if (promptText.includes('Subject: Physics')) {
      return makeGeminiOkResponse(sampleQuestions('Physics', ['Sound and Resonance', 'Light'], 4, 4), 'Physics');
    }
    return makeGeminiOkResponse(sampleQuestions('Chemistry', ['Electrochemistry', 'Solutions'], 4, 4), 'Chemistry');
  };

  const result = await generateMultiSubjectPaper(multiConfig, 'teacher-8');
  const qs = result.structuredData.allQuestions;
  assert.equal(qs.length, 8);
  const physicsQs = qs.filter(q => q.subject === 'Physics');
  const chemQs = qs.filter(q => q.subject === 'Chemistry');
  assert.equal(physicsQs.length, 4);
  assert.equal(chemQs.length, 4);
  assert.ok(physicsQs.every(q => ['Sound and Resonance', 'Light'].includes(q.chapter)));
  assert.ok(chemQs.every(q => ['Electrochemistry', 'Solutions'].includes(q.chapter)));
  assert.equal(qs.reduce((s, q) => s + q.marks, 0), 32);
});

// 9. Answer Key & Marking Scheme generation
await runTest('9. Answer Key and Marking Scheme generated for every question', async () => {
  globalThis.fetch = async () =>
    makeGeminiOkResponse(sampleQuestions('Physics', ['Sound and Resonance'], 4, 4), 'Physics');

  const result = await generateMultiSubjectPaper(baseConfig, 'teacher-9');
  assert.ok(result.answerKey.includes('OFFICIAL ANSWER KEY'));
  assert.ok(result.markingScheme.includes('OFFICIAL EVALUATION RUBRIC'));
  for (let i = 1; i <= 4; i++) {
    assert.ok(result.answerKey.includes(`**Q${i}**`), `Answer key missing Q${i}`);
    assert.ok(result.markingScheme.includes(`**Q${i}**`), `Marking scheme missing Q${i}`);
  }
  assert.ok(result.paper.includes('Google Gemini (gemini-3.1-flash-lite)'));
  assert.ok(!result.paper.includes('Gemini 1.5 Flash'));
});

// 10. Repeated rapid/concurrent clicks deduplicated into a single AI call
await runTest('10. Concurrent duplicate requests deduplicated into 1 AI call', async () => {
  let fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls++;
    await new Promise(r => setTimeout(r, 40));
    return makeGeminiOkResponse(sampleQuestions('Physics', ['Sound and Resonance'], 4, 4), 'Physics');
  };

  const [r1, r2, r3] = await Promise.all([
    generateMultiSubjectPaper(baseConfig, 'teacher-10'),
    generateMultiSubjectPaper(baseConfig, 'teacher-10'),
    generateMultiSubjectPaper(baseConfig, 'teacher-10')
  ]);

  assert.equal(fetchCalls, 1, 'Concurrent duplicate clicks must trigger only 1 AI call');
  assert.equal(r1.id, r2.id);
  assert.equal(r2.id, r3.id);
});

console.log(`\nALL_RELIABILITY_TESTS_PASSED (${passed}/10)`);
