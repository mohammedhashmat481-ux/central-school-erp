import React, { useState, useEffect, useMemo } from 'react';
import Sidebar from '../../components/ui/Sidebar';
import { useAuth } from '../../context/AuthContext';
import { getMyStudentMarks } from '../../services/authService';
import { clearApiCache } from '../../services/api';
import ReportCardRenderer from '../../components/examination/ReportCardTemplates';
import {
  Award,
  RefreshCw,
  FileText,
  TrendingUp,
  Printer,
  BarChart3,
  BookOpen,
  Calendar,
  Sparkles,
  CheckCircle2,
  ArrowUpRight,
  ArrowDownRight,
  Minus,
  Layers
} from 'lucide-react';

const EXAM_PALETTE = [
  { bar: '#64748B', bg: 'bg-slate-500', soft: 'bg-slate-100 text-slate-700 border-slate-200' },
  { bar: '#0EA5E9', bg: 'bg-sky-500', soft: 'bg-sky-50 text-sky-700 border-sky-200' },
  { bar: '#2563EB', bg: 'bg-blue-600', soft: 'bg-blue-50 text-blue-700 border-blue-200' },
  { bar: '#059669', bg: 'bg-emerald-600', soft: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  { bar: '#7C3AED', bg: 'bg-violet-600', soft: 'bg-violet-50 text-violet-700 border-violet-200' }
];

const getShortExamLabel = (exam) => {
  if (exam?.examTypeName && exam.examTypeName.length <= 14) return exam.examTypeName;
  const name = exam?.examName || '';
  const parenMatch = name.match(/\(([^)]+)\)/);
  if (parenMatch) return parenMatch[1];
  return name.replace(/\s*20\d{2}(-\d{2,4})?/g, '').trim().slice(0, 18) || 'Exam';
};

const getPctGrade = (pct) => {
  if (pct >= 90) return 'A+';
  if (pct >= 80) return 'A';
  if (pct >= 70) return 'B+';
  if (pct >= 60) return 'B';
  if (pct >= 50) return 'C';
  if (pct >= 35) return 'D';
  return 'F';
};

/**
 * Interactive SVG + HTML Exam-to-Exam Overall Performance Comparison Chart
 */
const ExamTrendChart = React.memo(({ exams }) => {
  const [hoveredIdx, setHoveredIdx] = useState(exams.length > 0 ? exams.length - 1 : 0);

  useEffect(() => {
    if (exams.length > 0) setHoveredIdx(exams.length - 1);
  }, [exams.length]);

  if (!exams || exams.length === 0) return null;

  const activeExam = exams[Math.min(hoveredIdx, exams.length - 1)] || exams[exams.length - 1];
  const firstPct = exams[0]?.percentage ?? 0;
  const lastPct = exams[exams.length - 1]?.percentage ?? 0;
  const prevPct = exams.length >= 2 ? exams[exams.length - 2]?.percentage ?? lastPct : lastPct;
  const overallDelta = Number((lastPct - firstPct).toFixed(1));
  const recentDelta = Number((lastPct - prevPct).toFixed(1));

  // Responsive SVG geometry
  const vbWidth = 640;
  const vbHeight = 220;
  const padLeft = 42;
  const padRight = 24;
  const padTop = 24;
  const padBottom = 38;
  const plotW = vbWidth - padLeft - padRight;
  const plotH = vbHeight - padTop - padBottom;
  const count = exams.length;
  const stepX = count > 1 ? plotW / count : plotW;

  const toY = (pct) => padTop + plotH - (Math.max(0, Math.min(100, pct)) / 100) * plotH;
  const points = exams.map((ex, idx) => {
    const cx = count === 1 ? padLeft + plotW / 2 : padLeft + stepX * idx + stepX / 2;
    return {
      idx,
      cx,
      yStudent: toY(ex.percentage),
      yAvg: toY(ex.classAveragePercent ?? ex.percentage),
      ex
    };
  });

  const studentLine = points.map((p) => `${p.cx},${p.yStudent}`).join(' ');
  const avgLine = points.map((p) => `${p.cx},${p.yAvg}`).join(' ');
  const areaPath = points.length > 1
    ? `M ${points[0].cx},${padTop + plotH} L ${points.map(p => `${p.cx},${p.yStudent}`).join(' L ')} L ${points[points.length - 1].cx},${padTop + plotH} Z`
    : '';

  return (
    <div className="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200 shadow-sm space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-700 border border-blue-200 flex items-center justify-center shrink-0">
            <TrendingUp className="w-4.5 h-4.5" />
          </div>
          <div>
            <h3 className="font-extrabold text-slate-900 text-base">
              Overall Exam Progression Graph
            </h3>
            <p className="text-xs text-slate-500">
              Your score (%) compared against class average across all published exams
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {exams.length >= 2 && (
            <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold border ${
              recentDelta >= 0
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-amber-50 text-amber-700 border-amber-200'
            }`}>
              {recentDelta > 0 ? <ArrowUpRight className="w-3.5 h-3.5" /> : recentDelta < 0 ? <ArrowDownRight className="w-3.5 h-3.5" /> : <Minus className="w-3.5 h-3.5" />}
              <span>{recentDelta > 0 ? `+${recentDelta}%` : `${recentDelta}%`} vs previous exam</span>
            </span>
          )}
          {exams.length >= 2 && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
              Net Growth: {overallDelta >= 0 ? `+${overallDelta}%` : `${overallDelta}%`}
            </span>
          )}
        </div>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
            <span className="w-3 h-3 rounded bg-blue-600 inline-block" />
            Your Score (%)
          </span>
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-500">
            <span className="w-4 h-0.5 border-t-2 border-dashed border-amber-500 inline-block" />
            Class Average (%)
          </span>
        </div>
        {activeExam && (
          <div className="text-xs font-semibold text-slate-700 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200">
            <span className="text-slate-900 font-bold">{getShortExamLabel(activeExam)}:</span>{' '}
            <strong className="text-blue-700">{activeExam.percentage}%</strong> ({activeExam.totalMarks}/{activeExam.totalMaxMarks})
            {activeExam.rank ? ` • Rank #${activeExam.rank}` : ''} • Class Avg: <strong>{activeExam.classAveragePercent}%</strong>
          </div>
        )}
      </div>

      {/* SVG Chart */}
      <div className="w-full overflow-x-auto">
        <svg viewBox={`0 0 ${vbWidth} ${vbHeight}`} className="w-full h-56 min-w-[300px]" role="img" aria-label="Exam score comparison chart">
          <defs>
            <linearGradient id="studentScoreGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#2563EB" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#2563EB" stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {/* Horizontal Grid Lines (0, 25, 50, 75, 100) */}
          {[0, 25, 50, 75, 100].map((tick) => {
            const y = toY(tick);
            return (
              <g key={tick}>
                <line x1={padLeft} y1={y} x2={vbWidth - padRight} y2={y} stroke="#E2E8F0" strokeWidth="1" strokeDasharray={tick === 0 ? '' : '3 3'} />
                <text x={padLeft - 8} y={y + 4} textAnchor="end" fontSize="10" fill="#64748B" fontWeight="600">
                  {tick}%
                </text>
              </g>
            );
          })}

          {/* Student Trend Area */}
          {areaPath && <path d={areaPath} fill="url(#studentScoreGrad)" />}

          {/* Student Bars + Class Average Bars */}
          {points.map((p) => {
            const barW = Math.min(34, Math.max(18, stepX * 0.24));
            const base = padTop + plotH;
            const stuH = Math.max(2, base - p.yStudent);
            const avgH = Math.max(2, base - p.yAvg);
            const isActive = p.idx === hoveredIdx;
            return (
              <g
                key={p.ex.examNameId || p.idx}
                className="cursor-pointer"
                onMouseEnter={() => setHoveredIdx(p.idx)}
                onClick={() => setHoveredIdx(p.idx)}
              >
                {/* Class Avg Bar */}
                <rect
                  x={p.cx + 2}
                  y={p.yAvg}
                  width={barW}
                  height={avgH}
                  rx="4"
                  fill="#F59E0B"
                  fillOpacity="0.30"
                  stroke="#F59E0B"
                  strokeWidth="1"
                />
                {/* Student Score Bar */}
                <rect
                  x={p.cx - barW - 2}
                  y={p.yStudent}
                  width={barW}
                  height={stuH}
                  rx="4"
                  fill={isActive ? '#1D4ED8' : '#3B82F6'}
                  fillOpacity={isActive ? '0.95' : '0.82'}
                />
                <text x={p.cx - barW / 2 - 2} y={Math.max(12, p.yStudent - 6)} textAnchor="middle" fontSize="10" fontWeight="800" fill="#1E3A8A">
                  {p.ex.percentage}%
                </text>
                <text x={p.cx + barW / 2 + 2} y={Math.max(12, p.yAvg - 6)} textAnchor="middle" fontSize="9" fontWeight="700" fill="#B45309">
                  {p.ex.classAveragePercent}%
                </text>
                <text x={p.cx} y={vbHeight - 14} textAnchor="middle" fontSize="11" fontWeight={isActive ? '800' : '600'} fill={isActive ? '#0F172A' : '#475569'}>
                  {getShortExamLabel(p.ex)}
                </text>
              </g>
            );
          })}

          {/* Lines & Dots */}
          {points.length > 1 && (
            <>
              <polyline fill="none" stroke="#D97706" strokeWidth="2" strokeDasharray="5 4" points={avgLine} />
              <polyline fill="none" stroke="#1D4ED8" strokeWidth="2.5" points={studentLine} />
            </>
          )}
          {points.map((p) => (
            <circle
              key={`dot-${p.idx}`}
              cx={p.cx}
              cy={p.yStudent}
              r={p.idx === hoveredIdx ? 5 : 3.5}
              fill="#FFFFFF"
              stroke="#1D4ED8"
              strokeWidth="2.5"
            />
          ))}
        </svg>
      </div>
    </div>
  );
});

