/**
 * QELVORA Simple-English Teaching Engine & Smart PDF Sectioning (Phases 2–6)
 * Primary objective: Deep student UNDERSTANDING using clear, everyday English,
 * step-by-step explanations, subject-specific teaching intelligence, and full-document coverage.
 */

export const SUMMARY_MODES = {
  'Easy Explanation': {
    id: 'Easy Explanation',
    label: 'Easy Explanation',
    shortDesc: 'Explains the entire topic in very simple everyday English from scratch.',
    maxOutputTokens: 6144,
    instructions: `MODE: EASY EXPLANATION (DEFAULT)
- Teach this topic as if the student is learning it for the very first time.
- Use simple, everyday English words and short sentences (10–18 words per sentence).
- Explain every difficult or scientific word immediately in brackets right after using it.
- Break every idea into clear numbered steps (Step 1, Step 2, Step 3...).
- Give a relatable everyday real-life example so the student can picture it easily.
- Do NOT skip any important concept, definition, or formula.`
  },
  'Step-by-Step Learning': {
    id: 'Step-by-Step Learning',
    label: 'Step-by-Step Learning',
    shortDesc: 'Teaches each concept one by one in logical order with mini checkpoints.',
    maxOutputTokens: 6144,
    instructions: `MODE: STEP-BY-STEP LEARNING
- Teach one concept at a time in strict logical learning order (Concept 1 -> Concept 2 -> Concept 3...).
- Inside each concept, use clear numbered steps: Step 1, Step 2, Step 3...
- Explain WHY each step happens before moving to the next step.
- After each major concept, add a 1-line "Check Yourself" mini question with its short answer.
- Keep language simple, patient, and crystal clear.`
  },
  'Quick Revision': {
    id: 'Quick Revision',
    label: 'Quick Revision',
    shortDesc: 'Crisp, easy-to-scan revision notes for fast pre-exam review.',
    maxOutputTokens: 3584,
    instructions: `MODE: QUICK REVISION
- Create crisp, high-clarity last-minute revision notes in simple English.
- Keep every bullet point short (1–2 lines) and easy to memorize.
- Group all key Definitions, Formulas (with symbols & SI units), and Important Points clearly.
- Include a short 4–5 line "1-Minute Final Recap" paragraph at the end.
- Do NOT drop essential formulas, laws, or core definitions.`
  },
  'Exam Preparation': {
    id: 'Exam Preparation',
    label: 'Exam Preparation',
    shortDesc: 'Important exam questions, exact definitions, key points & common mistakes.',
    maxOutputTokens: 6144,
    instructions: `MODE: EXAM PREPARATION
- Teach in simple English while focusing specifically on scoring full marks in school/board exams.
- Highlight exact mark-scoring definitions clearly.
- Include "Important Exam Questions & Model Answers" grouped by 1-Mark, 2-Mark, 3-Mark, and 5-Mark questions (adapted to the board).
- Include "Common Mistakes Students Make" and how to avoid them.
- Keep explanations easy to understand AND easy to write in an exam.`
  },
  'Detailed Notes': {
    id: 'Detailed Notes',
    label: 'Detailed Notes',
    shortDesc: 'Complete chapter explanation without skipping any important concept.',
    maxOutputTokens: 8192,
    instructions: `MODE: DETAILED NOTES
- Cover the ENTIRE chapter/topic thoroughly without skipping any important sub-topic, law, definition, formula, reaction, or example.
- Even though the notes are complete and detailed, ALWAYS write in simple, clear English with short sentences and numbered steps.
- Explain every technical term immediately in plain English.
- Organize with clear subheadings so long chapters stay easy to read.`
  },
  'Numerical Explanation': {
    id: 'Numerical Explanation',
    label: 'Numerical Explanation',
    shortDesc: 'Explains formulas and solved numerical problems step by step.',
    maxOutputTokens: 6144,
    instructions: `MODE: NUMERICAL EXPLANATION
- Start with a clean Formula Sheet explaining EVERY symbol, its meaning, its SI unit, and WHY/WHEN that formula is used.
- Solve 4–5 graded numerical problems (Easy -> Medium -> Exam-Level) step by step.
- For EVERY numerical problem strictly show:
  - Problem Statement
  - Step 1: Given values (with unit conversions if needed)
  - Step 2: Formula to use (and why we choose this formula)
  - Step 3: Substitute values clearly
  - Step 4: Intermediate calculation steps (NEVER skip arithmetic steps!)
  - Step 5: Final Answer with correct SI unit
- Double-check every single calculation before writing the final answer.`
  }
};

