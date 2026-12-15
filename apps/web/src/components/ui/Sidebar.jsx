import React, { useState, useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../context/AuthContext';
import toast from 'react-hot-toast';
import { getCompanySettings, getHomeworkList } from '../../services/authService';
import { getMyParentNotices } from '../../services/parentNoticeService';
import { getMyExams } from '../../services/onlineExamService';
import {
  LayoutDashboard,
  BookOpenCheck,
  ClipboardCheck,
  LogOut,
  Settings,
  UsersRound,
  GraduationCap,
  School,
  BookOpen,
  Link2,
  CalendarDays,
  MessageCircle,
  History,
  ShieldCheck,
  ChevronDown,
  BookMarked,
  UserCheck,
  Calendar,
  FileText,
  MessageSquare,
  CreditCard,
  Receipt,
  IndianRupee,
  Layers,
  Sliders,
  BadgePercent,
  TrendingUp,
  Wallet,
  Menu,
  X,
  Award,
  FileSpreadsheet,
  MonitorPlay,
  CalendarCheck,
  QrCode,
  ScanFace,
  Bell,
  BellRing,
  BadgeCheck,
  Sparkles,
  Plus
} from 'lucide-react';

const Sidebar = () => {
  const { t } = useTranslation();
  const { user, logout, selectedProfile } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [isMobileOpen, setIsMobileOpen] = useState(false);

  const handleLogout = async () => {
    try {
      await logout();
      toast.success('Logged out successfully');
      navigate('/login');
    } catch {
      toast.error('Failed to log out');
    }
  };

  const params = new URLSearchParams(location.search);
  const tab = params.get('tab');

  const [companyLogo, setCompanyLogo] = useState(() => {
    try { return localStorage.getItem('school_crm_cached_logo') || ''; } catch { return ''; }
  });
  const [companyName, setCompanyName] = useState(() => {
    try { return localStorage.getItem('school_crm_cached_name') || 'Qelvora School CRM'; } catch { return 'Qelvora School CRM'; }
  });
  const [logoSubtext, setLogoSubtext] = useState(() => {
    try { return localStorage.getItem('school_crm_cached_subtext') || ''; } catch { return ''; }
  });

  const loadSidebarSettings = () => {
    getCompanySettings().then(res => {
      if (res?.data) {
        if (res.data.schoolLogo) { setCompanyLogo(res.data.schoolLogo); try { localStorage.setItem('school_crm_cached_logo', res.data.schoolLogo); } catch {} }
        if (res.data.schoolName) { setCompanyName(res.data.schoolName); try { localStorage.setItem('school_crm_cached_name', res.data.schoolName); } catch {} }
        if (res.data.logoSubtext) { setLogoSubtext(res.data.logoSubtext); try { localStorage.setItem('school_crm_cached_subtext', res.data.logoSubtext); } catch {} }
      }
    }).catch(() => {});
  };

  useEffect(() => {
    loadSidebarSettings();
    window.addEventListener('schoolSettingsUpdated', loadSidebarSettings);
    return () => window.removeEventListener('schoolSettingsUpdated', loadSidebarSettings);
  }, []);

  // Close mobile drawer on route change
  useEffect(() => {
    setIsMobileOpen(false);
  }, [location.pathname, location.search]);

  // Lock body scroll when mobile drawer is open
  useEffect(() => {
    if (isMobileOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isMobileOpen]);

  const renderSidebarBrandTitle = (name, subtext) => {
    if (subtext && subtext.trim()) {
      return (
        <div className="flex flex-col min-w-0 justify-center">
          <span className="text-sm font-black text-[#1F2937] tracking-tight leading-tight uppercase truncate">
            {name || 'Qelvora School CRM'}
          </span>
          <span className="text-[9.5px] font-bold text-[#8A6228] uppercase tracking-wider leading-tight mt-0.5 line-clamp-2">
            {subtext}
          </span>
        </div>
      );
    }

    const text = name || 'Qelvora School CRM';
    const words = text.trim().split(' ');
    
    if (words.length >= 3) {
      const mainTitle = words.slice(0, 2).join(' ');
      const subTitle = words.slice(2).join(' ');
      return (
        <div className="flex flex-col min-w-0 justify-center">
          <span className="text-sm font-black text-[#1F2937] tracking-tight leading-tight uppercase truncate">
            {mainTitle}
          </span>
          <span className="text-[9.5px] font-bold text-[#8A6228] uppercase tracking-wider leading-tight mt-0.5 line-clamp-2">
            {subTitle}
          </span>
        </div>
      );
    }

    return (
      <div className="flex flex-col min-w-0 justify-center">
        <span className="text-sm font-black text-[#1F2937] tracking-tight leading-tight uppercase truncate">
          {text}
        </span>
      </div>
    );
  };

  const [isTeacherOpen, setIsTeacherOpen] = useState(
    location.pathname === '/qelvora-ai' || location.pathname === '/summary' || location.pathname === '/teacher-section'
  );

  const [isAdminOpen, setIsAdminOpen] = useState(
    location.pathname === '/admin'
  );

  const [isSafePickupOpen, setIsSafePickupOpen] = useState(
    location.pathname === '/safe-pickup' || location.pathname === '/parent'
  );

  const [isFeesOpen, setIsFeesOpen] = useState(
    location.pathname === '/fees'
  );

  const [isExpenseOpen, setIsExpenseOpen] = useState(
    location.pathname === '/expenses' || location.pathname === '/expense-management'
  );

  const [isPromotionOpen, setIsPromotionOpen] = useState(
    location.pathname === '/student-promotion' || location.pathname === '/promotion' || location.pathname === '/alumni'
  );

  const [isExamOpen, setIsExamOpen] = useState(
    location.pathname.startsWith('/examination')
  );

  const [isOnlineExamOpen, setIsOnlineExamOpen] = useState(
    location.pathname.startsWith('/online-exam')
  );

  const [isStudentAttendanceOpen, setIsStudentAttendanceOpen] = useState(
    location.pathname.startsWith('/student-attendance')
  );

  useEffect(() => {
    if (location.pathname === '/safe-pickup' || location.pathname === '/parent') {
      setIsSafePickupOpen(true);
    }
    if (location.pathname === '/fees') {
      setIsFeesOpen(true);
    }
    if (location.pathname === '/expenses' || location.pathname === '/expense-management') {
      setIsExpenseOpen(true);
    }
    if (location.pathname === '/student-promotion' || location.pathname === '/promotion' || location.pathname === '/alumni') {
      setIsPromotionOpen(true);
    }
    if (location.pathname.startsWith('/examination')) {
      setIsExamOpen(true);
    }
    if (location.pathname.startsWith('/online-exam')) {
      setIsOnlineExamOpen(true);
    }
    if (location.pathname.startsWith('/student-attendance')) {
      setIsStudentAttendanceOpen(true);
    }
    if (location.pathname === '/qelvora-ai' || location.pathname === '/summary' || location.pathname === '/teacher-section') {
      setIsTeacherOpen(true);
    }
    if (location.pathname === '/admin') {
      setIsAdminOpen(true);
    }
  }, [location.pathname]);

  const getStudentAttendanceSubLinkClass = (tabName, defaultTab = false) => {
    const isCurrent =
      location.pathname.startsWith('/student-attendance') &&
      ((!tab && defaultTab) || tab === tabName);
    return `w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold transition-all duration-150 border ${
      isCurrent ? 'text-[var(--accent)] bg-[var(--accent-soft)] font-bold border-[var(--accent)]/30 border-l-[3px] border-l-[var(--accent)] rounded-r-lg rounded-l-none pl-2.5 shadow-xs' : 'text-[#475569] border-transparent hover:border-[#E4E2DA] hover:text-[#0F172A] hover:bg-[#F3F1EA]'
    }`;
  };

  const getOnlineExamSubLinkClass = (tabName, defaultTab = false) => {
    const isCurrent =
      location.pathname.startsWith('/online-exam') &&
      ((!tab && defaultTab) || tab === tabName);
    return `w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold transition-all duration-150 border ${
      isCurrent ? 'text-[var(--accent)] bg-[var(--accent-soft)] font-bold border-[var(--accent)]/30 border-l-[3px] border-l-[var(--accent)] rounded-r-lg rounded-l-none pl-2.5 shadow-xs' : 'text-[#475569] border-transparent hover:border-[#E4E2DA] hover:text-[#0F172A] hover:bg-[#F3F1EA]'
    }`;
  };

  const getFeesSubLinkClass = (tabName, defaultForFees = false) => {
    const base = "w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold transition-all duration-150 border";
    const isFeesActive = location.pathname === '/fees';
    const isMatch = isFeesActive && (tab === tabName || (!tab && defaultForFees));
    if (isMatch) return `${base} text-[var(--accent)] bg-[var(--accent-soft)] font-bold border-[var(--accent)]/30 border-l-[3px] border-l-[var(--accent)] rounded-r-lg rounded-l-none pl-2.5 shadow-xs`;
    return `${base} text-[#475569] border-transparent hover:border-[#E4E2DA] hover:text-[#0F172A] hover:bg-[#F3F1EA]`;
  };

  const getExpenseSubLinkClass = (tabName, defaultForExpense = false) => {
    const base = "w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold transition-all duration-150 border";
    const isExpenseActive = location.pathname === '/expenses' || location.pathname === '/expense-management';
    const isMatch = isExpenseActive && (tab === tabName || (!tab && defaultForExpense));
    if (isMatch) return `${base} text-[var(--accent)] bg-[var(--accent-soft)] font-bold border-[var(--accent)]/30 border-l-[3px] border-l-[var(--accent)] rounded-r-lg rounded-l-none pl-2.5 shadow-xs`;
    return `${base} text-[#475569] border-transparent hover:border-[#E4E2DA] hover:text-[#0F172A] hover:bg-[#F3F1EA]`;
  };

  const getPromotionSubLinkClass = (tabName, defaultForPromotion = false) => {
    const base = "w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold transition-all duration-150 border";
    const isPromotionActive = location.pathname === '/student-promotion' || location.pathname === '/promotion' || location.pathname === '/alumni';
    const isMatch = (location.pathname === '/alumni' && tabName === 'alumni') || (isPromotionActive && (tab === tabName || (!tab && defaultForPromotion)));
    if (isMatch) return `${base} text-[var(--accent)] bg-[var(--accent-soft)] font-bold border-[var(--accent)]/30 border-l-[3px] border-l-[var(--accent)] rounded-r-lg rounded-l-none pl-2.5 shadow-xs`;
    return `${base} text-[#475569] border-transparent hover:border-[#E4E2DA] hover:text-[#0F172A] hover:bg-[#F3F1EA]`;
  };

  const isDashboardActive = location.pathname === '/dashboard';
  const isTeacherSectionActive = location.pathname === '/qelvora-ai' || location.pathname === '/summary' || location.pathname === '/teacher-section';
  const isAdminSectionActive = location.pathname === '/admin';

  const getLinkClass = (path, isSpecialActive = false) => {
    const base = "w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all duration-150 group border";
    const isActive = isSpecialActive || (location.pathname === path && !isDashboardActive && !isSpecialActive);
    if (isActive) return `${base} text-[var(--accent)] bg-[var(--accent-soft)] font-bold border-[var(--accent)]/30 border-l-[4px] border-l-[var(--accent)] rounded-r-xl rounded-l-none pl-3 shadow-xs`;
    return `${base} text-[#334155] border-transparent hover:border-[#E4E2DA] hover:text-[#0F172A] hover:bg-[#F3F1EA]`;
  };

  const getSubLinkClass = (tabName, defaultForAdmin = false) => {
    const base = "w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold transition-all duration-150 border";
    const isFeedbackMatch = (tabName === 'recordings' || tabName === 'feedbacks' || tabName === 'feedback') && (tab === 'recordings' || tab === 'feedbacks' || tab === 'feedback');
    const isActive = location.pathname === '/admin' && (tab === tabName || (!tab && defaultForAdmin) || isFeedbackMatch);
    if (isActive) return `${base} text-[var(--accent)] bg-[var(--accent-soft)] font-bold border-[var(--accent)]/30 border-l-[3px] border-l-[var(--accent)] rounded-r-lg rounded-l-none pl-2.5 shadow-xs`;
    return `${base} text-[#475569] border-transparent hover:border-[#E4E2DA] hover:text-[#0F172A] hover:bg-[#F3F1EA]`;
  };

  const getSafePickupSubLinkClass = (targetTab) => {
    const base = "w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold transition-all duration-150 border";
    const isCurrentSafePickup = location.pathname === '/safe-pickup' || location.pathname === '/parent';
    const isMatch = targetTab === 'student-panel'
      ? (isCurrentSafePickup && (!tab || tab === 'student-panel' || tab === 'departure' || tab === 'profile' || tab === 'pickup-request'))
      : (isCurrentSafePickup && (tab === 'teacher-panel' || tab === 'logs'));
    if (isMatch) return `${base} text-[var(--accent)] bg-[var(--accent-soft)] font-bold border-[var(--accent)]/30 border-l-[3px] border-l-[var(--accent)] rounded-r-lg rounded-l-none pl-2.5 shadow-xs`;
    return `${base} text-[#475569] border-transparent hover:border-[#E4E2DA] hover:text-[#0F172A] hover:bg-[#F3F1EA]`;
  };

  const getTeacherSubLinkClass = (tabName, customPath = null) => {
    const base = "w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold transition-all duration-150 border";
    const isActive = customPath 
      ? location.pathname === customPath 
      : (location.pathname === '/teacher-section' && tab === tabName);
    if (isActive) return `${base} text-[var(--accent)] bg-[var(--accent-soft)] font-bold border-[var(--accent)]/30 border-l-[3px] border-l-[var(--accent)] rounded-r-lg rounded-l-none pl-2.5 shadow-xs`;
    return `${base} text-[#475569] border-transparent hover:border-[#E4E2DA] hover:text-[#0F172A] hover:bg-[#F3F1EA]`;
  };

  const handleLinkClick = () => {
    if (isMobileOpen) {
      setIsMobileOpen(false);
    }
  };

  // ── ROLE DEFINITIONS ──
  const userRoleLower = user?.role?.toLowerCase() || '';
  const isAdmin =
    userRoleLower.includes('admin') ||
    userRoleLower === 'principal' ||
    userRoleLower === 'superadmin' ||
    Boolean(user?.isAdmin) ||
    Boolean(user?.grantAdminPrivilege);

  const hasPermission = (key) => {
    if (isAdmin) return true;
    if (Array.isArray(user?.permissions)) {
      return user.permissions.includes(key) || user.permissions.includes('all');
    }
    return false;
  };

  const isTeacher =
    !isAdmin &&
    (userRoleLower === 'teacher' ||
      userRoleLower.includes('teacher') ||
      userRoleLower.includes('educator') ||
      userRoleLower.includes('faculty') ||
      userRoleLower === 'department head' ||
      userRoleLower === 'hod');

  const hasAnyAdminPermission =
    !isTeacher &&
    (isAdmin ||
      (Array.isArray(user?.permissions) &&
        user.permissions.some(p =>
          ['admin_panel', 'parents_management', 'student_attendance', 'fees_management', 'expense_management', 'student_promotion', 'examination', 'online_exam', 'safe_pickup'].includes(p)
        )));
  const isParentOrStudent =
    !isAdmin &&
    !isTeacher &&
    (userRoleLower === 'parent' ||
      userRoleLower === 'student' ||
      userRoleLower.includes('parent') ||
      userRoleLower.includes('student') ||
      selectedProfile === 'parent' ||
      selectedProfile === 'student');

  // ── REUSABLE NAVIGATION LIST (STRICTLY ROLE-ISOLATED) ──
    // ── Sync Active Role to root HTML for CSS variables ──
  useEffect(() => {
    let r = 'admin';
    if (isTeacher) r = 'teacher';
    else if (isParentOrStudent) r = 'family';
    document.documentElement.setAttribute('data-role', r);
  }, [isAdmin, isTeacher, isParentOrStudent]);

  // ── LIVE STUDENT/PARENT WEB NOTIFICATIONS (NOTICES + HOMEWORK + ONLINE EXAMS) ──
  const [unreadNoticesList, setUnreadNoticesList] = useState([]);
  const [pendingHomeworkList, setPendingHomeworkList] = useState([]);
  const [activeOnlineExamsList, setActiveOnlineExamsList] = useState([]);
  const [showNotifPopover, setShowNotifPopover] = useState(false);
  const prevAlertCountRef = useRef(null);

  useEffect(() => {
    if (!isParentOrStudent) return;
    let cancelled = false;

    const fetchAlerts = async (isPoll = false) => {
      try {
        const [noticesRes, hwRes, examsRes] = await Promise.allSettled([
          getMyParentNotices({ unreadOnly: 'true' }),
          getHomeworkList(),
          getMyExams()
        ]);
        if (cancelled) return;

        const notices =
          noticesRes.status === 'fulfilled' && Array.isArray(noticesRes.value?.data)
            ? noticesRes.value.data.filter(n => !n.isRead)
            : [];
        const homeworks =
          hwRes.status === 'fulfilled' && Array.isArray(hwRes.value?.data)
            ? hwRes.value.data.filter(h => (h.studentStatus || 'Pending') === 'Pending')
            : [];
        const activeExams =
          examsRes.status === 'fulfilled' && Array.isArray(examsRes.value?.data)
            ? examsRes.value.data.filter(ex => ['ELIGIBLE', 'IN_PROGRESS', 'UPCOMING'].includes(ex.studentStatus))
            : [];

        setUnreadNoticesList(notices);
        setPendingHomeworkList(homeworks);
        setActiveOnlineExamsList(activeExams);

        const total = notices.length + homeworks.length + activeExams.length;
        if (isPoll && prevAlertCountRef.current !== null && total > prevAlertCountRef.current) {
          const latestNotice = notices[0];
          const latestExam = activeExams[0];
          const latestHw = homeworks[0];
          if (latestNotice) {
            toast(`New Notice: ${latestNotice.title}`, { icon: '🔔', duration: 5000 });
          } else if (latestExam) {
            toast(`Online Exam Scheduled: ${latestExam.title} (${latestExam.subject})`, { icon: '📝', duration: 5000 });
          } else if (latestHw) {
            toast(`New Homework (${latestHw.subject}): ${latestHw.title}`, { icon: '📚', duration: 5000 });
          }
        }
        prevAlertCountRef.current = total;
      } catch (_) {}
    };

    fetchAlerts(false);
    const interval = setInterval(() => fetchAlerts(true), 25000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [isParentOrStudent, location.pathname]);

  const totalFamilyAlerts = unreadNoticesList.length + pendingHomeworkList.length + activeOnlineExamsList.length;

  const renderFamilyNotificationBell = (alignRight = false) => {
    if (!isParentOrStudent) return null;
    return (
      <div className="relative">
        <button
          type="button"
          onClick={() => setShowNotifPopover((prev) => !prev)}
          className="relative p-2 rounded-xl bg-[#F3F1EA] hover:bg-[#E4E2DA] text-[#1F2937] border border-[#E4E2DA] transition-all cursor-pointer"
          title="Notices & Homework Notifications"
          aria-label="Notifications"
        >
          <Bell className={`w-4 h-4 ${totalFamilyAlerts > 0 ? 'text-[var(--accent)]' : 'text-[#475569]'}`} />
          {totalFamilyAlerts > 0 && (
            <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-black flex items-center justify-center shadow-xs">
              {totalFamilyAlerts > 99 ? '99+' : totalFamilyAlerts}
            </span>
          )}
        </button>

        {showNotifPopover && (
          <div
            className={`absolute ${alignRight ? 'right-0' : 'left-0'} mt-2 w-72 sm:w-80 bg-white border border-slate-200 rounded-2xl shadow-2xl z-[80] overflow-hidden`}
          >
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
              <span className="text-xs font-black text-slate-900 uppercase tracking-wider">
                Notifications ({totalFamilyAlerts})
              </span>
              <button
                type="button"
                onClick={() => setShowNotifPopover(false)}
                className="text-slate-400 hover:text-slate-700 text-xs font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
              {totalFamilyAlerts === 0 ? (
                <div className="p-5 text-center text-xs text-slate-500">
                  You are all caught up! No unread notices or pending homework.
                </div>
              ) : (
                <>
                  {unreadNoticesList.slice(0, 5).map((n) => (
                    <button
                      key={`n-${n.id}`}
                      type="button"
                      onClick={() => {
                        setShowNotifPopover(false);
                        setIsMobileOpen(false);
                        navigate('/student/notices');
                      }}
                      className="w-full text-left px-4 py-3 hover:bg-amber-50/70 transition-colors flex items-start gap-2.5 cursor-pointer"
                    >
                      <BellRing className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-black uppercase text-rose-700 bg-rose-50 px-1.5 py-0.5 rounded">
                            Notice • {n.category || 'GENERAL'}
                          </span>
                        </div>
                        <p className="text-xs font-bold text-slate-900 truncate mt-1">{n.title}</p>
                        <p className="text-[11px] text-slate-500 truncate">From: {n.senderName || 'Principal'}</p>
                      </div>
                    </button>
                  ))}

                  {activeOnlineExamsList.slice(0, 4).map((ex) => (
                    <button
                      key={`ex-${ex.id}`}
                      type="button"
                      onClick={() => {
                        setShowNotifPopover(false);
                        setIsMobileOpen(false);
                        navigate('/student/online-exam');
                      }}
                      className="w-full text-left px-4 py-3 hover:bg-indigo-50/70 transition-colors flex items-start gap-2.5 cursor-pointer"
                    >
                      <MonitorPlay className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-black uppercase text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">
                            Online Exam • {ex.subject}
                          </span>
                          <span className="text-[10px] text-emerald-700 font-bold">{ex.studentStatus}</span>
                        </div>
                        <p className="text-xs font-bold text-slate-900 truncate mt-1">{ex.title}</p>
                        <p className="text-[11px] text-slate-500 truncate">Class {ex.standard}{ex.section && ex.section !== 'All' ? ` - ${ex.section}` : ''}</p>
                      </div>
                    </button>
                  ))}

                  {pendingHomeworkList.slice(0, 5).map((hw) => (
                    <button
                      key={`hw-${hw.id || hw._id}`}
                      type="button"
                      onClick={() => {
                        setShowNotifPopover(false);
                        setIsMobileOpen(false);
                        navigate('/student/homework');
                      }}
                      className="w-full text-left px-4 py-3 hover:bg-blue-50/70 transition-colors flex items-start gap-2.5 cursor-pointer"
                    >
                      <BookOpen className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-black uppercase text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded">
                            Homework • {hw.subject}
                          </span>
                          <span className="text-[10px] text-slate-400 font-semibold">{hw.dueDate}</span>
                        </div>
                        <p className="text-xs font-bold text-slate-900 truncate mt-1">{hw.title}</p>
                        <p className="text-[11px] text-slate-500 truncate">By: {hw.teacherName || 'Teacher'}</p>
                      </div>
                    </button>
                  ))}
                </>
              )}
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderNavList = () => {
    return (
      <div className="space-y-6">
        {/* ── MAIN MENU SECTION ── */}
        <div className="space-y-1">
          <span className="text-[11px] font-black text-[#92400E] uppercase tracking-wider block px-3 mb-2">
            {t('menu') || 'MENU'}
          </span>
          
          <Link
            to="/dashboard"
            onClick={handleLinkClick}
            className={getLinkClass('/dashboard', isDashboardActive)}
          >
            <LayoutDashboard className={`w-4 h-4 shrink-0 ${isDashboardActive ? 'text-[var(--accent)]' : 'text-[#475569]'}`} />
            <span>{t('dashboard')}</span>
          </Link>

          {/* Attendance Link (Visible to Admin, Privileged users, or Teachers) */}
          {(isAdmin || isTeacher || hasPermission('attendance')) && (
            <Link
              to="/attendance"
              onClick={handleLinkClick}
              className={getLinkClass('/attendance')}
            >
              <ClipboardCheck className={`w-4 h-4 shrink-0 ${location.pathname === '/attendance' ? 'text-[var(--accent)]' : 'text-[#475569]'}`} />
              <span>{t('attendance') || 'Attendance System'}</span>
            </Link>
          )}

          {/* Reports Link (Strictly Admin / Principal - NEVER for Teachers) */}
          {!isTeacher && (isAdmin || hasPermission('reports')) && (
            <Link
              to="/reports"
              onClick={handleLinkClick}
              className={getLinkClass('/reports', location.pathname === '/reports' || location.pathname === '/daily-reports')}
            >
              <FileSpreadsheet className={`w-4 h-4 shrink-0 ${location.pathname === '/reports' || location.pathname === '/daily-reports' ? 'text-[var(--accent)]' : 'text-[#475569]'}`} />
              <span>{t('reports') || 'Reports'}</span>
            </Link>
          )}

          {/* AI Assist Link (Strictly Admin / Principal - NEVER for Teachers) */}
          {!isTeacher && (isAdmin || hasPermission('ai_assist')) && (
            <Link
              to="/ai-assist"
              onClick={handleLinkClick}
              className={getLinkClass('/ai-assist')}
            >
              <Sparkles className={`w-4 h-4 shrink-0 ${location.pathname === '/ai-assist' ? 'text-[var(--accent)]' : 'text-[#475569]'}`} />
              <span>{t('ai_assist') || 'AI Assist'}</span>
            </Link>
          )}

          {/* Teacher Quick Attendance Link */}
          {isTeacher && (
            <Link
              to="/teacher/daily-work"
              onClick={handleLinkClick}
              className={getLinkClass('/teacher/daily-work')}
            >
              <BookOpenCheck className={`w-4 h-4 shrink-0 ${location.pathname === '/teacher/daily-work' ? 'text-[var(--accent)]' : 'text-[#475569]'}`} />
              <span>{t('daily_work_done') || 'Daily Work Done'}</span>
            </Link>
          )}

          {isTeacher && (
            <Link
              to="/teacher-section?tab=attendance"
              onClick={handleLinkClick}
              className={getTeacherSubLinkClass('attendance')}
            >
              <UserCheck className={`w-4 h-4 shrink-0 ${location.pathname === '/teacher-section' && tab === 'attendance' ? 'text-[var(--accent)]' : 'text-[#475569]'}`} />
              <span>{t('my_attendance') || 'Mark Attendance'}</span>
            </Link>
          )}
        </div>

        {/* ── TEACHER ONLY SECTION (VISIBLE ONLY WHEN LOGGED IN AS TEACHER) ── */}
        {isTeacher && (
          <div className="space-y-1 pt-2 border-t border-[#E4E2DA]">
            <span className="text-[11px] font-black text-[#92400E] uppercase tracking-wider block px-3 mb-2">
              TEACHER SYSTEM
            </span>
            
            <button
              type="button"
              onClick={() => { setIsTeacherOpen(prev => !prev); if (!location.pathname.startsWith('/teacher-section') && location.pathname !== '/qelvora-ai' && location.pathname !== '/summary') { navigate('/teacher-section'); } }}
              className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all duration-150 cursor-pointer ${
                isTeacherSectionActive 
                  ? 'text-[#0F172A] bg-[#F1EFEA] font-bold border border-[#E4E2DA]' 
                  : 'text-[#334155] border border-transparent hover:border-[#E4E2DA] hover:bg-[#F3F1EA] hover:text-[#0F172A]'
              }`}
            >
              <div className="flex items-center gap-3">
                <GraduationCap className="w-4 h-4 text-current shrink-0" />
                <span>{t('teacher_portal') || 'Teacher Portal'}</span>
              </div>
              <ChevronDown className={`w-4 h-4 text-[#CBD5E1] transition-transform duration-200 ${isTeacherOpen ? 'rotate-180' : ''}`} />
            </button>

            {isTeacherOpen && (
              <div className="pl-3 space-y-1 mt-1 border-l-2 border-[#E4E2DA] ml-5 animate-fadeIn">
                <Link
                  to="/teacher/daily-work"
                  onClick={handleLinkClick}
                  className={getTeacherSubLinkClass(null, '/teacher/daily-work')}
                >
                  <BookOpenCheck className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
                  <span className="font-bold text-current">{t('daily_work_done') || 'Daily Work Done'}</span>
                </Link>

                <Link
                  to="/qelvora-ai"
                  onClick={handleLinkClick}
                  className={getTeacherSubLinkClass(null, '/qelvora-ai')}
                >
                  <FileText className="w-3.5 h-3.5 text-current shrink-0" />
                  <span className="font-bold text-current">{t('question_paper') || 'Paper Generator (AI)'}</span>
                </Link>

                <Link
                  to="/summary"
                  onClick={handleLinkClick}
                  className={getTeacherSubLinkClass(null, '/summary')}
                >
                  <BookMarked className="w-3.5 h-3.5 shrink-0" />
                  <span>{t('summary') || 'Topic & Lessons'}</span>
                </Link>

                <Link
                  to="/teacher-section?tab=profile"
                  onClick={handleLinkClick}
                  className={getTeacherSubLinkClass('profile')}
                >
                  <UsersRound className="w-3.5 h-3.5 shrink-0" />
                  <span>{t('my_profile') || 'Teacher Profile'}</span>
                </Link>

                <Link
                  to="/teacher-section?tab=timetable"
                  onClick={handleLinkClick}
                  className={getTeacherSubLinkClass('timetable')}
                >
                  <CalendarDays className="w-3.5 h-3.5 shrink-0" />
                  <span>{t('my_timetable') || 'Teacher Timetable'}</span>
                </Link>

                <Link
                  to="/teacher-section?tab=students"
                  onClick={handleLinkClick}
                  className={getTeacherSubLinkClass('students')}
                >
                  <GraduationCap className="w-3.5 h-3.5 shrink-0" />
                  <span>{t('student_details') || 'Student Roster'}</span>
                </Link>

                <Link
                  to="/teacher-section?tab=marks"
                  onClick={handleLinkClick}
                  className={getTeacherSubLinkClass('marks')}
                >
                  <Award className="w-3.5 h-3.5 shrink-0 text-amber-500" />
                  <span>Marks Entry</span>
                </Link>

                <Link
                  to="/teacher-section?tab=homework"
                  onClick={handleLinkClick}
                  className={getTeacherSubLinkClass('homework')}
                >
                  <BookOpen className="w-3.5 h-3.5 shrink-0 text-blue-500" />
                  <span>Homework & Tasks</span>
                </Link>

                <Link
                  to="/teacher-section?tab=notices"
                  onClick={handleLinkClick}
                  className={getTeacherSubLinkClass('notices')}
                >
                  <Bell className="w-3.5 h-3.5 shrink-0 text-indigo-500" />
                  <span>{t('notices_circulars') || 'Notices & Circulars'}</span>
                </Link>

                <Link
                  to="/teacher-section?tab=attendance"
                  onClick={handleLinkClick}
                  className={getTeacherSubLinkClass('attendance')}
                >
                  <UserCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>{t('my_attendance') || 'Mark Attendance'}</span>
                </Link>

                <Link
                  to="/teacher-section?tab=leaves"
                  onClick={handleLinkClick}
                  className={getTeacherSubLinkClass('leaves')}
                >
                  <Calendar className="w-3.5 h-3.5 shrink-0" />
                  <span>{t('apply_leave') || 'Apply Leave'}</span>
                </Link>

                <Link
                  to="/teacher-section?tab=feedback"
                  onClick={handleLinkClick}
                  className={getTeacherSubLinkClass('feedback')}
                >
                  <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                  <span>{t('parent_reviews') || 'Parent Reviews'}</span>
                </Link>

                <Link
                  to="/examination"
                  onClick={handleLinkClick}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold transition-all duration-150 ${
                    location.pathname.startsWith('/examination')
                      ? 'text-[#244B78] bg-[#DBEAFE] font-bold shadow-xs'
                      : 'text-[#334155] border border-transparent hover:border-[#E4E2DA] hover:bg-[#F3F1EA] hover:text-[#0F172A]'
                  }`}
                >
                  <Award className="w-3.5 h-3.5 text-current shrink-0" />
                  <span>Examination System</span>
                </Link>

                <Link
                  to="/online-exam"
                  onClick={handleLinkClick}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold transition-all duration-150 ${
                    location.pathname.startsWith('/online-exam')
                      ? 'text-[#244B78] bg-[#DBEAFE] font-bold shadow-xs'
                      : 'text-[#334155] border border-transparent hover:border-[#E4E2DA] hover:bg-[#F3F1EA] hover:text-[#0F172A]'
                  }`}
                >
                  <MonitorPlay className="w-3.5 h-3.5 text-current shrink-0" />
                  <span>Online Exam</span>
                </Link>
              </div>
            )}
          </div>
        )}

        {/* ── ADMIN & PRIVILEGED ROLES SECTION (NEVER VISIBLE FOR TEACHERS) ── */}
        {!isTeacher && hasAnyAdminPermission && (
          <div className="space-y-1 pt-2 border-t border-[#E4E2DA]">
            <span className="text-[11px] font-black text-[#92400E] uppercase tracking-wider block px-3 mb-2">
              ADMIN SYSTEM
            </span>
            
            {hasPermission('admin_panel') && (
            <>
            <button
              type="button"
              onClick={() => setIsAdminOpen(!isAdminOpen)}
              className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all duration-150 cursor-pointer ${
                isAdminSectionActive 
                  ? 'text-[#0F172A] bg-[#F1EFEA] font-bold border border-[#E4E2DA]' 
                  : 'text-[#334155] border border-transparent hover:border-[#E4E2DA] hover:bg-[#F3F1EA] hover:text-[#0F172A]'
              }`}
            >
              <div className="flex items-center gap-3">
                <Settings className="w-4 h-4 text-current shrink-0" />
                <span>{t('admin') || 'Admin Panel'}</span>
              </div>
              <ChevronDown className={`w-4 h-4 text-[#CBD5E1] transition-transform duration-200 ${isAdminOpen ? 'rotate-180' : ''}`} />
            </button>

            {/* Submenu List */}
            {isAdminOpen && (
              <div className="pl-3 space-y-1 mt-1 border-l-2 border-[#E4E2DA] ml-5 animate-fadeIn">
                <Link
                  to="/admin?tab=settings"
                  onClick={handleLinkClick}
                  className={getSubLinkClass('settings', true)}
                >
                  <Settings className="w-3.5 h-3.5 shrink-0" />
                  <span>Master Settings</span>
                </Link>

                <Link
                  to="/admin?tab=employees"
                  onClick={handleLinkClick}
                  className={getSubLinkClass('employees')}
                >
                  <UsersRound className="w-3.5 h-3.5 shrink-0" />
                  <span>Employee Management</span>
                </Link>

                <Link
                  to="/admin?tab=subjects"
                  onClick={handleLinkClick}
                  className={getSubLinkClass('subjects')}
                >
                  <BookOpen className="w-3.5 h-3.5 shrink-0" />
                  <span>{t('subject_management') || 'Subject Management'}</span>
                </Link>

                <Link
                  to="/admin?tab=classes"
                  onClick={handleLinkClick}
                  className={getSubLinkClass('classes')}
                >
                  <School className="w-3.5 h-3.5 shrink-0" />
                  <span>{t('class_management') || 'Class Management'}</span>
                </Link>

                <Link
                  to="/admin?tab=mappings"
                  onClick={handleLinkClick}
                  className={getSubLinkClass('mappings')}
                >
                  <Link2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Teacher Class Mappings</span>
                </Link>

                <Link
                  to="/admin?tab=timetable"
                  onClick={handleLinkClick}
                  className={getSubLinkClass('timetable')}
                >
                  <CalendarDays className="w-3.5 h-3.5 shrink-0" />
                  <span>Timetable Management</span>
                </Link>

                <Link
                  to="/admin?tab=recordings"
                  onClick={handleLinkClick}
                  className={getSubLinkClass('recordings')}
                >
                  <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>Parent Feedback</span>
                </Link>

                <Link
                  to="/admin?tab=sessions"
                  onClick={handleLinkClick}
                  className={getSubLinkClass('sessions')}
                >
                  <History className="w-3.5 h-3.5 shrink-0" />
                  <span>{t('class_sessions_logs') || 'Class Sessions Logs'}</span>
                </Link>

                <Link
                  to="/admin/teachers-work-done"
                  onClick={handleLinkClick}
                  className={getSubLinkClass('teachers_work_done')}
                >
                  <BookOpenCheck className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
                  <span>Teachers Work Done</span>
                </Link>
              </div>
            )}

            </>
            )}

            {hasPermission('admin_panel') && (
            <>
            {/* Dedicated Access Privilege Menu below Admin Panel */}
            <Link
              to="/access-privilege"
              onClick={handleLinkClick}
              className={getLinkClass('/access-privilege', location.pathname === '/access-privilege' || (location.pathname === '/admin' && tab === 'roles'))}
            >
              <ShieldCheck className={`w-4 h-4 shrink-0 ${location.pathname === '/access-privilege' || (location.pathname === '/admin' && tab === 'roles') ? 'text-[var(--accent)]' : 'text-[#475569]'}`} />
              <span>Access Privilege</span>
            </Link>

            {/* Teachers Work Done Menu */}
            <Link
              to="/admin/teachers-work-done"
              onClick={handleLinkClick}
              className={getLinkClass('/admin/teachers-work-done', location.pathname === '/admin/teachers-work-done' || location.pathname === '/teachers-work-done')}
            >
              <BookOpenCheck className={`w-4 h-4 shrink-0 ${location.pathname === '/admin/teachers-work-done' || location.pathname === '/teachers-work-done' ? 'text-[var(--accent)]' : 'text-[#475569]'}`} />
              <span>Teachers Work Done</span>
            </Link>

            {/* Dedicated Academic Management Menu */}
            <Link
              to="/academic-management"
              onClick={handleLinkClick}
              className={getLinkClass('/academic-management', location.pathname.startsWith('/academic-management'))}
            >
              <School className={`w-4 h-4 shrink-0 ${location.pathname.startsWith('/academic-management') ? 'text-[var(--accent)]' : 'text-[#475569]'}`} />
              <span>Academic Management</span>
            </Link>

            </>
            )}

            {/* Parents Management & Notice Broadcast Menu */}
            {(isAdmin || hasPermission('parents_management')) && (
            <Link
              to="/parents-management"
              onClick={handleLinkClick}
              className={getLinkClass('/parents-management', location.pathname.startsWith('/parents-management') || location.pathname.startsWith('/parent-notices'))}
            >
              <BellRing className={`w-4 h-4 shrink-0 ${location.pathname.startsWith('/parents-management') || location.pathname.startsWith('/parent-notices') ? 'text-[var(--accent)]' : 'text-[#475569]'}`} />
              <span>Parents Management</span>
            </Link>
            )}

            {/* Student Attendance Management Module Dropdown */}
            {hasPermission('student_attendance') && (
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => {
                  setIsStudentAttendanceOpen(!isStudentAttendanceOpen);
                  if (!location.pathname.startsWith('/student-attendance')) {
                    navigate('/student-attendance?tab=dashboard');
                    handleLinkClick();
                  }
                }}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all duration-150 cursor-pointer ${
                  location.pathname.startsWith('/student-attendance')
                    ? 'text-[#0F172A] bg-[#F1EFEA] font-bold border border-[#E4E2DA]'
                    : 'text-[#334155] border border-transparent hover:border-[#E4E2DA] hover:bg-[#F3F1EA] hover:text-[#0F172A]'
                }`}
              >
                <div className="flex items-center gap-3">
                  <CalendarCheck className={`w-4 h-4 shrink-0 ${location.pathname.startsWith('/student-attendance') ? 'text-[var(--accent)]' : 'text-[#475569]'}`} />
                  <span>Student Attendance</span>
                </div>
                <ChevronDown className={`w-4 h-4 text-[#CBD5E1] transition-transform duration-200 ${isStudentAttendanceOpen ? 'rotate-180' : ''}`} />
              </button>

              {/* Student Attendance Submenu List */}
              {isStudentAttendanceOpen && (
                <div className="pl-3 space-y-1 mt-1 border-l-2 border-[#E4E2DA] ml-5 animate-fadeIn">
                  <Link to="/student-attendance?tab=dashboard" onClick={handleLinkClick} className={getStudentAttendanceSubLinkClass('dashboard', true)}>
                    <LayoutDashboard className="w-3.5 h-3.5 shrink-0" />
                    <span>Overview & Dashboard</span>
                  </Link>
                  <Link to="/student-attendance?tab=manual" onClick={handleLinkClick} className={getStudentAttendanceSubLinkClass('manual')}>
                    <ClipboardCheck className="w-3.5 h-3.5 shrink-0" />
                    <span>Manual Attendance</span>
                  </Link>
                  <Link to="/student-attendance?tab=scan" onClick={handleLinkClick} className={getStudentAttendanceSubLinkClass('scan')}>
                    <QrCode className="w-3.5 h-3.5 shrink-0" />
                    <span>Barcode / QR Scan</span>
                  </Link>
                  <Link to="/student-attendance?tab=face" onClick={handleLinkClick} className={getStudentAttendanceSubLinkClass('face')}>
                    <ScanFace className="w-3.5 h-3.5 shrink-0" />
                    <span>Face Recognition</span>
                  </Link>
                  <Link to="/student-attendance?tab=biometrics" onClick={handleLinkClick} className={getStudentAttendanceSubLinkClass('biometrics')}>
                    <BadgeCheck className="w-3.5 h-3.5 shrink-0" />
                    <span>Face Consent & Enrollment</span>
                  </Link>
                  <Link to="/student-attendance?tab=id-cards" onClick={handleLinkClick} className={getStudentAttendanceSubLinkClass('id-cards')}>
                    <UsersRound className="w-3.5 h-3.5 shrink-0" />
                    <span>Student ID Cards</span>
                  </Link>
                  <Link to="/student-attendance?tab=reports" onClick={handleLinkClick} className={getStudentAttendanceSubLinkClass('reports')}>
                    <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
                    <span>Registers & Reports</span>
                  </Link>
                  <Link to="/student-attendance?tab=notifications" onClick={handleLinkClick} className={getStudentAttendanceSubLinkClass('notifications')}>
                    <BellRing className="w-3.5 h-3.5 shrink-0" />
                    <span>Parent Alerts & SMS</span>
                  </Link>
                  <Link to="/student-attendance?tab=settings" onClick={handleLinkClick} className={getStudentAttendanceSubLinkClass('settings')}>
                    <Settings className="w-3.5 h-3.5 shrink-0" />
                    <span>Rules & Settings</span>
                  </Link>
                </div>
              )}
            </div>

            )}

            {/* Fees Management Module Dropdown */}
            {hasPermission('fees_management') && (
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => {
                  setIsFeesOpen(!isFeesOpen);
                  if (location.pathname !== '/fees') {
                    navigate('/fees?tab=overview');
                    handleLinkClick();
                  }
                }}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all duration-150 cursor-pointer ${
                  location.pathname === '/fees'
                    ? 'text-[#0F172A] bg-[#F1EFEA] font-bold border border-[#E4E2DA]'
                    : 'text-[#334155] border border-transparent hover:border-[#E4E2DA] hover:bg-[#F3F1EA] hover:text-[#0F172A]'
                }`}
              >
                <div className="flex items-center gap-3">
                  <CreditCard className={`w-4 h-4 shrink-0 ${location.pathname === '/fees' ? 'text-[var(--accent)]' : 'text-[#475569]'}`} />
                  <span>Fees Management</span>
                </div>
                <ChevronDown className={`w-4 h-4 text-[#CBD5E1] transition-transform duration-200 ${isFeesOpen ? 'rotate-180' : ''}`} />
              </button>

              {/* Fees Submenu List */}
              {isFeesOpen && (
                <div className="pl-3 space-y-1 mt-1 border-l-2 border-[#E4E2DA] ml-5 animate-fadeIn">
                  <Link to="/fees?tab=overview" onClick={handleLinkClick} className={getFeesSubLinkClass('overview', true)}>
                    <LayoutDashboard className="w-3.5 h-3.5 shrink-0" />
                    <span>Overview</span>
                  </Link>
                  <Link to="/fees?tab=heads" onClick={handleLinkClick} className={getFeesSubLinkClass('heads')}>
                    <Layers className="w-3.5 h-3.5 shrink-0" />
                    <span>Fee Heads</span>
                  </Link>
                  <Link to="/fees?tab=quotas" onClick={handleLinkClick} className={getFeesSubLinkClass('quotas')}>
                    <BadgePercent className="w-3.5 h-3.5 shrink-0" />
                    <span>Quota Master</span>
                  </Link>
                  <Link to="/fees?tab=structure" onClick={handleLinkClick} className={getFeesSubLinkClass('structure')}>
                    <FileText className="w-3.5 h-3.5 shrink-0" />
                    <span>Fee Structure</span>
                  </Link>
                  <Link to="/fees?tab=assign-quota" onClick={handleLinkClick} className={getFeesSubLinkClass('assign-quota')}>
                    <UsersRound className="w-3.5 h-3.5 shrink-0" />
                    <span>Assign Quota</span>
                  </Link>
                  <Link to="/fees?tab=adjustments" onClick={handleLinkClick} className={getFeesSubLinkClass('adjustments')}>
                    <Sliders className="w-3.5 h-3.5 shrink-0" />
                    <span>Student Fee Adjustment</span>
                  </Link>
                  <Link to="/fees?tab=collection" onClick={handleLinkClick} className={getFeesSubLinkClass('collection')}>
                    <IndianRupee className="w-3.5 h-3.5 shrink-0" />
                    <span>Collection</span>
                  </Link>
                  <Link to="/fees?tab=receipts" onClick={handleLinkClick} className={getFeesSubLinkClass('receipts')}>
                    <Receipt className="w-3.5 h-3.5 shrink-0" />
                    <span>Receipts</span>
                  </Link>
                  <Link to="/fees?tab=previous-balance" onClick={handleLinkClick} className={getFeesSubLinkClass('previous-balance')}>
                    <Wallet className="w-3.5 h-3.5 shrink-0" />
                    <span>Previous Year Balance</span>
                  </Link>
                  <Link to="/fees?tab=reports" onClick={handleLinkClick} className={getFeesSubLinkClass('reports')}>
                    <ClipboardCheck className="w-3.5 h-3.5 shrink-0" />
                    <span>Reports</span>
                  </Link>
                  <Link to="/fees?tab=settings" onClick={handleLinkClick} className={getFeesSubLinkClass('settings')}>
                    <Settings className="w-3.5 h-3.5 shrink-0" />
                    <span>Fee Settings</span>
                  </Link>
                </div>
              )}
            </div>

            )}

            {/* Expense Management Module Dropdown */}
            {hasPermission('expense_management') && (
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => {
                  setIsExpenseOpen(!isExpenseOpen);
                  if (location.pathname !== '/expenses' && location.pathname !== '/expense-management') {
                    navigate('/expenses?tab=dashboard');
                    handleLinkClick();
                  }
                }}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all duration-150 cursor-pointer ${
                  location.pathname === '/expenses' || location.pathname === '/expense-management'
                    ? 'text-[#0F172A] bg-[#F1EFEA] font-bold border border-[#E4E2DA]'
                    : 'text-[#334155] border border-transparent hover:border-[#E4E2DA] hover:bg-[#F3F1EA] hover:text-[#0F172A]'
                }`}
              >
                <div className="flex items-center gap-3">
                  <Receipt className={`w-4 h-4 shrink-0 ${location.pathname === '/expenses' ? 'text-[var(--accent)]' : 'text-[#475569]'}`} />
                  <span>Expense Management</span>
                </div>
                <ChevronDown className={`w-4 h-4 text-[#CBD5E1] transition-transform duration-200 ${isExpenseOpen ? 'rotate-180' : ''}`} />
              </button>

              {/* Expense Submenu List */}
              {isExpenseOpen && (
                <div className="pl-3 space-y-1 mt-1 border-l-2 border-[#E4E2DA] ml-5 animate-fadeIn">
                  <Link to="/expenses?tab=dashboard" onClick={handleLinkClick} className={getExpenseSubLinkClass('dashboard', true)}>
                    <LayoutDashboard className="w-3.5 h-3.5 shrink-0" />
                    <span>Expense Dashboard</span>
                  </Link>
                  <Link to="/expenses?tab=add" onClick={handleLinkClick} className={getExpenseSubLinkClass('add')}>
                    <Plus className="w-3.5 h-3.5 shrink-0" />
                    <span>Add Expense</span>
                  </Link>
                  <Link to="/expenses?tab=all" onClick={handleLinkClick} className={getExpenseSubLinkClass('all')}>
                    <Receipt className="w-3.5 h-3.5 shrink-0" />
                    <span>All Expenses</span>
                  </Link>
                  <Link to="/expenses?tab=reports" onClick={handleLinkClick} className={getExpenseSubLinkClass('reports')}>
                    <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
                    <span>Expense Reports</span>
                  </Link>
                  <Link to="/expenses?tab=categories" onClick={handleLinkClick} className={getExpenseSubLinkClass('categories')}>
                    <Layers className="w-3.5 h-3.5 shrink-0" />
                    <span>Expense Categories</span>
                  </Link>
                </div>
              )}
            </div>

            )}

            {/* Student Promotion Module Dropdown */}
            {hasPermission('student_promotion') && (
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => {
                  setIsPromotionOpen(!isPromotionOpen);
                  if (location.pathname !== '/student-promotion' && location.pathname !== '/promotion' && location.pathname !== '/alumni') {
                    navigate('/student-promotion?tab=promote');
                    handleLinkClick();
                  }
                }}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all duration-150 cursor-pointer ${
                  location.pathname === '/student-promotion' || location.pathname === '/promotion' || location.pathname === '/alumni'
                    ? 'text-[#0F172A] bg-[#F1EFEA] font-bold border border-[#E4E2DA]'
                    : 'text-[#334155] border border-transparent hover:border-[#E4E2DA] hover:bg-[#F3F1EA] hover:text-[#0F172A]'
                }`}
              >
                <div className="flex items-center gap-3">
                  <TrendingUp className={`w-4 h-4 shrink-0 ${location.pathname === '/student-promotion' || location.pathname === '/promotion' || location.pathname === '/alumni' ? 'text-[var(--accent)]' : 'text-[#475569]'}`} />
                  <span>Student Promotion</span>
                </div>
                <ChevronDown className={`w-4 h-4 text-[#CBD5E1] transition-transform duration-200 ${isPromotionOpen ? 'rotate-180' : ''}`} />
              </button>

              {/* Submenu List */}
              {isPromotionOpen && (
                <div className="pl-3 space-y-1 mt-1 border-l-2 border-[#E4E2DA] ml-5 animate-fadeIn">
                  <Link to="/student-promotion?tab=promote" onClick={handleLinkClick} className={getPromotionSubLinkClass('promote', true)}>
                    <TrendingUp className="w-3.5 h-3.5 shrink-0" />
                    <span>Promote Students</span>
                  </Link>
                  <Link to="/student-promotion?tab=alumni" onClick={handleLinkClick} className={getPromotionSubLinkClass('alumni')}>
                    <GraduationCap className="w-3.5 h-3.5 shrink-0" />
                    <span>Graduated / Alumni</span>
                  </Link>
                  <Link to="/student-promotion?tab=history" onClick={handleLinkClick} className={getPromotionSubLinkClass('history')}>
                    <History className="w-3.5 h-3.5 shrink-0" />
                    <span>Promotion History</span>
                  </Link>
                </div>
              )}
            </div>

            )}

            {/* Examination Module Dropdown */}
            {hasPermission('examination') && (
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => {
                  setIsExamOpen(!isExamOpen);
                  if (!location.pathname.startsWith('/examination')) {
                    navigate('/examination');
                    handleLinkClick();
                  }
                }}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all duration-150 cursor-pointer ${
                  location.pathname.startsWith('/examination')
                    ? 'text-[#0F172A] bg-[#F1EFEA] font-bold border border-[#E4E2DA]'
                    : 'text-[#334155] border border-transparent hover:border-[#E4E2DA] hover:bg-[#F3F1EA] hover:text-[#0F172A]'
                }`}
              >
                <div className="flex items-center gap-3">
                  <Award className={`w-4 h-4 shrink-0 ${location.pathname.startsWith('/examination') ? 'text-[var(--accent)]' : 'text-[#475569]'}`} />
                  <span>Examination System</span>
                </div>
                <ChevronDown className={`w-4 h-4 text-[#CBD5E1] transition-transform duration-200 ${isExamOpen ? 'rotate-180' : ''}`} />
              </button>

              {/* Examination Submenu List */}
              {isExamOpen && (
                <div className="pl-3 space-y-1 mt-1 border-l-2 border-[#E4E2DA] ml-5 animate-fadeIn">
                  <Link to="/examination?tab=types" onClick={handleLinkClick} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-[#334155] border border-transparent hover:border-[#E4E2DA] hover:bg-[#F3F1EA] hover:text-[#0F172A]">
                    <span>1. Define Exam Type</span>
                  </Link>
                  <Link to="/examination?tab=names" onClick={handleLinkClick} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-[#334155] border border-transparent hover:border-[#E4E2DA] hover:bg-[#F3F1EA] hover:text-[#0F172A]">
                    <span>2. Exam Names / Schedule</span>
                  </Link>
                  <Link to="/examination?tab=entry" onClick={handleLinkClick} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-[#334155] border border-transparent hover:border-[#E4E2DA] hover:bg-[#F3F1EA] hover:text-[#0F172A]">
                    <span>3. Marks Entry</span>
                  </Link>
                  <Link to="/examination?tab=modify" onClick={handleLinkClick} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-[#334155] border border-transparent hover:border-[#E4E2DA] hover:bg-[#F3F1EA] hover:text-[#0F172A]">
                    <span>4. Modify Marks (Audit)</span>
                  </Link>
                  <Link to="/examination?tab=cards" onClick={handleLinkClick} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-[#334155] border border-transparent hover:border-[#E4E2DA] hover:bg-[#F3F1EA] hover:text-[#0F172A]">
                    <span>5. Marks Card / Report</span>
                  </Link>
                  <Link to="/examination?tab=individual" onClick={handleLinkClick} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-[#334155] border border-transparent hover:border-[#E4E2DA] hover:bg-[#F3F1EA] hover:text-[#0F172A]">
                    <span>6. Individual Marks Details</span>
                  </Link>
                  <Link to="/examination?tab=cce" onClick={handleLinkClick} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-[#334155] border border-transparent hover:border-[#E4E2DA] hover:bg-[#F3F1EA] hover:text-[#0F172A]">
                    <span>7. CCE Skills & Test Types</span>
                  </Link>
                  <Link to="/examination?tab=allocations" onClick={handleLinkClick} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-[#334155] border border-transparent hover:border-[#E4E2DA] hover:bg-[#F3F1EA] hover:text-[#0F172A]">
                    <span>8. Score Sheet Allocation</span>
                  </Link>
                  <Link to="/examination?tab=analytics" onClick={handleLinkClick} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-[#334155] border border-transparent hover:border-[#E4E2DA] hover:bg-[#F3F1EA] hover:text-[#0F172A]">
                    <span>9. Result Analytics & Audit</span>
                  </Link>
                </div>
              )}
            </div>

            )}

            {/* Online Exam Module Dropdown */}
            {hasPermission('online_exam') && (
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => {
                  setIsOnlineExamOpen(!isOnlineExamOpen);
                  if (!location.pathname.startsWith('/online-exam')) {
                    navigate('/online-exam?tab=dashboard');
                    handleLinkClick();
                  }
                }}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all duration-150 cursor-pointer ${
                  location.pathname.startsWith('/online-exam')
                    ? 'text-[#0F172A] bg-[#F1EFEA] font-bold border border-[#E4E2DA]'
                    : 'text-[#334155] border border-transparent hover:border-[#E4E2DA] hover:bg-[#F3F1EA] hover:text-[#0F172A]'
                }`}
              >
                <div className="flex items-center gap-3">
                  <MonitorPlay className={`w-4 h-4 shrink-0 ${location.pathname.startsWith('/online-exam') ? 'text-[var(--accent)]' : 'text-[#475569]'}`} />
                  <span>Online Exam</span>
                </div>
                <ChevronDown className={`w-4 h-4 text-[#CBD5E1] transition-transform duration-200 ${isOnlineExamOpen ? 'rotate-180' : ''}`} />
              </button>

              {/* Online Exam Submenu List */}
              {isOnlineExamOpen && (
                <div className="pl-3 space-y-1 mt-1 border-l-2 border-[#E4E2DA] ml-5 animate-fadeIn">
                  <Link to="/online-exam?tab=dashboard" onClick={handleLinkClick} className={getOnlineExamSubLinkClass('dashboard', true)}>
                    <span>1. Overview & Analytics</span>
                  </Link>
                  <Link to="/online-exam?tab=exams" onClick={handleLinkClick} className={getOnlineExamSubLinkClass('exams')}>
                    <span>2. Exam Management</span>
                  </Link>
                  <Link to="/online-exam?tab=questions" onClick={handleLinkClick} className={getOnlineExamSubLinkClass('questions')}>
                    <span>3. Question Bank</span>
                  </Link>
                  <Link to="/online-exam?tab=results" onClick={handleLinkClick} className={getOnlineExamSubLinkClass('results')}>
                    <span>4. Candidate Results</span>
                  </Link>
                  <Link to="/online-exam?tab=conduct" onClick={handleLinkClick} className={getOnlineExamSubLinkClass('conduct')}>
                    <span>5. Conduct & Preview</span>
                  </Link>
                </div>
              )}
            </div>

            )}

            {/* Safe Pickup Module Dropdown */}
            {hasPermission('safe_pickup') && (
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => {
                  setIsSafePickupOpen(!isSafePickupOpen);
                  if (location.pathname !== '/safe-pickup' && location.pathname !== '/parent') {
                    navigate('/safe-pickup?tab=student-panel');
                    handleLinkClick();
                  }
                }}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all duration-150 cursor-pointer ${
                  location.pathname === '/safe-pickup' || location.pathname === '/parent'
                    ? 'text-[#0F172A] bg-[#F1EFEA] font-bold border border-[#E4E2DA]'
                    : 'text-[#334155] border border-transparent hover:border-[#E4E2DA] hover:bg-[#F3F1EA] hover:text-[#0F172A]'
                }`}
              >
                <div className="flex items-center gap-3">
                  <ShieldCheck className={`w-4 h-4 shrink-0 ${location.pathname === '/safe-pickup' || location.pathname === '/parent' ? 'text-[var(--accent)]' : 'text-[#475569]'}`} />
                  <span>Safe Pickup</span>
                </div>
                <ChevronDown className={`w-4 h-4 text-[#CBD5E1] transition-transform duration-200 ${isSafePickupOpen ? 'rotate-180' : ''}`} />
              </button>

              {/* Submenu List */}
              {isSafePickupOpen && (
                <div className="pl-3 space-y-1 mt-1 border-l-2 border-[#E4E2DA] ml-5 animate-fadeIn">
                  <Link
                    to="/safe-pickup?tab=student-panel"
                    onClick={handleLinkClick}
                    className={getSafePickupSubLinkClass('student-panel')}
                  >
                    <GraduationCap className="w-3.5 h-3.5 text-current shrink-0" />
                    <span>Student Panel</span>
                  </Link>

                  <Link
                    to="/safe-pickup?tab=teacher-panel"
                    onClick={handleLinkClick}
                    className={getSafePickupSubLinkClass('teacher-panel')}
                  >
                    <UserCheck className="w-3.5 h-3.5 text-current shrink-0" />
                    <span>Teacher Panel</span>
                  </Link>
                </div>
              )}
            </div>
            )}
          </div>
        )}

        {/* ── STUDENT & PARENT PORTAL LINKS (NEVER VISIBLE IN ADMIN OR TEACHER PANEL) ── */}
        {!isAdmin && !isTeacher && isParentOrStudent && (
          <div className="space-y-1 pt-2 border-t border-[#E4E2DA]">
            <span className="text-[11px] font-black text-[#92400E] uppercase tracking-wider block px-3 mb-2">
              STUDENT & PARENTS PORTAL
            </span>

            {/* 1. Student Profile & History */}
            <Link
              to="/student/profile"
              onClick={handleLinkClick}
              className={getLinkClass('/student/profile')}
            >
              <GraduationCap className="w-4 h-4 text-current shrink-0" />
              <span>Student Profile & History</span>
            </Link>

            {/* 2. Homework & Learning Map */}
            <Link
              to="/student/homework"
              onClick={handleLinkClick}
              className={getLinkClass('/student/homework')}
            >
              <BookOpen className="w-4 h-4 text-current shrink-0" />
              <span className="flex-1">Homework & Learning Map</span>
              {pendingHomeworkList.length > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-blue-600 text-white text-[10px] font-black">
                  {pendingHomeworkList.length}
                </span>
              )}
            </Link>

            {/* 3. Examination & Progress */}
            <Link
              to="/student/examination"
              onClick={handleLinkClick}
              className={getLinkClass('/student/examination')}
            >
              <Award className="w-4 h-4 text-current shrink-0" />
              <span>Examination & Progress</span>
            </Link>

            {/* 3b. Online Exam */}
            <Link
              to="/student/online-exam"
              onClick={handleLinkClick}
              className={getLinkClass('/student/online-exam')}
            >
              <MonitorPlay className="w-4 h-4 text-current shrink-0" />
              <span className="flex-1">Online Exam</span>
              {activeOnlineExamsList.length > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-indigo-600 text-white text-[10px] font-black">
                  {activeOnlineExamsList.length}
                </span>
              )}
            </Link>

            {/* 4. Fees Due & Receipts */}
            <Link
              to="/student/fees"
              onClick={handleLinkClick}
              className={getLinkClass('/student/fees')}
            >
              <IndianRupee className="w-4 h-4 text-current shrink-0" />
              <span>Fees Due & Receipts</span>
            </Link>

            {/* 5. Safe Pickup & Campus Status */}
            <Link
              to="/student/safe-pickup"
              onClick={handleLinkClick}
              className={getLinkClass('/student/safe-pickup')}
            >
              <ShieldCheck className="w-4 h-4 text-current shrink-0" />
              <span>Safe Pickup & Campus Status</span>
            </Link>

            {/* 6. Parent Notices & PTM Alerts */}
            <Link
              to="/student/notices"
              onClick={handleLinkClick}
              className={getLinkClass('/student/notices', location.pathname === '/student/notices' || location.pathname === '/student-notices')}
            >
              <BellRing className="w-4 h-4 text-current shrink-0" />
              <span className="flex-1">Notices &amp; PTM Alerts</span>
              {unreadNoticesList.length > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-black">
                  {unreadNoticesList.length}
                </span>
              )}
            </Link>
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      {/* ── MOBILE STICKY TOP HEADER (< md) ── */}
      <header className="lg:hidden sticky top-0 z-40 w-full shrink-0 bg-white border-b border-[#E4E2DA] px-4 py-2.5 flex items-center justify-between shadow-subtle">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-white flex items-center justify-center p-1 border border-[#E4E2DA] shadow-xs shrink-0">
            <img 
              src={companyLogo || "/logo.png"} 
              alt="Qelvora School CRM Logo" 
              className="w-full h-full object-contain" 
            />
          </div>
          <div className="flex flex-col min-w-0">
            <span className="text-sm font-black text-[#1F2937] tracking-tight uppercase truncate max-w-[170px]">
              {companyName || 'Qelvora School CRM'}
            </span>
            <span className="text-[9px] font-bold text-[var(--accent)] uppercase tracking-wider">
              {isAdmin ? 'ADMIN PORTAL' : isTeacher ? 'TEACHER PORTAL' : 'STUDENT / PARENT'}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {renderFamilyNotificationBell(true)}
          {user?.role && (
            <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-md bg-[#F3F1EA] text-[var(--accent)] border border-[#E4E2DA]">
              {user.role}
            </span>
          )}
          <button
            type="button"
            onClick={() => setIsMobileOpen(true)}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F3F1EA] hover:bg-[#E4E2DA] active:scale-95 text-[#1F2937] font-bold text-xs transition-all cursor-pointer border border-[#E4E2DA]"
            aria-label="Open Navigation Menu"
          >
            <Menu className="w-4 h-4" />
            <span>Menu</span>
          </button>
        </div>
      </header>

      {/* ── MOBILE SLIDE-OUT DRAWER OVERLAY (< md) ── */}
      {isMobileOpen && (
        <div className="fixed inset-0 z-[60] lg:hidden flex animate-fadeIn">
          {/* Backdrop Blur Overlay */}
          <div 
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs transition-opacity"
            onClick={() => setIsMobileOpen(false)}
            aria-hidden="true"
          />

          {/* Slide-out Navigation Panel */}
          <div className="relative w-[85%] max-w-xs bg-white text-[#1F2937] h-full flex flex-col justify-between z-10 shadow-2xl border-r border-[#E4E2DA] font-sans overflow-hidden">
            {/* Drawer Header */}
            <div className="p-4 border-b border-[#E4E2DA] flex items-center justify-between bg-white shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-white flex items-center justify-center p-1 border border-[#E4E2DA] shadow-xs shrink-0">
                  <img 
                    src={companyLogo || "/logo.png"} 
                    alt="Logo" 
                    className="w-full h-full object-contain" 
                  />
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="text-xs font-black text-[#1F2937] uppercase tracking-tight truncate max-w-[160px]">
                    {companyName || 'Qelvora School CRM'}
                  </span>
                  <span className="text-[9px] font-bold text-[#5B6676] uppercase tracking-wider">
                    {isAdmin ? 'ADMIN NAVIGATION' : isTeacher ? 'TEACHER NAVIGATION' : 'NAVIGATION'}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsMobileOpen(false)}
                className="p-1.5 rounded-lg text-[#5B6676] hover:text-[#1F2937] hover:bg-[#F3F1EA] transition-colors cursor-pointer"
                aria-label="Close Navigation Menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Navigation List */}
            <div className="p-4 space-y-6 flex-1 overflow-y-auto">
              {renderNavList()}
            </div>

            {/* Mobile Footer with User Profile & Logout */}
            <div className="p-4 border-t border-[#E4E2DA] bg-[#F8F7F3] flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] font-bold text-xs flex items-center justify-center shrink-0 border border-[var(--accent)]/30">
                  {user?.name ? user.name.charAt(0).toUpperCase() : 'U'}
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="text-xs font-bold text-[#1F2937] truncate">
                    {user?.name || 'User'}
                  </span>
                  <span className="text-[10px] font-bold text-[#5B6676] uppercase tracking-wider truncate">
                    {user?.role || 'Admin'}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => { setIsMobileOpen(false); handleLogout(); }}
                className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-bold text-[#B42318] bg-[#FBEAE8] hover:bg-[#F9D6D3] active:bg-[#F5C2BC] rounded-lg transition-all border border-[#F5C2BC] cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5 text-[#B42318]" />
                <span>Logout</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── DESKTOP FIXED/STICKY SIDEBAR (>= md) ── */}
      <aside className="w-72 bg-white text-[#1F2937] h-screen sticky top-0 flex-shrink-0 flex flex-col justify-between hidden lg:flex border-r border-[#E4E2DA] shadow-subtle font-sans z-40 max-h-screen overflow-visible">
        <div className="flex-1 flex flex-col min-h-0">
          {/* Desktop Brand Header */}
          <div className="p-4 border-b border-[#E4E2DA] flex items-center justify-between gap-2 bg-white">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="w-11 h-11 rounded-xl bg-white flex items-center justify-center p-1 border border-[#E4E2DA] shadow-xs shrink-0">
                <img 
                  src={companyLogo || "/logo.png"} 
                  alt="Qelvora School CRM Logo" 
                  className="w-full h-full object-contain" 
                />
              </div>
              {renderSidebarBrandTitle(companyName, logoSubtext)}
            </div>
            {renderFamilyNotificationBell(false)}
          </div>

          {/* Desktop Navigation List */}
          <div className="p-4 space-y-6 flex-1 overflow-y-auto">
            {renderNavList()}
          </div>
        </div>

        {/* Desktop User Footer */}
        <div className="p-4 border-t border-[#E4E2DA] bg-[#F8F7F3] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] font-bold text-xs flex items-center justify-center shrink-0 shadow-xs border border-[var(--accent)]/30">
              {user?.name ? user.name.charAt(0).toUpperCase() : 'U'}
            </div>
            <div className="flex flex-col min-w-0">
              <span className="text-xs font-bold text-[#1F2937] truncate">{user?.name || 'User'}</span>
              <span className="text-[10px] font-bold text-[var(--accent)] uppercase tracking-wider truncate">
                {user?.role || 'Admin'}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#B42318] bg-[#FBEAE8] hover:bg-[#F9D6D3] active:bg-[#F5C2BC] rounded-lg transition-all border border-[#F5C2BC] cursor-pointer"
            title="Sign Out / Logout"
          >
            <LogOut className="w-3.5 h-3.5 text-[#B42318]" />
            <span>Logout</span>
          </button>
        </div>
      </aside>

      {/* ── MOBILE STICKY BOTTOM NAVIGATION BAR (< md) ── */}
      <nav className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#E4E2DA] py-1 px-1 flex items-center justify-around shadow-[0_-4px_16px_rgba(0,0,0,0.06)] lg:hidden pb-[max(0.25rem,env(safe-area-inset-bottom))]">
        <Link
          to="/dashboard"
          onClick={() => setIsMobileOpen(false)}
          className={`flex flex-col items-center gap-0.5 py-1 px-2 rounded-lg text-[10px] font-bold transition-all ${
            isDashboardActive ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-bold' : 'text-[#5B6676] hover:text-[#1F2937] hover:bg-[#F3F1EA]'
          }`}
        >
          <LayoutDashboard className={`w-4 h-4 ${isDashboardActive ? 'text-[var(--accent)]' : 'text-current'}`} />
          <span>Dashboard</span>
        </Link>

        {/* Admin Specific Bottom Links */}
        {isAdmin && (
          <>
            <Link
              to="/admin"
              onClick={() => setIsMobileOpen(false)}
              className={`flex flex-col items-center gap-0.5 py-1 px-2 rounded-lg text-[10px] font-bold transition-all ${
                isAdminSectionActive ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-bold' : 'text-[#5B6676] hover:text-[#1F2937] hover:bg-[#F3F1EA]'
              }`}
            >
              <Settings className={`w-4 h-4 ${isAdminSectionActive ? 'text-[var(--accent)]' : 'text-current'}`} />
              <span>Admin</span>
            </Link>

            <Link
              to="/fees"
              onClick={() => setIsMobileOpen(false)}
              className={`flex flex-col items-center gap-0.5 py-1 px-2 rounded-lg text-[10px] font-bold transition-all ${
                location.pathname === '/fees' ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-bold' : 'text-[#5B6676] hover:text-[#1F2937] hover:bg-[#F3F1EA]'
              }`}
            >
              <CreditCard className={`w-4 h-4 ${location.pathname === '/fees' ? 'text-[var(--accent)]' : 'text-current'}`} />
              <span>Fees</span>
            </Link>

            <Link
              to="/student-promotion"
              onClick={() => setIsMobileOpen(false)}
              className={`flex flex-col items-center gap-0.5 py-1 px-2 rounded-lg text-[10px] font-bold transition-all ${
                location.pathname === '/student-promotion' ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-bold' : 'text-[#5B6676] hover:text-[#1F2937] hover:bg-[#F3F1EA]'
              }`}
            >
              <TrendingUp className={`w-4 h-4 ${location.pathname === '/student-promotion' ? 'text-[var(--accent)]' : 'text-current'}`} />
              <span>Promotion</span>
            </Link>
          </>
        )}

        {/* Teacher Specific Bottom Links */}
        {isTeacher && (
          <>
            <Link
              to="/teacher-section"
              onClick={() => setIsMobileOpen(false)}
              className={`flex flex-col items-center gap-0.5 py-1 px-2 rounded-lg text-[10px] font-bold transition-all ${
                location.pathname === '/teacher-section' ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-bold' : 'text-[#5B6676] hover:text-[#1F2937] hover:bg-[#F3F1EA]'
              }`}
            >
              <GraduationCap className={`w-4 h-4 ${location.pathname === '/teacher-section' ? 'text-[var(--accent)]' : 'text-current'}`} />
              <span>Teacher</span>
            </Link>

            <Link
              to="/qelvora-ai"
              onClick={() => setIsMobileOpen(false)}
              className={`flex flex-col items-center gap-0.5 py-1 px-2 rounded-lg text-[10px] font-bold transition-all ${
                location.pathname === '/qelvora-ai' ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-bold' : 'text-[#5B6676] hover:text-[#1F2937] hover:bg-[#F3F1EA]'
              }`}
            >
              <FileText className={`w-4 h-4 ${location.pathname === '/qelvora-ai' ? 'text-[var(--accent)]' : 'text-current'}`} />
              <span>Paper AI</span>
            </Link>

            <Link
              to="/teacher-section?tab=attendance"
              onClick={() => setIsMobileOpen(false)}
              className={`flex flex-col items-center gap-0.5 py-1 px-2 rounded-lg text-[10px] font-bold transition-all ${
                location.pathname === '/teacher-section' && tab === 'attendance' ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-bold' : 'text-[#5B6676] hover:text-[#1F2937] hover:bg-[#F3F1EA]'
              }`}
            >
              <UserCheck className={`w-4 h-4 ${location.pathname === '/teacher-section' && tab === 'attendance' ? 'text-[var(--accent)]' : 'text-current'}`} />
              <span>Attendance</span>
            </Link>
          </>
        )}

        {/* Parent / Student Specific Bottom Links (Clean 4-Item Tab bar + All Pages) */}
        {!isAdmin && !isTeacher && isParentOrStudent && (
          <>
            <Link
              to="/student/fees"
              onClick={() => setIsMobileOpen(false)}
              className={`flex flex-col items-center gap-0.5 py-1 px-2 rounded-lg text-[10px] font-bold transition-all ${
                location.pathname === '/student/fees' ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-bold' : 'text-[#5B6676] hover:text-[#1F2937] hover:bg-[#F3F1EA]'
              }`}
            >
              <IndianRupee className={`w-4 h-4 ${location.pathname === '/student/fees' ? 'text-[var(--accent)]' : 'text-current'}`} />
              <span>Fees</span>
            </Link>

            <Link
              to="/student/homework"
              onClick={() => setIsMobileOpen(false)}
              className={`relative flex flex-col items-center gap-0.5 py-1 px-2 rounded-lg text-[10px] font-bold transition-all ${
                location.pathname === '/student/homework' ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-bold' : 'text-[#5B6676] hover:text-[#1F2937] hover:bg-[#F3F1EA]'
              }`}
            >
              <BookOpen className={`w-4 h-4 ${location.pathname === '/student/homework' ? 'text-[var(--accent)]' : 'text-current'}`} />
              <span>Homework</span>
              {pendingHomeworkList.length > 0 && (
                <span className="absolute top-0.5 right-1 w-2 h-2 rounded-full bg-blue-600" />
              )}
            </Link>

            <Link
              to="/student/examination"
              onClick={() => setIsMobileOpen(false)}
              className={`flex flex-col items-center gap-0.5 py-1 px-2 rounded-lg text-[10px] font-bold transition-all ${
                location.pathname === '/student/examination' ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-bold' : 'text-[#5B6676] hover:text-[#1F2937] hover:bg-[#F3F1EA]'
              }`}
            >
              <Award className={`w-4 h-4 ${location.pathname === '/student/examination' ? 'text-[var(--accent)]' : 'text-current'}`} />
              <span>Exams</span>
            </Link>
          </>
        )}

        {/* All Pages Button */}
        <button
          type="button"
          onClick={() => setIsMobileOpen(true)}
          className="flex flex-col items-center gap-0.5 py-1 px-2 rounded-lg text-[10px] font-bold text-[#5B6676] hover:text-[#1F2937] cursor-pointer"
        >
          <Menu className="w-4 h-4 text-current" />
          <span>All Pages</span>
        </button>
      </nav>
    </>
  );
};

export default Sidebar;
