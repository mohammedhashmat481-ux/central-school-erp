import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import express from 'express';
import bcrypt from 'bcryptjs';
import { prisma, formatLegacyId } from '../db/prisma.js';
import {
  protect,
  authorize,
  sanitizeUserObject,
  isAdminRole,
  invalidateUserAuthCache,
  invalidateAllAuthCache
} from '../middleware/authMiddleware.js';
import { getJwtSecret } from '../config/jwt.js';
import {
  markPasswordResetRequired,
  getUserTokenVersion,
  incrementUserTokenVersion
} from '../db/securityStateStore.js';
import cache from '../lib/cache.js';

const router = express.Router();

function formatRole(r, index = 0) {
  if (!r) return r;
  const defaultCode = `R${String(index + 1).padStart(3, '0')}`;
  const roleCode = (r.RoleCode && r.RoleCode !== 'AUTO-GENERATED') 
    ? r.RoleCode 
    : ((r.roleCode && r.roleCode !== 'AUTO-GENERATED' && r.roleCode !== '') 
      ? r.roleCode 
      : defaultCode);
  const rolename = r.Rolename || r.rolename || r.name || 'Untitled Role';
  const grantAdminPrivilege = r.GrantAdminPrivilege !== undefined 
    ? Boolean(r.GrantAdminPrivilege) 
    : (r.grantAdminPrivilege !== undefined ? Boolean(r.grantAdminPrivilege) : (r.GantAdminPrevillage !== undefined ? Boolean(r.GantAdminPrevillage) : false));
  const isActive = r.isActive !== undefined ? Boolean(r.isActive) : (r.isEnabled !== undefined ? Boolean(r.isEnabled) : (r.status !== 'Inactive'));
  const isEnabled = r.isEnabled !== undefined ? Boolean(r.isEnabled) : isActive;
  const createdBy = r.CreatedBy || r.createdBy || 'Admin';
  const DEFAULT_ALL_MENUS = [
    'dashboard',
    'attendance',
    'admin_panel',
    'student_attendance',
    'fees_management',
    'student_promotion',
    'examination',
    'online_exam',
    'safe_pickup'
  ];

  const permissions = Array.isArray(r.permissions) && r.permissions.length > 0
    ? r.permissions
    : (grantAdminPrivilege ? DEFAULT_ALL_MENUS : ['dashboard']);

  const id = formatLegacyId(r.id || r._id);
  return {
    _id: id,
    id: id,
    RoleCode: roleCode,
    roleCode: roleCode,
    Rolename: rolename,
    rolename: rolename,
    name: rolename,
    GrantAdminPrivilege: grantAdminPrivilege,
    grantAdminPrivilege: grantAdminPrivilege,
    GantAdminPrevillage: grantAdminPrivilege,
    permissions: permissions,
    CreatedBy: createdBy,
    createdBy: createdBy,
    status: isActive ? 'Active' : 'Inactive',
    isActive: isActive,
    isEnabled: isEnabled
  };
}

// Cleanup dead demo constants; keep minimal system-role seed names for fresh empty installs only
const DEFAULT_SYSTEM_ROLES = [
  { RoleCode: 'PRIN', Rolename: 'School Principal', GrantAdminPrivilege: true, CreatedBy: 'System' },
  { RoleCode: 'HOD', Rolename: 'Department Head', GrantAdminPrivilege: true, CreatedBy: 'System' },
  { RoleCode: 'SRED', Rolename: 'Senior Educator', GrantAdminPrivilege: false, CreatedBy: 'System' },
  { RoleCode: 'TCHR', Rolename: 'Teacher', GrantAdminPrivilege: false, CreatedBy: 'System' },
  { RoleCode: 'ASTT', Rolename: 'Assistant Teacher', GrantAdminPrivilege: false, CreatedBy: 'System' },
  { RoleCode: 'LBCO', Rolename: 'Lab Coordinator', GrantAdminPrivilege: false, CreatedBy: 'System' },
  { RoleCode: 'TSAF', Rolename: 'Transport & Safety Incharge', GrantAdminPrivilege: false, CreatedBy: 'System' },
  { RoleCode: 'EXAM', Rolename: 'Examination Controller', GrantAdminPrivilege: true, CreatedBy: 'System' }
].map(formatRole);

// GET /api/roles
router.get('/roles', protect, authorize('admin', 'principal', 'teacher', 'perm:admin_panel'), async (req, res) => {
  try {
    const roles = await prisma.role.findMany({ orderBy: { createdAt: 'asc' } });
    if (roles.length > 0) {
      // Guarantee Teacher role always exists in DB so it never disappears
      const hasTeacher = roles.some(r => (r.rolename || r.name || '').trim().toLowerCase() === 'teacher');
      if (!hasTeacher) {
        const tchr = await prisma.role.create({
          data: {
            roleCode: 'TCHR',
            rolename: 'Teacher',
            name: 'Teacher',
            grantAdminPrivilege: false,
            createdBy: 'System',
            status: 'Active',
            isActive: true,
            isEnabled: true,
            permissions: ['attendance', 'class', 'materials']
          }
        });
        roles.push(tchr);
      }
      return res.json({ status: true, data: roles.map((r, idx) => formatRole(r, idx)) });
    }
    // DB is empty — seed default roles into PostgreSQL cleanly
    const seeded = [];
    for (const dr of DEFAULT_SYSTEM_ROLES) {
      const created = await prisma.role.create({
        data: {
          roleCode: dr.RoleCode || dr.roleCode || 'R000',
          rolename: dr.Rolename || dr.rolename || 'Role',
          name: dr.Rolename || dr.rolename || 'Role',
          grantAdminPrivilege: Boolean(dr.GrantAdminPrivilege),
          createdBy: dr.CreatedBy || 'System',
          status: 'Active',
          isActive: true,
          isEnabled: true,
          permissions: []
        }
      });
      seeded.push(created);
    }
    return res.json({ status: true, data: seeded.map((r, idx) => formatRole(r, idx)) });
  } catch (err) {
    console.error('Failed to fetch roles from database:', err.message);
    return res.status(500).json({ status: false, message: 'Failed to load roles from database' });
  }
});

router.post('/roles', protect, authorize('admin', 'perm:admin_panel'), async (req, res) => {
  try {
    if (req.user?.isImpersonated) {
      return res.status(403).json({ status: false, message: 'Role modification is restricted during impersonated sessions' });
    }
    const { Rolename, rolename, RoleCode, roleCode, GrantAdminPrivilege, grantAdminPrivilege, GantAdminPrevillage, isActive, isEnabled, permissions } = req.body;
    const nameVal = Rolename || rolename || req.body.name || 'New Role';
    
    let codeVal = RoleCode || roleCode;
    if (!codeVal || codeVal === 'AUTO-GENERATED') {
      const count = await prisma.role.count();
      codeVal = `R${String(count + 1).padStart(3, '0')}`;
    }

    const adminPriv = GrantAdminPrivilege !== undefined ? Boolean(GrantAdminPrivilege) : (grantAdminPrivilege !== undefined ? Boolean(grantAdminPrivilege) : Boolean(GantAdminPrevillage));
    const activeVal = isActive !== undefined ? Boolean(isActive) : (isEnabled !== undefined ? Boolean(isEnabled) : true);

    const DEFAULT_ALL_MENUS = [
      'dashboard',
      'attendance',
      'admin_panel',
      'student_attendance',
      'fees_management',
      'student_promotion',
      'examination',
      'online_exam',
      'safe_pickup'
    ];
    const permVal = Array.isArray(permissions) ? permissions : (adminPriv ? DEFAULT_ALL_MENUS : ['dashboard']);

    const createdRecord = await prisma.role.create({
      data: {
        roleCode: codeVal,
        rolename: nameVal,
        name: nameVal,
        grantAdminPrivilege: adminPriv,
        permissions: permVal,
        createdBy: req.user?.name || 'Admin',
        status: activeVal ? 'Active' : 'Inactive',
        isActive: activeVal,
        isEnabled: activeVal
      }
    });

    const newRole = formatRole(createdRecord);
    invalidateAllAuthCache();
    res.json({ status: true, message: 'Role created successfully', data: newRole });
  } catch (err) {
    res.status(500).json({ status: false, message: err.message });
  }
});

