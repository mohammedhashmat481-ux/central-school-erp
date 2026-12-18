/**
 * QELVORA AI Summary Generator & Interactive Tutor Engine (Phases 2–8)
 * - Free-tier Google Gemini architecture with verified model routing, exponential backoff + jitter,
 *   429/503/timeout handling, and zero paid auto-switching.
 * - Simple-English default teaching engine with 6 learning modes & subject-specific intelligence.
 * - Full-document smart PDF sectioning (never summarizes only first few pages).
 * - Persistent in-memory chapter learning sessions for ChatGPT-like follow-up Q&A.
 */
import crypto from 'crypto';
import { prisma } from '../../db/prisma.js';
import { sanitizeForDb } from '../studyMaterial/studyMaterialService.js';
import {
  getGeminiModelChain,
  getRequestTimeoutMs,
  getMaxRetriesPerModel,
  getBackoffDelayMs,
  isProviderConfigured,
  redactSecrets
} from './providers.js';
import { normalizeClassLevel } from './curriculumChapters.js';
import {
  SUMMARY_MODES,
  normalizeSummaryMode,
  buildTeachingSystemInstruction,
  buildSummaryPrompt,
  segmentDocumentForSummary,
  computeSummaryMetrics
} from './summaryTeachingEngine.js';

// Caches (in-memory, zero extra DB overhead)
const summaryCache = new Map(); // hash -> { ts, data }
const SUMMARY_CACHE_TTL_MS = 12 * 60 * 60 * 1000;

const extractedPdfStore = new Map(); // docId -> { ts, title, pages, totalPages, unreadablePages, isScanned, userId }
const PDF_CACHE_TTL_MS = 2 * 60 * 60 * 1000;

const summarySessionStore = new Map(); // sessionId -> { ts, ...context, history: [] }
const SESSION_TTL_MS = 2 * 60 * 60 * 1000;

let lastWorkingSummaryModel = null;

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function isTimeoutOrNetworkError(err) {
  if (!err) return false;
  const name = String(err.name || '');
  const code = String(err.code || err.cause?.code || '');
  const msg = String(err.message || '').toLowerCase();
  return (
    name === 'TimeoutError' ||
    name === 'AbortError' ||
    code === 'ETIMEDOUT' ||
    code === 'ECONNRESET' ||
    code === 'ECONNREFUSED' ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('fetch failed') ||
    msg.includes('network')
  );
}

export function resetSummaryRuntimeState() {
  summaryCache.clear();
  extractedPdfStore.clear();
  summarySessionStore.clear();
  lastWorkingSummaryModel = null;
}

/**
 * Store a quick-uploaded PDF's extracted pages in memory for instant summarization & follow-up Q&A
 */
export function storeExtractedPdfSession({ title, pages = [], totalPages = 0, isScanned = false, userId = null }) {
  // Evict stale entries if store grows large
  if (extractedPdfStore.size > 100) {
    const oldestKey = extractedPdfStore.keys().next().value;
    if (oldestKey) extractedPdfStore.delete(oldestKey);
  }
  const docId = `PDF-${crypto.randomBytes(6).toString('hex')}`;
  const unreadablePages = pages
    .filter(p => String(p.text || '').trim().length < 25)
    .map(p => p.pageNumber || p.num);

  const entry = {
    id: docId,
    title: String(title || 'Uploaded Chapter PDF').trim(),
    pages,
    totalPages: totalPages || pages.length,
    readablePages: pages.length - unreadablePages.length,
    unreadablePages,
    isScanned: Boolean(isScanned || (pages.length > 0 && unreadablePages.length === pages.length)),
    userId,
    ts: Date.now()
  };
  extractedPdfStore.set(docId, entry);
  return entry;
}

export function getExtractedPdfSession(docId) {
  if (!docId) return null;
  const item = extractedPdfStore.get(docId);
  if (!item) return null;
  if (Date.now() - item.ts > PDF_CACHE_TTL_MS) {
    extractedPdfStore.delete(docId);
    return null;
  }
  return item;
}

/**
 * Free-Tier Gemini Text Call (Retries + Exponential Backoff + Jitter + Verified Model Fallback)
 * Never switches to a paid provider. Never exposes API keys.
 */
