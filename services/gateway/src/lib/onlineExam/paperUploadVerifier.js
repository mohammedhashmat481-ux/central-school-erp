import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { extractPdfText } from '../pdf/ragService.js';

// Subject keyword fingerprints for verifying extracted question paper relevance
const SUBJECT_KEYWORDS = {
  physics: ['velocity', 'acceleration', 'force', 'newton', 'ohm', 'current', 'voltage', 'lens', 'refraction', 'wave', 'magnetic', 'quantum', 'energy', 'momentum', 'capacitor', 'resistor', 'joule', 'watt', 'photon', 'thermodynamics'],
  chemistry: ['mole', 'atom', 'molecule', 'reaction', 'acid', 'base', 'ph', 'oxidation', 'reduction', 'bond', 'orbital', 'alkane', 'alkene', 'molarity', 'enthalpy', 'equilibrium', 'periodic', 'halide', 'polymer', 'electrolysis'],
  biology: ['cell', 'dna', 'rna', 'mitosis', 'meiosis', 'photosynthesis', 'enzyme', 'organ', 'tissue', 'genetics', 'chromosome', 'ecosystem', 'nervous', 'hormone', 'protein', 'evolution', 'plant', 'bacteria', 'respiration', 'blood'],
  mathematics: ['equation', 'integral', 'derivative', 'matrix', 'determinant', 'triangle', 'circle', 'probability', 'polynomial', 'theorem', 'sin', 'cos', 'tan', 'vector', 'limit', 'quadratic', 'log', 'series', 'function', 'angle'],
  science: ['energy', 'force', 'cell', 'atom', 'reaction', 'light', 'electricity', 'plant', 'animal', 'earth', 'water', 'heat', 'acid', 'magnet', 'speed', 'mass', 'organ', 'planet', 'sound', 'ecosystem'],
  english: ['grammar', 'passage', 'poem', 'essay', 'comprehension', 'synonym', 'antonym', 'tense', 'sentence', 'letter', 'clause', 'verb', 'noun', 'adjective', 'literature', 'author', 'narrative', 'summary'],
  'social science': ['history', 'constitution', 'democracy', 'geography', 'economy', 'revolution', 'empire', 'parliament', 'climate', 'river', 'agriculture', 'treaty', 'colonial', 'independence', 'gdp', 'trade'],
  commerce: ['account', 'balance sheet', 'ledger', 'depreciation', 'debit', 'credit', 'profit', 'loss', 'capital', 'demand', 'supply', 'market', 'management', 'journal', 'gst', 'dividend'],
  'computer science': ['algorithm', 'python', 'sql', 'database', 'array', 'loop', 'function', 'binary', 'network', 'protocol', 'html', 'boolean', 'stack', 'queue', 'recursion', 'compiler']
};

/**
 * Extracts raw XML text from a DOCX (OOXML ZIP) file natively using Node zlib.
 * Preserves original file untouched; never mutates the uploaded file.
 */
export function extractDocxTextFromBuffer(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 30) {
    throw new Error('Invalid or empty DOCX buffer.');
  }
  // Verify ZIP signature "PK\x03\x04"
  if (buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
    throw new Error('File is not a valid OOXML (.docx) archive.');
  }

  // Locate End of Central Directory (EOCD) signature 0x06054b50
  let eocdOffset = -1;
  const minOffset = Math.max(0, buffer.length - 65557);
  for (let i = buffer.length - 22; i >= minOffset; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Corrupted DOCX archive (missing ZIP central directory).');
  }

  const cdEntries = buffer.readUInt16LE(eocdOffset + 10);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);

  let pos = cdOffset;
  let documentXml = null;

  for (let idx = 0; idx < cdEntries && pos + 46 <= buffer.length; idx++) {
    const sig = buffer.readUInt32LE(pos);
    if (sig !== 0x02014b50) break;

    const compressionMethod = buffer.readUInt16LE(pos + 10);
    const compressedSize = buffer.readUInt32LE(pos + 20);
    const fileNameLen = buffer.readUInt16LE(pos + 28);
    const extraLen = buffer.readUInt16LE(pos + 30);
    const commentLen = buffer.readUInt16LE(pos + 32);
    const localHeaderOffset = buffer.readUInt32LE(pos + 42);

    const fileName = buffer.toString('utf8', pos + 46, pos + 46 + fileNameLen);
    pos += 46 + fileNameLen + extraLen + commentLen;

    if (fileName === 'word/document.xml') {
      const localNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
      const localExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
      const compressedData = buffer.subarray(dataStart, dataStart + compressedSize);

      if (compressionMethod === 0) {
        documentXml = compressedData.toString('utf8');
      } else if (compressionMethod === 8) {
        documentXml = zlib.inflateRawSync(compressedData).toString('utf8');
      } else {
        throw new Error(`Unsupported DOCX compression method (${compressionMethod}).`);
      }
      break;
    }
  }

  if (!documentXml) {
    throw new Error('DOCX archive does not contain word/document.xml.');
  }

  // Convert XML paragraph/table boundaries into readable lines
  const text = documentXml
    .replace(/<w:tab\/>/g, ' ')
    .replace(/<w:br[^>]*\/>/g, '\n')
    .replace(/<\/w:tc>/g, ' | ')
    .replace(/<\/w:tr>/g, '\n')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)))
    .replace(/\r/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return text;
}

