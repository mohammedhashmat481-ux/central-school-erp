import jwt from 'jsonwebtoken';
import { prisma, formatLegacyId } from '../db/prisma.js';
import {
  getJwtSecret,
  getCachedAuthUser,
  setCachedAuthUser,
  invalidateUserAuthCache,
  invalidateAllAuthCache
} from '../config/jwt.js';
import {
  getUserTokenVersion,
  isPasswordResetRequired,
  isTokenIssuedBeforeInvalidation,
  reconcileUserSecurityFromDb
} from '../db/securityStateStore.js';

const ADMIN_DEFAULT_PERMISSIONS = [
  'dashboard',
  'attendance',
  'reports',
  'ai_assist',
  'admin_panel',
  'parents_management',
  'student_attendance',
  'fees_management',
  'expense_management',
  'student_promotion',
  'examination',
  'online_exam',
  'safe_pickup'
];

const ROLE_ALIASES = {
  admin: new Set(['admin', 'superadmin', 'super_admin', 'super admin', 'administrator']),
  principal: new Set(['principal', 'vice principal', 'vice_principal', 'head', 'director']),
  teacher: new Set(['teacher', 'educator', 'faculty', 'class teacher', 'non-class teacher', 'lecturer', 'instructor']),
  accountant: new Set(['accountant', 'bursar', 'finance', 'cashier', 'accounts']),
  receptionist: new Set(['receptionist', 'frontdesk', 'front desk', 'clerk']),
  student: new Set(['student', 'scholar']),
  parent: new Set(['parent', 'guardian'])
};

export function sanitizeUserObject(user) {
  if (!user || typeof user !== 'object') return user;
  const copy = { ...user };
  delete copy.password_hash;
  delete copy.plain_password;
  delete copy.password;
  if (Array.isArray(copy.teachers)) {
    copy.teachers = copy.teachers.map((t) => sanitizeUserObject(t));
  }
  return copy;
}

function resolveCanonicalGroup(roleName) {
  const r = String(roleName || '').trim().toLowerCase();
  if (!r) return '';
  for (const [group, aliases] of Object.entries(ROLE_ALIASES)) {
    if (aliases.has(r)) return group;
  }
  return r;
}

export function isAdminRole(roleName) {
  return ROLE_ALIASES.admin.has(String(roleName || '').trim().toLowerCase());
}

export function hasRole(user, ...allowedRoles) {
  if (!user) return false;
  const rawRole = String(user.role || '').trim().toLowerCase();
  const userGroup = resolveCanonicalGroup(rawRole);
  const userPerms = Array.isArray(user.permissions)
    ? user.permissions.map((p) => String(p).toLowerCase())
    : [];
  const hasAdminPriv = Boolean(user.grantAdminPrivilege) && userGroup !== 'student' && userGroup !== 'parent';

  for (const candidateRaw of allowedRoles.flat()) {
    if (!candidateRaw) continue;
    const candidate = String(candidateRaw).trim().toLowerCase();

    if (candidate.startsWith('perm:')) {
      const permKey = candidate.slice(5);
      if (isAdminRole(rawRole) || hasAdminPriv || userPerms.includes(permKey)) {
        return true;
      }
      continue;
    }

    const candidateGroup = resolveCanonicalGroup(candidate);
    if (rawRole === candidate || userGroup === candidateGroup) {
      return true;
    }

    // Super/Admin users and roles with explicit grantAdminPrivilege can perform admin/principal/teacher operations
    if (isAdminRole(rawRole) || hasAdminPriv) {
      if (['admin', 'principal', 'teacher', 'accountant', 'receptionist'].includes(candidateGroup)) {
        return true;
      }
    }

    // Principals can supervise teacher/academic/accountant school operations when 'teacher' is listed
    if (userGroup === 'principal' && ['principal', 'teacher'].includes(candidateGroup)) {
      return true;
    }
  }

  return false;
}

export function hasPermission(user, permKey) {
  if (!user || !permKey) return false;
  return hasRole(user, `perm:${permKey}`);
}