export async function callGeminiForSummary(prompt, systemInstruction = '', opts = {}) {
  if (!isProviderConfigured('gemini')) {
    const err = new Error('GEMINI_API_KEY is not configured on the server.');
    err.status = 401;
    err.code = 'AI_AUTH_ERROR';
    err.noRetry = true;
    throw err;
  }

  const apiKey = process.env.GEMINI_API_KEY.trim();
  const { primaryModel, models: verifiedModels } = getGeminiModelChain();
  const orderedModels = [
    lastWorkingSummaryModel && verifiedModels.includes(lastWorkingSummaryModel) ? lastWorkingSummaryModel : null,
    ...verifiedModels
  ].filter(Boolean);
  const modelChain = [...new Set(orderedModels)];

  const maxAttempts = opts.maxAttempts || getMaxRetriesPerModel();
  const timeoutMs = opts.timeoutMs || getRequestTimeoutMs();
  const maxOutputTokens = opts.maxOutputTokens || 6144;
  const temperature = typeof opts.temperature === 'number' ? opts.temperature : 0.35;

  let lastError = null;
  let sawRateLimit = false;

  for (const model of modelChain) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
    let useThinkingConfig = true;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const payload = {
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            temperature,
            maxOutputTokens,
            ...(useThinkingConfig ? { thinkingConfig: { thinkingLevel: 'minimal' } } : {})
          }
        };

        if (systemInstruction) {
          payload.systemInstruction = { parts: [{ text: systemInstruction }] };
        }

        const response = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(timeoutMs)
        });

        // Retry once without thinkingConfig if model rejects it with 400
        if (response.status === 400 && useThinkingConfig) {
          useThinkingConfig = false;
          attempt--;
          continue;
        }

        // Fail fast on 401/403 authentication issues
        if (response.status === 401 || response.status === 403) {
          const txt = redactSecrets(await response.text()).slice(0, 200);
          const authErr = new Error(`Gemini API authentication failed (${response.status}): ${txt}`);
          authErr.status = response.status;
          authErr.code = 'AI_AUTH_ERROR';
          authErr.noRetry = true;
          throw authErr;
        }

        if (response.status === 404) {
          const txt = redactSecrets(await response.text()).slice(0, 180);
          lastError = new Error(`Gemini model "${model}" not found (404): ${txt}`);
          lastError.status = 404;
          if (lastWorkingSummaryModel === model) lastWorkingSummaryModel = null;
          break;
        }

        // Handle 429 free-tier rate limit separately with Retry-After + exponential backoff
        if (response.status === 429) {
          sawRateLimit = true;
          const retryAfter = response.headers?.get?.('retry-after') || null;
          const txt = redactSecrets(await response.text()).slice(0, 200);
          lastError = new Error(`Gemini free-tier rate limit reached (429 on ${model}): ${txt || 'Quota limit reached'}`);
          lastError.status = 429;
          lastError.code = 'AI_RATE_LIMITED';
          if (lastWorkingSummaryModel === model) lastWorkingSummaryModel = null;
          if (attempt < maxAttempts) {
            await sleep(getBackoffDelayMs(attempt, retryAfter));
            continue;
          }
          break;
        }

        // Handle 500, 502, 503, 504 temporary upstream spikes
        if (response.status >= 500) {
          const txt = redactSecrets(await response.text()).slice(0, 200);
          lastError = new Error(`Gemini temporary error (${response.status} on ${model}): ${txt || 'High demand'}`);
          lastError.status = response.status;
          lastError.code = 'AI_UNAVAILABLE';
          if (lastWorkingSummaryModel === model) lastWorkingSummaryModel = null;
          if (attempt < maxAttempts) {
            await sleep(getBackoffDelayMs(attempt));
            continue;
          }
          break;
        }

        if (!response.ok) {
          const txt = redactSecrets(await response.text()).slice(0, 200);
          const err = new Error(`Gemini API error (${response.status}): ${txt}`);
          err.status = response.status;
          err.noRetry = true;
          throw err;
        }

        const data = await response.json();
        const parts = data?.candidates?.[0]?.content?.parts || [];
        const textPart = parts.filter(p => !p.thought && typeof p.text === 'string').pop() || parts[0];
        const text = textPart?.text;
        if (!text || !String(text).trim()) {
          lastError = new Error(`Empty response from Gemini (${model})`);
          if (attempt < maxAttempts) {
            await sleep(getBackoffDelayMs(attempt));
            continue;
          }
          break;
        }

        lastWorkingSummaryModel = model;
        return {
          text: String(text).trim(),
          provider: 'gemini',
          model,
          fallbackUsed: model !== primaryModel,
          usage: data?.usageMetadata || null
        };
      } catch (err) {
        if (err.noRetry || err.code === 'AI_AUTH_ERROR' || err.status === 401 || err.status === 403) {
          throw err;
        }
        const isTimeout = isTimeoutOrNetworkError(err);
        lastError = isTimeout
          ? Object.assign(new Error(`Gemini request timed out on ${model}: ${redactSecrets(err.message)}`), {
              status: 504,
              code: 'AI_TIMEOUT'
            })
          : err;
        if (lastWorkingSummaryModel === model) lastWorkingSummaryModel = null;
        if (attempt < maxAttempts) {
          await sleep(getBackoffDelayMs(attempt));
          continue;
        }
        break;
      }
    }
  }

  const finalErr = lastError || new Error('Free Gemini AI service is temporarily unavailable.');
  if (sawRateLimit && !finalErr.code) {
    finalErr.code = 'AI_RATE_LIMITED';
    finalErr.status = 429;
  } else if (!finalErr.code) {
    finalErr.code = 'AI_UNAVAILABLE';
    finalErr.status = 503;
  }
  throw finalErr;
}