/**
 * Parses extracted question paper text to detect numbered questions, options,
 * marks distribution, missing/duplicate numbers, and subject alignment.
 */
export function analyzeExtractedPaperText(rawText, { expectedSubject = '', expectedTotalMarks = null, pageCount = 1, unreadablePages = [] } = {}) {
  const warnings = [];
  const text = String(rawText || '').trim();

  if (!text || text.length < 20) {
    warnings.push('No readable text could be extracted from this file. Manual verification and question entry is required.');
  }

  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);

  // Detect numbered questions: "1. ...", "Q1. ...", "Q.1 ...", "(1) ...", "Question 1:"
  const qHeaderRegex = /^(?:(?:Q(?:uestion)?\.?\s*)|(?:\())?(\d{1,3})(?:[\.\)\:])\s+(.+)$/i;
  const optionRegex = /^(?:\(?([A-Da-d])[\)\.\:])\s+(.+)$/;
  const marksRegex = /(?:\[|\()(\d+(?:\.\d+)?)\s*(?:marks?|m|pts?)?(?:\]|\))|\b(\d+(?:\.\d+)?)\s*marks?\b/i;

  const detectedQuestions = [];
  let current = null;

  for (const line of lines) {
    // Skip option lines before checking question header
    const optMatch = line.match(optionRegex);
    if (optMatch && current) {
      current.options.push({
        optionKey: optMatch[1].toUpperCase(),
        optionText: optMatch[2].trim(),
        isCorrect: false
      });
      continue;
    }

    // Check answer line (optional hint for teacher verification)
    const ansMatch = line.match(/^(?:Ans(?:wer)?|Key)\s*[:\-]\s*(.+)$/i);
    if (ansMatch && current) {
      current.detectedAnswerHint = ansMatch[1].trim();
      const singleOpt = ansMatch[1].trim().match(/^([A-D])\b/i);
      if (singleOpt && current.options.length > 0) {
        const key = singleOpt[1].toUpperCase();
        current.options = current.options.map(o => ({ ...o, isCorrect: o.optionKey === key }));
      }
      continue;
    }

    const qMatch = line.match(qHeaderRegex);
    if (qMatch) {
      const qNum = parseInt(qMatch[1], 10);
      // Avoid mis-parsing year headers like "2026." or huge numbers
      if (qNum >= 1 && qNum <= 250) {
        if (current) detectedQuestions.push(current);
        let qText = qMatch[2].trim();
        let marks = null;
        const mMatch = qText.match(marksRegex);
        if (mMatch) {
          marks = parseFloat(mMatch[1] || mMatch[2]);
          qText = qText.replace(marksRegex, '').trim();
        }
        current = {
          questionNumber: qNum,
          questionText: qText,
          marks,
          options: [],
          detectedAnswerHint: null,
          type: 'SHORT_ANSWER',
          verified: false
        };
        continue;
      }
    }

    // Append continuation line to current question
    if (current) {
      const mMatch = line.match(marksRegex);
      if (mMatch && current.marks === null) {
        current.marks = parseFloat(mMatch[1] || mMatch[2]);
      }
      if (current.options.length === 0) {
        current.questionText = `${current.questionText} ${line}`.trim();
      }
    }
  }
  if (current) detectedQuestions.push(current);

  // Classify detected questions (MCQ if >=2 options found)
  for (const q of detectedQuestions) {
    if (q.options.length >= 2) {
      q.type = 'SINGLE_CHOICE';
    }
  }

  // Detect duplicate and missing question numbers
  const numberCounts = new Map();
  for (const q of detectedQuestions) {
    numberCounts.set(q.questionNumber, (numberCounts.get(q.questionNumber) || 0) + 1);
  }
  const duplicateQuestionNumbers = [...numberCounts.entries()]
    .filter(([, count]) => count > 1)
    .map(([num]) => num)
    .sort((a, b) => a - b);

  const uniqueNums = [...numberCounts.keys()].sort((a, b) => a - b);
  const missingQuestionNumbers = [];
  if (uniqueNums.length > 0) {
    const maxNum = uniqueNums[uniqueNums.length - 1];
    const numSet = new Set(uniqueNums);
    for (let n = 1; n <= maxNum; n++) {
      if (!numSet.has(n)) missingQuestionNumbers.push(n);
    }
  }

  if (detectedQuestions.length === 0 && text.length >= 20) {
    warnings.push('Could not automatically detect numbered questions (e.g. "1.", "Q1."). Review the original preview and enter or map questions manually.');
  }
  if (duplicateQuestionNumbers.length > 0) {
    warnings.push(`Duplicate question number(s) detected: ${duplicateQuestionNumbers.join(', ')}. Please verify numbering.`);
  }
  if (missingQuestionNumbers.length > 0) {
    warnings.push(`Missing question number(s) in sequence: ${missingQuestionNumbers.join(', ')}. Check for unreadable pages or skipped questions.`);
  }

  // Marks distribution summary
  const questionsWithMarks = detectedQuestions.filter(q => Number.isFinite(q.marks) && q.marks > 0);
  const detectedTotalMarks = Math.round(
    questionsWithMarks.reduce((acc, q) => acc + Number(q.marks), 0) * 100
  ) / 100;

  if (detectedQuestions.length > 0 && questionsWithMarks.length < detectedQuestions.length) {
    warnings.push(`${detectedQuestions.length - questionsWithMarks.length} detected question(s) did not specify marks explicitly. Please verify marks before approval.`);
  }
  if (expectedTotalMarks && detectedTotalMarks > 0 && Math.abs(detectedTotalMarks - Number(expectedTotalMarks)) > 0.01) {
    warnings.push(`Detected marks sum (${detectedTotalMarks}) differs from exam total marks (${expectedTotalMarks}).`);
  }

  if (unreadablePages.length > 0) {
    warnings.push(`Unreadable or image-only page(s) detected: ${unreadablePages.join(', ')}. Verify these pages visually in the document preview.`);
  }

  // Subject relevance check
  let subjectMatch = { checked: false, matched: true, matchedKeywords: [], expectedSubject };
  if (expectedSubject && text.length >= 40) {
    const subLower = String(expectedSubject).trim().toLowerCase();
    const textLower = text.toLowerCase();
    const matchedKey = Object.keys(SUBJECT_KEYWORDS).find(k => subLower.includes(k) || k.includes(subLower));
    if (matchedKey) {
      const keywords = SUBJECT_KEYWORDS[matchedKey];
      const hits = keywords.filter(kw => new RegExp(`\\b${kw}\\b`, 'i').test(textLower));
      const matched = hits.length > 0 || textLower.includes(subLower);
      subjectMatch = { checked: true, matched, matchedKeywords: hits.slice(0, 8), expectedSubject };
      if (!matched) {
        // Check if another subject matches strongly instead
        let bestOther = null;
        let bestCount = 0;
        for (const [otherSub, otherKws] of Object.entries(SUBJECT_KEYWORDS)) {
          if (otherSub === matchedKey) continue;
          const otherHits = otherKws.filter(kw => new RegExp(`\\b${kw}\\b`, 'i').test(textLower));
          if (otherHits.length > bestCount) {
            bestCount = otherHits.length;
            bestOther = otherSub;
          }
        }
        if (bestOther && bestCount >= 2) {
          warnings.push(`Subject mismatch warning: Exam subject is "${expectedSubject}", but the uploaded document contains stronger "${bestOther}" terminology. Verify you uploaded the correct paper.`);
        } else {
          warnings.push(`Could not confirm "${expectedSubject}" keywords in extracted text. Please verify paper subject alignment.`);
        }
      }
    }
  }

  return {
    extractedTextPreview: text.slice(0, 8000),
    extractedCharacterCount: text.length,
    pageCount,
    unreadablePages,
    detectedQuestionCount: detectedQuestions.length,
    detectedQuestionNumbers: uniqueNums,
    missingQuestionNumbers,
    duplicateQuestionNumbers,
    detectedTotalMarks,
    marksDetectedCount: questionsWithMarks.length,
    subjectMatch,
    extractionWarnings: warnings,
    detectedQuestions,
    manualVerificationRequired: true,
    verifiedAt: null,
    verifiedBy: null
  };
}