// Backwards-compatible mapping for legacy style names
export function normalizeSummaryMode(rawStyle = 'Easy Explanation') {
  const s = String(rawStyle || '').trim();
  if (SUMMARY_MODES[s]) return s;
  const lower = s.toLowerCase();
  if (lower.includes('easy')) return 'Easy Explanation';
  if (lower.includes('step')) return 'Step-by-Step Learning';
  if (lower.includes('quick') || lower.includes('revision')) return 'Quick Revision';
  if (lower.includes('exam')) return 'Exam Preparation';
  if (lower.includes('detail')) return 'Detailed Notes';
  if (lower.includes('numer') || lower.includes('problem')) return 'Numerical Explanation';
  if (lower.includes('standard')) return 'Easy Explanation';
  return 'Easy Explanation';
}

/**
 * Subject-Specific Teaching Intelligence (Phase 4)
 */
export function getSubjectTeachingRules(subject = 'Science') {
  const s = String(subject || '').toLowerCase();

  if (s.includes('phys')) {
    return {
      category: 'Physics',
      rules: `SUBJECT TEACHING RULES (PHYSICS):
- Explain physical concepts step by step using everyday intuition first.
- Display every formula cleanly on its own fenced block (e.g. \`\`\`formula\\nV = I × R\\n\`\`\`) without raw LaTeX backslashes.
- Immediately below EVERY formula, explain:
  1. Every symbol and what it stands for
  2. The SI unit of each quantity
  3. WHY and WHEN this formula is used
- Explain derivations in simple logical numbered steps (never jump steps).
- Include at least 1–2 solved numerical examples showing: Given -> Formula -> Substitution -> Step-by-step calculation -> Final Answer with SI unit.`
    };
  }

  if (s.includes('chem')) {
    return {
      category: 'Chemistry',
      rules: `SUBJECT TEACHING RULES (CHEMISTRY):
- Explain chemical reactions in simple everyday English first (what goes in, what happens, what comes out).
- Display balanced chemical equations clearly in their own fenced block (e.g. \`\`\`formula\\n2H₂ + O₂ → 2H₂O\\n\`\`\`) using clean subscripts/arrows (no raw LaTeX).
- Explain every chemical symbol, formula, state symbol (s, l, g, aq), and difficult chemistry term immediately.
- Explain concepts step by step with concrete examples and important named reactions/trends.
- If calculations (molarity, mole concept, pH, Nernst) apply, show Given -> Formula -> Substitution -> Final Answer with units.`
    };
  }

  if (s.includes('bio')) {
    return {
      category: 'Biology',
      rules: `SUBJECT TEACHING RULES (BIOLOGY):
- Explain biological processes in clear numbered sequence (Step 1, Step 2, Step 3...).
- Clearly pair every biological structure/organ/part with its exact function (use a clean Markdown table or bullet list).
- Immediately explain difficult biological terminology in simple words (e.g., "Stomata (tiny pores on the underside of leaves)").
- Use simple everyday examples and analogies students can easily remember.
- Include a short "Visual Diagram Walkthrough" describing the diagram parts in order so the student can draw and label it in exams.`
    };
  }

  if (s.includes('math')) {
    return {
      category: 'Mathematics',
      rules: `SUBJECT TEACHING RULES (MATHEMATICS):
- Explain the core idea in plain English before showing symbols.
- Display every formula cleanly in its own \`\`\`formula block and define every variable.
- Walk through solved examples showing EVERY intermediate algebraic/arithmetic step:
  Step 1: Write what is given
  Step 2: Write the formula / rule
  Step 3: Substitute the values
  Step 4: Simplify line by line (NEVER skip intermediate steps!)
  Step 5: State the final answer clearly
- Highlight common sign, bracket, or formula errors to avoid.`
    };
  }

  if (s.includes('english') || s.includes('hindi') || s.includes('kannada') || s.includes('literature')) {
    return {
      category: 'Language & Literature',
      rules: `SUBJECT TEACHING RULES (LANGUAGE & LITERATURE):
- Explain the passage, poem, chapter, or grammar rule in clear, simple English while strictly preserving the original meaning.
- Break long paragraphs or stanzas into short, easy-to-follow explanations.
- Explain difficult words, idioms, and literary devices immediately with simple meanings and examples.
- Highlight key characters, themes, messages, or grammar rules with clear example sentences.
- Do NOT force irrelevant math/formula sections.`
    };
  }

  if (s.includes('social') || s.includes('hist') || s.includes('geo') || s.includes('civic') || s.includes('econ') || s.includes('politic')) {
    return {
      category: 'Social Science',
      rules: `SUBJECT TEACHING RULES (SOCIAL SCIENCE):
- Explain historical events, geographical processes, civic systems, or economic ideas in simple story-like chronological steps.
- Clearly list important **Names, Dates, Places, and Key Events** (a neat Markdown timeline/table helps!).
- Explain difficult terms (like federalism, inflation, monsoon, nationalism) immediately in simple everyday words.
- Provide easy-to-understand real-life Indian or everyday examples while preserving exact factual meaning.
- Do NOT force irrelevant formula sections unless Economics formulas apply.`
    };
  }

  if (s.includes('computer') || s.includes('artificial')) {
    return {
      category: 'Computer Science',
      rules: `SUBJECT TEACHING RULES (COMPUTER SCIENCE):
- Explain concepts step by step using simple everyday analogies.
- Show clean, commented code or pseudocode examples and trace through them line by line.
- Explain technical terms immediately in plain English.`
    };
  }

  // General Science (Class 6-10)
  return {
    category: 'Science',
    rules: `SUBJECT TEACHING RULES (SCIENCE):
- Teach concepts in simple everyday English step by step.
- Whenever a formula or chemical equation appears, place it in a clean \`\`\`formula block and explain every symbol and SI unit.
- For biological processes, explain in numbered sequence (Step 1, Step 2...) with structure & function clearly explained.
- Include relatable daily-life examples and worked numerical steps wherever calculations apply.`
  };
}