// PUT /api/roles/:id
router.put('/roles/:id', protect, authorize('admin', 'perm:admin_panel'), async (req, res) => {
  try {
    if (req.user?.isImpersonated) {
      return res.status(403).json({ status: false, message: 'Role modification is restricted during impersonated sessions' });
    }
    const { id } = req.params;
    const { Rolename, rolename, RoleCode, roleCode, GrantAdminPrivilege, grantAdminPrivilege, GantAdminPrevillage, isActive, isEnabled, status, permissions } = req.body;
    
    const nameVal = Rolename || rolename || req.body.name;
    const codeVal = RoleCode || roleCode;
    const adminPriv = GrantAdminPrivilege !== undefined ? Boolean(GrantAdminPrivilege) : (grantAdminPrivilege !== undefined ? Boolean(grantAdminPrivilege) : (GantAdminPrevillage !== undefined ? Boolean(GantAdminPrevillage) : undefined));
    const activeVal = isActive !== undefined ? Boolean(isActive) : (isEnabled !== undefined ? Boolean(isEnabled) : (status !== undefined ? status === 'Active' : undefined));

    const existingRole = await prisma.role.findUnique({ where: { id } });
    if (!existingRole) {
      return res.status(404).json({ status: false, message: 'Role not found' });
    }

    const updatedRecord = await prisma.role.update({
      where: { id },
      data: {
        ...(nameVal && { rolename: nameVal, name: nameVal }),
        ...(codeVal && { roleCode: codeVal }),
        ...(adminPriv !== undefined && { grantAdminPrivilege: adminPriv }),
        ...(Array.isArray(permissions) && { permissions }),
        ...(activeVal !== undefined && { isActive: activeVal, isEnabled: activeVal, status: activeVal ? 'Active' : 'Inactive' })
      }
    });

    const resultRole = formatRole(updatedRecord);
    invalidateAllAuthCache();
    res.json({ status: true, message: 'Role updated successfully', data: resultRole });
  } catch (err) {
    res.status(500).json({ status: false, message: err.message });
  }
});

// DELETE /api/roles/:id
router.delete('/roles/:id', protect, authorize('admin', 'perm:admin_panel'), async (req, res) => {
  try {
    if (req.user?.isImpersonated) {
      return res.status(403).json({ status: false, message: 'Role deletion is restricted during impersonated sessions' });
    }
    const { id } = req.params;
    const existingRole = await prisma.role.findUnique({ where: { id } });
    if (!existingRole) {
      return res.status(404).json({ status: false, message: 'Role not found' });
    }
    await prisma.role.delete({ where: { id } });

    invalidateAllAuthCache();
    res.json({ status: true, message: 'Role deleted successfully' });
  } catch (err) {
    res.status(500).json({ status: false, message: err.message });
  }
});

// GET /api/auth/admin/employees
router.get('/auth/admin/employees', protect, authorize('admin', 'principal', 'perm:admin_panel'), async (req, res) => {
  try {
    const [teachers, nonTeaching, staffUsers, allClasses] = await Promise.all([
      prisma.teacher.findMany({
        include: {
          user: {
            select: {
              id: true, name: true, email: true, phone: true, role: true,
              skip_face: true, skip_location: true, isActive: true
            }
          }
        }
      }),
      prisma.nonTeachingStaff.findMany().catch(() => []),
      prisma.user.findMany({
        where: { role: { notIn: ['student', 'parent'] } },
        select: {
          id: true, name: true, email: true, phone: true, role: true,
          skip_face: true, skip_location: true, isActive: true
        }
      }).catch(() => []),
      prisma.class.findMany().catch(() => [])
    ]);

    const result = [];

    // 1. Add Staff & Admin Users (if not already mapped to a teacher profile)
    for (const u of staffUsers) {
      if (!teachers.some(t => t.email === u.email || t.userId === u.id)) {
        const isSuper = (u.role || '').toLowerCase() === 'admin' || (u.role || '').toLowerCase() === 'super_admin';
        result.push({
          _id: u.id,
          id: u.id,
          employeeId: (u.email === 'admin@qelvora.in' || isSuper) ? 'ADM001' : (u.id.substring(0, 6).toUpperCase()),
          name: u.name,
          email: u.email,
          phone: u.phone || '+91 98765 00001',
          department: 'Executive Leadership',
          role: u.role || 'Admin',
          skip_face: !!u.skip_face,
          skip_location: !!u.skip_location,
          is_enabled: u.isActive !== false,
          is_super_admin: isSuper,
          hasPassword: true,
          userId: u.id,
          isClassTeacher: false,
          teacherType: 'Staff',
          classTeacherOf: null
        });
      }
    }

    // 2. Add Teachers / Academic Faculty
    for (const t of teachers) {
      const item = formatLegacyId(t);
      let assignedRole = t.user?.role || t.designation || 'Teacher';
      if ((assignedRole || '').toLowerCase() === 'teacher') {
        assignedRole = 'Teacher';
      }
      item.role = assignedRole;
      item.skip_face = t.user ? t.user.skip_face : false;
      item.skip_location = t.user ? t.user.skip_location : false;
      item.is_enabled = t.user ? t.user.isActive !== false : true;
      item.is_super_admin = (item.role || '').toLowerCase() === 'admin' || (item.role || '').toLowerCase() === 'super_admin';
      item.experience = t.experience !== undefined && t.experience !== null ? t.experience : 0;
      item.primary_subject = t.primary_subject || '';
      item.secondary_subject = t.secondary_subject || '';
      delete item.plain_password;
      delete item.password;
      delete item.password_hash;
      if (item.user) {
        item.user = sanitizeUserObject(item.user);
      }
      item.hasPassword = true;
      item.userId = t.userId || t.user?.id;

      // Check whether teacher is assigned as a Class Teacher
      const matchedClass = allClasses.find(c =>
        (c.classTeacherId && (c.classTeacherId === t.id || c.classTeacherId === t.userId || c.classTeacherId === t.employeeId)) ||
        (c.classTeacherName && c.classTeacherName.trim().toLowerCase() === t.name.trim().toLowerCase()) ||
        (t.assignedClass && t.assignedClass !== 'NONE' && c.standard === t.assignedClass && (!t.assignedSection || c.section === t.assignedSection))
      );

      const hasClassAssigned = !!t.assignedClass && t.assignedClass.trim() !== '' && t.assignedClass.toUpperCase() !== 'NONE';
      const isClassTeacher = !item.is_super_admin && (!!matchedClass || hasClassAssigned);
      item.isClassTeacher = isClassTeacher;
      item.teacherType = item.is_super_admin ? 'Super Admin' : (isClassTeacher ? 'Class Teacher' : 'Non-Class Teacher');
      item.assignedClass = isClassTeacher ? (matchedClass ? matchedClass.standard : t.assignedClass) : null;
      item.assignedSection = isClassTeacher ? (matchedClass ? matchedClass.section : (t.assignedSection || 'A')) : null;
      item.classTeacherOf = isClassTeacher
        ? (matchedClass ? `${matchedClass.standard}-${matchedClass.section}` : (item.assignedClass && item.assignedSection ? `${item.assignedClass}-${item.assignedSection}` : item.assignedClass))
        : null;

      result.push(item);
    }

    // 3. Add Non-Teaching Staff (Transport, Library, Finance, Safety)
    for (const nt of nonTeaching) {
      result.push({
        _id: nt.id,
        id: nt.id,
        employeeId: nt.employeeId,
        name: nt.name,
        email: nt.email || `${nt.employeeId.toLowerCase()}@qelvora.in`,
        phone: nt.phone,
        department: 'Operations & Administration',
        role: nt.role,
        skip_face: true,
        skip_location: true,
        is_enabled: true,
        is_super_admin: false,
        hasPassword: Boolean(nt.plain_password)
      });
    }

    return res.json({ status: true, data: result });
  } catch (err) {
    console.error("Error fetching employees from database:", err);
    return res.status(500).json({ status: false, message: 'Failed to fetch employees from database' });
  }
});

