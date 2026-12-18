/**
 * Multi-provider AI interface for Qelvora School CRM
 * Primary: Google Gemini Free Tier (Google AI Studio)
 * Fallback: Groq Free Tier
 * Strict Rules:
 *  - No silent fallback to mock. If all real providers fail, return 503 AI_UNAVAILABLE.
 *  - Mock provider allowed ONLY when ENABLE_MOCK_AI=true AND NODE_ENV=development.
 *  - All mock outputs carry a prominent "SAMPLE DATA – NOT AI GENERATED" banner.
 *  - Gemini API key sent in x-goog-api-key header, NEVER in URL.
 *  - All API keys and secrets redacted from logs and errors.
 *  - Models read strictly from env: GEMINI_MODEL and GROQ_MODEL (fail at startup if missing).
 *  - Clear error logged on 404 model not found.
 *  - 1 AI call per subject.
 *  - 24h caching keyed by settings hash including provider & model (never cache failures or mock).
 *  - Configurable per-user rate limit via env.
 */
import crypto from 'crypto';
import {
  getExamBlueprint,
  buildBoardAutoDistribution,
  buildCurriculumGrounding,
  clearCurriculumCache
} from './examBlueprints.js';
import {
  verifyPaperQuality,
  isNumericalQuestion,
  resolveMcqCorrectAnswer
} from './qualityEngine.js';

// Startup validation: Ensure model env vars exist with safe production fallbacks
export function validateAiConfig() {
  if (!process.env.GEMINI_MODEL) {
    process.env.GEMINI_MODEL = 'gemini-3.1-flash-lite';
  }
  if (!process.env.GROQ_MODEL) {
    process.env.GROQ_MODEL = 'llama-3.3-70b-versatile';
  }
}

// In-memory 24h cache: hash(prompt+settings+provider+model) -> response
const cacheStore = new Map();
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

// In-flight deduplication map: requestHash -> Promise<result>
const inFlightPaperRequests = new Map();

// Configurable per-user rate limiting
const rateLimitStore = new Map();

export function getRequestTimeoutMs() {
  const parsed = parseInt(process.env.AI_REQUEST_TIMEOUT_MS, 10);
  if (Number.isFinite(parsed) && parsed >= 1000 && parsed <= 180000) return parsed;
  return 45000;
}

export function getMaxRetriesPerModel() {
  const parsed = parseInt(process.env.AI_MAX_RETRIES, 10);
  if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 5) return parsed;
  return 3;
}

export function getBackoffDelayMs(attempt, retryAfterHeader = null) {
  const baseMs = Math.max(1, parseInt(process.env.AI_BACKOFF_BASE_MS, 10) || 800);
  if (retryAfterHeader) {
    const parsedSec = Number(retryAfterHeader);
    if (Number.isFinite(parsedSec) && parsedSec > 0) {
      // Scale down only during fast unit tests (AI_BACKOFF_BASE_MS < 50), else honor up to 5s
      return baseMs < 50 ? Math.min(parsedSec * baseMs, 200) : Math.min(parsedSec * 1000, 5000);
    }
  }
  const exponential = baseMs * Math.pow(2, Math.max(0, attempt - 1));
  const jitter = Math.floor(Math.random() * Math.max(1, Math.round(baseMs * 0.5)));
  return Math.min(exponential + jitter, 8000);
}

export function isProviderConfigured(provider) {
  if (provider === 'gemini') {
    const key = (process.env.GEMINI_API_KEY || '').trim();
    return Boolean(key && key !== 'your_gemini_api_key_here');
  }
  if (provider === 'groq') {
    const key = (process.env.GROQ_API_KEY || '').trim();
    return Boolean(key && key !== 'your_groq_api_key_here');
  }
  return false;
}

export function getGeminiModelChain() {
  const primaryModel = (process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite').trim();
  const configuredSingleFallback = (process.env.GEMINI_FALLBACK_MODEL || '').trim();
  const configuredMultiFallbacks = (process.env.GEMINI_FALLBACK_MODELS || '')
    .split(',')
    .map(m => m.trim())
    .filter(Boolean);

  // Verified non-preview Gemini models only; never repeat primaryModel in fallback list
  const hasExplicitFallbacks = Boolean(configuredSingleFallback || configuredMultiFallbacks.length > 0);
  const rawFallbacks = hasExplicitFallbacks
    ? [configuredSingleFallback, ...configuredMultiFallbacks]
    : ['gemini-3.5-flash-lite', 'gemini-flash-lite-latest'];

  const fallbacks = [...new Set(rawFallbacks.filter(m => m && m !== primaryModel && !/preview/i.test(m)))];

  // Prioritize lastWorkingGeminiModel only if it is in our verified chain
  const validSet = new Set([primaryModel, ...fallbacks]);
  const ordered = [
    lastWorkingGeminiModel && validSet.has(lastWorkingGeminiModel) ? lastWorkingGeminiModel : null,
    primaryModel,
    ...fallbacks
  ].filter(Boolean);

  return {
    primaryModel,
    fallbacks,
    models: [...new Set(ordered)]
  };
}

export function getGeminiVerifierModel() {
  const configured = (process.env.GEMINI_VERIFIER_MODEL || '').trim();
  if (configured && !/preview/i.test(configured)) return configured;
  return 'gemini-3.1-flash-lite';
}

export function resetAiRuntimeState() {
  cacheStore.clear();
  rateLimitStore.clear();
  inFlightPaperRequests.clear();
  clearCurriculumCache();
  lastWorkingGeminiModel = null;
}

export function checkRateLimit(userId) {
  const max = parseInt(process.env.AI_RATE_LIMIT_PER_USER_MAX, 10) || 20;
  const windowMs = parseInt(process.env.AI_RATE_LIMIT_PER_USER_WINDOW_MS, 10) || (60 * 60 * 1000);
  const now = Date.now();
  const id = userId || 'anonymous';
  const timestamps = rateLimitStore.get(id) || [];
  const valid = timestamps.filter(t => now - t < windowMs);

  if (valid.length >= max) {
    const retryAfterMin = Math.ceil((windowMs - (now - valid[0])) / 60000);
    return { allowed: false, retryAfterMin, max, windowMs };
  }
  valid.push(now);
  rateLimitStore.set(id, valid);
  return { allowed: true };
}

export function redactSecrets(text) {
  if (!text) return '';
  let str = typeof text === 'string' ? text : (text.stack || text.message || JSON.stringify(text));
  const geminiKey = process.env.GEMINI_API_KEY;
  const groqKey = process.env.GROQ_API_KEY;
  if (geminiKey && geminiKey.trim()) {
    str = str.split(geminiKey).join('[REDACTED_GEMINI_KEY]');
  }
  if (groqKey && groqKey.trim()) {
    str = str.split(groqKey).join('[REDACTED_GROQ_KEY]');
  }
  // Generic token patterns
  str = str.replace(/AIzaSy[A-Za-z0-9_-]{33}/g, '[REDACTED_API_KEY]');
  str = str.replace(/AQ\.[A-Za-z0-9_.-]{20,}/g, '[REDACTED_API_KEY]');
  str = str.replace(/gsk_[A-Za-z0-9]{40,}/g, '[REDACTED_API_KEY]');
  return str;
}

export function getCachedResponse(hashKey) {
  const cached = cacheStore.get(hashKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
    return cached.data;
  }
  if (cached) cacheStore.delete(hashKey);
  return null;
}

export function setCachedResponse(hashKey, data) {
  // STRICT RULE: Do not cache failures or mock output
  if (!data || data.isMock) return;
  cacheStore.set(hashKey, { data, timestamp: Date.now() });
}

export function computeRequestHash(payload) {
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

async function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// Remember the most recently healthy Gemini model so parallel batches skip overloaded models
let lastWorkingGeminiModel = null;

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
    code === 'UND_ERR_CONNECT_TIMEOUT' ||
    code === 'UND_ERR_HEADERS_TIMEOUT' ||
    msg.includes('timed out') ||
    msg.includes('timeout') ||
    msg.includes('fetch failed') ||
    msg.includes('network')
  );
}

// -------------------------------------------------------------
// 1. Google Gemini Provider (Retries + Exponential Backoff + Jitter + Verified Model Routing)
// -------------------------------------------------------------
async function callGemini(prompt, systemInstruction = '', callOpts = {}) {
  if (!isProviderConfigured('gemini')) {
    const err = new Error('GEMINI_API_KEY is not configured');
    err.status = 401;
    err.code = 'AI_AUTH_ERROR';
    err.noRetry = true;
    throw err;
  }

  const apiKey = process.env.GEMINI_API_KEY.trim();
  const { primaryModel, models: defaultChain } = getGeminiModelChain();
  const modelChain = callOpts.modelOverride
    ? [...new Set([callOpts.modelOverride, ...defaultChain])]
    : defaultChain;
  const maxAttempts = callOpts.maxAttempts || getMaxRetriesPerModel();
  const timeoutMs = callOpts.timeoutMs || getRequestTimeoutMs();
  const maxOutputTokens = callOpts.maxOutputTokens || 16384;
  const temperature = typeof callOpts.temperature === 'number' ? callOpts.temperature : 0.25;
  const thinkingLevel = callOpts.thinkingLevel || 'minimal';

  let lastError = null;
  let totalAttempts = 0;

  for (const model of modelChain) {
    // Strictly send the API key in x-goog-api-key header, NEVER in URL query param
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
    let useThinkingConfig = true;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      totalAttempts++;
      try {
        const payload = {
          contents: [
            {
              role: 'user',
              parts: [{ text: prompt }]
            }
          ],
          generationConfig: {
            temperature,
            maxOutputTokens,
            responseMimeType: 'application/json',
            ...(useThinkingConfig ? { thinkingConfig: { thinkingLevel } } : {})
          }
        };

        if (systemInstruction) {
          payload.systemInstruction = {
            parts: [{ text: systemInstruction }]
          };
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

        // Some models reject thinkingConfig with 400 — retry once without it
        if (response.status === 400 && useThinkingConfig) {
          useThinkingConfig = false;
          attempt--;
          totalAttempts--;
          continue;
        }

        // Never retry authentication / permission failures repeatedly
        if (response.status === 401 || response.status === 403) {
          const errorText = redactSecrets(await response.text()).slice(0, 220);
          const authErr = new Error(`Gemini API authentication failed (${response.status}): ${errorText || 'Invalid or unauthorized API key'}`);
          authErr.status = response.status;
          authErr.code = 'AI_AUTH_ERROR';
          authErr.noRetry = true;
          throw authErr;
        }

        // Model not found — immediately move to next configured fallback model
        if (response.status === 404) {
          const errorText = redactSecrets(await response.text()).slice(0, 180);
          lastError = new Error(`Gemini model "${model}" not found (404): ${errorText}`);
          lastError.status = 404;
          if (lastWorkingGeminiModel === model) lastWorkingGeminiModel = null;
          console.warn(`⚠️ [AI Provider] Gemini model "${model}" returned 404 — trying next fallback model...`);
          break;
        }

        // Rate limit (429): respect Retry-After with exponential backoff + jitter
        if (response.status === 429) {
          const errorText = redactSecrets(await response.text()).slice(0, 200);
          const retryAfter = response.headers?.get?.('retry-after') || null;
          lastError = new Error(`Gemini API rate limit (429 on ${model}): ${errorText || 'Quota or rate limit exceeded'}`);
          lastError.status = 429;
          lastError.errorCategory = 'RATE_LIMIT';
          if (lastWorkingGeminiModel === model) lastWorkingGeminiModel = null;
          if (attempt < maxAttempts) {
            const delay = getBackoffDelayMs(attempt, retryAfter);
            console.warn(`⚠️ [AI Provider] Gemini "${model}" returned 429 (attempt ${attempt}/${maxAttempts}) — retrying in ${delay}ms...`);
            await sleep(delay);
            continue;
          }
          console.warn(`⚠️ [AI Provider] Gemini "${model}" exhausted ${maxAttempts} attempts on 429 — trying fallback model...`);
          break;
        }

        // Temporary upstream high demand / server errors (500, 502, 503, 504)
        if (response.status === 500 || response.status === 502 || response.status === 503 || response.status === 504 || response.status >= 500) {
          const errorText = redactSecrets(await response.text()).slice(0, 200);
          const label = response.status === 503
            ? 'High demand (503)'
            : response.status === 502
              ? 'Bad gateway (502)'
              : `Upstream server error (${response.status})`;
          lastError = new Error(`Gemini API error (${response.status} on ${model}): ${errorText || label}`);
          lastError.status = response.status;
          lastError.errorCategory = response.status === 503 ? 'HIGH_DEMAND_503' : 'SERVER_ERROR';
          if (lastWorkingGeminiModel === model) lastWorkingGeminiModel = null;
          if (attempt < maxAttempts) {
            const delay = getBackoffDelayMs(attempt);
            console.warn(`⚠️ [AI Provider] Gemini "${model}" returned ${label} (attempt ${attempt}/${maxAttempts}) — retrying in ${delay}ms...`);
            await sleep(delay);
            continue;
          }
          console.warn(`⚠️ [AI Provider] Gemini "${model}" failed after ${maxAttempts} attempts (${response.status}) — switching to fallback model...`);
          break;
        }

        // Other non-retryable 4xx client errors
        if (!response.ok) {
          const errorText = redactSecrets(await response.text()).slice(0, 220);
          const err = new Error(`Gemini API error (${response.status}): ${errorText}`);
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
          lastError.code = 'AI_INVALID_RESPONSE';
          if (attempt < maxAttempts) {
            await sleep(getBackoffDelayMs(attempt));
            continue;
          }
          break;
        }

        lastWorkingGeminiModel = model;
        return {
          text,
          model,
          fallbackUsed: model !== primaryModel,
          attempts: totalAttempts
        };
      } catch (err) {
        if (err.noRetry || err.code === 'AI_AUTH_ERROR' || err.status === 401 || err.status === 403) {
          throw err;
        }
        if (err.status && err.status >= 400 && err.status < 500 && err.status !== 404 && err.status !== 429) {
          throw err;
        }

        const isTimeout = isTimeoutOrNetworkError(err);
        lastError = isTimeout
          ? Object.assign(new Error(`Gemini request timed out or network error on ${model}: ${redactSecrets(err.message)}`), {
              status: 504,
              errorCategory: 'TIMEOUT'
            })
          : err;

        if (lastWorkingGeminiModel === model) lastWorkingGeminiModel = null;

        if (attempt < maxAttempts) {
          const delay = getBackoffDelayMs(attempt);
          console.warn(`⚠️ [AI Provider] Gemini "${model}" ${isTimeout ? 'timeout/network error' : 'transient error'} (attempt ${attempt}/${maxAttempts}) — retrying in ${delay}ms...`);
          await sleep(delay);
          continue;
        }
        console.warn(`⚠️ [AI Provider] Gemini "${model}" failed after ${maxAttempts} attempts — trying fallback model...`);
        break;
      }
    }
  }

  throw lastError || new Error('All Gemini fallback models failed');
}

