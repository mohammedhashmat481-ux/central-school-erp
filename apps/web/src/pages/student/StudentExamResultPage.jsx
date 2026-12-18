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

  // Embargo / Unpublished / Pending Subjective Evaluation notice
  if (resultData?.isPendingRelease || resultData?.isResultReleased === false) {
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
        <div className="bg-white rounded-2xl border border-slate-300 shadow-sm p-6 sm:p-8 space-y-5 print:rounded-none print:shadow-none print:border-slate-300">
          {/* Header */}
          <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
            <div className="flex items-center gap-3.5">
              {res.schoolLogo && (
                <img
                  src={res.schoolLogo}
                  alt={res.schoolName || 'College Logo'}
                  className="w-12 h-12 rounded-xl object-contain bg-slate-50 p-1 border border-slate-200 shrink-0"
                />
              )}
              <div>
                <h1 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight uppercase">
                  {res.schoolName || 'NALANDA PU COLLEGE'}
                </h1>
                <p className="text-xs sm:text-sm text-slate-700 font-semibold mt-0.5">
                  {res.examTitle} · {res.submitTime ? new Date(res.submitTime).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                </p>
                <p className="text-xs text-slate-600 font-medium mt-0.5">
                  {res.studentName || 'Student'} · Roll no. {res.studentRollNumber || res.studentAdmissionNo || '-'}
                  {res.studentStandard ? ` · ${res.studentStandard}${res.studentSection ? `-${res.studentSection}` : ''}` : ''}
                </p>
              </div>
            </div>

            <div className="text-right shrink-0">
              <span className={`inline-block px-3 py-1 rounded-full text-[11px] font-black uppercase ${
                res.isPassed ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' : 'bg-rose-100 text-rose-700 border border-rose-200'
              }`}>
                {res.isPassed ? 'PASS' : 'FAIL'} · {computedGrade}
              </span>
              {res.rank ? (
                <p className="text-[11px] text-slate-500 font-semibold mt-1">
                  Rank #{res.rank} of {res.totalCandidates}
                </p>
              ) : null}
            </div>
          </div>

          {/* Subject | Right | Wrong | Left | Marks Table */}
          {(() => {
            const rows = (res.subjectBreakdown && res.subjectBreakdown.length > 0)
              ? res.subjectBreakdown
              : [{
                  subject: res.subject || 'Overall',
                  right: res.correctCount || 0,
                  wrong: res.incorrectCount || 0,
                  left: res.unansweredCount || 0,
                  marksObtained: res.scoreObtained ?? 0,
                  maxMarks: res.totalPossibleScore ?? 0
                }];
            const posMark = res.markingScheme?.positiveMark ?? 4;
            const negMark = res.markingScheme?.negativeMarking ? (res.markingScheme?.negativeMarkValue ?? 1) : 0;

            return (
              <div className="space-y-4">
                <div className="overflow-x-auto border border-slate-300 rounded-lg">
                  <table className="w-full text-center text-xs sm:text-sm border-collapse">
                    <thead>
                      <tr className="bg-slate-100 text-slate-800 font-black border-b border-slate-300">
                        <th className="py-2.5 px-4 text-left border-r border-slate-200">Subject</th>
                        <th className="py-2.5 px-3 border-r border-slate-200">Right</th>
                        <th className="py-2.5 px-3 border-r border-slate-200">Wrong</th>
                        <th className="py-2.5 px-3 border-r border-slate-200">Left</th>
                        <th className="py-2.5 px-4">Marks</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-slate-800 font-medium">
                      {rows.map((row, idx) => (
                        <tr key={idx} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-4 text-left font-bold text-slate-900 border-r border-slate-200">{row.subject}</td>
                          <td className="py-2.5 px-3 border-r border-slate-200 text-emerald-700 font-semibold">{row.right}</td>
                          <td className="py-2.5 px-3 border-r border-slate-200 text-rose-700 font-semibold">{row.wrong}</td>
                          <td className="py-2.5 px-3 border-r border-slate-200 text-slate-500">{row.left}</td>
                          <td className="py-2.5 px-4 font-bold text-slate-900">{row.marksObtained} / {row.maxMarks}</td>
                        </tr>
                      ))}
                      <tr className="bg-slate-100 font-black text-slate-900 border-t-2 border-slate-300">
                        <td className="py-2.5 px-4 text-left border-r border-slate-200">Total</td>
                        <td className="py-2.5 px-3 border-r border-slate-200">{res.correctCount ?? rows.reduce((a, b) => a + b.right, 0)}</td>
                        <td className="py-2.5 px-3 border-r border-slate-200">{res.incorrectCount ?? rows.reduce((a, b) => a + b.wrong, 0)}</td>
                        <td className="py-2.5 px-3 border-r border-slate-200">{res.unansweredCount ?? rows.reduce((a, b) => a + b.left, 0)}</td>
                        <td className="py-2.5 px-4">{res.scoreObtained} / {res.totalPossibleScore}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                  <div className="text-xs sm:text-sm font-semibold text-slate-800">
                    Percentage: <strong>{Number(res.percentage || 0).toFixed(2)}%</strong>{' '}
                    · Grade: <strong>{res.grade || computedGrade}</strong>{' '}
                    <span className="text-slate-600 font-normal">
                      (Right +{posMark}, Wrong {negMark > 0 ? `-${negMark}` : '0'}, Left 0)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handlePrint}
                    className="print:hidden inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 font-bold text-xs cursor-pointer self-start sm:self-auto"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Print / Save PDF</span>
                  </button>
                </div>

                {res.teacherRemarks && (
                  <div className="p-3 rounded-xl bg-indigo-50/70 border border-indigo-200 text-xs text-indigo-950">
                    <span className="font-black uppercase tracking-wider text-[10px] text-indigo-700 block mb-0.5">Teacher Remarks</span>
                    <p className="font-medium">{res.teacherRemarks}</p>
                  </div>
                )}

                <p className="text-[11px] text-slate-400 pt-1 border-t border-slate-100">
                  Note: Online exam report cards are automatically retained for the last 1 month (up to 10 most recent exams).
                </p>
              </div>
            );
          })()}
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
