import React, { useState, useEffect } from 'react';
import Sidebar from '../../components/ui/Sidebar';
import { useAuth } from '../../context/AuthContext';
import toast from 'react-hot-toast';
import { getHomeworkList, submitHomework } from '../../services/authService';
import {
  BookOpen,
  FileText,
  Clock,
  Target,
  TrendingUp,
  Star,
  CheckCircle,
  Plus,
  Calendar,
  Sparkles,
  ArrowRight,
  Filter,
  Send,
  X,
  MessageSquare,
  Award
} from 'lucide-react';

export default function StudentHomeworkPage() {
  const { user } = useAuth();
  const studentName = user?.name || 'Student';

  const [activeFilter, setActiveFilter] = useState('ALL');
  const [isLoading, setIsLoading] = useState(false);
  const [submissionModalHw, setSubmissionModalHw] = useState(null);
  const [submissionText, setSubmissionText] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Homework & Assignments State
  const [homeworkList, setHomeworkList] = useState([]);

  // Learning Roadmap State (populated from real curriculum/assignments when available)
  const [learningRoadmap] = useState([]);

  const filteredHomework = homeworkList.filter(hw => {
    if (activeFilter === 'ALL') return true;
    if (activeFilter === 'PENDING') return hw.status === 'Pending';
    if (activeFilter === 'SUBMITTED') return hw.status === 'Submitted';
    if (activeFilter === 'REVIEWED') return hw.status === 'Reviewed';
    return true;
  });

  const loadHomework = async () => {
    setIsLoading(true);
    try {
      const res = await getHomeworkList({
        standard: user?.standard,
        section: user?.section
      });
      if (res && res.success && Array.isArray(res.data) && res.data.length > 0) {
        // Map backend homework with current student's submission status
        const currentStudentId = user?.studentDbId || user?.studentId || user?.id;
        const mapped = res.data.map(hw => {
          const mySub = (hw.submissions || []).find(s => 
            s.studentId === currentStudentId || 
            s.student?.userId === user?.id || 
            (user?.email && s.student?.email === user.email)
          );
          return {
            id: hw.id,
            subject: hw.subject,
            title: hw.title,
            dueDate: hw.dueDate ? new Date(hw.dueDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'No Deadline',
            teacher: hw.teacherName || hw.teacher?.name || 'Subject Faculty',
            status: mySub ? (mySub.status === 'GRADED' ? 'Reviewed' : 'Submitted') : 'Pending',
            grade: mySub?.grade || null,
            feedback: mySub?.feedback || null,
            submissionText: mySub?.submissionText || '',
            description: hw.description
          };
        });
        setHomeworkList(mapped);
      } else {
        setHomeworkList([]);
      }
    } catch (err) {
      console.warn('Could not load online homework:', err);
      setHomeworkList([]);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadHomework();
  }, [user]);

  const handleSubmitSolution = async (e) => {
    e.preventDefault();
    if (!submissionModalHw) return;
    if (!submissionText.trim()) {
      toast.error('Please enter your homework submission answer or link');
      return;
    }

    setIsSubmitting(true);
    try {
      // If it is a real DB homework (UUID)
      if (submissionModalHw.id.length > 10) {
        await submitHomework(submissionModalHw.id, {
          submissionText: submissionText.trim()
        });
      }
      toast.success(`Homework for ${submissionModalHw.subject} submitted successfully!`);
      setHomeworkList(prev => prev.map(hw => 
        hw.id === submissionModalHw.id 
          ? { ...hw, status: 'Submitted', submissionText } 
          : hw
      ));
      setSubmissionModalHw(null);
      setSubmissionText('');
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to submit homework');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[#1F2937] flex flex-col lg:flex-row font-sans">
      <Sidebar />

      <main className="flex-1 min-w-0 bg-[var(--bg)] p-4 sm:p-6 lg:p-8 overflow-y-auto pb-24 lg:pb-8">
        <div className="max-w-7xl mx-auto space-y-6">

            {/* Premium Header Banner */}
            <div className="bg-white rounded-2xl p-4 sm:p-5 md:p-6 text-[#1F2937] shadow-subtle border border-[#E4E2DA]">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 relative z-10">
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[var(--accent-soft)] border border-[var(--accent)]/20 text-[var(--accent)] text-[10px] sm:text-xs font-bold tracking-wider uppercase">
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>Academic Success Hub</span>
                  </div>
                  <h1 className="text-lg sm:text-xl md:text-2xl font-black tracking-tight text-[#1F2937] leading-tight break-words">
                    Homework & Learning Map
                  </h1>
                  <p className="text-xs sm:text-sm text-[#5B6676] max-w-2xl font-normal leading-relaxed break-words">
                    Track daily homework assignments, project deadlines, and yearly competency milestones for {studentName}.
                  </p>
                </div>

                <div className="flex items-center gap-3 pt-2 sm:pt-0 shrink-0">
                  <span className="w-full sm:w-auto px-3.5 py-2 rounded-xl bg-[#EAF4EF] text-[#2F7D5B] border border-[#2F7D5B]/20 text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs">
                    <CheckCircle className="w-4 h-4 text-[#2F7D5B]" />
                    <span>3 Tasks Completed</span>
                  </span>
                </div>
              </div>
            </div>

            {/* Main Content Layout */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 animate-fadeIn">

              {/* Left Column (7 cols): Current Homework & Tasks */}
              <div className="lg:col-span-7 bg-white rounded-3xl p-6 border border-slate-200 shadow-sm space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
                  <div className="flex items-center gap-2">
                    <FileText className="w-5 h-5 text-indigo-900" />
                    <div>
                      <h3 className="font-extrabold text-slate-900 text-base">Current Homework & Assignments</h3>
                      <p className="text-xs text-slate-400 font-semibold">Active tasks assigned by subject teachers</p>
                    </div>
                  </div>

                  {/* Filter Pills */}
                  <div className="flex items-center gap-1.5 overflow-x-auto">
                    {['ALL', 'PENDING', 'SUBMITTED', 'REVIEWED'].map((filterKey) => (
                      <button
                        key={filterKey}
                        onClick={() => setActiveFilter(filterKey)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-extrabold transition-all whitespace-nowrap ${
                          activeFilter === filterKey
                            ? 'bg-indigo-900 text-white shadow-sm'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {filterKey === 'ALL' && 'All'}
                        {filterKey === 'PENDING' && 'Pending'}
                        {filterKey === 'SUBMITTED' && 'Submitted'}
                        {filterKey === 'REVIEWED' && 'Reviewed'}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredHomework.length === 0 ? (
                  <div className="p-8 text-center bg-slate-50 rounded-2xl border border-slate-200 text-slate-500">
                    <p className="text-sm font-bold">No assignments found for this filter.</p>
                  </div>
                ) : (
                  <div className="space-y-3.5">
                    {filteredHomework.map((hw) => (
                      <div
                        key={hw.id}
                        className="p-5 rounded-2xl bg-slate-50 border border-slate-200 hover:border-indigo-300 transition-all space-y-3.5"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="space-y-1">
                            <span className="px-2.5 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-indigo-100 text-indigo-900 border border-indigo-200">
                              {hw.subject}
                            </span>
                            <h4 className="font-black text-slate-900 text-sm mt-1">{hw.title}</h4>
                            <p className="text-xs text-slate-600 leading-relaxed">{hw.description}</p>
                          </div>
                          <span
                            className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider whitespace-nowrap border shrink-0 ${
                              hw.status === 'Reviewed'
                                ? 'bg-purple-100 text-purple-900 border-purple-300'
                                : hw.status === 'Submitted'
                                ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                                : 'bg-amber-100 text-amber-900 border-amber-300'
                            }`}
                          >
                            {hw.status}
                          </span>
                        </div>

                        {/* If reviewed with grade and teacher feedback */}
                        {hw.grade && (
                          <div className="p-3 bg-purple-50/70 border border-purple-200 rounded-xl space-y-1">
                            <div className="flex items-center justify-between text-xs font-bold text-purple-950">
                              <span className="flex items-center gap-1">
                                <Award className="w-3.5 h-3.5 text-purple-700" />
                                Teacher Grade: <strong>{hw.grade}</strong>
                              </span>
                              <span className="text-[10px] uppercase font-black text-purple-700">Reviewed</span>
                            </div>
                            {hw.feedback && (
                              <p className="text-xs text-purple-900 italic">
                                "{hw.feedback}"
                              </p>
                            )}
                          </div>
                        )}

                        {/* If student submitted solution */}
                        {hw.submissionText && hw.status === 'Submitted' && (
                          <div className="p-2.5 bg-slate-100 rounded-xl border border-slate-200 text-xs text-slate-700">
                            <span className="font-bold text-slate-900 block text-[11px] mb-0.5">Your Submission:</span>
                            <p className="italic text-slate-600 line-clamp-2">"{hw.submissionText}"</p>
                          </div>
                        )}

                        <div className="flex flex-col sm:flex-row sm:items-center justify-between text-xs pt-2.5 border-t border-slate-200/80 gap-2 text-slate-500">
                          <span className="flex items-center gap-1 font-medium">
                            <Clock className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                            Due: <strong className="text-slate-800 font-bold">{hw.dueDate}</strong>
                          </span>

                          <div className="flex items-center gap-3">
                            <span className="text-[11px] font-semibold text-slate-500">
                              Faculty: <strong className="text-slate-700">{hw.teacher}</strong>
                            </span>
                            <button
                              onClick={() => {
                                setSubmissionModalHw(hw);
                                setSubmissionText(hw.submissionText || '');
                              }}
                              className="px-3 py-1.5 rounded-xl bg-indigo-900 hover:bg-indigo-800 text-white font-black text-[11px] transition-all flex items-center gap-1.5 shadow-xs"
                            >
                              <Send className="w-3 h-3" />
                              <span>{hw.status === 'Pending' ? 'Submit Solution' : 'Edit Submission'}</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Right Column (5 cols): Yearly Learning Roadmap Milestones */}
              <div className="lg:col-span-5 bg-white rounded-3xl p-6 border border-slate-200 shadow-sm space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2">
                    <Target className="w-5 h-5 text-indigo-900" />
                    <h3 className="font-extrabold text-slate-900 text-base">Learning Roadmap (2026-27)</h3>
                  </div>
                  <span className="text-xs font-bold text-emerald-600 flex items-center gap-1">
                    <TrendingUp className="w-3.5 h-3.5" /> On Track
                  </span>
                </div>

                <div className="space-y-4">
                  {learningRoadmap.length === 0 ? (
                    <div className="text-center py-8 px-4 bg-slate-50 rounded-2xl border border-dashed border-slate-200 text-xs text-slate-500">
                      No learning roadmap milestones published yet.
                    </div>
                  ) : learningRoadmap.map((item, index) => (
                    <div key={item.id} className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="w-5 h-5 rounded-full bg-indigo-900 text-white text-[10px] font-black flex items-center justify-center shrink-0">
                              {index + 1}
                            </span>
                            <span className="text-[11px] font-bold text-indigo-900">{item.subject}</span>
                          </div>
                          <h4 className="font-bold text-slate-900 text-xs mt-1">{item.title}</h4>
                        </div>
                        <span className="text-xs font-black text-indigo-900 font-mono">{item.progress}%</span>
                      </div>

                      {/* Progress Bar */}
                      <div className="w-full bg-slate-200 h-2 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${
                            item.progress === 100
                              ? 'bg-emerald-500'
                              : item.progress > 50
                              ? 'bg-indigo-600'
                              : 'bg-amber-500'
                          }`}
                          style={{ width: `${item.progress}%` }}
                        />
                      </div>

                      <div className="flex items-center justify-between text-[11px] pt-1">
                        <span className="text-slate-500">Target: {item.targetDate}</span>
                        <div className="flex items-center gap-1">
                          {item.badges.map((b, bIdx) => (
                            <span key={bIdx} className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[9px] font-black flex items-center gap-0.5">
                              <Star className="w-2.5 h-2.5 fill-amber-500 text-amber-500" />
                              {b}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

            </div>

          </div>
        </main>

        {/* Submit Homework Solution Modal */}
        {submissionModalHw && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fadeIn">
            <div className="bg-white rounded-3xl p-6 md:p-8 max-w-lg w-full shadow-2xl border border-slate-200 space-y-5 animate-scaleUp">
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <div>
                  <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-indigo-100 text-indigo-900">
                    {submissionModalHw.subject}
                  </span>
                  <h3 className="font-extrabold text-slate-900 text-lg mt-1">Submit Assignment Solution</h3>
                </div>
                <button
                  onClick={() => setSubmissionModalHw(null)}
                  className="p-2 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200/80 space-y-1">
                <h4 className="font-bold text-slate-900 text-sm">{submissionModalHw.title}</h4>
                <p className="text-xs text-slate-600">{submissionModalHw.description}</p>
                <div className="text-[11px] text-slate-500 pt-1 flex items-center justify-between">
                  <span>Faculty: <strong>{submissionModalHw.teacher}</strong></span>
                  <span>Due: <strong>{submissionModalHw.dueDate}</strong></span>
                </div>
              </div>

              <form onSubmit={handleSubmitSolution} className="space-y-4">
                <div>
                  <label className="block text-xs font-black uppercase tracking-wider text-slate-700 mb-1">
                    Your Response / Answers / Notes / Google Drive Link
                  </label>
                  <textarea
                    rows={5}
                    value={submissionText}
                    onChange={(e) => setSubmissionText(e.target.value)}
                    placeholder="Type your complete solution, exercise steps, or paste your presentation/document link here..."
                    className="w-full px-3.5 py-3 rounded-2xl border border-slate-200 text-sm focus:outline-hidden focus:ring-2 focus:ring-indigo-500 bg-slate-50/50"
                    required
                  />
                </div>

                <div className="flex items-center justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setSubmissionModalHw(null)}
                    className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-600 font-bold text-xs hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="px-5 py-2.5 rounded-xl bg-indigo-900 hover:bg-indigo-800 text-white font-black text-xs shadow-md transition-all flex items-center gap-2 disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{isSubmitting ? 'Submitting...' : 'Confirm Submission'}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
    </div>
  );
}