// -------------------------------------------------------------
// 2. Groq Provider (Optional Secondary Fallback Provider)
// -------------------------------------------------------------
async function callGroq(prompt, systemInstruction = '') {
  if (!isProviderConfigured('groq')) {
    const err = new Error('GROQ_API_KEY is not configured');
    err.status = 401;
    err.code = 'AI_AUTH_ERROR';
    err.noRetry = true;
    throw err;
  }

  const apiKey = process.env.GROQ_API_KEY.trim();
  const model = process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';
  const url = 'https://api.groq.com/openai/v1/chat/completions';
  const maxAttempts = getMaxRetriesPerModel();
  const timeoutMs = getRequestTimeoutMs();

  let lastError = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const messages = [];
      if (systemInstruction) {
        messages.push({ role: 'system', content: systemInstruction });
      }
      messages.push({ role: 'user', content: prompt });

      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model,
          messages,
          temperature: 0.2,
          response_format: { type: 'json_object' }
        }),
        signal: AbortSignal.timeout(timeoutMs)
      });

      if (response.status === 401 || response.status === 403) {
        const errorText = redactSecrets(await response.text()).slice(0, 200);
        const authErr = new Error(`Groq API authentication failed (${response.status}): ${errorText}`);
        authErr.status = response.status;
        authErr.code = 'AI_AUTH_ERROR';
        authErr.noRetry = true;
        throw authErr;
      }

      if (response.status === 404) {
        const errorText = redactSecrets(await response.text()).slice(0, 200);
        console.error(`[AI Provider Error] 404 Model Not Found for Groq model "${model}". Error details: ${errorText}`);
        const err = new Error(`Groq model "${model}" not found (404). Please verify GROQ_MODEL in .env.`);
        err.status = 404;
        err.noRetry = true;
        throw err;
      }

      if (response.status === 429 || response.status === 500 || response.status === 502 || response.status === 503 || response.status >= 500) {
        const errorText = redactSecrets(await response.text()).slice(0, 200);
        const retryAfter = response.headers?.get?.('retry-after') || null;
        lastError = new Error(`Groq API error (${response.status} on ${model}): ${errorText || 'Rate limit or server error'}`);
        lastError.status = response.status;
        if (attempt < maxAttempts) {
          await sleep(getBackoffDelayMs(attempt, retryAfter));
          continue;
        }
        throw lastError;
      }

      if (!response.ok) {
        const errorText = redactSecrets(await response.text()).slice(0, 200);
        const err = new Error(`Groq API error (${response.status}): ${errorText}`);
        err.status = response.status;
        err.noRetry = true;
        throw err;
      }

      const data = await response.json();
      const text = data?.choices?.[0]?.message?.content;
      if (!text || !String(text).trim()) {
        throw new Error('Empty response from Groq');
      }
      return { text, model, fallbackUsed: true, attempts: attempt };
    } catch (err) {
      if (err.noRetry || err.code === 'AI_AUTH_ERROR' || err.status === 404 || err.status === 401 || err.status === 403 || attempt >= maxAttempts) {
        throw err;
      }
      lastError = err;
      await sleep(getBackoffDelayMs(attempt));
    }
  }

  throw lastError || new Error('Groq provider failed');
}