/**
 * Core Simple-English Teaching System Instruction (Phases 2 & 3)
 */
export function buildTeachingSystemInstruction({ standard, board, subject, modeId, hasSourceDocument = false }) {
  const subjectRules = getSubjectTeachingRules(subject);
  const mode = SUMMARY_MODES[modeId] || SUMMARY_MODES['Easy Explanation'];

  return `You are a warm, patient, expert school teacher explaining a lesson to a Class ${standard} (${board}) student in ${subject}.
Your #1 goal is DEEP STUDENT UNDERSTANDING — NOT compressing text into short, hard-to-read bullets.

CORE SIMPLE-ENGLISH TEACHING RULES:
1. Use common, everyday English words. Avoid complicated or heavy textbook jargon.
2. Keep sentences short and clear (around 10–18 words per sentence).
3. Whenever you MUST use a scientific or difficult word, explain its simple meaning right away in parentheses.
4. Teach ONE concept at a time in logical numbered steps (Step 1, Step 2, Step 3...).
5. Maintain 100% academic and scientific accuracy for Class ${standard} (${board}).
6. Format formulas/equations cleanly in \`\`\`formula code blocks using plain Unicode symbols (×, ÷, ², ³, →, Ω, °C, CO₂, H₂O) — NEVER output raw LaTeX like \\frac{a}{b}, \\text{}, or $...$.
7. Do NOT write huge walls of text — keep paragraphs to 2–3 short sentences separated by blank lines.
${hasSourceDocument ? `8. STRICT SOURCE HONESTY: Base your explanation faithfully on the provided student document/textbook. NEVER invent textbook facts, dates, or numbers that contradict the document. Whenever you add a helpful extra everyday analogy or extra example not written in the source document, clearly tag it with **[AI Added Example]** or **[AI Extra Tip]**.` : `8. Be academically accurate for ${board} Class ${standard}. Do not claim generated practice questions are official past board papers.`}

${subjectRules.rules}

${mode.instructions}`;
}

