import React, { useState, useEffect, useCallback } from 'react';
import Sidebar from '../../components/ui/Sidebar';
import { getMyParentNotices, acknowledgeParentNotice } from '../../services/parentNoticeService';
import toast from 'react-hot-toast';
import {
  BellRing,
  Calendar,
  Clock,
  MapPin,
  Search,
  CheckCircle2,
  RefreshCw,
  AlertTriangle,
  Megaphone,
  Users,
  BookOpen,
  CreditCard,
  UserCheck,
  Check
} from 'lucide-react';

const CATEGORY_MAP = {
  PTM: { label: 'Parent-Teacher Meeting', badge: 'bg-indigo-100 text-indigo-800 border-indigo-200', icon: Users },
  ANNOUNCEMENT: { label: 'School Announcement', badge: 'bg-blue-100 text-blue-800 border-blue-200', icon: Megaphone },
  URGENT: { label: 'Urgent Alert', badge: 'bg-rose-100 text-rose-800 border-rose-200', icon: AlertTriangle },
  ACADEMIC: { label: 'Academic / Exam', badge: 'bg-emerald-100 text-emerald-800 border-emerald-200', icon: BookOpen },
  FEE: { label: 'Fee Notice', badge: 'bg-amber-100 text-amber-800 border-amber-200', icon: CreditCard },
  EVENT: { label: 'Event / Holiday', badge: 'bg-purple-100 text-purple-800 border-purple-200', icon: Calendar },
  INDIVIDUAL: { label: 'Direct Parent Notice', badge: 'bg-slate-100 text-slate-800 border-slate-200', icon: UserCheck }
};