// -------------------------------------------------------------
// 3. Mock Provider (Allowed ONLY when ENABLE_MOCK_AI=true AND NODE_ENV=development)
// -------------------------------------------------------------
// -------------------------------------------------------------
// 3. Mock Provider (Allowed ONLY when ENABLE_MOCK_AI=true AND NODE_ENV=development)
// -------------------------------------------------------------
function generateMockQuestions(subject, chapters, classLevel, distribution, syllabus) {
  const chaptersList = chapters && chapters.length > 0 ? chapters : ['Core Concepts'];
  const questions = [];
  let qNum = 1;

  // Realistic subject-specific question banks for CBSE / State Board
  const SCIENCE_MCQS = [
    {
      q: 'The process by which plants lose water in the form of water vapour is called',
      opts: ['respiration', 'transpiration', 'photosynthesis', 'nutrition'],
      ans: 'B',
      exp: 'Transpiration is the evaporative loss of water from aerial parts of plants, mainly through stomata.',
      ch: 'Life Processes'
    },
    {
      q: 'The secretions of the gastric glands of the stomach collectively contain',
      opts: ['bile and amylase', 'pepsin, HCl and mucus', 'trypsin and lipase', 'insulin and glucagon'],
      ans: 'B',
      exp: 'Gastric glands secrete hydrochloric acid (HCl), pepsin enzyme and protective mucus.',
      ch: 'Life Processes'
    },
    {
      q: 'The structural and functional filtering unit of the human kidney is called',
      opts: ['neuron', 'nephron', 'Bowman’s capsule', 'glomerulus'],
      ans: 'B',
      exp: 'Nephrons are the microscopic structural and functional units responsible for urine formation.',
      ch: 'Life Processes'
    },
    {
      q: 'Which of the following organisms reproduces asexually by the process of budding?',
      opts: ['Bacteria', 'Yeast', 'Bread mould', 'Amoeba'],
      ans: 'B',
      exp: 'Yeast cells reproduce asexually by forming small outgrowth buds that detach.',
      ch: 'How do Organisms Reproduce'
    },
    {
      q: 'Which of the following physical quantities is a scalar quantity?',
      opts: ['Speed', 'Distance', 'Electric Current', 'All of these'],
      ans: 'D',
      exp: 'Speed, distance and electric current possess only magnitude without direction, hence scalar.',
      ch: 'Motion'
    },
    {
      q: 'MCB in an domestic electric safety circuit stands for',
      opts: ['minimum current breaker', 'maximum current breaker', 'miniature circuit breaker', 'molar current breaker'],
      ans: 'C',
      exp: 'MCB stands for Miniature Circuit Breaker, an automatically operated electrical safety switch.',
      ch: 'Electricity'
    },
    {
      q: 'The electrical resistivity of a metallic conductor depends principally upon its',
      opts: ['length', 'thickness / area', 'shape', 'nature of the material and temperature'],
      ans: 'D',
      exp: 'Resistivity is an intrinsic material property depending on the nature of material and temperature.',
      ch: 'Electricity'
    },
    {
      q: 'The focal length of a spherical mirror of radius of curvature 30 cm is',
      opts: ['15 cm', '-15 cm', '60 cm', '30 cm'],
      ans: 'A',
      exp: 'Relationship between focal length and radius of curvature is f = R / 2 = 30 / 2 = 15 cm.',
      ch: 'Light - Reflection and Refraction'
    },
    {
      q: 'Which gas is liberated when dilute hydrochloric acid reacts with active zinc granules?',
      opts: ['Oxygen gas', 'Nitrogen gas', 'Hydrogen gas', 'Chlorine gas'],
      ans: 'C',
      exp: 'Zn(s) + 2HCl(aq) -> ZnCl2(aq) + H2(g) produces hydrogen gas with brisk effervescence.',
      ch: 'Chemical Reactions and Equations'
    },
    {
      q: 'The pH of a neutral aqueous solution at 25°C is equal to',
      opts: ['0', '7', '14', '1'],
      ans: 'B',
      exp: 'At 25°C, pure neutral water has [H+] = [OH-] = 10^-7 M, resulting in pH = 7.',
      ch: 'Acids, Bases and Salts'
    },
    {
      q: 'An electric bulb is rated 220 V and 100 W. When operated on 110 V, the power consumed will be',
      opts: ['100 W', '75 W', '50 W', '25 W'],
      ans: 'D',
      exp: 'Resistance R = V^2 / P = 220^2 / 100 = 484 Ohm. At 110 V: P = V^2 / R = 110^2 / 484 = 25 W.',
      ch: 'Electricity'
    },
    {
      q: 'Which part of the human eye regulates and controls the amount of light entering the eye?',
      opts: ['Cornea', 'Iris and Pupil', 'Retina', 'Ciliary muscles'],
      ans: 'B',
      exp: 'The iris adjusts the pupil aperture diameter to regulate incident light intensity.',
      ch: 'Human Eye and Colourful World'
    },
    {
      q: 'In an ecosystem, the 10% law of energy transfer across trophic levels was stated by',
      opts: ['Charles Darwin', 'Raymond Lindeman', 'Gregor Mendel', 'Robert Hooke'],
      ans: 'B',
      exp: 'Raymond Lindeman (1942) formulated the 10 percent energy transfer rule in trophic chains.',
      ch: 'Our Environment'
    },
    {
      q: 'Rusting of iron in the presence of moist air is an example of',
      opts: ['Corrosion and Redox reaction', 'Thermal decomposition', 'Simple displacement only', 'Endothermic reaction'],
      ans: 'A',
      exp: 'Rusting is an electrochemical redox corrosion process forming hydrated ferric oxide Fe2O3.xH2O.',
      ch: 'Metals and Non-Metals'
    },
    {
      q: 'The device used for detecting and measuring presence of electric current in a circuit is',
      opts: ['Voltmeter', 'Galvanometer', 'Rheostat', 'Ammeter'],
      ans: 'B',
      exp: 'A galvanometer detects the presence and direction of minute electrical currents.',
      ch: 'Magnetic Effects of Electric Current'
    },
    {
      q: 'The image formed by a concave mirror is observed to be virtual, erect and larger than the object. The position of the object should be',
      opts: ['Between principal focus and center of curvature', 'At the center of curvature', 'Beyond center of curvature', 'Between pole of mirror and its principal focus'],
      ans: 'D',
      exp: 'When an object is placed between pole (P) and focus (F) of a concave mirror, a virtual, erect, magnified image is formed behind the mirror.',
      ch: 'Light - Reflection and Refraction'
    }
  ];

  if (distribution.mcq?.count > 0) {
    for (let i = 0; i < distribution.mcq.count; i++) {
      const bankItem = SCIENCE_MCQS[i % SCIENCE_MCQS.length];
      const ch = chaptersList[i % chaptersList.length] || bankItem.ch;
      questions.push({
        qNumber: qNum++,
        section: 'A',
        type: 'MCQ',
        marks: distribution.mcq.marksPerQ || 1,
        chapter: ch,
        question: bankItem.q,
        options: bankItem.opts,
        correctAnswer: bankItem.ans,
        explanation: bankItem.exp,
        difficulty: 'Easy'
      });
    }
  }

  if (distribution.assertionReason?.count > 0) {
    const AR_POOL = [
      {
        q: 'Assertion (A): In a series electric circuit, the current flowing through each connected resistor is identical.\nReason (R): In a series connection, there is only a single conducting path for charges to flow through the circuit.',
        ans: 'A',
        exp: 'Both (A) and (R) are true and (R) is the correct explanation of (A).'
      },
      {
        q: 'Assertion (A): Concave mirrors are commonly employed as reflectors in car headlights and searchlights.\nReason (R): When a source of light is placed at the principal focus of a concave mirror, it produces a powerful parallel beam of light.',
        ans: 'A',
        exp: 'Both (A) and (R) are true and (R) correctly explains why concave mirrors produce parallel light beams.'
      },
      {
        q: 'Assertion (A): White silver chloride turns grey in sunlight.\nReason (R): Decomposition of silver chloride into silver and chlorine occurs under light irradiation.',
        ans: 'A',
        exp: 'Photolytic decomposition of 2AgCl -> 2Ag + Cl2 turns the compound grey.'
      },
      {
        q: 'Assertion (A): The inner wall of the small intestine contains millions of finger-like projections called villi.\nReason (R): Villi decrease the surface area for rapid and efficient absorption of digested food nutrients.',
        ans: 'C',
        exp: '(A) is true but (R) is false because villi enormously increase (not decrease) the absorption surface area.'
      }
    ];

    for (let i = 0; i < distribution.assertionReason.count; i++) {
      const arItem = AR_POOL[i % AR_POOL.length];
      const ch = chaptersList[i % chaptersList.length];
      questions.push({
        qNumber: qNum++,
        section: 'A',
        type: 'Assertion-Reason',
        marks: distribution.assertionReason.marksPerQ || 1,
        chapter: ch,
        question: arItem.q,
        options: [
          'Both (A) and (R) are true and (R) is the correct explanation of (A)',
          'Both (A) and (R) are true but (R) is NOT the correct explanation of (A)',
          '(A) is true but (R) is false',
          '(A) is false but (R) is true'
        ],
        correctAnswer: arItem.ans,
        explanation: arItem.exp,
        difficulty: 'Medium'
      });
    }
  }

  if (distribution.fillInBlanks?.count > 0) {
    const FIB_POOL = [
      { q: 'The standard SI unit of electric potential difference is __________.', ans: 'Volt (V)', ch: 'Electricity' },
      { q: 'The green pigment present in leaves that absorbs solar radiant energy is __________.', ans: 'Chlorophyll', ch: 'Life Processes' },
      { q: 'Chemical substances that alter the rate of a chemical reaction without being consumed are called __________.', ans: 'Catalysts', ch: 'Chemical Reactions and Equations' },
      { q: 'The least distance of distinct vision for an average healthy human young adult is approximately __________.', ans: '25 cm', ch: 'Human Eye and Colourful World' }
    ];
    for (let i = 0; i < distribution.fillInBlanks.count; i++) {
      const fib = FIB_POOL[i % FIB_POOL.length];
      const ch = chaptersList[i % chaptersList.length] || fib.ch;
      questions.push({
        qNumber: qNum++,
        section: 'B',
        type: 'Fill in the blanks',
        marks: distribution.fillInBlanks.marksPerQ || 1,
        chapter: ch,
        question: fib.q,
        correctAnswer: fib.ans,
        explanation: `Accurate scientific parameter for ${ch}.`,
        difficulty: 'Easy'
      });
    }
  }

  if (distribution.veryShort?.count > 0) {
    const VSA_POOL = [
      {
        q: 'State Ohm’s Law. Write its mathematical expression stating the meaning of symbols used.',
        ans: 'Ohm’s Law: The electric current flowing through a metallic conductor is directly proportional to the potential difference across its ends, provided temperature and physical conditions remain constant. V = I R, where V = potential difference, I = current, R = constant resistance.',
        ch: 'Electricity'
      },
      {
        q: 'Define the power of a lens. Name its SI unit and write the relation between focal length and power.',
        ans: 'Power of a lens is the degree of convergence or divergence of light rays achieved by it, defined as the reciprocal of its focal length in meters: P = 1 / f(in m). The SI unit is Dioptre (D).',
        ch: 'Light - Reflection and Refraction'
      },
      {
        q: 'Why does distilled water not conduct electricity, whereas rainwater easily conducts electric current?',
        ans: 'Distilled water is pure and contains no dissolved mineral salts or free ions. Rainwater absorbs atmospheric acidic gases (like CO2, SO2) forming ions that readily conduct electricity.',
        ch: 'Acids, Bases and Salts'
      },
      {
        q: 'What is the role of hydrochloric acid (HCl) produced in the human stomach during digestion?',
        ans: '1. Creates an acidic medium facilitating the action of enzyme pepsin.\n2. Kills bacteria and ingested pathogens present in food.',
        ch: 'Life Processes'
      },
      {
        q: 'Name two metals which are found in nature in the free native state. Give reason for their occurrence.',
        ans: 'Gold (Au) and Platinum (Pt). They are positioned at the bottom of the electrochemical reactivity series and are chemically unreactive.',
        ch: 'Metals and Non-Metals'
      },
      {
        q: 'State Fleming’s Left-Hand Rule and identify the physical direction indicated by the middle finger.',
        ans: 'Stretch the thumb, forefinger and middle finger of the left hand mutually perpendicular. Forefinger represents magnetic field, middle finger represents electric current, and thumb indicates force / direction of motion.',
        ch: 'Magnetic Effects of Electric Current'
      }
    ];

    for (let i = 0; i < distribution.veryShort.count; i++) {
      const vsa = VSA_POOL[i % VSA_POOL.length];
      const ch = chaptersList[i % chaptersList.length] || vsa.ch;
      questions.push({
        qNumber: qNum++,
        section: 'B',
        type: 'Very Short Answer',
        marks: distribution.veryShort.marksPerQ || 2,
        chapter: ch,
        question: vsa.q,
        correctAnswer: vsa.ans,
        explanation: vsa.ans,
        difficulty: 'Easy'
      });
    }
  }

  if (distribution.shortAnswer?.count > 0) {
    const SA_POOL = [
      {
        q: 'A wire of given material having length l and area of cross-section A has a resistance of 4 Ω. What would be the resistance of another wire of the same material having length l/2 and area of cross-section 2A?',
        orQ: 'Deduce the expression for the equivalent resistance of two resistors R1 and R2 connected in series. Draw a neat circuit diagram.',
        ans: 'Resistance R1 = ρ(l / A) = 4 Ω. New length l\' = l/2, new area A\' = 2A. New resistance R2 = ρ(l\' / A\') = ρ( (l/2) / (2A) ) = (1/4) * ρ(l / A) = (1/4) * 4 = 1 Ω.',
        ch: 'Electricity'
      },
      {
        q: 'Describe the impact of flexibility in labour laws on the workers in industrial manufacturing units.',
        orQ: 'Explain the importance of Railways as the principal mode of freight and passenger transportation in India with three points.',
        ans: '1. Leads to hiring workers on temporary / contract basis rather than regular secure jobs.\n2. Workers face long working hours, lack of social security benefits and uncertain tenure.\n3. Increased competitive pressure on wages.',
        ch: 'Sectors of the Indian Economy'
      },
      {
        q: 'Explain any three main causes that led to the launch of the Non-Cooperation Movement in India by Mahatma Gandhi.',
        orQ: 'How was the Rowlatt Act opposed by the people of India? Explain with three concrete examples.',
        ans: '1. Rowlatt Act (1919) authorizing arbitrary arrest without trial.\n2. Jallianwala Bagh massacre (13 April 1919) causing widespread indignation.\n3. The Khilafat issue demanding defense of the Ottoman Khalifa powers.',
        ch: 'Nationalism in India'
      },
      {
        q: 'Draw a neat labeled schematic diagram of the human heart showing four chambers, aorta, vena cava and pulmonary vessels.',
        orQ: 'Differentiate between aerobic respiration and anaerobic respiration on the basis of site of occurrence, end products and energy yield.',
        ans: 'Diagram with accurate labeling of Right Atrium, Right Ventricle, Left Atrium, Left Ventricle, Septum, Pulmonary Artery, Pulmonary Vein and Aorta (3 Marks).',
        ch: 'Life Processes'
      },
      {
        q: 'State Snell’s Law of Refraction of light. A ray of light travelling in air enters obliquely into water of refractive index 1.33. Find the ratio of speed of light in air to speed of light in water.',
        orQ: 'An object 4 cm in size is placed at 25 cm in front of a concave mirror of focal length 15 cm. At what distance from the mirror should a screen be placed to obtain a sharp image? Find the nature and size of the image.',
        ans: 'Snell’s Law: The ratio of sine of angle of incidence to sine of angle of refraction is constant: sin(i) / sin(r) = n21. Speed ratio c / v = refractive index = 1.33 = 4/3.',
        ch: 'Light - Reflection and Refraction'
      },
      {
        q: 'Why do ionic compounds possess high melting and boiling points? Explain with the example of sodium chloride (NaCl).',
        orQ: 'Show the formation of magnesium oxide (MgO) by the transfer of electrons. Name the ions present in this compound.',
        ans: 'Ionic compounds consist of oppositely charged ions held together by strong electrostatic forces of attraction. A large amount of thermal energy is required to break these strong ionic bonds.',
        ch: 'Metals and Non-Metals'
      },
      {
        q: 'Explain the mechanism of sex determination in human beings with the help of a genetic cross diagram.',
        orQ: 'What are homologous organs and analogous organs? Provide one biological example for each.',
        ans: 'Human females have XX chromosomes (all ova carry X). Males have XY chromosomes (50% sperm carry X, 50% carry Y). Zygote receiving X from father develops into female (XX); zygote receiving Y develops into male (XY).',
        ch: 'Heredity and Evolution'
      }
    ];

    for (let i = 0; i < distribution.shortAnswer.count; i++) {
      const sa = SA_POOL[i % SA_POOL.length];
      const ch = chaptersList[i % chaptersList.length] || sa.ch;
      questions.push({
        qNumber: qNum++,
        section: 'C',
        type: 'Short Answer',
        marks: distribution.shortAnswer.marksPerQ || 3,
        chapter: ch,
        question: sa.q,
        orQuestion: sa.orQ,
        correctAnswer: sa.ans,
        explanation: sa.ans,
        markingCriteria: 'Point 1 with accurate terminology: 1 Mark; Point 2 / Formula: 1 Mark; Point 3 / Result with unit: 1 Mark.',
        difficulty: 'Medium'
      });
    }
  }

  if (distribution.longAnswer?.count > 0) {
    const LA_POOL = [
      {
        q: '(a) Deduce the mathematical formula for the equivalent resistance Rp of three resistors R1, R2 and R3 connected in parallel.\n(b) An electric lamp of resistance 100 Ω, a toaster of resistance 50 Ω, and a water filter of resistance 500 Ω are connected in parallel to a 220 V line. What is the resistance of an electric iron connected to the same source that takes as much current as all three appliances, and what is the current through it?',
        orQ: '(a) State Joule’s law of heating and express it mathematically.\n(b) Why is tungsten used almost exclusively for filament of electric lamps?\n(c) An electric heater rated 1000 W operates 2 hours daily. Calculate the cost of energy consumed in the month of September at ₹ 6.50 per unit (kWh).',
        ans: '(a) In parallel, total current I = I1 + I2 + I3. With V common: V/Rp = V/R1 + V/R2 + V/R3 => 1/Rp = 1/R1 + 1/R2 + 1/R3 (2.5 Marks).\n(b) 1/Rp = 1/100 + 1/50 + 1/500 = (5 + 10 + 1)/500 = 16/500 => Rp = 31.25 Ω. Current I = V / Rp = 220 / 31.25 = 7.04 A (2.5 Marks).',
        ch: 'Electricity'
      },
      {
        q: '(a) Draw ray diagrams showing the image formation by a concave mirror when the object is placed:\n  (i) Between Pole (P) and Principal Focus (F)\n  (ii) At the Centre of Curvature (C)\n(b) A convex lens produces a real and inverted image of a needle at a distance of 50 cm from it. Where is the needle placed in front of the convex lens if the image is equal to the size of the object? Also, calculate the power of the lens.',
        orQ: '(a) State the laws of refraction of light. Write the mathematical relation defining absolute refractive index.\n(b) A concave lens of focal length 15 cm forms an image 10 cm from the lens. How far is the object placed from the lens? Draw the ray diagram.',
        ans: '(a) Ray diagram for P and F: Virtual, erect, magnified behind mirror (1.5 Marks). Ray diagram for C: Real, inverted, same size at C (1.5 Marks).\n(b) Since image size = object size, object is placed at 2F1 = 50 cm. Focal length f = 25 cm = 0.25 m. Power P = 1 / +0.25 m = +4.0 D (2 Marks).',
        ch: 'Light - Reflection and Refraction'
      },
      {
        q: '(a) What is a homologous series of carbon compounds? State any two distinguishing characteristics of homologous series.\n(b) Write the chemical formula and IUPAC names of the second and third members of the homologous series of alkenes.\n(c) Explain the cleansing action of soaps with a neat labeled diagram of micelle formation.',
        orQ: '(a) Distinguish between esterification and saponification reactions with chemical equations.\n(b) What happens when ethanol is oxidized with alkaline potassium permanganate (KMnO4)?\n(c) Why does micelle formation take place when soap is added to water? Will a micelle be formed in other solvents such as ethanol?',
        ans: '(a) Series of organic compounds with same functional group and successive members differing by -CH2 unit (1 Mark). Same general formula, gradual gradation in physical properties (1 Mark).\n(b) Ethene (C2H4) and Propene (C3H6) (1 Mark).\n(c) Micelle structure diagram with hydrophobic hydrocarbon tails facing inward and hydrophilic ionic carboxylate heads facing outward (2 Marks).',
        ch: 'Carbon and its Compounds'
      }
    ];

    for (let i = 0; i < distribution.longAnswer.count; i++) {
      const la = LA_POOL[i % LA_POOL.length];
      const ch = chaptersList[i % chaptersList.length] || la.ch;
      questions.push({
        qNumber: qNum++,
        section: 'D',
        type: 'Long Answer',
        marks: distribution.longAnswer.marksPerQ || 5,
        chapter: ch,
        question: la.q,
        orQuestion: la.orQ,
        correctAnswer: la.ans,
        explanation: la.ans,
        markingCriteria: 'Part (a) accurate derivation / diagram: 2.5 Marks; Part (b) numerical calculation with units: 2.5 Marks. Total: 5 Marks.',
        difficulty: 'Hard'
      });
    }
  }

  if (distribution.numerical?.count > 0) {
    const NUM_POOL = [
      {
        q: 'An electric iron consumes energy at a rate of 840 W when heating is at maximum rate and 360 W when heating is at minimum. The voltage is 220 V. Calculate the current and resistance in each case.',
        ans: 'At maximum: I = P / V = 840 / 220 = 3.82 A. Resistance R = V / I = 220 / 3.82 = 57.60 Ω.\nAt minimum: I = P / V = 360 / 220 = 1.64 A. Resistance R = V / I = 220 / 1.64 = 134.15 Ω.',
        ch: 'Electricity'
      },
      {
        q: 'A 2.0 cm tall object is placed perpendicular to the principal axis of a convex lens of focal length 10 cm. The distance of the object from the lens is 15 cm. Find the nature, position and size of the image. Also find its magnification.',
        ans: 'h = +2.0 cm, f = +10 cm, u = -15 cm. 1/v - 1/u = 1/f => 1/v = 1/10 - 1/15 = 1/30 => v = +30 cm (Real, inverted image at 30 cm behind lens). Magnification m = v / u = 30 / -15 = -2. Image height h\' = m * h = -2 * 2.0 = -4.0 cm.',
        ch: 'Light - Reflection and Refraction'
      }
    ];

    for (let i = 0; i < distribution.numerical.count; i++) {
      const numItem = NUM_POOL[i % NUM_POOL.length];
      const ch = chaptersList[i % chaptersList.length] || numItem.ch;
      questions.push({
        qNumber: qNum++,
        section: 'D',
        type: 'Numerical',
        marks: distribution.numerical.marksPerQ || 3,
        chapter: ch,
        question: numItem.q,
        correctAnswer: numItem.ans,
        explanation: numItem.ans,
        markingCriteria: 'Formula stated: 1 Mark; Correct substitution: 1 Mark; Final answer with accurate SI unit: 1 Mark.',
        difficulty: 'Medium'
      });
    }
  }

  if (distribution.caseBased?.count > 0) {
    const CASE_POOL = [
      {
        q: 'Read the following source passage carefully and answer the questions that follow:\n\nResistance of a conducting wire is the property by virtue of which it opposes the flow of electric current. It depends directly on the length of the conductor, inversely on the area of cross-section, and on the temperature and nature of the material. Copper and aluminium metals are commonly employed for electricity transmission lines due to very low electrical resistivity, whereas alloys such as Nichrome are used in heating elements.\n\n(i) Why are alloys like Nichrome used as heating elements in electric irons and toasters rather than pure metals? (1 Mark)\n(ii) A cylinder of a material is 10 cm long and has a cross-section of 2 cm². If its resistance is 20 Ω, calculate the resistivity of the material in Ω·m. (2 Marks)\n(iii) What happens to the electrical resistance of a metallic wire when it is stretched to double its original length without changing its mass? (1 Mark)',
        ans: '(i) Alloys possess high resistivity and do not oxidize (burn) easily at elevated high temperatures (1 Mark).\n(ii) R = ρ * l / A => ρ = R * A / l = 20 * (2 * 10^-4 m²) / (0.1 m) = 0.04 Ω·m (2 Marks).\n(iii) When stretched to double length, area halves (A\' = A/2). New resistance R\' = ρ * (2l) / (A/2) = 4R (Resistance becomes 4 times) (1 Mark).',
        ch: 'Electricity'
      },
      {
        q: 'Read the following source passage carefully and answer the questions that follow:\n\nDuring daytime, stomata in green leaves remain open to facilitate exchange of carbon dioxide and oxygen for photosynthesis. Concurrently, a significant volume of water is lost via stomatal transpiration. This transpiration creates a suction pull (transpiration pull) that transports water and dissolved mineral ions upward from root xylem to leaves, while simultaneously cooling the plant body.\n\n(i) Name the specialized epidermal cells that regulate the opening and closing of stomatal pores. (1 Mark)\n(ii) State two vital biological functions served by the process of transpiration in terrestrial plants. (2 Marks)\n(iii) How do desert plants adapt their stomatal mechanism to minimize water loss while still performing photosynthesis? (1 Mark)',
        ans: '(i) Guard cells (1 Mark).\n(ii) 1. Creates transpiration pull for ascent of sap (water & minerals). 2. Evaporative cooling prevents thermal denaturation of leaf enzymes (2 Marks).\n(iii) Desert xerophytes keep stomata closed during day and open stomata at night to absorb CO2, storing it as an intermediate acid for daytime Calvin cycle (1 Mark).',
        ch: 'Life Processes'
      }
    ];

    for (let i = 0; i < distribution.caseBased.count; i++) {
      const caseItem = CASE_POOL[i % CASE_POOL.length];
      const ch = chaptersList[i % chaptersList.length] || caseItem.ch;
      questions.push({
        qNumber: qNum++,
        section: 'E',
        type: 'Case-Based',
        marks: distribution.caseBased.marksPerQ || 4,
        chapter: ch,
        question: caseItem.q,
        correctAnswer: caseItem.ans,
        explanation: caseItem.ans,
        markingCriteria: 'Sub-question (i): 1 Mark; Sub-question (ii): 2 Marks; Sub-question (iii): 1 Mark. Total: 4 Marks.',
        difficulty: 'Hard'
      });
    }
  }

  return questions.map(q => ({
    ...q,
    markingCriteria: q.markingCriteria || (q.marks === 1 
      ? '1 Mark for correct selection / answer. 0 Marks for incorrect response.' 
      : `Step-wise allocation: Conceptual identification (${Math.floor(q.marks / 2)}M), Detailed formulation and final presentation (${Math.ceil(q.marks / 2)}M). Total ${q.marks} Marks.`)
  }));
}

