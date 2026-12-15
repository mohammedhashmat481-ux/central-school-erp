import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  Award,
  CheckCircle2,
  XCircle,
  Clock,
  ArrowLeft,
  Info,
  Calendar,
  AlertTriangle,
  RotateCcw,
  Printer,
  ChevronRight,
  ShieldCheck,
  Check
} from 'lucide-react';
import { getAttemptResult } from '../../services/onlineExamService';

const StudentExamResultPage = () => {
  const { attemptId } = useParams();
  const navigate = useNavigate();

  const [isLoading, setIsLoading] = useState(true);
  const [resultData, setResultData] = useState(null);

  useEffect(() => {
    loadResult();
  }, [attemptId]);

  const loadResult = async () => {
    setIsLoading(true);
    try {
      const res = await getAttemptResult(attemptId);
      if (res) setResultData(res);
    } catch (err) {
      toast.error('Failed to load examination result');
    } finally {
      setIsLoading(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="w-8 h-8 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  // Embargo / Scheduled release notice
  if (resultData?.isPendingRelease) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4 font-sans">
        <div className="bg-white p-8 rounded-3xl border border-slate-200 text-center max-w-md space-y-4 shadow-sm">
          <div className="w-14 h-14 rounded-2xl bg-amber-50 text-amber-600 border border-amber-200 flex items-center justify-center mx-auto">
            <Clock className="w-7 h-7" />
          </div>
          <h2 className="text-lg font-black text-slate-900">Submission Confirmed ✓</h2>
          <p className="text-xs text-slate-600 leading-relaxed">
            {resultData.message}
          </p>
          {resultData.releaseTime && (
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 text-xs font-bold text-slate-700">
              Release Date: {new Date(resultData.releaseTime).toLocaleString()}
            </div>
          )}
          <button
            onClick={() => navigate('/student/online-exam')}
            className="w-full py-2.5 bg-indigo-900 text-white font-bold text-xs rounded-xl cursor-pointer"
          >
            Return to My Exams
          </button>
        </div>
      </div>
    );
  }

  const res = resultData?.data;
  if (!res) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4 font-sans">
        <div className="bg-white p-8 rounded-3xl border border-slate-200 text-center max-w-md space-y-4">
          <AlertTriangle className="w-10 h-10 text-rose-500 mx-auto" />
          <h2 className="text-base font-bold text-slate-900">Result Not Found</h2>
          <button
            onClick={() => navigate('/student/online-exam')}
            className="px-4 py-2 bg-indigo-900 text-white font-bold text-xs rounded-xl"
          >
            Back to Exams
          </button>
        </div>
      </div>
    );
  }

  const getSimpleGrade = (pct) => {
    const val = Number(pct || 0);
    if (val >= 90) return 'A+';
    if (val >= 80) return 'A';
    if (val >= 70) return 'B+';
    if (val >= 60) return 'B';
    if (val >= 50) return 'C';
    if (val >= 35) return 'D';
    return 'F';
  };
  const computedGrade = getSimpleGrade(res.percentage);

  return (
    <div className="min-h-screen bg-slate-50 font-sans pb-16 print:bg-white print:pb-0">
      {/* ─── Top Header Ribbon ──────────────────────────────────────────────── */}
      <div className="bg-white border-b border-slate-200 print:hidden">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between">
          <button
            onClick={() => navigate('/student/online-exam')}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-slate-900 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Examinations</span>
          </button>

          <button
            onClick={handlePrint}
            className="px-4 py-2 rounded-xl bg-indigo-900 hover:bg-indigo-950 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-xs"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print Report Card</span>
          </button>
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-4 sm:px-6 pt-6 space-y-6">
        {/* ─── Official Simple Online Exam Report Card ────────────────────────── */}
        <div className="bg-white rounded-3xl border-2 border-slate-200 shadow-sm overflow-hidden print:rounded-none print:shadow-none">
          {/* School Header Banner */}
          <div className="bg-gradient-to-r from-indigo-900 to-indigo-950 p-6 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b-4 border-amber-400">
            <div className="flex items-center gap-3.5">
              {res.schoolLogo ? (
                <img
                  src={res.schoolLogo}
                  alt={res.schoolName || 'School Logo'}
                  className="w-14 h-14 rounded-2xl object-cover bg-white p-1 border border-white/20 shrink-0"
                />
              ) : (
                <div className="w-12 h-12 rounded-2xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
                  <Award className="w-6 h-6 text-amber-300" />
                </div>
              )}
              <div>
                <p className="text-[10px] font-black uppercase tracking-widest text-amber-300">
                  {res.schoolBoard ? `${res.schoolBoard} · ` : ''}Official Online Exam Report Card
                </p>
                <h1 className="text-lg sm:text-xl font-black tracking-tight">
                  {res.schoolName || 'Qelvora Public School'}
                </h1>
                <p className="text-xs text-indigo-200 font-medium mt-0.5">
                  {res.examTitle} ({res.examCode})
                </p>
              </div>
            </div>

            <div className="text-left sm:text-right">
              <span className={`inline-block px-3.5 py-1 rounded-full text-xs font-black uppercase tracking-wider ${
                res.isPassed ? 'bg-emerald-500 text-slate-950' : 'bg-rose-500 text-white'
              }`}>
                {res.isPassed ? 'RESULT: PASSED' : 'RESULT: NEEDS IMPROVEMENT'}
              </span>
              <p className="text-[11px] text-indigo-200 mt-1.5">
                Date: {res.submittedAt ? new Date(res.submittedAt).toLocaleDateString() : new Date().toLocaleDateString()}
              </p>
            </div>
          </div>

          {/* Student Details Strip */}
          <div className="p-5 sm:p-6 bg-slate-50/70 border-b border-slate-200 grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Student Name</span>
              <span className="font-black text-slate-900 text-sm">{res.studentName || 'Student'}</span>
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Class &amp; Section</span>
              <span className="font-bold text-slate-800">
                {res.studentStandard || '-'}{res.studentSection ? ` (${res.studentSection})` : ''}
              </span>
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Admission No</span>
              <span className="font-bold text-slate-800 font-mono">{res.studentAdmissionNo || '-'}</span>
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Roll No / Attempt</span>
              <span className="font-bold text-slate-800">
                {res.studentRollNumber ? `Roll ${res.studentRollNumber}` : '-'} · Attempt #{res.attemptNumber}
              </span>
            </div>
          </div>

          {/* Simple Subject Score Table */}
          <div className="p-5 sm:p-6">
            <div className="overflow-x-auto rounded-2xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100 text-slate-600 font-black uppercase tracking-wider text-[10px]">
                  <tr>
                    <th className="py-3 px-4">Subject</th>
                    <th className="py-3 px-3 text-center">Marks Obtained</th>
                    <th className="py-3 px-3 text-center">Maximum Marks</th>
                    <th className="py-3 px-3 text-center">Passing Marks</th>
                    <th className="py-3 px-3 text-center">Percentage</th>
                    <th className="py-3 px-3 text-center">Grade</th>
                    <th className="py-3 px-4 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-slate-800 font-semibold">
                  <tr>
                    <td className="py-4 px-4 font-black text-slate-900 text-sm">{res.subject}</td>
                    <td className="py-4 px-3 text-center text-base font-black text-indigo-900">{res.scoreObtained}</td>
                    <td className="py-4 px-3 text-center font-bold">{res.totalPossibleScore}</td>
                    <td className="py-4 px-3 text-center text-slate-500">{res.passingMarks}</td>
                    <td className="py-4 px-3 text-center font-black">{res.percentage}%</td>
                    <td className="py-4 px-3 text-center">
                      <span className="px-2.5 py-0.5 rounded-lg bg-indigo-50 text-indigo-900 font-black border border-indigo-200">
                        {computedGrade}
                      </span>
                    </td>
                    <td className="py-4 px-4 text-right">
                      <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase ${
                        res.isPassed ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-700'
                      }`}>
                        {res.isPassed ? 'PASS' : 'FAIL'}
                      </span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Compact Summary Pills */}
            {(res.questions?.length > 0) && (
              <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-center text-xs">
                <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-100">
                  <span className="text-[10px] font-bold text-emerald-700 uppercase">Correct</span>
                  <div className="text-lg font-black text-emerald-900 mt-0.5">{res.correctCount}</div>
                </div>
                <div className="p-3 rounded-2xl bg-rose-50 border border-rose-100">
                  <span className="text-[10px] font-bold text-rose-700 uppercase">Incorrect</span>
                  <div className="text-lg font-black text-rose-900 mt-0.5">{res.incorrectCount}</div>
                </div>
                <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold text-slate-500 uppercase">Unanswered</span>
                  <div className="text-lg font-black text-slate-900 mt-0.5">{res.unansweredCount}</div>
                </div>
                <div className="p-3 rounded-2xl bg-indigo-50 border border-indigo-100">
                  <span className="text-[10px] font-bold text-indigo-700 uppercase">Time Taken</span>
                  <div className="text-lg font-black text-indigo-950 mt-0.5">
                    {Math.floor(res.timeSpentSeconds / 60)}m {res.timeSpentSeconds % 60}s
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 font-medium">
            <span>Class Standing: <strong>Rank #{res.rank}</strong> of {res.totalCandidates} candidate{res.totalCandidates === 1 ? '' : 's'}</span>
            <span className="text-[11px] text-slate-400">System-generated Online Examination Report Card</span>
          </div>
        </div>

        {/* ─── Question Breakdown & Answer Key (only when MCQ questions exist) ─ */}
        {res.questions?.length > 0 && (resultData.isAnswerKeyReleased ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-black text-slate-900">Question-by-Question Detailed Review</h2>
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-bold text-xs border border-emerald-200">
                Answer Key & Explanations Released
              </span>
            </div>

            <div className="space-y-4">
              {res.questions?.map((q, idx) => {
                const isStudentCorrect = q.isCorrect;
                return (
                  <div
                    key={q.questionId}
                    className={`bg-white p-5 rounded-2xl border shadow-2xs space-y-3.5 ${
                      isStudentCorrect ? 'border-emerald-200' : q.isAnswered ? 'border-rose-200' : 'border-slate-200'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div className="space-y-1 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-black text-xs text-slate-400">Q{idx + 1}</span>
                          <span className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase ${
                            isStudentCorrect ? 'bg-emerald-100 text-emerald-800' : q.isAnswered ? 'bg-rose-100 text-rose-800' : 'bg-slate-100 text-slate-600'
                          }`}>
                            {isStudentCorrect ? 'Correct ✓' : q.isAnswered ? 'Incorrect ✗' : 'Unattempted'}
                          </span>
                        </div>
                        <p className="font-bold text-sm text-slate-900 leading-snug">
                          {q.questionText}
                        </p>
                      </div>

                      <div className="text-right text-xs font-black">
                        <span className={q.marksAwarded > 0 ? 'text-emerald-700' : q.marksAwarded < 0 ? 'text-rose-600' : 'text-slate-400'}>
                          {q.marksAwarded > 0 ? `+${q.marksAwarded}` : q.marksAwarded} Marks
                        </span>
                      </div>
                    </div>

                    {/* Options Breakdown */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {q.options?.map((opt) => {
                        const isChosen = q.studentSelectedKeys?.includes(opt.optionKey);
                        const isCorrectOpt = q.correctKeys?.includes(opt.optionKey);

                        let optCardClass = 'bg-slate-50 border-slate-200 text-slate-700';
                        if (isCorrectOpt) {
                          optCardClass = 'bg-emerald-50 border-emerald-400 text-emerald-950 font-bold';
                        } else if (isChosen && !isCorrectOpt) {
                          optCardClass = 'bg-rose-50 border-rose-300 text-rose-950 font-semibold';
                        }

                        return (
                          <div
                            key={opt.optionKey}
                            className={`p-3 rounded-xl border text-xs flex items-center justify-between ${optCardClass}`}
                          >
                            <div className="flex items-center gap-2.5">
                              <span className={`w-6 h-6 rounded-lg flex items-center justify-center font-bold text-xs ${
                                isCorrectOpt
                                  ? 'bg-emerald-600 text-white'
                                  : isChosen
                                  ? 'bg-rose-600 text-white'
                                  : 'bg-slate-200 text-slate-700'
                              }`}>
                                {opt.optionKey}
                              </span>
                              <span>{opt.optionText}</span>
                            </div>

                            <div className="flex items-center gap-1.5 text-[10px] font-black">
                              {isChosen && <span className="text-slate-500">(Your choice)</span>}
                              {isCorrectOpt && <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Explanation */}
                    {q.explanation && (
                      <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200/80 text-xs text-amber-950 space-y-1">
                        <span className="font-black text-[11px] text-amber-800 uppercase tracking-wider block">
                          Step-by-Step Explanation
                        </span>
                        <p className="leading-relaxed">{q.explanation}</p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="bg-white p-6 rounded-2xl border border-slate-200 text-center text-xs text-slate-500 space-y-2 print:hidden">
            <Info className="w-5 h-5 text-indigo-700 mx-auto" />
            <p className="font-bold text-slate-800">Answer Key Under Embargo</p>
            <p className="max-w-md mx-auto text-slate-500">
              The detailed question-by-question answer keys and explanations will be released according to the institution's examination schedule.
            </p>
          </div>
        ))}
      </div>
    </div>
  );
};

export default StudentExamResultPage;