/**
 * Inspects an uploaded file on disk (PDF, DOCX, TXT, or Image) without modifying it,
 * returning a rich verification report ready for teacher/admin review.
 */
export async function processUploadedQuestionPaper(filePath, { originalName = '', mimeType = '', expectedSubject = '', expectedTotalMarks = null } = {}) {
  const ext = path.extname(originalName || filePath).toLowerCase();
  const isImage = ['.png', '.jpg', '.jpeg', '.webp'].includes(ext) || String(mimeType).startsWith('image/');
  const isPdf = ext === '.pdf' || mimeType === 'application/pdf';
  const isDocx = ext === '.docx' || mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const isTxt = ext === '.txt' || mimeType === 'text/plain';

  let rawText = '';
  let pageCount = 1;
  let unreadablePages = [];
  let fileType = ext.replace('.', '').toUpperCase() || 'DOCUMENT';

  if (isPdf) {
    fileType = 'PDF';
    const pdfData = await extractPdfText(filePath);
    const pages = Array.isArray(pdfData?.pages) ? pdfData.pages : [];
    rawText = pdfData?.fullText || pdfData?.text || pages.map(p => p.text || '').join('\n');
    rawText = rawText.replace(/^--- Page \d+ ---$/gm, '').trim();
    pageCount = Number(pdfData?.totalPages || pages.length || pdfData?.numPages || 1);

    if (pages.length > 0) {
      pages.forEach((p, idx) => {
        if (!p.text || p.text.trim().length < 15) {
          unreadablePages.push(p.pageNumber || (idx + 1));
        }
      });
    } else if (rawText.trim().length < 25) {
      unreadablePages = Array.from({ length: Math.max(1, pageCount) }, (_, i) => i + 1);
    }
  } else if (isDocx) {
    fileType = 'DOCX';
    const buffer = fs.readFileSync(filePath);
    rawText = extractDocxTextFromBuffer(buffer);
    pageCount = Math.max(1, Math.ceil(rawText.length / 2200));
  } else if (isTxt) {
    fileType = 'TXT';
    rawText = fs.readFileSync(filePath, 'utf8');
    pageCount = Math.max(1, Math.ceil(rawText.length / 2200));
  } else if (isImage) {
    fileType = 'IMAGE';
    rawText = '';
    pageCount = 1;
    unreadablePages = [1];
  } else {
    throw new Error(`Unsupported question paper format "${ext}". Supported formats: PDF, DOCX, TXT, PNG, JPG, WEBP.`);
  }

  const analysis = analyzeExtractedPaperText(rawText, {
    expectedSubject,
    expectedTotalMarks,
    pageCount,
    unreadablePages
  });

  if (isImage) {
    analysis.extractionWarnings = [
      'Image-based question paper preserved for visual preview. Verify diagrams/text manually and enter or attach structured questions before approving.',
      ...analysis.extractionWarnings.filter(w => !w.includes('No readable text'))
    ];
  }

  return {
    fileType,
    originalName,
    analyzedAt: new Date().toISOString(),
    ...analysis
  };
}
