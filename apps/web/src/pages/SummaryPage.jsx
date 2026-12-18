import { confirmModal } from '../context/ModalContext';
import React, { useState, useEffect, useRef, useMemo } from 'react';
import Sidebar from '../components/ui/Sidebar';
import Spinner from '../components/ui/Spinner';
import toast from 'react-hot-toast';
import api from '../services/api';
import KnowledgeLibraryModal from '../components/paper/KnowledgeLibraryModal';
import {
  BookOpen,
  Sparkles,
  FileText,
  Copy,
  Printer,
  Download,
  History,
  FolderOpen,
  CheckCircle2,
  AlertCircle,
  Edit3,
  Eye,
  Columns,
  Trash2,
  X,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  BookmarkPlus,
  Upload,
  MessageSquare,
  Send,
  RefreshCw,
  HelpCircle,
  Lightbulb
} from 'lucide-react';

const SUMMARY_MODES = [
  {
    id: 'Easy Explanation',
    title: 'Easy Explanation',
    badge: 'Default',
    description: 'Very simple everyday English explaining the full topic from scratch'
  },
  {
    id: 'Step-by-Step Learning',
    title: 'Step-by-Step Learning',
    description: 'Teaches each concept one by one with quick check-yourself points'
  },
  {
    id: 'Quick Revision',
    title: 'Quick Revision',
    description: 'Short, clear notes & formula recap for last-minute revision'
  },
  {
    id: 'Exam Preparation',
    title: 'Exam Preparation',
    description: 'Important questions, exact mark-scoring definitions & key points'
  },
  {
    id: 'Detailed Notes',
    title: 'Detailed Notes',
    description: 'Complete chapter guide without skipping any important concept'
  },
  {
    id: 'Numerical Explanation',
    title: 'Numerical Explanation',
    description: 'Formulas, symbols, SI units & step-by-step solved numericals'
  }
];

const FOLLOW_UP_ACTIONS = [
  { id: 'simpler', label: 'Explain more simply' },
  { id: 'step_by_step', label: 'Explain step by step' },
  { id: 'another_example', label: 'Give another example' },
  { id: 'explain_formula', label: 'Explain this formula' },
  { id: 'exam_answer', label: 'Exam-oriented answer' },
  { id: 'quiz_me', label: 'Ask me questions' },
  { id: 'short_revision', label: 'Give short revision' }
];

const PROMPT_SUGGESTIONS = [
  'Explain difficult scientific words in very simple language',
  'Include extra everyday Indian real-life examples',
  'Show every step of numerical calculations and SI units',
  'Highlight 3-mark and 5-mark board exam questions',
  'Keep sentences extra short and easy to memorize'
];

/**
 * Rich Student-Friendly Markdown Renderer
 * - Renders clean formula boxes (```formula ... ```)
 * - Highlights Definitions & [AI Added Example] badges
 * - Styles Step 1 / Step 2 / Step 3 badges
 * - Renders Markdown tables cleanly
 */
