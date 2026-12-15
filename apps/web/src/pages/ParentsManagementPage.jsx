import React, { useState, useEffect, useMemo, useCallback } from 'react';
import Sidebar from '../components/ui/Sidebar';
import { useAuth } from '../context/AuthContext';
import toast from 'react-hot-toast';
import {
  getParentNoticeOverview,
  getParentsDirectory,
  getParentNotices,
  getParentNoticeRecipients,
  sendParentNotice,
  deleteParentNotice
} from '../services/parentNoticeService';
import {
  Megaphone,
  Send,
  Users,
  Calendar,
  Clock,
  MapPin,
  Search,
  Filter,
  CheckCircle2,
  AlertTriangle,
  BellRing,
  GraduationCap,
  Phone,
  Mail,
  MessageSquare,
  Trash2,
  Eye,
  RefreshCw,
  X,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Sparkles,
  Check,
  UserCheck,
  BookOpen,
  CreditCard,
  ShieldCheck
} from 'lucide-react';

const CATEGORY_META = {
  PTM: { label: 'Parent-Teacher Meeting (PTM)', short: 'PTM', badge: 'bg-indigo-100 text-indigo-800 border-indigo-200', icon: Users },
  ANNOUNCEMENT: { label: 'General Announcement', short: 'Announcement', badge: 'bg-blue-100 text-blue-800 border-blue-200', icon: Megaphone },
  URGENT: { label: 'Urgent Alert', short: 'Urgent', badge: 'bg-rose-100 text-rose-800 border-rose-200', icon: AlertTriangle },
  ACADEMIC: { label: 'Academic & Exam Circular', short: 'Academic', badge: 'bg-emerald-100 text-emerald-800 border-emerald-200', icon: BookOpen },
  FEE: { label: 'Fee & Dues Reminder', short: 'Fee Notice', badge: 'bg-amber-100 text-amber-800 border-amber-200', icon: CreditCard },
  EVENT: { label: 'Event & Holiday Notice', short: 'Event/Holiday', badge: 'bg-purple-100 text-purple-800 border-purple-200', icon: Calendar },
  INDIVIDUAL: { label: 'Individual Student Notice', short: 'Individual', badge: 'bg-slate-100 text-slate-800 border-slate-200', icon: UserCheck }
};

const PRIORITY_META = {
  NORMAL: { label: 'Normal', badge: 'bg-slate-100 text-slate-700 border-slate-200' },
  IMPORTANT: { label: 'Important', badge: 'bg-amber-100 text-amber-800 border-amber-200' },
  URGENT: { label: 'Urgent', badge: 'bg-rose-100 text-rose-800 border-rose-200' }
};

const QUICK_TEMPLATES = [
  {
    name: 'Parent-Teacher Meeting (PTM)',
    category: 'PTM',
    priority: 'IMPORTANT',
    requiresAck: true,
    title: 'Notice for Upcoming Parent-Teacher Meeting (PTM)',
    message: 'Dear Parents/Guardians,\n\nYou are cordially invited to attend the scheduled Parent-Teacher Meeting (PTM) to review your ward\'s academic progress, attendance record, and classroom engagement. Kindly adhere to your designated time slot.',
    meetingTime: '09:30 AM - 01:00 PM',
    venue: 'Respective Classrooms'
  },
  {
    name: 'General Announcement / Circular',
    category: 'ANNOUNCEMENT',
    priority: 'NORMAL',
    requiresAck: false,
    title: 'Important School Circular for Parents',
    message: 'Dear Parents/Guardians,\n\nPlease take note of this important update from the Principal\'s Office regarding school operations and student guidelines for the upcoming week.'
  },
  {
    name: 'Urgent Holiday / Timing Change',
    category: 'URGENT',
    priority: 'URGENT',
    requiresAck: true,
    title: 'Urgent: Revision in School Schedule / Holiday Notice',
    message: 'Dear Parents/Guardians,\n\nPlease be informed that due to administrative/weather advisories, the school schedule has been updated. Kindly check the details below and plan pickup/drop accordingly.'
  },
  {
    name: 'Exam & Progress Review',
    category: 'ACADEMIC',
    priority: 'IMPORTANT',
    requiresAck: true,
    title: 'Examination Schedule & Report Card Publication',
    message: 'Dear Parents/Guardians,\n\nTerm assessment evaluations have been finalized. Kindly review your ward\'s marks and report card available in the Student & Parents Portal.'
  },
  {
    name: 'Individual Parent Meeting Call',
    category: 'INDIVIDUAL',
    priority: 'IMPORTANT',
    requiresAck: true,
    title: 'Request for Individual Parent Meeting with Principal',
    message: 'Dear Parents/Guardians,\n\nYou are requested to meet the Principal / Class Coordinator regarding your ward\'s academic progress and attendance. Please confirm your availability.'
  }
];

const formatDateShort = (val) => {
  if (!val) return '';
  try {
    return new Date(val).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return String(val);
  }
};

