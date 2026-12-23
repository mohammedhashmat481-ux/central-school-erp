import React, { Suspense, lazy, useEffect } from 'react';
import { getCompanySettings } from './services/authService';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';

import { AuthProvider, useAuth } from './context/AuthContext';

// ─── Eagerly loaded (tiny, needed on first paint) ──────────────
import LoginPage from './pages/LoginPage';
import ProfileSelectionPage from './pages/ProfileSelectionPage';
const GlobalAiAssistant = lazy(() => import('./components/ai/GlobalAiAssistant')); const AuthenticatedAiAssistant = () => { const { isAuthenticated } = useAuth(); if (!isAuthenticated) return null; return (<Suspense fallback={null}><GlobalAiAssistant /></Suspense>); };
import ErrorBoundary from './components/ui/ErrorBoundary';
import ProtectedRoute from './components/auth/ProtectedRoute';
import { ModalProvider } from './context/ModalContext';

// ─── Route-based lazy loading (loaded only when the route is visited) ──
// Unused HomePage lazy import removed
const RegisterPage         = lazy(() => import('./pages/RegisterPage'));
const DashboardPage        = lazy(() => import('./pages/DashboardPage'));
const AiAssistPage         = lazy(() => import('./pages/AiAssistPage'));
const AdminPage            = lazy(() => import('./pages/AdminPage'));
const TeacherSectionPage   = lazy(() => import('./pages/TeacherSectionPage'));
const StudentPage          = lazy(() => import('./pages/StudentPage'));
const SafePickupPage       = lazy(() => import('./pages/SafePickupPage'));
const AttendancePage       = lazy(() => import('./pages/AttendancePage'));
const DailyReportsPage     = lazy(() => import('./pages/DailyReportsPage'));
const StudentAttendancePage = lazy(() => import('./pages/StudentAttendancePage'));
const FeesManagementPage   = lazy(() => import('./pages/FeesManagementPage'));
const ExpenseManagementPage = lazy(() => import('./pages/ExpenseManagementPage'));
const ExaminationPage      = lazy(() => import('./pages/ExaminationPage'));
const OnlineExamManagementPage = lazy(() => import('./pages/OnlineExamManagementPage'));
const StudentPromotionPage = lazy(() => import('./pages/StudentPromotionPage'));
const AcademicManagementPage = lazy(() => import('./pages/AcademicManagementPage'));
const PreviousYearBalancePage = lazy(() => import('./pages/PreviousYearBalancePage'));
const PaperPage            = lazy(() => import('./pages/PaperPage'));
const SummaryPage          = lazy(() => import('./pages/SummaryPage'));
const LocationPage         = lazy(() => import('./pages/LocationPage'));
const VideosPage           = lazy(() => import('./pages/VideosPage'));
const LogoutKioskPage      = lazy(() => import('./pages/LogoutKioskPage'));
const VidyaAiModule        = lazy(() => import('./modules/VidyaAiModule'));

// ─── Student & Parents Portal Dedicated Pages ──────────────────
const StudentProfilePage    = lazy(() => import('./pages/student/StudentProfilePage'));
const StudentHomeworkPage   = lazy(() => import('./pages/student/StudentHomeworkPage'));
const StudentExaminationPage= lazy(() => import('./pages/student/StudentExaminationPage'));
const StudentOnlineExamPage = lazy(() => import('./pages/student/StudentOnlineExamPage'));
const StudentExamLobbyPage  = lazy(() => import('./pages/student/StudentExamLobbyPage'));
const StudentExamScreen     = lazy(() => import('./pages/student/StudentExamScreen'));
const StudentExamResultPage = lazy(() => import('./pages/student/StudentExamResultPage'));
const StudentFeesPage       = lazy(() => import('./pages/student/StudentFeesPage'));
const StudentSafePickupPage = lazy(() => import('./pages/student/StudentSafePickupPage'));
const AccessPrivilegePage   = lazy(() => import('./pages/AccessPrivilegePage'));
const TeacherDailyWorkPage  = lazy(() => import('./pages/TeacherDailyWorkPage'));
const AdminTeachersWorkDonePage = lazy(() => import('./pages/AdminTeachersWorkDonePage'));
const ParentsManagementPage = lazy(() => import('./pages/ParentsManagementPage'));
const StudentNoticesPage    = lazy(() => import('./pages/student/StudentNoticesPage'));