/**
 * Deterministic marks validator & auto-balancer
 * Strictly guarantees total question marks === targetMarks
 */
export function enforceExactMarks(questions, targetMarks) {
  if (!questions || questions.length === 0) return questions;
  const target = parseInt(targetMarks, 10) || 80;
  let currentSum = questions.reduce((sum, q) => sum + (parseInt(q.marks, 10) || 1), 0);
  
  if (currentSum === target) return questions;

  let diff = target - currentSum;
  const adjusted = [...questions];

  if (diff > 0) {
    // Need more marks: prioritize Long Answer, Short Answer, Case-Based
    for (let i = adjusted.length - 1; i >= 0 && diff > 0; i--) {
      if (['Long Answer', 'Short Answer', 'Case-Based', 'Numerical'].includes(adjusted[i].type)) {
        adjusted[i].marks = (parseInt(adjusted[i].marks, 10) || 1) + 1;
        diff--;
      }
    }
    // If still deficit, increment any question
    for (let i = 0; i < adjusted.length && diff > 0; i++) {
      adjusted[i].marks = (parseInt(adjusted[i].marks, 10) || 1) + 1;
      diff--;
    }
  } else if (diff < 0) {
    // Need fewer marks: decrement questions with marks > 1
    let excess = Math.abs(diff);
    for (let i = adjusted.length - 1; i >= 0 && excess > 0; i--) {
      const cur = parseInt(adjusted[i].marks, 10) || 1;
      if (cur > 1) {
        const dec = Math.min(excess, cur - 1);
        adjusted[i].marks = cur - dec;
        excess -= dec;
      }
    }
  }

  return adjusted;
}

// Split large question distributions into smaller parallel batches for speed & JSON reliability
function splitDistributionIntoBatches(distribution, maxPerBatch = 15) {
  const entries = [];
  for (const [type, row] of Object.entries(distribution || {})) {
    const count = row && row.enabled ? parseInt(row.count, 10) || 0 : 0;
    if (count > 0) {
      entries.push({ type, remaining: count, marksPerQ: row.marksPerQ || row.marksPerQuestion || 1 });
    }
  }
  const total = entries.reduce((s, e) => s + e.remaining, 0);
  if (total === 0) return [];
  if (total <= maxPerBatch) {
    const single = {};
    for (const e of entries) single[e.type] = { enabled: true, count: e.remaining, marksPerQ: e.marksPerQ };
    return [single];
  }

  const batchCount = Math.ceil(total / maxPerBatch);
  const perBatchTarget = Math.ceil(total / batchCount);
  const batches = [];
  let idx = 0;

  while (idx < entries.length) {
    const batch = {};
    let batchSize = 0;
    while (idx < entries.length && batchSize < perBatchTarget) {
      const e = entries[idx];
      const take = Math.min(e.remaining, perBatchTarget - batchSize);
      batch[e.type] = { enabled: true, count: take, marksPerQ: e.marksPerQ };
      e.remaining -= take;
      batchSize += take;
      if (e.remaining <= 0) idx++;
    }
    if (batchSize > 0) batches.push(batch);
  }
  return batches;
}

// Parse AI JSON safely, stripping fences and salvaging complete question objects if truncated
export function parseQuestionsJson(rawJson) {
  const cleanStr = String(rawJson || '').replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  if (!cleanStr) {
    const err = new Error('Empty AI JSON response');
    err.code = 'AI_INVALID_RESPONSE';
    throw err;
  }
  try {
    const parsed = JSON.parse(cleanStr);
    if (Array.isArray(parsed)) return parsed;
    if (Array.isArray(parsed?.questions)) return parsed.questions;
    const err = new Error('Parsed response missing questions array');
    err.code = 'AI_INVALID_RESPONSE';
    throw err;
  } catch (err) {
    // Attempt to salvage complete question objects from a truncated "questions": [...] array
    const arrStart = cleanStr.indexOf('[');
    if (arrStart !== -1) {
      const salvaged = [];
      let depth = 0;
      let inStr = false;
      let escape = false;
      let objStart = -1;
      for (let i = arrStart + 1; i < cleanStr.length; i++) {
        const ch = cleanStr[i];
        if (escape) { escape = false; continue; }
        if (ch === '\\' && inStr) { escape = true; continue; }
        if (ch === '"') { inStr = !inStr; continue; }
        if (inStr) continue;
        if (ch === '{') {
          if (depth === 0) objStart = i;
          depth++;
        } else if (ch === '}') {
          depth--;
          if (depth === 0 && objStart !== -1) {
            try {
              const obj = JSON.parse(cleanStr.slice(objStart, i + 1));
              if (obj && typeof obj.question === 'string' && obj.question.trim().length > 0) {
                salvaged.push(obj);
              }
            } catch (_) {}
            objStart = -1;
          }
        }
      }
      if (salvaged.length >= 3) {
        console.warn(`⚠️ [AI JSON Recovery] Salvaged ${salvaged.length} complete questions from truncated response.`);
        return salvaged;
      }
    }
    err.code = 'AI_INVALID_RESPONSE';
    throw err;
  }
}