export default function ParentsManagementPage() {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState('compose'); // 'compose' | 'history' | 'directory'

  // Overview Metadata
  const [overview, setOverview] = useState(null);
  const [overviewLoading, setOverviewLoading] = useState(false);

  // Composer State
  const [targetType, setTargetType] = useState('CLASS'); // 'ALL' | 'CLASS' | 'STUDENT'
  const [targetStandard, setTargetStandard] = useState('');
  const [targetSection, setTargetSection] = useState('');
  const [category, setCategory] = useState('PTM');
  const [priority, setPriority] = useState('IMPORTANT');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [meetingDate, setMeetingDate] = useState('');
  const [meetingTime, setMeetingTime] = useState('');
  const [venue, setVenue] = useState('');
  const [requiresAck, setRequiresAck] = useState(true);
  const [academicYear, setAcademicYear] = useState('2026-2027');
  const [sending, setSending] = useState(false);

  // Student-Wise Picker inside Composer (full filtering)
  const [pickerStandard, setPickerStandard] = useState('ALL');
  const [pickerSection, setPickerSection] = useState('ALL');
  const [pickerGender, setPickerGender] = useState('ALL');
  const [pickerTransport, setPickerTransport] = useState('ALL');
  const [pickerHostel, setPickerHostel] = useState('ALL');
  const [pickerHasContact, setPickerHasContact] = useState('ALL');
  const [pickerSearch, setPickerSearch] = useState('');
  const [pickerStudents, setPickerStudents] = useState([]);
  const [pickerLoading, setPickerLoading] = useState(false);
  const [selectedStudents, setSelectedStudents] = useState([]); // array of { id, name, studentId, standard, section, parentName, parentPhone }

  // Sent Notices History + Full Filters
  const [notices, setNotices] = useState([]);
  const [noticesTotal, setNoticesTotal] = useState(0);
  const [noticesPage, setNoticesPage] = useState(1);
  const [noticesLimit, setNoticesLimit] = useState(20);
  const [noticesLoading, setNoticesLoading] = useState(false);

  const [filterScope, setFilterScope] = useState('ALL_SCOPES');
  const [filterStandard, setFilterStandard] = useState('ALL');
  const [filterSection, setFilterSection] = useState('ALL');
  const [filterStudentId, setFilterStudentId] = useState('ALL');
  const [filterCategory, setFilterCategory] = useState('ALL');
  const [filterPriority, setFilterPriority] = useState('ALL');
  const [filterAck, setFilterAck] = useState('ALL');
  const [filterAcademicYear, setFilterAcademicYear] = useState('ALL');
  const [filterFromDate, setFilterFromDate] = useState('');
  const [filterToDate, setFilterToDate] = useState('');
  const [filterSortBy, setFilterSortBy] = useState('newest');
  const [historySearch, setHistorySearch] = useState('');
  const [debouncedHistorySearch, setDebouncedHistorySearch] = useState('');
  const [filterStudentsDropdown, setFilterStudentsDropdown] = useState([]);

  // Parents Directory State
  const [dirRows, setDirRows] = useState([]);
  const [dirTotal, setDirTotal] = useState(0);
  const [dirPage, setDirPage] = useState(1);
  const [dirLimit, setDirLimit] = useState(25);
  const [dirLoading, setDirLoading] = useState(false);
  const [dirStandard, setDirStandard] = useState('ALL');
  const [dirSection, setDirSection] = useState('ALL');
  const [dirStatus, setDirStatus] = useState('Active');
  const [dirGender, setDirGender] = useState('ALL');
  const [dirContact, setDirContact] = useState('ALL');
  const [dirTransport, setDirTransport] = useState('ALL');
  const [dirHostel, setDirHostel] = useState('ALL');
  const [dirAcademicYear, setDirAcademicYear] = useState('ALL');
  const [dirSortBy, setDirSortBy] = useState('standard');
  const [dirSearch, setDirSearch] = useState('');
  const [debouncedDirSearch, setDebouncedDirSearch] = useState('');

  // Recipients & Reads Modal
  const [recipientsModalData, setRecipientsModalData] = useState(null);
  const [recipientsLoading, setRecipientsLoading] = useState(false);
  const [recipientReadFilter, setRecipientReadFilter] = useState('ALL');

  const classesList = useMemo(() => overview?.classes || [], [overview]);
  const academicYearsList = useMemo(() => overview?.academicYears || ['2026-2027'], [overview]);

  const sectionsForClass = useCallback((std) => {
    if (!std || std === 'ALL') return [];
    const found = classesList.find(c => c.standard === std);
    return found?.sections || [];
  }, [classesList]);

  const composerSections = useMemo(() => sectionsForClass(targetStandard), [sectionsForClass, targetStandard]);
  const pickerSections = useMemo(() => sectionsForClass(pickerStandard), [sectionsForClass, pickerStandard]);
  const historySections = useMemo(() => sectionsForClass(filterStandard), [sectionsForClass, filterStandard]);
  const dirSections = useMemo(() => sectionsForClass(dirStandard), [sectionsForClass, dirStandard]);

  // Recipient count preview in Composer
  const composerRecipientPreviewCount = useMemo(() => {
    if (targetType === 'ALL') return overview?.stats?.activeStudents || 0;
    if (targetType === 'STUDENT') return selectedStudents.length;
    if (!targetStandard) return 0;
    const cls = classesList.find(c => c.standard === targetStandard);
    if (!cls) return 0;
    if (targetSection && targetSection !== 'ALL') {
      return cls.sectionCounts?.[targetSection] || 0;
    }
    return cls.strength || 0;
  }, [targetType, targetStandard, targetSection, selectedStudents.length, classesList, overview]);

  // Load overview metadata once
  const loadOverview = useCallback(async (force = false) => {
    setOverviewLoading(true);
    try {
      const res = await getParentNoticeOverview(force);
      if (res?.status && res.data) {
        setOverview(res.data);
        if (!targetStandard && res.data.classes?.length > 0) {
          setTargetStandard(res.data.classes[0].standard);
        }
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to load parent overview');
    } finally {
      setOverviewLoading(false);
    }
  }, [targetStandard]);

  useEffect(() => {
    loadOverview();
  }, []);

  // Debounce search inputs
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedHistorySearch(historySearch);
      setNoticesPage(1);
    }, 280);
    return () => clearTimeout(t);
  }, [historySearch]);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedDirSearch(dirSearch);
      setDirPage(1);
    }, 280);
    return () => clearTimeout(t);
  }, [dirSearch]);

  // Fetch Student-Wise Picker options when targetType === 'STUDENT'
  useEffect(() => {
    if (activeTab !== 'compose' || targetType !== 'STUDENT') return;
    let cancelled = false;
    const t = setTimeout(async () => {
      setPickerLoading(true);
      try {
        const res = await getParentsDirectory({
          standard: pickerStandard,
          section: pickerSection,
          gender: pickerGender,
          transport: pickerTransport,
          hostel: pickerHostel,
          hasContact: pickerHasContact,
          search: pickerSearch,
          limit: 100
        });
        if (!cancelled && res?.status) {
          setPickerStudents(res.data || []);
        }
      } catch {
        // silent
      } finally {
        if (!cancelled) setPickerLoading(false);
      }
    }, 220);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [activeTab, targetType, pickerStandard, pickerSection, pickerGender, pickerTransport, pickerHostel, pickerHasContact, pickerSearch]);

  // Load Student dropdown options for History student-wise filter when Class/Section changes
  useEffect(() => {
    if (activeTab !== 'history') return;
    getParentsDirectory({
      standard: filterStandard,
      section: filterSection,
      idsOnly: 'true'
    }).then(res => {
      if (res?.status) setFilterStudentsDropdown(res.data || []);
    }).catch(() => {});
  }, [activeTab, filterStandard, filterSection]);

  // Fetch Sent Notices History
  const loadNoticesHistory = useCallback(async (force = false) => {
    setNoticesLoading(true);
    try {
      const res = await getParentNotices({
        targetType: filterScope,
        standard: filterStandard,
        section: filterSection,
        studentId: filterStudentId,
        category: filterCategory,
        priority: filterPriority,
        requiresAck: filterAck,
        academicYear: filterAcademicYear,
        fromDate: filterFromDate,
        toDate: filterToDate,
        sortBy: filterSortBy,
        search: debouncedHistorySearch,
        page: noticesPage,
        limit: noticesLimit
      }, force);
      if (res?.status) {
        setNotices(res.data || []);
        setNoticesTotal(res.pagination?.total || 0);
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to load notices history');
    } finally {
      setNoticesLoading(false);
    }
  }, [filterScope, filterStandard, filterSection, filterStudentId, filterCategory, filterPriority, filterAck, filterAcademicYear, filterFromDate, filterToDate, filterSortBy, debouncedHistorySearch, noticesPage, noticesLimit]);

  useEffect(() => {
    if (activeTab === 'history') {
      loadNoticesHistory();
    }
  }, [activeTab, loadNoticesHistory]);

  // Fetch Parents Directory
  const loadDirectory = useCallback(async (force = false) => {
    setDirLoading(true);
    try {
      const res = await getParentsDirectory({
        standard: dirStandard,
        section: dirSection,
        status: dirStatus,
        gender: dirGender,
        hasContact: dirContact,
        transport: dirTransport,
        hostel: dirHostel,
        academicYear: dirAcademicYear,
        sortBy: dirSortBy,
        search: debouncedDirSearch,
        page: dirPage,
        limit: dirLimit
      }, force);
      if (res?.status) {
        setDirRows(res.data || []);
        setDirTotal(res.pagination?.total || 0);
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to load parents directory');
    } finally {
      setDirLoading(false);
    }
  }, [dirStandard, dirSection, dirStatus, dirGender, dirContact, dirTransport, dirHostel, dirAcademicYear, dirSortBy, debouncedDirSearch, dirPage, dirLimit]);

  useEffect(() => {
    if (activeTab === 'directory') {
      loadDirectory();
    }
  }, [activeTab, loadDirectory]);

  const applyTemplate = (tpl) => {
    setCategory(tpl.category);
    setPriority(tpl.priority);
    setRequiresAck(Boolean(tpl.requiresAck));
    setTitle(tpl.title);
    setMessage(tpl.message);
    if (tpl.meetingTime) setMeetingTime(tpl.meetingTime);
    if (tpl.venue) setVenue(tpl.venue);
    toast.success(`Applied "${tpl.name}" template`);
  };

  const toggleStudentSelection = (stu) => {
    setSelectedStudents(prev => {
      const exists = prev.some(s => s.id === stu.id);
      if (exists) return prev.filter(s => s.id !== stu.id);
      return [...prev, stu];
    });
  };

  const selectAllFilteredPickerStudents = () => {
    setSelectedStudents(prev => {
      const map = new Map(prev.map(s => [s.id, s]));
      pickerStudents.forEach(s => map.set(s.id, s));
      return Array.from(map.values());
    });
  };

  const handleSendNotice = async (e) => {
    e.preventDefault();
    if (!title.trim() || !message.trim()) {
      toast.error('Please enter both a notice title and message.');
      return;
    }
    if (targetType === 'CLASS' && !targetStandard) {
      toast.error('Please select a target class.');
      return;
    }
    if (targetType === 'STUDENT' && selectedStudents.length === 0) {
      toast.error('Please select at least one student to notify their parent.');
      return;
    }

    setSending(true);
    try {
      const res = await sendParentNotice({
        targetType,
        targetStandard: targetType === 'CLASS' ? targetStandard : '',
        targetSection: targetType === 'CLASS' ? targetSection : '',
        targetStudentIds: targetType === 'STUDENT' ? selectedStudents.map(s => s.id) : [],
        category,
        priority,
        title: title.trim(),
        message: message.trim(),
        meetingDate,
        meetingTime,
        venue,
        requiresAck,
        academicYear
      });

      if (res?.status) {
        toast.success(res.message || 'Notice sent to parents successfully!');
        setTitle('');
        setMessage('');
        setMeetingDate('');
        setMeetingTime('');
        setVenue('');
        if (targetType === 'STUDENT') setSelectedStudents([]);
        loadOverview(true);
        setActiveTab('history');
        loadNoticesHistory(true);
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to send notice');
    } finally {
      setSending(false);
    }
  };

  const handleDeleteNotice = async (id) => {
    if (!window.confirm('Delete this notice from Parent & Principal history?')) return;
    try {
      const res = await deleteParentNotice(id);
      if (res?.status) {
        toast.success('Notice deleted');
        loadNoticesHistory(true);
        loadOverview(true);
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to delete notice');
    }
  };

  const handleOpenRecipientsModal = async (noticeId) => {
    setRecipientsLoading(true);
    setRecipientReadFilter('ALL');
    setRecipientsModalData({ loading: true });
    try {
      const res = await getParentNoticeRecipients(noticeId);
      if (res?.status) {
        setRecipientsModalData(res.data);
      }
    } catch (err) {
      toast.error('Failed to load recipient read status');
      setRecipientsModalData(null);
    } finally {
      setRecipientsLoading(false);
    }
  };

  const handleQuickNotifyStudent = (student) => {
    setTargetType('STUDENT');
    setSelectedStudents([student]);
    setCategory('INDIVIDUAL');
    setActiveTab('compose');
    toast.success(`Selected ${student.name} (${student.standard}-${student.section}) for parent notice`);
  };

  const resetHistoryFilters = () => {
    setFilterScope('ALL_SCOPES');
    setFilterStandard('ALL');
    setFilterSection('ALL');
    setFilterStudentId('ALL');
    setFilterCategory('ALL');
    setFilterPriority('ALL');
    setFilterAck('ALL');
    setFilterAcademicYear('ALL');
    setFilterFromDate('');
    setFilterToDate('');
    setFilterSortBy('newest');
    setHistorySearch('');
    setNoticesPage(1);
  };

  const resetDirFilters = () => {
    setDirStandard('ALL');
    setDirSection('ALL');
    setDirStatus('Active');
    setDirGender('ALL');
    setDirContact('ALL');
    setDirTransport('ALL');
    setDirHostel('ALL');
    setDirAcademicYear('ALL');
    setDirSortBy('standard');
    setDirSearch('');
    setDirPage(1);
  };

  const filteredModalRecipients = useMemo(() => {
    const list = recipientsModalData?.recipients || [];
    if (recipientReadFilter === 'READ') return list.filter(r => r.isRead);
    if (recipientReadFilter === 'UNREAD') return list.filter(r => !r.isRead);
    if (recipientReadFilter === 'ACK') return list.filter(r => r.acknowledged);
    return list;
  }, [recipientsModalData, recipientReadFilter]);

  const activeHistoryFilterCount = [
    filterScope !== 'ALL_SCOPES',
    filterStandard !== 'ALL',
    filterSection !== 'ALL',
    filterStudentId !== 'ALL',
    filterCategory !== 'ALL',
    filterPriority !== 'ALL',
    filterAck !== 'ALL',
    filterAcademicYear !== 'ALL',
    Boolean(filterFromDate),
    Boolean(filterToDate),
    Boolean(historySearch.trim())
  ].filter(Boolean).length;

  const stats = overview?.stats || {};

  return (
    <div className="min-h-screen lg:h-screen flex flex-col lg:flex-row bg-[var(--bg)] text-[#1F2937] font-sans lg:overflow-hidden">
      <Sidebar />

      <div className="flex-1 min-w-0 min-h-0 lg:h-screen lg:overflow-y-auto overflow-x-hidden p-3 sm:p-5 lg:p-8 pb-28 lg:pb-12">
        {/* ── HEADER BANNER ── */}
        <div className="mb-5 bg-white border border-[#E4E2DA] rounded-2xl p-4 sm:p-5 shadow-xs flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center border border-[var(--accent)]/30 shrink-0 shadow-xs">
              <Megaphone className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <h1 className="text-xl sm:text-2xl font-black text-[#172B4D] tracking-tight truncate">
                Parents Management &amp; Notice Center
              </h1>
              <p className="text-xs text-[#5B6676] font-medium mt-0.5">
                Send PTM alerts, class-wise announcements, or student-specific parent notices with full filtering &amp; read receipts
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => {
                loadOverview(true);
                if (activeTab === 'history') loadNoticesHistory(true);
                if (activeTab === 'directory') loadDirectory(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-[#F8F7F3] border border-[#E4E2DA] text-[#334155] hover:bg-[#EFECE4] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${overviewLoading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('compose')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-[#172B4D] hover:bg-[#1e3a68] text-white shadow-xs cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send Notice to Parents</span>
            </button>
          </div>
        </div>

        {/* ── KPI SUMMARY CARDS ── */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-5">
          <div className="bg-white border border-[#E4E2DA] rounded-2xl p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-bold text-[#5B6676]">
              <span>ACTIVE PARENTS / STUDENTS</span>
              <Users className="w-4 h-4 text-indigo-600" />
            </div>
            <p className="text-2xl font-black text-[#172B4D] mt-1">{stats.activeStudents ?? '—'}</p>
            <p className="text-[11px] text-emerald-700 font-semibold mt-0.5">
              {stats.studentsWithPhone ?? 0} with verified phone
            </p>
          </div>

          <div className="bg-white border border-[#E4E2DA] rounded-2xl p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-bold text-[#5B6676]">
              <span>TOTAL NOTICES SENT</span>
              <Megaphone className="w-4 h-4 text-blue-600" />
            </div>
            <p className="text-2xl font-black text-[#172B4D] mt-1">{stats.totalNotices ?? 0}</p>
            <p className="text-[11px] text-[#5B6676] font-semibold mt-0.5">
              All classes &amp; individual broadcasts
            </p>
          </div>

          <div className="bg-white border border-[#E4E2DA] rounded-2xl p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-bold text-[#5B6676]">
              <span>PTM NOTICES</span>
              <Calendar className="w-4 h-4 text-emerald-600" />
            </div>
            <p className="text-2xl font-black text-emerald-700 mt-1">{stats.ptmNotices ?? 0}</p>
            <p className="text-[11px] text-[#5B6676] font-semibold mt-0.5">
              Parent-Teacher meetings scheduled
            </p>
          </div>

          <div className="bg-white border border-[#E4E2DA] rounded-2xl p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-bold text-[#5B6676]">
              <span>URGENT / ACK ALERTS</span>
              <BellRing className="w-4 h-4 text-rose-600" />
            </div>
            <p className="text-2xl font-black text-rose-700 mt-1">{stats.urgentNotices ?? 0}</p>
            <p className="text-[11px] text-[#5B6676] font-semibold mt-0.5">
              {stats.ackRequiredNotices ?? 0} requiring parent ack
            </p>
          </div>
        </div>

        {/* ── PRIMARY MODULE NAVIGATION TABS ── */}
        <div className="flex items-center gap-2 overflow-x-auto pb-2 mb-5 no-scrollbar">
          {[
            { id: 'compose', label: 'Send Notice to Parents', icon: Send },
            { id: 'history', label: `Sent Notices & Filters (${stats.totalNotices ?? noticesTotal})`, icon: Filter },
            { id: 'directory', label: `Parents Directory (${stats.activeStudents ?? dirTotal})`, icon: Users }
          ].map(t => {
            const Icon = t.icon;
            const isActive = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap border transition-all cursor-pointer ${
                  isActive
                    ? 'bg-[#172B4D] text-white border-[#172B4D] shadow-xs'
                    : 'bg-white text-[#475569] border-[#E4E2DA] hover:bg-[#F3F1EA] hover:text-[#172B4D]'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* ═══════════════════════════════════════════════════════════════════════
            TAB 1: SEND NOTICE TO PARENTS (CLASS-WISE / STUDENT-WISE / ALL)
            ═══════════════════════════════════════════════════════════════════════ */}
        {activeTab === 'compose' && (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            {/* Main Composer Form */}
            <form onSubmit={handleSendNotice} className="xl:col-span-8 bg-white border border-[#E4E2DA] rounded-2xl p-4 sm:p-6 shadow-xs space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#E4E2DA]">
                <div>
                  <h2 className="text-base sm:text-lg font-black text-[#172B4D]">Compose Parent Notice</h2>
                  <p className="text-xs text-[#5B6676] font-medium">
                    Issued by <strong className="text-[#172B4D]">{user?.name || 'Principal'}</strong> ({user?.role || 'Principal'})
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black bg-emerald-50 text-emerald-800 border border-emerald-200 self-start sm:self-auto">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Target: {composerRecipientPreviewCount} Student/Parent(s)
                </span>
              </div>

              {/* 1. Quick Templates */}
              <div className="space-y-1.5">
                <span className="text-[11px] font-black text-[#5B6676] uppercase tracking-wider flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5 text-amber-600" /> Quick Circular Templates
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_TEMPLATES.map(tpl => (
                    <button
                      key={tpl.name}
                      type="button"
                      onClick={() => applyTemplate(tpl)}
                      className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-[#F8F7F3] hover:bg-[#EFECE4] border border-[#E4E2DA] text-[#334155] cursor-pointer transition-colors"
                    >
                      {tpl.name}
                    </button>
                  ))}
                </div>
              </div>

              {/* 2. Target Audience Selector */}
              <div className="space-y-2.5">
                <label className="block text-xs font-black text-[#172B4D] uppercase tracking-wider">
                  1. Select Recipient Scope
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {[
                    { id: 'CLASS', title: 'Class-Wise', desc: 'Entire class or specific section' },
                    { id: 'STUDENT', title: 'Student-Wise', desc: 'Filter & pick individual students' },
                    { id: 'ALL', title: 'All Parents', desc: 'Entire school broadcast' }
                  ].map(mode => {
                    const active = targetType === mode.id;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => setTargetType(mode.id)}
                        className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                          active
                            ? 'bg-indigo-50/70 border-[#172B4D] ring-1 ring-[#172B4D]'
                            : 'bg-[#F8F7F3]/70 border-[#E4E2DA] hover:bg-[#F3F1EA]'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-black text-[#172B4D]">{mode.title}</span>
                          {active && <CheckCircle2 className="w-4 h-4 text-[#172B4D]" />}
                        </div>
                        <p className="text-[11px] text-[#5B6676] font-medium mt-0.5">{mode.desc}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Class-Wise Options */}
              {targetType === 'CLASS' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-[#F8F7F3] border border-[#E4E2DA]">
                  <div>
                    <label className="block text-xs font-bold text-[#334155] mb-1">Select Class / Standard *</label>
                    <select
                      value={targetStandard}
                      onChange={(e) => {
                        setTargetStandard(e.target.value);
                        setTargetSection('');
                      }}
                      className="w-full px-3 py-2 rounded-xl bg-white border border-[#E4E2DA] text-xs font-bold text-[#172B4D] focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                    >
                      <option value="">-- Choose Class --</option>
                      {classesList.map(c => (
                        <option key={c.standard} value={c.standard}>
                          Class {c.standard} ({c.strength} students)
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#334155] mb-1">Select Section (Optional)</label>
                    <select
                      value={targetSection}
                      onChange={(e) => setTargetSection(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-white border border-[#E4E2DA] text-xs font-bold text-[#172B4D] focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                    >
                      <option value="">All Sections in {targetStandard || 'Class'}</option>
                      {composerSections.map(sec => (
                        <option key={sec} value={sec}>
                          Section {sec} ({classesList.find(c => c.standard === targetStandard)?.sectionCounts?.[sec] || 0} students)
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              {/* Student-Wise Picker with ALL Filter Options */}
              {targetType === 'STUDENT' && (
                <div className="p-3.5 rounded-xl bg-[#F8F7F3] border border-[#E4E2DA] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-black text-[#172B4D]">
                      Filter &amp; Select Students ({selectedStudents.length} selected)
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={selectAllFilteredPickerStudents}
                        className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-white border border-[#E4E2DA] text-[#172B4D] hover:bg-slate-50 cursor-pointer"
                      >
                        Select Filtered ({pickerStudents.length})
                      </button>
                      {selectedStudents.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setSelectedStudents([])}
                          className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-rose-50 border border-rose-200 text-rose-700 hover:bg-rose-100 cursor-pointer"
                        >
                          Clear Selected
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Selected Chips */}
                  {selectedStudents.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {selectedStudents.map(s => (
                        <span
                          key={s.id}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#172B4D] text-white text-[11px] font-bold"
                        >
                          <span>{s.name} ({s.standard}-{s.section})</span>
                          <button
                            type="button"
                            onClick={() => toggleStudentSelection(s)}
                            className="hover:text-rose-200 cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Full Student Picker Filters */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    <div className="col-span-2">
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                        <input
                          type="text"
                          value={pickerSearch}
                          onChange={(e) => setPickerSearch(e.target.value)}
                          placeholder="Search student, ID, roll, parent name or phone..."
                          className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-white border border-[#E4E2DA] text-xs font-medium focus:outline-hidden"
                        />
                      </div>
                    </div>

                    <select
                      value={pickerStandard}
                      onChange={(e) => { setPickerStandard(e.target.value); setPickerSection('ALL'); }}
                      className="px-2.5 py-1.5 rounded-lg bg-white border border-[#E4E2DA] font-semibold text-xs"
                    >
                      <option value="ALL">All Classes</option>
                      {classesList.map(c => <option key={c.standard} value={c.standard}>Class {c.standard}</option>)}
                    </select>

                    <select
                      value={pickerSection}
                      onChange={(e) => setPickerSection(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg bg-white border border-[#E4E2DA] font-semibold text-xs"
                    >
                      <option value="ALL">All Sections</option>
                      {pickerSections.map(s => <option key={s} value={s}>Sec {s}</option>)}
                    </select>

                    <select
                      value={pickerGender}
                      onChange={(e) => setPickerGender(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg bg-white border border-[#E4E2DA] font-semibold text-xs"
                    >
                      <option value="ALL">All Genders</option>
                      <option value="Male">Boys / Male</option>
                      <option value="Female">Girls / Female</option>
                    </select>

                    <select
                      value={pickerHasContact}
                      onChange={(e) => setPickerHasContact(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg bg-white border border-[#E4E2DA] font-semibold text-xs"
                    >
                      <option value="ALL">Any Contact Info</option>
                      <option value="PHONE">Has Parent Phone</option>
                      <option value="EMAIL">Has Parent Email</option>
                      <option value="WHATSAPP">Has WhatsApp</option>
                    </select>

                    <select
                      value={pickerTransport}
                      onChange={(e) => setPickerTransport(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg bg-white border border-[#E4E2DA] font-semibold text-xs"
                    >
                      <option value="ALL">Transport: All</option>
                      <option value="YES">School Bus Users</option>
                      <option value="NO">Non-Bus</option>
                    </select>

                    <select
                      value={pickerHostel}
                      onChange={(e) => setPickerHostel(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg bg-white border border-[#E4E2DA] font-semibold text-xs"
                    >
                      <option value="ALL">Hostel: All</option>
                      <option value="YES">Hostelers</option>
                      <option value="NO">Day Scholars</option>
                    </select>
                  </div>

                  {/* Student Checklist */}
                  <div className="max-h-52 overflow-y-auto rounded-xl bg-white border border-[#E4E2DA] divide-y divide-slate-100">
                    {pickerLoading ? (
                      <div className="p-4 text-center text-xs text-slate-500">Searching students &amp; parents...</div>
                    ) : pickerStudents.length === 0 ? (
                      <div className="p-4 text-center text-xs text-slate-500">No students match your current filter.</div>
                    ) : (
                      pickerStudents.map(stu => {
                        const checked = selectedStudents.some(s => s.id === stu.id);
                        return (
                          <label
                            key={stu.id}
                            className={`flex items-center justify-between gap-2 px-3 py-2 cursor-pointer text-xs hover:bg-slate-50 ${checked ? 'bg-indigo-50/50' : ''}`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleStudentSelection(stu)}
                                className="rounded border-slate-300 text-[#172B4D]"
                              />
                              <div className="min-w-0">
                                <p className="font-bold text-[#172B4D] truncate">
                                  {stu.name} <span className="font-normal text-slate-500">({stu.studentId})</span>
                                </p>
                                <p className="text-[11px] text-[#5B6676] truncate">
                                  Parent: {stu.parentName || stu.fatherName || 'Guardian'} {stu.parentPhone ? `• ${stu.parentPhone}` : ''}
                                </p>
                              </div>
                            </div>
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-bold text-[10px] shrink-0">
                              {stu.standard}-{stu.section} #{stu.rollNumber || '-'}
                            </span>
                          </label>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {/* 3. Category, Priority & Academic Year */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#334155] mb-1">Notice Category *</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#F8F7F3] border border-[#E4E2DA] text-xs font-bold text-[#172B4D]"
                  >
                    {Object.entries(CATEGORY_META).map(([key, meta]) => (
                      <option key={key} value={key}>{meta.label}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#334155] mb-1">Priority Level *</label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#F8F7F3] border border-[#E4E2DA] text-xs font-bold text-[#172B4D]"
                  >
                    <option value="NORMAL">Normal</option>
                    <option value="IMPORTANT">Important</option>
                    <option value="URGENT">Urgent Alert</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#334155] mb-1">Academic Year</label>
                  <select
                    value={academicYear}
                    onChange={(e) => setAcademicYear(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#F8F7F3] border border-[#E4E2DA] text-xs font-bold text-[#172B4D]"
                  >
                    {academicYearsList.map(yr => (
                      <option key={yr} value={yr}>{yr}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* 4. Optional Meeting / Event Date, Time & Venue */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-xl bg-indigo-50/40 border border-indigo-100">
                <div>
                  <label className="block text-[11px] font-bold text-indigo-900 mb-1 flex items-center gap-1">
                    <Calendar className="w-3 h-3" /> Meeting / Event Date (Optional)
                  </label>
                  <input
                    type="date"
                    value={meetingDate}
                    onChange={(e) => setMeetingDate(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg bg-white border border-indigo-200 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-indigo-900 mb-1 flex items-center gap-1">
                    <Clock className="w-3 h-3" /> Time Slot (Optional)
                  </label>
                  <input
                    type="text"
                    value={meetingTime}
                    onChange={(e) => setMeetingTime(e.target.value)}
                    placeholder="e.g. 10:00 AM - 01:00 PM"
                    className="w-full px-3 py-1.5 rounded-lg bg-white border border-indigo-200 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-indigo-900 mb-1 flex items-center gap-1">
                    <MapPin className="w-3 h-3" /> Venue / Room (Optional)
                  </label>
                  <input
                    type="text"
                    value={venue}
                    onChange={(e) => setVenue(e.target.value)}
                    placeholder="e.g. Auditorium / Class 10-A"
                    className="w-full px-3 py-1.5 rounded-lg bg-white border border-indigo-200 text-xs font-semibold"
                  />
                </div>
              </div>

              {/* 5. Subject & Notice Content */}
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-[#334155] mb-1">Notice Title / Subject *</label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Parent-Teacher Meeting for Class 10th Term Review"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#F8F7F3] border border-[#E4E2DA] text-xs sm:text-sm font-bold text-[#172B4D] focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#334155] mb-1">Message to Parents *</label>
                  <textarea
                    rows={5}
                    required
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Write complete announcement, PTM instructions, agenda, or student-specific details..."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#F8F7F3] border border-[#E4E2DA] text-xs sm:text-sm font-medium text-[#172B4D] focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <label className="inline-flex items-center gap-2 text-xs font-bold text-[#334155] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={requiresAck}
                    onChange={(e) => setRequiresAck(e.target.checked)}
                    className="rounded border-slate-300 text-[#172B4D]"
                  />
                  <span>Request explicit Parent Acknowledgment / Confirmation in Portal</span>
                </label>
              </div>

              {/* Submit Bar */}
              <div className="pt-3 border-t border-[#E4E2DA] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-xs text-[#5B6676] font-medium">
                  Delivered immediately to parents&apos; Student &amp; Parents Portal notice board.
                </p>
                <button
                  type="submit"
                  disabled={sending}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-xs sm:text-sm font-black bg-[#172B4D] hover:bg-[#1e3a68] disabled:opacity-60 text-white shadow-sm cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                  <span>{sending ? 'Sending Notice...' : 'Broadcast Notice to Parents'}</span>
                </button>
              </div>
            </form>

            {/* Right Live Preview Card */}
            <aside className="xl:col-span-4 space-y-4">
              <div className="bg-white border border-[#E4E2DA] rounded-2xl p-5 shadow-xs space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-black uppercase tracking-wider text-[#92400E]">
                    Live Parent Portal Preview
                  </span>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${PRIORITY_META[priority]?.badge}`}>
                    {PRIORITY_META[priority]?.label || priority}
                  </span>
                </div>

                <div className="p-4 rounded-xl bg-[#F8F7F3] border border-[#E4E2DA] space-y-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`px-2 py-0.5 rounded-md text-[10px] font-black border ${CATEGORY_META[category]?.badge}`}>
                      {CATEGORY_META[category]?.short || category}
                    </span>
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-white border border-[#E4E2DA] text-[#334155]">
                      {targetType === 'ALL'
                        ? 'All School Parents'
                        : targetType === 'CLASS'
                        ? `Class ${targetStandard || '—'}${targetSection ? ` - ${targetSection}` : ' (All Sec)'}`
                        : `${selectedStudents.length} Student(s)`}
                    </span>
                  </div>

                  <h3 className="font-black text-sm text-[#172B4D] leading-snug">
                    {title.trim() || 'Notice Title Preview'}
                  </h3>

                  <p className="text-xs text-[#475569] whitespace-pre-line leading-relaxed">
                    {message.trim() || 'Your notice content for parents will preview right here before dispatching.'}
                  </p>

                  {(meetingDate || meetingTime || venue) && (
                    <div className="pt-2 border-t border-[#E4E2DA] text-[11px] font-semibold text-indigo-900 space-y-1">
                      {meetingDate && <div>Date: {meetingDate}</div>}
                      {meetingTime && <div>Time: {meetingTime}</div>}
                      {venue && <div>Venue: {venue}</div>}
                    </div>
                  )}

                  <div className="pt-2 border-t border-dashed border-[#E4E2DA] flex items-center justify-between text-[11px] text-[#5B6676] font-semibold">
                    <span>From: {user?.name || 'Principal'}</span>
                    <span>{requiresAck ? 'Ack Required' : 'Read Only'}</span>
                  </div>
                </div>
              </div>
            </aside>
          </div>
        )}

        {/* ═══════════════════════════════════════════════════════════════════════
            TAB 2: SENT NOTICES HISTORY WITH ALL FILTER OPTIONS
            ═══════════════════════════════════════════════════════════════════════ */}
        {activeTab === 'history' && (
          <div className="space-y-4">
            {/* Full Filter Panel */}
            <div className="bg-white border border-[#E4E2DA] rounded-2xl p-4 sm:p-5 shadow-xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Filter className="w-4 h-4 text-[#172B4D]" />
                  <h3 className="text-sm font-black text-[#172B4D]">
                    Filter Parent Notices
                  </h3>
                  {activeHistoryFilterCount > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-[10px] font-black">
                      {activeHistoryFilterCount} active
                    </span>
                  )}
                </div>

                {activeHistoryFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={resetHistoryFilters}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" /> Reset All Filters
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 gap-2.5 text-xs">
                {/* Search */}
                <div className="sm:col-span-2 relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={historySearch}
                    onChange={(e) => setHistorySearch(e.target.value)}
                    placeholder="Search title, message, student name, parent phone, sender..."
                    className="w-full pl-8 pr-3 py-2 rounded-xl bg-[#F8F7F3] border border-[#E4E2DA] font-medium focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                {/* Scope */}
                <select
                  value={filterScope}
                  onChange={(e) => { setFilterScope(e.target.value); setNoticesPage(1); }}
                  className="px-3 py-2 rounded-xl bg-[#F8F7F3] border border-[#E4E2DA] font-bold text-[#172B4D]"
                >
                  <option value="ALL_SCOPES">All Scopes (School/Class/Student)</option>
                  <option value="CLASS">Class-Wise Only</option>
                  <option value="STUDENT">Student-Wise Only</option>
                  <option value="ALL">All-School Broadcasts</option>
                </select>

                {/* Class */}
                <select
                  value={filterStandard}
                  onChange={(e) => { setFilterStandard(e.target.value); setFilterSection('ALL'); setFilterStudentId('ALL'); setNoticesPage(1); }}
                  className="px-3 py-2 rounded-xl bg-[#F8F7F3] border border-[#E4E2DA] font-bold text-[#172B4D]"
                >
                  <option value="ALL">All Classes</option>
                  {classesList.map(c => (
                    <option key={c.standard} value={c.standard}>Class {c.standard}</option>
                  ))}
                </select>

                {/* Section */}
                <select
                  value={filterSection}
                  onChange={(e) => { setFilterSection(e.target.value); setFilterStudentId('ALL'); setNoticesPage(1); }}
                  className="px-3 py-2 rounded-xl bg-[#F8F7F3] border border-[#E4E2DA] font-bold text-[#172B4D]"
                >
                  <option value="ALL">All Sections</option>
                  {historySections.map(s => (
                    <option key={s} value={s}>Section {s}</option>
                  ))}
                </select>

                {/* Student Filter */}
                <select
                  value={filterStudentId}
                  onChange={(e) => { setFilterStudentId(e.target.value); setNoticesPage(1); }}
                  className="px-3 py-2 rounded-xl bg-[#F8F7F3] border border-[#E4E2DA] font-bold text-[#172B4D]"
                >
                  <option value="ALL">All Students ({filterStudentsDropdown.length})</option>
                  {filterStudentsDropdown.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.standard}-{s.section})
                    </option>
                  ))}
                </select>

                {/* Category */}
                <select
                  value={filterCategory}
                  onChange={(e) => { setFilterCategory(e.target.value); setNoticesPage(1); }}
                  className="px-3 py-2 rounded-xl bg-[#F8F7F3] border border-[#E4E2DA] font-bold text-[#172B4D]"
                >
                  <option value="ALL">All Notice Categories</option>
                  {Object.entries(CATEGORY_META).map(([k, v]) => (
                    <option key={k} value={k}>{v.label}</option>
                  ))}
                </select>

                {/* Priority */}
                <select
                  value={filterPriority}
                  onChange={(e) => { setFilterPriority(e.target.value); setNoticesPage(1); }}
                  className="px-3 py-2 rounded-xl bg-[#F8F7F3] border border-[#E4E2DA] font-bold text-[#172B4D]"
                >
                  <option value="ALL">All Priorities</option>
                  <option value="NORMAL">Normal</option>
                  <option value="IMPORTANT">Important</option>
                  <option value="URGENT">Urgent</option>
                </select>

                {/* Acknowledgment Filter */}
                <select
                  value={filterAck}
                  onChange={(e) => { setFilterAck(e.target.value); setNoticesPage(1); }}
                  className="px-3 py-2 rounded-xl bg-[#F8F7F3] border border-[#E4E2DA] font-bold text-[#172B4D]"
                >
                  <option value="ALL">Ack Status: All</option>
                  <option value="true">Requires Parent Ack</option>
                  <option value="false">Info Only (No Ack)</option>
                </select>

                {/* Academic Year */}
                <select
                  value={filterAcademicYear}
                  onChange={(e) => { setFilterAcademicYear(e.target.value); setNoticesPage(1); }}
                  className="px-3 py-2 rounded-xl bg-[#F8F7F3] border border-[#E4E2DA] font-bold text-[#172B4D]"
                >
                  <option value="ALL">All Academic Years</option>
                  {academicYearsList.map(yr => <option key={yr} value={yr}>{yr}</option>)}
                </select>

                {/* Date Range & Sort */}
                <input
                  type="date"
                  value={filterFromDate}
                  onChange={(e) => { setFilterFromDate(e.target.value); setNoticesPage(1); }}
                  title="From Sent Date"
                  className="px-3 py-2 rounded-xl bg-[#F8F7F3] border border-[#E4E2DA] font-bold text-[#172B4D]"
                />
                <input
                  type="date"
                  value={filterToDate}
                  onChange={(e) => { setFilterToDate(e.target.value); setNoticesPage(1); }}
                  title="To Sent Date"
                  className="px-3 py-2 rounded-xl bg-[#F8F7F3] border border-[#E4E2DA] font-bold text-[#172B4D]"
                />
                <select
                  value={filterSortBy}
                  onChange={(e) => setFilterSortBy(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-[#F8F7F3] border border-[#E4E2DA] font-bold text-[#172B4D]"
                >
                  <option value="newest">Sort: Newest First</option>
                  <option value="oldest">Sort: Oldest First</option>
                  <option value="priority">Sort: Priority</option>
                  <option value="meetingDate">Sort: Meeting Date</option>
                </select>
              </div>
            </div>

            {/* Notices List */}
            <div className="space-y-3">
              {noticesLoading ? (
                <div className="bg-white border border-[#E4E2DA] rounded-2xl p-10 text-center text-xs font-bold text-[#5B6676]">
                  Loading parent notices...
                </div>
              ) : notices.length === 0 ? (
                <div className="bg-white border border-[#E4E2DA] rounded-2xl p-10 text-center space-y-2">
                  <Megaphone className="w-8 h-8 text-slate-400 mx-auto" />
                  <p className="text-sm font-black text-[#172B4D]">No Parent Notices Match Your Filters</p>
                  <p className="text-xs text-[#5B6676]">Try clearing filters or send a new class-wise or student-wise notice.</p>
                </div>
              ) : (
                notices.map(notice => {
                  const cat = CATEGORY_META[notice.category] || CATEGORY_META.ANNOUNCEMENT;
                  const pri = PRIORITY_META[notice.priority] || PRIORITY_META.NORMAL;
                  return (
                    <article key={notice.id} className="bg-white border border-[#E4E2DA] rounded-2xl p-4 sm:p-5 shadow-xs space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black border ${cat.badge}`}>
                              {cat.short}
                            </span>
                            <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black border ${pri.badge}`}>
                              {pri.label}
                            </span>
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#F8F7F3] border border-[#E4E2DA] text-[#172B4D]">
                              {notice.targetType === 'ALL'
                                ? 'All Parents'
                                : notice.targetType === 'CLASS'
                                ? `Class ${notice.targetStandard}${notice.targetSection ? ` - Sec ${notice.targetSection}` : ' (All Sections)'}`
                                : `Student-Wise (${notice.targetStudents?.length || notice.totalRecipients || 1})`}
                            </span>
                            {notice.requiresAck && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                Ack Required
                              </span>
                            )}
                          </div>

                          <h4 className="text-sm sm:text-base font-black text-[#172B4D]">{notice.title}</h4>
                          <p className="text-xs text-[#475569] whitespace-pre-line leading-relaxed">{notice.message}</p>

                          {/* Student chips if STUDENT-scoped */}
                          {notice.targetType === 'STUDENT' && notice.targetStudents?.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              {notice.targetStudents.map(st => (
                                <span key={st.id} className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-bold">
                                  {st.name} ({st.standard}-{st.section})
                                </span>
                              ))}
                            </div>
                          )}

                          {(notice.meetingDate || notice.meetingTime || notice.venue) && (
                            <div className="flex flex-wrap gap-3 pt-1 text-[11px] font-bold text-indigo-900">
                              {notice.meetingDate && <span className="inline-flex items-center gap-1"><Calendar className="w-3.5 h-3.5" /> {notice.meetingDate}</span>}
                              {notice.meetingTime && <span className="inline-flex items-center gap-1"><Clock className="w-3.5 h-3.5" /> {notice.meetingTime}</span>}
                              {notice.venue && <span className="inline-flex items-center gap-1"><MapPin className="w-3.5 h-3.5" /> {notice.venue}</span>}
                            </div>
                          )}
                        </div>

                        {/* Actions */}
                        <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleOpenRecipientsModal(notice.id)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-[#F8F7F3] hover:bg-[#EFECE4] border border-[#E4E2DA] text-[#172B4D] cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Receipts ({notice.readCount || 0}/{notice.totalRecipients || 0})</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteNotice(notice.id)}
                              className="p-1.5 rounded-xl text-rose-600 hover:bg-rose-50 border border-transparent hover:border-rose-200 cursor-pointer"
                              title="Delete notice"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                          <div className="text-[11px] text-[#5B6676] font-semibold text-right">
                            <div>By {notice.senderName} ({notice.senderRole})</div>
                            <div>{formatDateShort(notice.createdAt)}</div>
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })
              )}

              {/* Pagination */}
              {noticesTotal > noticesLimit && (
                <div className="flex items-center justify-between bg-white border border-[#E4E2DA] rounded-2xl px-4 py-3 text-xs font-bold">
                  <span className="text-[#5B6676]">
                    Showing {(noticesPage - 1) * noticesLimit + 1}-{Math.min(noticesPage * noticesLimit, noticesTotal)} of {noticesTotal}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={noticesPage <= 1}
                      onClick={() => setNoticesPage(p => Math.max(1, p - 1))}
                      className="p-1.5 rounded-lg border border-[#E4E2DA] disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span>Page {noticesPage}</span>
                    <button
                      type="button"
                      disabled={noticesPage * noticesLimit >= noticesTotal}
                      onClick={() => setNoticesPage(p => p + 1)}
                      className="p-1.5 rounded-lg border border-[#E4E2DA] disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ═══════════════════════════════════════════════════════════════════════
            TAB 3: PARENTS DIRECTORY WITH ALL FILTERS & 1-CLICK NOTIFY
            ═══════════════════════════════════════════════════════════════════════ */}
        {activeTab === 'directory' && (
          <div className="space-y-4">
            <div className="bg-white border border-[#E4E2DA] rounded-2xl p-4 sm:p-5 shadow-xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-black text-[#172B4D] flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#172B4D]" />
                  Parents &amp; Guardians Directory ({dirTotal})
                </h3>
                <button
                  type="button"
                  onClick={resetDirFilters}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold text-[#475569] bg-[#F8F7F3] border border-[#E4E2DA] hover:bg-[#EFECE4] cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" /> Reset Filters
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 gap-2.5 text-xs">
                <div className="sm:col-span-2 relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={dirSearch}
                    onChange={(e) => setDirSearch(e.target.value)}
                    placeholder="Search parent, father, mother, phone, email, student or roll..."
                    className="w-full pl-8 pr-3 py-2 rounded-xl bg-[#F8F7F3] border border-[#E4E2DA] font-medium focus:outline-hidden"
                  />
                </div>

                <select value={dirStandard} onChange={(e) => { setDirStandard(e.target.value); setDirSection('ALL'); setDirPage(1); }} className="px-3 py-2 rounded-xl bg-[#F8F7F3] border border-[#E4E2DA] font-bold">
                  <option value="ALL">All Classes</option>
                  {classesList.map(c => <option key={c.standard} value={c.standard}>Class {c.standard}</option>)}
                </select>

                <select value={dirSection} onChange={(e) => { setDirSection(e.target.value); setDirPage(1); }} className="px-3 py-2 rounded-xl bg-[#F8F7F3] border border-[#E4E2DA] font-bold">
                  <option value="ALL">All Sections</option>
                  {dirSections.map(s => <option key={s} value={s}>Section {s}</option>)}
                </select>

                <select value={dirStatus} onChange={(e) => { setDirStatus(e.target.value); setDirPage(1); }} className="px-3 py-2 rounded-xl bg-[#F8F7F3] border border-[#E4E2DA] font-bold">
                  <option value="Active">Status: Active Students</option>
                  <option value="Left">Status: Left / Alumni</option>
                  <option value="All">Status: All</option>
                </select>

                <select value={dirContact} onChange={(e) => { setDirContact(e.target.value); setDirPage(1); }} className="px-3 py-2 rounded-xl bg-[#F8F7F3] border border-[#E4E2DA] font-bold">
                  <option value="ALL">Contact: All</option>
                  <option value="PHONE">Has Parent Phone</option>
                  <option value="EMAIL">Has Parent Email</option>
                  <option value="WHATSAPP">Has WhatsApp</option>
                </select>

                <select value={dirGender} onChange={(e) => { setDirGender(e.target.value); setDirPage(1); }} className="px-3 py-2 rounded-xl bg-[#F8F7F3] border border-[#E4E2DA] font-bold">
                  <option value="ALL">Gender: All</option>
                  <option value="Male">Male / Boys</option>
                  <option value="Female">Female / Girls</option>
                </select>

                <select value={dirTransport} onChange={(e) => { setDirTransport(e.target.value); setDirPage(1); }} className="px-3 py-2 rounded-xl bg-[#F8F7F3] border border-[#E4E2DA] font-bold">
                  <option value="ALL">Transport: All</option>
                  <option value="YES">School Bus</option>
                  <option value="NO">Own Commute</option>
                </select>

                <select value={dirHostel} onChange={(e) => { setDirHostel(e.target.value); setDirPage(1); }} className="px-3 py-2 rounded-xl bg-[#F8F7F3] border border-[#E4E2DA] font-bold">
                  <option value="ALL">Hostel: All</option>
                  <option value="YES">Hosteler</option>
                  <option value="NO">Day Scholar</option>
                </select>

                <select value={dirAcademicYear} onChange={(e) => { setDirAcademicYear(e.target.value); setDirPage(1); }} className="px-3 py-2 rounded-xl bg-[#F8F7F3] border border-[#E4E2DA] font-bold">
                  <option value="ALL">All Academic Years</option>
                  {academicYearsList.map(y => <option key={y} value={y}>{y}</option>)}
                </select>

                <select value={dirSortBy} onChange={(e) => setDirSortBy(e.target.value)} className="px-3 py-2 rounded-xl bg-[#F8F7F3] border border-[#E4E2DA] font-bold">
                  <option value="standard">Sort: Class &amp; Roll</option>
                  <option value="name">Sort: Student Name</option>
                  <option value="rollNumber">Sort: Roll Number</option>
                  <option value="createdAt">Sort: Recently Added</option>
                </select>
              </div>
            </div>

            {/* Directory Desktop Table */}
            <div className="bg-white border border-[#E4E2DA] rounded-2xl shadow-xs overflow-hidden">
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#F8F7F3] border-b border-[#E4E2DA] text-[#5B6676] uppercase tracking-wider text-[10px]">
                      <th className="py-3 px-4 font-black">Student</th>
                      <th className="py-3 px-4 font-black">Class / Roll</th>
                      <th className="py-3 px-4 font-black">Parent / Guardians</th>
                      <th className="py-3 px-4 font-black">Contact Details</th>
                      <th className="py-3 px-4 font-black text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {dirLoading ? (
                      <tr><td colSpan={5} className="p-8 text-center text-[#5B6676] font-bold">Loading parent directory...</td></tr>
                    ) : dirRows.length === 0 ? (
                      <tr><td colSpan={5} className="p-8 text-center text-[#5B6676] font-bold">No parent/student records match your filters.</td></tr>
                    ) : (
                      dirRows.map(row => (
                        <tr key={row.id} className="hover:bg-[#F8F7F3]/60">
                          <td className="py-3 px-4">
                            <div className="font-black text-[#172B4D]">{row.name}</div>
                            <div className="text-[11px] text-[#5B6676] font-semibold">{row.studentId}</div>
                          </td>
                          <td className="py-3 px-4 font-bold text-[#334155]">
                            {row.standard} - {row.section}
                            <div className="text-[11px] text-[#5B6676]">Roll #{row.rollNumber || '-'}</div>
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-bold text-[#172B4D]">{row.parentName || row.fatherName || row.motherName || '—'}</div>
                            {(row.fatherName || row.motherName) && (
                              <div className="text-[11px] text-[#5B6676]">
                                {row.fatherName ? `F: ${row.fatherName}` : ''} {row.motherName ? `• M: ${row.motherName}` : ''}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 space-y-0.5">
                            {row.parentPhone && <div className="flex items-center gap-1 font-semibold text-[#172B4D]"><Phone className="w-3 h-3 text-emerald-600" /> {row.parentPhone}</div>}
                            {row.parentEmail && <div className="flex items-center gap-1 text-[#5B6676]"><Mail className="w-3 h-3 text-blue-600" /> {row.parentEmail}</div>}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => handleQuickNotifyStudent(row)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-bold bg-[#172B4D] hover:bg-[#1e3a68] text-white cursor-pointer"
                            >
                              <Send className="w-3 h-3" /> Send Notice
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {/* Mobile Cards */}
              <div className="md:hidden divide-y divide-slate-100">
                {dirLoading ? (
                  <div className="p-6 text-center text-xs text-[#5B6676] font-bold">Loading parents...</div>
                ) : dirRows.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[#5B6676] font-bold">No records found.</div>
                ) : (
                  dirRows.map(row => (
                    <div key={row.id} className="p-4 space-y-2 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-black text-[#172B4D]">{row.name}</p>
                          <p className="text-[11px] text-[#5B6676]">{row.studentId} • Class {row.standard}-{row.section}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleQuickNotifyStudent(row)}
                          className="px-2.5 py-1.5 rounded-lg bg-[#172B4D] text-white font-bold text-[11px] shrink-0"
                        >
                          Notify
                        </button>
                      </div>
                      <p className="font-semibold text-[#334155]">Parent: {row.parentName || row.fatherName || row.motherName || '—'}</p>
                      <div className="flex flex-wrap gap-3 text-[11px] text-[#5B6676]">
                        {row.parentPhone && <span>{row.parentPhone}</span>}
                        {row.parentEmail && <span>{row.parentEmail}</span>}
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Directory Pagination */}
              {dirTotal > dirLimit && (
                <div className="flex items-center justify-between px-4 py-3 border-t border-[#E4E2DA] bg-[#F8F7F3] text-xs font-bold">
                  <span className="text-[#5B6676]">
                    Showing {(dirPage - 1) * dirLimit + 1}-{Math.min(dirPage * dirLimit, dirTotal)} of {dirTotal}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={dirPage <= 1}
                      onClick={() => setDirPage(p => Math.max(1, p - 1))}
                      className="p-1.5 rounded-lg bg-white border border-[#E4E2DA] disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span>Page {dirPage}</span>
                    <button
                      type="button"
                      disabled={dirPage * dirLimit >= dirTotal}
                      onClick={() => setDirPage(p => p + 1)}
                      className="p-1.5 rounded-lg bg-white border border-[#E4E2DA] disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* ── MODAL: RECIPIENTS & READ / ACKNOWLEDGMENT RECEIPTS ── */}
      {recipientsModalData && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
          <div className="bg-white rounded-3xl max-w-3xl w-full max-h-[90vh] flex flex-col border border-[#E4E2DA] shadow-2xl overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-[#E4E2DA] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-base sm:text-lg font-black text-[#172B4D] truncate">
                  Notice Recipients &amp; Parent Receipts
                </h3>
                {recipientsModalData.notice && (
                  <p className="text-xs text-[#5B6676] font-semibold truncate">{recipientsModalData.notice.title}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setRecipientsModalData(null)}
                className="p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {recipientsLoading || recipientsModalData.loading ? (
              <div className="p-10 text-center text-xs font-bold text-[#5B6676]">Loading recipient statuses...</div>
            ) : (
              <>
                <div className="p-4 bg-[#F8F7F3] border-b border-[#E4E2DA] flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap gap-2 font-black">
                    <span className="px-2.5 py-1 rounded-lg bg-white border border-[#E4E2DA]">
                      Total: {recipientsModalData.summary?.total || 0}
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200">
                      Read: {recipientsModalData.summary?.read || 0}
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-800 border border-indigo-200">
                      Acknowledged: {recipientsModalData.summary?.acknowledged || 0}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {['ALL', 'READ', 'UNREAD', 'ACK'].map(f => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setRecipientReadFilter(f)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                          recipientReadFilter === f ? 'bg-[#172B4D] text-white' : 'bg-white border border-[#E4E2DA] text-[#475569]'
                        }`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto divide-y divide-slate-100 p-2 sm:p-4">
                  {filteredModalRecipients.length === 0 ? (
                    <div className="p-8 text-center text-xs font-bold text-[#5B6676]">No recipients in this filter view.</div>
                  ) : (
                    filteredModalRecipients.map(rec => (
                      <div key={rec.id} className="py-2.5 px-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                        <div>
                          <p className="font-bold text-[#172B4D]">
                            {rec.name} <span className="font-normal text-[#5B6676]">({rec.studentId} • {rec.standard}-{rec.section})</span>
                          </p>
                          <p className="text-[11px] text-[#5B6676]">
                            Parent: {rec.parentName || rec.fatherName || rec.motherName || '—'} {rec.parentPhone ? `• ${rec.parentPhone}` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {rec.acknowledged ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-indigo-100 text-indigo-800 font-black text-[10px]">
                              <Check className="w-3 h-3" /> Acknowledged
                            </span>
                          ) : rec.isRead ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 font-black text-[10px]">
                              <CheckCircle2 className="w-3 h-3" /> Read
                            </span>
                          ) : (
                            <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 font-bold text-[10px]">
                              Pending Read
                            </span>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