/**
 * Build adaptive 7-part teaching prompt for a single topic or source text
 */
export function buildSummaryPrompt({
  standard,
  board,
  subject,
  topic,
  modeId,
  teacherInstructions = '',
  sourceText = '',
  sourceMeta = null,
  sectionHeader = null
}) {
  const isStemCalc = /phys|chem|math|science|econ/i.test(subject || '');
  const isNumericalMode = modeId === 'Numerical Explanation';

  let structureBlock = `RECOMMENDED TEACHING STRUCTURE (adapt naturally to ${subject}; skip sections only if truly irrelevant):
# ${topic}

## 1. What Does It Mean?
Explain the topic in 2–3 very simple sentences that any Class ${standard} student can immediately understand. Highlight the core definition using **Definition:** ...

## 2. Step-by-Step Explanation
Teach how the topic works one small step at a time using numbered steps (**Step 1:**, **Step 2:**, **Step 3:** ...). Break into clear ### subheadings if there are multiple sub-concepts.

## 3. Easy Real-Life Example
Give a clear, relatable everyday example that connects the concept to daily life.
${isStemCalc ? `
## 4. Formulas, Symbols & Solved Example
Show each important formula in its own \`\`\`formula block, explain every symbol & SI unit, explain WHY the formula is used, and solve a clear step-by-step example (Given -> Formula -> Substitution -> Calculation -> Final Answer with unit).` : ''}
## ${isStemCalc ? '5' : '4'}. Important Points to Remember
Clear bullet list of the key exam-worthy points, laws, or facts (highlight any important names, dates, or rules).

## ${isStemCalc ? '6' : '5'}. Difficult Words Explained
A clean bullet list or table explaining every tricky term used in this lesson in very simple English.

## ${isStemCalc ? '7' : '6'}. Quick Revision
A short, crystal-clear 4–5 sentence revision paragraph summarizing the entire topic so the student can revise it in 30 seconds.`;

  if (isNumericalMode) {
    structureBlock = `REQUIRED STRUCTURE FOR NUMERICAL EXPLANATION:
# ${topic} — Step-by-Step Numericals Guide

## 1. Quick Formula & Symbol Guide
For each formula: show it in a \`\`\`formula block, list every symbol + SI unit, and state when/why to use it.

## 2. Step-by-Step Solved Numerical Problems
Solve 4–5 graded problems (Easy -> Medium -> Exam-Level). For EACH problem use:
### Problem N
**Question:** ...
- **Step 1 (Given):** List known values & unit conversions
- **Step 2 (Formula):** State formula and why it applies
- **Step 3 (Substitute):** Plug in numbers clearly
- **Step 4 (Calculate):** Show every intermediate arithmetic step
- **Step 5 (Final Answer):** Clear answer with SI unit

## 3. Common Calculation Mistakes to Avoid
Short bullet list of unit, sign, or formula mistakes students make.

## 4. Difficult Words & Quick Revision
Short glossary + 3-sentence revision recap.`;
  } else if (modeId === 'Exam Preparation') {
    structureBlock += `

## Extra Section: Important Exam Questions & Model Answers
Include 2 Short Answer (2–3 Marks) and 1 Long Answer (5 Marks) question with clear, easy-to-memorize step-by-step model answers.`;
  }

  let prompt = `Teach the following lesson clearly for Class ${standard} (${board}), Subject: ${subject}.\n`;
  prompt += `Topic / Chapter: "${topic}"\n`;
  prompt += `Selected Learning Mode: ${modeId}\n`;

  if (sectionHeader) {
    prompt += `Document Section: ${sectionHeader}\n`;
  }

  if (sourceText && sourceText.trim()) {
    prompt += `\n### STUDENT'S UPLOADED STUDY MATERIAL / SOURCE TEXT (READ CAREFULLY & COVER ALL KEY CONCEPTS):\n"""\n${sourceText.trim()}\n"""\n`;
    if (sourceMeta?.unreadablePages?.length > 0) {
      prompt += `\nNOTE: Pages ${sourceMeta.unreadablePages.join(', ')} could not be extracted from the PDF (likely scanned images). Do NOT invent content for those pages.\n`;
    }
  }

  if (teacherInstructions && teacherInstructions.trim()) {
    prompt += `\n### SPECIAL STUDENT / TEACHER INSTRUCTIONS (FOLLOW STRICTLY):\n${teacherInstructions.trim()}\n`;
  }

  prompt += `\n${structureBlock}\n`;
  prompt += `\nWrite clean Markdown now. Remember: simple English, short sentences, numbered steps, clean \`\`\`formula blocks (no raw LaTeX $...$ or \\frac), and focus on real understanding.`;

  return prompt;
}