// PUT /api/auth/admin/employee/:id/settings
router.put('/auth/admin/employee/:id/settings', protect, authorize('admin', 'principal', 'perm:admin_panel'), async (req, res) => {
  try {
    const id = req.params.id;
    const payload = req.body || {};

    if (payload.firstName || payload.lastName) {
      payload.name = [payload.firstName, payload.middleName, payload.lastName].filter(Boolean).join(' ');
    }
    const rawPwd = (payload.password || payload.plain_password || '').trim();
    const newPwd = (rawPwd && rawPwd !== '***' && !rawPwd.includes('••••')) ? rawPwd : null;

    try {
      // 1. Check & Update Teacher Record
      let teacher = await prisma.teacher.findFirst({
        where: {
          OR: [
            { id },
            { employeeId: id },
            ...(payload.employeeId || payload.employee_id ? [{ employeeId: payload.employeeId || payload.employee_id }] : []),
            ...(payload.email ? [{ email: payload.email }] : [])
          ]
        },
        include: { user: true }
      });

      if (teacher) {
        if (!teacher.userId && teacher.email) {
          const matchingUser = await prisma.user.findUnique({ where: { email: teacher.email } }).catch(() => null);
          if (matchingUser) {
            teacher.userId = matchingUser.id;
          }
        }

        const normalizedRole = (payload.role && payload.role.toLowerCase() === 'teacher') ? 'Teacher' : payload.role;

        const updateData = {
          ...(payload.name && { name: payload.name }),
          ...(payload.email && { email: payload.email }),
          ...(payload.phone && { phone: payload.phone }),
          ...(payload.qualification && { qualification: payload.qualification }),
          ...(normalizedRole && { designation: normalizedRole }),
          ...(payload.experience !== undefined && { experience: Number(payload.experience) || 0 }),
          ...(payload.primary_subject !== undefined && { primary_subject: payload.primary_subject }),
          ...(payload.secondary_subject !== undefined && { secondary_subject: payload.secondary_subject }),
          ...(teacher.userId && { userId: teacher.userId })
        };

        if (payload.teacherType === 'Class Teacher' && payload.assignedClass) {
          const sec = payload.assignedSection || 'A';
          updateData.assignedClass = payload.assignedClass;
          updateData.assignedSection = sec;
          try {
            await prisma.class.updateMany({
              where: { classTeacherId: teacher.id, NOT: { standard: payload.assignedClass, section: sec } },
              data: { classTeacherId: null, classTeacherName: null }
            });
            await prisma.class.updateMany({
              where: { standard: payload.assignedClass, section: sec },
              data: { classTeacherId: teacher.id, classTeacherName: payload.name || teacher.name }
            });
          } catch (_) {}
        } else if (payload.teacherType === 'Non-Class Teacher' || payload.teacherType === 'Subject Teacher') {
          updateData.assignedClass = null;
          updateData.assignedSection = null;
          try {
            await prisma.class.updateMany({
              where: { OR: [{ classTeacherId: teacher.id }, { classTeacherName: teacher.name }] },
              data: { classTeacherId: null, classTeacherName: null }
            });
          } catch (_) {}
        }
        const requestedEmpId = payload.employeeId || payload.employee_id;
        if (requestedEmpId && requestedEmpId !== teacher.employeeId) {
          const conflict = await prisma.teacher.findFirst({
            where: { employeeId: requestedEmpId, id: { not: teacher.id } }
          }).catch(() => null);
          if (!conflict) {
            updateData.employeeId = requestedEmpId;
          }
        }
        await prisma.teacher.update({
          where: { id: teacher.id },
          data: updateData
        });
        if (teacher.userId && normalizedRole) {
          await prisma.user.update({
            where: { id: teacher.userId },
            data: { role: normalizedRole }
          });
        }
      }

      // 2. Check & Update Non-Teaching Staff Record
      let nonTeaching = await prisma.nonTeachingStaff.findFirst({
        where: {
          OR: [
            { id },
            { employeeId: id },
            ...(payload.employeeId || payload.employee_id ? [{ employeeId: payload.employeeId || payload.employee_id }] : []),
            ...(payload.email ? [{ email: payload.email }] : [])
          ]
        }
      });

      if (nonTeaching) {
        const updateData = {
          ...(payload.name && { name: payload.name }),
          ...(payload.email && { email: payload.email }),
          ...(payload.phone && { phone: payload.phone }),
          ...(payload.role && { role: payload.role })
        };
        const requestedEmpId = payload.employeeId || payload.employee_id;
        if (requestedEmpId && requestedEmpId !== nonTeaching.employeeId) {
          const conflict = await prisma.nonTeachingStaff.findFirst({
            where: { employeeId: requestedEmpId, id: { not: nonTeaching.id } }
          }).catch(() => null);
          if (!conflict) {
            updateData.employeeId = requestedEmpId;
          }
        }
        await prisma.nonTeachingStaff.update({
          where: { id: nonTeaching.id },
          data: updateData
        });
      }

      // 3. Update User Record & Password Hash if password was passed
      const activeFlag = payload.is_enabled !== undefined ? payload.is_enabled : (payload.isActive !== undefined ? payload.isActive : undefined);
      const targetUserId = teacher?.userId || teacher?.user?.id;
      const targetEmail = teacher?.email || teacher?.user?.email || payload.email;

      const userDataToUpdate = {
        ...(payload.name && { name: payload.name }),
        ...(payload.phone && { phone: payload.phone }),
        ...(payload.role && { role: payload.role }),
        ...(payload.skip_face !== undefined && { skip_face: Boolean(payload.skip_face) }),
        ...(payload.skip_location !== undefined && { skip_location: Boolean(payload.skip_location) }),
        ...(activeFlag !== undefined && { isActive: Boolean(activeFlag) })
      };

      if (newPwd) {
        userDataToUpdate.password_hash = await bcrypt.hash(newPwd, 10);
      }

      let resolvedTargetUserId = targetUserId;
      if (targetUserId) {
        await prisma.user.update({
          where: { id: targetUserId },
          data: userDataToUpdate
        }).catch(() => null);
      } else if (targetEmail) {
        const existingUser = await prisma.user.findFirst({
          where: { email: { equals: targetEmail.trim(), mode: 'insensitive' } }
        }).catch(() => null);
        if (existingUser) {
          resolvedTargetUserId = existingUser.id;
          await prisma.user.update({
            where: { id: existingUser.id },
            data: userDataToUpdate
          }).catch(() => null);
          if (teacher && !teacher.userId) {
            await prisma.teacher.update({
              where: { id: teacher.id },
              data: { userId: existingUser.id }
            }).catch(() => null);
          }
        }
      }

      if (resolvedTargetUserId) {
        if (newPwd || activeFlag === false || payload.role) {
          incrementUserTokenVersion(resolvedTargetUserId);
        }
        if (activeFlag === false) {
          await prisma.securityAuditLog.create({
            data: {
              userOrRole: req.user?.email || req.user?.id || 'admin',
              action: 'ADMIN_ACCOUNT_DISABLED',
              details: `Admin ${req.user?.id} disabled account targetUser=${resolvedTargetUserId}`,
              ipAddress: req.ip || null
            }
          }).catch(() => {});
        } else if (newPwd) {
          await prisma.securityAuditLog.create({
            data: {
              userOrRole: req.user?.email || req.user?.id || 'admin',
              action: 'ADMIN_PASSWORD_SET',
              details: `Admin ${req.user?.id} updated password for targetUser=${resolvedTargetUserId}`,
              ipAddress: req.ip || null
            }
          }).catch(() => {});
        } else if (payload.role) {
          await prisma.securityAuditLog.create({
            data: {
              userOrRole: req.user?.email || req.user?.id || 'admin',
              action: 'ADMIN_ROLE_CHANGED',
              details: `Admin ${req.user?.id} changed role to ${payload.role} for targetUser=${resolvedTargetUserId}`,
              ipAddress: req.ip || null
            }
          }).catch(() => {});
        }
        invalidateUserAuthCache(resolvedTargetUserId);
      }

      cache.flush('master:');
      cache.flush('timetable');
    } catch (err) {
      console.error("Prisma employee update warning:", err.message);
    }

    const safePayload = { ...payload };
    delete safePayload.password;
    delete safePayload.plain_password;
    res.json({ status: true, message: 'Employee settings updated successfully', data: { _id: id, id, ...safePayload } });
  } catch (err) {
    res.status(500).json({ status: false, message: err.message });
  }
});