/**
 * Create and persist an interactive learning session for ChatGPT-like follow-up Q&A
 */
function createLearningSession({ standard, board, subject, topic, mode, sourceText, summary, sourcesUsed, userId }) {
  if (summarySessionStore.size > 200) {
    const oldestKey = summarySessionStore.keys().next().value;
    if (oldestKey) summarySessionStore.delete(oldestKey);
  }
  const sessionId = `TUTOR-${crypto.randomBytes(6).toString('hex')}`;
  summarySessionStore.set(sessionId, {
    id: sessionId,
    userId,
    standard,
    board,
    subject,
    topic,
    mode,
    // Keep up to 16k chars of source material so follow-ups stay grounded without re-uploading
    sourceText: String(sourceText || '').slice(0, 16000),
    summary: String(summary || '').slice(0, 16000),
    sourcesUsed: sourcesUsed || [],
    history: [],
    ts: Date.now()
  });
  return sessionId;
}

export function getLearningSession(sessionId) {
  if (!sessionId) return null;
  const s = summarySessionStore.get(sessionId);
  if (!s) return null;
  if (Date.now() - s.ts > SESSION_TTL_MS) {
    summarySessionStore.delete(sessionId);
    return null;
  }
  return s;
}

/**
 * Generate ChatGPT-Like Simple-English Topic / Chapter Summary
 * Supports: Topic-only, Shared Study Material Library PDFs, Direct Quick-Uploaded PDF, or Pasted Paragraph Text.
 */