function renderTeachingMarkdown(md) {
  if (!md) return '';

  // Extract fenced code/formula blocks first so their contents stay intact
  const codeBlocks = [];
  let text = String(md).replace(/```([a-zA-Z0-9_-]*)\r?\n([\s\S]*?)```/g, (_, lang, body) => {
    const idx = codeBlocks.length;
    const isFormula = !lang || /formula|math|chem|eq/i.test(lang);
    const escaped = body.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').trim();
    const blockHtml = isFormula
      ? `<div class="my-3.5 rounded-2xl bg-slate-900 border-l-4 border-amber-400 px-4 py-3.5 shadow-xs overflow-x-auto"><div class="text-[10px] font-extrabold uppercase tracking-wider text-amber-300 mb-1">Formula / Equation</div><pre class="font-mono text-sm sm:text-[15px] text-white whitespace-pre-wrap leading-relaxed font-semibold m-0">${escaped}</pre></div>`
      : `<pre class="bg-slate-900 text-slate-100 p-4 rounded-xl font-mono text-xs sm:text-sm my-3.5 overflow-x-auto whitespace-pre-wrap leading-relaxed">${escaped}</pre>`;
    codeBlocks.push(blockHtml);
    return `@@CODEBLOCK_${idx}@@`;
  });

  // Escape HTML
  text = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  // Inline formatting
  const formatInline = (line) => {
    let s = line;
    s = s.replace(/\*\*\[AI Added Example\]\*\*/gi, '<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-200 mr-1">AI Added Example</span>');
    s = s.replace(/\*\*\[AI Extra Tip\]\*\*/gi, '<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-indigo-100 text-indigo-800 border border-indigo-200 mr-1">AI Extra Tip</span>');
    s = s.replace(/\*\*(Step\s*\d+[^*]*?)\*\*/gi, '<span class="inline-flex items-center px-2 py-0.5 rounded-lg text-xs font-extrabold bg-[#29456D] text-white mr-1.5">$1</span>');
    s = s.replace(/\*\*(Definition:?)\*\*/gi, '<span class="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-extrabold bg-blue-100 text-blue-900 mr-1">Definition</span>');
    s = s.replace(/\*\*(.*?)\*\*/g, '<strong class="font-bold text-slate-900">$1</strong>');
    s = s.replace(/\*(.*?)\*/g, '<em class="italic text-slate-700">$1</em>');
    s = s.replace(/`([^`]+)`/g, '<code class="bg-amber-50 text-amber-900 px-1.5 py-0.5 rounded font-mono text-[13px] border border-amber-200 font-semibold">$1</code>');
    return s;
  };

  const lines = text.split(/\r?\n/);
  const out = [];
  let inUl = false;
  let inOl = false;
  let tableRows = [];

  const closeLists = () => {
    if (inUl) { out.push('</ul>'); inUl = false; }
    if (inOl) { out.push('</ol>'); inOl = false; }
  };

  const flushTable = () => {
    if (tableRows.length === 0) return;
    const rows = tableRows.filter(r => !/^\|?\s*[-:| ]+\s*\|?$/.test(r));
    if (rows.length > 0) {
      let tbl = '<div class="my-4 overflow-x-auto rounded-xl border border-slate-200"><table class="w-full text-left text-xs sm:text-sm border-collapse">';
      rows.forEach((row, rIdx) => {
        const cells = row.replace(/^\||\|$/g, '').split('|').map(c => c.trim());
        if (rIdx === 0) {
          tbl += '<thead class="bg-slate-100 text-slate-900 font-bold"><tr>' +
            cells.map(c => `<th class="px-3.5 py-2.5 border-b border-slate-200">${formatInline(c)}</th>`).join('') +
            '</tr></thead><tbody>';
        } else {
          tbl += '<tr class="border-b border-slate-100 hover:bg-slate-50/70">' +
            cells.map(c => `<td class="px-3.5 py-2.5 text-slate-700 leading-relaxed">${formatInline(c)}</td>`).join('') +
            '</tr>';
        }
      });
      tbl += '</tbody></table></div>';
      out.push(tbl);
    }
    tableRows = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trim();

    if (trimmed.startsWith('|') && trimmed.includes('|')) {
      closeLists();
      tableRows.push(trimmed);
      continue;
    } else if (tableRows.length > 0) {
      flushTable();
    }

    if (!trimmed) {
      closeLists();
      continue;
    }

    if (/^@@CODEBLOCK_\d+@@$/.test(trimmed)) {
      closeLists();
      out.push(trimmed);
      continue;
    }

    if (/^---+$/.test(trimmed)) {
      closeLists();
      out.push('<hr class="my-4 border-t border-slate-200" />');
      continue;
    }

    if (trimmed.startsWith('### ')) {
      closeLists();
      out.push(`<h3 class="text-[15px] sm:text-base font-extrabold text-[#172B4D] mt-4 mb-2 flex items-center gap-2"><span class="w-1.5 h-4 bg-amber-500 rounded-full shrink-0 inline-block"></span><span>${formatInline(trimmed.slice(4))}</span></h3>`);
      continue;
    }

    if (trimmed.startsWith('## ')) {
      closeLists();
      out.push(`<h2 class="text-base sm:text-lg font-black text-slate-900 mt-5 mb-2.5 pb-1.5 border-b border-slate-200">${formatInline(trimmed.slice(3))}</h2>`);
      continue;
    }

    if (trimmed.startsWith('# ')) {
      closeLists();
      out.push(`<h1 class="text-lg sm:text-xl font-black text-[#172B4D] mt-2 mb-3">${formatInline(trimmed.slice(2))}</h1>`);
      continue;
    }

    if (trimmed.startsWith('&gt; ')) {
      closeLists();
      out.push(`<div class="my-3 px-4 py-3 rounded-xl bg-amber-50/80 border-l-4 border-amber-400 text-xs sm:text-sm text-amber-950 leading-relaxed">${formatInline(trimmed.slice(5))}</div>`);
      continue;
    }

    // Highlighted definition line
    if (/^(?:\*\*)?Definition:/i.test(trimmed)) {
      closeLists();
      out.push(`<div class="my-3 px-4 py-3 rounded-xl bg-blue-50/80 border-l-4 border-[#29456D] text-sm sm:text-[15px] text-slate-800 leading-relaxed">${formatInline(trimmed)}</div>`);
      continue;
    }

    // Bullet item
    if (/^(\*|-|•)\s+/.test(trimmed)) {
      if (inOl) { out.push('</ol>'); inOl = false; }
      if (!inUl) {
        out.push('<ul class="list-disc pl-5 space-y-2 my-2.5 text-sm sm:text-[15px] text-slate-700 leading-relaxed">');
        inUl = true;
      }
      out.push(`<li class="leading-relaxed">${formatInline(trimmed.replace(/^(\*|-|•)\s+/, ''))}</li>`);
      continue;
    }

    // Numbered item
    if (/^\d+\.\s+/.test(trimmed)) {
      if (inUl) { out.push('</ul>'); inUl = false; }
      if (!inOl) {
        out.push('<ol class="list-decimal pl-5 space-y-2 my-2.5 text-sm sm:text-[15px] text-slate-700 leading-relaxed">');
        inOl = true;
      }
      out.push(`<li class="leading-relaxed">${formatInline(trimmed.replace(/^\d+\.\s+/, ''))}</li>`);
      continue;
    }

    closeLists();
    out.push(`<p class="my-2.5 text-sm sm:text-[15px] text-slate-700 leading-7">${formatInline(trimmed)}</p>`);
  }

  closeLists();
  flushTable();

  let html = out.join('\n');
  codeBlocks.forEach((blk, idx) => {
    html = html.replace(`@@CODEBLOCK_${idx}@@`, blk);
  });
  return html;
}

/**
 * Split generated markdown into collapsible section cards along `## ` headings
 */
function splitSummaryIntoSections(md = '') {
  if (!md || !md.trim()) return { intro: '', sections: [] };
  const lines = String(md).split(/\r?\n/);
  const introLines = [];
  const sections = [];
  let current = null;

  for (const line of lines) {
    if (line.trim().startsWith('## ')) {
      if (current) sections.push(current);
      current = {
        id: `sec_${sections.length}`,
        title: line.trim().slice(3).trim(),
        contentLines: []
      };
    } else if (current) {
      current.contentLines.push(line);
    } else {
      introLines.push(line);
    }
  }
  if (current) sections.push(current);

  return {
    intro: introLines.join('\n').trim(),
    sections: sections.map(s => ({
      ...s,
      content: s.contentLines.join('\n').trim()
    }))
  };
}

export default function SummaryPage() {
  const [standard, setStandard] = useState('12th');
  const [board, setBoard] = useState('CBSE');
  const [subject, setSubject] = useState('Physics');
  const [topic, setTopic] = useState('');
  const [style, setStyle] = useState('Easy Explanation');
  const [teacherInstructions, setTeacherInstructions] = useState('');

  // Quick-pick curriculum chapters for selected Class + Board + Subject
  const [suggestedChapters, setSuggestedChapters] = useState([]);

  // Quick PDF Upload & Pasted Paragraph State
  const [uploadingPdf, setUploadingPdf] = useState(false);
  const [uploadedPdf, setUploadedPdf] = useState(null); // { docId, title, totalPages, readablePages, unreadablePages, warning }
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pastedText, setPastedText] = useState('');
  const pdfInputRef = useRef(null);

  // Shared Library State
  const [availableResources, setAvailableResources] = useState([]);
  const [selectedResourceIds, setSelectedResourceIds] = useState([]);
  const [loadingResources, setLoadingResources] = useState(false);
  const [showKnowledgeModal, setShowKnowledgeModal] = useState(false);

  // Generation & Output State
  const [loading, setLoading] = useState(false);
  const [loadingStage, setLoadingStage] = useState('');
  const [errorInfo, setErrorInfo] = useState(null);
  const [summary, setSummary] = useState('');
  const [summaryTitle, setSummaryTitle] = useState('');
  const [summaryMeta, setSummaryMeta] = useState(null);
  const [sourcesUsed, setSourcesUsed] = useState([]);
  const [currentSummaryId, setCurrentSummaryId] = useState(null);
  const [sessionId, setSessionId] = useState(null);
  const [viewMode, setViewMode] = useState('rendered'); // 'rendered' | 'edit' | 'split'
  const [collapsedSections, setCollapsedSections] = useState({});
  const generateLockRef = useRef(false);

  // Interactive ChatGPT-Like Follow-Up Tutor State
  const [followUpMessages, setFollowUpMessages] = useState([]);
  const [followUpInput, setFollowUpInput] = useState('');
  const [followUpLoading, setFollowUpLoading] = useState(false);

  // History Drawer State
  const [showHistory, setShowHistory] = useState(false);
  const [historyItems, setHistoryItems] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const standards = [
    '6th', '7th', '8th', '9th', '10th',
    '11th', '11th Science', '12th', '12th Science',
    'PUC 1st Year', 'PUC 2nd Year'
  ];

  const boards = [
    'CBSE',
    'Karnataka State Board',
    'NEET',
    'JEE',
    'ICSE',
    'State Board'
  ];

  const subjects = [
    'Physics', 'Chemistry', 'Biology', 'Mathematics', 'Science',
    'Social Science', 'History', 'Geography', 'Civics', 'Economics',
    'English', 'Hindi', 'Kannada', 'Computer Science'
  ];

  // Fetch suggested chapters matching selected Class + Board + Subject
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await api.get(
          `/lessons?standard=${encodeURIComponent(standard)}&subject=${encodeURIComponent(subject)}&board=${encodeURIComponent(board)}`
        );
        if (!cancelled && Array.isArray(res.data?.lessons)) {
          setSuggestedChapters(res.data.lessons);
        }
      } catch (_) {
        if (!cancelled) setSuggestedChapters([]);
      }
    })();
    return () => { cancelled = true; };
  }, [standard, board, subject]);

  // Fetch documents from shared library matching standard and subject
  const fetchSharedResources = async () => {
    setLoadingResources(true);
    try {
      const res = await api.get(`/study-materials?standard=${encodeURIComponent(standard)}&subject=${encodeURIComponent(subject)}`);
      if (res.data?.status && Array.isArray(res.data?.data)) {
        setAvailableResources(res.data.data);
        const readyIds = res.data.data.filter(r => r.status === 'ready').map(r => r.id);
        setSelectedResourceIds(readyIds);
      } else {
        setAvailableResources([]);
        setSelectedResourceIds([]);
      }
    } catch (err) {
      setAvailableResources([]);
    } finally {
      setLoadingResources(false);
    }
  };

  useEffect(() => {
    fetchSharedResources();
  }, [standard, subject]);

  // Fetch summary history
  const fetchHistory = async () => {
    setLoadingHistory(true);
    try {
      const res = await api.get('/summary/history');
      if (res.data?.status && Array.isArray(res.data?.data)) {
        setHistoryItems(res.data.data);
      }
    } catch (err) {
      console.warn('Could not fetch history:', err.message);
    } finally {
      setLoadingHistory(false);
    }
  };

  // Quick PDF Upload inside Summary Generator
  const handleQuickPdfSelect = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPdf(true);
    const toastId = toast.loading(`Reading "${file.name}"...`);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('title', file.name.replace(/\.(pdf|txt)$/i, ''));
      const res = await api.post('/summary/upload-pdf', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 60000
      });
      if (res.data?.status && res.data?.data) {
        setUploadedPdf(res.data.data);
        if (!topic.trim()) {
          setTopic(res.data.data.title);
        }
        toast.success(
          `Extracted ${res.data.data.readablePages}/${res.data.data.totalPages} pages from "${res.data.data.title}"!`,
          { id: toastId }
        );
      } else {
        throw new Error(res.data?.message || 'Could not extract PDF text');
      }
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Failed to read PDF';
      toast.error(msg, { id: toastId });
    } finally {
      setUploadingPdf(false);
      if (pdfInputRef.current) pdfInputRef.current.value = '';
    }
  };

  const handleGenerate = async (e) => {
    if (e) e.preventDefault();
    if (generateLockRef.current || loading) return;

    if (!topic.trim() && !uploadedPdf?.docId && !pastedText.trim() && selectedResourceIds.length === 0) {
      toast.error('Please enter a topic name, upload a PDF, or paste a paragraph.');
      return;
    }

    generateLockRef.current = true;
    setLoading(true);
    setErrorInfo(null);
    setSummary('');
    setSummaryMeta(null);
    setCurrentSummaryId(null);
    setSourcesUsed([]);
    setSessionId(null);
    setFollowUpMessages([]);
    setCollapsedSections({});
    setLoadingStage(
      uploadedPdf
        ? `Reading all ${uploadedPdf.readablePages} pages of "${uploadedPdf.title}" and preparing simple-English lesson...`
        : `Analyzing ${standard} ${board} ${subject} concepts and preparing ${style}...`
    );

    const timers = [
      setTimeout(() => {
        setLoadingStage('Writing step-by-step explanations, examples, formulas & difficult words in simple English...');
      }, 2200),
      setTimeout(() => {
        setLoadingStage('Still organizing full chapter sections with free Gemini AI — please wait...');
      }, 10000)
    ];

    try {
      const response = await api.post('/summary/generate', {
        standard,
        board,
        subject,
        topic: topic.trim(),
        style,
        mode: style,
        teacherInstructions: teacherInstructions.trim(),
        selectedResourceIds: uploadedPdf ? [] : selectedResourceIds,
        uploadedDocId: uploadedPdf?.docId || null,
        pastedText: pastedText.trim()
      }, { timeout: 180000 });

      if (response.data && response.data.summary) {
        setSummary(response.data.summary);
        setSummaryTitle(response.data.title || `${topic.trim() || uploadedPdf?.title} – ${style}`);
        setSourcesUsed(response.data.sourcesUsed || []);
        setSessionId(response.data.sessionId || null);
        setSummaryMeta({
          provider: response.data.provider,
          model: response.data.model,
          fallbackUsed: response.data.fallbackUsed,
          cached: response.data.cached,
          mode: response.data.mode || style,
          sectionsProcessed: response.data.sectionsProcessed || 1,
          pagesRead: response.data.pagesRead || 0,
          sourceCoveragePercent: response.data.sourceCoveragePercent,
          extractionWarnings: response.data.extractionWarnings || [],
          metrics: response.data.metrics || null,
          timings: response.data.timings || null
        });
        toast.success('Easy-to-understand lesson summary ready!');
      } else {
        throw new Error(response.data?.message || 'Failed to generate summary.');
      }
    } catch (err) {
      const resp = err.response?.data || {};
      const status = err.response?.status;
      const msg = resp.message || (
        status === 429
          ? 'Free Gemini AI rate limit reached temporarily. Please wait 30–60 seconds and click Retry.'
          : status === 503
            ? 'Free Gemini AI is experiencing high demand. Your topic and PDF are preserved — click Retry shortly.'
            : err.message || 'Error generating summary.'
      );
      setErrorInfo({
        message: msg,
        retryable: resp.retryable !== false,
        technicalDetails: resp.technicalDetails || null
      });
      toast.error(msg);
    } finally {
      timers.forEach(clearTimeout);
      generateLockRef.current = false;
      setLoading(false);
      setLoadingStage('');
    }
  };

  // Interactive ChatGPT-Like Follow-Up Tutor Handler
  const handleFollowUp = async ({ action = null, customQuestion = '' }) => {
    if (followUpLoading || !summary) return;
    const questionText = action
      ? FOLLOW_UP_ACTIONS.find(a => a.id === action)?.label || action
      : customQuestion.trim();
    if (!questionText) return;

    setFollowUpLoading(true);
    if (!action) setFollowUpInput('');

    setFollowUpMessages(prev => [
      ...prev,
      { role: 'student', text: questionText, id: `u_${Date.now()}` }
    ]);

    try {
      const res = await api.post('/summary/followup', {
        sessionId,
        action,
        question: questionText,
        fallbackContext: {
          standard,
          board,
          subject,
          topic: topic.trim() || uploadedPdf?.title || 'Current Lesson',
          mode: style,
          summary,
          sourceText: pastedText.trim(),
          sourcesUsed
        }
      }, { timeout: 90000 });

      if (res.data?.status && res.data?.answer) {
        if (res.data.sessionId) setSessionId(res.data.sessionId);
        setFollowUpMessages(prev => [
          ...prev,
          {
            role: 'teacher',
            text: res.data.answer,
            model: res.data.model,
            id: `a_${Date.now()}`
          }
        ]);
      } else {
        throw new Error(res.data?.message || 'Could not get follow-up explanation');
      }
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Follow-up request failed. Please retry.';
      setFollowUpMessages(prev => [
        ...prev,
        { role: 'error', text: msg, id: `e_${Date.now()}` }
      ]);
      toast.error(msg);
    } finally {
      setFollowUpLoading(false);
    }
  };

  // Save current summary to DB history
  const handleSaveSummary = async () => {
    if (!summary) return;
    const toastId = toast.loading('Saving summary to history...');
    try {
      const payload = {
        standard,
        board,
        subject,
        topic: topic.trim() || uploadedPdf?.title || 'Untitled Topic',
        style,
        title: summaryTitle || `${topic} – ${style}`,
        summary,
        teacherInstructions,
        sourcesUsed
      };
      const res = await api.post('/summary', payload);
      if (res.data?.status && res.data?.data?.id) {
        setCurrentSummaryId(res.data.data.id);
        toast.success('Summary saved to your library history!', { id: toastId });
      } else {
        toast.success('Summary saved!', { id: toastId });
      }
    } catch (err) {
      toast.error('Failed to save summary: ' + (err.response?.data?.message || err.message), { id: toastId });
    }
  };

  const handleLoadFromHistory = (item) => {
    setTopic(item.topic || '');
    setStandard(item.standard || '10th');
    setBoard(item.board || 'CBSE');
    setSubject(item.subject || 'Science');
    setStyle(item.style || 'Easy Explanation');
    setTeacherInstructions(item.teacherInstructions || '');
    setSummary(item.summary || '');
    setSummaryTitle(item.title || item.topic || '');
    setSourcesUsed(item.sourcesUsed || []);
    setCurrentSummaryId(item.id);
    setSessionId(null);
    setFollowUpMessages([]);
    setCollapsedSections({});
    setShowHistory(false);
    toast.success(`Loaded notes: ${item.topic}`);
  };

  const handleDeleteFromHistory = async (e, id) => {
    e.stopPropagation();
    if (!(await confirmModal({ title: 'Delete Lesson Summary', message: 'Are you sure you want to delete this saved lesson summary?', type: 'danger', confirmText: 'Delete Summary' }))) return;
    try {
      await api.delete(`/summary/${id}`);
      setHistoryItems(prev => prev.filter(h => h.id !== id));
      if (currentSummaryId === id) setCurrentSummaryId(null);
      toast.success('Saved summary deleted');
    } catch (err) {
      toast.error('Failed to delete summary');
    }
  };

  const handleCopy = () => {
    if (!summary) return;
    navigator.clipboard.writeText(summary);
    toast.success('Study notes copied to clipboard!');
  };

  const handleDownloadNotes = () => {
    if (!summary) return;
    const safeName = (topic.trim() || uploadedPdf?.title || 'study-notes').replace(/[^a-zA-Z0-9_-]+/g, '_');
    const header = `${summaryTitle || topic}\nClass: ${standard} | Board: ${board} | Subject: ${subject} | Mode: ${style}\n${'='.repeat(60)}\n\n`;
    const blob = new Blob([header + summary], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeName}_${style.replace(/\s+/g, '_')}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success('Notes downloaded!');
  };

  const handlePrint = () => {
    const htmlBody = renderTeachingMarkdown(summary);
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      toast.error('Pop-up blocked. Please allow pop-ups for printing.');
      return;
    }
    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>${topic || 'Study Notes'} - Study Summary</title>
          <link href="https://cdn.jsdelivr.net/npm/tailwindcss@2.2.19/dist/tailwind.min.css" rel="stylesheet">
          <style>
            @media print { @page { margin: 14mm 18mm; size: A4; } body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
            body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #0f172a; padding: 16px; }
          </style>
        </head>
        <body>
          <div style="border-bottom: 2px solid #1e3a8a; padding-bottom: 10px; margin-bottom: 16px;">
            <div style="font-size:10px; font-weight:800; letter-spacing:0.1em; color:#1e3a8a; text-transform:uppercase;">QELVORA AI TEACHING STUDIO</div>
            <div style="font-size:20px; font-weight:900; color:#0f172a; margin-top:2px;">${summaryTitle || topic}</div>
            <div style="font-size:12px; color:#475569; margin-top:6px;">
              <strong>Board:</strong> ${board} &bull; <strong>Class:</strong> ${standard} &bull; <strong>Subject:</strong> ${subject} &bull; <strong>Mode:</strong> ${style}
            </div>
          </div>
          <div>${htmlBody}</div>
          <script>window.onload = function() { window.print(); setTimeout(function() { window.close(); }, 500); };</script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  const parsedSummary = useMemo(() => splitSummaryIntoSections(summary), [summary]);

  const toggleAllSections = (collapse) => {
    const next = {};
    parsedSummary.sections.forEach(s => { next[s.id] = collapse; });
    setCollapsedSections(next);
  };

  return (
    <div className="min-h-screen lg:h-screen flex flex-col lg:flex-row bg-[#F5F8FC] text-[#253858] font-sans lg:overflow-hidden">
      <Sidebar />
      <div className="flex-1 min-w-0 min-h-0 lg:h-screen lg:overflow-y-auto overflow-x-hidden bg-[#F5F8FC] p-4 sm:p-6 lg:p-8 pb-28 lg:pb-12">
        <div className="max-w-7xl mx-auto space-y-5">

          {/* Clean High-Contrast Educational Header Banner */}
          <div className="bg-white text-slate-900 rounded-2xl p-5 md:p-6 shadow-xs border border-slate-200">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-50 border border-blue-200 text-[#172B4D] text-[11px] font-extrabold uppercase tracking-wider">
                  <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                  <span>Qelvora AI Personal Tutor &bull; Simple English Learning</span>
                </div>
                <h1 className="text-xl lg:text-2xl font-black tracking-tight text-slate-900">
                  AI Lesson Teacher & Chapter Summary Studio
                </h1>
                <p className="text-slate-600 text-xs sm:text-sm max-w-2xl leading-relaxed">
                  Understand any chapter step by step in <strong className="text-slate-900 font-bold">simple everyday English</strong> with real-life examples, formula breakdowns, difficult words, and interactive follow-up Q&A — powered by free-tier Google Gemini AI.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowKnowledgeModal(true)}
                  className="px-4 py-2.5 bg-[#29456D] hover:bg-[#172B4D] text-white rounded-xl text-xs font-bold shadow-xs active:scale-95 transition-all flex items-center gap-2 cursor-pointer"
                >
                  <FolderOpen className="w-4 h-4 text-amber-300" />
                  <span>Study Material Library</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    fetchHistory();
                    setShowHistory(true);
                  }}
                  className="px-3.5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 rounded-xl text-xs font-bold active:scale-95 transition-all flex items-center gap-2 cursor-pointer"
                >
                  <History className="w-4 h-4 text-[#29456D]" />
                  <span>Saved Notes</span>
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">

            {/* LEFT COLUMN: Lesson Configuration */}
            <div className="lg:col-span-5 xl:col-span-4 space-y-4">
              <div className="bg-white border border-slate-200 shadow-xs rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <h2 className="text-xs font-black uppercase tracking-wider text-slate-600 flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-[#29456D]" />
                    <span>Lesson Setup</span>
                  </h2>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                    Free Gemini AI
                  </span>
                </div>

                <form onSubmit={handleGenerate} className="space-y-4">
                  {/* Board & Class */}
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wide mb-1">
                        Board
                      </label>
                      <select
                        value={board}
                        onChange={(e) => setBoard(e.target.value)}
                        className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm text-slate-900 font-semibold focus:outline-none focus:border-[#29456D]"
                      >
                        {boards.map((b) => <option key={b} value={b}>{b}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wide mb-1">
                        Class / Grade
                      </label>
                      <select
                        value={standard}
                        onChange={(e) => setStandard(e.target.value)}
                        className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm text-slate-900 font-semibold focus:outline-none focus:border-[#29456D]"
                      >
                        {standards.map((std) => <option key={std} value={std}>Class {std}</option>)}
                      </select>
                    </div>
                  </div>

                  {/* Subject */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wide mb-1">
                      Subject
                    </label>
                    <select
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm text-slate-900 font-semibold focus:outline-none focus:border-[#29456D]"
                    >
                      {subjects.map((sub) => <option key={sub} value={sub}>{sub}</option>)}
                    </select>
                  </div>

                  {/* Topic Input + Quick Chapter Picker */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wide mb-1">
                      Topic or Chapter Title
                    </label>
                    <input
                      type="text"
                      value={topic}
                      onChange={(e) => setTopic(e.target.value)}
                      placeholder="e.g. Photosynthesis, Ohm's Law, Quadratic Equations"
                      className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm text-slate-900 placeholder-slate-400 font-semibold focus:outline-none focus:border-[#29456D]"
                    />
                    {suggestedChapters.length > 0 && (
                      <div className="mt-2">
                        <span className="text-[10px] font-bold text-slate-500 block mb-1">
                          Quick-pick {standard} {subject} chapter:
                        </span>
                        <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto pr-1">
                          {suggestedChapters.slice(0, 8).map((ch, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => setTopic(ch)}
                              className={`text-[10px] px-2 py-0.5 rounded-full border transition-colors cursor-pointer ${
                                topic === ch
                                  ? 'bg-[#29456D] text-white border-[#29456D] font-bold'
                                  : 'bg-slate-100 hover:bg-blue-50 text-slate-700 border-slate-200'
                              }`}
                            >
                              {ch.length > 28 ? `${ch.slice(0, 28)}…` : ch}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 6 Summary Modes (Easy Explanation Default) */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wide mb-2">
                      Learning Mode
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {SUMMARY_MODES.map((m) => {
                        const isSelected = style === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => setStyle(m.id)}
                            className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                              isSelected
                                ? 'bg-[#29456D] text-white border-[#29456D] shadow-xs'
                                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-white hover:border-slate-300'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="font-extrabold text-xs leading-tight">{m.title}</span>
                              {m.badge && (
                                <span className={`text-[9px] px-1.5 py-0.2 rounded-full font-bold ${
                                  isSelected ? 'bg-amber-400 text-slate-900' : 'bg-emerald-100 text-emerald-800'
                                }`}>
                                  {m.badge}
                                </span>
                              )}
                            </div>
                            <div className={`text-[10px] mt-1 leading-snug ${isSelected ? 'text-blue-100' : 'text-slate-500'}`}>
                              {m.description}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Smart PDF Upload + Paste Textbook Paragraph */}
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                        <FileText className="w-3.5 h-3.5 text-[#29456D]" />
                        <span>Upload Chapter PDF or Paste Text</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowPasteBox(prev => !prev)}
                        className="text-[11px] font-bold text-[#29456D] hover:underline cursor-pointer"
                      >
                        {showPasteBox ? 'Hide Paste Box' : '+ Paste Paragraph'}
                      </button>
                    </div>

                    <input
                      ref={pdfInputRef}
                      type="file"
                      accept=".pdf,.txt,application/pdf,text/plain"
                      onChange={handleQuickPdfSelect}
                      className="hidden"
                    />

                    {uploadedPdf ? (
                      <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-emerald-900 truncate">
                            📄 {uploadedPdf.title}
                          </span>
                          <button
                            type="button"
                            onClick={() => setUploadedPdf(null)}
                            className="text-emerald-700 hover:text-red-600 cursor-pointer"
                            title="Remove uploaded PDF"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <p className="text-[10px] text-emerald-800">
                          Read {uploadedPdf.readablePages}/{uploadedPdf.totalPages} pages — entire document will be explained section by section.
                        </p>
                        {uploadedPdf.warning && (
                          <p className="text-[10px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1">
                            ⚠️ {uploadedPdf.warning}
                          </p>
                        )}
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={uploadingPdf}
                        onClick={() => pdfInputRef.current?.click()}
                        className="w-full py-2 px-3 bg-white hover:bg-blue-50/50 border border-dashed border-slate-300 hover:border-[#29456D] rounded-xl text-xs font-bold text-slate-700 flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50"
                      >
                        {uploadingPdf ? <Spinner size="sm" /> : <Upload className="w-3.5 h-3.5 text-[#29456D]" />}
                        <span>{uploadingPdf ? 'Extracting PDF pages...' : 'Upload Chapter PDF or TXT (reads all pages)'}</span>
                      </button>
                    )}

                    {showPasteBox && (
                      <textarea
                        rows={4}
                        value={pastedText}
                        onChange={(e) => setPastedText(e.target.value)}
                        placeholder="Paste any confusing textbook paragraph, notes, or problem here — the AI will explain every sentence in simple English..."
                        className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-[#29456D] leading-relaxed"
                      />
                    )}

                    {/* Shared Library Documents (if any exist for this class/subject) */}
                    {availableResources.length > 0 && !uploadedPdf && (
                      <div className="pt-2 border-t border-slate-200 space-y-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-bold text-slate-700">Shared Library ({availableResources.length})</span>
                          <button
                            type="button"
                            onClick={() => setShowKnowledgeModal(true)}
                            className="font-bold text-[#29456D] hover:underline flex items-center gap-0.5 cursor-pointer"
                          >
                            Manage <ExternalLink className="w-2.5 h-2.5" />
                          </button>
                        </div>
                        <div className="max-h-28 overflow-y-auto space-y-1">
                          {availableResources.map((res) => {
                            const isChecked = selectedResourceIds.includes(res.id);
                            return (
                              <label key={res.id} className="flex items-center gap-2 p-1.5 rounded-lg bg-white border border-slate-200 text-[11px] cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={(e) => {
                                    setSelectedResourceIds(prev =>
                                      e.target.checked ? [...prev, res.id] : prev.filter(id => id !== res.id)
                                    );
                                  }}
                                  className="rounded text-[#29456D]"
                                />
                                <span className="truncate font-semibold text-slate-800 flex-1">{res.title}</span>
                                {res.status === 'ready' && <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />}
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Special Focus Instructions */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wide mb-1">
                      Special Focus (Optional)
                    </label>
                    <textarea
                      rows={2}
                      value={teacherInstructions}
                      onChange={(e) => setTeacherInstructions(e.target.value)}
                      placeholder="e.g. Focus on Ohm's law numericals, or explain in very simple words..."
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-[#29456D]"
                    />
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {PROMPT_SUGGESTIONS.map((s, idx) => {
                        const active = teacherInstructions.toLowerCase().includes(s.toLowerCase());
                        return (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => {
                              setTeacherInstructions(prev => {
                                const cur = prev.trim();
                                if (cur.toLowerCase().includes(s.toLowerCase())) {
                                  return cur.replace(new RegExp(`(\\.\\s*)?${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\.\\s*)?`, 'i'), ' ').trim().replace(/^\.\s*|\.\s*$/g, '');
                                }
                                return cur ? `${cur}. ${s}` : s;
                              });
                            }}
                            className={`text-[10px] px-2 py-0.5 rounded-full border transition-colors cursor-pointer ${
                              active
                                ? 'bg-[#29456D] text-white border-[#29456D] font-bold'
                                : 'bg-slate-100 hover:bg-blue-50 text-slate-600 border-slate-200'
                            }`}
                          >
                            {active ? '✓ ' : '+ '}{s.slice(0, 34)}{s.length > 34 ? '…' : ''}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Generate CTA */}
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3 bg-[#29456D] hover:bg-[#172B4D] text-white rounded-xl text-xs sm:text-sm font-black shadow-md active:scale-[0.98] transition-all disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {loading ? (
                      <>
                        <Spinner size="sm" />
                        <span>Teaching Lesson with Gemini AI...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4 text-amber-300" />
                        <span>Explain & Generate Notes</span>
                      </>
                    )}
                  </button>
                </form>
              </div>
            </div>

            {/* RIGHT COLUMN: Student-Friendly Reader + Interactive Follow-Up Tutor */}
            <div className="lg:col-span-7 xl:col-span-8 space-y-5">
              <div className="bg-white border border-slate-200 shadow-xs rounded-2xl p-5 sm:p-6 flex flex-col min-h-[580px]">

                {/* Top Toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 mb-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-black uppercase tracking-wider text-slate-500">
                        Student Learning Guide
                      </span>
                      {summaryMeta?.model && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
                          Google Gemini &bull; {summaryMeta.model}{summaryMeta.fallbackUsed ? ' (Fallback)' : ''}
                        </span>
                      )}
                      {summaryMeta?.metrics?.readabilityLevel && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-800 border border-blue-200">
                          {summaryMeta.metrics.readabilityLevel} ({summaryMeta.metrics.wordCount} words)
                        </span>
                      )}
                      {summaryMeta?.timings?.totalMs && (
                        <span className="text-[10px] font-mono text-slate-400">
                          {(summaryMeta.timings.totalMs / 1000).toFixed(1)}s
                        </span>
                      )}
                    </div>
                    {summaryTitle && (
                      <h2 className="text-base sm:text-lg font-black text-slate-900 mt-1 truncate">
                        {summaryTitle}
                      </h2>
                    )}
                  </div>

                  {summary && (
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {/* View Mode Toggle */}
                      <div className="flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200">
                        <button type="button" onClick={() => setViewMode('rendered')} title="Easy Reader View"
                          className={`p-1.5 rounded-lg cursor-pointer ${viewMode === 'rendered' ? 'bg-white shadow-xs text-slate-900' : 'text-slate-500'}`}>
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button type="button" onClick={() => setViewMode('edit')} title="Edit Notes"
                          className={`p-1.5 rounded-lg cursor-pointer ${viewMode === 'edit' ? 'bg-white shadow-xs text-slate-900' : 'text-slate-500'}`}>
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button type="button" onClick={() => setViewMode('split')} title="Split View"
                          className={`p-1.5 rounded-lg cursor-pointer ${viewMode === 'split' ? 'bg-white shadow-xs text-slate-900' : 'text-slate-500'}`}>
                          <Columns className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <button type="button" onClick={handleCopy}
                        className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer">
                        <Copy className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Copy</span>
                      </button>

                      <button type="button" onClick={handleDownloadNotes}
                        className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer">
                        <Download className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Download</span>
                      </button>

                      <button type="button" onClick={handleSaveSummary}
                        className="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer">
                        <BookmarkPlus className="w-3.5 h-3.5 text-emerald-600" />
                        <span>{currentSummaryId ? 'Saved' : 'Save'}</span>
                      </button>

                      <button type="button" onClick={handlePrint}
                        className="px-2.5 py-1.5 bg-[#29456D] hover:bg-[#172B4D] text-white rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer">
                        <Printer className="w-3.5 h-3.5" />
                        <span>Print / PDF</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Source & Extraction Warnings Bar */}
                {sourcesUsed.length > 0 && (
                  <div className="mb-3 p-2.5 rounded-xl bg-blue-50/70 border border-blue-200 flex items-center gap-2 text-xs text-blue-900 flex-wrap">
                    <span className="font-black text-[10px] uppercase tracking-wider text-blue-800">Source Material:</span>
                    {sourcesUsed.map((src, i) => (
                      <span key={i} className="px-2 py-0.5 rounded-lg bg-white border border-blue-200 text-[11px] font-semibold text-slate-800">
                        📖 {src.title || src}
                      </span>
                    ))}
                    {summaryMeta?.sectionsProcessed > 1 && (
                      <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                        Full chapter covered ({summaryMeta.sectionsProcessed} sections &bull; {summaryMeta.pagesRead} pages)
                      </span>
                    )}
                  </div>
                )}

                {summaryMeta?.extractionWarnings?.length > 0 && (
                  <div className="mb-3 p-3 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-900 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div>{summaryMeta.extractionWarnings.join(' ')}</div>
                  </div>
                )}

                {/* Main Content Area */}
                <div className="flex-1 flex flex-col">
                  {loading ? (
                    <div className="text-center py-20 my-auto space-y-3">
                      <Spinner size="lg" className="mx-auto text-[#29456D]" />
                      <p className="text-slate-800 font-extrabold text-sm">
                        Your AI Teacher is Preparing the Lesson
                      </p>
                      <p className="text-indigo-700 font-semibold text-xs max-w-md mx-auto animate-pulse">
                        {loadingStage || `Writing ${style} in simple everyday English...`}
                      </p>
                    </div>
                  ) : errorInfo ? (
                    <div className="text-center py-16 my-auto space-y-3 max-w-md mx-auto">
                      <div className="w-12 h-12 rounded-full bg-red-50 text-red-600 flex items-center justify-center mx-auto">
                        <AlertCircle className="w-6 h-6" />
                      </div>
                      <h3 className="text-base font-black text-slate-900">Could Not Generate Summary</h3>
                      <p className="text-xs text-slate-600 leading-relaxed">{errorInfo.message}</p>
                      {errorInfo.technicalDetails && (
                        <p className="text-[10px] font-mono text-slate-400 bg-slate-50 border border-slate-200 rounded-lg p-2 break-words">
                          {errorInfo.technicalDetails}
                        </p>
                      )}
                      {errorInfo.retryable && (
                        <button
                          type="button"
                          onClick={handleGenerate}
                          className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#29456D] hover:bg-[#172B4D] text-white rounded-xl text-xs font-bold cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Retry Generation</span>
                        </button>
                      )}
                    </div>
                  ) : summary ? (
                    <div className="flex-1 flex flex-col">
                      {viewMode === 'rendered' && (
                        <div id="summary-content-box" className="space-y-3">
                          {parsedSummary.sections.length >= 2 ? (
                            <>
                              {parsedSummary.intro && (
                                <div
                                  className="px-2 pb-1"
                                  dangerouslySetInnerHTML={{ __html: renderTeachingMarkdown(parsedSummary.intro) }}
                                />
                              )}
                              <div className="flex items-center justify-end gap-2 text-[11px] font-bold text-slate-500">
                                <button type="button" onClick={() => toggleAllSections(false)} className="hover:text-[#29456D] cursor-pointer">
                                  Expand All
                                </button>
                                <span>&bull;</span>
                                <button type="button" onClick={() => toggleAllSections(true)} className="hover:text-[#29456D] cursor-pointer">
                                  Collapse All
                                </button>
                              </div>
                              {parsedSummary.sections.map((sec) => {
                                const isCollapsed = Boolean(collapsedSections[sec.id]);
                                const isExample = /example/i.test(sec.title);
                                const isWords = /difficult\s*word|glossary/i.test(sec.title);
                                const isRevision = /quick\s*revision|recap/i.test(sec.title);
                                const cardTint = isExample
                                  ? 'border-emerald-200 bg-emerald-50/30'
                                  : isRevision
                                    ? 'border-amber-200 bg-amber-50/40'
                                    : isWords
                                      ? 'border-indigo-200 bg-indigo-50/30'
                                      : 'border-slate-200 bg-white';
                                return (
                                  <div key={sec.id} className={`rounded-2xl border ${cardTint} overflow-hidden transition-all`}>
                                    <button
                                      type="button"
                                      onClick={() => setCollapsedSections(prev => ({ ...prev, [sec.id]: !prev[sec.id] }))}
                                      className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left hover:bg-slate-50/60 cursor-pointer"
                                    >
                                      <span className="font-black text-sm sm:text-[15px] text-slate-900 flex items-center gap-2">
                                        {isExample && <Lightbulb className="w-4 h-4 text-emerald-600 shrink-0" />}
                                        {isWords && <HelpCircle className="w-4 h-4 text-indigo-600 shrink-0" />}
                                        <span>{sec.title}</span>
                                      </span>
                                      {isCollapsed
                                        ? <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                                        : <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />}
                                    </button>
                                    {!isCollapsed && (
                                      <div
                                        className="px-4 sm:px-5 pb-4 pt-1 border-t border-slate-100"
                                        dangerouslySetInnerHTML={{ __html: renderTeachingMarkdown(sec.content) }}
                                      />
                                    )}
                                  </div>
                                );
                              })}
                            </>
                          ) : (
                            <div
                              className="p-2"
                              dangerouslySetInnerHTML={{ __html: renderTeachingMarkdown(summary) }}
                            />
                          )}
                        </div>
                      )}

                      {viewMode === 'edit' && (
                        <textarea
                          value={summary}
                          onChange={(e) => setSummary(e.target.value)}
                          className="flex-1 w-full min-h-[480px] p-4 bg-slate-50 border border-slate-200 rounded-2xl font-mono text-xs text-slate-900 leading-relaxed focus:outline-none focus:border-[#29456D]"
                        />
                      )}

                      {viewMode === 'split' && (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 flex-1">
                          <textarea
                            value={summary}
                            onChange={(e) => setSummary(e.target.value)}
                            className="w-full min-h-[460px] p-3 bg-slate-50 border border-slate-200 rounded-2xl font-mono text-xs text-slate-900 leading-relaxed focus:outline-none focus:border-[#29456D]"
                          />
                          <div
                            id="summary-content-box"
                            className="overflow-y-auto max-h-[460px] p-3 border border-slate-200 rounded-2xl bg-white"
                            dangerouslySetInnerHTML={{ __html: renderTeachingMarkdown(summary) }}
                          />
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="text-center py-20 my-auto text-slate-400">
                      <div className="w-16 h-16 rounded-2xl bg-blue-50 text-[#29456D] flex items-center justify-center mx-auto mb-4 border border-blue-100">
                        <BookOpen className="w-8 h-8" />
                      </div>
                      <p className="text-base font-black text-slate-800">
                        Ready to Teach in Simple English
                      </p>
                      <p className="text-xs text-slate-500 mt-1.5 max-w-md mx-auto leading-relaxed">
                        Choose your Class, Board, Subject, and Topic — or upload a chapter PDF / paste a confusing paragraph on the left. Your AI tutor will explain everything step by step with real-life examples.
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* CHATGPT-LIKE INTERACTIVE FOLLOW-UP LEARNING PANEL (Phase 7) */}
              {summary && !loading && (
                <div className="bg-white border border-slate-200 shadow-xs rounded-2xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-xl bg-blue-50 text-[#29456D] flex items-center justify-center">
                        <MessageSquare className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="text-sm font-black text-slate-900">Ask Your AI Teacher (Interactive Follow-Up)</h3>
                        <p className="text-[11px] text-slate-500">
                          Your chapter context is saved automatically — ask any doubt without re-uploading!
                        </p>
                      </div>
                    </div>
                    {followUpMessages.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setFollowUpMessages([])}
                        className="text-[11px] font-bold text-slate-500 hover:text-red-600 cursor-pointer"
                      >
                        Clear Chat
                      </button>
                    )}
                  </div>

                  {/* 7 One-Click Follow-Up Learning Buttons */}
                  <div className="flex flex-wrap gap-2">
                    {FOLLOW_UP_ACTIONS.map((act) => (
                      <button
                        key={act.id}
                        type="button"
                        disabled={followUpLoading}
                        onClick={() => handleFollowUp({ action: act.id })}
                        className="px-3 py-1.5 bg-slate-50 hover:bg-blue-50 text-slate-800 hover:text-[#172B4D] border border-slate-200 hover:border-[#29456D] rounded-xl text-xs font-bold transition-all disabled:opacity-50 cursor-pointer"
                      >
                        {act.label}
                      </button>
                    ))}
                  </div>

                  {/* Interactive Q&A Thread */}
                  {followUpMessages.length > 0 && (
                    <div className="space-y-3 max-h-[460px] overflow-y-auto pr-1">
                      {followUpMessages.map((msg) => (
                        <div
                          key={msg.id}
                          className={`rounded-2xl p-3.5 text-sm ${
                            msg.role === 'student'
                              ? 'bg-[#29456D] text-white ml-8 font-semibold text-xs sm:text-sm'
                              : msg.role === 'error'
                                ? 'bg-red-50 border border-red-200 text-red-800 text-xs'
                                : 'bg-slate-50 border border-slate-200 text-slate-800 mr-4'
                          }`}
                        >
                          {msg.role === 'student' ? (
                            <div>{msg.text}</div>
                          ) : msg.role === 'error' ? (
                            <div className="flex items-center gap-2"><AlertCircle className="w-4 h-4 shrink-0" /><span>{msg.text}</span></div>
                          ) : (
                            <div>
                              <div className="flex items-center justify-between mb-1.5 text-[10px] font-extrabold text-[#29456D] uppercase tracking-wider">
                                <span>AI Teacher Explanation</span>
                                {msg.model && <span className="font-mono text-slate-400">{msg.model}</span>}
                              </div>
                              <div dangerouslySetInnerHTML={{ __html: renderTeachingMarkdown(msg.text) }} />
                            </div>
                          )}
                        </div>
                      ))}
                      {followUpLoading && (
                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 flex items-center gap-2">
                          <Spinner size="sm" />
                          <span>Your AI teacher is writing a simple explanation...</span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Custom Follow-Up Question Form */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleFollowUp({ customQuestion: followUpInput });
                    }}
                    className="flex items-center gap-2"
                  >
                    <input
                      type="text"
                      value={followUpInput}
                      onChange={(e) => setFollowUpInput(e.target.value)}
                      placeholder="Ask a doubt about any paragraph, word, formula, or numerical..."
                      disabled={followUpLoading}
                      className="flex-1 px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#29456D]"
                    />
                    <button
                      type="submit"
                      disabled={followUpLoading || !followUpInput.trim()}
                      className="px-4 py-2.5 bg-[#29456D] hover:bg-[#172B4D] disabled:opacity-50 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Ask</span>
                    </button>
                  </form>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* History Drawer Modal */}
      {showHistory && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex justify-end">
          <div className="w-full max-w-md bg-white h-full shadow-2xl flex flex-col border-l border-slate-200">
            <div className="p-5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div className="flex items-center gap-2">
                <History className="w-5 h-5 text-[#172B4D]" />
                <h3 className="font-black text-slate-900 text-sm">Saved Lesson Summaries</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowHistory(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
              {loadingHistory ? (
                <div className="py-12 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                  <Spinner size="sm" />
                  <span>Loading history...</span>
                </div>
              ) : historyItems.length === 0 ? (
                <div className="text-center py-12 text-slate-400 text-xs">
                  No saved summaries yet. Generate and click Save to keep your notes here.
                </div>
              ) : (
                historyItems.map((item) => (
                  <div
                    key={item.id}
                    onClick={() => handleLoadFromHistory(item)}
                    className="p-3.5 rounded-2xl border border-slate-200 hover:border-[#29456D] hover:bg-blue-50/40 transition-all cursor-pointer group flex items-start justify-between gap-3"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="font-bold text-slate-900 text-xs truncate group-hover:text-[#172B4D]">
                        {item.topic || item.title}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-1 flex items-center gap-2">
                        <span className="font-semibold text-slate-700">{item.standard} {item.subject}</span>
                        <span>&bull;</span>
                        <span>{item.style}</span>
                      </div>
                      <div className="text-[10px] text-slate-400 mt-1">
                        {new Date(item.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => handleDeleteFromHistory(e, item.id)}
                      className="p-1.5 text-slate-300 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                      title="Delete"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Shared Centralized Knowledge Library Modal */}
      <KnowledgeLibraryModal
        isOpen={showKnowledgeModal}
        onClose={() => setShowKnowledgeModal(false)}
        initialClass={standard}
        initialSubject={subject}
        initialBoard={board}
        onResourceChanged={fetchSharedResources}
      />
    </div>
  );
}
