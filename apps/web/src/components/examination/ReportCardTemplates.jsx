import React from 'react';
import { Printer } from 'lucide-react';

export const REPORT_CARD_TEMPLATES = [
  {
    id: 'teal-analytics',
    name: 'Teal Executive & Bar Chart',
    subtitle: 'Teal banner, KPI cards, vertical subject bar graph & clean table',
    primary: '#0E5A5E',
    accent: '#D9A441'
  },
  {
    id: 'maroon-sidebar',
    name: 'Maroon Academic Sidebar',
    subtitle: 'Vertical maroon profile sidebar, circular grade badge & progress bars',
    primary: '#5C1626',
    accent: '#C99B42'
  },
  {
    id: 'emerald-competency',
    name: 'Forest Green Competency',
    subtitle: 'Deep green header, proficiency band chart & subject breakdown',
    primary: '#113E2C',
    accent: '#C7A049'
  },
  {
    id: 'navy-classic',
    name: 'Royal Navy & Gold Classic',
    subtitle: 'Framed navy header, 4 KPI pills, marks table & co-scholastic activities',
    primary: '#142952',
    accent: '#D4A843'
  },
  {
    id: 'plum-blush',
    name: 'Plum & Blush Executive',
    subtitle: 'Soft blush header, deep plum KPI badges, marks & activities grid',
    primary: '#4E1A3D',
    accent: '#FCE8E2'
  }
];

const getInitials = (name = '') => {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'ST';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};

const getGradeFromPct = (pct) => {
  if (pct >= 91) return { grade: 'A1', label: 'Outstanding' };
  if (pct >= 81) return { grade: 'A2', label: 'Very good' };
  if (pct >= 71) return { grade: 'B1', label: 'Good' };
  if (pct >= 61) return { grade: 'B2', label: 'Needs practice' };
  if (pct >= 45) return { grade: 'C', label: 'Satisfactory' };
  return { grade: 'D', label: 'Needs support' };
};

const SchoolLogoBox = ({ logo, schoolName, className = 'w-14 h-14' }) => (
  <div className={`${className} rounded-full bg-white border-2 border-amber-300/80 flex items-center justify-center overflow-hidden shrink-0 shadow-xs`}>
    {logo ? (
      <img src={logo} alt={schoolName || 'School Logo'} className="w-full h-full object-contain p-1" />
    ) : (
      <span className="text-xs font-black text-slate-700 tracking-tight">{getInitials(schoolName || 'SC')}</span>
    )}
  </div>
);

const StudentPhotoBox = ({ photo, name, className = 'w-14 h-16' }) => (
  <div className={`${className} rounded-xl bg-white border-2 border-slate-200 flex items-center justify-center overflow-hidden shrink-0 shadow-xs`}>
    {photo ? (
      <img src={photo} alt={name || 'Student'} className="w-full h-full object-cover" />
    ) : (
      <div className="w-full h-full bg-slate-100 flex flex-col items-center justify-center text-slate-500">
        <span className="text-sm font-black">{getInitials(name)}</span>
        <span className="text-[8px] uppercase font-bold tracking-wider">Photo</span>
      </div>
    )}
  </div>
);

const SignatureFooter = () => (
  <div className="pt-6 space-y-4">
    <div className="grid grid-cols-3 gap-6 pt-4 text-center text-[11px] font-semibold text-slate-600">
      <div className="border-t border-slate-400 pt-1.5">Class Teacher</div>
      <div className="border-t border-slate-400 pt-1.5">Principal</div>
      <div className="border-t border-slate-400 pt-1.5">Parent / Guardian</div>
    </div>
    <p className="text-center text-[10px] text-slate-400 font-medium">
      A1: 91–100 Outstanding · A2: 81–90 Very good · B1: 71–80 Good · B2: 61–70 Needs practice · C &amp; below: 60 or less, Needs support
    </p>
  </div>
);

