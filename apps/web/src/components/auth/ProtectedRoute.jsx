import React, { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ShieldAlert, KeyRound, LogOut, ArrowLeft, CheckCircle2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../../context/AuthContext';
import { changePassword } from '../../services/authService';

const ROLE_ALIASES = {
  admin: new Set(['admin', 'superadmin', 'super_admin', 'super admin', 'administrator']),
  principal: new Set(['principal', 'vice principal', 'vice_principal', 'head', 'director']),
  teacher: new Set(['teacher', 'educator', 'faculty', 'class teacher', 'non-class teacher', 'lecturer', 'instructor']),
  accountant: new Set(['accountant', 'bursar', 'finance', 'cashier', 'accounts']),
  receptionist: new Set(['receptionist', 'frontdesk', 'front desk', 'clerk']),
  student: new Set(['student', 'scholar']),
  parent: new Set(['parent', 'guardian'])
};

function resolveGroup(roleName) {
  const r = String(roleName || '').trim().toLowerCase();
  for (const [group, aliases] of Object.entries(ROLE_ALIASES)) {
    if (aliases.has(r)) return group;
  }
  return r;
}

export function isUserAuthorized(user, allowedRoles = [], requiredPermission = null) {
  if (!user) return false;
  const rawRole = String(user.role || '').trim().toLowerCase();
  const group = resolveGroup(rawRole);
  const perms = Array.isArray(user.permissions)
    ? user.permissions.map((p) => String(p).toLowerCase())
    : [];
  const isAdmin = group === 'admin';
  const hasAdminPriv = (Boolean(user.grantAdminPrivilege) || Boolean(user.isAdmin)) && group !== 'student' && group !== 'parent';

  if (requiredPermission) {
    const permLower = String(requiredPermission).toLowerCase();
    if (isAdmin || hasAdminPriv || perms.includes(permLower)) {
      return true;
    }
    if (!allowedRoles || allowedRoles.length === 0) {
      return false;
    }
  }

  if (!allowedRoles || allowedRoles.length === 0) {
    return true;
  }

  for (const candidateRaw of allowedRoles) {
    const candidate = String(candidateRaw || '').trim().toLowerCase();
    if (!candidate) continue;
    const candidateGroup = resolveGroup(candidate);

    if (rawRole === candidate || group === candidateGroup) {
      return true;
    }
    if (isAdmin || hasAdminPriv) {
      if (['admin', 'principal', 'teacher', 'accountant', 'receptionist'].includes(candidateGroup)) {
        return true;
      }
    }
    if (group === 'principal' && ['principal', 'teacher'].includes(candidateGroup)) {
      return true;
    }
  }

  return false;
}

function MandatoryPasswordChangeGate({ user, onComplete, onLogout }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!currentPassword || !newPassword) {
      toast.error('Please enter your temporary password and a new password.');
      return;
    }
    if (newPassword.length < 6) {
      toast.error('New password must be at least 6 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error('New password and confirmation do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await changePassword(currentPassword, newPassword);
      if (res?.status || res?.success) {
        toast.success('Password updated! Redirecting to your portal...');
        onComplete(res.user, res.token || res.access_token);
      } else {
        toast.error(res?.message || 'Failed to update password');
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Incorrect temporary password or server error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-lg p-6 space-y-5">
        <div className="flex items-center gap-3 pb-3 border-b border-slate-100">
          <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center">
            <KeyRound className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">Change Temporary Password</h2>
            <p className="text-xs text-slate-500">Signed in as {user?.email || user?.name}</p>
          </div>
        </div>

        <p className="text-xs text-slate-600 leading-relaxed bg-amber-50/70 border border-amber-200/80 rounded-xl p-3">
          For security, your administrator issued a temporary password. You must set a new personal password before accessing school portals.
        </p>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Temporary Password</label>
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm outline-none focus:border-[#29456D]"
              placeholder="Enter current temporary password"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">New Password (min 6 chars)</label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm outline-none focus:border-[#29456D]"
              placeholder="Create your new password"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Confirm New Password</label>
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-sm outline-none focus:border-[#29456D]"
              placeholder="Re-enter new password"
              required
            />
          </div>
          <div className="flex items-center gap-2 pt-2">
            <button
              type="button"
              onClick={onLogout}
              className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 text-xs font-semibold flex items-center gap-1.5"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 py-2.5 rounded-xl bg-[#29456D] hover:bg-[#172B4D] text-white text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              {submitting ? 'Updating...' : 'Update Password & Continue'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function ProtectedRoute({
  children,
  allowedRoles = [],
  requiredPermission = null
}) {
  const { user, isAuthenticated, loading, loginSuccess, faceVerified, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-slate-50">
        <div className="w-9 h-9 rounded-full border-4 border-slate-200 border-t-[#29456D] animate-spin" />
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (user.mustChangePassword) {
    return (
      <MandatoryPasswordChangeGate
        user={user}
        onComplete={(updatedUser, newToken) => {
          const finalUser = updatedUser ? { ...updatedUser, mustChangePassword: false } : { ...user, mustChangePassword: false };
          const tokenToStore = newToken || localStorage.getItem('access_token');
          loginSuccess({ access_token: tokenToStore, user_id: finalUser.id, user: finalUser });
          faceVerified(finalUser);
        }}
        onLogout={logout}
      />
    );
  }

  const authorized = isUserAuthorized(user, allowedRoles, requiredPermission);
  if (!authorized) {
    const roleGroup = resolveGroup(user.role);
    const homeRoute = roleGroup === 'student' || roleGroup === 'parent' ? '/student/profile' : '/dashboard';

    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 shadow-lg p-7 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h1 className="text-lg font-bold text-slate-900">Access Denied</h1>
          <p className="text-xs text-slate-600 leading-relaxed">
            Your signed-in role (<span className="font-semibold text-slate-800">{user.role || 'User'}</span>) does not have permission to open this page.
          </p>
          <div className="flex items-center justify-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => navigate(homeRoute, { replace: true })}
              className="px-4 py-2.5 rounded-xl bg-[#29456D] hover:bg-[#172B4D] text-white text-xs font-semibold flex items-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Go to My Portal
            </button>
            <button
              type="button"
              onClick={logout}
              className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 text-xs font-semibold flex items-center gap-1.5"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  return children;
}
