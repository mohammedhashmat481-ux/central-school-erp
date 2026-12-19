import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  Clock,
  CheckCircle2,
  AlertTriangle,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Send,
  RotateCcw,
  Maximize2,
  Minimize2,
  Check,
  WifiOff,
  Lock,
  FileText,
  Download,
  ShieldCheck
} from 'lucide-react';
import {
  getAttemptSession,
  autosaveAnswer,
  logIntegritySignal,
  submitExamAttempt
} from '../../services/onlineExamService';
import { getSecureUploadUrl } from '../../services/api';

const SUBJECTIVE_TYPES = new Set(['SHORT_ANSWER', 'LONG_ANSWER', 'DIAGRAM_BASED']);
const TEXT_INPUT_TYPES = new Set(['NUMERICAL', 'FILL_IN_BLANK']);

const StudentExamScreen = () => {
  const { attemptId } = useParams();
  const navigate = useNavigate();

  const [isLoading, setIsLoading] = useState(true);
  const [examMeta, setExamMeta] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [currentIdx, setCurrentIdx] = useState(0);

  // Map: questionId -> { selectedOptionKeys, answerText, matchSelections, isMarkedForReview, isAnswered, clientRevision }
  const [answersState, setAnswersState] = useState({});
  const [savingStatus, setSavingStatus] = useState('saved'); // 'saved' | 'saving' | 'offline_queued' | 'error'
  const [remainingSeconds, setRemainingSeconds] = useState(null);

  const [isFullscreen, setIsFullscreen] = useState(Boolean(document.fullscreenElement));
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [concurrentWarning, setConcurrentWarning] = useState(false);

  const [isSubmitModalOpen, setIsSubmitModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Refs for server-authoritative monotonic timer, offline queue, debounce, and idempotent submit
  const serverAnchorRef = useRef({ remainingAtAnchor: null, perfNowAtAnchor: null });
  const offlineQueueRef = useRef(new Map()); // questionId -> payload
  const debounceTimersRef = useRef(new Map());
  const revisionCounterRef = useRef({});
  const autoSubmitTriggeredRef = useRef(false);
  const hasMountedRef = useRef(false);

  const backupKey = `qelvora_exam_backup_${attemptId}`;

  const persistLocalBackup = useCallback((nextAnswers) => {
    try {
      localStorage.setItem(backupKey, JSON.stringify({ updatedAt: Date.now(), answers: nextAnswers }));
    } catch {}
  }, [backupKey]);

  const anchorServerTimer = useCallback((secs) => {
    const safeSecs = Math.max(0, Number(secs) || 0);
    serverAnchorRef.current = {
      remainingAtAnchor: safeSecs,
      perfNowAtAnchor: performance.now()
    };
    setRemainingSeconds(safeSecs);
  }, []);

  // ─── 1. Load Attempt Session (Server-Authoritative) ─────────────────────
  useEffect(() => {
    loadAttemptSession();
    return () => {
      debounceTimersRef.current.forEach(t => clearTimeout(t));
      debounceTimersRef.current.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attemptId]);

  const loadAttemptSession = async () => {
    setIsLoading(true);
    try {
      const savedToken = sessionStorage.getItem(`exam_session_${attemptId}`) || null;
      const res = await getAttemptSession(attemptId, savedToken);

      if (res?.autoSubmitted || res?.data?.status === 'AUTO_SUBMITTED' || res?.data?.status === 'EVALUATED' || res?.data?.status === 'SUBMITTED') {
        toast.success('Examination already submitted. Opening results...');
        navigate(`/online-exam/result/${attemptId}`, { replace: true });
        return;
      }

      if (res?.data) {
        const d = res.data;
        if (d.sessionToken) {
          sessionStorage.setItem(`exam_session_${attemptId}`, d.sessionToken);
        }
        if (d.concurrentSessionWarning) {
          setConcurrentWarning(true);
        }

        const ex = d.exam || {};
        setExamMeta({
          attemptId: d.attemptId,
          title: ex.title,
          examCode: ex.examCode,
          subject: ex.subject,
          deadlineTime: d.deadlineTime,
          navigationMode: ex.navigationMode || 'FREE',
          securitySettings: ex.securitySettings || {},
          questionPaperUrl: ex.questionPaperUrl || null,
          questionPaperName: ex.questionPaperName || null
        });

        const qs = d.questions || [];
        setQuestions(qs);

        // Merge server-confirmed answers with any newer unsynced localStorage backup
        let localBackup = {};
        try {
          const raw = localStorage.getItem(backupKey);
          if (raw) localBackup = JSON.parse(raw)?.answers || {};
        } catch {}

        const initialAnswers = {};
        const pendingResync = [];

        qs.forEach(q => {
          const srv = d.savedAnswers?.[q.id] || {};
          const loc = localBackup[q.id];
          const srvRev = Number(srv.clientRevision || 0);
          const locRev = Number(loc?.clientRevision || 0);

          if (loc && locRev > srvRev) {
            initialAnswers[q.id] = {
              selectedOptionKeys: loc.selectedOptionKeys || [],
              answerText: loc.answerText || '',
              matchSelections: loc.matchSelections || null,
              isMarkedForReview: Boolean(loc.isMarkedForReview),
              isAnswered: Boolean(loc.isAnswered),
              clientRevision: locRev
            };
            revisionCounterRef.current[q.id] = locRev;
            pendingResync.push({ questionId: q.id, ...initialAnswers[q.id] });
          } else {
            initialAnswers[q.id] = {
              selectedOptionKeys: srv.selectedOptionKeys || [],
              answerText: srv.answerText || '',
              matchSelections: srv.matchSelections || null,
              isMarkedForReview: Boolean(srv.isMarkedForReview),
              isAnswered: Boolean(srv.isAnswered),
              clientRevision: srvRev
            };
            revisionCounterRef.current[q.id] = srvRev;
          }
        });

        setAnswersState(initialAnswers);
        // Strictly use server-computed remainingSeconds (NEVER browser clock vs deadlineTime!)
        anchorServerTimer(d.remainingSeconds);

        // Resync any recovered local answers that hadn't reached server before refresh
        for (const item of pendingResync) {
          sendAutosaveWithRetry(item);
        }
      }
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to load examination session.';
      toast.error(msg);
      if (err.response?.status === 400 || err.response?.status === 403) {
        navigate('/student/online-exam', { replace: true });
      }
    } finally {
      setIsLoading(false);
      hasMountedRef.current = true;
    }
  };

  // ─── 2. Server-Authoritative Monotonic Countdown Timer ──────────────────
  useEffect(() => {
    if (remainingSeconds === null) return;
    const interval = setInterval(() => {
      const anchor = serverAnchorRef.current;
      if (anchor.remainingAtAnchor === null || anchor.perfNowAtAnchor === null) return;
      const elapsedSec = Math.floor((performance.now() - anchor.perfNowAtAnchor) / 1000);
      const nextRem = Math.max(0, anchor.remainingAtAnchor - elapsedSec);
      setRemainingSeconds(nextRem);
      if (nextRem === 0 && !autoSubmitTriggeredRef.current) {
        autoSubmitTriggeredRef.current = true;
        handleFinalSubmit(true);
      }
    }, 500);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remainingSeconds === null]);

  // ─── 3. Neutral Session Event Audit & Accidental Unload Guard (Phase 8) ─
  useEffect(() => {
    if (!examMeta) return;

    const handleVisibilityChange = () => {
      if (document.hidden && hasMountedRef.current) {
        // Non-accusatory neutral audit log only — never auto-terminates student!
        logIntegritySignal(attemptId, {
          eventType: 'TAB_VISIBILITY_CHANGE',
          details: 'Browser tab lost visibility briefly'
        }).catch(() => {});
      }
    };

    const handleFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };

    const handleBeforeUnload = (e) => {
      if (!autoSubmitTriggeredRef.current && !isSubmitting) {
        e.preventDefault();
        e.returnValue = 'You have an active examination in progress. Your confirmed answers are saved on the server.';
        return e.returnValue;
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [examMeta, attemptId, isSubmitting]);

  // ─── 4. Reliable Autosave with Monotonic Revision + Retry + Offline Queue ─
  const sendAutosaveWithRetry = useCallback(async (payload, attempt = 1) => {
    if (!navigator.onLine) {
      offlineQueueRef.current.set(payload.questionId, payload);
      setSavingStatus('offline_queued');
      return false;
    }

    setSavingStatus('saving');
    try {
      const res = await autosaveAnswer(attemptId, payload);
      offlineQueueRef.current.delete(payload.questionId);
      if (res?.data?.remainingSeconds !== undefined) {
        anchorServerTimer(res.data.remainingSeconds);
      }
      setSavingStatus(offlineQueueRef.current.size > 0 ? 'offline_queued' : 'saved');
      return true;
    } catch (err) {
      if (err.response?.data?.expired) {
        autoSubmitTriggeredRef.current = true;
        toast.error('Time expired. Examination auto-submitted.');
        navigate(`/online-exam/result/${attemptId}`, { replace: true });
        return false;
      }
      if (attempt < 3 && navigator.onLine) {
        await new Promise(r => setTimeout(r, 400 * attempt));
        return sendAutosaveWithRetry(payload, attempt + 1);
      }
      offlineQueueRef.current.set(payload.questionId, payload);
      setSavingStatus(navigator.onLine ? 'error' : 'offline_queued');
      return false;
    }
  }, [attemptId, anchorServerTimer, navigate]);

  const flushOfflineQueue = useCallback(async () => {
    if (offlineQueueRef.current.size === 0) return true;
    const entries = [...offlineQueueRef.current.values()];
    let allOk = true;
    for (const item of entries) {
      const ok = await sendAutosaveWithRetry(item, 1);
      if (!ok) allOk = false;
    }
    return allOk;
  }, [sendAutosaveWithRetry]);

  useEffect(() => {
    const handleOnline = async () => {
      setIsOffline(false);
      toast.success('Connection restored. Synchronizing saved answers...');
      const ok = await flushOfflineQueue();
      if (ok) toast.success('All answers synced safely with the server.');
    };
    const handleOffline = () => {
      setIsOffline(true);
      setSavingStatus('offline_queued');
      toast.error('Internet disconnected. Answers are safely buffered locally and will sync on reconnect.', { duration: 5000 });
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [flushOfflineQueue]);

  const nextRevisionFor = (questionId) => {
    const next = (revisionCounterRef.current[questionId] || 0) + 1;
    revisionCounterRef.current[questionId] = next;
    return next;
  };

  const commitAnswerChange = (qId, updater, { debounceMs = 0 } = {}) => {
    const rev = nextRevisionFor(qId);
    setAnswersState(prev => {
      const curr = prev[qId] || { selectedOptionKeys: [], answerText: '', matchSelections: null, isMarkedForReview: false, isAnswered: false };
      const updated = { ...curr, ...updater(curr), clientRevision: rev };
      const nextMap = { ...prev, [qId]: updated };
      persistLocalBackup(nextMap);

      const payload = {
        questionId: qId,
        selectedOptionKeys: updated.selectedOptionKeys || [],
        answerText: updated.answerText ?? '',
        matchSelections: updated.matchSelections || null,
        isMarkedForReview: Boolean(updated.isMarkedForReview),
        clientRevision: rev
      };

      if (debounceMs > 0) {
        if (debounceTimersRef.current.has(qId)) {
          clearTimeout(debounceTimersRef.current.get(qId));
        }
        offlineQueueRef.current.set(qId, payload);
        setSavingStatus('saving');
        const timerId = setTimeout(() => {
          debounceTimersRef.current.delete(qId);
          sendAutosaveWithRetry(payload);
        }, debounceMs);
        debounceTimersRef.current.set(qId, timerId);
      } else {
        sendAutosaveWithRetry(payload);
      }

      return nextMap;
    });
  };

  // ─── 5. Answer Handlers for ALL 10 Question Types ───────────────────────
  const currentQ = questions[currentIdx] || null;
  const currentAnswer = currentQ
    ? (answersState[currentQ.id] || { selectedOptionKeys: [], answerText: '', matchSelections: null, isMarkedForReview: false, isAnswered: false })
    : null;

  const handleSelectOption = (optionKey) => {
    if (!currentQ) return;
    commitAnswerChange(currentQ.id, (curr) => {
      let updatedKeys = [];
      if (currentQ.type === 'MULTIPLE_CHOICE') {
        const prev = curr.selectedOptionKeys || [];
        updatedKeys = prev.includes(optionKey) ? prev.filter(k => k !== optionKey) : [...prev, optionKey];
      } else {
        updatedKeys = [optionKey];
      }
      return { selectedOptionKeys: updatedKeys, isAnswered: updatedKeys.length > 0 };
    });
  };

  const handleTextAnswerChange = (value) => {
    if (!currentQ) return;
    commitAnswerChange(
      currentQ.id,
      () => ({ answerText: value, isAnswered: String(value).trim().length > 0 }),
      { debounceMs: 500 }
    );
  };

  const handleMatchSelect = (leftKey, rightKey) => {
    if (!currentQ) return;
    commitAnswerChange(currentQ.id, (curr) => {
      const nextMatch = { ...(curr.matchSelections || {}) };
      if (!rightKey) delete nextMatch[leftKey];
      else nextMatch[leftKey] = rightKey;
      return { matchSelections: nextMatch, isAnswered: Object.keys(nextMatch).length > 0 };
    });
  };

  const handleClearResponse = () => {
    if (!currentQ) return;
    commitAnswerChange(currentQ.id, () => ({
      selectedOptionKeys: [],
      answerText: '',
      matchSelections: null,
      isAnswered: false
    }));
  };

  const handleToggleReview = () => {
    if (!currentQ) return;
    commitAnswerChange(currentQ.id, (curr) => ({
      isMarkedForReview: !curr.isMarkedForReview
    }));
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  };

  // ─── 6. Flush Pending Saves & Idempotent Final Submission ───────────────
  const handleFinalSubmit = async (isAuto = false) => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    autoSubmitTriggeredRef.current = true;

    try {
      // Cancel pending debounce timers and flush all unsaved answers first
      debounceTimersRef.current.forEach(t => clearTimeout(t));
      debounceTimersRef.current.clear();
      await flushOfflineQueue();

      const res = await submitExamAttempt(attemptId, { isAuto });
      if (res?.success) {
        try { localStorage.removeItem(backupKey); } catch {}
        toast.success(isAuto ? 'Time expired. Examination submitted!' : (res.message || 'Examination submitted successfully!'));
        navigate(`/online-exam/result/${attemptId}`, { replace: true });
      }
    } catch (err) {
      toast.error(err.response?.data?.message || err.message || 'Submission failed. Please retry.');
      autoSubmitTriggeredRef.current = false;
      setIsSubmitting(false);
    }
  };

  const isForwardOnly = examMeta?.navigationMode === 'FORWARD_ONLY';
  const totalCount = questions.length;
  const answeredCount = Object.values(answersState).filter(a => a.isAnswered).length;
  const markedReviewCount = Object.values(answersState).filter(a => a.isMarkedForReview).length;
  const unansweredCount = Math.max(0, totalCount - answeredCount);

  const formatTime = (secs) => {
    if (secs === null) return '--:--';
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    if (h > 0) return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center p-4 text-white">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 border-2 border-amber-400 border-t-transparent rounded-full animate-spin" />
          <p className="font-bold text-xs tracking-wide">Loading your examination session...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg)] flex flex-col font-sans text-[#1F2937] relative">
      {/* Offline Banner */}
      {isOffline && (
        <div className="bg-amber-500 text-slate-950 px-4 py-2 text-xs font-bold flex items-center justify-between z-30 shadow-md">
          <div className="flex items-center gap-2">
            <WifiOff className="w-4 h-4 shrink-0 animate-pulse" />
            <span>Offline Protection Active: Answers are saved locally and will automatically sync when internet reconnects.</span>
          </div>
          <span className="text-[10px] uppercase tracking-wider font-black px-2 py-0.5 rounded bg-amber-700 text-white">
            {offlineQueueRef.current.size} Pending
          </span>
        </div>
      )}

      {/* Concurrent Session Notice */}
      {concurrentWarning && (
        <div className="bg-indigo-900 text-white px-4 py-2 text-xs font-semibold flex items-center justify-center gap-2 z-30">
          <ShieldCheck className="w-4 h-4 text-amber-400 shrink-0" />
          <span>Notice: This attempt was opened in another tab or device. Keep only one active exam tab open to avoid confusion.</span>
        </div>
      )}

      {/* Header Ribbon */}
      <header className="bg-white text-[#1F2937] px-4 sm:px-6 py-3 border-b border-[#E4E2DA] flex items-center justify-between sticky top-0 z-20 shadow-subtle">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-[var(--accent-soft)] border border-[var(--accent)]/30 flex items-center justify-center font-black text-[var(--accent)] text-xs shrink-0">
            EXAM
          </div>
          <div className="min-w-0">
            <h1 className="text-xs sm:text-sm font-black leading-tight truncate text-[#1F2937]">
              {examMeta?.title}
            </h1>
            <span className="text-[10px] text-[#5B6676] font-mono">
              {examMeta?.examCode} · {examMeta?.subject}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2.5 sm:gap-3.5 shrink-0">
          {/* Autosave Indicator */}
          <div className="hidden md:flex items-center gap-1.5 text-[11px] font-semibold">
            {savingStatus === 'saving' && (
              <span className="text-indigo-700 flex items-center gap-1">
                <RotateCcw className="w-3 h-3 animate-spin" /> Saving...
              </span>
            )}
            {savingStatus === 'saved' && (
              <span className="text-emerald-600 flex items-center gap-1">
                <Check className="w-3.5 h-3.5" /> Saved
              </span>
            )}
            {savingStatus === 'offline_queued' && (
              <span className="text-amber-600 flex items-center gap-1">
                <Clock className="w-3 h-3" /> Queued locally
              </span>
            )}
            {savingStatus === 'error' && (
              <button
                type="button"
                onClick={flushOfflineQueue}
                className="text-rose-600 underline flex items-center gap-1 cursor-pointer"
              >
                <AlertTriangle className="w-3 h-3" /> Retry save
              </button>
            )}
          </div>

          {/* Server-Authoritative Countdown */}
          <div
            className={`px-3 py-1.5 rounded-xl border flex items-center gap-2 font-mono text-sm font-black tracking-wider ${
              remainingSeconds !== null && remainingSeconds <= 300
                ? 'bg-rose-950 border-rose-500 text-rose-200 animate-pulse'
                : 'bg-[#29456D] border-[#29456D] text-white'
            }`}
            title="Server-synchronized remaining time"
          >
            <Clock className="w-4 h-4 text-[#DBEAFE]" />
            <span>{formatTime(remainingSeconds)}</span>
          </div>

          <button
            type="button"
            onClick={toggleFullscreen}
            className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 cursor-pointer"
            title="Toggle Fullscreen"
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => setIsSubmitModalOpen(true)}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white font-black text-xs rounded-xl shadow-xs flex items-center gap-1.5 cursor-pointer transition-all disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Submit</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <div className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-4 gap-6">
        {/* Question Card */}
        <div className="lg:col-span-3 flex flex-col justify-between bg-white rounded-3xl border border-slate-200/90 shadow-sm p-6 sm:p-8 space-y-6">
          {currentQ ? (
            <div className="space-y-6">
              <div className="flex items-center justify-between border-b border-slate-100 pb-4 flex-wrap gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-3 py-1 rounded-xl bg-indigo-900 text-white font-black text-xs">
                    Question {currentIdx + 1} of {totalCount}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-lg bg-slate-100 text-slate-700 font-bold text-[10px] uppercase">
                    {String(currentQ.type || 'SINGLE_CHOICE').replace(/_/g, ' ')}
                  </span>
                  {isForwardOnly && (
                    <span className="px-2.5 py-0.5 rounded-lg bg-amber-100 text-amber-800 font-bold text-[10px] border border-amber-200 flex items-center gap-1">
                      <Lock className="w-3 h-3" /> Forward Only
                    </span>
                  )}
                  {currentAnswer?.isMarkedForReview && (
                    <span className="px-2 py-0.5 rounded-lg bg-purple-50 text-purple-700 font-bold text-[10px] border border-purple-200">
                      Marked for Review
                    </span>
                  )}
                </div>

                <div className="text-right text-xs font-bold text-slate-500">
                  <span className="text-emerald-700 font-black">+{currentQ.marks} Marks</span>
                  {currentQ.negativeMarks > 0 && !SUBJECTIVE_TYPES.has(currentQ.type) && (
                    <span className="text-rose-600 ml-1.5 font-semibold">(-{currentQ.negativeMarks})</span>
                  )}
                </div>
              </div>

              <div className="text-base sm:text-lg font-bold text-slate-900 leading-relaxed whitespace-pre-wrap">
                {currentQ.questionText}
              </div>

              {currentQ.questionImage && (
                <div className="max-w-lg rounded-2xl overflow-hidden border border-slate-200 bg-slate-50 p-2">
                  <img src={currentQ.questionImage} alt={currentQ.diagramCaption || 'Question Diagram'} className="w-full object-contain rounded-xl" />
                  {currentQ.diagramCaption && (
                    <p className="text-[11px] text-slate-500 text-center mt-1.5 font-medium">{currentQ.diagramCaption}</p>
                  )}
                </div>
              )}

              {/* Answer Input UI per Question Type */}
              {SUBJECTIVE_TYPES.has(currentQ.type) ? (
                <div className="space-y-2 pt-1">
                  <label className="text-xs font-bold text-slate-700 block">
                    Write your detailed answer below (evaluated by your teacher):
                  </label>
                  <textarea
                    rows={currentQ.type === 'LONG_ANSWER' ? 8 : 5}
                    value={currentAnswer?.answerText || ''}
                    onChange={(e) => handleTextAnswerChange(e.target.value)}
                    placeholder="Type your clear, step-by-step response here..."
                    className="w-full p-4 rounded-2xl border border-slate-300 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/20 text-sm text-slate-900 leading-relaxed outline-none"
                  />
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>Auto-saved automatically as you type</span>
                    <span>{(currentAnswer?.answerText || '').trim().split(/\s+/).filter(Boolean).length} words</span>
                  </div>
                </div>
              ) : TEXT_INPUT_TYPES.has(currentQ.type) ? (
                <div className="space-y-2 pt-1 max-w-md">
                  <label className="text-xs font-bold text-slate-700 block">
                    {currentQ.type === 'NUMERICAL' ? 'Enter your exact numerical answer:' : 'Fill in the blank:'}
                  </label>
                  <input
                    type={currentQ.type === 'NUMERICAL' ? 'text' : 'text'}
                    inputMode={currentQ.type === 'NUMERICAL' ? 'decimal' : 'text'}
                    value={currentAnswer?.answerText || ''}
                    onChange={(e) => handleTextAnswerChange(e.target.value)}
                    placeholder={currentQ.type === 'NUMERICAL' ? 'e.g., 10 or 9.81' : 'Type your answer...'}
                    className="w-full px-4 py-3 rounded-2xl border border-slate-300 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/20 text-sm font-bold text-slate-900 outline-none"
                  />
                </div>
              ) : currentQ.type === 'MATCH_FOLLOWING' && Array.isArray(currentQ.matchLeftItems) ? (
                <div className="space-y-3 pt-1">
                  <p className="text-xs font-bold text-slate-600">Match each item on the left with the correct item on the right:</p>
                  {currentQ.matchLeftItems.map((item) => (
                    <div key={item.leftKey} className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 text-sm font-bold text-slate-800">
                        <span className="px-2 py-0.5 rounded-lg bg-indigo-900 text-white text-xs">{item.leftKey}</span>
                        <span>{item.leftText}</span>
                      </div>
                      <select
                        value={currentAnswer?.matchSelections?.[item.leftKey] || ''}
                        onChange={(e) => handleMatchSelect(item.leftKey, e.target.value)}
                        className="px-3 py-2 rounded-xl bg-white border border-slate-300 text-xs font-bold text-slate-800 outline-none min-w-[200px]"
                      >
                        <option value="">-- Select Match --</option>
                        {(currentQ.matchRightChoices || []).map(rc => (
                          <option key={rc.rightKey} value={rc.rightKey}>
                            {rc.rightKey}. {rc.rightText}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-3 pt-2">
                  {currentQ.options?.map((opt) => {
                    const isSelected = currentAnswer?.selectedOptionKeys?.includes(opt.optionKey);
                    return (
                      <button
                        key={opt.optionKey}
                        type="button"
                        onClick={() => handleSelectOption(opt.optionKey)}
                        className={`w-full p-4 rounded-2xl border text-left transition-all cursor-pointer flex items-center justify-between ${
                          isSelected
                            ? 'bg-indigo-50/80 border-indigo-600 text-indigo-950 font-bold shadow-xs'
                            : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-800 font-medium'
                        }`}
                      >
                        <div className="flex items-center gap-3.5">
                          <span className={`w-8 h-8 rounded-xl font-black text-xs flex items-center justify-center shrink-0 transition-all ${
                            isSelected
                              ? 'bg-indigo-900 text-white shadow-xs'
                              : 'bg-slate-100 text-slate-600 border border-slate-200'
                          }`}>
                            {opt.optionKey}
                          </span>
                          <span className="text-sm leading-normal">{opt.optionText}</span>
                        </div>
                        {isSelected && <CheckCircle2 className="w-5 h-5 text-indigo-700 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ) : examMeta?.questionPaperUrl ? (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-indigo-50/70 border border-indigo-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-indigo-900 text-white flex items-center justify-center shrink-0">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-indigo-950">
                      {examMeta.questionPaperName || 'Approved Question Paper'}
                    </h3>
                    <p className="text-xs text-slate-600">
                      Review the verified question paper below and click Submit once finished.
                    </p>
                  </div>
                </div>
                <a
                  href={getSecureUploadUrl(examMeta.questionPaperUrl)}
                  target="_blank"
                  rel="noreferrer"
                  download
                  className="px-3.5 py-2 bg-white hover:bg-slate-50 border border-indigo-200 text-indigo-900 rounded-xl text-xs font-bold flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Open / Download Paper</span>
                </a>
              </div>
              {examMeta.questionPaperUrl.toLowerCase().endsWith('.pdf') ? (
                <div className="w-full h-[540px] rounded-2xl border border-slate-200 overflow-hidden bg-slate-100">
                  <iframe
                    src={getSecureUploadUrl(examMeta.questionPaperUrl)}
                    title={examMeta.questionPaperName || 'Question Paper'}
                    className="w-full h-full border-0"
                  />
                </div>
              ) : null}
            </div>
          ) : (
            <div className="text-center py-12 space-y-3">
              <AlertTriangle className="w-10 h-10 text-amber-500 mx-auto" />
              <p className="font-bold text-slate-700">No questions found for this examination.</p>
              <button
                type="button"
                onClick={() => navigate('/student/online-exam')}
                className="px-4 py-2 bg-indigo-900 text-white text-xs font-bold rounded-xl"
              >
                Back to Exams
              </button>
            </div>
          )}

          {/* Bottom Controls */}
          {questions.length > 0 && (
            <div className="pt-6 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleToggleReview}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 cursor-pointer ${
                    currentAnswer?.isMarkedForReview
                      ? 'bg-purple-100 text-purple-900 border-purple-300'
                      : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                  }`}
                >
                  <Bookmark className="w-3.5 h-3.5 text-purple-600" />
                  <span>{currentAnswer?.isMarkedForReview ? 'Unmark Review' : 'Mark for Review'}</span>
                </button>

                {currentAnswer?.isAnswered && (
                  <button
                    type="button"
                    onClick={handleClearResponse}
                    className="px-3.5 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-600 border border-slate-200 text-xs font-bold transition-all cursor-pointer"
                  >
                    Clear Response
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                {!isForwardOnly && (
                  <button
                    type="button"
                    disabled={currentIdx === 0}
                    onClick={() => setCurrentIdx(prev => Math.max(0, prev - 1))}
                    className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1 transition-all ${
                      currentIdx === 0
                        ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                        : 'bg-slate-100 hover:bg-slate-200 text-slate-800 cursor-pointer'
                    }`}
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span>Previous</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={currentIdx === totalCount - 1}
                  onClick={() => setCurrentIdx(prev => Math.min(totalCount - 1, prev + 1))}
                  className={`px-5 py-2 rounded-xl text-xs font-bold flex items-center gap-1 transition-all ${
                    currentIdx === totalCount - 1
                      ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                      : 'bg-indigo-900 hover:bg-indigo-950 text-white cursor-pointer shadow-xs'
                  }`}
                >
                  <span>Save & Next</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Question Palette */}
        <div className="bg-white rounded-3xl border border-slate-200/90 shadow-sm p-6 space-y-6 flex flex-col justify-between">
          <div className="space-y-5">
            <h3 className="font-black text-sm text-slate-900">Question Palette</h3>

            <div className="grid grid-cols-2 gap-2 text-[11px] font-semibold text-slate-600">
              <div className="flex items-center gap-1.5">
                <span className="w-3.5 h-3.5 rounded-md bg-emerald-500" />
                <span>Answered ({answeredCount})</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-3.5 h-3.5 rounded-md bg-slate-200" />
                <span>Unanswered ({unansweredCount})</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-3.5 h-3.5 rounded-md bg-purple-600" />
                <span>Review ({markedReviewCount})</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-3.5 h-3.5 rounded-md bg-indigo-900" />
                <span>Current</span>
              </div>
            </div>

            <div className="grid grid-cols-5 gap-2 pt-2 max-h-72 overflow-y-auto">
              {questions.map((q, idx) => {
                const ans = answersState[q.id];
                const isCurrent = idx === currentIdx;
                const isAnswered = ans?.isAnswered;
                const isReview = ans?.isMarkedForReview;
                const isLockedPast = isForwardOnly && idx < currentIdx;

                let btnBg = 'bg-slate-100 text-slate-700 hover:bg-slate-200 border-slate-200';
                if (isReview) btnBg = 'bg-purple-600 text-white border-purple-700';
                else if (isAnswered) btnBg = 'bg-emerald-600 text-white border-emerald-700';
                if (isCurrent) btnBg += ' ring-2 ring-indigo-900 ring-offset-2 font-black';
                if (isLockedPast) btnBg = 'bg-slate-200 text-slate-400 cursor-not-allowed border-slate-300 opacity-60';

                return (
                  <button
                    key={q.id}
                    type="button"
                    disabled={isLockedPast}
                    onClick={() => { if (!isLockedPast) setCurrentIdx(idx); }}
                    className={`h-9 rounded-xl border text-xs font-bold flex items-center justify-center transition-all cursor-pointer ${btnBg}`}
                  >
                    {isLockedPast ? <Lock className="w-3 h-3 text-slate-400" /> : (idx + 1)}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 space-y-2 text-center">
            <span className="text-[11px] text-slate-400 block font-medium">Ready to complete?</span>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => setIsSubmitModalOpen(true)}
              className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs rounded-2xl shadow-sm transition-all cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
              <span>Finish & Submit Exam</span>
            </button>
          </div>
        </div>
      </div>

      {/* Submission Confirmation Modal */}
      {isSubmitModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-md p-6 space-y-5">
            <div className="text-center space-y-2">
              <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-black text-slate-900">Confirm Final Submission</h3>
              <p className="text-xs text-slate-500">
                Once submitted, your answers are locked and evaluated on the server.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2.5 text-center text-xs">
              <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200">
                <span className="text-[10px] font-bold text-emerald-700 uppercase">Answered</span>
                <div className="text-lg font-black text-emerald-900">{answeredCount}</div>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                <span className="text-[10px] font-bold text-slate-500 uppercase">Unanswered</span>
                <div className="text-lg font-black text-slate-900">{unansweredCount}</div>
              </div>
              <div className="p-3 rounded-2xl bg-purple-50 border border-purple-200">
                <span className="text-[10px] font-bold text-purple-700 uppercase">In Review</span>
                <div className="text-lg font-black text-purple-900">{markedReviewCount}</div>
              </div>
            </div>

            {unansweredCount > 0 && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>You have <strong>{unansweredCount} unanswered question(s)</strong>. You may return or submit now.</span>
              </div>
            )}

            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsSubmitModalOpen(false)}
                className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl cursor-pointer"
              >
                Return to Exam
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => handleFinalSubmit(false)}
                className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs rounded-xl cursor-pointer shadow-sm flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                {isSubmitting ? <RotateCcw className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                <span>Yes, Submit Now</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default StudentExamScreen;