/**
 * Subject-Wise Comparison Across All Exams (Grouped Vertical Column SVG Graph)
 */
const SubjectComparisonChart = React.memo(({ exams }) => {
  const [selectedSubject, setSelectedSubject] = useState('ALL');
  const [hoveredKey, setHoveredKey] = useState(null);

  const subjectSeries = useMemo(() => {
    const map = {};
    exams.forEach((ex, exIdx) => {
      const shortName = getShortExamLabel(ex);
      (ex.subjects || []).forEach((s) => {
        const name = s.subjectName || s.subject || 'Subject';
        const max = Number(s.maxMarks || 100);
        const min = Number(s.minMarks ?? 35);
        const obt = s.isAbsent ? 0 : Number(s.marksObtained || 0);
        const pct = max > 0 ? Number(((obt / max) * 100).toFixed(1)) : 0;
        const isFail = Boolean(s.isAbsent) || s.isPassed === false || obt < min;
        if (!map[name]) map[name] = { subject: name, entries: [] };
        map[name].entries.push({
          examIdx: exIdx,
          examLabel: shortName,
          examName: ex.examName,
          obtained: obt,
          maxMarks: max,
          minMarks: min,
          isAbsent: Boolean(s.isAbsent),
          isFail,
          pct,
          grade: s.grade || getPctGrade(pct)
        });
      });
    });
    return Object.values(map);
  }, [exams]);

  if (!exams || exams.length === 0 || subjectSeries.length === 0) return null;

  const visibleSubjects = selectedSubject === 'ALL'
    ? subjectSeries
    : subjectSeries.filter(s => s.subject === selectedSubject);

  const vbWidth = Math.max(660, visibleSubjects.length * Math.max(96, exams.length * 28 + 38));
  const vbHeight = 250;
  const padLeft = 44;
  const padRight = 20;
  const padTop = 26;
  const padBottom = 46;
  const plotW = vbWidth - padLeft - padRight;
  const plotH = vbHeight - padTop - padBottom;
  const groupW = plotW / Math.max(1, visibleSubjects.length);

  // Active hovered entry details
  let activeInfo = null;
  if (hoveredKey) {
    const [subIdxStr, exIdxStr] = hoveredKey.split(':');
    const sub = visibleSubjects[Number(subIdxStr)];
    const ent = sub?.entries.find(e => e.examIdx === Number(exIdxStr));
    if (sub && ent) activeInfo = { subject: sub.subject, ...ent };
  }

  return (
    <div className="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200 shadow-sm space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center justify-center shrink-0">
            <BarChart3 className="w-4.5 h-4.5" />
          </div>
          <div>
            <h3 className="font-extrabold text-slate-900 text-base">
              Subject-Wise Comparison Graph Across Exams
            </h3>
            <p className="text-xs text-slate-500">
              Visual column graph comparing each subject across previous and latest assessments (failed scores shown in red)
            </p>
          </div>
        </div>

        <select
          value={selectedSubject}
          onChange={(e) => { setSelectedSubject(e.target.value); setHoveredKey(null); }}
          className="px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-800 outline-none"
        >
          <option value="ALL">All Subjects ({subjectSeries.length})</option>
          {subjectSeries.map(s => (
            <option key={s.subject} value={s.subject}>{s.subject}</option>
          ))}
        </select>
      </div>

      {/* Exam Color Legend + Active Bar Readout */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {exams.map((ex, idx) => {
            const pal = EXAM_PALETTE[idx % EXAM_PALETTE.length];
            return (
              <span key={ex.examNameId || idx} className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border ${pal.soft}`}>
                <span className={`w-2.5 h-2.5 rounded-full ${pal.bg}`} />
                {getShortExamLabel(ex)} ({ex.percentage}%)
              </span>
            );
          })}
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border bg-rose-50 text-rose-700 border-rose-200">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-600" />
            Failed Subject Score
          </span>
        </div>

        {activeInfo && (
          <div className="text-xs font-bold px-3 py-1 rounded-xl bg-slate-100 text-slate-800 border border-slate-200">
            {activeInfo.subject} ({activeInfo.examLabel}):{' '}
            <span className={activeInfo.isFail ? 'text-rose-700 font-black' : 'text-blue-800 font-black'}>
              {activeInfo.isAbsent ? 'AB' : `${activeInfo.obtained}/${activeInfo.maxMarks}`} ({activeInfo.pct}%) {activeInfo.isFail ? '• FAIL' : `• ${activeInfo.grade}`}
            </span>
          </div>
        )}
      </div>

      {/* Grouped Vertical Column SVG Chart */}
      <div className="w-full overflow-x-auto">
        <svg viewBox={`0 0 ${vbWidth} ${vbHeight}`} className="w-full min-w-[560px] h-64 select-none" role="img" aria-label="Subject-wise comparison graph across exams">
          {[0, 25, 50, 75, 100].map((tick) => {
            const y = padTop + plotH - (tick / 100) * plotH;
            return (
              <g key={tick}>
                <line x1={padLeft} y1={y} x2={vbWidth - padRight} y2={y} stroke={tick === 0 ? '#CBD5E1' : '#E2E8F0'} strokeDasharray={tick === 0 ? undefined : '4 4'} />
                <text x={padLeft - 8} y={y + 4} textAnchor="end" fontSize="10" fontWeight="600" fill="#64748B">{tick}%</text>
              </g>
            );
          })}

          {visibleSubjects.map((sub, subIdx) => {
            const gx = padLeft + subIdx * groupW;
            const totalBars = Math.max(1, exams.length);
            const innerW = Math.min(groupW * 0.72, totalBars * 30);
            const barW = Math.max(10, Math.min(26, (innerW - (totalBars - 1) * 4) / totalBars));
            const startX = gx + (groupW - (totalBars * barW + (totalBars - 1) * 4)) / 2;

            return (
              <g key={sub.subject}>
                {subIdx > 0 && (
                  <line x1={gx} y1={padTop} x2={gx} y2={padTop + plotH} stroke="#F1F5F9" />
                )}
                {exams.map((ex, exIdx) => {
                  const ent = sub.entries.find(e => e.examIdx === exIdx);
                  if (!ent) return null;
                  const bx = startX + exIdx * (barW + 4);
                  const bh = Math.max(3, (Math.min(100, ent.pct) / 100) * plotH);
                  const by = padTop + plotH - bh;
                  const pal = EXAM_PALETTE[exIdx % EXAM_PALETTE.length];
                  const fillColor = ent.isFail ? '#DC2626' : pal.bar;
                  const k = `${subIdx}:${exIdx}`;
                  const isActive = hoveredKey === k;

                  return (
                    <g
                      key={k}
                      className="cursor-pointer"
                      onMouseEnter={() => setHoveredKey(k)}
                      onClick={() => setHoveredKey(k)}
                    >
                      <rect
                        x={bx}
                        y={by}
                        width={barW}
                        height={bh}
                        rx="4"
                        fill={fillColor}
                        fillOpacity={isActive ? '1' : '0.88'}
                        stroke={isActive ? '#0F172A' : 'none'}
                        strokeWidth="1.5"
                      />
                      <text
                        x={bx + barW / 2}
                        y={Math.max(12, by - 5)}
                        textAnchor="middle"
                        fontSize="9"
                        fontWeight="800"
                        fill={ent.isFail ? '#B91C1C' : '#1E293B'}
                      >
                        {ent.isAbsent ? 'AB' : `${Math.round(ent.pct)}%`}
                      </text>
                    </g>
                  );
                })}
                <text
                  x={gx + groupW / 2}
                  y={vbHeight - 16}
                  textAnchor="middle"
                  fontSize="11"
                  fontWeight="700"
                  fill="#334155"
                >
                  {sub.subject.length > 15 ? `${sub.subject.slice(0, 14)}…` : sub.subject}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
});

/**
 * Compact Subject-Wise Bar Graph Embedded Directly Inside Each Report Card
 */
const ReportCardSubjectGraph = React.memo(({ subjects }) => {
  if (!subjects || subjects.length === 0) return null;

  const vbWidth = Math.max(540, subjects.length * 88);
  const vbHeight = 168;
  const padLeft = 38;
  const padRight = 16;
  const padTop = 22;
  const padBottom = 34;
  const plotW = vbWidth - padLeft - padRight;
  const plotH = vbHeight - padTop - padBottom;
  const colW = plotW / subjects.length;
  const passLinePct = subjects[0]?.maxMarks > 0 && subjects[0]?.minMarks != null
    ? Math.round((Number(subjects[0].minMarks) / Number(subjects[0].maxMarks)) * 100)
    : 35;
  const passY = padTop + plotH - (Math.min(100, passLinePct) / 100) * plotH;

  return (
    <div className="bg-slate-50/70 rounded-2xl border border-slate-200/80 p-3.5 sm:p-4 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
          <BarChart3 className="w-3.5 h-3.5 text-indigo-700" />
          Subject-Wise Marks Graph
        </span>
        <div className="flex items-center gap-3 text-[10px] font-bold">
          <span className="inline-flex items-center gap-1 text-blue-800">
            <span className="w-2.5 h-2.5 rounded-xs bg-blue-600 inline-block" /> Passed
          </span>
          <span className="inline-flex items-center gap-1 text-rose-700">
            <span className="w-2.5 h-2.5 rounded-xs bg-rose-600 inline-block" /> Failed / Absent
          </span>
          <span className="inline-flex items-center gap-1 text-amber-700">
            <span className="w-3 border-t-2 border-dashed border-amber-600 inline-block" /> Pass Mark ({passLinePct}%)
          </span>
        </div>
      </div>

      <div className="w-full overflow-x-auto">
        <svg viewBox={`0 0 ${vbWidth} ${vbHeight}`} className="w-full min-w-[440px] h-44 select-none" role="img" aria-label="Report card subject-wise marks graph">
          {[0, 50, 100].map((tick) => {
            const y = padTop + plotH - (tick / 100) * plotH;
            return (
              <g key={tick}>
                <line x1={padLeft} y1={y} x2={vbWidth - padRight} y2={y} stroke={tick === 0 ? '#CBD5E1' : '#E2E8F0'} />
                <text x={padLeft - 6} y={y + 3} textAnchor="end" fontSize="9" fontWeight="600" fill="#64748B">{tick}%</text>
              </g>
            );
          })}

          {/* Pass Threshold Line */}
          <line x1={padLeft} y1={passY} x2={vbWidth - padRight} y2={passY} stroke="#D97706" strokeWidth="1.5" strokeDasharray="4 4" />

          {subjects.map((sub, idx) => {
            const max = Number(sub.maxMarks || 100);
            const min = Number(sub.minMarks ?? 35);
            const obt = sub.isAbsent ? 0 : Number(sub.marksObtained || 0);
            const pct = max > 0 ? Number(((obt / max) * 100).toFixed(1)) : 0;
            const isFail = Boolean(sub.isAbsent) || sub.isPassed === false || obt < min;
            const barW = Math.min(36, Math.max(18, colW * 0.45));
            const cx = padLeft + colW * (idx + 0.5);
            const bh = Math.max(3, (Math.min(100, pct) / 100) * plotH);
            const by = padTop + plotH - bh;
            const name = sub.subjectName || sub.subject || 'Subject';

            return (
              <g key={sub.id || idx}>
                <rect
                  x={cx - barW / 2}
                  y={by}
                  width={barW}
                  height={bh}
                  rx="4"
                  fill={isFail ? '#DC2626' : '#2563EB'}
                />
                <text
                  x={cx}
                  y={Math.max(11, by - 5)}
                  textAnchor="middle"
                  fontSize="9.5"
                  fontWeight="800"
                  fill={isFail ? '#B91C1C' : '#1E3A8A'}
                >
                  {sub.isAbsent ? 'AB (FAIL)' : isFail ? `${obt}/${max} FAIL` : `${obt}/${max} (${Math.round(pct)}%)`}
                </text>
                <text
                  x={cx}
                  y={vbHeight - 10}
                  textAnchor="middle"
                  fontSize="10"
                  fontWeight="700"
                  fill={isFail ? '#B91C1C' : '#334155'}
                >
                  {name.length > 13 ? `${name.slice(0, 12)}…` : name}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
});

/**
 * Official Printable Single-Exam Report Card
 */
const ExamReportCard = React.memo(({ exam, studentInfo, schoolSettings, evaluationMode, cceGrades, isCompactPrintTarget, onPrintSingle }) => {
  const schoolName = schoolSettings?.schoolName || 'Qelvora School CRM';
  const board = schoolSettings?.board || 'CBSE';
  const subjects = exam.subjects || [];
  const isPendingEval = subjects.length === 0 || exam.evaluationStatus === 'NOT_EVALUATED' || exam.result === 'PENDING';
  const hasFailedSubject = subjects.some(s => Boolean(s.isAbsent) || s.isPassed === false || Number(s.marksObtained || 0) < Number(s.minMarks ?? 35));
  const examPassed = !isPendingEval && Boolean(exam.isPassed) && !hasFailedSubject;

  return (
    <article
      className={`bg-white rounded-3xl border-2 border-slate-200/90 shadow-sm p-5 sm:p-7 space-y-5 print:border print:border-slate-300 print:shadow-none print:break-inside-avoid ${
        isCompactPrintTarget === false ? 'print:hidden' : ''
      }`}
    >
      {/* School Official Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b-2 border-slate-800 pb-4">
        <div className="flex items-center gap-3">
          {schoolSettings?.schoolLogo ? (
            <img src={schoolSettings.schoolLogo} alt={schoolName} className="w-12 h-12 rounded-xl object-contain border border-slate-200 p-1 bg-white shrink-0" />
          ) : (
            <div className="w-12 h-12 rounded-xl bg-[#172B4D] text-white font-black text-lg flex items-center justify-center shrink-0">
              {schoolName.charAt(0).toUpperCase()}
            </div>
          )}
          <div>
            <h3 className="text-base sm:text-lg font-black text-[#172B4D] uppercase tracking-tight">
              {schoolName}
            </h3>
            <p className="text-[11px] font-semibold text-slate-500">
              {board} Curriculum &bull; Academic Session {exam.academicYear || '2026-2027'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          <span className={`px-3 py-1 rounded-full text-[11px] font-black uppercase tracking-wider border ${
            isPendingEval
              ? 'bg-amber-50 text-amber-800 border-amber-200'
              : examPassed
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-rose-600 text-white border-rose-700'
          }`}>
            {isPendingEval
              ? 'PENDING • NOT EVALUATED'
              : examPassed
                ? `PASS • Grade ${exam.grade || getPctGrade(exam.percentage)}`
                : `FAILED • ${exam.grade || 'F'}`}
          </span>
          <button
            type="button"
            onClick={() => onPrintSingle(exam.examNameId || exam.examName)}
            className="print:hidden inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs transition-colors cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print Card</span>
          </button>
        </div>
      </div>

      {/* Report Card Title + Date */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-50 p-3.5 rounded-2xl border border-slate-200/80">
        <div>
          <span className="text-[10px] font-black uppercase tracking-widest text-blue-700 block">
            Official Progress Report Card &bull; {exam.examTypeName || 'Assessment'}
          </span>
          <h4 className="text-base sm:text-lg font-black text-slate-900">{exam.examName}</h4>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 font-semibold">
          {exam.startDate && (
            <span className="inline-flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5 text-slate-400" />
              {exam.startDate}{exam.endDate ? ` to ${exam.endDate}` : ''}
            </span>
          )}
          <span className="px-2.5 py-0.5 rounded-lg bg-white border border-slate-200 text-slate-700">
            Class Avg: <strong>{exam.classAveragePercent}%</strong>
          </span>
        </div>
      </div>

      {/* Student Metadata Row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50/60 p-3.5 rounded-xl border border-slate-200/70">
        <div>
          <span className="text-[10px] uppercase font-bold text-slate-400 block">Student</span>
          <strong className="text-slate-900">{studentInfo?.name || 'Student'}</strong>
        </div>
        <div>
          <span className="text-[10px] uppercase font-bold text-slate-400 block">Admission / ID</span>
          <strong className="text-slate-900">{studentInfo?.studentId || studentInfo?.id || 'Enrolled'}</strong>
        </div>
        <div>
          <span className="text-[10px] uppercase font-bold text-slate-400 block">Class & Roll</span>
          <strong className="text-slate-900">{studentInfo?.standard || '10th'}-{studentInfo?.section || 'A'} &bull; #{studentInfo?.rollNumber || '01'}</strong>
        </div>
        <div>
          <span className="text-[10px] uppercase font-bold text-slate-400 block">Standing / Rank</span>
          <strong className="text-indigo-700">
            {evaluationMode === 'GRADE_ONLY' || !exam.rank
              ? `Grade ${exam.grade || getPctGrade(exam.percentage)}`
              : `Rank #${exam.rank}${exam.totalStudents ? ` of ${exam.totalStudents}` : ''}`}
          </strong>
        </div>
      </div>

      {/* Marks Table (Failed subjects highlighted in Red) */}
      <div className="overflow-x-auto rounded-2xl border border-slate-200">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-[#172B4D] text-white uppercase text-[10px] font-black tracking-wider">
              <th className="p-3">Subject</th>
              <th className="p-3 text-center">Max</th>
              <th className="p-3 text-center">Pass</th>
              <th className="p-3 text-center">Obtained</th>
              <th className="p-3 text-center">%</th>
              <th className="p-3 text-center">Grade</th>
              <th className="p-3 text-center">Result</th>
              <th className="p-3">Remarks</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 font-medium text-slate-800">
            {subjects.map((sub, idx) => {
              const obt = sub.isAbsent ? 0 : Number(sub.marksObtained || 0);
              const max = Number(sub.maxMarks || 100);
              const min = Number(sub.minMarks ?? 35);
              const isFail = Boolean(sub.isAbsent) || sub.isPassed === false || obt < min;
              const pct = max > 0 ? ((obt / max) * 100).toFixed(1) : '0.0';
              const grade = sub.grade || getPctGrade(Number(pct));
              return (
                <tr key={sub.id || idx} className={isFail ? 'bg-rose-50/90 hover:bg-rose-100/80' : 'hover:bg-slate-50/70'}>
                  <td className={`p-3 font-bold ${isFail ? 'text-rose-800' : 'text-slate-900'}`}>{sub.subjectName || sub.subject}</td>
                  <td className="p-3 text-center text-slate-500">{max}</td>
                  <td className="p-3 text-center text-slate-500">{min}</td>
                  <td className={`p-3 text-center font-black ${isFail ? 'text-rose-700' : 'text-blue-900'}`}>{sub.isAbsent ? 'AB' : obt}</td>
                  <td className={`p-3 text-center font-bold ${isFail ? 'text-rose-700' : 'text-slate-700'}`}>{sub.isAbsent ? '—' : `${pct}%`}</td>
                  <td className={`p-3 text-center font-black ${isFail ? 'text-rose-700' : 'text-indigo-700'}`}>{sub.isAbsent ? 'F' : grade}</td>
                  <td className="p-3 text-center">
                    <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black ${
                      isFail ? 'bg-rose-600 text-white' : 'bg-emerald-100 text-emerald-800'
                    }`}>
                      {sub.isAbsent ? 'ABSENT (FAIL)' : isFail ? 'FAILED' : 'PASS'}
                    </span>
                  </td>
                  <td className={`p-3 italic ${isFail ? 'text-rose-700 font-semibold' : 'text-slate-600'}`}>
                    {sub.remarks || (isFail ? 'Needs immediate academic attention.' : 'Good academic effort.')}
                  </td>
                </tr>
              );
            })}
            <tr className="bg-slate-100 font-black text-slate-900 border-t-2 border-slate-300">
              <td className="p-3 uppercase text-[11px]">Grand Total</td>
              <td className="p-3 text-center">{exam.totalMaxMarks}</td>
              <td className="p-3 text-center">—</td>
              <td className="p-3 text-center text-blue-900 text-sm">{exam.totalMarks}</td>
              <td className={`p-3 text-center text-sm ${isPendingEval ? 'text-amber-700' : examPassed ? 'text-emerald-700' : 'text-rose-700'}`}>{exam.percentage}%</td>
              <td className="p-3 text-center text-indigo-800">{isPendingEval ? 'N/A' : (exam.grade || getPctGrade(exam.percentage))}</td>
              <td className="p-3 text-center">
                <span className={`px-2.5 py-0.5 rounded text-[10px] font-black ${
                  isPendingEval ? 'bg-amber-100 text-amber-800' : examPassed ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
                }`}>
                  {isPendingEval ? 'PENDING' : examPassed ? 'PASS' : 'FAILED'}
                </span>
              </td>
              <td className="p-3 text-slate-600 font-semibold">{exam.remark || (isPendingEval ? 'Marks not yet entered' : 'Evaluated & Verified')}</td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* Subject-Wise Visual Marks Graph Inside the Report Card */}
      <ReportCardSubjectGraph subjects={subjects} />

      {/* Optional CCE Skills Strip */}
      {cceGrades && cceGrades.length > 0 && (
        <div className="pt-2 border-t border-slate-100">
          <p className="text-[10px] font-black uppercase tracking-wider text-slate-500 mb-2">
            Co-Scholastic & CCE Assessment Highlights
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {cceGrades.slice(0, 6).map((c) => (
              <div key={c.id || c.skillName} className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-700 truncate">{c.skillName}</span>
                <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 font-black text-[11px] shrink-0">{c.grade}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Signatures */}
      <div className="grid grid-cols-3 gap-4 pt-4 border-t border-dashed border-slate-200 text-center text-[11px] text-slate-500 font-semibold">
        <div>
          <div className="h-6" />
          <div className="border-t border-slate-300 pt-1">Class Teacher</div>
        </div>
        <div>
          <div className="h-6" />
          <div className="border-t border-slate-300 pt-1">Parent / Guardian</div>
        </div>
        <div>
          <div className="h-6" />
          <div className="border-t border-slate-300 pt-1">Principal / Controller</div>
        </div>
      </div>
    </article>
  );
});

export default function StudentExaminationPage() {
  const { user } = useAuth();
  const [myMarksData, setMyMarksData] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [selectedExamId, setSelectedExamId] = useState('ALL');
  const [activeSection, setActiveSection] = useState('all'); // 'all' | 'cards' | 'graphs' | 'breakdown'
  const [printingExamId, setPrintingExamId] = useState(null);

  const loadStudentMarks = async (forceRefresh = false) => {
    setIsLoading(true);
    try {
      if (forceRefresh) clearApiCache('examination/my-marks');
      const res = await getMyStudentMarks();
      if (res && (res.success || res.status)) {
        setMyMarksData(res);
      }
    } catch (err) {
      console.warn('Could not load student marks:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadStudentMarks();
  }, []);

  const handlePrintAll = () => {
    setPrintingExamId(null);
    setTimeout(() => window.print(), 60);
  };

  const handlePrintSingle = (examId) => {
    setPrintingExamId(examId);
    setTimeout(() => {
      window.print();
      setTimeout(() => setPrintingExamId(null), 400);
    }, 60);
  };

  const examsList = useMemo(() => myMarksData?.data?.exams || [], [myMarksData]);
  const cceGrades = useMemo(() => myMarksData?.data?.cceGrades || [], [myMarksData]);
  const onlineExams = useMemo(() => myMarksData?.data?.onlineExams || [], [myMarksData]);
  const schoolSettings = myMarksData?.data?.schoolSettings || null;

  const allMarks = useMemo(() => {
    if (examsList.length > 0) {
      return examsList.flatMap(e => (e.subjects || []).map(s => ({
        id: s.id,
        examNameId: e.examNameId || s.examNameId || e.id,
        subject: s.subjectName || s.subject,
        examName: e.examName,
        maxMarks: s.maxMarks,
        minMarks: s.minMarks,
        marksObtained: s.marksObtained,
        isAbsent: s.isAbsent,
        isPassed: s.isPassed,
        remarks: s.remarks,
        grade: s.grade
      })));
    }
    return myMarksData?.marks || [];
  }, [examsList, myMarksData]);

  const filteredExams = useMemo(() => {
    if (selectedExamId === 'ALL') return examsList;
    return examsList.filter(ex => String(ex.examNameId || ex.id) === String(selectedExamId) || ex.examName === selectedExamId);
  }, [examsList, selectedExamId]);

  const displayMarks = useMemo(() => {
    if (selectedExamId === 'ALL') return allMarks;
    return allMarks.filter(m => String(m.examNameId) === String(selectedExamId) || m.examName === selectedExamId);
  }, [allMarks, selectedExamId]);

  const overallSummary = myMarksData?.data?.overallSummary || myMarksData?.overallSummary;
  const activeExamObj = selectedExamId !== 'ALL' ? filteredExams[0] : null;
  const hasAnyMarks = activeExamObj ? ((activeExamObj.subjects?.length || 0) > 0) : (displayMarks.length > 0);
  const currentRank = activeExamObj ? (activeExamObj.rank ?? null) : (overallSummary?.rank ?? null);
  const totalObtained = displayMarks.reduce((sum, m) => sum + (m.isAbsent ? 0 : Number(m.marksObtained || 0)), 0);
  const totalMax = displayMarks.reduce((sum, m) => sum + Number(m.maxMarks || 100), 0);
  const percentage = totalMax > 0 ? ((totalObtained / totalMax) * 100).toFixed(1) : '0.0';
  const currentGrade = !hasAnyMarks ? 'N/A' : (activeExamObj?.grade || overallSummary?.grade || getPctGrade(Number(percentage)));
  const currentStanding = !hasAnyMarks
    ? 'PENDING'
    : activeExamObj
      ? (activeExamObj.isPassed ? 'PASS' : 'FAIL')
      : (overallSummary?.finalResult || 'PENDING');
  const studentInfo = myMarksData?.data?.student || user;

  // Report Cards displayed newest-first so latest report card is prominent, while graphs stay chronological
  const reportCardsOrdered = useMemo(() => [...filteredExams].reverse(), [filteredExams]);

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[#1F2937] flex flex-col lg:flex-row font-sans">
      <div className="print:hidden">
        <Sidebar />
      </div>

      <main className="flex-1 min-w-0 bg-[var(--bg)] p-4 sm:p-6 lg:p-8 overflow-y-auto pb-24 lg:pb-8">
        <div className="max-w-7xl mx-auto space-y-6">

          {/* Premium Header Banner */}
          <div className="bg-white rounded-2xl p-4 sm:p-5 md:p-6 text-[#1F2937] shadow-subtle border border-[#E4E2DA] print:hidden">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 relative z-10">
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[var(--accent-soft)] border border-[var(--accent)]/20 text-[var(--accent)] text-[10px] sm:text-xs font-bold tracking-wider uppercase">
                  <Award className="w-3.5 h-3.5" />
                  <span>Academic Assessment Portal</span>
                </div>
                <h1 className="text-lg sm:text-xl md:text-2xl font-black tracking-tight text-[#1F2937] leading-tight break-words">
                  Examination, Report Cards &amp; Progress Analytics
                </h1>
                <p className="text-xs sm:text-sm text-[#5B6676] max-w-2xl font-normal leading-relaxed">
                  View all published exam report cards, compare performance graphs across previous assessments, and inspect subject-wise remarks.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  onClick={() => loadStudentMarks(true)}
                  disabled={isLoading}
                  className="px-4 py-2.5 bg-[#F3F1EA] hover:bg-[#E4E2DA] text-[#1F2937] font-bold text-xs rounded-xl border border-[#E4E2DA] transition-all flex items-center gap-1.5 shadow-xs active:scale-95 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
                  <span>Refresh Marks</span>
                </button>

                <button
                  onClick={handlePrintAll}
                  className="px-4 py-2.5 bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)] font-bold text-xs rounded-xl shadow-xs transition-all flex items-center gap-1.5 active:scale-95 cursor-pointer"
                >
                  <Printer className="w-4 h-4 text-white" />
                  <span>Print All Report Cards</span>
                </button>
              </div>
            </div>
          </div>

          {/* Score Summary Metrics */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 animate-fadeIn print:hidden">
            <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-2">
              <span className="text-[10px] font-black text-blue-900 uppercase tracking-wider block">Total Marks Obtained</span>
              <div className="text-3xl font-black text-slate-900">
                {totalObtained} <span className="text-lg font-medium text-slate-400">/ {totalMax}</span>
              </div>
              <p className="text-xs text-slate-500 font-semibold">
                Across {filteredExams.length} exam(s) &bull; {displayMarks.length} subject entries
              </p>
            </div>

            <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-2">
              <span className="text-[10px] font-black text-emerald-900 uppercase tracking-wider block">Overall Percentage</span>
              <div className="text-3xl font-black text-emerald-700">
                {percentage}%
              </div>
              <p className="text-xs text-slate-500 font-semibold">
                {overallSummary?.evaluationMode === 'GRADE_ONLY' || !currentRank
                  ? 'Grade-Based Evaluation (Class ≤ 5)'
                  : `Class Standing (Rank #${currentRank})`}
              </p>
            </div>

            <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-2">
              <span className="text-[10px] font-black text-purple-900 uppercase tracking-wider block">Final Standing</span>
              <span className={`text-3xl font-black block ${
                currentStanding === 'FAIL'
                  ? 'text-rose-700'
                  : currentStanding === 'PENDING'
                    ? 'text-amber-700'
                    : 'text-purple-800'
              }`}>
                {currentStanding === 'PENDING' ? 'NOT EVALUATED' : `${currentStanding} (${currentGrade})`}
              </span>
              <p className="text-xs text-slate-500 font-semibold">
                {!hasAnyMarks
                  ? 'Marks not yet entered — evaluation pending'
                  : (activeExamObj?.remark || overallSummary?.remark || 'Evaluated & verified')}
              </p>
            </div>
          </div>

          {/* Student Profile Ribbon + Filter + View Mode Tabs */}
          <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-xs space-y-3 text-xs print:hidden">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-indigo-900 text-white font-black text-sm flex items-center justify-center shrink-0">
                  {(studentInfo?.name || 'S')[0]}
                </div>
                <div>
                  <h4 className="font-black text-slate-900 text-sm">{studentInfo?.name || 'Student Candidate'}</h4>
                  <p className="text-slate-500 font-medium">
                    ID: <strong className="text-slate-800">{studentInfo?.studentId || studentInfo?.id || 'Enrolled'}</strong> &bull; Class: <strong className="text-slate-800">{studentInfo?.standard || '10th'} - {studentInfo?.section || 'A'}</strong> &bull; Roll: <strong className="text-slate-800">#{studentInfo?.rollNumber || '01'}</strong>
                  </p>
                </div>
              </div>

              {examsList.length > 0 && (
                <div className="flex items-center gap-2 w-full sm:w-auto">
                  <span className="font-bold text-slate-500 whitespace-nowrap">Filter Exam:</span>
                  <select
                    value={selectedExamId}
                    onChange={(e) => setSelectedExamId(e.target.value)}
                    className="flex-1 sm:flex-none px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="ALL">All Published Exams ({examsList.length} report cards)</option>
                    {examsList.map((ex) => (
                      <option key={ex.examNameId || ex.id} value={ex.examNameId || ex.id}>
                        {ex.examName} ({ex.percentage}%)
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {/* Section View Switcher */}
            {examsList.length > 0 && (
              <div className="flex items-center gap-2 overflow-x-auto pt-2 border-t border-slate-100 no-scrollbar">
                {[
                  { id: 'all', label: 'Graphs & All Report Cards', icon: Sparkles },
                  { id: 'graphs', label: `Performance Graphs (${examsList.length} Exams)`, icon: TrendingUp },
                  { id: 'cards', label: `All Report Cards (${filteredExams.length})`, icon: FileText }
                ].map((tab) => {
                  const Icon = tab.icon;
                  const active = activeSection === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveSection(tab.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer border ${
                        active
                          ? 'bg-[#172B4D] text-white border-[#172B4D] shadow-2xs'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {isLoading ? (
            <div className="bg-white p-12 rounded-3xl border border-slate-200 text-center text-slate-500 space-y-3">
              <RefreshCw className="w-8 h-8 animate-spin mx-auto text-indigo-900" />
              <p className="font-bold text-sm">Loading all report cards and exam analytics...</p>
            </div>
          ) : examsList.length === 0 && displayMarks.length === 0 ? (
            <div className="bg-white p-12 text-center rounded-3xl border border-slate-200 space-y-3">
              <FileText className="w-10 h-10 text-slate-400 mx-auto" />
              <h4 className="font-black text-slate-800 text-base">No Published Report Cards Available</h4>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Subject faculty are currently finalizing marks evaluations. Once results are published, all term report cards and performance comparison graphs will appear here.
              </p>
            </div>
          ) : (
            <>
              {/* 1. PERFORMANCE COMPARISON GRAPHS ACROSS ALL EXAMS */}
              {(activeSection === 'all' || activeSection === 'graphs') && examsList.length > 0 && (
                <section className="space-y-5 print:hidden">
                  <ExamTrendChart exams={examsList} />
                  <SubjectComparisonChart exams={examsList} />

                  {onlineExams.length > 0 && (
                    <div className="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200 shadow-sm space-y-3">
                      <h3 className="font-extrabold text-slate-900 text-base">Evaluated Online MCQ Assessments</h3>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {onlineExams.map((oe) => (
                          <div key={oe.attemptId} className="p-4 rounded-2xl border border-slate-200 bg-slate-50/60 space-y-1.5">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-bold text-indigo-700">{oe.subject}</span>
                              <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${oe.isPassed ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                                {oe.percentage}%
                              </span>
                            </div>
                            <p className="font-bold text-slate-900 text-sm truncate">{oe.title}</p>
                            <p className="text-xs text-slate-500 font-semibold">Score: {oe.scoreObtained} / {oe.totalPossibleScore}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </section>
              )}

              {/* 2. ALL OFFICIAL EXAM REPORT CARDS */}
              {(activeSection === 'all' || activeSection === 'cards') && reportCardsOrdered.length > 0 && (
                <section className="space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 print:hidden">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                      <div>
                        <h2 className="font-black text-slate-900 text-lg">All Published Report Cards ({reportCardsOrdered.length})</h2>
                        <p className="text-xs text-slate-500">Complete term-by-term marks statements with CCE co-scholastic skills</p>
                      </div>
                    </div>
                  </div>

                  {/* Cumulative Academic Summary Card (shown when >1 exam & viewing All) */}
                  {selectedExamId === 'ALL' && examsList.length > 1 && !printingExamId && (
                    <div className="bg-white rounded-3xl border border-indigo-200/80 shadow-xs p-5 sm:p-6 space-y-4 print:break-inside-avoid">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
                        <div className="flex items-center gap-2">
                          <Layers className="w-5 h-5 text-indigo-700" />
                          <div>
                            <h3 className="font-black text-slate-900 text-base">Cumulative Multi-Exam Summary Card</h3>
                            <p className="text-xs text-slate-500">Side-by-side summary across all {examsList.length} assessments</p>
                          </div>
                        </div>
                        <span className="px-3 py-1 rounded-full bg-indigo-50 text-indigo-800 font-black text-xs border border-indigo-200">
                          Cumulative: {overallSummary?.percentage ?? percentage}% (Grade {overallSummary?.grade || currentGrade})
                        </span>
                      </div>

                      <div className="overflow-x-auto rounded-2xl border border-slate-200">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="bg-slate-50 text-slate-700 font-black border-b border-slate-200 uppercase text-[10px]">
                              <th className="p-3">Assessment / Exam</th>
                              <th className="p-3 text-center">Type</th>
                              <th className="p-3 text-center">Subjects</th>
                              <th className="p-3 text-center">Marks</th>
                              <th className="p-3 text-center">Your %</th>
                              <th className="p-3 text-center">Class Avg %</th>
                              <th className="p-3 text-center">Grade</th>
                              <th className="p-3 text-center">Rank</th>
                              <th className="p-3 text-center">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 font-medium">
                            {examsList.map((ex, i) => (
                              <tr key={ex.examNameId || i} className="hover:bg-slate-50">
                                <td className="p-3 font-bold text-slate-900">{ex.examName}</td>
                                <td className="p-3 text-center text-slate-600">{ex.examTypeName}</td>
                                <td className="p-3 text-center text-slate-600">{ex.subjects?.length || 0}</td>
                                <td className="p-3 text-center font-bold text-slate-800">{ex.totalMarks} / {ex.totalMaxMarks}</td>
                                <td className="p-3 text-center font-black text-blue-800">{ex.percentage}%</td>
                                <td className="p-3 text-center font-semibold text-amber-700">{ex.classAveragePercent}%</td>
                                <td className="p-3 text-center font-black text-indigo-700">{ex.grade}</td>
                                <td className="p-3 text-center font-bold text-slate-700">
                                  {overallSummary?.evaluationMode === 'GRADE_ONLY' || !ex.rank ? '—' : `#${ex.rank}`}
                                </td>
                                <td className="p-3 text-center">
                                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                                    (ex.subjects?.length || 0) === 0 || ex.evaluationStatus === 'NOT_EVALUATED'
                                      ? 'bg-amber-100 text-amber-800'
                                      : ex.isPassed
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : 'bg-rose-600 text-white'
                                  }`}>
                                    {(ex.subjects?.length || 0) === 0 || ex.evaluationStatus === 'NOT_EVALUATED'
                                      ? 'PENDING'
                                      : ex.isPassed
                                        ? 'PASS'
                                        : 'FAILED'}
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* Individual Official Report Card for Every Published Exam */}
                  <div className="space-y-6">
                    {reportCardsOrdered.map((exam) => {
                      const exKey = exam.examNameId || exam.examName;
                      const isTarget = printingExamId === null ? null : printingExamId === exKey;
                      return (
                        <ReportCardRenderer
                          key={exKey}
                          templateId={schoolSettings?.reportCardTemplate || 'teal-analytics'}
                          school={schoolSettings || {}}
                          student={studentInfo || {}}
                          exam={{
                            ...exam,
                            totalObtained: exam.totalMarks,
                            totalMax: exam.totalMaxMarks,
                            calculatedGrade: exam.grade,
                            rankRemark: exam.rank ? `Rank #${exam.rank}` : ''
                          }}
                          cceGrades={cceGrades}
                          isPrintHidden={isTarget === false}
                          onPrint={() => handlePrintSingle(exKey)}
                        />
                      );
                    })}
                  </div>
                </section>
              )}

            </>
          )}
        </div>
      </main>
    </div>
  );
}
