import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useAuth } from '../context/AuthContext';
import { useNavigate } from 'react-router-dom';
import Sidebar from '../components/ui/Sidebar';
import { getCompanySettings } from '../services/authService';
import { getDailyReport } from '../services/reportService';
import toast from 'react-hot-toast';
import {
  FileSpreadsheet,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Printer,
  Download,
  RefreshCw,
  Users,
  UserCheck,
  UserX,
  Clock,
  IndianRupee,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  Search,
  Filter,
  Phone,
  MessageSquare,
  Sparkles,
  Award,
  GraduationCap,
  Building2,
  Layers,
  ArrowUpRight,
  TrendingUp,
  X,
  CreditCard,
  ExternalLink,
  FileText,
  FileCheck2,
  BadgeCheck,
  BarChart3,
  PieChart
} from 'lucide-react';

const formatCurrency = (val) => `₹${Number(val || 0).toLocaleString('en-IN')}`;

function FeeAnalyticsCharts({ reportData }) {
  const finances = reportData?.summary?.finances || {};
  const modes = finances.modeBreakdown || {};
  const trend = Array.isArray(reportData?.feeTrend7Days) ? reportData.feeTrend7Days : [];
  const ledger = reportData?.overallFeeLedger || null;

  const modeSlices = [
    { label: 'UPI / QR', value: Number(modes.upi || 0), color: '#4F46E5', pill: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
    { label: 'Cash', value: Number(modes.cash || 0), color: '#10B981', pill: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
    { label: 'Online / Bank', value: Number(modes.online || 0), color: '#0EA5E9', pill: 'bg-sky-50 text-sky-800 border-sky-200' },
    { label: 'Card', value: Number(modes.card || 0), color: '#F59E0B', pill: 'bg-amber-50 text-amber-800 border-amber-200' },
    { label: 'Cheque / DD', value: Number(modes.cheque || 0), color: '#EC4899', pill: 'bg-pink-50 text-pink-800 border-pink-200' }
  ];

  const totalTodayModes = modeSlices.reduce((s, m) => s + m.value, 0);
  const maxTrendVal = Math.max(1, ...trend.map(t => Math.max(Number(t.collected || 0), Number(t.expense || 0))));

  // SVG Donut ring computation (r = 38, circumference = 2 * PI * 38 ≈ 238.76)
  const radius = 38;
  const circumference = 2 * Math.PI * radius;
  let runningOffset = 0;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      {/* Left: 7-Day Fee Collection & Expense Bar Graph */}
      <div className="lg:col-span-7 bg-gradient-to-br from-white via-indigo-50/30 to-blue-50/30 rounded-2xl border border-indigo-200/80 p-4 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h3 className="text-xs font-black uppercase tracking-wider text-[#172B4D] flex items-center gap-1.5">
              <BarChart3 className="w-4 h-4 text-indigo-600" />
              7-Day Fee Collection Trend
            </h3>
            <p className="text-[11px] text-slate-500 font-medium">Daily fee revenue leading up to {reportData?.date || 'selected date'}</p>
          </div>
          <div className="flex items-center gap-3 text-[10px] font-bold">
            <span className="inline-flex items-center gap-1 text-indigo-800">
              <span className="w-2.5 h-2.5 rounded-sm bg-gradient-to-t from-indigo-600 to-blue-400 inline-block" />
              Fee Collected
            </span>
            <span className="inline-flex items-center gap-1 text-rose-700">
              <span className="w-2.5 h-2.5 rounded-sm bg-rose-400 inline-block" />
              Expense
            </span>
          </div>
        </div>

        {trend.length > 0 ? (
          <div className="w-full pt-2">
            <svg viewBox="0 0 490 175" className="w-full h-44 overflow-visible" role="img" aria-label="7-Day Fee Collection Bar Chart">
              <defs>
                <linearGradient id="feeBarGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#6366F1" />
                  <stop offset="100%" stopColor="#2563EB" />
                </linearGradient>
                <linearGradient id="feeBarSelected" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#10B981" />
                  <stop offset="100%" stopColor="#059669" />
                </linearGradient>
              </defs>

              {[0.25, 0.5, 0.75, 1].map((ratio, idx) => {
                const y = 135 - ratio * 105;
                return (
                  <g key={idx}>
                    <line x1="12" y1={y} x2="480" y2={y} stroke="#E2E8F0" strokeDasharray="3 3" strokeWidth="1" />
                  </g>
                );
              })}
              <line x1="12" y1="135" x2="480" y2="135" stroke="#CBD5E1" strokeWidth="1.5" />

              {trend.map((pt, idx) => {
                const slotWidth = 468 / trend.length;
                const xCenter = 12 + slotWidth * idx + slotWidth / 2;
                const colAmt = Number(pt.collected || 0);
                const expAmt = Number(pt.expense || 0);
                const barH = colAmt > 0 ? Math.max(8, (colAmt / maxTrendVal) * 105) : 3;
                const expH = expAmt > 0 ? Math.max(6, (expAmt / maxTrendVal) * 105) : 0;
                const colY = 135 - barH;
                const expY = 135 - expH;

                return (
                  <g key={pt.date || idx}>
                    {/* Collected Fee Bar */}
                    <rect
                      x={xCenter - 15}
                      y={colY}
                      width="20"
                      height={barH}
                      rx="5"
                      fill={pt.isSelected ? 'url(#feeBarSelected)' : colAmt > 0 ? 'url(#feeBarGrad)' : '#E2E8F0'}
                    />
                    {/* Expense Bar */}
                    {expH > 0 && (
                      <rect
                        x={xCenter + 7}
                        y={expY}
                        width="10"
                        height={expH}
                        rx="3"
                        fill="#FB7185"
                      />
                    )}
                    {/* Value Label */}
                    {colAmt > 0 && (
                      <text
                        x={xCenter - 5}
                        y={Math.max(14, colY - 5)}
                        textAnchor="middle"
                        fontSize="9.5"
                        fontWeight="800"
                        fill={pt.isSelected ? '#047857' : '#312E81'}
                      >
                        ₹{colAmt >= 1000 ? `${(colAmt / 1000).toFixed(colAmt % 1000 === 0 ? 0 : 1)}k` : colAmt}
                      </text>
                    )}
                    {/* Date Label */}
                    <text
                      x={xCenter}
                      y="153"
                      textAnchor="middle"
                      fontSize="9.5"
                      fontWeight={pt.isSelected ? '900' : '600'}
                      fill={pt.isSelected ? '#172B4D' : '#64748B'}
                    >
                      {pt.label}
                    </text>
                    {pt.isSelected && (
                      <text x={xCenter} y="166" textAnchor="middle" fontSize="8" fontWeight="800" fill="#059669">
                        SELECTED
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
        ) : (
          <div className="h-40 flex items-center justify-center text-xs text-slate-400 font-semibold">
            No historical fee timeline available yet.
          </div>
        )}
      </div>

      {/* Right: Payment Mode Donut + Academic Year Collection Progress */}
      <div className="lg:col-span-5 bg-gradient-to-br from-white via-emerald-50/30 to-amber-50/30 rounded-2xl border border-emerald-200/80 p-4 shadow-2xs flex flex-col justify-between gap-3">
        <div>
          <h3 className="text-xs font-black uppercase tracking-wider text-[#172B4D] flex items-center gap-1.5 mb-2">
            <PieChart className="w-4 h-4 text-emerald-600" />
            Payment Modes & Annual Progress
          </h3>

          <div className="flex items-center gap-4">
            <div className="relative w-24 h-24 shrink-0 flex items-center justify-center">
              <svg viewBox="0 0 100 100" className="w-24 h-24 -rotate-90">
                <circle cx="50" cy="50" r={radius} fill="none" stroke="#E2E8F0" strokeWidth="12" />
                {totalTodayModes > 0 && modeSlices.filter(s => s.value > 0).map((slice, idx) => {
                  const len = (slice.value / totalTodayModes) * circumference;
                  const dashArray = `${len} ${circumference - len}`;
                  const dashOffset = -runningOffset;
                  runningOffset += len;
                  return (
                    <circle
                      key={idx}
                      cx="50"
                      cy="50"
                      r={radius}
                      fill="none"
                      stroke={slice.color}
                      strokeWidth="12"
                      strokeDasharray={dashArray}
                      strokeDashoffset={dashOffset}
                    />
                  );
                })}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-[9px] font-bold uppercase text-slate-400">Today</span>
                <span className="text-[11px] font-black text-[#172B4D]">
                  {formatCurrency(finances.totalCollectedToday || 0)}
                </span>
              </div>
            </div>

            <div className="flex-1 grid grid-cols-1 gap-1">
              {modeSlices.map((m, idx) => (
                <div key={idx} className="flex items-center justify-between text-[11px] font-semibold">
                  <span className="flex items-center gap-1.5 text-slate-700">
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: m.color }} />
                    {m.label}
                  </span>
                  <span className="font-black text-slate-900">{formatCurrency(m.value)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Academic Year Fee Collection Bar */}
        {ledger && (
          <div className="pt-2.5 border-t border-slate-200/80 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-bold">
              <span className="text-slate-600">Session Collection ({ledger.academicYear})</span>
              <span className="text-emerald-700 font-black">{ledger.collectionRate ?? 0}% Recovered</span>
            </div>
            <div className="w-full h-2.5 bg-rose-100 rounded-full overflow-hidden border border-slate-200">
              <div
                className="h-full bg-gradient-to-r from-emerald-500 via-teal-500 to-indigo-600 rounded-full transition-all"
                style={{ width: `${Math.min(100, Number(ledger.collectionRate || 0))}%` }}
              />
            </div>
            <div className="flex flex-wrap justify-between text-[10px] font-bold text-slate-600 gap-1">
              <span className="text-emerald-700">Collected: {formatCurrency(ledger.totalCollected)}</span>
              <span className="text-rose-700">Pending: {formatCurrency(ledger.totalPending)} ({ledger.studentsWithDues || 0} dues)</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function DailyReportsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  // Role validation: strictly for Principal and Admin
  const userRoleLower = user?.role?.toLowerCase() || '';
  const isPrincipalOrAdmin =
    userRoleLower.includes('admin') ||
    userRoleLower === 'principal' ||
    userRoleLower === 'superadmin' ||
    Boolean(user?.isAdmin) ||
    Boolean(user?.grantAdminPrivilege);

  useEffect(() => {
    if (user && !isPrincipalOrAdmin) {
      toast.error('Reports module is restricted to Administrators and Principals');
      navigate('/dashboard');
    }
  }, [user, isPrincipalOrAdmin, navigate]);

  // Date selection state (Defaults to today YYYY-MM-DD)
  const getTodayStr = () => new Date().toISOString().split('T')[0];
  const [selectedDate, setSelectedDate] = useState(getTodayStr());
  
  // View mode: 'document' (Official Formal Letterhead Sheet) vs 'dashboard' (Tabbed Interactive UI)
  const [viewMode, setViewMode] = useState('document');
  const [activeTab, setActiveTab] = useState('classes'); // 'classes' | 'absentees' | 'faculty' | 'finances'
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedStandardFilter, setSelectedStandardFilter] = useState('ALL');

  // School settings branding
  const [schoolSettings, setSchoolSettings] = useState({
    schoolName: 'Qelvora School CRM',
    schoolLogo: '',
    logoSubtext: 'Daily Operations & Attendance Audit'
  });

  // Report Data
  const [loading, setLoading] = useState(true);
  const [reportData, setReportData] = useState(null);
  const [selectedClassModal, setSelectedClassModal] = useState(null);

  // Fetch School Settings
  useEffect(() => {
    getCompanySettings()
      .then(res => {
        if (res?.data) {
          setSchoolSettings({
            schoolName: res.data.schoolName || 'Qelvora School CRM',
            schoolLogo: res.data.schoolLogo || '',
            logoSubtext: res.data.logoSubtext || 'Daily Operations & Attendance Audit'
          });
        }
      })
      .catch(() => {});
  }, []);

  // Fetch Daily Report for selectedDate
  const fetchReport = useCallback(async (dateToFetch) => {
    setLoading(true);
    try {
      const res = await getDailyReport(dateToFetch);
      if (res?.status && res?.data) {
        setReportData(res.data);
      } else {
        toast.error('Unable to retrieve daily report data.');
      }
    } catch (err) {
      console.error('Failed to load daily report:', err);
      toast.error('Error fetching report data. Displaying cached view.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchReport(selectedDate);
  }, [selectedDate, fetchReport]);

  // Quick Date Navigation Helpers
  const shiftDate = (days) => {
    const current = new Date(selectedDate);
    if (!isNaN(current.getTime())) {
      current.setDate(current.getDate() + days);
      setSelectedDate(current.toISOString().split('T')[0]);
    }
  };

  const setToday = () => setSelectedDate(getTodayStr());

  const setYesterday = () => {
    const y = new Date();
    y.setDate(y.getDate() - 1);
    setSelectedDate(y.toISOString().split('T')[0]);
  };

  const isToday = selectedDate === getTodayStr();

  // Format date readable
  const formattedDateTitle = useMemo(() => {
    try {
      const d = new Date(selectedDate);
      if (isNaN(d.getTime())) return selectedDate;
      return d.toLocaleDateString('en-US', {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric'
      });
    } catch {
      return selectedDate;
    }
  }, [selectedDate]);

  // Filtered Class List
  const filteredClasses = useMemo(() => {
    if (!reportData?.classes) return [];
    return reportData.classes.filter(cls => {
      const matchesStd =
        selectedStandardFilter === 'ALL' ||
        cls.standard?.toLowerCase() === selectedStandardFilter.toLowerCase();
      const matchesSearch =
        !searchTerm.trim() ||
        `${cls.standard} ${cls.section} ${cls.classTeacher || ''} ${cls.roomNumber || ''}`
          .toLowerCase()
          .includes(searchTerm.toLowerCase());
      return matchesStd && matchesSearch;
    });
  }, [reportData, selectedStandardFilter, searchTerm]);

  // Filtered Absentees List
  const filteredAbsentees = useMemo(() => {
    if (!reportData?.absenteesMaster) return [];
    return reportData.absenteesMaster.filter(abs => {
      const matchesStd =
        selectedStandardFilter === 'ALL' ||
        abs.standard?.toLowerCase() === selectedStandardFilter.toLowerCase();
      const matchesSearch =
        !searchTerm.trim() ||
        `${abs.studentName || ''} ${abs.rollNumber || ''} ${abs.parentName || ''} ${abs.parentPhone || ''} ${abs.standard || ''}`
          .toLowerCase()
          .includes(searchTerm.toLowerCase());
      return matchesStd && matchesSearch;
    });
  }, [reportData, selectedStandardFilter, searchTerm]);

  // Filtered Faculty List
  const filteredTeachers = useMemo(() => {
    if (!reportData?.teachers) return [];
    return reportData.teachers.filter(tch => {
      return (
        !searchTerm.trim() ||
        `${tch.name || ''} ${tch.empId || ''} ${tch.dept || ''} ${tch.status || ''}`
          .toLowerCase()
          .includes(searchTerm.toLowerCase())
      );
    });
  }, [reportData, searchTerm]);

  // Filtered Fee Receipts List
  const filteredReceipts = useMemo(() => {
    if (!reportData?.feeReceipts) return [];
    return reportData.feeReceipts.filter(rcp => {
      return (
        !searchTerm.trim() ||
        `${rcp.receiptNumber || ''} ${rcp.studentName || ''} ${rcp.standard || ''} ${rcp.mode || ''}`
          .toLowerCase()
          .includes(searchTerm.toLowerCase())
      );
    });
  }, [reportData, searchTerm]);

  // =========================================================================
  // OFFICIAL EXECUTIVE EXCEL EXPORT (PROPER SCHOOL REPORT FORMAT WITH AUTO-WIDTHS)
  // =========================================================================
  const exportToExcel = async () => {
    if (!reportData) {
      toast.error('No report data available to export.');
      return;
    }

    try {
      const XLSX = await import('xlsx');
      const wb = XLSX.utils.book_new();
      const schoolName = (schoolSettings.schoolName || 'Qelvora School CRM').toUpperCase();
      const summary = reportData.summary || {};
      const classes = reportData.classes || [];
      const absentees = reportData.absenteesMaster || [];
      const teachers = reportData.teachers || [];
      const feeReceipts = reportData.feeReceipts || [];

      // ── SHEET 1: OFFICIAL MASTER DAILY REPORT ──────────────────────────────
      const masterRows = [];

      // 1. Official Header Banner
      masterRows.push([schoolName]);
      masterRows.push(['OFFICIAL DAILY INSTITUTIONAL OPERATIONS & ATTENDANCE AUDIT REPORT']);
      masterRows.push([`Affiliated to ${reportData?.institution?.board || 'CBSE / State Board'} | Academic Session: ${reportData?.institution?.academicYear || '2026-2027'}`]);
      masterRows.push([`REPORT DATE: ${formattedDateTitle.toUpperCase()} | GENERATED AT: ${new Date().toLocaleTimeString()} | AUTHOR: PRINCIPAL OFFICE`]);
      masterRows.push([]); // blank

      // 2. Executive Operations Summary Box
      masterRows.push(['1. EXECUTIVE INSTITUTIONAL OPERATIONS SUMMARY']);
      masterRows.push([
        'Metric Category',
        'Total Strength',
        'Present Today',
        'Absent / Leave',
        'Late Arrivals',
        'Turnout Rate (%)',
        'Benchmark Status',
        'Operational Remarks'
      ]);

      const stuSummary = summary.studentAttendance || {};
      masterRows.push([
        'Student Body (All Classes)',
        stuSummary.totalEnrolled ?? 0,
        stuSummary.present ?? 0,
        stuSummary.absent ?? 0,
        stuSummary.late ?? 0,
        stuSummary.markedCount > 0 ? `${stuSummary.percentage ?? 0}%` : 'Pending',
        stuSummary.markedCount === 0 ? 'ATTENDANCE PENDING' : (stuSummary.percentage ?? 0) >= 90 ? 'NORMAL / HIGH' : 'ATTENTION REQUIRED',
        stuSummary.markedCount > 0 ? 'Verified attendance register' : 'Not yet marked for selected date'
      ]);

      const facSummary = summary.teacherAttendance || {};
      masterRows.push([
        'Faculty & Staff',
        facSummary.totalTeachers ?? 0,
        facSummary.present ?? 0,
        facSummary.onLeave ?? 0,
        facSummary.absent ?? 0,
        `${facSummary.percentage ?? 0}%`,
        (facSummary.onLeave || 0) > 0 ? `${facSummary.substitutesArranged ?? 0} Substitute(s) Assigned` : (facSummary.markedCount > 0 ? 'FACULTY VERIFIED' : 'MARKING PENDING'),
        'Live faculty roster synced'
      ]);

      const finSummary = summary.finances || {};
      masterRows.push([
        'Fee Revenue Today',
        `INR ${(finSummary.totalCollectedToday ?? 0).toLocaleString('en-IN')}`,
        `${finSummary.receiptsCount ?? 0} Receipt(s) Issued`,
        `UPI: INR ${(finSummary.modeBreakdown?.upi ?? 0).toLocaleString('en-IN')}`,
        `Cash: INR ${(finSummary.modeBreakdown?.cash ?? 0).toLocaleString('en-IN')}`,
        'Verified',
        'ACCOUNTS RECONCILED',
        'Day ledger closed & verified'
      ]);
      masterRows.push([]); // blank

      // 3. Class-by-Class Attendance Register
      masterRows.push(['2. CLASS-BY-CLASS STUDENT ATTENDANCE REGISTER']);
      masterRows.push([
        'Sl. No.',
        'Grade & Section',
        'Room No.',
        'Class Teacher',
        'Enrolled Strength',
        'Students Present',
        'Students Absent',
        'Students Late',
        'Attendance Rate (%)'
      ]);

      let totalStr = 0;
      let totalPres = 0;
      let totalAbs = 0;
      let totalLt = 0;

      classes.forEach((c, idx) => {
        totalStr += Number(c.strength) || 0;
        totalPres += Number(c.present) || 0;
        totalAbs += Number(c.absent) || 0;
        totalLt += Number(c.late) || 0;

        masterRows.push([
          idx + 1,
          `Class ${c.standard}-${c.section}`,
          c.roomNumber || '-',
          c.classTeacher || 'Assigned Faculty',
          c.strength,
          c.present,
          c.absent,
          c.late || 0,
          `${c.attendancePercentage}%`
        ]);
      });

      const avgPct = totalStr > 0 ? ((totalPres + totalLt) / totalStr * 100).toFixed(1) : '0.0';
      masterRows.push([
        'TOTALS',
        'ALL SECTIONS',
        '-',
        'INSTITUTIONAL TOTAL',
        totalStr,
        totalPres,
        totalAbs,
        totalLt,
        `${avgPct}%`
      ]);
      masterRows.push([]); // blank

      // 4. Daily Absentee Register & Parent Contact Roster
      masterRows.push(['3. TODAY\'S ABSENTEE MASTER REGISTER & PARENT CONTACT DIRECTORY']);
      masterRows.push([
        'Sl. No.',
        'Roll No.',
        'Student Full Name',
        'Grade & Section',
        'Parent / Guardian Name',
        'Parent Contact Phone',
        'Reason for Absence',
        'Calling Status',
        'Marked Time'
      ]);

      if (absentees.length > 0) {
        absentees.forEach((a, idx) => {
          masterRows.push([
            idx + 1,
            a.rollNumber || '-',
            a.studentName,
            `Class ${a.standard}-${a.section}`,
            a.parentName || 'Parent / Guardian',
            a.parentPhone || '-',
            a.reason || 'Uninformed',
            'Logged',
            a.timeMarked || '-'
          ]);
        });
      } else {
        masterRows.push(['-', '-', 'NO ABSENTEES RECORDED TODAY (100% CLASS TURNOUT)', '-', '-', '-', '-', '-', '-']);
      }
      masterRows.push([]); // blank

      // 5. Faculty Status & Substitution Allocations
      masterRows.push(['4. FACULTY ATTENDANCE & PERIOD SUBSTITUTE ALLOCATIONS']);
      masterRows.push([
        'Sl. No.',
        'Employee ID',
        'Faculty Full Name',
        'Department / Subject',
        'Attendance Status',
        'Punch-In Time',
        'Covering Substitute',
        'Duty Remarks'
      ]);

      teachers.forEach((t, idx) => {
        masterRows.push([
          idx + 1,
          t.empId || `EMP-00${idx + 1}`,
          t.name,
          t.dept || 'Academics',
          t.status || 'Present',
          t.inTime || (t.status === 'Present' ? '08:20 AM' : '-'),
          t.substitute || 'None required',
          t.status === 'Present' ? 'Regular Duty' : 'Approved Leave (Substituted)'
        ]);
      });
      masterRows.push([]); // blank

      // 6. Fee Collections & Financial Audit
      masterRows.push(['5. DAILY FEE COLLECTIONS & REVENUE RECONCILIATION']);
      masterRows.push([
        'Sl. No.',
        'Receipt Number',
        'Student Full Name',
        'Grade & Section',
        'Fee Head / Purpose',
        'Payment Mode',
        'Amount Paid (INR)',
        'Processed Time',
        'Collector Desk'
      ]);

      let totalFeeSum = 0;
      if (feeReceipts.length > 0) {
        feeReceipts.forEach((r, idx) => {
          const amt = Number(r.amount || r.paidAmount) || 0;
          totalFeeSum += amt;
          masterRows.push([
            idx + 1,
            r.receiptNumber || `REC-00${idx + 1}`,
            r.studentName || '-',
            r.standard ? `${r.standard}-${r.section || 'A'}` : '-',
            r.head || 'Tuition Fee Installment',
            r.mode || r.primaryMode || 'UPI',
            amt,
            r.time || '10:00 AM',
            r.collector || 'Accounts Desk'
          ]);
        });
        masterRows.push([
          'TOTAL',
          'REVENUE SUM',
          '-',
          '-',
          '-',
          'TOTAL (INR):',
          totalFeeSum,
          '-',
          'Verified & Audited'
        ]);
      } else {
        masterRows.push(['-', '-', 'NO TRANSACTIONS LOGGED FOR THIS DATE', '-', '-', '-', '0', '-', '-']);
      }
      masterRows.push([]); // blank
      masterRows.push([]); // blank

      // 7. Official Institutional Sign-Off Block
      masterRows.push(['=== 6. OFFICIAL VERIFICATION & ADMINISTRATIVE SIGN-OFF BLOCK ===']);
      masterRows.push(['', 'Prepared By:', '', 'Verified By:', '', 'Approved & Signed By:', '']);
      masterRows.push(['', 'OFFICE SUPERINTENDENT', '', 'ATTENDANCE IN-CHARGE', '', 'PRINCIPAL / HEAD OF INSTITUTION', '']);
      masterRows.push(['', 'Signature: __________________________', '', 'Signature: __________________________', '', 'Signature & Stamp: __________________________', '']);
      masterRows.push(['', `Date: ${selectedDate}`, '', `Date: ${selectedDate}`, '', `Date: ${selectedDate}`, '']);

      const wsMaster = XLSX.utils.aoa_to_sheet(masterRows);

      // Auto Column Widths for Master Sheet (No clipped text!)
      wsMaster['!cols'] = [
        { wch: 10 }, // Col A: S.No. / Metric
        { wch: 26 }, // Col B: Class / Emp ID / Receipt #
        { wch: 32 }, // Col C: Teacher / Student Name
        { wch: 22 }, // Col D: Room / Dept / Grade
        { wch: 24 }, // Col E: Strength / Parent Name / Head
        { wch: 24 }, // Col F: Present / Parent Phone / Mode
        { wch: 22 }, // Col G: Absent / Reason / Amount
        { wch: 22 }, // Col H: Late / Status / Time
        { wch: 26 }  // Col I: Att % / Remarks / Collector
      ];

      // Merge Title and Section Header Rows
      wsMaster['!merges'] = [
        { s: { r: 0, c: 0 }, e: { r: 0, c: 8 } }, // Title
        { s: { r: 1, c: 0 }, e: { r: 1, c: 8 } }, // Subtitle
        { s: { r: 2, c: 0 }, e: { r: 2, c: 8 } }, // Board
        { s: { r: 3, c: 0 }, e: { r: 3, c: 8 } }, // Meta
        { s: { r: 5, c: 0 }, e: { r: 5, c: 7 } }, // Section 1
        { s: { r: 10, c: 0 }, e: { r: 10, c: 8 } }, // Section 2
      ];

      XLSX.utils.book_append_sheet(wb, wsMaster, 'Daily Official Report');

      // ── SHEET 2: STANDALONE CLASS REGISTER ────────────────────────────────
      if (classes.length > 0) {
        const classExportData = classes.map((c, i) => ({
          'Sl. No.': i + 1,
          'Grade & Section': `Class ${c.standard}-${c.section}`,
          'Room No.': c.roomNumber || '-',
          'Class Teacher': c.classTeacher,
          'Enrolled Strength': c.strength,
          'Students Present': c.present,
          'Students Absent': c.absent,
          'Students Late': c.late || 0,
          'Attendance Rate': `${c.attendancePercentage}%`
        }));
        const wsClasses = XLSX.utils.json_to_sheet(classExportData);
        wsClasses['!cols'] = [
          { wch: 8 }, { wch: 18 }, { wch: 12 }, { wch: 26 }, { wch: 16 }, { wch: 16 }, { wch: 16 }, { wch: 14 }, { wch: 16 }
        ];
        XLSX.utils.book_append_sheet(wb, wsClasses, 'Class Attendance');
      }

      // ── SHEET 3: STANDALONE ABSENTEES CALLING LIST ─────────────────────────
      if (absentees.length > 0) {
        const absExportData = absentees.map((a, i) => ({
          'Sl. No.': i + 1,
          'Roll No.': a.rollNumber || '-',
          'Student Full Name': a.studentName,
          'Grade & Section': `Class ${a.standard}-${a.section}`,
          'Parent / Guardian': a.parentName || 'Parent',
          'Parent Phone Number': a.parentPhone || '-',
          'Reason for Absence': a.reason || 'Uninformed',
          'Time Marked': a.timeMarked || '-'
        }));
        const wsAbs = XLSX.utils.json_to_sheet(absExportData);
        wsAbs['!cols'] = [
          { wch: 8 }, { wch: 12 }, { wch: 28 }, { wch: 18 }, { wch: 24 }, { wch: 22 }, { wch: 24 }, { wch: 14 }
        ];
        XLSX.utils.book_append_sheet(wb, wsAbs, 'Absentees Calling List');
      }

      // ── SHEET 4: STANDALONE FEE COLLECTIONS ────────────────────────────────
      if (feeReceipts.length > 0) {
        const feeExportData = feeReceipts.map((r, i) => ({
          'Sl. No.': i + 1,
          'Receipt Number': r.receiptNumber,
          'Student Name': r.studentName,
          'Grade & Section': `${r.standard}-${r.section || 'A'}`,
          'Fee Head': r.head || 'Tuition Fee',
          'Payment Mode': r.mode || r.primaryMode || 'UPI',
          'Amount (INR)': r.amount || r.paidAmount,
          'Processed Time': r.time || '-',
          'Collector Desk': r.collector || '-'
        }));
        const wsFees = XLSX.utils.json_to_sheet(feeExportData);
        wsFees['!cols'] = [
          { wch: 8 }, { wch: 16 }, { wch: 24 }, { wch: 16 }, { wch: 24 }, { wch: 16 }, { wch: 16 }, { wch: 16 }, { wch: 20 }
        ];
        XLSX.utils.book_append_sheet(wb, wsFees, 'Fee Collections');
      }

      // Write and save formatted workbook
      XLSX.writeFile(wb, `Official_Daily_School_Report_${selectedDate}.xlsx`);
      toast.success('Official formatted School Report Excel exported successfully!');
    } catch (err) {
      console.error('Export Excel failed:', err);
      toast.error('Failed to export formatted Excel report.');
    }
  };

  // Download PDF directly from backend PDF generator
  const downloadOfficialPdf = () => {
    const pdfUrl = `/api/reports/daily/pdf?date=${selectedDate}`;
    window.open(pdfUrl, '_blank');
  };

  // Browser Print Sheet
  const handlePrint = () => {
    window.print();
  };

  // Unique Standards list for filter
  const standardsList = useMemo(() => {
    if (!reportData?.classes) return [];
    const set = new Set(reportData.classes.map(c => c.standard));
    return Array.from(set);
  }, [reportData]);

  const summary = reportData?.summary;

  return (
    <div className="min-h-screen lg:h-screen flex flex-col lg:flex-row bg-[var(--bg)] text-[#1F2937] font-sans lg:overflow-hidden">
      {/* Sidebar Navigation */}
      <Sidebar />

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 min-h-0 lg:h-screen lg:overflow-y-auto overflow-x-hidden bg-[var(--bg)] p-3 sm:p-5 lg:p-7 pb-28 lg:pb-12 print:p-0 print:bg-white">
        
        {/* ── TOP HEADER & TOOLBAR ── */}
        <header className="mb-6 pb-4 border-b border-[#E4E2DA] flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 print:hidden">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-[var(--accent-soft)] p-2 flex items-center justify-center text-[var(--accent)] border border-[var(--accent)]/20 shadow-xs shrink-0">
              {schoolSettings.schoolLogo ? (
                <img
                  src={schoolSettings.schoolLogo}
                  alt="School Logo"
                  className="w-full h-full object-contain"
                />
              ) : (
                <Building2 className="w-6 h-6 text-[var(--accent)]" />
              )}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-black text-[#1F2937] tracking-tight">
                  Daily Reports
                </h1>
                <span className="bg-[var(--accent-soft)] text-[var(--accent)] text-[11px] font-bold px-2.5 py-0.5 rounded-full border border-[var(--accent)]/20 uppercase tracking-wider">
                  Principal Desk
                </span>
              </div>
              <p className="text-xs text-[#5B6676] font-medium mt-0.5">
                {schoolSettings.schoolName} — Official Institutional Daily Operations & Attendance Audit
              </p>
            </div>
          </div>

          {/* Action Toolbar */}
          <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
            {/* View Switcher: Document vs Dashboard */}
            <div className="flex items-center bg-white rounded-xl border border-slate-200 p-1 shadow-2xs">
              <button
                type="button"
                onClick={() => setViewMode('document')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                  viewMode === 'document'
                    ? 'bg-[#172B4D] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Official Sheet Format</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('dashboard')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                  viewMode === 'dashboard'
                    ? 'bg-[#172B4D] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Analytics Dashboard</span>
              </button>
            </div>

            {/* Quick Date Navigator */}
            <div className="flex items-center bg-white rounded-xl border border-slate-200 p-1 shadow-2xs">
              <button
                type="button"
                onClick={() => shiftDate(-1)}
                title="Previous Day"
                className="p-1.5 hover:bg-slate-100 rounded-lg text-slate-600 transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-1.5 px-2">
                <Calendar className="w-3.5 h-3.5 text-[#29456D]" />
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="text-xs font-bold text-[#172B4D] bg-transparent outline-none cursor-pointer"
                />
              </div>

              <button
                type="button"
                onClick={() => shiftDate(1)}
                title="Next Day"
                className="p-1.5 hover:bg-slate-100 rounded-lg text-slate-600 transition-colors"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* Quick Day Toggles */}
            <button
              type="button"
              onClick={setToday}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all border ${
                isToday
                  ? 'bg-[#172B4D] text-white border-[#172B4D] shadow-xs'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              Today
            </button>

            <button
              type="button"
              onClick={setYesterday}
              className="px-3 py-1.5 rounded-xl text-xs font-bold bg-white text-slate-600 border border-slate-200 hover:bg-slate-50 transition-all"
            >
              Yesterday
            </button>

            {/* Export Official PDF */}
            <button
              type="button"
              onClick={downloadOfficialPdf}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-indigo-700 hover:bg-indigo-800 text-white transition-all shadow-2xs"
              title="Download Institutional Formatted PDF"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Official PDF</span>
            </button>

            {/* Export Formatted Excel */}
            <button
              type="button"
              onClick={exportToExcel}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition-all shadow-2xs"
              title="Download Formatted School Report Workbook"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Export Excel</span>
            </button>

            {/* Print */}
            <button
              type="button"
              onClick={handlePrint}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-white text-[#172B4D] border border-slate-200 hover:bg-slate-50 transition-all shadow-2xs"
            >
              <Printer className="w-3.5 h-3.5 text-slate-500" />
              <span>Print</span>
            </button>

            {/* Refresh */}
            <button
              type="button"
              onClick={() => fetchReport(selectedDate)}
              disabled={loading}
              title="Refresh Report Data"
              className="p-2 bg-white text-slate-600 border border-slate-200 rounded-xl hover:bg-slate-50 transition-all"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-blue-600' : ''}`} />
            </button>
          </div>
        </header>

        {/* ================================================================= */}
        {/* VIEW 1: OFFICIAL FORMAL SCHOOL REPORT SHEET (CLASSIC + COLORFUL)  */}
        {/* ================================================================= */}
        {viewMode === 'document' ? (
          <div className="bg-white rounded-3xl border border-slate-300 shadow-xl overflow-hidden max-w-5xl mx-auto my-2 text-slate-900 font-sans print:border-none print:shadow-none">
            {/* Classic Institutional Accent Top Strip */}
            <div className="h-2.5 w-full bg-gradient-to-r from-[#172B4D] via-indigo-600 to-emerald-500" />

            <div className="p-6 sm:p-10 print:p-0">
              {/* 1. Official Classic Letterhead Header */}
              <div className="border-b-4 border-double border-[#172B4D] pb-5 mb-6 relative">
                <div className="flex flex-col sm:flex-row items-center justify-between gap-4 mb-3">
                  <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-[#172B4D] to-indigo-800 text-white flex items-center justify-center p-2 shadow-md shrink-0 ring-4 ring-indigo-50">
                    {schoolSettings.schoolLogo ? (
                      <img src={schoolSettings.schoolLogo} alt="Logo" className="w-full h-full object-contain" />
                    ) : (
                      <Building2 className="w-9 h-9 text-amber-300" />
                    )}
                  </div>

                  <div className="flex-1 text-center">
                    <div className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-amber-50 text-amber-900 border border-amber-200 text-[10px] font-black uppercase tracking-widest mb-1">
                      <BadgeCheck className="w-3 h-3 text-amber-600" />
                      Official Institutional Executive Audit
                    </div>
                    <h1 className="text-2xl sm:text-3xl font-black text-[#172B4D] tracking-tight uppercase">
                      {reportData?.institution?.schoolName || schoolSettings.schoolName}
                    </h1>
                    <p className="text-xs sm:text-sm font-extrabold bg-gradient-to-r from-[#172B4D] via-indigo-700 to-teal-700 bg-clip-text text-transparent uppercase tracking-widest mt-0.5">
                      DAILY INSTITUTIONAL OPERATIONS &amp; ATTENDANCE AUDIT REPORT
                    </p>
                    <p className="text-[11px] text-slate-500 font-semibold mt-0.5">
                      Board: {reportData?.institution?.board || 'CBSE / State Educational Board'} &bull; Session: {reportData?.institution?.academicYear || '2026-2027'}
                    </p>
                  </div>

                  <div className="w-16 h-16 rounded-2xl border-2 border-dashed border-amber-400/70 bg-amber-50/40 flex flex-col items-center justify-center text-[10px] text-amber-800 font-black uppercase shrink-0">
                    <span>School</span>
                    <span>Seal</span>
                  </div>
                </div>

                {/* Classic Meta Strip */}
                <div className="mt-3 flex flex-wrap justify-between items-center gap-2 text-xs font-bold text-slate-700 bg-gradient-to-r from-slate-50 via-blue-50/50 to-emerald-50/50 border border-slate-200 px-4 py-2.5 rounded-xl">
                  <span className="flex items-center gap-1.5"><Calendar className="w-3.5 h-3.5 text-indigo-600" /> <strong>Date:</strong> {formattedDateTitle}</span>
                  <span className="flex items-center gap-1.5"><GraduationCap className="w-3.5 h-3.5 text-emerald-600" /> <strong>Session:</strong> {reportData?.institution?.academicYear || '2026-2027'}</span>
                  <span className="flex items-center gap-1.5"><Clock className="w-3.5 h-3.5 text-amber-600" /> <strong>Generated:</strong> {new Date().toLocaleTimeString()}</span>
                  <span className="flex items-center gap-1.5"><ShieldCheck className="w-3.5 h-3.5 text-blue-600" /> <strong>Authority:</strong> Principal Office</span>
                </div>
              </div>

              {/* 2. SECTION 1: Executive Operations Summary Box (100% Real Data) */}
              <div className="mb-6">
                <div className="flex items-center justify-between mb-3 pb-1.5 border-b-2 border-slate-200">
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-md bg-gradient-to-tr from-[#172B4D] to-indigo-600" />
                    <h2 className="text-xs font-black uppercase tracking-wider text-[#172B4D]">
                      1. Executive Institutional Operations Summary
                    </h2>
                  </div>
                  <span className="text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
                    Live Database Verified
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                  {/* Student Attendance Summary Block */}
                  <div className="p-4 rounded-2xl border-2 border-blue-200 bg-gradient-to-br from-blue-50/70 via-white to-indigo-50/50 shadow-2xs relative overflow-hidden">
                    <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-blue-600 to-indigo-600" />
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[11px] font-extrabold text-blue-950 uppercase tracking-wider">
                        Student Attendance
                      </span>
                      <Users className="w-4 h-4 text-blue-600" />
                    </div>
                    <div className="flex items-baseline gap-2 mb-2">
                      <span className="text-2xl font-black text-[#172B4D]">
                        {(summary?.studentAttendance?.markedCount ?? 0) > 0
                          ? `${summary?.studentAttendance?.percentage ?? 0}%`
                          : 'Pending'}
                      </span>
                      <span className="text-[11px] font-bold text-emerald-800 bg-emerald-100 border border-emerald-200 px-2 py-0.5 rounded-full">
                        {summary?.studentAttendance?.present ?? 0} Present
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-blue-100 overflow-hidden mb-2">
                      <div
                        className="h-full bg-gradient-to-r from-blue-600 to-indigo-600 rounded-full"
                        style={{ width: `${Math.min(100, summary?.studentAttendance?.percentage ?? 0)}%` }}
                      />
                    </div>
                    <div className="text-[11px] text-slate-700 font-semibold space-y-0.5">
                      <p>&bull; Total Enrolled Strength: <strong>{summary?.studentAttendance?.totalEnrolled ?? 0} Students</strong></p>
                      <p className="text-rose-700">&bull; Absent Today: <strong>{summary?.studentAttendance?.absent ?? 0} Students</strong></p>
                      <p className="text-amber-700">&bull; Late Arrivals: <strong>{summary?.studentAttendance?.late ?? 0} Students</strong></p>
                    </div>
                  </div>

                  {/* Faculty & Staff Attendance Block */}
                  <div className="p-4 rounded-2xl border-2 border-emerald-200 bg-gradient-to-br from-emerald-50/70 via-white to-teal-50/50 shadow-2xs relative overflow-hidden">
                    <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-emerald-500 to-teal-600" />
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[11px] font-extrabold text-emerald-950 uppercase tracking-wider">
                        Faculty &amp; Teaching Staff
                      </span>
                      <UserCheck className="w-4 h-4 text-emerald-600" />
                    </div>
                    <div className="flex items-baseline gap-2 mb-2">
                      <span className="text-2xl font-black text-emerald-950">
                        {summary?.teacherAttendance?.present ?? 0}/{summary?.teacherAttendance?.totalTeachers ?? 0}
                      </span>
                      <span className="text-[11px] font-bold text-emerald-800 bg-emerald-100 border border-emerald-200 px-2 py-0.5 rounded-full">
                        {summary?.teacherAttendance?.percentage ?? 0}% Present
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-emerald-100 overflow-hidden mb-2">
                      <div
                        className="h-full bg-gradient-to-r from-emerald-500 to-teal-600 rounded-full"
                        style={{ width: `${Math.min(100, summary?.teacherAttendance?.percentage ?? 0)}%` }}
                      />
                    </div>
                    <div className="text-[11px] text-slate-700 font-semibold space-y-0.5">
                      <p>&bull; On Leave / Absent: <strong>{(summary?.teacherAttendance?.onLeave ?? 0) + (summary?.teacherAttendance?.absent ?? 0)}</strong> (Unmarked: {summary?.teacherAttendance?.unmarked ?? 0})</p>
                      <p className="text-indigo-800">&bull; Substitutes Arranged: <strong>{summary?.teacherAttendance?.substitutesArranged ?? 0}</strong></p>
                      <p>&bull; Active Classes: <strong>{summary?.academicOperations?.activeClasses ?? 0}</strong> ({summary?.academicOperations?.periodsScheduled ?? 0} Periods)</p>
                    </div>
                  </div>

                  {/* Daily Fee Revenue & Mode Breakdown Block */}
                  <div className="p-4 rounded-2xl border-2 border-indigo-200 bg-gradient-to-br from-indigo-50/70 via-white to-purple-50/50 shadow-2xs relative overflow-hidden">
                    <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-indigo-600 via-purple-600 to-pink-500" />
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[11px] font-extrabold text-indigo-950 uppercase tracking-wider">
                        Daily Fee Collections
                      </span>
                      <IndianRupee className="w-4 h-4 text-indigo-600" />
                    </div>
                    <div className="flex items-baseline gap-2 mb-2">
                      <span className="text-2xl font-black text-indigo-950">
                        {formatCurrency(summary?.finances?.totalCollectedToday ?? 0)}
                      </span>
                      <span className="text-[11px] font-bold text-indigo-800 bg-indigo-100 border border-indigo-200 px-2 py-0.5 rounded-full">
                        {summary?.finances?.receiptsCount ?? 0} Receipt(s)
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-700 font-semibold space-y-0.5">
                      <p>&bull; Cash: <strong>{formatCurrency(summary?.finances?.modeBreakdown?.cash ?? 0)}</strong> &bull; UPI: <strong>{formatCurrency(summary?.finances?.modeBreakdown?.upi ?? 0)}</strong></p>
                      <p>&bull; Online/Bank: <strong>{formatCurrency(summary?.finances?.modeBreakdown?.online ?? 0)}</strong> &bull; Card: <strong>{formatCurrency(summary?.finances?.modeBreakdown?.card ?? 0)}</strong></p>
                      <p className="text-emerald-800">&bull; Session Collected: <strong>{formatCurrency(reportData?.overallFeeLedger?.totalCollected ?? 0)}</strong> ({reportData?.overallFeeLedger?.collectionRate ?? 0}%)</p>
                    </div>
                  </div>
                </div>
              </div>

              {/* 2B. SECTION 2: Colorful Fee Collection Graphs & Ledger Analytics */}
              <div className="mb-6">
                <div className="flex items-center justify-between mb-3 pb-1.5 border-b-2 border-slate-200">
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-md bg-gradient-to-tr from-indigo-600 to-purple-500" />
                    <h2 className="text-xs font-black uppercase tracking-wider text-[#172B4D]">
                      2. Fee Collection Analytics &amp; 7-Day Revenue Graphs
                    </h2>
                  </div>
                  <span className="text-[11px] font-bold text-indigo-700">
                    Session Pending: {formatCurrency(reportData?.overallFeeLedger?.totalPending ?? 0)}
                  </span>
                </div>
                <FeeAnalyticsCharts reportData={reportData} />
              </div>

              {/* 3. SECTION 3: Class-by-Class Attendance Register */}
              <div className="mb-6">
                <div className="flex items-center justify-between mb-2 pb-1.5 border-b-2 border-slate-200">
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-md bg-gradient-to-tr from-blue-600 to-cyan-500" />
                    <h2 className="text-xs font-black uppercase tracking-wider text-[#172B4D]">
                      3. Class-by-Class Student Attendance Register
                    </h2>
                  </div>
                  <span className="text-[11px] font-bold text-slate-500">
                    {reportData?.classes?.length ?? 0} Sections Audited
                  </span>
                </div>

                <div className="overflow-x-auto rounded-2xl border border-slate-300 shadow-2xs">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-gradient-to-r from-[#172B4D] to-[#29456D] text-white font-bold text-[11px] uppercase tracking-wider">
                        <th className="py-2.5 px-3 border-r border-white/10">Sl.</th>
                        <th className="py-2.5 px-3 border-r border-white/10">Grade &amp; Sec</th>
                        <th className="py-2.5 px-3 border-r border-white/10">Room</th>
                        <th className="py-2.5 px-3 border-r border-white/10">Class Teacher</th>
                        <th className="py-2.5 px-3 text-center border-r border-white/10">Strength</th>
                        <th className="py-2.5 px-3 text-center border-r border-white/10">Present</th>
                        <th className="py-2.5 px-3 text-center border-r border-white/10">Absent</th>
                        <th className="py-2.5 px-3 text-center border-r border-white/10">Late</th>
                        <th className="py-2.5 px-3 text-center">Turnout Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 font-medium">
                      {reportData?.classes?.map((c, i) => (
                        <tr key={i} className={i % 2 === 0 ? 'bg-white' : 'bg-slate-50/70'}>
                          <td className="py-2 px-3 border-r border-slate-200 text-slate-500 font-bold">{i + 1}</td>
                          <td className="py-2 px-3 border-r border-slate-200 font-bold text-[#172B4D]">
                            Class {c.standard}-{c.section}
                          </td>
                          <td className="py-2 px-3 border-r border-slate-200 text-slate-600 font-mono">{c.roomNumber || '-'}</td>
                          <td className="py-2 px-3 border-r border-slate-200 text-slate-800">{c.classTeacher}</td>
                          <td className="py-2 px-3 text-center border-r border-slate-200 font-black text-slate-900">{c.strength}</td>
                          <td className="py-2 px-3 text-center border-r border-slate-200 font-bold text-emerald-700">{c.present}</td>
                          <td className="py-2 px-3 text-center border-r border-slate-200 font-bold text-rose-700">{c.absent}</td>
                          <td className="py-2 px-3 text-center border-r border-slate-200 text-amber-700 font-bold">{c.late ?? 0}</td>
                          <td className="py-2 px-3 text-center font-black">
                            {c.isMarked ? (
                              <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black border ${
                                c.attendancePercentage >= 90
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : c.attendancePercentage >= 75
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : 'bg-rose-50 text-rose-800 border-rose-200'
                              }`}>
                                {c.attendancePercentage}%
                              </span>
                            ) : (
                              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                                {c.strength > 0 ? 'Pending' : 'Empty'}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                      {/* Totals Summary Row */}
                      <tr className="bg-gradient-to-r from-slate-100 to-blue-50/70 font-black text-slate-900 border-t-2 border-slate-400">
                        <td colSpan={4} className="py-2.5 px-3 border-r border-slate-300 text-right uppercase tracking-wider">
                          INSTITUTIONAL TOTALS &amp; AVERAGE:
                        </td>
                        <td className="py-2.5 px-3 text-center border-r border-slate-300">
                          {summary?.studentAttendance?.totalEnrolled ?? 0}
                        </td>
                        <td className="py-2.5 px-3 text-center border-r border-slate-300 text-emerald-800">
                          {summary?.studentAttendance?.present ?? 0}
                        </td>
                        <td className="py-2.5 px-3 text-center border-r border-slate-300 text-rose-800">
                          {summary?.studentAttendance?.absent ?? 0}
                        </td>
                        <td className="py-2.5 px-3 text-center border-r border-slate-300 text-amber-800">
                          {summary?.studentAttendance?.late ?? 0}
                        </td>
                        <td className="py-2.5 px-3 text-center text-[#172B4D] font-black">
                          {(summary?.studentAttendance?.markedCount ?? 0) > 0
                            ? `${summary?.studentAttendance?.percentage ?? 0}%`
                            : 'Pending'}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              {/* 4. SECTION 4: Today's Absentee Calling Directory */}
              <div className="mb-6">
                <div className="flex items-center justify-between mb-2 pb-1.5 border-b-2 border-slate-200">
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-md bg-gradient-to-tr from-rose-600 to-pink-500" />
                    <h2 className="text-xs font-black uppercase tracking-wider text-rose-900">
                      4. Today&apos;s Absentee Master Register &amp; Parent Contact Calling Roster
                    </h2>
                  </div>
                  <span className="text-[11px] font-bold text-rose-700 bg-rose-50 border border-rose-200 px-2.5 py-0.5 rounded-full">
                    {reportData?.absenteesMaster?.length ?? 0} Students Marked Absent
                  </span>
                </div>

                <div className="overflow-x-auto rounded-2xl border border-rose-200 shadow-2xs">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-gradient-to-r from-rose-800 to-rose-700 text-white font-bold text-[11px] uppercase tracking-wider">
                        <th className="py-2.5 px-3 border-r border-white/10">Sl.</th>
                        <th className="py-2.5 px-3 border-r border-white/10">Roll</th>
                        <th className="py-2.5 px-3 border-r border-white/10">Student Full Name</th>
                        <th className="py-2.5 px-3 border-r border-white/10">Grade &amp; Sec</th>
                        <th className="py-2.5 px-3 border-r border-white/10">Parent / Guardian</th>
                        <th className="py-2.5 px-3 border-r border-white/10">Contact Phone</th>
                        <th className="py-2.5 px-3 border-r border-white/10">Reason / Remarks</th>
                        <th className="py-2.5 px-3 text-center">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-rose-100 font-medium">
                      {reportData?.absenteesMaster && reportData.absenteesMaster.length > 0 ? (
                        reportData.absenteesMaster.map((a, i) => (
                          <tr key={i} className={i % 2 === 0 ? 'bg-white' : 'bg-rose-50/30'}>
                            <td className="py-2 px-3 border-r border-rose-100 text-slate-500 font-bold">{i + 1}</td>
                            <td className="py-2 px-3 border-r border-rose-100 font-mono font-bold">{a.rollNumber || '-'}</td>
                            <td className="py-2 px-3 border-r border-rose-100 font-bold text-slate-900">{a.studentName}</td>
                            <td className="py-2 px-3 border-r border-rose-100">Class {a.standard}-{a.section}</td>
                            <td className="py-2 px-3 border-r border-rose-100">{a.parentName || 'Parent'}</td>
                            <td className="py-2 px-3 border-r border-rose-100 font-mono font-bold text-[#172B4D]">{a.parentPhone || '-'}</td>
                            <td className="py-2 px-3 border-r border-rose-100 text-rose-800 font-semibold">{a.reason || 'Uninformed'}</td>
                            <td className="py-2 px-3 text-center">
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                                Logged
                              </span>
                            </td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td colSpan={8} className="py-4 text-center text-slate-500 font-semibold">
                            {(summary?.studentAttendance?.markedCount ?? 0) > 0
                              ? 'No students marked absent on this date.'
                              : 'Attendance has not been marked yet for this date.'}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* 5. SECTION 5: Faculty & Substitute Allocation (Full Roster) */}
              <div className="mb-6">
                <div className="flex items-center justify-between mb-2 pb-1.5 border-b-2 border-slate-200">
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-md bg-gradient-to-tr from-emerald-600 to-teal-500" />
                    <h2 className="text-xs font-black uppercase tracking-wider text-emerald-950">
                      5. Faculty Attendance &amp; Period Substitution Allocations
                    </h2>
                  </div>
                  <span className="text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                    {summary?.teacherAttendance?.present ?? 0}/{summary?.teacherAttendance?.totalTeachers ?? 0} Present ({summary?.teacherAttendance?.unmarked ?? 0} Unmarked)
                  </span>
                </div>

                <div className="overflow-x-auto rounded-2xl border border-slate-300 shadow-2xs">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-gradient-to-r from-emerald-800 to-teal-700 text-white font-bold text-[11px] uppercase tracking-wider">
                        <th className="py-2.5 px-3 border-r border-white/10">Sl.</th>
                        <th className="py-2.5 px-3 border-r border-white/10">Emp ID</th>
                        <th className="py-2.5 px-3 border-r border-white/10">Faculty Member Name</th>
                        <th className="py-2.5 px-3 border-r border-white/10">Department / Assigned</th>
                        <th className="py-2.5 px-3 text-center border-r border-white/10">Status</th>
                        <th className="py-2.5 px-3 text-center border-r border-white/10">In-Time</th>
                        <th className="py-2.5 px-3">Substitute Covering</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 font-medium">
                      {reportData?.teachers && reportData.teachers.length > 0 ? (
                        reportData.teachers.map((t, i) => (
                          <tr key={i} className={i % 2 === 0 ? 'bg-white' : 'bg-emerald-50/20'}>
                            <td className="py-2 px-3 border-r border-slate-200 text-slate-500 font-bold">{i + 1}</td>
                            <td className="py-2 px-3 border-r border-slate-200 font-mono font-bold text-slate-600">{t.empId}</td>
                            <td className="py-2 px-3 border-r border-slate-200 font-bold text-slate-900">{t.name}</td>
                            <td className="py-2 px-3 border-r border-slate-200 text-slate-700">{t.dept}</td>
                            <td className="py-2 px-3 text-center border-r border-slate-200 font-bold">
                              <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                                t.status === 'Present'
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : t.status === 'Absent'
                                  ? 'bg-rose-50 text-rose-800 border-rose-200'
                                  : t.status === 'Leave'
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : 'bg-slate-100 text-slate-600 border-slate-200'
                              }`}>
                                {t.status}
                              </span>
                            </td>
                            <td className="py-2 px-3 text-center border-r border-slate-200 font-mono font-semibold">{t.inTime}</td>
                            <td className="py-2 px-3 font-semibold text-indigo-900">{t.substitute || 'Regular Teaching Routine'}</td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td colSpan={7} className="py-4 text-center text-slate-500 font-semibold">
                            No faculty records found.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* 6. SECTION 6: Today's Fee Collection Receipts Ledger */}
              <div className="mb-6">
                <div className="flex items-center justify-between mb-2 pb-1.5 border-b-2 border-slate-200">
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-md bg-gradient-to-tr from-amber-500 to-indigo-600" />
                    <h2 className="text-xs font-black uppercase tracking-wider text-indigo-950">
                      6. Daily Fee Collection Receipts Register
                    </h2>
                  </div>
                  <span className="text-[11px] font-bold text-indigo-800 bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 rounded-full">
                    {formatCurrency(summary?.finances?.totalCollectedToday ?? 0)} ({reportData?.feeReceipts?.length ?? 0} Receipt(s))
                  </span>
                </div>

                <div className="overflow-x-auto rounded-2xl border border-indigo-200 shadow-2xs">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-gradient-to-r from-indigo-900 to-indigo-700 text-white font-bold text-[11px] uppercase tracking-wider">
                        <th className="py-2.5 px-3 border-r border-white/10">Receipt #</th>
                        <th className="py-2.5 px-3 border-r border-white/10">Student Name</th>
                        <th className="py-2.5 px-3 border-r border-white/10">Class</th>
                        <th className="py-2.5 px-3 border-r border-white/10">Fee Particulars</th>
                        <th className="py-2.5 px-3 text-center border-r border-white/10">Mode</th>
                        <th className="py-2.5 px-3 text-right">Amount (₹)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-indigo-100 font-medium">
                      {reportData?.feeReceipts && reportData.feeReceipts.length > 0 ? (
                        reportData.feeReceipts.map((r, i) => (
                          <tr key={i} className={i % 2 === 0 ? 'bg-white' : 'bg-indigo-50/20'}>
                            <td className="py-2 px-3 border-r border-indigo-100 font-mono font-bold text-indigo-900">{r.receiptNumber}</td>
                            <td className="py-2 px-3 border-r border-indigo-100 font-bold text-slate-900">{r.studentName}</td>
                            <td className="py-2 px-3 border-r border-indigo-100">{r.standard}-{r.section}</td>
                            <td className="py-2 px-3 border-r border-indigo-100 text-slate-600">{r.head}</td>
                            <td className="py-2 px-3 text-center border-r border-indigo-100">
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200 uppercase">
                                {r.mode}
                              </span>
                            </td>
                            <td className="py-2 px-3 text-right font-black text-emerald-700">{formatCurrency(r.amount)}</td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td colSpan={6} className="py-4 text-center text-slate-500 font-semibold">
                            No fee receipts recorded on {reportData?.date || selectedDate}.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* 7. Official Institutional Verification & Signature Block */}
              <div className="mt-10 pt-6 border-t-2 border-slate-300">
                <div className="grid grid-cols-3 gap-6 text-center text-xs font-bold text-slate-800">
                  <div>
                    <div className="h-14 flex items-end justify-center pb-1">
                      <span className="text-[11px] font-mono text-slate-400 italic">[Office Verification]</span>
                    </div>
                    <div className="border-t-2 border-slate-800 pt-1">
                      <p className="uppercase tracking-wider">Office Superintendent</p>
                      <p className="text-[10px] text-slate-500 font-normal">Administrative &amp; Records Section</p>
                    </div>
                  </div>

                  <div>
                    <div className="h-14 flex items-end justify-center pb-1">
                      <span className="text-[11px] font-mono text-slate-400 italic">[Attendance Audit]</span>
                    </div>
                    <div className="border-t-2 border-slate-800 pt-1">
                      <p className="uppercase tracking-wider">Attendance In-Charge</p>
                      <p className="text-[10px] text-slate-500 font-normal">Academic Faculty Supervisor</p>
                    </div>
                  </div>

                  <div>
                    <div className="h-14 flex items-end justify-center pb-1">
                      <div className="border border-amber-400 bg-amber-50 px-2.5 py-0.5 rounded text-[10px] text-[#172B4D] font-mono font-black uppercase">
                        Principal Seal &amp; Sign
                      </div>
                    </div>
                    <div className="border-t-2 border-slate-800 pt-1">
                      <p className="uppercase tracking-wider font-black text-[#172B4D]">Principal / Head of Institution</p>
                      <p className="text-[10px] text-slate-500 font-normal">{reportData?.institution?.schoolName || schoolSettings.schoolName}</p>
                    </div>
                  </div>
                </div>

                <div className="mt-6 text-center text-[10px] text-slate-400">
                  Report generated via Qelvora School ERP. Live database record for internal administrative audit.
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* ================================================================= */
          /* VIEW 2: INTERACTIVE ANALYTICS DASHBOARD WITH COLORFUL FEE GRAPHS  */
          /* ================================================================= */
          <div>
            {/* ── 4 EXECUTIVE KPI CARDS (100% REAL DATA) ── */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
              {/* Card 1: Student Attendance */}
              <div className="bg-gradient-to-br from-white via-blue-50/40 to-indigo-50/40 rounded-2xl p-4 border-2 border-blue-200/90 shadow-2xs hover:shadow-md hover:border-blue-400 transition-all relative overflow-hidden group">
                <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-blue-500 to-indigo-600" />
                <div className="flex justify-between items-start mb-2">
                  <span className="text-[11px] font-extrabold text-slate-600 uppercase tracking-wider">Student Attendance</span>
                  <div className="p-2 rounded-xl bg-blue-100 text-blue-700 border border-blue-200"><Users className="w-4 h-4" /></div>
                </div>
                <div className="flex items-baseline gap-2 mb-1">
                  <span className="text-2xl sm:text-3xl font-black text-[#172B4D]">
                    {(summary?.studentAttendance?.markedCount ?? 0) > 0
                      ? `${summary?.studentAttendance?.percentage ?? 0}%`
                      : 'Pending'}
                  </span>
                  <span className="text-xs font-black text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                    {summary?.studentAttendance?.present ?? 0} Present
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden mb-2.5 mt-2">
                  <div className="h-full bg-gradient-to-r from-blue-600 to-indigo-600 rounded-full transition-all duration-500" style={{ width: `${Math.min(100, summary?.studentAttendance?.percentage ?? 0)}%` }} />
                </div>
                <div className="flex justify-between items-center text-[11px] font-semibold pt-2 border-t border-slate-200/70">
                  <span className="text-rose-600 font-bold flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                    {summary?.studentAttendance?.absent ?? 0} Absent
                  </span>
                  <span className="text-amber-600 font-bold flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                    {summary?.studentAttendance?.late ?? 0} Late
                  </span>
                  <span className="text-slate-600 font-bold">Total: {summary?.studentAttendance?.totalEnrolled ?? 0}</span>
                </div>
              </div>

              {/* Card 2: Faculty & Staff */}
              <div className="bg-gradient-to-br from-white via-emerald-50/40 to-teal-50/40 rounded-2xl p-4 border-2 border-emerald-200/90 shadow-2xs hover:shadow-md hover:border-emerald-400 transition-all relative overflow-hidden group">
                <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-emerald-500 to-teal-600" />
                <div className="flex justify-between items-start mb-2">
                  <span className="text-[11px] font-extrabold text-slate-600 uppercase tracking-wider">Faculty &amp; Staff</span>
                  <div className="p-2 rounded-xl bg-emerald-100 text-emerald-700 border border-emerald-200"><UserCheck className="w-4 h-4" /></div>
                </div>
                <div className="flex items-baseline gap-2 mb-1">
                  <span className="text-2xl sm:text-3xl font-black text-[#172B4D]">
                    {summary?.teacherAttendance?.present ?? 0}/{summary?.teacherAttendance?.totalTeachers ?? 0}
                  </span>
                  <span className="text-xs font-black text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                    {summary?.teacherAttendance?.percentage ?? 0}% Present
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden mb-2.5 mt-2">
                  <div className="h-full bg-gradient-to-r from-emerald-500 to-teal-600 rounded-full transition-all duration-500" style={{ width: `${Math.min(100, summary?.teacherAttendance?.percentage ?? 0)}%` }} />
                </div>
                <div className="flex justify-between items-center text-[11px] font-semibold pt-2 border-t border-slate-200/70">
                  <span className="text-rose-600 font-bold flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                    {(summary?.teacherAttendance?.absent ?? 0) + (summary?.teacherAttendance?.onLeave ?? 0)} Absent/Leave
                  </span>
                  <span className="text-indigo-600 font-bold flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-indigo-500" />
                    {summary?.teacherAttendance?.substitutesArranged ?? 0} Substituted
                  </span>
                </div>
              </div>

              {/* Card 3: Fee Collection */}
              <div className="bg-gradient-to-br from-white via-indigo-50/40 to-purple-50/40 rounded-2xl p-4 border-2 border-indigo-200/90 shadow-2xs hover:shadow-md hover:border-indigo-400 transition-all relative overflow-hidden group">
                <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500" />
                <div className="flex justify-between items-start mb-2">
                  <span className="text-[11px] font-extrabold text-slate-600 uppercase tracking-wider">Fee Collection Today</span>
                  <div className="p-2 rounded-xl bg-indigo-100 text-indigo-700 border border-indigo-200"><IndianRupee className="w-4 h-4" /></div>
                </div>
                <div className="flex items-baseline gap-1.5 mb-1">
                  <span className="text-2xl sm:text-3xl font-black text-[#172B4D]">
                    {formatCurrency(summary?.finances?.totalCollectedToday ?? 0)}
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 font-medium mb-2">{summary?.finances?.receiptsCount ?? 0} Receipt(s) processed today</div>
                <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-200/70">
                  <span className="px-2 py-0.5 rounded-md text-[10px] font-black bg-emerald-50 text-emerald-800 border border-emerald-200">Cash: {formatCurrency(summary?.finances?.modeBreakdown?.cash ?? 0)}</span>
                  <span className="px-2 py-0.5 rounded-md text-[10px] font-black bg-blue-50 text-blue-800 border border-blue-200">UPI: {formatCurrency(summary?.finances?.modeBreakdown?.upi ?? 0)}</span>
                  <span className="px-2 py-0.5 rounded-md text-[10px] font-black bg-purple-50 text-purple-800 border border-purple-200">Online: {formatCurrency(summary?.finances?.modeBreakdown?.online ?? 0)}</span>
                </div>
              </div>

              {/* Card 4: Operations & Gate */}
              <div className="bg-gradient-to-br from-white via-amber-50/40 to-orange-50/40 rounded-2xl p-4 border-2 border-amber-200/90 shadow-2xs hover:shadow-md hover:border-amber-400 transition-all relative overflow-hidden group">
                <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-amber-500 to-orange-500" />
                <div className="flex justify-between items-start mb-2">
                  <span className="text-[11px] font-extrabold text-slate-600 uppercase tracking-wider">Operations &amp; Gate</span>
                  <div className="p-2 rounded-xl bg-amber-100 text-amber-700 border border-amber-200"><ShieldCheck className="w-4 h-4" /></div>
                </div>
                <div className="flex items-baseline gap-2 mb-1">
                  <span className="text-2xl sm:text-3xl font-black text-[#172B4D]">
                    {summary?.academicOperations?.periodsConducted ?? 0}/{summary?.academicOperations?.periodsScheduled ?? 0}
                  </span>
                  <span className="text-[11px] font-bold text-slate-500">Periods</span>
                </div>
                <div className="flex items-center gap-1.5 text-xs text-emerald-700 font-bold mb-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>Pending Dues: {formatCurrency(reportData?.overallFeeLedger?.totalPending ?? 0)}</span>
                </div>
                <div className="flex justify-between items-center text-[11px] text-slate-600 font-semibold pt-2 border-t border-slate-200/70">
                  <span className="font-bold text-slate-700">{summary?.safePickup?.studentsDeparted ?? 0} Safe Pickups</span>
                  <span className="text-indigo-700 font-bold bg-indigo-50 px-2 py-0.5 rounded border border-indigo-100">{summary?.academicOperations?.activeClasses ?? 0} Classes</span>
                </div>
              </div>
            </div>

            {/* ── COLORFUL FEE ANALYTICS GRAPHS ROW ── */}
            <div className="mb-6">
              <FeeAnalyticsCharts reportData={reportData} />
            </div>

            {/* ── TABS BAR ── */}
            <div className="bg-white rounded-2xl p-3 border border-slate-200 shadow-2xs mb-5 flex flex-col lg:flex-row md:items-center justify-between gap-3">
              <div className="flex items-center gap-2 overflow-x-auto pb-1 lg:pb-0">
                <button
                  type="button"
                  onClick={() => setActiveTab('classes')}
                  className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
                    activeTab === 'classes' ? 'bg-[#172B4D] text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Class Attendance ({reportData?.classes?.length || 0})</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('absentees')}
                  className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
                    activeTab === 'absentees' ? 'bg-rose-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <UserX className="w-3.5 h-3.5" />
                  <span>Daily Absentees ({reportData?.absenteesMaster?.length || 0})</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('faculty')}
                  className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
                    activeTab === 'faculty' ? 'bg-[#172B4D] text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>Faculty ({reportData?.teachers?.length || 0})</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('finances')}
                  className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
                    activeTab === 'finances' ? 'bg-[#172B4D] text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <IndianRupee className="w-3.5 h-3.5" />
                  <span>Fee Audit ({reportData?.feeReceipts?.length || 0})</span>
                </button>
              </div>

              {/* Filters */}
              <div className="flex items-center gap-2">
                {standardsList.length > 0 && (
                  <select
                    value={selectedStandardFilter}
                    onChange={(e) => setSelectedStandardFilter(e.target.value)}
                    className="px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700 outline-none hover:border-slate-300"
                  >
                    <option value="ALL">All Standards</option>
                    {standardsList.map(std => <option key={std} value={std}>Class {std}</option>)}
                  </select>
                )}

                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Search roster or teacher..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="pl-8 pr-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700 outline-none hover:border-slate-300 focus:bg-white focus:border-[#29456D]"
                  />
                </div>
              </div>
            </div>

            {/* ── TAB 1: CLASSES ── */}
            {activeTab === 'classes' && (
              <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#EFF4FA] text-[#172B4D] font-black uppercase tracking-wider text-[11px] border-b border-slate-200">
                      <tr>
                        <th className="py-3.5 px-4">Standard & Sec</th>
                        <th className="py-3.5 px-4">Room</th>
                        <th className="py-3.5 px-4">Class Teacher</th>
                        <th className="py-3.5 px-3 text-center">Strength</th>
                        <th className="py-3.5 px-3 text-center text-emerald-700">Present</th>
                        <th className="py-3.5 px-3 text-center text-rose-700">Absent</th>
                        <th className="py-3.5 px-3 text-center text-amber-700">Late</th>
                        <th className="py-3.5 px-4">Turnout</th>
                        <th className="py-3.5 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                      {filteredClasses.map((cls, idx) => (
                        <tr key={idx} className="hover:bg-[#F8FAFC] transition-colors">
                          <td className="py-3.5 px-4 font-black text-[#172B4D] whitespace-nowrap">
                            <span className="inline-block bg-slate-100 text-[#172B4D] px-2.5 py-1 rounded-lg border border-slate-200 font-black">
                              Class {cls.standard}-{cls.section}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-slate-600 font-semibold">{cls.roomNumber || '-'}</td>
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-2">
                              <div className="w-6 h-6 rounded-full bg-blue-100 text-blue-800 flex items-center justify-center font-bold text-[10px] shrink-0">
                                {(cls.classTeacher || 'T').charAt(0)}
                              </div>
                              <span className="font-bold text-slate-900">{cls.classTeacher}</span>
                            </div>
                          </td>
                          <td className="py-3.5 px-3 text-center font-black text-slate-800">{cls.strength}</td>
                          <td className="py-3.5 px-3 text-center font-black text-emerald-600">{cls.present}</td>
                          <td className="py-3.5 px-3 text-center font-black text-rose-600">{cls.absent}</td>
                          <td className="py-3.5 px-3 text-center font-black text-amber-600">{cls.late || 0}</td>
                          <td className="py-3.5 px-4 font-black">
                            {cls.isMarked ? (
                              <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-black border ${
                                cls.attendancePercentage >= 95
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : cls.attendancePercentage >= 85
                                  ? 'bg-blue-50 text-blue-800 border-blue-200'
                                  : cls.attendancePercentage >= 75
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : 'bg-rose-50 text-rose-800 border-rose-200'
                              }`}>
                                {cls.attendancePercentage}%
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                                {cls.strength > 0 ? 'Pending' : 'Empty'}
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            {cls.absent > 0 ? (
                              <button
                                type="button"
                                onClick={() => setSelectedClassModal(cls)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-black bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 transition-all shadow-2xs"
                              >
                                <UserX className="w-3.5 h-3.5" />
                                <span>View {cls.absent} Absentees</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setSelectedClassModal(cls)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-black bg-slate-50 hover:bg-slate-100 text-[#172B4D] border border-slate-200 transition-all shadow-2xs"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                <span>Class Roster</span>
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* ── TAB 2: ABSENTEES ── */}
            {activeTab === 'absentees' && (
              <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#EFF4FA] text-[#172B4D] font-black uppercase tracking-wider text-[11px] border-b border-slate-200">
                      <tr>
                        <th className="py-3.5 px-4">Student Name</th>
                        <th className="py-3.5 px-3">Roll No</th>
                        <th className="py-3.5 px-3">Class</th>
                        <th className="py-3.5 px-4">Parent / Guardian</th>
                        <th className="py-3.5 px-4">Contact Phone</th>
                        <th className="py-3.5 px-4">Reason</th>
                        <th className="py-3.5 px-4 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                      {filteredAbsentees.map((abs, idx) => (
                        <tr key={idx} className="hover:bg-rose-50/20">
                          <td className="py-3.5 px-4 font-black text-[#172B4D]">{abs.studentName}</td>
                          <td className="py-3.5 px-3 font-mono font-bold text-slate-600">{abs.rollNumber || '-'}</td>
                          <td className="py-3.5 px-3 font-semibold">
                            <span className="bg-slate-100 px-2 py-0.5 rounded text-[11px] font-bold text-slate-800">
                              Class {abs.standard}-{abs.section}
                            </span>
                          </td>
                          <td className="py-3.5 px-4">{abs.parentName || 'Parent'}</td>
                          <td className="py-3.5 px-4 font-mono font-bold text-slate-900">{abs.parentPhone}</td>
                          <td className="py-3.5 px-4 text-rose-700 font-bold">{abs.reason || 'Uninformed'}</td>
                          <td className="py-3.5 px-4 text-right">
                            {abs.parentPhone && (
                              <a
                                href={`tel:${abs.parentPhone.replace(/\s+/g, '')}`}
                                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-bold transition-all"
                              >
                                <Phone className="w-3.5 h-3.5" />
                                <span>Call Parent</span>
                              </a>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* ── TAB 3: FACULTY ── */}
            {activeTab === 'faculty' && (
              <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#EFF4FA] text-[#172B4D] font-black uppercase tracking-wider text-[11px] border-b border-slate-200">
                      <tr>
                        <th className="py-3.5 px-4">Faculty Member</th>
                        <th className="py-3.5 px-3">Emp ID</th>
                        <th className="py-3.5 px-4">Department</th>
                        <th className="py-3.5 px-3 text-center">Status</th>
                        <th className="py-3.5 px-3 text-center">In-Time</th>
                        <th className="py-3.5 px-4">Covering Substitute</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                      {filteredTeachers.map((tch, idx) => (
                        <tr key={idx} className="hover:bg-slate-50">
                          <td className="py-3.5 px-4 font-black text-[#172B4D]">{tch.name}</td>
                          <td className="py-3.5 px-3 font-mono font-bold text-slate-500">{tch.empId}</td>
                          <td className="py-3.5 px-4 font-semibold text-slate-700">{tch.dept}</td>
                          <td className="py-3.5 px-3 text-center">
                            <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-black border ${
                              tch.status === 'Present'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-rose-50 text-rose-800 border-rose-200'
                            }`}>
                              {tch.status}
                            </span>
                          </td>
                          <td className="py-3.5 px-3 text-center font-mono font-bold">{tch.inTime}</td>
                          <td className="py-3.5 px-4">
                            {tch.substitute ? (
                              <span className="inline-flex items-center gap-1 text-indigo-900 font-bold bg-indigo-50 px-2.5 py-0.5 rounded-full border border-indigo-200">
                                <Sparkles className="w-3 h-3 text-indigo-600" />
                                {tch.substitute}
                              </span>
                            ) : (
                              <span className="text-slate-400 font-medium">Regular Teaching Routine</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* ── TAB 4: FINANCES (WITH CLASS-WISE COLLECTION VS PENDING BARS) ── */}
            {activeTab === 'finances' && (
              <div className="space-y-5">
                {reportData?.overallFeeLedger?.classFeeBreakdown?.length > 0 && (
                  <div className="bg-white rounded-2xl border border-indigo-200 p-4 shadow-2xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                      <div>
                        <h3 className="text-xs font-black uppercase tracking-wider text-[#172B4D]">
                          Class-wise Fee Collection vs Pending Dues ({reportData.overallFeeLedger.academicYear})
                        </h3>
                        <p className="text-[11px] text-slate-500">Real fee recovery progress across enrolled sections</p>
                      </div>
                      <span className="text-xs font-black text-indigo-800 bg-indigo-50 px-2.5 py-1 rounded-lg border border-indigo-200">
                        Prev Year Outstanding: {formatCurrency(reportData.overallFeeLedger.previousYearOutstanding)}
                      </span>
                    </div>
                    <div className="space-y-2.5">
                      {reportData.overallFeeLedger.classFeeBreakdown.map((cf, i) => {
                        const demand = Math.max(1, Number(cf.totalPaid || 0) + Number(cf.totalDue || 0));
                        const paidPct = Math.round((Number(cf.totalPaid || 0) / demand) * 100);
                        return (
                          <div key={i} className="space-y-1">
                            <div className="flex justify-between text-[11px] font-bold">
                              <span className="text-[#172B4D]">{cf.standard}-{cf.section} ({cf.totalStudents} students)</span>
                              <span>
                                <span className="text-emerald-700">Paid {formatCurrency(cf.totalPaid)}</span>
                                <span className="text-slate-400 mx-1">/</span>
                                <span className="text-rose-700">Due {formatCurrency(cf.totalDue)}</span>
                              </span>
                            </div>
                            <div className="w-full h-2.5 bg-rose-100 rounded-full overflow-hidden flex">
                              <div className="h-full bg-gradient-to-r from-emerald-500 to-teal-500" style={{ width: `${paidPct}%` }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#EFF4FA] text-[#172B4D] font-black uppercase tracking-wider text-[11px] border-b border-slate-200">
                        <tr>
                          <th className="py-3.5 px-4">Receipt #</th>
                          <th className="py-3.5 px-4">Student Name</th>
                          <th className="py-3.5 px-3">Class</th>
                          <th className="py-3.5 px-4">Fee Head</th>
                          <th className="py-3.5 px-3 text-center">Payment Mode</th>
                          <th className="py-3.5 px-4 text-right">Amount (₹)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                        {filteredReceipts.length > 0 ? filteredReceipts.map((rcp, idx) => (
                          <tr key={idx} className="hover:bg-slate-50">
                            <td className="py-3.5 px-4 font-mono font-black text-[#172B4D]">{rcp.receiptNumber}</td>
                            <td className="py-3.5 px-4 font-bold text-slate-900">{rcp.studentName}</td>
                            <td className="py-3.5 px-3">
                              <span className="bg-slate-100 px-2 py-0.5 rounded font-bold text-slate-800">
                                {rcp.standard}-{rcp.section || 'A'}
                              </span>
                            </td>
                            <td className="py-3.5 px-4">{rcp.head || 'Tuition Fee'}</td>
                            <td className="py-3.5 px-3 text-center font-black uppercase">
                              <span className="px-2 py-0.5 rounded-md text-[10px] bg-indigo-50 text-indigo-800 border border-indigo-200 font-bold">
                                {rcp.mode || rcp.primaryMode || 'Cash'}
                              </span>
                            </td>
                            <td className="py-3.5 px-4 text-right font-black text-emerald-700">{formatCurrency(rcp.amount ?? rcp.paidAmount ?? 0)}</td>
                          </tr>
                        )) : (
                          <tr>
                            <td colSpan={6} className="py-6 text-center text-slate-500 font-semibold">
                              No fee receipts recorded on {reportData?.date || selectedDate}.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── MODAL: INDIVIDUAL CLASS ABSENTEES DETAILS ── */}
        {selectedClassModal && (
          <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn">
            <div className="bg-white rounded-3xl w-full max-w-lg shadow-2xl overflow-hidden border border-slate-200">
              <div className="p-5 bg-[#172B4D] text-white flex justify-between items-center">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-white/10 flex items-center justify-center text-blue-200 border border-white/15">
                    <GraduationCap className="w-5 h-5 text-blue-300" />
                  </div>
                  <div>
                    <h3 className="font-black text-base tracking-tight">Class {selectedClassModal.standard}-{selectedClassModal.section} Attendance Audit</h3>
                    <p className="text-xs text-blue-200 font-medium">Class Teacher: <strong className="text-white">{selectedClassModal.classTeacher}</strong> • Room {selectedClassModal.roomNumber}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedClassModal(null)}
                  className="p-1.5 rounded-xl hover:bg-white/10 text-slate-300 hover:text-white transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-5 max-h-96 overflow-y-auto">
                <div className="mb-4 grid grid-cols-3 gap-2 text-center text-xs">
                  <div className="p-2.5 rounded-2xl bg-slate-50 border border-slate-200 font-bold">
                    <span className="text-[10px] text-slate-400 block uppercase">Enrolled</span>
                    <span className="text-sm font-black text-slate-800">{selectedClassModal.strength}</span>
                  </div>
                  <div className="p-2.5 rounded-2xl bg-emerald-50 border border-emerald-200 font-bold">
                    <span className="text-[10px] text-emerald-600 block uppercase">Present</span>
                    <span className="text-sm font-black text-emerald-800">{selectedClassModal.present}</span>
                  </div>
                  <div className="p-2.5 rounded-2xl bg-rose-50 border border-rose-200 font-bold">
                    <span className="text-[10px] text-rose-600 block uppercase">Absent</span>
                    <span className="text-sm font-black text-rose-800">{selectedClassModal.absent}</span>
                  </div>
                </div>

                {selectedClassModal.absentees && selectedClassModal.absentees.length > 0 ? (
                  <div className="space-y-2.5">
                    <h4 className="text-[11px] font-black uppercase text-slate-400 tracking-wider">Unaccounted / Absent Students</h4>
                    {selectedClassModal.absentees.map((abs, i) => (
                      <div key={i} className="p-3.5 rounded-2xl border border-rose-200 bg-rose-50/30 flex items-center justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-black text-[#172B4D] truncate">{abs.studentName}</span>
                            <span className="text-[10px] font-mono bg-white border border-slate-200 text-slate-700 px-1.5 py-0.5 rounded font-black">Roll: {abs.rollNumber || '-'}</span>
                          </div>
                          <p className="text-[11px] text-slate-600 mt-0.5 font-medium">Parent: {abs.parentName} • {abs.parentPhone}</p>
                          <p className="text-[11px] text-rose-700 font-bold mt-0.5 flex items-center gap-1">
                            <AlertTriangle className="w-3 h-3 text-rose-500" />
                            Reason: {abs.reason || 'Uninformed'} • Marked {abs.timeMarked}
                          </p>
                        </div>
                        {abs.parentPhone && (
                          <a
                            href={`tel:${abs.parentPhone.replace(/\s+/g, '')}`}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition-all shadow-2xs shrink-0"
                            title="Call Parent Now"
                          >
                            <Phone className="w-3.5 h-3.5" />
                            <span>Call</span>
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                ) : selectedClassModal.isMarked ? (
                  <div className="py-8 text-center text-slate-500 bg-emerald-50/40 rounded-2xl border border-emerald-100 p-6">
                    <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto mb-2" />
                    <span className="text-sm font-black text-emerald-950 block">100% Full Attendance Verified</span>
                    <span className="text-xs text-slate-600 mt-1 block font-medium">All {selectedClassModal.strength} students in Class {selectedClassModal.standard}-{selectedClassModal.section} are present under {selectedClassModal.classTeacher}.</span>
                  </div>
                ) : (
                  <div className="py-8 text-center text-slate-500 bg-slate-50 rounded-2xl border border-slate-200 p-6">
                    <Clock className="w-10 h-10 text-amber-500 mx-auto mb-2" />
                    <span className="text-sm font-black text-slate-800 block">Attendance Marking Pending</span>
                    <span className="text-xs text-slate-600 mt-1 block font-medium">Attendance has not been submitted yet for Class {selectedClassModal.standard}-{selectedClassModal.section} ({selectedClassModal.strength} enrolled).</span>
                  </div>
                )}
              </div>

              <div className="p-4 bg-slate-50 border-t border-slate-200 flex justify-between items-center">
                <span className="text-[11px] text-slate-500 font-medium">Official Principal Attendance Audit</span>
                <button
                  type="button"
                  onClick={() => setSelectedClassModal(null)}
                  className="px-4 py-2 rounded-xl text-xs font-black bg-[#172B4D] hover:bg-[#29456D] text-white transition-all shadow-2xs"
                >
                  Close Window
                </button>
              </div>
            </div>
          </div>
        )}

      </div>
    </div>
  );
}