export default function StudentNoticesPage() {
  const [notices, setNotices] = useState([]);
  const [studentInfo, setStudentInfo] = useState(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);

  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [priorityFilter, setPriorityFilter] = useState('ALL');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 250);
    return () => clearTimeout(t);
  }, [search]);

  const loadNotices = useCallback(async (force = false) => {
    setLoading(true);
    try {
      const res = await getMyParentNotices({
        category: categoryFilter,
        priority: priorityFilter,
        unreadOnly: unreadOnly ? 'true' : 'false',
        search: debouncedSearch
      }, force);
      if (res?.status) {
        setNotices(res.data || []);
        setStudentInfo(res.student || null);
        setUnreadCount(res.unreadCount || 0);
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to load parent notices');
    } finally {
      setLoading(false);
    }
  }, [categoryFilter, priorityFilter, unreadOnly, debouncedSearch]);

  useEffect(() => {
    loadNotices();
  }, [loadNotices]);

  const handleAcknowledge = async (noticeId, wantAck = true) => {
    try {
      const res = await acknowledgeParentNotice(noticeId, wantAck);
      if (res?.status) {
        toast.success(wantAck ? 'Notice acknowledged' : 'Marked as read');
        setNotices(prev => prev.map(n => (
          n.id === noticeId
            ? { ...n, isRead: true, acknowledged: wantAck || n.acknowledged, acknowledgedAt: wantAck ? new Date().toISOString() : n.acknowledgedAt }
            : n
        )));
        setUnreadCount(c => Math.max(0, c - 1));
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not update notice status');
    }
  };

  return (
    <div className="min-h-screen lg:h-screen flex flex-col lg:flex-row bg-[var(--bg)] text-[#1F2937] font-sans lg:overflow-hidden">
      <Sidebar />

      <div className="flex-1 min-w-0 min-h-0 lg:h-screen lg:overflow-y-auto overflow-x-hidden p-3 sm:p-5 lg:p-8 pb-28 lg:pb-12">
        {/* Header */}
        <div className="mb-5 bg-white border border-[#E4E2DA] rounded-2xl p-4 sm:p-5 shadow-xs flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center border border-[var(--accent)]/30 shrink-0">
              <BellRing className="w-6 h-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-black text-[#172B4D] tracking-tight">
                  Parent Notices &amp; PTM Alerts
                </h1>
                {unreadCount > 0 && (
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-black bg-rose-100 text-rose-800 border border-rose-200">
                    {unreadCount} Unread
                  </span>
                )}
              </div>
              <p className="text-xs text-[#5B6676] font-medium mt-0.5">
                {studentInfo
                  ? `${studentInfo.name} (${studentInfo.studentId}) • Class ${studentInfo.standard}-${studentInfo.section}`
                  : 'Official circulars, Parent-Teacher Meeting invitations, and Principal announcements'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => loadNotices(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-[#F8F7F3] border border-[#E4E2DA] text-[#172B4D] hover:bg-[#EFECE4] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Notices</span>
          </button>
        </div>

        {/* Filters Bar */}
        <div className="mb-5 bg-white border border-[#E4E2DA] rounded-2xl p-4 shadow-xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search notices..."
              className="w-full pl-8 pr-3 py-2 rounded-xl bg-[#F8F7F3] border border-[#E4E2DA] font-medium focus:outline-hidden"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-2 rounded-xl bg-[#F8F7F3] border border-[#E4E2DA] font-bold text-[#172B4D]"
          >
            <option value="ALL">All Categories</option>
            {Object.entries(CATEGORY_MAP).map(([k, v]) => (
              <option key={k} value={k}>{v.label}</option>
            ))}
          </select>

          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className="px-3 py-2 rounded-xl bg-[#F8F7F3] border border-[#E4E2DA] font-bold text-[#172B4D]"
          >
            <option value="ALL">All Priorities</option>
            <option value="NORMAL">Normal</option>
            <option value="IMPORTANT">Important</option>
            <option value="URGENT">Urgent</option>
          </select>

          <label className="flex items-center gap-2 px-3 py-2 rounded-xl bg-[#F8F7F3] border border-[#E4E2DA] font-bold text-[#172B4D] cursor-pointer">
            <input
              type="checkbox"
              checked={unreadOnly}
              onChange={(e) => setUnreadOnly(e.target.checked)}
              className="rounded border-slate-300"
            />
            <span>Show Unread Only</span>
          </label>
        </div>

        {/* Notice Cards */}
        <div className="space-y-3">
          {loading ? (
            <div className="bg-white border border-[#E4E2DA] rounded-2xl p-10 text-center text-xs font-bold text-[#5B6676]">
              Loading your parent notices...
            </div>
          ) : notices.length === 0 ? (
            <div className="bg-white border border-[#E4E2DA] rounded-2xl p-10 text-center space-y-2">
              <BellRing className="w-8 h-8 text-slate-400 mx-auto" />
              <p className="text-sm font-black text-[#172B4D]">No Notices Found</p>
              <p className="text-xs text-[#5B6676]">You are all caught up with communications from the Principal &amp; Administration.</p>
            </div>
          ) : (
            notices.map(notice => {
              const cat = CATEGORY_MAP[notice.category] || CATEGORY_MAP.ANNOUNCEMENT;
              return (
                <article
                  key={notice.id}
                  className={`bg-white rounded-2xl p-4 sm:p-5 border shadow-xs space-y-3 transition-all ${
                    !notice.isRead ? 'border-[#172B4D]/40 ring-1 ring-indigo-100' : 'border-[#E4E2DA]'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {!notice.isRead && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-indigo-600 text-white">
                            NEW
                          </span>
                        )}
                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black border ${cat.badge}`}>
                          {cat.label}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#F8F7F3] border border-[#E4E2DA] text-[#334155]">
                          {notice.targetType === 'ALL'
                            ? 'All School Parents'
                            : notice.targetType === 'CLASS'
                            ? `Class ${notice.targetStandard}${notice.targetSection ? ` - ${notice.targetSection}` : ''}`
                            : 'Personal Notice'}
                        </span>
                        {notice.priority === 'URGENT' && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-800 border border-rose-200">
                            URGENT
                          </span>
                        )}
                      </div>

                      <h3 className="text-sm sm:text-base font-black text-[#172B4D]">{notice.title}</h3>
                      <p className="text-xs sm:text-sm text-[#475569] whitespace-pre-line leading-relaxed">{notice.message}</p>

                      {(notice.meetingDate || notice.meetingTime || notice.venue) && (
                        <div className="flex flex-wrap gap-3 pt-1.5 text-xs font-bold text-indigo-900">
                          {notice.meetingDate && <span className="inline-flex items-center gap-1"><Calendar className="w-3.5 h-3.5" /> {notice.meetingDate}</span>}
                          {notice.meetingTime && <span className="inline-flex items-center gap-1"><Clock className="w-3.5 h-3.5" /> {notice.meetingTime}</span>}
                          {notice.venue && <span className="inline-flex items-center gap-1"><MapPin className="w-3.5 h-3.5" /> {notice.venue}</span>}
                        </div>
                      )}
                    </div>

                    <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
                      {notice.acknowledged ? (
                        <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-black bg-emerald-100 text-emerald-800 border border-emerald-200">
                          <Check className="w-3.5 h-3.5" /> Acknowledged
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleAcknowledge(notice.id, true)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black bg-[#172B4D] hover:bg-[#1e3a68] text-white cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{notice.requiresAck ? 'Acknowledge' : 'Mark as Read'}</span>
                        </button>
                      )}

                      <div className="text-[11px] text-[#5B6676] font-semibold text-right">
                        <div>{notice.senderName} ({notice.senderRole})</div>
                        <div>{new Date(notice.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</div>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