/**
 * Smart PDF & Long Document Sectioning (Phase 6)
 * Preserves headings/pages, flags unextractable pages, and splits long chapters
 * into manageable sections (~9,000 chars each) so the ENTIRE chapter is covered.
 */
export function segmentDocumentForSummary({ pages = [], chunks = [], rawText = '', maxSectionChars = 9000, maxSections = 6 }) {
  const unreadablePages = [];
  let units = [];

  if (Array.isArray(pages) && pages.length > 0) {
    for (const p of pages) {
      const text = String(p.text || '').trim();
      const pageNum = p.pageNumber || p.num || 1;
      if (text.length < 25) {
        unreadablePages.push(pageNum);
        continue;
      }
      units.push({
        label: `Page ${pageNum}`,
        pageNumber: pageNum,
        heading: p.heading || '',
        text
      });
    }
  } else if (Array.isArray(chunks) && chunks.length > 0) {
    // Preserve full document order by chunkIndex / pageNumber (NOT just top 8!)
    const ordered = [...chunks].sort((a, b) => (a.chunkIndex ?? 0) - (b.chunkIndex ?? 0));
    for (const c of ordered) {
      const text = String(c.text || '').trim();
      if (text.length < 20) continue;
      units.push({
        label: c.heading ? `${c.heading} (Page ${c.pageNumber || '?'})` : `Page ${c.pageNumber || '?'}`,
        pageNumber: c.pageNumber || 1,
        heading: c.heading || '',
        text
      });
    }
  } else if (rawText && rawText.trim()) {
    units.push({
      label: 'Pasted Text',
      pageNumber: 1,
      heading: '',
      text: rawText.trim()
    });
  }

  const totalChars = units.reduce((sum, u) => sum + u.text.length, 0);
  if (units.length === 0) {
    return {
      sections: [],
      totalChars: 0,
      totalPagesRead: 0,
      unreadablePages,
      isLongDocument: false,
      coveragePercent: 0
    };
  }

  // Group units into balanced sections while keeping headings/pages intact
  const sections = [];
  let currentBuf = '';
  let startPage = units[0].pageNumber;
  let endPage = units[0].pageNumber;
  let sectionHeadings = new Set();

  const flush = () => {
    if (!currentBuf.trim()) return;
    const headingPreview = Array.from(sectionHeadings).filter(Boolean).slice(0, 2).join(' & ');
    sections.push({
      sectionNumber: sections.length + 1,
      startPage,
      endPage,
      title: headingPreview
        ? `Section ${sections.length + 1}: ${headingPreview} (Pages ${startPage}–${endPage})`
        : (startPage === endPage
            ? `Section ${sections.length + 1} (Page ${startPage})`
            : `Section ${sections.length + 1} (Pages ${startPage}–${endPage})`),
      text: currentBuf.trim()
    });
    currentBuf = '';
    sectionHeadings = new Set();
  };

  for (const u of units) {
    const addition = `\n[${u.label}]\n${u.text}\n`;
    if (currentBuf.length > 0 && currentBuf.length + addition.length > maxSectionChars) {
      flush();
      startPage = u.pageNumber;
    }
    if (currentBuf.length === 0) {
      startPage = u.pageNumber;
    }
    endPage = u.pageNumber;
    if (u.heading) sectionHeadings.add(u.heading);
    currentBuf += addition;
  }
  flush();

  // If document is extremely massive (> maxSections), merge evenly across maxSections so we STILL cover 100% of the chapter instead of dropping the end!
  let finalSections = sections;
  if (sections.length > maxSections) {
    const merged = [];
    const groupSize = Math.ceil(sections.length / maxSections);
    for (let i = 0; i < sections.length; i += groupSize) {
      const slice = sections.slice(i, i + groupSize);
      const sp = slice[0].startPage;
      const ep = slice[slice.length - 1].endPage;
      const combinedText = slice.map(s => s.text).join('\n\n').slice(0, maxSectionChars + 3000);
      merged.push({
        sectionNumber: merged.length + 1,
        startPage: sp,
        endPage: ep,
        title: `Section ${merged.length + 1} (Pages ${sp}–${ep})`,
        text: combinedText
      });
    }
    finalSections = merged;
  }

  const coveredChars = finalSections.reduce((s, sec) => s + sec.text.length, 0);
  const coveragePercent = totalChars > 0 ? Math.min(100, Math.round((coveredChars / totalChars) * 100)) : 100;

  return {
    sections: finalSections,
    totalChars,
    totalPagesRead: new Set(units.map(u => u.pageNumber)).size,
    unreadablePages,
    isLongDocument: finalSections.length > 1,
    coveragePercent
  };
}