export const protect = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ status: false, message: 'Not authorized, no token' });
  }

  const token = authHeader.split(' ')[1]?.trim();
  if (!token) {
    return res.status(401).json({ status: false, message: 'Not authorized, no token' });
  }

  let decoded;
  try {
    decoded = jwt.verify(token, getJwtSecret());
  } catch (err) {
    return res.status(401).json({ status: false, message: 'Not authorized, token failed' });
  }

  if (!decoded || !decoded.id) {
    return res.status(401).json({ status: false, message: 'Not authorized, invalid token payload' });
  }

  let authUser = getCachedAuthUser(decoded.id);

  if (!authUser) {
    let dbUser;
    try {
      dbUser = await prisma.user.findUnique({
        where: { id: decoded.id },
        include: { teachers: true }
      });
    } catch (dbErr) {
      console.error('[AUTH MIDDLEWARE] Database lookup failed during authentication:', dbErr.message);
      return res.status(503).json({ status: false, message: 'Authentication service unavailable' });
    }

    if (!dbUser) {
      return res.status(401).json({ status: false, message: 'Not authorized, user account not found' });
    }

    // Reconcile security flags from PostgreSQL SecurityAuditLog on cache miss
    // to defend against stale backups or mid-flight state loss.
    await reconcileUserSecurityFromDb(prisma, dbUser.id);

    let roleRecord = null;
    try {
      roleRecord = await prisma.role.findFirst({
        where: {
          OR: [
            { roleCode: { equals: dbUser.role, mode: 'insensitive' } },
            { rolename: { equals: dbUser.role, mode: 'insensitive' } },
            { name: { equals: dbUser.role, mode: 'insensitive' } }
          ]
        }
      });
    } catch (_) {
      roleRecord = null;
    }

    const sanitized = sanitizeUserObject(formatLegacyId(dbUser));
    const roleGroup = resolveCanonicalGroup(sanitized.role);
    const adminBase = roleGroup === 'admin';
    const permissions = adminBase
      ? ADMIN_DEFAULT_PERMISSIONS
      : (Array.isArray(roleRecord?.permissions) ? roleRecord.permissions : []);
    const grantAdminPrivilege = adminBase || Boolean(roleRecord?.grantAdminPrivilege);
    const roleActive = roleRecord ? (roleRecord.isActive !== false && roleRecord.isEnabled !== false) : true;

    authUser = {
      ...sanitized,
      permissions,
      grantAdminPrivilege,
      roleActive
    };

    setCachedAuthUser(decoded.id, authUser, 60_000);
  }

  // Enforce token version / revocation & global fail-closed epoch AFTER DB reconciliation
  const currentVersion = getUserTokenVersion(decoded.id);
  const tokenVersion = Number(decoded.tv || 1);
  if (tokenVersion < currentVersion || isTokenIssuedBeforeInvalidation(decoded.id, decoded.iat, decoded.iatMs)) {
    return res.status(401).json({ status: false, message: 'Session expired or revoked. Please log in again.' });
  }

  if (authUser.isActive === false) {
    return res.status(403).json({ status: false, message: 'Account is disabled or pending approval.' });
  }

  if (authUser.roleActive === false) {
    return res.status(403).json({ status: false, message: 'Assigned role has been disabled by administrator.' });
  }

  const mustChangePassword = isPasswordResetRequired(authUser.id);
  req.user = {
    ...authUser,
    mustChangePassword,
    isImpersonated: Boolean(decoded.isImpersonated),
    impersonatedBy: decoded.impersonatedBy || null
  };

  if (mustChangePassword) {
    const rawPath = (req.originalUrl || '').split('?')[0].toLowerCase();
    const allowedWhileTemp =
      rawPath === '/api/auth/change-password' ||
      rawPath === '/api/auth/me' ||
      rawPath === '/api/auth/profile' ||
      rawPath === '/api/auth/logout' ||
      (rawPath === '/api/auth/settings' && req.method === 'GET');

    if (!allowedWhileTemp) {
      return res.status(403).json({
        status: false,
        code: 'PASSWORD_CHANGE_REQUIRED',
        message: 'Temporary password change required before accessing this resource.'
      });
    }
  }

  next();
};

export const authorize = (...roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ status: false, message: 'Not authorized' });
    }
    if (!hasRole(req.user, ...roles)) {
      return res.status(403).json({
        status: false,
        message: `Access denied for role '${req.user.role}'.`
      });
    }
    next();
  };
};

export const allowTeacherAndAdmin = (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ status: false, message: 'Not authorized' });
  }
  if (!hasRole(req.user, 'admin', 'principal', 'teacher')) {
    return res.status(403).json({
      status: false,
      message: 'Access restricted to Teachers and School Administrators only.'
    });
  }
  next();
};

export { invalidateUserAuthCache, invalidateAllAuthCache };