export const ReportCardRenderer = ({
  templateId = 'teal-analytics',
  school = {},
  student = {},
  exam = {},
  cceGrades = [],
  onPrint,
  isPrintHidden = false
}) => {
  const schoolName = school?.schoolName || 'NALANDA PU COLLEGE';
  const schoolLogo = school?.schoolLogo || '';
  const academicYear = exam?.academicYear || school?.academicYear || '2026-2027';
  const examTitle = exam?.examName || 'Term Assessment';

  const stuName = student?.name || 'Student';
  const stuClass = student?.standard || student?.class || '-';
  const stuSec = student?.section || '-';
  const stuRoll = student?.rollNumber || student?.rollNo || '-';
  const stuDob = student?.dob || '-';
  const stuPhoto = student?.photoUrl || student?.photo || '';

  const subjects = Array.isArray(exam?.subjects) ? exam.subjects : [];
  const isPendingEval = subjects.length === 0 || exam?.evaluationStatus === 'NOT_EVALUATED' || exam?.result === 'PENDING';
  const totalObtained = exam?.totalObtained ?? subjects.reduce((s, x) => s + (x.isAbsent ? 0 : Number(x.marksObtained || 0)), 0);
  const totalMax = exam?.totalMax ?? subjects.reduce((s, x) => s + Number(x.maxMarks || 100), 0);
  const pct = isPendingEval ? 0 : (exam?.percentage ?? (totalMax > 0 ? Number(((totalObtained / totalMax) * 100).toFixed(1)) : 0));
  const overall = isPendingEval ? { grade: 'N/A', label: 'Not Evaluated' } : getGradeFromPct(pct);
  const gradeDisplay = isPendingEval ? 'N/A' : (exam?.grade || exam?.calculatedGrade || overall.grade);
  const attendanceText = exam?.attendancePct != null ? `${exam.attendancePct}%` : '—';

  const normalizedSubjects = subjects.map((s) => {
    const max = Number(s.maxMarks || 100);
    const obt = s.isAbsent ? 0 : Number(s.marksObtained || 0);
    const subPct = max > 0 ? Math.round((obt / max) * 100) : 0;
    const g = getGradeFromPct(subPct);
    return {
      name: s.subjectName || s.subject || 'Subject',
      obt,
      max,
      pct: subPct,
      isAbsent: Boolean(s.isAbsent),
      grade: s.grade || g.grade,
      remark: s.remarks || g.label,
      needsHelp: !s.isAbsent && subPct < 70
    };
  });

  const needsHelpSub = normalizedSubjects.slice().sort((a, b) => a.pct - b.pct).find(s => s.pct < 70);
  const topSub = normalizedSubjects.slice().sort((a, b) => b.pct - a.pct)[0];
  const teacherNote = isPendingEval
    ? `Marks have not yet been entered for ${stuName} in ${examTitle} (Evaluation Pending).`
    : topSub
      ? `${stuName} achieved ${pct}% overall with strongest performance in ${topSub.name} (${topSub.obt}/${topSub.max}).${needsHelpSub ? ` Focused revision in ${needsHelpSub.name} is recommended.` : ' Keep up the consistent effort!'}`
      : `${stuName}'s official progress report for ${examTitle}.`;

  const printToolbar = onPrint ? (
    <div className="flex justify-end mb-2 print:hidden">
      <button
        type="button"
        onClick={onPrint}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors cursor-pointer"
      >
        <Printer className="w-3.5 h-3.5" />
        <span>Print Report Card</span>
      </button>
    </div>
  ) : null;

  const wrapperClass = `bg-white rounded-3xl border border-slate-200 shadow-sm p-5 sm:p-7 print:shadow-none print:border print:break-inside-avoid ${isPrintHidden ? 'print:hidden' : ''}`;

  // ── TEMPLATE 2: MAROON ACADEMIC SIDEBAR (PDF Page 3) ───────────────────────
  if (templateId === 'maroon-sidebar') {
    return (
      <div className={wrapperClass}>
        {printToolbar}
        <div className="grid grid-cols-1 md:grid-cols-12 rounded-2xl overflow-hidden border-2 border-[#C99B42]/60 bg-[#FCFBF7]">
          {/* Maroon Left Sidebar */}
          <div className="md:col-span-4 bg-[#5C1626] text-white p-6 flex flex-col items-center text-center space-y-4 border-b-4 md:border-b-0 md:border-r-4 border-[#C99B42]">
            <SchoolLogoBox logo={schoolLogo} schoolName={schoolName} className="w-16 h-16" />
            <StudentPhotoBox photo={stuPhoto} name={stuName} className="w-24 h-28" />
            <div className="space-y-0.5">
              <div className="text-[10px] uppercase tracking-wider text-amber-200/80">Student</div>
              <div className="text-base font-black">{stuName}</div>
            </div>
            <div className="space-y-0.5">
              <div className="text-[10px] uppercase tracking-wider text-amber-200/80">Class</div>
              <div className="text-sm font-bold">{stuClass} – {stuSec}</div>
            </div>
            <div className="grid grid-cols-2 gap-3 w-full text-xs pt-1">
              <div>
                <div className="text-[10px] text-amber-200/80">Roll No</div>
                <div className="font-bold">{stuRoll}</div>
              </div>
              <div>
                <div className="text-[10px] text-amber-200/80">DOB</div>
                <div className="font-bold">{stuDob}</div>
              </div>
            </div>
            <div className="w-24 h-24 rounded-full border-2 border-[#C99B42] flex flex-col items-center justify-center my-2">
              <span className="text-[9px] uppercase text-amber-200/90">Grade</span>
              <span className="text-2xl font-black text-amber-100">{gradeDisplay}</span>
              <span className="text-[9px] text-amber-200/80">{overall.label}</span>
            </div>
            <div className="grid grid-cols-2 gap-3 w-full text-xs pt-1 border-t border-white/15">
              <div>
                <div className="text-[10px] text-amber-200/80">Percentage</div>
                <div className="font-black text-sm">{pct}%</div>
              </div>
              <div>
                <div className="text-[10px] text-amber-200/80">Attendance</div>
                <div className="font-black text-sm">{attendanceText}</div>
              </div>
            </div>
          </div>

          {/* Right Panel */}
          <div className="md:col-span-8 p-6 space-y-5">
            <div className="border-b-2 border-[#C99B42] pb-3">
              <h2 className="text-xl sm:text-2xl font-black text-[#5C1626] font-serif">{schoolName}</h2>
              <p className="text-xs text-slate-600 font-medium">{school?.board || 'CBSE'} · {examTitle} · {academicYear}</p>
            </div>

            <div>
              <h3 className="text-sm font-bold text-[#5C1626] mb-3 font-serif">Subject performance</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-[#5C1626] text-white text-left">
                      <th className="py-2 px-3">Subject</th>
                      <th className="py-2 px-3 w-40">Progress</th>
                      <th className="py-2 px-3 text-right">Marks</th>
                      <th className="py-2 px-3 text-center">Grade</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-amber-900/10">
                    {normalizedSubjects.map((s, i) => (
                      <tr key={i} className={i % 2 === 1 ? 'bg-amber-50/40' : ''}>
                        <td className="py-2.5 px-3">
                          <div className="font-bold text-slate-900">{s.name}</div>
                          <div className={`text-[10px] ${s.needsHelp ? 'text-[#B4432C] font-semibold' : 'text-slate-500'}`}>{s.remark}</div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="w-full h-3 rounded-full bg-slate-200 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${s.needsHelp ? 'bg-[#B4432C]' : 'bg-[#A17C37]'}`}
                              style={{ width: `${Math.min(100, s.pct)}%` }}
                            />
                          </div>
                        </td>
                        <td className={`py-2.5 px-3 text-right font-bold ${s.needsHelp ? 'text-[#B4432C]' : 'text-slate-900'}`}>
                          {s.isAbsent ? 'AB' : `${s.obt} / ${s.max}`}
                        </td>
                        <td className="py-2.5 px-3 text-center font-black text-slate-800">{s.grade}</td>
                      </tr>
                    ))}
                    <tr className="bg-amber-100/40 font-black border-t-2 border-[#5C1626]">
                      <td className="py-2.5 px-3">Total</td>
                      <td className="py-2.5 px-3 text-slate-600 font-semibold">{normalizedSubjects.length} subjects</td>
                      <td className="py-2.5 px-3 text-right">{totalObtained} / {totalMax}</td>
                      <td className="py-2.5 px-3 text-center">{gradeDisplay}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {needsHelpSub && (
              <div className="p-3 rounded-lg border border-[#5C1626]/40 bg-white text-xs text-slate-700">
                <strong className="text-[#5C1626]">Needs your help:</strong> {needsHelpSub.name} ({needsHelpSub.obt}/{needsHelpSub.max}). Extra practice recommended.
              </div>
            )}
            <div className="p-3 rounded-lg border border-[#C99B42]/60 bg-amber-50/40 text-xs text-slate-700">
              <strong>Teacher&apos;s note:</strong> {teacherNote}
            </div>
            <SignatureFooter />
          </div>
        </div>
      </div>
    );
  }

  // ── TEMPLATE 3: FOREST GREEN COMPETENCY BANDS (PDF Page 4) ─────────────────
  if (templateId === 'emerald-competency') {
    return (
      <div className={wrapperClass}>
        {printToolbar}
        <div className="space-y-5">
          {/* Forest Green Header */}
          <div className="bg-[#113E2C] text-white rounded-2xl p-4 sm:p-5 flex items-center justify-between gap-4 border-b-4 border-[#C7A049]">
            <SchoolLogoBox logo={schoolLogo} schoolName={schoolName} />
            <div className="text-center flex-1">
              <h2 className="text-lg sm:text-2xl font-black tracking-wide font-serif">{schoolName}</h2>
              <p className="text-xs text-amber-200/90 font-medium">Academic Report · {examTitle} · {academicYear}</p>
            </div>
            <StudentPhotoBox photo={stuPhoto} name={stuName} />
          </div>

          {/* Student Summary */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
            <div>
              <h3 className="text-lg font-black text-slate-900 font-serif">{stuName}</h3>
              <p className="text-xs text-slate-600">Class {stuClass} – {stuSec} · Roll {stuRoll} · DOB {stuDob} · Attendance {attendanceText}</p>
            </div>
            <div className="text-right">
              <div className="text-xl font-black text-[#113E2C]">{pct}% · {gradeDisplay}</div>
              <div className="text-xs text-slate-500">{totalObtained} / {totalMax} marks · {overall.label}</div>
            </div>
          </div>

          {/* Competency Bands */}
          <div className="space-y-2.5">
            <h4 className="text-sm font-black text-[#113E2C] font-serif">Where your child stands</h4>
            {normalizedSubjects.map((s, i) => (
              <div key={i} className="grid grid-cols-12 items-center gap-3 text-xs">
                <div className="col-span-3 font-bold text-slate-800 truncate">{s.name}</div>
                <div className="col-span-7 relative h-5 rounded overflow-hidden flex">
                  <div className="w-[60%] bg-rose-100/80" />
                  <div className="w-[10%] bg-amber-100/80" />
                  <div className="w-[10%] bg-lime-100/80" />
                  <div className="w-[10%] bg-emerald-100/80" />
                  <div className="w-[10%] bg-emerald-200/90" />
                  <div
                    className="absolute top-1/2 -translate-y-1/2 left-0 h-1.5 bg-[#113E2C] rounded-full"
                    style={{ width: `${Math.min(100, s.pct)}%` }}
                  />
                  <div
                    className="absolute top-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-[#113E2C] border-2 border-white shadow"
                    style={{ left: `calc(${Math.min(97, Math.max(2, s.pct))}% - 7px)` }}
                  />
                </div>
                <div className="col-span-2 text-right font-bold text-slate-800">{s.isAbsent ? 'AB' : `${s.obt} / ${s.max}`}</div>
              </div>
            ))}
            <div className="flex flex-wrap justify-center gap-4 pt-1 text-[10px] text-slate-600">
              <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 bg-rose-200 inline-block rounded-xs" /> Needs support (0–60)</span>
              <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 bg-amber-200 inline-block rounded-xs" /> Practise</span>
              <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 bg-lime-200 inline-block rounded-xs" /> Good</span>
              <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 bg-emerald-200 inline-block rounded-xs" /> Very good</span>
              <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 bg-emerald-300 inline-block rounded-xs" /> Outstanding</span>
            </div>
          </div>

          {/* Table */}
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-xs">
              <thead className="bg-[#113E2C] text-white">
                <tr>
                  <th className="py-2.5 px-3 text-left">Subject</th>
                  <th className="py-2.5 px-3 text-right">Marks</th>
                  <th className="py-2.5 px-3 text-center">Grade</th>
                  <th className="py-2.5 px-3 text-right">Remark</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {normalizedSubjects.map((s, i) => (
                  <tr key={i} className={i % 2 === 1 ? 'bg-slate-50/70' : ''}>
                    <td className="py-2.5 px-3 font-bold text-slate-900">{s.name}</td>
                    <td className={`py-2.5 px-3 text-right font-bold ${s.needsHelp ? 'text-rose-700' : 'text-slate-900'}`}>{s.isAbsent ? 'AB' : `${s.obt} / ${s.max}`}</td>
                    <td className="py-2.5 px-3 text-center font-black">{s.grade}</td>
                    <td className="py-2.5 px-3 text-right text-slate-600">{s.remark}</td>
                  </tr>
                ))}
                <tr className="bg-emerald-50/60 font-black border-t-2 border-[#113E2C]">
                  <td className="py-2.5 px-3">Total</td>
                  <td className="py-2.5 px-3 text-right">{totalObtained} / {totalMax}</td>
                  <td className="py-2.5 px-3 text-center">{gradeDisplay}</td>
                  <td className="py-2.5 px-3 text-right">{pct}%</td>
                </tr>
              </tbody>
            </table>
          </div>

          {needsHelpSub && (
            <div className="p-3 rounded-lg border border-amber-700/40 bg-amber-50/40 text-xs text-slate-700">
              <strong className="text-amber-900">Needs your help:</strong> {needsHelpSub.name} ({needsHelpSub.obt}/{needsHelpSub.max}). Extra practice recommended.
            </div>
          )}
          <p className="text-xs text-slate-700"><strong>Teacher&apos;s note:</strong> {teacherNote}</p>
          <SignatureFooter />
        </div>
      </div>
    );
  }

  // ── TEMPLATE 4 & 5: ROYAL NAVY CLASSIC (Page 5) & PLUM BLUSH (Page 6) ──────
  if (templateId === 'navy-classic' || templateId === 'plum-blush') {
    const isPlum = templateId === 'plum-blush';
    const primary = isPlum ? '#4E1A3D' : '#142952';
    const headerBg = isPlum ? 'bg-[#FCE8E2] text-[#4E1A3D] border-2 border-[#4E1A3D]/40' : 'bg-[#142952] text-white border-b-4 border-[#D4A843]';
    const kpiBg = isPlum ? 'bg-[#4E1A3D] text-white' : 'bg-[#142952] text-white border-b-2 border-[#D4A843]';
    const theadBg = isPlum ? 'bg-[#F8EEF3] text-[#4E1A3D]' : 'bg-indigo-50 text-[#142952]';

    return (
      <div className={wrapperClass}>
        {printToolbar}
        <div className="space-y-5">
          {/* Header */}
          <div className={`${headerBg} rounded-2xl p-4 sm:p-5 flex items-center justify-between gap-4`}>
            <SchoolLogoBox logo={schoolLogo} schoolName={schoolName} />
            <div className="text-center flex-1">
              <h2 className="text-lg sm:text-2xl font-black tracking-wide font-serif">{schoolName}</h2>
              <p className="text-xs opacity-85 font-medium">Report Card · {examTitle} · {academicYear}</p>
            </div>
            <StudentPhotoBox photo={stuPhoto} name={stuName} />
          </div>

          {/* Student Info Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-semibold text-slate-700 border-b border-slate-200 pb-3">
            <div><span className="text-slate-400">Name:</span> <strong className="text-slate-900">{stuName}</strong></div>
            <div><span className="text-slate-400">Class:</span> <strong className="text-slate-900">{stuClass} – {stuSec}</strong></div>
            <div><span className="text-slate-400">Roll no.:</span> <strong className="text-slate-900">{stuRoll}</strong></div>
            <div><span className="text-slate-400">Born:</span> <strong className="text-slate-900">{stuDob}</strong></div>
          </div>

          {/* 4 KPI Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className={`${kpiBg} rounded-xl p-3 text-center`}>
              <div className="text-[10px] opacity-80 uppercase">Percentage</div>
              <div className="text-xl font-black">{pct}%</div>
            </div>
            <div className={`${kpiBg} rounded-xl p-3 text-center`}>
              <div className="text-[10px] opacity-80 uppercase">Grade</div>
              <div className="text-xl font-black">{gradeDisplay}</div>
            </div>
            <div className={`${kpiBg} rounded-xl p-3 text-center`}>
              <div className="text-[10px] opacity-80 uppercase">Total</div>
              <div className="text-xl font-black">{totalObtained} / {totalMax}</div>
            </div>
            <div className={`${kpiBg} rounded-xl p-3 text-center`}>
              <div className="text-[10px] opacity-80 uppercase">Attendance</div>
              <div className="text-xl font-black">{attendanceText}</div>
            </div>
          </div>

          {/* Marks Table */}
          <div>
            <h4 className="text-sm font-black mb-2 font-serif" style={{ color: primary }}>Marks</h4>
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-xs">
                <thead className={theadBg}>
                  <tr>
                    <th className="py-2.5 px-3 text-left">Subject</th>
                    <th className="py-2.5 px-3 text-center">Out of</th>
                    <th className="py-2.5 px-3 text-center">Obtained</th>
                    <th className="py-2.5 px-3 text-center">Grade</th>
                    <th className="py-2.5 px-3 text-right">Remark</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {normalizedSubjects.map((s, i) => (
                    <tr key={i} className={i % 2 === 1 ? 'bg-slate-50/70' : ''}>
                      <td className="py-2.5 px-3 font-bold text-slate-900">{s.name}</td>
                      <td className="py-2.5 px-3 text-center text-slate-600">{s.max}</td>
                      <td className={`py-2.5 px-3 text-center font-black ${s.needsHelp ? 'text-rose-700' : 'text-slate-900'}`}>{s.isAbsent ? 'AB' : s.obt}</td>
                      <td className="py-2.5 px-3 text-center font-bold">{s.grade}</td>
                      <td className={`py-2.5 px-3 text-right ${s.needsHelp ? 'text-rose-700 font-semibold' : 'text-slate-600'}`}>{s.remark}</td>
                    </tr>
                  ))}
                  <tr className={`${theadBg} font-black border-t-2 border-slate-300`}>
                    <td className="py-2.5 px-3">Total</td>
                    <td className="py-2.5 px-3 text-center">{totalMax}</td>
                    <td className="py-2.5 px-3 text-center">{totalObtained}</td>
                    <td className="py-2.5 px-3 text-center">{gradeDisplay}</td>
                    <td className="py-2.5 px-3 text-right">{pct}%</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* Co-Scholastic Activities if present */}
          {Array.isArray(cceGrades) && cceGrades.length > 0 && (
            <div>
              <h4 className="text-sm font-black mb-2 font-serif" style={{ color: primary }}>Activities</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {cceGrades.map((c, idx) => (
                  <div key={idx} className="flex items-center justify-between px-3 py-2 rounded-lg border border-slate-200 text-xs">
                    <span className="font-semibold text-slate-800">{c.skillName}</span>
                    <span className="font-black" style={{ color: primary }}>{c.grade}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="p-3 rounded-xl border border-amber-300/70 bg-amber-50/40 text-xs text-slate-700">
            <strong>Teacher&apos;s note:</strong> {teacherNote}
          </div>
          {needsHelpSub && (
            <div className="p-3 rounded-xl border border-slate-300 bg-white text-xs text-slate-700">
              <strong>Needs your help:</strong> {needsHelpSub.name} ({needsHelpSub.obt}/{needsHelpSub.max}). Extra practice recommended.
            </div>
          )}
          <SignatureFooter />
        </div>
      </div>
    );
  }

  // ── TEMPLATE 1 (DEFAULT): TEAL EXECUTIVE & BAR CHART (PDF Page 2) ──────────
  return (
    <div className={wrapperClass}>
      {printToolbar}
      <div className="space-y-5">
        {/* Teal Header */}
        <div className="bg-[#0E5A5E] text-white rounded-2xl p-4 sm:p-5 flex items-center justify-between gap-4 border-b-4 border-[#D9A441]">
          <SchoolLogoBox logo={schoolLogo} schoolName={schoolName} />
          <div className="text-center flex-1">
            <h2 className="text-lg sm:text-2xl font-black tracking-wide">{schoolName}</h2>
            <p className="text-xs text-teal-100 font-medium">Report Card · {examTitle} · {academicYear}</p>
          </div>
          <StudentPhotoBox photo={stuPhoto} name={stuName} />
        </div>

        {/* Student Info */}
        <div>
          <h3 className="text-lg font-black text-slate-900">{stuName}</h3>
          <p className="text-xs text-slate-600 font-medium">
            Class {stuClass} – {stuSec} · Roll number {stuRoll} · Date of birth {stuDob}
          </p>
        </div>

        {/* 4 KPI Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-xl border border-[#0E5A5E]/30 bg-teal-50/40 p-3 text-center">
            <div className="text-[11px] text-slate-600 font-semibold">Total marks</div>
            <div className="text-xl font-black text-[#0E5A5E]">{totalObtained}</div>
            <div className="text-[10px] text-slate-500">out of {totalMax}</div>
          </div>
          <div className="rounded-xl border border-[#0E5A5E]/30 bg-teal-50/40 p-3 text-center">
            <div className="text-[11px] text-slate-600 font-semibold">Percentage</div>
            <div className="text-xl font-black text-[#0E5A5E]">{pct}%</div>
            <div className="text-[10px] text-slate-500">{exam?.rankRemark || overall.label}</div>
          </div>
          <div className="rounded-xl border border-[#0E5A5E]/30 bg-teal-50/40 p-3 text-center">
            <div className="text-[11px] text-slate-600 font-semibold">Grade</div>
            <div className="text-xl font-black text-[#0E5A5E]">{gradeDisplay}</div>
            <div className="text-[10px] text-slate-500">{overall.label}</div>
          </div>
          <div className="rounded-xl border border-[#0E5A5E]/30 bg-teal-50/40 p-3 text-center">
            <div className="text-[11px] text-slate-600 font-semibold">Attendance</div>
            <div className="text-xl font-black text-[#0E5A5E]">{attendanceText}</div>
            <div className="text-[10px] text-slate-500">{academicYear}</div>
          </div>
        </div>

        {/* Vertical Bar Chart */}
        {normalizedSubjects.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-bold text-slate-800">
              <span>Marks out of 100 (%)</span>
              <div className="flex items-center gap-3 text-[10px] font-semibold">
                <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 bg-[#0E5A5E] inline-block rounded-xs" /> Scored</span>
                <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 bg-[#A83A24] inline-block rounded-xs" /> Needs practice</span>
              </div>
            </div>
            <div className="grid gap-3 pt-4 pb-1 px-2 bg-slate-50/70 rounded-2xl border border-slate-200/80" style={{ gridTemplateColumns: `repeat(${Math.max(1, normalizedSubjects.length)}, minmax(0, 1fr))` }}>
              {normalizedSubjects.map((s, i) => (
                <div key={i} className="flex flex-col items-center">
                  <span className="text-[10px] font-black text-slate-700 mb-1">{s.isAbsent ? 'AB' : s.obt}</span>
                  <div className="w-8 sm:w-10 h-28 bg-slate-200/70 rounded-t-md flex items-end overflow-hidden">
                    <div
                      className={`w-full rounded-t-md transition-all ${s.needsHelp ? 'bg-[#A83A24]' : 'bg-[#0E5A5E]'}`}
                      style={{ height: `${Math.max(4, Math.min(100, s.pct))}%` }}
                    />
                  </div>
                  <span className="text-[10px] font-bold text-slate-700 mt-1.5 text-center truncate w-full" title={s.name}>{s.name}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Subject Table */}
        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full text-xs">
            <thead className="bg-[#0E5A5E] text-white">
              <tr>
                <th className="py-2.5 px-3 text-left">Subject</th>
                <th className="py-2.5 px-3 text-right">Marks</th>
                <th className="py-2.5 px-3 text-center">Grade</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {normalizedSubjects.map((s, i) => (
                <tr key={i} className={i % 2 === 1 ? 'bg-teal-50/30' : ''}>
                  <td className="py-2.5 px-3">
                    <div className="font-bold text-slate-900">{s.name}</div>
                    <div className={`text-[10px] ${s.needsHelp ? 'text-[#A83A24] font-semibold' : 'text-slate-500'}`}>{s.remark}</div>
                  </td>
                  <td className={`py-2.5 px-3 text-right font-bold ${s.needsHelp ? 'text-[#A83A24]' : 'text-slate-900'}`}>
                    {s.isAbsent ? 'AB' : `${s.obt} / ${s.max}`}
                  </td>
                  <td className="py-2.5 px-3 text-center font-black">{s.grade}</td>
                </tr>
              ))}
              <tr className="bg-teal-50/60 font-black border-t-2 border-[#0E5A5E]">
                <td className="py-2.5 px-3">Total</td>
                <td className="py-2.5 px-3 text-right">{totalObtained} / {totalMax}</td>
                <td className="py-2.5 px-3 text-center">{gradeDisplay}</td>
              </tr>
            </tbody>
          </table>
        </div>

        {needsHelpSub && (
          <div className="p-3 rounded-xl bg-rose-50/70 border border-rose-200 text-xs text-slate-800">
            <strong className="text-[#A83A24]">Needs your help:</strong> {needsHelpSub.name} ({needsHelpSub.obt} / {needsHelpSub.max}). Extra practice recommended.
          </div>
        )}
        <p className="text-xs text-slate-700"><strong>Teacher&apos;s note:</strong> {teacherNote}</p>
        <SignatureFooter />
      </div>
    </div>
  );
};

export default ReportCardRenderer;