function ScrollToTopOnNavigate() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

// ─── Shared skeleton shown while any lazy page loads ──────────
function PageLoader() {
  return (
    <div className="flex items-center justify-center min-h-screen bg-slate-50">
      <div className="flex flex-col items-center gap-3">
        <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-[#172B4D] to-indigo-600 animate-pulse" />
        <div className="flex gap-1">
          <span className="w-2 h-2 rounded-full bg-[#29456D] animate-bounce" style={{ animationDelay: '0ms' }} />
          <span className="w-2 h-2 rounded-full bg-[#29456D] animate-bounce" style={{ animationDelay: '150ms' }} />
          <span className="w-2 h-2 rounded-full bg-[#29456D] animate-bounce" style={{ animationDelay: '300ms' }} />
        </div>
      </div>
    </div>
  );
}

function App() {
  // Global school name & browser tab title synchronization
  useEffect(() => {
    const syncSchoolBranding = (customName, customLogo) => {
      let name = customName;
      let logo = customLogo;

      if (!name) {
        try {
          name = localStorage.getItem('school_crm_cached_name') || '';
        } catch (_) {}
      }

      if (!logo) {
        try {
          logo = localStorage.getItem('school_crm_cached_logo') || '';
        } catch (_) {}
      }

      // Dynamic Document Title Auto-Reflection derived dynamically from database
      if (name && typeof name === 'string' && name.trim()) {
        const trimmed = name.trim();
        document.title = (trimmed.toLowerCase().includes('erp') || trimmed.toLowerCase().includes('school'))
          ? trimmed
          : `${trimmed} — School ERP`;
      } else {
        document.title = 'Qelvora School CRM — Secure School Management';
      }

      // Dynamic Browser Tab Favicon
      if (logo && typeof logo === 'string' && logo.trim()) {
        let favicon = document.querySelector("link[rel*='icon']");
        if (!favicon) {
          favicon = document.createElement('link');
          favicon.rel = 'icon';
          document.head.appendChild(favicon);
        }
        favicon.href = logo.trim();
      }
    };

    // 1. Initial synchronous sync from cache on first render
    syncSchoolBranding();

    // 2. Fetch fresh SchoolSettings from backend on app launch
    getCompanySettings()
      .then(res => {
        const data = res?.data;
        if (data) {
          if (data.schoolName) {
            try { localStorage.setItem('school_crm_cached_name', data.schoolName); } catch (_) {}
          }
          if (data.schoolLogo) {
            try { localStorage.setItem('school_crm_cached_logo', data.schoolLogo); } catch (_) {}
          }
          if (data.logoSubtext) {
            try { localStorage.setItem('school_crm_cached_subtext', data.logoSubtext); } catch (_) {}
          }
          syncSchoolBranding(data.schoolName, data.schoolLogo);
        }
      })
      .catch(() => {});

    // 3. Listen to live schoolSettingsUpdated event
    const handleSettingsUpdate = (e) => {
      const detail = e?.detail;
      if (detail && (detail.schoolName || detail.schoolLogo)) {
        syncSchoolBranding(detail.schoolName, detail.schoolLogo);
      } else {
        syncSchoolBranding();
        getCompanySettings().then(res => {
          if (res?.data) {
            syncSchoolBranding(res.data.schoolName, res.data.schoolLogo);
          }
        }).catch(() => {});
      }
    };

    window.addEventListener('schoolSettingsUpdated', handleSettingsUpdate);
    return () => window.removeEventListener('schoolSettingsUpdated', handleSettingsUpdate);
  }, []);
  return (
    <AuthProvider>
      <ModalProvider>
        <Router>
        <ScrollToTopOnNavigate />
        <Toaster position="top-right" />
        <AuthenticatedAiAssistant />
        <ErrorBoundary>
          <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route path="/"                    element={<LoginPage />} />
            <Route path="/login"               element={<LoginPage />} />
            <Route path="/register"            element={<RegisterPage />} />
            <Route path="/profile-selection"   element={<ProtectedRoute><ProfileSelectionPage /></ProtectedRoute>} />
            <Route path="/dashboard"           element={<ProtectedRoute allowedRoles={['admin', 'principal', 'teacher', 'accountant', 'receptionist']} requiredPermission="dashboard"><DashboardPage /></ProtectedRoute>} />
            <Route path="/admin"               element={<ProtectedRoute allowedRoles={['admin', 'principal']} requiredPermission="admin_panel"><AdminPage /></ProtectedRoute>} />
            <Route path="/access-privilege"      element={<ProtectedRoute allowedRoles={['admin', 'principal']} requiredPermission="admin_panel"><AccessPrivilegePage /></ProtectedRoute>} />
            <Route path="/teacher"             element={<ProtectedRoute allowedRoles={['admin', 'principal', 'teacher']}><TeacherSectionPage /></ProtectedRoute>} />
            <Route path="/teacher-section"     element={<ProtectedRoute allowedRoles={['admin', 'principal', 'teacher']}><TeacherSectionPage /></ProtectedRoute>} />
            <Route path="/teacher/daily-work"  element={<ProtectedRoute allowedRoles={['admin', 'principal', 'teacher']}><TeacherDailyWorkPage /></ProtectedRoute>} />
            <Route path="/teacher-daily-work"  element={<ProtectedRoute allowedRoles={['admin', 'principal', 'teacher']}><TeacherDailyWorkPage /></ProtectedRoute>} />
            <Route path="/daily-work-done"     element={<ProtectedRoute allowedRoles={['admin', 'principal', 'teacher']}><TeacherDailyWorkPage /></ProtectedRoute>} />
            <Route path="/admin/teachers-work-done" element={<ProtectedRoute allowedRoles={['admin', 'principal']} requiredPermission="admin_panel"><AdminTeachersWorkDonePage /></ProtectedRoute>} />
            <Route path="/teachers-work-done"  element={<ProtectedRoute allowedRoles={['admin', 'principal']} requiredPermission="admin_panel"><AdminTeachersWorkDonePage /></ProtectedRoute>} />
            <Route path="/parents-management"  element={<ProtectedRoute allowedRoles={['admin', 'principal', 'teacher']} requiredPermission="parents_management"><ParentsManagementPage /></ProtectedRoute>} />
            <Route path="/parent-notices"      element={<ProtectedRoute allowedRoles={['admin', 'principal', 'teacher']} requiredPermission="parents_management"><ParentsManagementPage /></ProtectedRoute>} />
            
            {/* Student & Parents Dedicated Portal Pages */}
            <Route path="/student/profile"     element={<ProtectedRoute allowedRoles={['student', 'parent', 'admin', 'principal']}><StudentProfilePage /></ProtectedRoute>} />
            <Route path="/student-profile"     element={<ProtectedRoute allowedRoles={['student', 'parent', 'admin', 'principal']}><StudentProfilePage /></ProtectedRoute>} />
            <Route path="/student/homework"    element={<ProtectedRoute allowedRoles={['student', 'parent', 'admin', 'principal']}><StudentHomeworkPage /></ProtectedRoute>} />
            <Route path="/student-homework"    element={<ProtectedRoute allowedRoles={['student', 'parent', 'admin', 'principal']}><StudentHomeworkPage /></ProtectedRoute>} />
            <Route path="/student/examination" element={<ProtectedRoute allowedRoles={['student', 'parent', 'admin', 'principal']}><StudentExaminationPage /></ProtectedRoute>} />
            <Route path="/student-examination" element={<ProtectedRoute allowedRoles={['student', 'parent', 'admin', 'principal']}><StudentExaminationPage /></ProtectedRoute>} />
            <Route path="/student/online-exam" element={<ProtectedRoute allowedRoles={['student', 'parent', 'admin', 'principal']}><StudentOnlineExamPage /></ProtectedRoute>} />
            <Route path="/student-online-exam" element={<ProtectedRoute allowedRoles={['student', 'parent', 'admin', 'principal']}><StudentOnlineExamPage /></ProtectedRoute>} />
            <Route path="/online-exam/lobby/:examId" element={<ProtectedRoute allowedRoles={['student', 'parent', 'admin', 'principal', 'teacher']}><StudentExamLobbyPage /></ProtectedRoute>} />
            <Route path="/online-exam/take/:attemptId" element={<ProtectedRoute allowedRoles={['student', 'parent', 'admin', 'principal', 'teacher']}><StudentExamScreen /></ProtectedRoute>} />
            <Route path="/online-exam/result/:attemptId" element={<ProtectedRoute allowedRoles={['student', 'parent', 'admin', 'principal', 'teacher']}><StudentExamResultPage /></ProtectedRoute>} />
            <Route path="/student/fees"        element={<ProtectedRoute allowedRoles={['student', 'parent', 'admin', 'principal', 'accountant']}><StudentFeesPage /></ProtectedRoute>} />
            <Route path="/student-fees"        element={<ProtectedRoute allowedRoles={['student', 'parent', 'admin', 'principal', 'accountant']}><StudentFeesPage /></ProtectedRoute>} />
            <Route path="/student/safe-pickup" element={<ProtectedRoute allowedRoles={['student', 'parent', 'admin', 'principal']}><StudentSafePickupPage /></ProtectedRoute>} />
            <Route path="/student/notices"     element={<ProtectedRoute allowedRoles={['student', 'parent', 'admin', 'principal']}><StudentNoticesPage /></ProtectedRoute>} />
            <Route path="/student-notices"     element={<ProtectedRoute allowedRoles={['student', 'parent', 'admin', 'principal']}><StudentNoticesPage /></ProtectedRoute>} />
            <Route path="/student-safe-pickup" element={<ProtectedRoute allowedRoles={['student', 'parent', 'admin', 'principal']}><StudentSafePickupPage /></ProtectedRoute>} />

            <Route path="/student"             element={<ProtectedRoute allowedRoles={['student', 'parent', 'admin', 'principal']}><StudentProfilePage /></ProtectedRoute>} />
            <Route path="/parent"              element={<ProtectedRoute allowedRoles={['student', 'parent', 'admin', 'principal']}><StudentSafePickupPage /></ProtectedRoute>} />
            <Route path="/safe-pickup"         element={<ProtectedRoute allowedRoles={['admin', 'principal', 'teacher', 'receptionist']} requiredPermission="safe_pickup"><SafePickupPage /></ProtectedRoute>} />
            <Route path="/fees"                element={<ProtectedRoute allowedRoles={['admin', 'principal', 'accountant']} requiredPermission="fees_management"><FeesManagementPage /></ProtectedRoute>} />
            <Route path="/expenses"            element={<ProtectedRoute allowedRoles={['admin', 'principal', 'accountant']} requiredPermission="expense_management"><ExpenseManagementPage /></ProtectedRoute>} />
            <Route path="/expenses/:tab"       element={<ProtectedRoute allowedRoles={['admin', 'principal', 'accountant']} requiredPermission="expense_management"><ExpenseManagementPage /></ProtectedRoute>} />
            <Route path="/expense-management"  element={<Navigate to="/expenses" replace />} />
            <Route path="/examination"         element={<ProtectedRoute allowedRoles={['admin', 'principal', 'teacher']} requiredPermission="examination"><ExaminationPage /></ProtectedRoute>} />
            <Route path="/exams"               element={<ProtectedRoute allowedRoles={['admin', 'principal', 'teacher']} requiredPermission="examination"><ExaminationPage /></ProtectedRoute>} />
            <Route path="/online-exam"         element={<ProtectedRoute allowedRoles={['admin', 'principal', 'teacher']} requiredPermission="online_exam"><OnlineExamManagementPage /></ProtectedRoute>} />
            <Route path="/previous-year-balance" element={<ProtectedRoute allowedRoles={['admin', 'principal', 'accountant']} requiredPermission="fees_management"><PreviousYearBalancePage /></ProtectedRoute>} />
            <Route path="/previous-balance"    element={<ProtectedRoute allowedRoles={['admin', 'principal', 'accountant']} requiredPermission="fees_management"><PreviousYearBalancePage /></ProtectedRoute>} />
            <Route path="/student-promotion"   element={<ProtectedRoute allowedRoles={['admin', 'principal']} requiredPermission="student_promotion"><StudentPromotionPage /></ProtectedRoute>} />
            <Route path="/promotion"           element={<ProtectedRoute allowedRoles={['admin', 'principal']} requiredPermission="student_promotion"><StudentPromotionPage /></ProtectedRoute>} />
            <Route path="/alumni"              element={<ProtectedRoute allowedRoles={['admin', 'principal']} requiredPermission="student_promotion"><StudentPromotionPage /></ProtectedRoute>} />
            <Route path="/academic-management" element={<ProtectedRoute allowedRoles={['admin', 'principal', 'teacher']} requiredPermission="admin_panel"><AcademicManagementPage /></ProtectedRoute>} />
            <Route path="/academics"           element={<ProtectedRoute allowedRoles={['admin', 'principal', 'teacher']} requiredPermission="admin_panel"><AcademicManagementPage /></ProtectedRoute>} />
            <Route path="/attendance"          element={<ProtectedRoute allowedRoles={['admin', 'principal', 'teacher', 'accountant', 'receptionist']} requiredPermission="attendance"><AttendancePage /></ProtectedRoute>} />
            <Route path="/reports"             element={<ProtectedRoute allowedRoles={['admin', 'principal']} requiredPermission="reports"><DailyReportsPage /></ProtectedRoute>} />
            <Route path="/reports/daily"       element={<ProtectedRoute allowedRoles={['admin', 'principal']} requiredPermission="reports"><DailyReportsPage /></ProtectedRoute>} />
            <Route path="/daily-reports"       element={<ProtectedRoute allowedRoles={['admin', 'principal']} requiredPermission="reports"><DailyReportsPage /></ProtectedRoute>} />
            <Route path="/ai-assist"           element={<ProtectedRoute allowedRoles={['admin', 'principal', 'teacher']} requiredPermission="ai_assist"><AiAssistPage /></ProtectedRoute>} />
            <Route path="/student-attendance"  element={<ProtectedRoute allowedRoles={['admin', 'principal', 'teacher']} requiredPermission="student_attendance"><StudentAttendancePage /></ProtectedRoute>} />
            <Route path="/logout-kiosk"        element={<ProtectedRoute allowedRoles={['admin', 'principal', 'teacher', 'accountant', 'receptionist']}><LogoutKioskPage /></ProtectedRoute>} />
            <Route path="/qelvora-ai"          element={<ProtectedRoute allowedRoles={['admin', 'principal', 'teacher']}><PaperPage /></ProtectedRoute>} />
            <Route path="/school-crm-ai"       element={<Navigate to="/qelvora-ai" replace />} />
            <Route path="/summary"             element={<ProtectedRoute><SummaryPage /></ProtectedRoute>} />
            <Route path="/location"            element={<ProtectedRoute allowedRoles={['admin', 'principal', 'teacher', 'accountant', 'receptionist']}><LocationPage /></ProtectedRoute>} />
            <Route path="/videos"              element={<ProtectedRoute><VideosPage /></ProtectedRoute>} />
            <Route path="/vidya/*"             element={<ProtectedRoute allowedRoles={['admin', 'principal', 'teacher']}><VidyaAiModule /></ProtectedRoute>} />
            <Route path="*"                    element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
        </ErrorBoundary>
      </Router>
      </ModalProvider>
    </AuthProvider>
  );
}

export default App;