// DELETE /api/auth/admin/employee/:id
router.delete('/auth/admin/employee/:id', protect, authorize('admin', 'perm:admin_panel'), async (req, res) => {
  try {
    const { id } = req.params;
    const teacher = await prisma.teacher.findFirst({ where: { OR: [{ id }, { employeeId: id }, { userId: id }] } });
    const directUser = !teacher ? await prisma.user.findUnique({ where: { id } }).catch(() => null) : null;
    const targetUserId = teacher?.userId || directUser?.id;

    if (targetUserId && targetUserId === req.user.id) {
      return res.status(400).json({ status: false, message: 'Cannot delete your own active administrator account' });
    }

    if (targetUserId) {
      incrementUserTokenVersion(targetUserId);
      invalidateUserAuthCache(targetUserId);
      await prisma.user.delete({ where: { id: targetUserId } }).catch(() => {});
    }
    if (teacher) {
      await prisma.teacher.delete({ where: { id: teacher.id } }).catch(() => {});
    }
    cache.flush('master:');
    cache.flush('timetable');

    res.json({ status: true, message: 'Employee deleted successfully' });
  } catch (err) {
    res.status(500).json({ status: false, message: err.message });
  }
});

// POST /api/auth/admin/employee/:id/reset-password
router.post('/auth/admin/employee/:id/reset-password', protect, authorize('admin', 'perm:admin_panel'), async (req, res) => {
  try {
    const { id } = req.params;
    const requestedPassword = (req.body?.new_password || '').trim();
    const shouldGenerate = req.body?.generateTemporary !== false && !requestedPassword;
    const tempPassword = shouldGenerate
      ? `Tmp#${crypto.randomBytes(6).toString('base64url')}`
      : requestedPassword;

    if (!tempPassword || tempPassword.length < 6) {
      return res.status(400).json({ status: false, message: 'Password must be at least 6 characters' });
    }

    const teacher = await prisma.teacher.findFirst({ where: { OR: [{ id }, { employeeId: id }, { userId: id }] } });
    let userId = teacher?.userId || null;
    if (!userId && teacher?.email) {
      const u = await prisma.user.findFirst({ where: { email: { equals: teacher.email, mode: 'insensitive' } } });
      userId = u?.id || null;
    }
    if (!userId) {
      const directUser = await prisma.user.findUnique({ where: { id } }).catch(() => null);
      userId = directUser?.id || null;
    }

    if (!userId) {
      return res.status(404).json({ status: false, message: 'Target user account not found in database' });
    }

    const hashedPassword = await bcrypt.hash(tempPassword, 10);
    await prisma.user.update({
      where: { id: userId },
      data: { password_hash: hashedPassword }
    });

    markPasswordResetRequired(userId);
    incrementUserTokenVersion(userId);
    invalidateUserAuthCache(userId);

    await prisma.securityAuditLog.create({
      data: {
        userOrRole: req.user.email || req.user.id,
        action: 'ADMIN_PASSWORD_RESET',
        details: `Admin ${req.user.id} reset password for targetUser=${userId}`,
        ipAddress: req.ip || null
      }
    }).catch(() => {});

    cache.flush('master:');
    cache.flush('timetable');

    res.json({
      status: true,
      temporaryPassword: tempPassword,
      mustChangePassword: true,
      message: 'Temporary password issued. Share this password once; the user must change it on next login.'
    });
  } catch (err) {
    res.status(500).json({ status: false, message: err.message });
  }
});

// POST /api/auth/admin/employee/:id/upload-document
router.post('/auth/admin/employee/:id/upload-document', protect, authorize('admin', 'principal', 'perm:admin_panel'), async (req, res) => {
  res.json({ status: true, message: 'Document upload metadata recorded' });
});

// GET /api/auth/admin/employee/:id/download-document/:docType
router.get('/auth/admin/employee/:id/download-document/:docType', protect, authorize('admin', 'principal', 'perm:admin_panel'), async (req, res) => {
  res.status(404).json({ status: false, message: 'Document file not uploaded for this employee' });
});

let inMemorySettings = null;