export async function generateTopicSummary({
  standard = '10th',
  board = 'CBSE',
  subject = 'Science',
  topic = '',
  style = 'Easy Explanation',
  mode = null,
  teacherInstructions = '',
  selectedResourceIds = [],
  uploadedDocId = null,
  pastedText = '',
  userId = null,
  schoolId = null,
  skipDbSave = false
}) {
  const tStart = Date.now();
  const modeId = normalizeSummaryMode(mode || style || 'Easy Explanation');
  const modeConfig = SUMMARY_MODES[modeId];

  // 1. Gather ALL source text from quick PDF upload, pasted paragraph, and/or Shared Study Material Library
  let sourcesSummary = [];
  let extractionWarnings = [];
  let rawPages = [];
  let rawChunks = [];
  let combinedRawText = String(pastedText || '').trim();

  // 1a. Quick-uploaded PDF in session cache
  if (uploadedDocId) {
    const uploadedDoc = getExtractedPdfSession(uploadedDocId);
    if (!uploadedDoc) {
      const err = new Error('The uploaded PDF session expired. Please upload the PDF again.');
      err.status = 400;
      throw err;
    }
    if (uploadedDoc.isScanned || uploadedDoc.readablePages === 0) {
      const err = new Error(`Could not read text from "${uploadedDoc.title}" because all pages appear to be scanned images without selectable text. Please upload a text-based PDF or paste the paragraph directly.`);
      err.status = 422;
      err.code = 'PDF_UNREADABLE';
      throw err;
    }
    rawPages = uploadedDoc.pages;
    sourcesSummary.push({
      id: uploadedDoc.id,
      title: uploadedDoc.title,
      documentType: 'uploaded_pdf',
      pageCount: uploadedDoc.totalPages,
      readablePages: uploadedDoc.readablePages
    });
    if (uploadedDoc.unreadablePages.length > 0) {
      extractionWarnings.push(
        `Page(s) ${uploadedDoc.unreadablePages.join(', ')} of "${uploadedDoc.title}" could not be read (likely scanned images/diagrams) and were NOT invented.`
      );
    }
  }

  // 1b. Shared Study Material Library resources (read FULL ordered chunks, never just first 8!)
  const validResourceIds = Array.isArray(selectedResourceIds)
    ? selectedResourceIds.filter(id => typeof id === 'string' && id.trim().length > 0)
    : [];

  if (validResourceIds.length > 0 && !uploadedDocId) {
    try {
      const matchingResources = await prisma.questionPaperResource.findMany({
        where: { id: { in: validResourceIds } }
      });
      for (const res of matchingResources) {
        sourcesSummary.push({
          id: res.id,
          title: res.title,
          documentType: res.documentType,
          standard: res.standard,
          subject: res.subject,
          academicYear: res.academicYear
        });
        const chunks = Array.isArray(res.chunks) ? res.chunks : [];
        if (chunks.length === 0) {
          extractionWarnings.push(`"${res.title}" has no extracted text chunks available.`);
        } else {
          rawChunks.push(...chunks);
        }
      }
    } catch (dbErr) {
      console.warn('⚠️ [Summary] Could not query shared resources:', dbErr.message);
    }
  } else if (!uploadedDocId && !combinedRawText && !skipDbSave) {
    // Optional automatic match from Shared Library using normalized grade
    try {
      const normGrade = normalizeClassLevel(standard);
      const autoResources = await prisma.questionPaperResource.findMany({
        where: {
          standard: { in: [standard, normGrade, 'all'] },
          subject
        },
        take: 3
      });
      for (const res of autoResources) {
        if (Array.isArray(res.chunks) && res.chunks.length > 0) {
          sourcesSummary.push({
            id: res.id,
            title: res.title,
            documentType: res.documentType,
            standard: res.standard,
            subject: res.subject,
            academicYear: res.academicYear
          });
          rawChunks.push(...res.chunks);
        }
      }
    } catch (_) {}
  }

  const cleanTopic = String(topic || '').trim() || (sourcesSummary[0]?.title ? sourcesSummary[0].title : (combinedRawText ? 'Uploaded Study Passage' : ''));
  if (!cleanTopic) {
    const err = new Error('Please enter a topic name, upload a PDF, or paste textbook text.');
    err.status = 400;
    throw err;
  }

  // 2. Smart Document Sectioning (Phase 6)
  const docPlan = segmentDocumentForSummary({
    pages: rawPages,
    chunks: rawChunks,
    rawText: combinedRawText,
    maxSectionChars: 9000,
    maxSections: 6
  });

  if (docPlan.unreadablePages.length > 0 && extractionWarnings.length === 0) {
    extractionWarnings.push(
      `Page(s) ${docPlan.unreadablePages.join(', ')} could not be extracted properly and were skipped rather than invented.`
    );
  }

  const hasSourceDocument = docPlan.sections.length > 0;
  const fullSourceTextForMetrics = docPlan.sections.map(s => s.text).join('\n\n');

  // 3. Check 12h Summary Cache (saves free-tier API calls on identical requests)
  const sourceHash = crypto
    .createHash('sha256')
    .update(fullSourceTextForMetrics.slice(0, 20000))
    .digest('hex')
    .slice(0, 16);
  const cacheKey = crypto
    .createHash('sha256')
    .update(JSON.stringify({ standard, board, subject, cleanTopic, modeId, teacherInstructions: teacherInstructions.trim(), sourceHash }))
    .digest('hex');

  const cached = summaryCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < SUMMARY_CACHE_TTL_MS) {
    const sessionId = createLearningSession({
      standard, board, subject, topic: cleanTopic, mode: modeId,
      sourceText: fullSourceTextForMetrics, summary: cached.data.summary,
      sourcesUsed: cached.data.sourcesUsed, userId
    });
    return {
      ...cached.data,
      sessionId,
      cached: true,
      timings: { totalMs: Date.now() - tStart }
    };
  }

  // 4. Generate Summary with Simple-English Teaching Engine (Single or Multi-Section for Long PDFs)
  const systemInstruction = buildTeachingSystemInstruction({
    standard,
    board,
    subject,
    modeId,
    hasSourceDocument
  });

  let finalMarkdown = '';
  let usedProvider = 'gemini';
  let usedModel = process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite';
  let anyFallbackUsed = false;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let apiCallsCount = 0;

  if (!docPlan.isLongDocument) {
    // Single-section or topic-only generation
    const prompt = buildSummaryPrompt({
      standard,
      board,
      subject,
      topic: cleanTopic,
      modeId,
      teacherInstructions,
      sourceText: docPlan.sections[0]?.text || '',
      sourceMeta: { unreadablePages: docPlan.unreadablePages }
    });

    const aiRes = await callGeminiForSummary(prompt, systemInstruction, {
      maxOutputTokens: modeConfig.maxOutputTokens
    });
    apiCallsCount = 1;
    finalMarkdown = aiRes.text;
    usedProvider = aiRes.provider;
    usedModel = aiRes.model;
    anyFallbackUsed = aiRes.fallbackUsed;
    totalInputTokens += aiRes.usage?.promptTokenCount || 0;
    totalOutputTokens += aiRes.usage?.candidatesTokenCount || 0;
  } else {
    // Long Chapter PDF: Summarize EACH section separately (controlled concurrency = 2), then combine into one cohesive chapter guide!
    const sectionOutputs = new Array(docPlan.sections.length);
    const concurrency = Math.min(2, docPlan.sections.length);
    let cursor = 0;

    const worker = async () => {
      while (cursor < docPlan.sections.length) {
        const idx = cursor++;
        const sec = docPlan.sections[idx];
        const secPrompt = `You are teaching ${sec.title} of the chapter "${cleanTopic}" (Class ${standard} ${board}, Subject: ${subject}, Mode: ${modeId}).

Read this ENTIRE section carefully and teach ALL important headings, concepts, definitions, formulas, and examples in simple everyday English.
- Preserve the chapter's headings & subheadings.
- Do NOT skip important definitions, formulas, or solved steps.
- Do NOT invent facts outside the text. Tag any extra analogy/example you add with **[AI Added Example]**.
- Use short sentences, numbered steps (**Step 1:**, **Step 2:**...), and clean \`\`\`formula blocks (no raw LaTeX).

SECTION SOURCE TEXT:
"""
${sec.text}
"""
${teacherInstructions ? `\nSPECIAL INSTRUCTIONS: ${teacherInstructions.trim()}\n` : ''}
Start with:
## ${sec.title}
Then explain every concept in this section clearly with **What Does It Mean?**, **Step-by-Step Explanation**, **Easy Example**, **Formulas (if any)**, and **Key Points from this Section**.`;

        const aiRes = await callGeminiForSummary(secPrompt, systemInstruction, {
          maxOutputTokens: 3584
        });
        apiCallsCount++;
        sectionOutputs[idx] = aiRes.text;
        usedProvider = aiRes.provider;
        usedModel = aiRes.model;
        if (aiRes.fallbackUsed) anyFallbackUsed = true;
        totalInputTokens += aiRes.usage?.promptTokenCount || 0;
        totalOutputTokens += aiRes.usage?.candidatesTokenCount || 0;
      }
    };

    await Promise.all(Array.from({ length: concurrency }, worker));

    // Combine all section summaries + 1 fast unified Difficult Words & Quick Revision wrap-up
    const combinedSections = sectionOutputs.join('\n\n---\n\n');
    let wrapUp = '';
    try {
      const wrapPrompt = `Based on the complete chapter summary below for "${cleanTopic}" (Class ${standard} ${subject}), create ONLY two short closing sections in simple English:
## Difficult Words Explained (Full Chapter Glossary)
List 8–10 key terms from the chapter with 1-line simple meanings.

## Quick Revision (Full Chapter Recap)
Write a clear 5–6 sentence revision paragraph covering the entire chapter from start to finish.

CHAPTER SUMMARY EXCERPT:
${combinedSections.slice(0, 10000)}`;
      const wrapRes = await callGeminiForSummary(wrapPrompt, systemInstruction, { maxOutputTokens: 1536 });
      apiCallsCount++;
      wrapUp = `\n\n---\n\n${wrapRes.text}`;
      totalInputTokens += wrapRes.usage?.promptTokenCount || 0;
      totalOutputTokens += wrapRes.usage?.candidatesTokenCount || 0;
    } catch (_) {}

    finalMarkdown = `# ${cleanTopic} — Complete Chapter Study Guide (${modeId})\n\n` +
      `> **Full Chapter Coverage:** Summarized all **${docPlan.sections.length} sections** (${docPlan.totalPagesRead} pages read, ${docPlan.coveragePercent}% text covered) in simple English.\n\n` +
      combinedSections +
      wrapUp;
  }

  // Prepend honest warning banner inside markdown if any PDF pages were unreadable
  if (extractionWarnings.length > 0) {
    const warnBlock = `> **Note on Document Extraction:** ${extractionWarnings.join(' ')}\n\n`;
    finalMarkdown = warnBlock + finalMarkdown;
  }

  const metrics = computeSummaryMetrics(finalMarkdown, fullSourceTextForMetrics);
  const totalMs = Date.now() - tStart;

  // Create interactive follow-up session
  const sessionId = createLearningSession({
    standard,
    board,
    subject,
    topic: cleanTopic,
    mode: modeId,
    sourceText: fullSourceTextForMetrics,
    summary: finalMarkdown,
    sourcesUsed: sourcesSummary,
    userId
  });

  // 5. Save safely to existing TopicSummary table (no schema changes!)
  const titleText = `${cleanTopic} – ${modeId} (${standard} ${subject})`;
  let savedRecord = null;
  if (!skipDbSave) {
    try {
      savedRecord = await prisma.topicSummary.create({
        data: {
          userId: userId || null,
          schoolId: schoolId || null,
          standard,
          board,
          subject,
          topic: sanitizeForDb(cleanTopic),
          style: modeId,
          title: sanitizeForDb(titleText),
          summary: sanitizeForDb(finalMarkdown),
          teacherInstructions: sanitizeForDb(teacherInstructions),
          sourcesUsed: sourcesSummary,
          provider: usedProvider,
          model: usedModel
        }
      });
    } catch (dbErr) {
      console.warn('⚠️ Warning: Failed to save topic summary to database:', dbErr.message);
    }
  }

  const result = {
    success: true,
    id: savedRecord?.id || `SUM-${Date.now()}`,
    sessionId,
    title: titleText,
    summary: finalMarkdown,
    standard,
    board,
    subject,
    topic: cleanTopic,
    style: modeId,
    mode: modeId,
    sourcesUsed: sourcesSummary,
    hasSourceDocument,
    sectionsProcessed: Math.max(1, docPlan.sections.length),
    pagesRead: docPlan.totalPagesRead,
    sourceCoveragePercent: docPlan.coveragePercent,
    extractionWarnings,
    metrics,
    provider: usedProvider,
    model: usedModel,
    fallbackUsed: anyFallbackUsed,
    cached: false,
    apiUsage: {
      calls: apiCallsCount,
      inputTokens: totalInputTokens,
      outputTokens: totalOutputTokens,
      tier: 'Gemini Free Tier'
    },
    timings: { totalMs },
    createdAt: savedRecord?.createdAt || new Date().toISOString()
  };

  summaryCache.set(cacheKey, { ts: Date.now(), data: result });
  return result;
}