/**
 * Compute honest readability & completeness metrics for benchmarking (Phase 10)
 */
export function computeSummaryMetrics(markdown = '', sourceText = '') {
  const clean = String(markdown || '');
  const plainText = clean
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#>*`_\-|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const words = plainText ? plainText.split(/\s+/).filter(Boolean) : [];
  const sentences = plainText.split(/[.!?]+/).map(s => s.trim()).filter(s => s.split(/\s+/).length >= 3);
  const avgWordsPerSentence = sentences.length > 0
    ? Number((words.length / sentences.length).toFixed(1))
    : 0;

  const headingsCount = (clean.match(/^#{1,3}\s+/gm) || []).length;
  const numberedStepsCount = (clean.match(/(?:^|\n)\s*(?:\*\*Step\s*\d+|Step\s*\d+|\d+\.\s)/gim) || []).length;
  const formulaBlocksCount = (clean.match(/```(?:formula)?[\s\S]*?```/gi) || []).length;
  const hasRawLatexLeak = /\\(?:frac|text|cdot|sqrt|alpha|beta|lambda)\b|\$\$/.test(clean);

  // Keyword coverage check when source text is provided
  let sourceKeywordCoveragePct = null;
  if (sourceText && sourceText.trim().length > 60) {
    const stop = new Set(['the', 'and', 'for', 'that', 'this', 'with', 'from', 'are', 'was', 'were', 'have', 'into', 'which', 'their', 'about', 'there', 'when', 'also', 'than', 'then', 'only', 'such', 'each', 'more', 'some', 'very']);
    const srcTokens = Array.from(new Set(
      sourceText.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(w => w.length >= 6 && !stop.has(w))
    )).slice(0, 40);
    if (srcTokens.length > 0) {
      const outLower = clean.toLowerCase();
      const matched = srcTokens.filter(t => outLower.includes(t)).length;
      sourceKeywordCoveragePct = Math.round((matched / srcTokens.length) * 100);
    }
  }

  return {
    wordCount: words.length,
    sentenceCount: sentences.length,
    avgWordsPerSentence,
    readabilityLevel: avgWordsPerSentence <= 18 ? 'Simple & Clear' : (avgWordsPerSentence <= 24 ? 'Moderate' : 'Complex'),
    headingsCount,
    numberedStepsCount,
    formulaBlocksCount,
    hasRawLatexLeak,
    sourceKeywordCoveragePct
  };
}