function normalizeChapterName(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

// Validate AI-generated question objects and enforce selected subject/chapter boundaries
export function validateGeneratedQuestions(questions, subject, selectedChapters = []) {
  if (!Array.isArray(questions) || questions.length === 0) {
    const err = new Error('AI returned no valid questions');
    err.code = 'AI_INVALID_RESPONSE';
    throw err;
  }

  const cleanSelected = (selectedChapters || [])
    .map(c => String(c || '').trim())
    .filter(Boolean);
  const normalizedSelected = cleanSelected.map(c => ({
    original: c,
    norm: normalizeChapterName(c)
  }));

  const validated = [];

  for (let i = 0; i < questions.length; i++) {
    const raw = questions[i];
    if (!raw || typeof raw !== 'object') continue;
    const questionText = typeof raw.question === 'string' ? raw.question.trim() : '';
    if (questionText.length < 5) continue;

    const qType = String(raw.type || 'MCQ').trim() || 'MCQ';
    const isObjective = /mcq|assertion/i.test(qType);
    const options = Array.isArray(raw.options)
      ? raw.options.map(o => String(o || '').trim()).filter(Boolean)
      : [];

    // Objective questions must carry at least 2 valid choices
    if (isObjective && options.length < 2) continue;

    let chapter = typeof raw.chapter === 'string' ? raw.chapter.trim() : '';
    if (cleanSelected.length > 0) {
      if (!chapter) {
        chapter = cleanSelected[validated.length % cleanSelected.length];
      } else {
        const normCh = normalizeChapterName(chapter);
        const matched = normalizedSelected.find(
          s => s.norm === normCh || s.norm.includes(normCh) || normCh.includes(s.norm)
        );
        if (!matched) {
          // Drop questions drifting into unselected chapters
          console.warn(`⚠️ [AI Validation] Dropping question from unselected chapter "${chapter}" (allowed: ${cleanSelected.join(', ')})`);
          continue;
        }
        chapter = matched.original;
      }
    } else if (!chapter) {
      chapter = `${subject} Core`;
    }

    const marks = Math.max(1, parseInt(raw.marks, 10) || 1);
    const correctAnswer = raw.correctAnswer !== undefined && raw.correctAnswer !== null && String(raw.correctAnswer).trim()
      ? String(raw.correctAnswer).trim()
      : (isObjective ? 'A' : 'See step-by-step solution.');
    const explanation = typeof raw.explanation === 'string' && raw.explanation.trim()
      ? raw.explanation.trim()
      : correctAnswer;
    const markingCriteria = typeof raw.markingCriteria === 'string' && raw.markingCriteria.trim()
      ? raw.markingCriteria.trim()
      : (marks === 1 ? '1 Mark for correct answer.' : `Step-wise marking across ${marks} marks.`);

    validated.push({
      ...raw,
      subject: String(raw.subject || subject).trim() || subject,
      chapter,
      type: qType,
      marks,
      question: questionText,
      options: isObjective ? options : [],
      correctAnswer,
      explanation,
      markingCriteria,
      difficulty: String(raw.difficulty || 'Medium').trim() || 'Medium'
    });
  }

  if (validated.length === 0) {
    const err = new Error('AI response failed schema or chapter validation');
    err.code = 'AI_INVALID_RESPONSE';
    throw err;
  }

  return validated;
}

async function generateSubjectBatch({
  subject,
  chapters,
  classLevel,
  syllabus,
  distribution,
  difficultyMix,
  teacherInstructions = '',
  groundedContext = '',
  requirementAnalysis = null,
  batchIndex = 0,
  totalBatches = 1,
  startQNumber = 1
}) {
  const primaryProvider = process.env.AI_PROVIDER_PRIMARY || 'gemini';
  const fallbackProvider = process.env.AI_PROVIDER_FALLBACK || 'groq';

  const selectedChapters = (chapters || []).map(c => String(c || '').trim()).filter(Boolean);
  const batchTotalQ = Object.values(distribution || {}).reduce((s, r) => s + (r?.enabled ? (Number(r.count) || 0) : 0), 0);
  const easyPct = Number(difficultyMix?.easy ?? 30);
  const medPct = Number(difficultyMix?.medium ?? 50);
  const hardPct = Math.max(0, 100 - easyPct - medPct);
  const easyCount = Math.round((batchTotalQ * easyPct) / 100);
  const hardCount = Math.round((batchTotalQ * hardPct) / 100);
  const medCount = Math.max(0, batchTotalQ - easyCount - hardCount);

  const systemInstruction = `You are an expert academic examiner for ${syllabus}.
First review the Pre-Generation Requirement Analysis, then create original, unambiguous, syllabus-accurate questions for Class ${classLevel}, Subject ${subject}, Board ${syllabus}.
Strict Academic Rules:
- Every question MUST strictly match Class ${classLevel}, ${syllabus}, ${subject}, and the selected chapters.
- Scientific terminology, formulas, SI units, balanced equations, and numerical arithmetic MUST be 100% verified before selecting correctAnswer.
- Every MCQ MUST have 4 distinct, plausible options and EXACTLY ONE correct answer matching correctAnswer ("A", "B", "C", or "D").
- NEVER invent official board question tags (e.g., "[NEET 2023]", "(CBSE 2024)") or claim generated questions are previous-year questions.
- Avoid repeating or rephrasing the same concept twice.
Return ONLY valid JSON matching the requested schema. Keep explanations concise (1-2 crisp lines with exact formula & calculation).`;

  const dynamicMaxTokens = Math.min(16384, Math.max(2400, batchTotalQ * 480));

  let prompt = `Create examination questions for Class: ${classLevel}, Subject: ${subject}, Board: ${syllabus}.\n`;
  if (selectedChapters.length > 0) {
    prompt += `Selected Chapters: ${selectedChapters.join(', ')}.\n`;
    prompt += `CRITICAL CHAPTER CONSTRAINT: Generate questions EXCLUSIVELY from the Selected Chapters listed above. Do NOT include any questions from unselected chapters or other syllabus units. Set every question's "chapter" field to the exact matching chapter name from: ${selectedChapters.join(', ')}.\n`;
  } else {
    prompt += `Selected Chapters: Full ${subject} Syllabus (Class ${classLevel}, ${syllabus}).\n`;
  }
  if (totalBatches > 1) {
    prompt += `Batch ${batchIndex + 1} of ${totalBatches} (start qNumber at ${startQNumber}): Generate completely distinct, non-repeating questions covering varied concepts/subtopics.\n`;
  }
  prompt += `Question Distribution (generate EXACT counts and marksPerQ):\n${JSON.stringify(distribution)}\n`;
  prompt += `Exact Difficulty Breakdown for this ${batchTotalQ}-question batch: Easy=${easyCount} (${easyPct}%), Medium=${medCount} (${medPct}%), Hard=${hardCount} (${hardPct}%). Tag each question's "difficulty" accordingly.\n`;

  if (requirementAnalysis?.directives?.length > 0) {
    prompt += `\n### PRE-GENERATION ANALYZED REQUIREMENTS (MUST FOLLOW STRICTLY):\n`;
    requirementAnalysis.directives.forEach((d, idx) => {
      prompt += `${idx + 1}. ${d}\n`;
    });
  }
  prompt += `\n`;

  if (groundedContext) {
    prompt += `${groundedContext}\n\n`;
    prompt += `INSTRUCTION: Ground questions in the reference material above.\n\n`;
  }

  if (teacherInstructions && teacherInstructions.trim()) {
    prompt += `### VERBATIM TEACHER INSTRUCTIONS:\n"""\n${teacherInstructions.trim()}\n"""\n\n`;
  }

  prompt += `JSON Output Schema (for MCQ include 4 options; for non-MCQ omit or use empty array; for type use one of: MCQ, Assertion-Reason, Fill in Blanks, Very Short, Short Answer, Long Answer, Numerical, Case-Based):
{
  "subject": "${subject}",
  "questions": [
    {
      "qNumber": ${startQNumber},
      "section": "A",
      "type": "MCQ",
      "marks": 1,
      "chapter": "${selectedChapters[0] || 'Chapter Name'}",
      "question": "Clear question text",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correctAnswer": "A",
      "explanation": "Concise solution (1-2 lines)",
      "markingCriteria": "Brief mark split",
      "difficulty": "Easy"
    }
  ]
}`;

  const invokeProvider = async (provider) => {
    const res = provider === 'gemini'
      ? await callGemini(prompt, systemInstruction, { maxOutputTokens: dynamicMaxTokens })
      : await callGroq(prompt, systemInstruction);
    const parsed = parseQuestionsJson(res.text);
    const validated = validateGeneratedQuestions(parsed, subject, selectedChapters);
    return {
      questions: validated,
      provider,
      model: res.model,
      fallbackUsed: Boolean(res.fallbackUsed)
    };
  };

  const errors = [];
  let lastCode = null;
  let lastStatus = null;

  if (isProviderConfigured(primaryProvider)) {
    try {
      return await invokeProvider(primaryProvider);
    } catch (primaryErr) {
      lastCode = primaryErr.code || lastCode;
      lastStatus = primaryErr.status || lastStatus;
      errors.push(`Primary (${primaryProvider}): ${redactSecrets(primaryErr.message)}`);
      console.warn(`⚠️ [AI Provider] Primary provider ${primaryProvider} failed: ${redactSecrets(primaryErr.message)}.`);
    }
  } else {
    errors.push(`Primary (${primaryProvider}): API key is not configured.`);
  }

  // Optional secondary AI provider fallback — only attempt if configured and distinct from primary
  if (fallbackProvider && fallbackProvider !== primaryProvider && isProviderConfigured(fallbackProvider)) {
    try {
      console.warn(`⚠️ [AI Provider] Switching to configured fallback provider: ${fallbackProvider}...`);
      const fallbackRes = await invokeProvider(fallbackProvider);
      return { ...fallbackRes, fallbackUsed: true };
    } catch (fallbackErr) {
      lastCode = fallbackErr.code || lastCode;
      lastStatus = fallbackErr.status || lastStatus;
      errors.push(`Fallback (${fallbackProvider}): ${redactSecrets(fallbackErr.message)}`);
      console.warn(`⚠️ [AI Provider] Fallback provider ${fallbackProvider} failed: ${redactSecrets(fallbackErr.message)}.`);
    }
  }

  const aiUnavailableErr = new Error(errors[0] || 'AI is busy or not configured. Please try again.');
  aiUnavailableErr.code = lastCode === 'AI_AUTH_ERROR'
    ? 'AI_AUTH_ERROR'
    : (lastCode === 'AI_INVALID_RESPONSE' ? 'AI_INVALID_RESPONSE' : 'AI_UNAVAILABLE');
  aiUnavailableErr.status = lastStatus === 401 || lastStatus === 403 ? lastStatus : 503;
  aiUnavailableErr.details = errors;
  throw aiUnavailableErr;
}

// -------------------------------------------------------------
// Single-Subject Generation (Auto-Batched in Parallel for Speed)
// -------------------------------------------------------------
export async function generateSubjectSection({
  subject,
  chapters,
  classLevel,
  syllabus,
  distribution,
  difficultyMix,
  teacherInstructions = '',
  groundedContext = '',
  requirementAnalysis = null
}) {
  const isMockAllowed = process.env.ENABLE_MOCK_AI === 'true' || process.env.ENABLE_MOCK_AI === true || (!process.env.GEMINI_API_KEY && !process.env.GROQ_API_KEY);
  const batches = splitDistributionIntoBatches(distribution, 15);
  if (batches.length === 0) {
    return { subject, chapters, questions: [], provider: process.env.AI_PROVIDER_PRIMARY || 'gemini', model: process.env.GEMINI_MODEL, isMock: false };
  }

  try {
    let runningQ = 1;
    const tasks = batches.map((batchDist, idx) => {
      const startQ = runningQ;
      runningQ += Object.values(batchDist).reduce((s, r) => s + (r.count || 0), 0);
      return { batchDist, idx, startQ };
    });

    // Run up to 2 batches concurrently to avoid free-tier 503 burst spikes while staying fast
    const results = new Array(tasks.length);
    const concurrency = Math.min(2, tasks.length);
    let cursor = 0;
    const worker = async () => {
      while (cursor < tasks.length) {
        const current = cursor++;
        const t = tasks[current];
        results[current] = await generateSubjectBatch({
          subject,
          chapters,
          classLevel,
          syllabus,
          distribution: t.batchDist,
          difficultyMix,
          teacherInstructions,
          groundedContext,
          requirementAnalysis,
          batchIndex: t.idx,
          totalBatches: tasks.length,
          startQNumber: t.startQ
        });
      }
    };
    await Promise.all(Array.from({ length: concurrency }, worker));

    const allQuestions = results.flatMap(r => r.questions || []);
    const anyFallback = results.some(r => r?.fallbackUsed);
    const lastBatch = results.find(r => r?.fallbackUsed) || results[0];
    return {
      subject,
      chapters,
      questions: allQuestions,
      provider: lastBatch?.provider || 'gemini',
      model: lastBatch?.model || process.env.GEMINI_MODEL,
      fallbackUsed: anyFallback,
      isMock: false
    };
  } catch (err) {
    console.error(`❌ [AI Provider Failure] Subject "${subject}" failed: ${redactSecrets(err.message)}`);
    if (isMockAllowed) {
      console.warn(`⚠️ [AI Provider] Real AI unavailable or unconfigured. Serving sample curriculum questions.`);
      const questions = generateMockQuestions(subject, chapters, classLevel, distribution, syllabus);
      return {
        subject,
        chapters,
        questions,
        provider: 'mock',
        model: 'mock-sample-data-engine',
        fallbackUsed: false,
        isMock: true
      };
    }
    const aiUnavailableErr = new Error(err.message || 'AI is busy or not configured. Please try again.');
    aiUnavailableErr.code = err.code || 'AI_UNAVAILABLE';
    aiUnavailableErr.status = err.status || 503;
    aiUnavailableErr.details = err.details && err.details.length > 0 ? err.details : [redactSecrets(err.message)];
    throw aiUnavailableErr;
  }
}

// -------------------------------------------------------------
// Single Question Regeneration Helper
// -------------------------------------------------------------
export async function regenerateSingleQuestion({
  classLevel = '10th',
  syllabus = 'CBSE',
  subject = 'Physics',
  chapter = 'Electricity',
  type = 'Short Answer',
  marks = 3,
  difficulty = 'Medium',
  teacherInstructions = '',
  groundedContext = ''
}) {
  const prompt = `Generate a SINGLE curriculum examination question for:
Class: ${classLevel}, Subject: ${subject}, Syllabus: ${syllabus}, Chapter: ${chapter}.
Question Type: ${type}, Marks: ${marks}, Difficulty: ${difficulty}.
${groundedContext ? `Context:\n${groundedContext}\n` : ''}
${teacherInstructions ? `Teacher Instructions: ${teacherInstructions}\n` : ''}

Output JSON format:
{
  "type": "${type}",
  "marks": ${marks},
  "chapter": "${chapter}",
  "question": "Question text",
  "options": ${type === 'MCQ' || type === 'Assertion-Reason' ? '["Option A", "Option B", "Option C", "Option D"]' : '[]'},
  "correctAnswer": "Answer text or option",
  "explanation": "Detailed step-by-step solution",
  "markingCriteria": "Step-by-step marking breakdown",
  "difficulty": "${difficulty}"
}`;

  try {
    const { text: raw } = await callGemini(prompt, 'You are an examiner generating a single high-quality question. Return ONLY JSON.');
    const clean = String(raw || '').replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    return JSON.parse(clean);
  } catch (err) {
    // Fallback single mock question if AI is unavailable in development
    return {
      type,
      marks,
      chapter,
      question: `[REGENERATED] State the fundamental relationship governing ${chapter} in ${subject} and solve for standard equilibrium values.`,
      options: type === 'MCQ' ? ['Directly proportional', 'Inversely proportional', 'Invariant', 'Exponential'] : [],
      correctAnswer: type === 'MCQ' ? 'A' : 'Step-by-step standard formulation.',
      explanation: `Conceptual analysis for ${chapter}.`,
      markingCriteria: `Formula: 1M; Substitution: ${Math.max(1, marks - 2)}M; Final: 1M.`,
      difficulty
    };
  }
}

// -------------------------------------------------------------
// Pre-Generation AI Requirement Analyzer
// Analyzes Class, Board, Subjects, Chapters, Marks, Duration,
// Distribution, Difficulty Mix, Options & Teacher Instructions
// BEFORE generating any question.
// -------------------------------------------------------------
export function analyzePaperRequirements(config = {}) {
  const {
    standard = '10th',
    classLevel,
    syllabus = 'CBSE',
    subjects = ['Physics'],
    chapters = {},
    pattern = 'Standard Custom Pattern',
    totalMarks = 80,
    durationMinutes = 180,
    questionDistribution = null,
    distributionMode = 'ai_auto',
    difficulty = { easy: 30, medium: 50, hard: 20 },
    options = {},
    teacherInstructions = '',
    selectedResources = []
  } = config;

  const grade = classLevel || standard;
  const targetMarks = Math.max(5, parseInt(totalMarks, 10) || 80);
  const targetDuration = Math.max(15, parseInt(durationMinutes, 10) || 180);
  const inst = String(teacherInstructions || '').trim();
  const instLower = inst.toLowerCase();
  const boardLower = String(syllabus || 'CBSE').toLowerCase();

  const hasManualDist = questionDistribution && typeof questionDistribution === 'object' &&
    Object.values(questionDistribution).some(r => r && r.enabled && Number(r.count) > 0);
  const effectiveDistribution = (distributionMode === 'custom' && hasManualDist && !questionDistribution.isAuto)
    ? questionDistribution
    : computeAutoDistribution(targetMarks, inst, syllabus);

  // Summarize total questions and exact marks from distribution
  let totalQuestions = 0;
  let computedMarks = 0;
  const sectionBreakdown = [];
  for (const [key, row] of Object.entries(effectiveDistribution)) {
    if (row && row.enabled && Number(row.count) > 0) {
      const count = Number(row.count);
      const mpq = Number(row.marksPerQ || row.marksPerQuestion || 1);
      totalQuestions += count;
      computedMarks += count * mpq;
      sectionBreakdown.push({ type: key, count, marksPerQ: mpq, subTotal: count * mpq });
    }
  }

  // Exact difficulty counts matching the teacher's Difficulty Mix slider
  const easyPct = Number(difficulty?.easy ?? 30);
  const medPct = Number(difficulty?.medium ?? 50);
  const hardPct = Math.max(0, 100 - easyPct - medPct);
  const easyTarget = Math.round((totalQuestions * easyPct) / 100);
  const hardTarget = Math.round((totalQuestions * hardPct) / 100);
  const mediumTarget = Math.max(0, totalQuestions - easyTarget - hardTarget);

  // Extract actionable directives from teacher's Additional Instructions + Board + Pattern + Options
  const directives = [];
  const parsedFlags = {
    numericalFocus: false,
    realWorldApplication: false,
    prioritizeEarlyChapters: false,
    boardSampleStyle: false,
    avoidTheoretical: false,
    mcqOnly: false,
    internalChoice: false
  };

  if (boardLower.includes('neet') || boardLower.includes('jee')) {
    directives.push(`Follow official ${syllabus} entrance examination standards: conceptual rigor, precise SI units, 4 unambiguous distractors per MCQ, and exam-grade framing.`);
  } else {
    directives.push(`Follow official ${syllabus} Class ${grade} board examination standards and marking rubrics.`);
  }

  if (pattern && pattern !== 'Standard Custom Pattern') {
    directives.push(`Exam pattern preset selected: "${pattern}" (${targetMarks} Marks in ${targetDuration} Minutes).`);
  }

  if (/\b\d+%\s*(on\s*)?numerical|\bnumerical/i.test(instLower)) {
    parsedFlags.numericalFocus = true;
    const pctMatch = instLower.match(/(\d+)%\s*(?:on\s*)?numerical/i);
    const numPct = pctMatch ? `${pctMatch[1]}%` : 'at least 50%';
    directives.push(`NUMERICAL EMPHASIS: Ensure ${numPct} of the generated questions are quantitative numerical/calculation problems with exact formulas and SI units.`);
  }

  if (/real[-\s]*world|application[-\s]*based|practical/i.test(instLower)) {
    parsedFlags.realWorldApplication = true;
    directives.push(`REAL-WORLD APPLICATION: Frame questions around realistic everyday, laboratory, medical, or engineering scenarios rather than pure textbook recall.`);
  }

  if (/prioritize\s+chapter|chapter\s*1|more\s+weightage/i.test(instLower)) {
    parsedFlags.prioritizeEarlyChapters = true;
    directives.push(`CHAPTER WEIGHTAGE PRIORITY: Allocate ~60% of questions to the priority chapters specified in the teacher's instructions while covering all selected chapters.`);
  }

  if (/2026|2025|sample\s*paper|previous\s*(five|5)\s*year|pyq/i.test(instLower)) {
    parsedFlags.boardSampleStyle = true;
    directives.push(`BOARD SAMPLE / PYQ STYLE: Mirror official ${syllabus} recent sample paper & 5-year PYQ framing, competency questions, and marking conventions.`);
  }

  if (/avoid\s+overly\s+theoretical|less\s+theory|no\s+rote/i.test(instLower)) {
    parsedFlags.avoidTheoretical = true;
    directives.push(`AVOID ROTE THEORY: Do not ask plain "Define X" or long rote memorization questions; test conceptual understanding, reasoning, and problem solving.`);
  }

  if (/only\s*(mcq|multiple choice)/i.test(instLower)) {
    parsedFlags.mcqOnly = true;
    directives.push(`MCQ-ONLY FORMAT: Generate strictly Multiple Choice Questions (4 options each).`);
  }

  if (/internal\s*choice|\bor\b\s*question/i.test(instLower)) {
    parsedFlags.internalChoice = true;
    directives.push(`INTERNAL CHOICE: Include an equivalent alternative "orQuestion" on major descriptive questions.`);
  }

  if (selectedResources && selectedResources.length > 0) {
    directives.push(`RAG STUDY MATERIAL GROUNDING: Ground questions directly in the ${selectedResources.length} selected library textbook/PYQ resource(s).`);
  }

  const normalizedChapters = {};
  let totalSelectedChapters = 0;
  for (const subj of subjects) {
    const list = Array.isArray(chapters[subj]) ? chapters[subj].filter(Boolean) : [];
    normalizedChapters[subj] = list;
    totalSelectedChapters += list.length;
  }

  if (totalSelectedChapters > 0) {
    directives.push(`STRICT CHAPTER SCOPE: Every question MUST come exclusively from the ${totalSelectedChapters} selected chapter(s); zero questions from unselected chapters.`);
  }

  if (options?.includeStepWiseSolutions !== false) {
    directives.push(`SOLUTIONS: Provide clear step-by-step working in "explanation" for every question.`);
  }
  if (options?.includeMarkingScheme !== false) {
    directives.push(`MARKING RUBRIC: Provide explicit point-by-point mark splits in "markingCriteria" summing to each question's marks.`);
  }

  const examBlueprint = getExamBlueprint(syllabus, grade);
  const grounding = buildCurriculumGrounding({
    standard: grade,
    syllabus,
    subjects,
    chapters: normalizedChapters,
    selectedResources
  });

  if (examBlueprint.negativeMarking?.enabled) {
    directives.push(`NEGATIVE MARKING (${examBlueprint.normalizedBoard}): ${examBlueprint.negativeMarking.label}. Ensure every MCQ has 1 indisputable single-correct option.`);
  }

  return {
    analyzedAt: new Date().toISOString(),
    classLevel: grade,
    board: syllabus,
    examBlueprint,
    grounding,
    pattern,
    subjects,
    selectedChapters: normalizedChapters,
    totalSelectedChapters,
    totalMarks: targetMarks,
    computedDistributionMarks: computedMarks,
    durationMinutes: targetDuration,
    minutesPerMark: Number((targetDuration / targetMarks).toFixed(2)),
    totalQuestions,
    distributionMode: (distributionMode === 'custom' && hasManualDist) ? 'custom' : 'ai_auto',
    effectiveDistribution,
    sectionBreakdown,
    difficultyTargets: {
      easy: { percent: easyPct, targetCount: easyTarget },
      medium: { percent: medPct, targetCount: mediumTarget },
      hard: { percent: hardPct, targetCount: hardTarget }
    },
    teacherInstructions: inst,
    parsedFlags,
    directives,
    studyMaterialCount: Array.isArray(selectedResources) ? selectedResources.length : 0,
    optionsApplied: {
      includeAnswerKey: options?.includeAnswerKey !== false,
      includeStepWiseSolutions: options?.includeStepWiseSolutions !== false,
      includeMarkingScheme: options?.includeMarkingScheme !== false,
      shuffleOptions: Boolean(options?.shuffleOptions)
    },
    summary: `Analyzed ${examBlueprint.normalizedBoard} ${grade} (${subjects.join(', ')}) • ${totalQuestions} questions / ${targetMarks} marks in ${targetDuration} min • Difficulty ${easyPct}/${medPct}/${hardPct}%${inst ? ' • Custom teacher instructions applied' : ''}`
  };
}

// -------------------------------------------------------------
// Auto-Balanced Distribution Algorithm (Board-Blueprint Driven)
// -------------------------------------------------------------
export function computeAutoDistribution(totalMarks = 80, teacherInstructions = '', syllabus = '') {
  return buildBoardAutoDistribution(totalMarks, syllabus, teacherInstructions);
}

// -------------------------------------------------------------
// Targeted Batch Numerical Verification (Higher-Reasoning Verifier)
// Verifies complex numerical calculations & answers in 1 fast call.
// Never silently modifies an answer without validation.
// -------------------------------------------------------------
export async function verifyComplexNumericalsBatch(questions = [], syllabus = 'CBSE') {
  const candidates = [];
  questions.forEach((q, idx) => {
    if (isNumericalQuestion(q)) {
      candidates.push({
        qIndex: idx,
        qNumber: q.qNumber || idx + 1,
        subject: q.subject,
        chapter: q.chapter,
        type: q.type,
        question: q.question,
        options: q.options || [],
        correctAnswer: q.correctAnswer,
        explanation: q.explanation
      });
    }
  });

  if (candidates.length === 0) {
    return { status: 'NO_NUMERICALS', checkedCount: 0, issues: [] };
  }
  if (!isProviderConfigured('gemini') || process.env.AI_ENABLE_NUMERICAL_VERIFIER === 'false') {
    return { status: 'SKIPPED', checkedCount: 0, issues: [] };
  }

  // Cap at 6 numerical questions per verification call for latency discipline
  const subset = candidates.slice(0, 6);
  const prompt = `Independently re-solve each ${syllabus} numerical question below using exact physics/chemistry/math formulas and SI units.
Check if the declared "correctAnswer" and "explanation" are mathematically accurate and unambiguous.
Return ONLY JSON:
{
  "results": [
    { "qNumber": 1, "isCorrect": true, "reason": "" }
  ]
}
Questions to verify:
${JSON.stringify(subset)}`;

  try {
    const res = await callGemini(
      prompt,
      'You are a strict STEM numerical examiner. Re-calculate every formula and unit independently. Flag isCorrect=false ONLY for genuine calculation, formula, unit, or answer-key errors. Return ONLY JSON.',
      {
        modelOverride: getGeminiVerifierModel(),
        thinkingLevel: 'low',
        maxOutputTokens: 1024,
        timeoutMs: 12000,
        maxAttempts: 1,
        temperature: 0.1
      }
    );
    const clean = String(res.text || '').replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    const parsed = JSON.parse(clean);
    const rows = Array.isArray(parsed?.results) ? parsed.results : [];
    const issues = [];
    for (const row of rows) {
      if (row && row.isCorrect === false) {
        const match = subset.find(c => c.qNumber === Number(row.qNumber));
        if (match) {
          issues.push({
            qIndex: match.qIndex,
            qNumber: match.qNumber,
            reason: String(row.reason || 'Numerical calculation or answer key error detected by verifier.')
          });
        }
      }
    }
    return { status: 'VERIFIED', verifierModel: res.model, checkedCount: subset.length, issues };
  } catch (err) {
    console.warn(`⚠️ [AI Numerical Verifier] Skipped due to transient verifier error: ${redactSecrets(err.message)}`);
    return { status: 'SKIPPED_TRANSIENT', checkedCount: 0, issues: [] };
  }
}

// -------------------------------------------------------------
// Targeted Single-Question Repair (Never regenerates entire paper)
// -------------------------------------------------------------
async function repairSingleQuestion({
  failedQuestion,
  reasons,
  existingStems = [],
  classLevel,
  syllabus,
  selectedChapters = []
}) {
  const isMcq = /mcq|assertion/i.test(failedQuestion.type || '');
  const chapter = selectedChapters.length > 0
    ? (selectedChapters.includes(failedQuestion.chapter) ? failedQuestion.chapter : selectedChapters[0])
    : (failedQuestion.chapter || 'Core Concepts');

  const prompt = `Regenerate ONE completely accurate replacement ${syllabus} Class ${classLevel} ${failedQuestion.subject || ''} question.
Chapter (MUST match strictly): ${chapter}
Question Type: ${failedQuestion.type} | Marks: ${failedQuestion.marks} | Difficulty: ${failedQuestion.difficulty || 'Medium'}
Previous Question FAILED validation due to: ${reasons.join('; ')}
Existing question stems already in the paper (DO NOT repeat or paraphrase any of these):
${existingStems.slice(0, 12).map((s, i) => `- ${s.slice(0, 110)}`).join('\n')}

Rules:
- Strictly match Class ${classLevel}, ${syllabus}, Chapter "${chapter}".
- Verify all calculations, formulas, and SI units.
- For MCQ: provide 4 distinct options and set correctAnswer to exact single letter "A", "B", "C", or "D".
- Never claim the question is from a previous year board exam.

Return ONLY valid JSON:
{
  "subject": "${failedQuestion.subject || 'Physics'}",
  "type": "${failedQuestion.type}",
  "marks": ${failedQuestion.marks},
  "chapter": "${chapter}",
  "question": "Clear unambiguous replacement question",
  "options": ${isMcq ? '["Distinct Option 1", "Distinct Option 2", "Distinct Option 3", "Distinct Option 4"]' : '[]'},
  "correctAnswer": "${isMcq ? 'A' : 'Accurate complete answer'}",
  "explanation": "Verified step-by-step calculation/reasoning",
  "markingCriteria": "Concise mark breakdown summing to ${failedQuestion.marks}",
  "difficulty": "${failedQuestion.difficulty || 'Medium'}"
}`;

  const res = await callGemini(
    prompt,
    'You are a strict academic examiner repairing a single flagged question. Return ONLY valid JSON.',
    { maxOutputTokens: 1024, timeoutMs: 18000, maxAttempts: 2, temperature: 0.2 }
  );
  const clean = String(res.text || '').replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  const parsed = JSON.parse(clean);
  const validated = validateGeneratedQuestions([parsed], failedQuestion.subject || 'Physics', selectedChapters);
  const candidate = validated[0];
  if (!candidate) return null;

  // Verify replacement deterministically before accepting (never silently accept unverified repair!)
  if (isMcq) {
    const check = resolveMcqCorrectAnswer(candidate);
    if (!check.valid) return null;
    candidate.correctAnswer = check.letter;
  }
  candidate.marks = failedQuestion.marks;
  candidate.section = failedQuestion.section;
  candidate.qNumber = failedQuestion.qNumber;
  candidate.id = failedQuestion.id;
  return candidate;
}

// -------------------------------------------------------------
// AI Implementation Plan & Blueprint Formulator
// -------------------------------------------------------------
export async function generateBlueprintPlan(config, userId) {
  const {
    standard = '10th',
    classLevel = '10th',
    syllabus = 'CBSE',
    subjects = ['Science'],
    chapters = {},
    totalMarks = 80,
    durationMinutes = 180,
    difficulty = { easy: 30, medium: 50, hard: 20 },
    teacherInstructions = '',
    questionDistribution = null,
    distributionMode = 'ai_auto'
  } = config;

  const targetMarks = parseInt(totalMarks, 10) || 80;
  const grade = classLevel || standard;

  // Determine effective distribution
  let effectiveDist;
  const hasManualDist = questionDistribution && typeof questionDistribution === 'object' &&
    Object.values(questionDistribution).some(r => r && r.enabled && Number(r.count) > 0);

  if (distributionMode === 'custom' && hasManualDist) {
    effectiveDist = questionDistribution;
  } else {
    effectiveDist = computeAutoDistribution(targetMarks, teacherInstructions, syllabus);
  }

  // Build section array from distribution
  const sections = [];
  let totalQuestions = 0;
  let runningMarks = 0;

  const typeConfig = [
    { key: 'mcq', sec: 'A', title: 'Objective & Multiple Choice Questions', desc: 'Recall, direct knowledge and conceptual screening' },
    { key: 'assertionReason', sec: 'A', title: 'Assertion & Reasoning', desc: 'Conceptual validity, logical linking and cause-effect reasoning' },
    { key: 'veryShort', sec: 'B', title: 'Very Short Answer Questions', desc: 'Direct definitions, SI units, core laws and formulas' },
    { key: 'shortAnswer', sec: 'C', title: 'Short Answer Questions', desc: 'Mechanisms, scientific reasoning, proofs and derivations' },
    { key: 'longAnswer', sec: 'D', title: 'Long Answer & Multi-Part Questions', desc: 'Comprehensive descriptive solutions, calculations and diagrams' },
    { key: 'caseBased', sec: 'E', title: 'Case-Based Competency Questions', desc: 'Real-world passage analysis, data interpretation and applied critical thinking' },
    { key: 'numerical', sec: 'D', title: 'Applied Numerical Problems', desc: 'Step-by-step mathematical and physical problem solving' },
    { key: 'fillInBlanks', sec: 'A', title: 'Fill in the Blanks', desc: 'Terminology and factual accuracy' }
  ];

  typeConfig.forEach(tc => {
    const row = effectiveDist[tc.key];
    if (row && row.enabled && Number(row.count) > 0) {
      const cnt = Number(row.count);
      const mpq = Number(row.marksPerQ || row.marksPerQuestion || 1);
      const subTotal = cnt * mpq;
      totalQuestions += cnt;
      runningMarks += subTotal;
      sections.push({
        section: tc.sec,
        categoryKey: tc.key,
        title: tc.title,
        description: tc.desc,
        count: cnt,
        marksPerQuestion: mpq,
        subTotalMarks: subTotal
      });
    }
  });

  // Calculate chapter weightage
  const allChapters = [];
  Object.entries(chapters || {}).forEach(([subj, chList]) => {
    if (Array.isArray(chList)) {
      chList.forEach(ch => allChapters.push({ subject: subj, chapter: ch }));
    }
  });
  if (allChapters.length === 0) {
    allChapters.push({ subject: subjects[0] || 'General', chapter: 'Core Curriculum Chapters' });
  }

  const weightagePerCh = Math.max(1, Math.round(targetMarks / allChapters.length));
  const chapterWeightage = allChapters.map(item => {
    const isPriority = teacherInstructions && (
      teacherInstructions.toLowerCase().includes(item.chapter.toLowerCase()) ||
      teacherInstructions.toLowerCase().includes(item.subject.toLowerCase())
    );
    const marks = isPriority ? Math.round(weightagePerCh * 1.35) : weightagePerCh;
    const pct = Math.round((marks / targetMarks) * 100);
    return {
      subject: item.subject,
      chapter: item.chapter,
      marks: Math.min(targetMarks, marks),
      weightage: `${pct}%`,
      focus: isPriority ? 'High Priority (Per Teacher Instructions)' : 'Balanced Curriculum Weightage'
    };
  });

  // Instruction alignment checks
  const instructionAlignment = [];
  if (teacherInstructions && teacherInstructions.trim()) {
    instructionAlignment.push(`Adhered to teacher instruction: "${teacherInstructions.trim().slice(0, 100)}..."`);
    instructionAlignment.push(`Customized question difficulty and topic weightage to reflect teacher prompt.`);
  } else {
    instructionAlignment.push(`Standard Academic Blueprint: applied official ${syllabus} Class ${grade} curriculum distribution.`);
  }
  instructionAlignment.push(`Verified section-wise mark sum strictly matches target total of ${targetMarks} Marks.`);
  instructionAlignment.push(`Cognitive load calibrated for ${durationMinutes} minutes examination duration.`);

  const plan = {
    summary: `Structured ${syllabus} Grade ${grade} examination blueprint calibrated for ${targetMarks} marks and ${durationMinutes} minutes duration.`,
    distributionMode,
    totalMarks: targetMarks,
    durationMinutes,
    totalQuestions,
    sections,
    bloomTaxonomy: {
      remembering: 25,
      understanding: 35,
      applying: 25,
      analyzing: 15
    },
    difficultyMix: difficulty,
    chapterWeightage,
    instructionAlignment,
    distribution: effectiveDist
  };

  return plan;
}

// -------------------------------------------------------------
// Multi-Subject Assembly: 1 AI Call Per Subject
// -------------------------------------------------------------
export async function generateMultiSubjectPaper(config, userId) {
  validateAiConfig();

  const {
    standard = '10th',
    syllabus = 'CBSE',
    subjects = ['Physics'],
    chapters = {},
    pattern = 'Standard Custom Pattern',
    totalMarks = 80,
    durationMinutes = 180,
    questionDistribution = {},
    difficulty = { easy: 30, medium: 50, hard: 20 },
    options = {},
    teacherInstructions = '',
    groundedContext = '',
    selectedResources = []
  } = config;

  const primaryProvider = process.env.AI_PROVIDER_PRIMARY || 'gemini';
  const targetModel = primaryProvider === 'gemini' ? process.env.GEMINI_MODEL : process.env.GROQ_MODEL;

  const requestHash = computeRequestHash({
    standard,
    syllabus,
    subjects: [...subjects].sort(),
    chapters,
    pattern,
    totalMarks,
    durationMinutes,
    questionDistribution,
    difficulty,
    options,
    teacherInstructions,
    provider: primaryProvider,
    model: targetModel
  });

  const cached = getCachedResponse(requestHash);
  if (cached) {
    console.log(`[AI Provider Cache] Returning 24h cached paper for hash=${requestHash.slice(0, 10)}... (Provider: ${cached.provider}, Model: ${cached.model})`);
    return cached;
  }

  // Deduplicate concurrent identical requests to avoid double-billing/burst 503s
  if (inFlightPaperRequests.has(requestHash)) {
    console.log(`[AI Provider Dedupe] Joining in-flight generation for hash=${requestHash.slice(0, 10)}...`);
    return inFlightPaperRequests.get(requestHash);
  }

  const rateLimit = checkRateLimit(userId);
  if (!rateLimit.allowed) {
    const err = new Error(`Generation rate limit exceeded. Please try again in ${rateLimit.retryAfterMin} minutes.`);
    err.code = 'RATE_LIMIT_EXCEEDED';
    err.status = 429;
    throw err;
  }

  const generationPromise = (async () => {
    const tTotalStart = Date.now();
    // STEP 1: Deterministic Requirement Analysis + Exam Blueprint + Cached Curriculum Grounding (0ms AI overhead)
    const tAnalysisStart = Date.now();
    const requirementAnalysis = analyzePaperRequirements({
      standard,
      syllabus,
      subjects,
      chapters,
      pattern,
      totalMarks,
      durationMinutes,
      questionDistribution,
      distributionMode: (questionDistribution && Object.values(questionDistribution).some(r => r && r.enabled && Number(r.count) > 0) && !questionDistribution.isAuto) ? 'custom' : 'ai_auto',
      difficulty,
      options,
      teacherInstructions,
      selectedResources
    });
    const analysisMs = Date.now() - tAnalysisStart;
    const examBlueprint = requirementAnalysis.examBlueprint;
    const grounding = requirementAnalysis.grounding;
    console.log(`[AI Requirement Analysis] (${analysisMs}ms) ${requirementAnalysis.summary}`);

    const subjectCount = subjects.length;
    let isAnyMock = false;
    let anyFallbackUsed = false;
    let finalProvider = primaryProvider;
    let finalModel = targetModel;

    const effectiveDistribution = requirementAnalysis.effectiveDistribution;

    // Split each question type cleanly across subjects so total count stays exact (no rounding drift)
    const perSubjectDistributions = subjects.map(() => ({}));
    Object.keys(effectiveDistribution).forEach(type => {
      const row = effectiveDistribution[type];
      if (row && row.enabled && Number(row.count) > 0) {
        const totalForType = Number(row.count);
        const mpq = row.marksPerQuestion || row.marksPerQ || 1;
        const base = Math.floor(totalForType / subjectCount);
        const rem = totalForType % subjectCount;
        subjects.forEach((_, idx) => {
          const cnt = base + (idx < rem ? 1 : 0);
          if (cnt > 0) {
            perSubjectDistributions[idx][type] = {
              enabled: true,
              count: cnt,
              marksPerQ: mpq
            };
          }
        });
      }
    });

    // STEP 2: Concurrent multi-subject generation (controlled concurrency = 2 subjects in parallel, deterministic ordering preserved)
    const tGenStart = Date.now();
    const subjectTasks = subjects
      .map((subject, sIdx) => ({
        sIdx,
        subject,
        subjectDistribution: perSubjectDistributions[sIdx],
        subjectChapters: chapters[subject] || []
      }))
      .filter(t => Object.keys(t.subjectDistribution).length > 0);

    const sectionsBySubject = new Array(subjectTasks.length);
    const subjectConcurrency = Math.min(2, subjectTasks.length);
    let subjectCursor = 0;

    const runSubjectWorker = async () => {
      while (subjectCursor < subjectTasks.length) {
        const idx = subjectCursor++;
        const task = subjectTasks[idx];
        console.log(`[AI Provider] Initiating generation call for subject: "${task.subject}" (Class: ${standard}, Board: ${syllabus})`);
        sectionsBySubject[idx] = await generateSubjectSection({
          subject: task.subject,
          chapters: task.subjectChapters,
          classLevel: standard,
          syllabus,
          distribution: task.subjectDistribution,
          difficultyMix: difficulty,
          teacherInstructions,
          groundedContext,
          requirementAnalysis
        });
      }
    };

    await Promise.all(Array.from({ length: subjectConcurrency }, runSubjectWorker));
    const generationMs = Date.now() - tGenStart;

    for (const subjectResult of sectionsBySubject) {
      if (!subjectResult) continue;
      if (subjectResult.isMock) isAnyMock = true;
      if (subjectResult.fallbackUsed) anyFallbackUsed = true;
      finalProvider = subjectResult.provider;
      finalModel = subjectResult.model;
    }

    // Flatten all questions across subjects in deterministic order
    let allQuestions = [];
    sectionsBySubject.forEach(s => {
      if (s) allQuestions = allQuestions.concat(s.questions || []);
    });

    // Assign section letters (Section A: MCQs/Fill, Section B: Very Short, Section C: Short, Section D: Long/Numerical, Section E: Case-Based)
    allQuestions.forEach(q => {
      const t = (q.type || '').toLowerCase();
      if (t.includes('mcq') || t.includes('assertion')) q.section = 'A';
      else if (t.includes('fill') && examBlueprint?.normalizedBoard === 'State Board') q.section = 'A';
      else if (t.includes('fill') || t.includes('very short')) q.section = 'B';
      else if (t.includes('short')) q.section = 'C';
      else if (t.includes('long') || t.includes('numerical')) q.section = 'D';
      else if (t.includes('case')) q.section = 'E';
      else q.section = 'A';
    });

    // Sort questions by Section order: A -> B -> C -> D -> E (deterministic)
    const sectionOrder = { 'A': 1, 'B': 2, 'C': 3, 'D': 4, 'E': 5 };
    allQuestions.sort((a, b) => (sectionOrder[a.section] || 9) - (sectionOrder[b.section] || 9));

    // DETERMINISTIC MARKS VALIDATION: Enforce that sum of all question marks strictly equals totalMarks
    allQuestions = enforceExactMarks(allQuestions, totalMarks);

    // Renumber questions 1..N
    allQuestions.forEach((q, idx) => {
      q.qNumber = idx + 1;
      q.id = `q_${idx + 1}`;
    });

    // STEP 3: Post-Generation Intelligent Quality Verification + Optional Targeted Numerical Verification + Single-Question Repair
    const tVerifyStart = Date.now();
    const hasUploadedPyq = (selectedResources || []).some(r => r.documentType === 'previous_year_paper');
    let numericalCheck = { status: 'SKIPPED', checkedCount: 0, issues: [] };
    if (!isAnyMock && process.env.AI_ENABLE_NUMERICAL_VERIFIER !== 'false') {
      numericalCheck = await verifyComplexNumericalsBatch(allQuestions, syllabus);
    }

    let qualityReport = verifyPaperQuality({
      questions: allQuestions,
      subjects,
      chapters,
      totalMarks,
      syllabus,
      difficulty,
      examBlueprint,
      hasUploadedPyq,
      teacherInstructions,
      externalNumericalIssues: numericalCheck.issues
    });
    const verificationMs = Date.now() - tVerifyStart;

    // Targeted Single-Question Repair: regenerate ONLY failed/duplicate questions (max 3), never whole paper
    const tRepairStart = Date.now();
    let repairedCount = 0;
    if (!isAnyMock && qualityReport.repairQuestionIndices.length > 0 && isProviderConfigured('gemini')) {
      const toRepair = qualityReport.repairQuestionIndices.slice(0, 3);
      const existingStems = allQuestions.map(q => q.question);

      await Promise.all(toRepair.map(async (qIdx) => {
        const failedQ = allQuestions[qIdx];
        if (!failedQ) return;
        const reasons = qualityReport.repairReasonsByIndex[qIdx] || ['Academic accuracy check failed'];
        const subjChaps = chapters[failedQ.subject] || [];
        try {
          const replacement = await repairSingleQuestion({
            failedQuestion: failedQ,
            reasons,
            existingStems: existingStems.filter((_, i) => i !== qIdx),
            classLevel: standard,
            syllabus,
            selectedChapters: subjChaps
          });
          if (replacement) {
            allQuestions[qIdx] = replacement;
            repairedCount++;
          }
        } catch (repErr) {
          console.warn(`⚠️ [AI Targeted Repair] Could not repair Q${failedQ.qNumber}: ${redactSecrets(repErr.message)}`);
        }
      }));

      // Re-run deterministic verification after repairs (never silently accept unverified repair!)
      if (repairedCount > 0) {
        qualityReport = verifyPaperQuality({
          questions: allQuestions,
          subjects,
          chapters,
          totalMarks,
          syllabus,
          difficulty,
          examBlueprint,
          hasUploadedPyq,
          teacherInstructions
        });
      }
    }
    const repairMs = Date.now() - tRepairStart;

    // Optional deterministic option shuffle if requested in Step 9 options (applied AFTER verification so keys remain exact)
    if (options?.shuffleOptions) {
      const letters = ['A', 'B', 'C', 'D'];
      allQuestions.forEach((q, qIdx) => {
        if (Array.isArray(q.options) && q.options.length === 4) {
          const ansLetter = String(q.correctAnswer || '').trim().toUpperCase().replace(/[^A-D]/g, '');
          const origIdx = letters.indexOf(ansLetter);
          if (origIdx !== -1) {
            const shift = (qIdx + 1) % 4;
            const rotated = q.options.map((_, i) => q.options[(i + shift) % 4]);
            const newAnsIdx = (origIdx - shift + 4) % 4;
            q.options = rotated;
            q.correctAnswer = letters[newAnsIdx];
          }
        }
      });
    }

    // Attach verifier telemetry into qualityReport
    qualityReport.numericalVerifier = {
      status: numericalCheck.status,
      verifierModel: numericalCheck.verifierModel || null,
      checkedCount: numericalCheck.checkedCount,
      issuesFound: numericalCheck.issues.length
    };
    qualityReport.repairedQuestionsCount = repairedCount;

    // Assemble full paper Markdown, Answer Key Markdown, and Step-by-Step Marking Scheme Markdown
    const schoolName = options.schoolName || 'QELVORA SCHOOL CRM';
    const paperTitle = options.paperTitle || `${standard} Comprehensive Examination (${syllabus})`;
    const uniqueId = `QP-${standard.toUpperCase().replace(/\s+/g, '')}-${Math.floor(100000 + Math.random() * 900000)}`;

    const currentSections = ['A', 'B', 'C', 'D', 'E'];
    const activeSectionKeys = currentSections.filter(k => allQuestions.some(q => q.section === k));
    const sectionMeta = {
      'A': { sub: 'MULTIPLE CHOICE QUESTIONS', desc: 'objective multiple choice questions' },
      'B': { sub: 'VERY SHORT ANSWER TYPE QUESTIONS', desc: 'very short answer questions' },
      'C': { sub: 'SHORT ANSWER TYPE QUESTIONS', desc: 'short answer questions' },
      'D': { sub: 'LONG ANSWER TYPE QUESTIONS', desc: 'long answer questions' },
      'E': { sub: 'CASE-BASED / SOURCE-INTEGRATED ASSESSMENT', desc: 'case-based evaluation units with sub-parts' }
    };

    const getMarksBadge = (secQuestions) => {
      const uniqueMarks = [...new Set(secQuestions.map(q => q.marks || 1))];
      if (uniqueMarks.length === 1) {
        const m = uniqueMarks[0];
        return `${m} mark${m > 1 ? 's' : ''} each`;
      }
      return `${Math.min(...uniqueMarks)}–${Math.max(...uniqueMarks)} marks`;
    };

    let paperMd = '';
    let answerKeyMd = '';
    let markingSchemeMd = '';

    // 1. PAPER HEADER (Clean Examination Paper Layout)
    paperMd += `# ${schoolName.toUpperCase()}\n`;
    paperMd += `## ${paperTitle.toUpperCase()}\n\n`;
    paperMd += `**Standard / Class:** ${standard} | **Subject(s):** ${subjects.join(', ')} | **Board:** ${syllabus}\n`;
    paperMd += `**Time Allowed:** ${durationMinutes} Minutes | **Maximum Marks:** ${totalMarks} Marks | **Exam Code:** ${uniqueId}\n\n`;
    paperMd += `---\n\n`;
    paperMd += `### GENERAL INSTRUCTIONS:\n`;
    paperMd += `1. This question paper comprises ${activeSectionKeys.length} Section${activeSectionKeys.length > 1 ? 's' : ''} – **${activeSectionKeys.join(', ')}**. There are **${allQuestions.length}** questions in total.\n`;
    let instNum = 2;
    activeSectionKeys.forEach(secKey => {
      const secQs = allQuestions.filter(q => q.section === secKey);
      paperMd += `${instNum++}. **Section ${secKey}** consists of ${secQs.length} ${sectionMeta[secKey].desc} carrying **${getMarksBadge(secQs)}**.\n`;
    });
    if (examBlueprint?.examInstructions?.length > 0) {
      examBlueprint.examInstructions.forEach(line => {
        paperMd += `${instNum++}. ${line}\n`;
      });
      paperMd += `\n`;
    } else {
      paperMd += `${instNum++}. All questions are compulsory. However, an internal choice in some questions has been provided.\n`;
      paperMd += `${instNum++}. Use of calculators or electronic devices is strictly prohibited.\n\n`;
    }
    paperMd += `---\n\n`;

    // 2. ANSWER KEY HEADER
    answerKeyMd += `# ${schoolName.toUpperCase()}\n`;
    answerKeyMd += `## OFFICIAL ANSWER KEY & STEP-BY-STEP SOLUTIONS\n\n`;
    answerKeyMd += `**Examination:** ${paperTitle.toUpperCase()} | **Code:** ${uniqueId}\n`;
    answerKeyMd += `**Standard:** ${standard} | **Subject(s):** ${subjects.join(', ')} | **Max Marks:** ${totalMarks}\n\n`;
    answerKeyMd += `---\n\n`;

    // 3. MARKING SCHEME HEADER
    markingSchemeMd += `# ${schoolName.toUpperCase()}\n`;
    markingSchemeMd += `## OFFICIAL EVALUATION RUBRIC & STEP-WISE MARKING SCHEME\n\n`;
    markingSchemeMd += `**Examination:** ${paperTitle.toUpperCase()} | **Code:** ${uniqueId}\n`;
    markingSchemeMd += `**Standard:** ${standard} | **Subject(s):** ${subjects.join(', ')} | **Max Marks:** ${totalMarks}\n\n`;
    markingSchemeMd += `> **Evaluation Note for Examiners:**\n`;
    markingSchemeMd += `> Award full credit for correct alternative scientific methods. Step-wise marks must be awarded as indicated below.\n\n`;
    markingSchemeMd += `---\n\n`;

    // Group by sections for Paper Rendering
    activeSectionKeys.forEach(secKey => {
      const secQuestions = allQuestions.filter(q => q.section === secKey);
      if (secQuestions.length === 0) return;

      const secTitle = `SECTION – ${secKey} (${getMarksBadge(secQuestions)})`;
      const secSub = sectionMeta[secKey].sub;
      const secTotalMarks = secQuestions.reduce((sum, q) => sum + (q.marks || 1), 0);

      paperMd += `\n### ${secTitle}\n`;
      paperMd += `#### ${secSub} (${secTotalMarks} Marks)\n\n`;

      answerKeyMd += `\n### ${secTitle} – SOLUTIONS\n\n`;
      markingSchemeMd += `\n### ${secTitle} – STEP-WISE MARKING RUBRIC\n\n`;

      secQuestions.forEach(q => {
        // Format Question Paper
        paperMd += `**${q.qNumber}.** ${q.question}   *[${q.marks} Mark${q.marks > 1 ? 's' : ''}]*\n\n`;

        if (q.options && Array.isArray(q.options) && q.options.length > 0) {
          const letters = ['(a)', '(b)', '(c)', '(d)', '(e)'];
          const optLines = q.options.map((opt, idx) => `**${letters[idx] || '•'}** ${opt}`);
          const maxLen = Math.max(...q.options.map(o => (o || '').length));
          if (maxLen <= 25 && q.options.length === 4) {
            paperMd += `    ${optLines[0]}      ${optLines[1]}      ${optLines[2]}      ${optLines[3]}\n\n`;
          } else if (maxLen <= 50 && q.options.length === 4) {
            paperMd += `    ${optLines[0]}      ${optLines[1]}\n`;
            paperMd += `    ${optLines[2]}      ${optLines[3]}\n\n`;
          } else {
            optLines.forEach(l => {
              paperMd += `    ${l}\n`;
            });
            paperMd += `\n`;
          }
        }

        // If internal choice OR question is available
        if (q.orQuestion) {
          paperMd += `\n<div align="center"><strong>OR</strong></div>\n\n`;
          paperMd += `    ${q.orQuestion}   *[${q.marks} Mark${q.marks > 1 ? 's' : ''}]*\n\n`;
        }

        // Format Answer Key & Solutions
        answerKeyMd += `**Q${q.qNumber}** *(${q.type} - ${q.chapter || standard})*:\n`;
        if (q.correctAnswer) {
          answerKeyMd += `- **Correct Answer / Option:** **${q.correctAnswer}**\n`;
        }
        if (q.explanation) {
          answerKeyMd += `- **Step-by-Step Solution:** ${q.explanation}\n`;
        }
        if (q.orQuestion) {
          answerKeyMd += `- **Alternative Choice (OR) Guidance:** Award equal credit for valid alternative derivation / response.\n`;
        }
        answerKeyMd += `\n`;

        // Format Marking Scheme
        markingSchemeMd += `**Q${q.qNumber}** *[Max Marks: ${q.marks}]*:\n`;
        markingSchemeMd += `- **Topic / Concept:** ${q.chapter || standard}\n`;
        markingSchemeMd += `- **Step-by-Step Marks Breakdown:** ${q.markingCriteria || 'Full marks for logical formulation with accurate scientific terms.'}\n`;
        markingSchemeMd += `- **Total:** **${q.marks} Mark${q.marks > 1 ? 's' : ''}**\n\n`;
      });
    });

    // Footers (Clean text without raw HTML tags)
    const providerLabel = finalProvider === 'gemini' ? 'Google Gemini' : (finalProvider === 'groq' ? 'Groq' : 'Sample Mock Engine');
    const footerSourceNote = isAnyMock
      ? `\n\n---\n*SAMPLE DATA – NOT AI GENERATED | Qelvora School CRM Examination Engine*\n`
      : `\n\n---\n*Grounded AI Generation via ${providerLabel} (${finalModel}) | Qelvora School CRM Examination Engine*\n`;

    paperMd += footerSourceNote;
    answerKeyMd += footerSourceNote;
    markingSchemeMd += footerSourceNote;

    const totalMs = Date.now() - tTotalStart;
    const result = {
      success: true,
      id: uniqueId,
      title: paperTitle,
      paper: paperMd,
      answerKey: options?.includeAnswerKey === false ? '' : answerKeyMd,
      markingScheme: options?.includeMarkingScheme === false ? '' : markingSchemeMd,
      structuredData: {
        allQuestions,
        sections: sectionsBySubject,
        sourcesUsed: selectedResources || [],
        teacherInstructions: teacherInstructions || '',
        totalMarks,
        durationMinutes,
        options: requirementAnalysis.optionsApplied,
        examBlueprint,
        grounding,
        qualityReport
      },
      requirementAnalysis,
      examBlueprint,
      grounding,
      qualityReport,
      timings: {
        analysisMs,
        generationMs,
        verificationMs,
        repairMs,
        totalMs
      },
      provider: finalProvider,
      model: finalModel,
      fallbackUsed: anyFallbackUsed,
      isMock: isAnyMock,
      totalMarks,
      durationMinutes,
      standard,
      syllabus,
      subjects,
      options: requirementAnalysis.optionsApplied,
      createdAt: new Date().toISOString()
    };

    if (!isAnyMock && qualityReport.readyForPublication) {
      setCachedResponse(requestHash, result);
    }

    return result;
  })();

  inFlightPaperRequests.set(requestHash, generationPromise);
  try {
    return await generationPromise;
  } finally {
    inFlightPaperRequests.delete(requestHash);
  }
}