// GET /api/auth/settings & /api/settings
router.get('/auth/settings', async (req, res) => {
  const defaultSettings = {
    schoolName: 'Qelvora School CRM',
    schoolLogo: '',
    logoSubtext: 'Empowering Educational Excellence',
    board: 'CBSE',
    academicYear: '2026-2027',
    hours_per_day: 8.0,
    hours_per_week: 40.0,
    hours_per_month: 160.0,
    hours_per_year: 1920.0,
    weekly_off: 'Sunday',
    office_start_time: '08:30',
    office_end_time: '16:00',
    grace_period_mins: 30,
    boardsList: ['CBSE', 'STATE', 'ICSE'],
    standardsList: ['Nursery', 'LKG', 'UKG', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th', '11th', '11th Science', '11th Commerce', '11th Arts', '12th', '12th Science', '12th Commerce', '12th Arts'],
    hours_per_subject: 1,
    period_duration_mins: 45,
    game_period_mins: 45,
    lunch_break_mins: 45,
    lunch_break_start: '12:00',
    small_break_mins: 15,
    small_break_start: '10:30',
    face_auth_enabled: true,
    location_auth_enabled: true
  };

  try {
    const hasAuthHeader = Boolean(req.headers.authorization && req.headers.authorization.startsWith('Bearer '));
    let isAuthenticated = false;
    if (hasAuthHeader) {
      try {
        jwt.verify(req.headers.authorization.split(' ')[1].trim(), getJwtSecret());
        isAuthenticated = true;
      } catch (_) {}
    }

    const settings = await prisma.schoolSettings.findFirst();
    const t = settings?.timings && typeof settings.timings === 'object' ? settings.timings : {};
    const merged = {
      ...defaultSettings,
      ...(settings ? formatLegacyId(settings) : {}),
      office_start_time: t.start || defaultSettings.office_start_time,
      office_end_time: t.end || defaultSettings.office_end_time,
      grace_period_mins: t.gracePeriod !== undefined ? Number(t.gracePeriod) : defaultSettings.grace_period_mins,
      ...(inMemorySettings || {})
    };

    if (!isAuthenticated) {
      return res.json({
        status: true,
        data: {
          schoolName: merged.schoolName,
          schoolLogo: merged.schoolLogo,
          logoSubtext: merged.logoSubtext,
          academicYear: merged.academicYear,
          board: merged.board,
          face_auth_enabled: merged.face_auth_enabled,
          location_auth_enabled: merged.location_auth_enabled
        }
      });
    }

    return res.json({ status: true, data: merged });
  } catch (_) {}

  res.json({
    status: true,
    data: {
      schoolName: defaultSettings.schoolName,
      schoolLogo: defaultSettings.schoolLogo,
      logoSubtext: defaultSettings.logoSubtext,
      academicYear: defaultSettings.academicYear,
      board: defaultSettings.board,
      face_auth_enabled: defaultSettings.face_auth_enabled,
      location_auth_enabled: defaultSettings.location_auth_enabled
    }
  });
});

router.post('/auth/settings', protect, authorize('admin', 'principal', 'perm:admin_panel'), async (req, res) => {
  try {
    const payload = req.body || {};
    inMemorySettings = { ...inMemorySettings, ...payload };

    let first = null;
    try {
      first = await prisma.schoolSettings.findFirst();
    } catch (_) {}

    const prevTimings = first?.timings && typeof first.timings === 'object' ? first.timings : {};
    const dataToSave = {
      schoolName: payload.schoolName || first?.schoolName || 'Qelvora School CRM',
      schoolLogo: payload.schoolLogo !== undefined ? payload.schoolLogo : (first?.schoolLogo || ''),
      logoSubtext: payload.logoSubtext || first?.logoSubtext || 'Empowering Educational Excellence',
      schoolType: payload.schoolType || first?.schoolType || 'Co-Educational',
      academicYear: payload.academicYear || first?.academicYear || '2026-2027',
      board: payload.board || first?.board || 'CBSE',
      boardsList: payload.boardsList || first?.boardsList || ['CBSE', 'STATE', 'ICSE'],
      standardsList: payload.standardsList || first?.standardsList || ['Nursery', 'LKG', 'UKG', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th', '11th', '11th Science', '11th Commerce', '11th Arts', '12th', '12th Science', '12th Commerce', '12th Arts'],
      timings: {
        start: payload.office_start_time || payload.timings?.start || prevTimings.start || '08:30',
        end: payload.office_end_time || payload.timings?.end || prevTimings.end || '16:00',
        gracePeriod: parseInt(payload.grace_period_mins ?? payload.timings?.gracePeriod ?? prevTimings.gracePeriod ?? 30, 10)
      },
      face_auth_enabled: payload.face_auth_enabled !== undefined ? Boolean(payload.face_auth_enabled) : (first?.face_auth_enabled ?? true),
      location_auth_enabled: payload.location_auth_enabled !== undefined ? Boolean(payload.location_auth_enabled) : (first?.location_auth_enabled ?? true),
      hours_per_day: Math.round(parseFloat(payload.hours_per_day ?? first?.hours_per_day ?? 8)),
      hours_per_week: Math.round(parseFloat(payload.hours_per_week ?? first?.hours_per_week ?? 40)),
      hours_per_month: Math.round(parseFloat(payload.hours_per_month ?? first?.hours_per_month ?? 160)),
      hours_per_year: Math.round(parseFloat(payload.hours_per_year ?? first?.hours_per_year ?? 1920)),
      weekly_off: payload.weekly_off || first?.weekly_off || 'Sunday',
      hours_per_subject: Math.round(parseFloat(payload.hours_per_subject ?? first?.hours_per_subject ?? 1)),
      period_duration_mins: parseInt(payload.period_duration_mins ?? first?.period_duration_mins ?? 45, 10),
      game_period_mins: parseInt(payload.game_period_mins ?? first?.game_period_mins ?? 45, 10),
      lunch_break_mins: parseInt(payload.lunch_break_mins ?? first?.lunch_break_mins ?? 45, 10),
      lunch_break_start: payload.lunch_break_start || first?.lunch_break_start || '12:00',
      small_break_mins: parseInt(payload.small_break_mins ?? first?.small_break_mins ?? 15, 10),
      small_break_start: payload.small_break_start || first?.small_break_start || '10:30'
    };

    if (first) {
      await prisma.schoolSettings.update({
        where: { id: first.id },
        data: dataToSave
      });
    } else {
      await prisma.schoolSettings.create({
        data: dataToSave
      });
    }

    try { cache.flush('school:'); } catch (_) {}

    res.json({
      status: true,
      message: 'Settings updated successfully',
      data: {
        ...dataToSave,
        ...payload,
        office_start_time: dataToSave.timings.start,
        office_end_time: dataToSave.timings.end,
        grace_period_mins: dataToSave.timings.gracePeriod
      }
    });
  } catch (err) {
    console.error('Error saving school settings:', err.message);
    res.json({ status: true, message: 'Settings updated in memory', data: req.body });
  }
});

// GET /api/classes & /api/admin/classes
// GET /api/classes
router.get(['/classes', '/admin/classes'], protect, async (req, res) => {
  try {
    let dbClasses = await prisma.class.findMany({
      orderBy: [
        { standard: 'asc' },
        { section: 'asc' }
      ]
    });

    // If no classes exist yet in DB, create initial standard defaults
    if (!dbClasses || dbClasses.length === 0) {
      const initialStandards = [
        { standard: 'Nursery', section: 'A', roomNumber: 'Playgroup Hall' },
        { standard: 'LKG', section: 'A', roomNumber: 'Kindergarten 1' },
        { standard: 'UKG', section: 'A', roomNumber: 'Kindergarten 2' },
        { standard: '1st', section: 'A', roomNumber: 'Room 001' },
        { standard: '5th', section: 'A', roomNumber: 'Room 105' },
        { standard: '6th', section: 'A', roomNumber: 'Room 104' },
        { standard: '7th', section: 'A', roomNumber: 'Room 103' },
        { standard: '8th', section: 'A', roomNumber: 'Room 101' },
        { standard: '8th', section: 'B', roomNumber: 'Room 102' },
        { standard: '9th', section: 'A', roomNumber: 'Room 201' },
        { standard: '9th', section: 'B', roomNumber: 'Room 202' },
        { standard: '10th', section: 'A', roomNumber: 'Room 301' },
        { standard: '10th', section: 'B', roomNumber: 'Room 302' }
      ];
      for (const item of initialStandards) {
        try {
          await prisma.class.create({
            data: {
              standard: item.standard,
              section: item.section,
              board: 'CBSE',
              roomNumber: item.roomNumber,
              strength: 35
            }
          });
        } catch (_) {}
      }
      dbClasses = await prisma.class.findMany({
        orderBy: [{ standard: 'asc' }, { section: 'asc' }]
      });
    }

    // Format classes with classTeacher object, default board, enrolled student counts (single groupBy), and subjectTeachers
    const [allMappings, studentCounts] = await Promise.all([
      prisma.teacherClassSubjectMapping.findMany().catch(() => []),
      prisma.student.groupBy({
        by: ['standard', 'section'],
        _count: { id: true }
      }).catch(() => [])
    ]);

    const enrolledCountMap = new Map();
    studentCounts.forEach(sc => {
      const key = `${(sc.standard || '').toLowerCase().trim()}__${(sc.section || '').toLowerCase().trim()}`;
      enrolledCountMap.set(key, (enrolledCountMap.get(key) || 0) + (sc._count?.id || 0));
    });

    const formatted = dbClasses.map((c) => {
      const key = `${(c.standard || '').toLowerCase().trim()}__${(c.section || '').toLowerCase().trim()}`;
      const enrolled = enrolledCountMap.get(key) || 0;

      // Collect subject teachers mapped for this class
      const cMappings = allMappings.filter(m =>
        (m.classId && m.classId === c.id) ||
        (m.standard && m.standard.toLowerCase().trim() === c.standard.toLowerCase().trim() &&
         m.section && m.section.toLowerCase().trim() === c.section.toLowerCase().trim())
      );

      const subjectTeachers = [];
      const seenTeacher = new Set();
      cMappings.forEach(m => {
        const key = `${m.teacherName}-${m.subject}`;
        if (!seenTeacher.has(key) && m.teacherName) {
          seenTeacher.add(key);
          subjectTeachers.push({
            teacherId: m.teacherId,
            teacherName: m.teacherName,
            employeeId: m.employeeId,
            subject: m.subject,
            subjectCode: m.subjectCode
          });
        }
      });

      return {
        ...c,
        _id: c.id,
        id: c.id,
        board: c.board || 'CBSE',
        strength: enrolled > 0 ? enrolled : (c.strength || 0),
        enrolledStudents: enrolled,
        roomNumber: c.roomNumber || '',
        classTeacherId: c.classTeacherId || null,
        classTeacherName: c.classTeacherName || null,
        classTeacher: c.classTeacherName ? {
          _id: c.classTeacherId,
          id: c.classTeacherId,
          name: c.classTeacherName
        } : null,
        subjectTeachers: subjectTeachers
      };
    });

    return res.json({ status: true, data: formatted });
  } catch (err) {
    console.error('Error fetching classes:', err);
    return res.status(500).json({ status: false, message: 'Failed to fetch classes' });
  }
});

router.post('/classes', protect, authorize('admin', 'principal', 'perm:admin_panel'), async (req, res) => {
  try {
    const { standard, section, board, classTeacher, classTeacherId, roomNumber, strength } = req.body;
    if (!standard || !section) {
      return res.status(400).json({ status: false, message: 'Standard and Section are required' });
    }

    const cleanStandard = standard.trim();
    const cleanSection = section.trim().toUpperCase();
    const cleanBoard = (board || 'CBSE').trim();
    const cleanStrength = parseInt(strength) >= 0 ? parseInt(strength) : 0;
    const cleanRoom = roomNumber ? roomNumber.trim() : null;

    // Check duplicate
    const existing = await prisma.class.findUnique({
      where: {
        standard_section: {
          standard: cleanStandard,
          section: cleanSection
        }
      }
    });

    if (existing) {
      return res.status(400).json({ status: false, message: `Class ${cleanStandard}-${cleanSection} already exists` });
    }

    // Resolve teacher accurately from Teacher or User table
    let resolvedTeacherId = classTeacherId || classTeacher || null;
    let resolvedTeacherName = null;

    if (resolvedTeacherId) {
      try {
        const t = await prisma.teacher.findFirst({
          where: { OR: [{ id: resolvedTeacherId }, { userId: resolvedTeacherId }, { employeeId: resolvedTeacherId }, { name: resolvedTeacherId }] }
        });
        if (t) {
          resolvedTeacherId = t.id;
          resolvedTeacherName = t.name;
          await prisma.teacher.update({
            where: { id: t.id },
            data: { assignedClass: cleanStandard, assignedSection: cleanSection }
          }).catch(() => {});
        } else {
          const u = await prisma.user.findFirst({ where: { OR: [{ id: resolvedTeacherId }, { name: resolvedTeacherId }] } });
          if (u) {
            resolvedTeacherName = u.name;
            const tUser = await prisma.teacher.findFirst({ where: { OR: [{ userId: u.id }, { email: u.email }] } });
            if (tUser) {
              resolvedTeacherId = tUser.id;
              await prisma.teacher.update({
                where: { id: tUser.id },
                data: { assignedClass: cleanStandard, assignedSection: cleanSection }
              }).catch(() => {});
            }
          }
        }
      } catch (_) {}
    }

    const created = await prisma.class.create({
      data: {
        standard: cleanStandard,
        section: cleanSection,
        board: cleanBoard,
        classTeacherId: resolvedTeacherId,
        classTeacherName: resolvedTeacherName,
        roomNumber: cleanRoom,
        strength: cleanStrength
      }
    });

    const result = {
      ...created,
      _id: created.id,
      id: created.id,
      board: created.board || 'CBSE',
      classTeacher: resolvedTeacherName ? { _id: resolvedTeacherId, id: resolvedTeacherId, name: resolvedTeacherName } : null,
      subjectTeachers: []
    };

    try {
      cache.delete('master:classes_full');
      cache.delete('master:classes');
    } catch (_) {}

    return res.status(201).json({ status: true, message: `Class ${cleanStandard}-${cleanSection} created successfully!`, data: result });
  } catch (err) {
    console.error('Error creating class:', err);
    return res.status(500).json({ status: false, message: err.message || 'Failed to create class' });
  }
});

router.put('/classes/:id', protect, authorize('admin', 'principal', 'perm:admin_panel'), async (req, res) => {
  try {
    const { id } = req.params;
    const { standard, section, board, classTeacher, classTeacherId, roomNumber, strength } = req.body;

    const existingClass = await prisma.class.findUnique({
      where: { id }
    });

    if (!existingClass) {
      return res.status(404).json({ status: false, message: 'Class not found' });
    }

    const cleanStandard = standard ? standard.trim() : existingClass.standard;
    const cleanSection = section ? section.trim().toUpperCase() : existingClass.section;
    const cleanBoard = board ? board.trim() : (existingClass.board || 'CBSE');
    const cleanStrength = strength !== undefined ? (parseInt(strength) >= 0 ? parseInt(strength) : 0) : existingClass.strength;
    const cleanRoom = roomNumber !== undefined ? (roomNumber ? roomNumber.trim() : null) : existingClass.roomNumber;

    // Check collision if standard or section changed
    if (cleanStandard !== existingClass.standard || cleanSection !== existingClass.section) {
      const collision = await prisma.class.findUnique({
        where: {
          standard_section: {
            standard: cleanStandard,
            section: cleanSection
          }
        }
      });
      if (collision && collision.id !== id) {
        return res.status(400).json({ status: false, message: `Class ${cleanStandard}-${cleanSection} already exists` });
      }
    }

    let inputTeacherId = classTeacherId !== undefined ? classTeacherId : (classTeacher !== undefined ? classTeacher : existingClass.classTeacherId);
    let resolvedTeacherId = null;
    let resolvedTeacherName = null;

    if (inputTeacherId) {
      try {
        const t = await prisma.teacher.findFirst({
          where: { OR: [{ id: inputTeacherId }, { userId: inputTeacherId }, { employeeId: inputTeacherId }, { name: inputTeacherId }] }
        });
        if (t) {
          resolvedTeacherId = t.id;
          resolvedTeacherName = t.name;
          await prisma.teacher.update({
            where: { id: t.id },
            data: { assignedClass: cleanStandard, assignedSection: cleanSection }
          }).catch(() => {});
        } else {
          const u = await prisma.user.findFirst({ where: { OR: [{ id: inputTeacherId }, { name: inputTeacherId }] } });
          if (u) {
            resolvedTeacherName = u.name;
            const tUser = await prisma.teacher.findFirst({ where: { OR: [{ userId: u.id }, { email: u.email }] } });
            if (tUser) {
              resolvedTeacherId = tUser.id;
              await prisma.teacher.update({
                where: { id: tUser.id },
                data: { assignedClass: cleanStandard, assignedSection: cleanSection }
              }).catch(() => {});
            }
          }
        }
      } catch (_) {}
    }

    // If teacher unassigned or changed, clear previous teacher's assignedClass
    if (existingClass.classTeacherId && existingClass.classTeacherId !== resolvedTeacherId) {
      try {
        await prisma.teacher.updateMany({
          where: { id: existingClass.classTeacherId, assignedClass: existingClass.standard, assignedSection: existingClass.section },
          data: { assignedClass: null, assignedSection: null }
        });
      } catch (_) {}
    }

    const updated = await prisma.class.update({
      where: { id },
      data: {
        standard: cleanStandard,
        section: cleanSection,
        board: cleanBoard,
        classTeacherId: resolvedTeacherId,
        classTeacherName: resolvedTeacherName,
        roomNumber: cleanRoom,
        strength: cleanStrength
      }
    });

    const result = {
      ...updated,
      _id: updated.id,
      id: updated.id,
      board: updated.board || 'CBSE',
      classTeacher: resolvedTeacherName ? { _id: resolvedTeacherId, id: resolvedTeacherId, name: resolvedTeacherName } : null
    };

    return res.json({ status: true, message: `Class ${cleanStandard}-${cleanSection} updated successfully!`, data: result });
  } catch (err) {
    console.error('Error updating class:', err);
    return res.status(500).json({ status: false, message: err.message || 'Failed to update class' });
  }
});

router.delete('/classes/:id', protect, authorize('admin', 'principal', 'perm:admin_panel'), async (req, res) => {
  try {
    const { id } = req.params;
    await prisma.class.delete({
      where: { id }
    });
    try {
      cache.delete('master:classes_full');
      cache.delete('master:classes');
    } catch (_) {}
    return res.json({ status: true, message: 'Class deleted successfully' });
  } catch (err) {
    console.error('Error deleting class:', err);
    return res.status(500).json({ status: false, message: err.message || 'Failed to delete class' });
  }
});

// Faculty Adding
router.post('/faculty/teacher', protect, authorize('admin', 'principal', 'perm:admin_panel'), async (req, res) => {
  try {
    const { name, firstName, middleName, lastName, email, phone, role, employeeId, password, qualification, primary_subject, secondary_subject, teacherType, assignedClass, assignedSection } = req.body;
    const expVal = req.body.experience !== undefined ? Number(req.body.experience) || 0 : 0;
    const primSub = primary_subject || req.body.primarySubject || '';
    const secSub = secondary_subject || req.body.secondarySubject || '';
    const isClassTeacher = teacherType === 'Class Teacher' && !!assignedClass;
    const targetClass = isClassTeacher ? assignedClass : null;
    const targetSection = isClassTeacher ? (assignedSection || 'A') : null;

    const empEmail = (email || `faculty${Date.now()}@qelvora.in`).toLowerCase().trim();
    const empName = (firstName || lastName)
      ? [firstName, middleName, lastName].filter(Boolean).join(' ')
      : (name || 'New Faculty');
    const empRole = role || 'teacher';
    const generatedTemp = !password;
    const rawPass = password || `Tmp#${crypto.randomBytes(6).toString('base64url')}`;
    const hashedPassword = await bcrypt.hash(rawPass, 10);

    const { userRecord, teacherRecord, empCode } = await prisma.$transaction(async (tx) => {
      let code = employeeId ? String(employeeId).trim() : '';
      if (!code) {
        let seq = (await tx.teacher.count()) + 1;
        const prefix = empRole.toLowerCase().includes('teacher') ? 'TCH' : 'EMP';
        code = `${prefix}${String(seq).padStart(3, '0')}`;
        while (await tx.teacher.findUnique({ where: { employeeId: code }, select: { id: true } })) {
          seq += 1;
          code = `${prefix}${String(seq).padStart(3, '0')}`;
        }
      }

      const uRec = await tx.user.create({
        data: {
          name: empName,
          email: empEmail,
          phone: phone || null,
          password_hash: hashedPassword,
          plain_password: null,
          role: empRole,
          skip_face: true,
          skip_location: true,
          isActive: true
        }
      });

      const tRec = await tx.teacher.create({
        data: {
          userId: uRec.id,
          employeeId: code,
          name: empName,
          email: empEmail,
          phone: phone || null,
          qualification: qualification || 'N/A',
          designation: empRole.toLowerCase() === 'teacher' ? 'Teacher' : empRole,
          experience: expVal,
          primary_subject: primSub,
          secondary_subject: secSub,
          plain_password: null,
          assignedClass: targetClass,
          assignedSection: targetSection
        }
      });

      if (isClassTeacher && targetClass) {
        await tx.class.updateMany({
          where: { standard: targetClass, section: targetSection },
          data: { classTeacherId: tRec.id, classTeacherName: empName }
        });
      }

      return { userRecord: uRec, teacherRecord: tRec, empCode: code };
    }, { maxWait: 10000, timeout: 20000 });

    if (generatedTemp) {
      markPasswordResetRequired(userRecord.id);
    }

    const createdId = teacherRecord.id;
    const createdUserId = userRecord.id;

    const newEmp = {
      _id: createdId,
      id: createdId,
      userId: createdUserId,
      employeeId: empCode,
      employee_id: empCode,
      name: empName,
      firstName: firstName || '',
      middleName: middleName || '',
      lastName: lastName || '',
      email: empEmail,
      phone: phone || '',
      qualification: qualification || 'N/A',
      experience: expVal,
      primary_subject: primSub,
      secondary_subject: secSub,
      role: empRole,
      status: 'Active',
      skip_face: true,
      skip_location: true,
      is_enabled: true,
      isClassTeacher: isClassTeacher,
      teacherType: isClassTeacher ? 'Class Teacher' : 'Non-Class Teacher',
      assignedClass: targetClass,
      assignedSection: targetSection,
      classTeacherOf: isClassTeacher ? `${targetClass}-${targetSection}` : null
    };

    res.status(201).json({
      status: true,
      message: 'Employee added successfully',
      ...(generatedTemp ? { temporaryPassword: rawPass, mustChangePassword: true } : {}),
      data: newEmp
    });
  } catch (err) {
    res.status(500).json({ status: false, message: err.message });
  }
});

router.post('/faculty/non-teaching', protect, authorize('admin', 'principal', 'perm:admin_panel'), async (req, res) => {
  try {
    const { name, email, phone, role, employeeId } = req.body || {};
    if (!name) return res.status(400).json({ status: false, message: 'Name is required' });
    const count = await prisma.nonTeachingStaff.count().catch(() => 0);
    const empCode = employeeId || `NTS${String(count + 1).padStart(3, '0')}`;
    const created = await prisma.nonTeachingStaff.create({
      data: {
        employeeId: empCode,
        name: String(name).trim(),
        email: email ? String(email).toLowerCase().trim() : null,
        phone: phone || '',
        role: role || 'Support Staff',
        plain_password: null
      }
    });
    res.status(201).json({ status: true, message: 'Staff added successfully', data: formatLegacyId(created) });
  } catch (err) {
    res.status(500).json({ status: false, message: err.message });
  }
});

// POST /api/auth/admin/direct-login (Authenticated Super Admin / Admin Impersonation)
router.post('/auth/admin/direct-login', protect, authorize('admin'), async (req, res) => {
  try {
    if (!isAdminRole(req.user.role) && !req.user.grantAdminPrivilege) {
      return res.status(403).json({ status: false, message: 'Impersonation requires explicit administrator privileges' });
    }
    if (req.user.isImpersonated) {
      return res.status(403).json({ status: false, message: 'Nested impersonation is not permitted from an impersonated session' });
    }

    const { employeeId, userId, email } = req.body || {};
    if (!employeeId && !userId && !email) {
      return res.status(400).json({ status: false, message: 'Target userId, employeeId, or email is required' });
    }

    let dbUser = null;
    if (userId) {
      dbUser = await prisma.user.findUnique({ where: { id: userId } });
    }
    if (!dbUser && employeeId) {
      const teacher = await prisma.teacher.findFirst({
        where: { OR: [{ id: employeeId }, { employeeId }, { userId: employeeId }] },
        include: { user: true }
      });
      if (teacher?.user) {
        dbUser = teacher.user;
      } else {
        dbUser = await prisma.user.findUnique({ where: { id: employeeId } }).catch(() => null);
      }
    }
    if (!dbUser && email) {
      dbUser = await prisma.user.findFirst({
        where: { email: { equals: String(email).trim(), mode: 'insensitive' } }
      });
    }

    if (!dbUser) {
      return res.status(404).json({ status: false, message: 'Target user account not found in database' });
    }

    if (dbUser.isActive === false) {
      return res.status(403).json({ status: false, message: 'Cannot impersonate a disabled or unapproved user account' });
    }

    if (!isAdminRole(req.user.role) && isAdminRole(dbUser.role)) {
      return res.status(403).json({ status: false, message: 'Only primary Administrators may impersonate an Administrator account' });
    }

    const tv = getUserTokenVersion(dbUser.id);
    const token = jwt.sign(
      {
        id: dbUser.id,
        email: dbUser.email,
        role: dbUser.role,
        name: dbUser.name,
        tv,
        iatMs: Date.now(),
        isImpersonated: true,
        impersonatedBy: req.user.id
      },
      getJwtSecret(),
      { expiresIn: '1h' }
    );

    await prisma.securityAuditLog.create({
      data: {
        userOrRole: req.user.email || req.user.id,
        action: 'ADMIN_IMPERSONATION',
        details: `Actor ${req.user.id} (${req.user.role}) impersonated ${dbUser.id} (${dbUser.email}, role=${dbUser.role})`,
        ipAddress: req.ip || null
      }
    }).catch(() => {});

    const safeTarget = {
      id: dbUser.id,
      _id: dbUser.id,
      name: dbUser.name,
      email: dbUser.email,
      role: dbUser.role,
      skip_face: true,
      skip_location: true,
      isImpersonated: true,
      impersonatedBy: req.user.id
    };

    res.json({
      status: true,
      message: `Direct login successful for ${dbUser.name} (1h impersonation session logged)`,
      access_token: token,
      expiresIn: '1h',
      user: safeTarget
    });
  } catch (err) {
    res.status(500).json({ status: false, message: err.message });
  }
});

// -----------------------------------------------------------------
// LESSONS, QUESTION PAPER GENERATION & TOPIC SUMMARY MODULES
// -----------------------------------------------------------------
const LESSONS_CATALOG = {
  'Mathematics': [
    'Real Numbers & Number Systems',
    'Polynomials & Algebraic Expressions',
    'Pair of Linear Equations in Two Variables',
    'Quadratic Equations & Roots Analysis',
    'Arithmetic Progressions & Series',
    'Triangles & Similarity Theorems',
    'Coordinate Geometry & Distance Formulae',
    'Trigonometry & Heights and Distances',
    'Circles, Tangents and Chords',
    'Surface Areas and Volumes of Solids',
    'Statistics & Central Tendency',
    'Probability and Theoretical Distributions'
  ],
  'Physics': [
    'Light: Reflection, Spherical Mirrors & Refraction',
    'The Human Eye and the Colorful World',
    'Electricity, Ohm\'s Law & Resistance in Circuits',
    'Magnetic Effects of Electric Current & Electromagnetism',
    'Sources of Energy & Conventional Non-Renewables',
    'Force, Work, Power & Conservation of Energy',
    'Gravitation and Planetary Motion Laws',
    'Sound, Wave Propagation & Ultrasonic Echoes'
  ],
  'Chemistry': [
    'Chemical Reactions and Balanced Chemical Equations',
    'Acids, Bases, Salts and pH Scale Indicators',
    'Metals and Non-metals: Properties & Metallurgy',
    'Carbon and its Compounds: Covalent Bonding & Functional Groups',
    'Periodic Classification and Periodic Trends',
    'Structure of the Atom & Valence Electrons',
    'Matter in Our Surroundings & Kinetic Molecular Theory'
  ],
  'Biology': [
    'Life Processes: Nutrition, Respiration & Transportation',
    'Control and Coordination: Nervous System & Hormones',
    'How do Organisms Reproduce? Sexual & Asexual Reproduction',
    'Heredity and Evolution: Mendel\'s Laws & Genetics',
    'Our Environment & Ecosystem Energy Flow',
    'Sustainable Management of Natural Resources',
    'Fundamental Unit of Life: Cell Structure and Organelles',
    'Plant and Animal Tissues Specialization'
  ],
  'Science': [
    'Chemical Reactions, Acids & Bases',
    'Life Processes, Cellular Respiration & Genetics',
    'Light, Reflection, Refraction & Human Optics',
    'Electricity, Circuits, Voltage & Current',
    'Magnetic Field Lines & Induced Current'
  ],
  'Social Science': [
    'The Rise of Nationalism in Europe & India',
    'Resources and Development & Land Utilization',
    'Forest and Wildlife Conservation',
    'Water Resources & Multipurpose Projects',
    'Agriculture, Cropping Seasons & Food Security',
    'Minerals and Energy Resources',
    'Federalism, Decentralization & Power Sharing',
    'Gender, Religion, Caste in Democratic Politics',
    'Money and Credit, Commercial Banks & Loans',
    'Globalization and the Modern Indian Economy'
  ],
  'English': [
    'Reading Comprehension & Critical Literary Analysis',
    'Formal Letter Writing, Editorials & Business Inquiries',
    'Analytical Paragraph Writing with Graph Insights',
    'Tenses, Modals, Subject-Verb Concord & Reported Speech',
    'First Flight: Prose & Philosophical Themes',
    'Footprints without Feet: Supplementary Fiction'
  ]
};

// Note: Question Paper Generator, Study Materials & Topic Summary endpoints are handled by dedicated routes
export default router;