// -------------------------------------------------------------
// ChatGPT-Like Interactive Follow-Up Tutor (Phase 7)
// Maintains full chapter context without re-uploading!
// -------------------------------------------------------------
const FOLLOW_UP_ACTION_PROMPTS = {
  simpler: 'Explain this even more simply — use very easy everyday English as if explaining to a younger student, with short sentences and a simple analogy.',
  step_by_step: 'Break this topic down into super-clear numbered steps (Step 1, Step 2, Step 3...) so I can follow each link in the chain without getting confused.',
  another_example: 'Give me 2 brand-new, relatable everyday Indian real-life examples of this concept and explain clearly how each example connects back to the lesson. Tag added examples with **[AI Added Example]**.',
  explain_formula: 'List the key formula(s) / equation(s) for this topic in clean ```formula blocks, explain EVERY symbol and its SI unit in plain English, explain WHY the formula is used, and walk through 1 easy numerical example step by step.',
  exam_answer: 'Write a model exam-oriented answer for this topic (for 3 Marks and 5 Marks) showing exact mark-scoring definitions, bullet points, formula/diagram notes, and common mistakes to avoid.',
  quiz_me: 'Ask me 4 quick practice questions (2 Easy MCQs + 2 Short Conceptual questions) based strictly on this topic/chapter so I can test my understanding. Put an **Answer Key (Hidden Check)** section at the bottom with brief explanations.',
  short_revision: 'Give me a super crisp 1-minute revision card (5–7 short bullet points + key formula/definition) so I can revise right before an exam.'
};

export async function answerSummaryFollowUp({
  sessionId = null,
  action = null,
  question = '',
  selectedExcerpt = '',
  fallbackContext = null
}) {
  const tStart = Date.now();
  let session = getLearningSession(sessionId);

  // Gracefully support follow-ups even after a server restart using client-supplied summary metadata
  if (!session && fallbackContext && fallbackContext.summary) {
    const newId = createLearningSession({
      standard: fallbackContext.standard || '10th',
      board: fallbackContext.board || 'CBSE',
      subject: fallbackContext.subject || 'Science',
      topic: fallbackContext.topic || 'Current Lesson',
      mode: fallbackContext.mode || 'Easy Explanation',
      sourceText: fallbackContext.sourceText || '',
      summary: fallbackContext.summary,
      sourcesUsed: fallbackContext.sourcesUsed || [],
      userId: fallbackContext.userId || null
    });
    session = getLearningSession(newId);
  }

  if (!session) {
    const err = new Error('Learning session expired. Please generate or open a summary first.');
    err.status = 400;
    throw err;
  }

  const userGoal = (action && FOLLOW_UP_ACTION_PROMPTS[action])
    ? FOLLOW_UP_ACTION_PROMPTS[action]
    : String(question || '').trim();

  if (!userGoal) {
    const err = new Error('Please choose a follow-up option or type a question.');
    err.status = 400;
    throw err;
  }

  const systemInstruction = buildTeachingSystemInstruction({
    standard: session.standard,
    board: session.board,
    subject: session.subject,
    modeId: 'Easy Explanation',
    hasSourceDocument: Boolean(session.sourceText)
  });

  const recentTurns = session.history.slice(-4)
    .map(h => `Student: ${h.question}\nTeacher: ${h.answer.slice(0, 700)}`)
    .join('\n\n');

  let prompt = `You are continuing to teach "${session.topic}" to a Class ${session.standard} (${session.board}) ${session.subject} student.\n\n`;
  if (session.sourceText) {
    prompt += `UPLOADED CHAPTER SOURCE CONTEXT (do NOT invent facts outside this source; tag any extra analogy with **[AI Added Example]**):\n"""\n${session.sourceText.slice(0, 7000)}\n"""\n\n`;
  }
  prompt += `PREVIOUSLY GENERATED LESSON SUMMARY:\n"""\n${session.summary.slice(0, 6000)}\n"""\n\n`;
  if (recentTurns) {
    prompt += `RECENT Q&A IN THIS SESSION:\n${recentTurns}\n\n`;
  }
  if (selectedExcerpt && selectedExcerpt.trim()) {
    prompt += `SPECIFIC PARAGRAPH / PART STUDENT ASKED ABOUT:\n"""\n${selectedExcerpt.trim().slice(0, 1500)}\n"""\n\n`;
  }
  prompt += `STUDENT'S FOLLOW-UP REQUEST:\n${userGoal}\n\nRespond directly like a patient, clear teacher in simple English with numbered steps and clean \`\`\`formula blocks (no raw LaTeX).`;

  const aiRes = await callGeminiForSummary(prompt, systemInstruction, {
    maxOutputTokens: 2560
  });

  session.history.push({
    action: action || 'custom',
    question: question || action,
    answer: aiRes.text,
    ts: Date.now()
  });
  if (session.history.length > 10) session.history.shift();
  session.ts = Date.now();

  return {
    success: true,
    sessionId: session.id,
    action: action || 'custom',
    answer: aiRes.text,
    provider: aiRes.provider,
    model: aiRes.model,
    fallbackUsed: aiRes.fallbackUsed,
    timings: { totalMs: Date.now() - tStart }
  };
}
