import express from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import XLSX from 'xlsx';
import PDFDocument from 'pdfkit';

import prisma from '../db/prisma.js';
import { protect } from '../middleware/authMiddleware.js';
import { resolveUploadSubdir } from '../db/storagePaths.js';
import {
  VALID_PAYMENT_METHODS,
  normalizeCategoryName,
  parseRupeesToPaise,
  paiseToDecimalString,
  paiseToRupeesNumber,
  paiseSharePercentage,
  serializeExpense,
  serializeCategory,
  findCategoryByAnyId,
  findExpenseByAnyId,
  ensureDefaultCategories,
  getNextExpenseNumber,
  getFinancialYearRange,
  getWeekRange,
  getMonthRange,
  getSchoolBranding
} from '../services/expenseService.js';

const router = express.Router();

// ── File Upload Config for Receipts & Bills ──────────────────────────────────
const uploadDir = resolveUploadSubdir('expenses');

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const cleanName = path.basename(file.originalname, ext).replace(/[^a-zA-Z0-9_-]/g, '_');
    const uniqueSuffix = `${Date.now()}_${Math.round(Math.random() * 1e4)}`;
    cb(null, `receipt_${cleanName}_${uniqueSuffix}${ext}`);
  }
});

const fileFilter = (req, file, cb) => {
  const allowed = ['.pdf', '.jpg', '.jpeg', '.png', '.webp'];
  const ext = path.extname(file.originalname).toLowerCase();
  if (allowed.includes(ext)) {
    cb(null, true);
  } else {
    cb(new Error('Invalid file type. Only PDF, JPG, PNG, and WebP receipts are allowed.'));
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 10 * 1024 * 1024 } // 10MB max
});

const cleanupUploadedFile = (file) => {
  if (file?.path) {
    try {
      if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
    } catch (_) {}
  }
};

const isUniqueConstraintOn = (err, fieldName) => {
  if (!err || err.code !== 'P2002') return false;
  const target = err.meta?.target;
  if (Array.isArray(target)) return target.includes(fieldName);
  return String(target || err.message || '').includes(fieldName);
};

// ── School ID Helper ──────────────────────────────────────────────────────────
// Never trust school IDs supplied by the frontend; derive from authenticated user
const getSchoolId = (req) => {
  return (
    req.user?.schoolId ||
    req.user?.school_id ||
    req.user?.school?.id ||
    'default_school'
  );
};

// Check expense management permission
const checkExpensePermission = (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ success: false, message: 'Authentication required' });
  }

  const role = (req.user.role || '').toLowerCase();
  const permissions = Array.isArray(req.user.permissions) ? req.user.permissions : [];

  const isAllowed =
    role === 'admin' ||
    role === 'super admin' ||
    role === 'principal' ||
    role === 'accountant' ||
    permissions.includes('all') ||
    permissions.includes('expense_management') ||
    permissions.includes('admin_panel');

  if (!isAllowed) {
    return res.status(403).json({
      success: false,
      message: 'You do not have permission to access Expense Management'
    });
  }
  next();
};

// Build reusable Prisma `where` clause for filters
function buildExpenseFilterWhere(schoolId, { search, category, paymentMethod, date, startDate, endDate, month, year } = {}) {
  const where = { schoolId, isDeleted: false };

  if (search && search.trim()) {
    const s = search.trim();
    where.OR = [
      { paidTo: { contains: s, mode: 'insensitive' } },
      { description: { contains: s, mode: 'insensitive' } },
      { referenceNumber: { contains: s, mode: 'insensitive' } },
      { expenseNumber: { contains: s, mode: 'insensitive' } },
      { category: { contains: s, mode: 'insensitive' } }
    ];
  }

  if (category && category !== 'All' && category.trim()) {
    where.category = category.trim();
  }

  if (paymentMethod && paymentMethod !== 'All' && paymentMethod.trim()) {
    where.paymentMethod = paymentMethod.trim();
  }

  if (date) {
    where.dateString = String(date);
  } else if (startDate || endDate) {
    where.date = {};
    if (startDate) where.date.gte = new Date(`${startDate}T00:00:00.000Z`);
    if (endDate) where.date.lte = new Date(`${endDate}T23:59:59.999Z`);
  } else if (month && year) {
    const mRange = getMonthRange(year, month);
    where.date = { gte: mRange.start, lte: mRange.end };
  }

  return where;
}

// Apply auth & permission to all expense endpoints
router.use(protect, checkExpensePermission);

// ─────────────────────────────────────────────────────────────────────────────
// 1. DASHBOARD & ANALYTICS
// ─────────────────────────────────────────────────────────────────────────────
router.get('/dashboard', async (req, res) => {
  try {
    const schoolId = getSchoolId(req);
    await ensureDefaultCategories(schoolId, req.user);

    const now = new Date();
    const todayStr = now.toISOString().slice(0, 10);
    const week = getWeekRange(now);
    const month = getMonthRange(now.getFullYear(), now.getMonth() + 1);
    const fy = getFinancialYearRange(now);
    const sixMonthsAgo = new Date(new Date().setMonth(now.getMonth() - 5, 1));

    const baseWhere = { schoolId, isDeleted: false };

    const [
      todayAgg,
      weekAgg,
      monthAgg,
      fyAgg,
      totalCount,
      categoryGroups,
      trendRows,
      recentRows
    ] = await Promise.all([
      prisma.expense.aggregate({
        where: { ...baseWhere, dateString: todayStr },
        _sum: { amountPaise: true },
        _count: { _all: true }
      }),
      prisma.expense.aggregate({
        where: { ...baseWhere, date: { gte: week.start, lte: week.end } },
        _sum: { amountPaise: true },
        _count: { _all: true }
      }),
      prisma.expense.aggregate({
        where: { ...baseWhere, date: { gte: month.start, lte: month.end } },
        _sum: { amountPaise: true },
        _count: { _all: true }
      }),
      prisma.expense.aggregate({
        where: { ...baseWhere, date: { gte: fy.start, lte: fy.end } },
        _sum: { amountPaise: true },
        _count: { _all: true }
      }),
      prisma.expense.count({ where: baseWhere }),
      prisma.expense.groupBy({
        by: ['category'],
        where: { ...baseWhere, date: { gte: fy.start, lte: fy.end } },
        _sum: { amountPaise: true },
        _count: { _all: true },
        orderBy: { _sum: { amountPaise: 'desc' } }
      }),
      // Explicitly group in UTC to match legacy MongoDB $year/$month behavior
      prisma.$queryRaw`
        SELECT
          EXTRACT(YEAR FROM ("date" AT TIME ZONE 'UTC'))::int AS year,
          EXTRACT(MONTH FROM ("date" AT TIME ZONE 'UTC'))::int AS month,
          COALESCE(SUM("amountPaise"), 0)::bigint AS "totalPaise",
          COUNT(*)::int AS count
        FROM "Expense"
        WHERE "schoolId" = ${schoolId}
          AND "isDeleted" = false
          AND "date" >= ${sixMonthsAgo}
        GROUP BY 1, 2
        ORDER BY 1 ASC, 2 ASC
      `,
      prisma.expense.findMany({
        where: baseWhere,
        orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
        take: 5
      })
    ]);

    const todayPaise = BigInt(todayAgg._sum?.amountPaise ?? 0n);
    const weekPaise = BigInt(weekAgg._sum?.amountPaise ?? 0n);
    const monthPaise = BigInt(monthAgg._sum?.amountPaise ?? 0n);
    const fyPaise = BigInt(fyAgg._sum?.amountPaise ?? 0n);

    const todayTotal = paiseToRupeesNumber(todayPaise);
    const weekTotal = paiseToRupeesNumber(weekPaise);
    const monthTotal = paiseToRupeesNumber(monthPaise);
    const fyTotal = paiseToRupeesNumber(fyPaise);

    const categoryBreakdown = categoryGroups.map((cat) => {
      const catPaise = BigInt(cat._sum?.amountPaise ?? 0n);
      return {
        category: cat.category,
        amount: paiseToRupeesNumber(catPaise),
        count: cat._count?._all || 0,
        percentage: paiseSharePercentage(catPaise, fyPaise)
      };
    });

    const highestCategory = categoryBreakdown.length > 0 ? categoryBreakdown[0] : null;

    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const trendData = (trendRows || []).map((item) => {
      const monthNum = Number(item.month);
      const yearNum = Number(item.year);
      const monthIndex = monthNum - 1;
      const label = `${monthNames[monthIndex] || ''} ${String(yearNum).slice(-2)}`;
      return {
        year: yearNum,
        month: monthNum,
        label,
        amount: paiseToRupeesNumber(BigInt(item.totalPaise ?? 0n)),
        count: Number(item.count || 0)
      };
    });

    res.json({
      success: true,
      data: {
        todayTotal,
        todayCount: todayAgg._count?._all || 0,
        weekTotal,
        weekCount: weekAgg._count?._all || 0,
        monthTotal,
        monthCount: monthAgg._count?._all || 0,
        fyTotal,
        fyLabel: fy.label,
        totalTransactions: totalCount,
        highestCategory,
        categoryBreakdown,
        trendData,
        recentExpenses: recentRows.map(serializeExpense)
      }
    });
  } catch (err) {
    console.error('Error fetching expense dashboard:', err);
    res.status(500).json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. EXPENSE CATEGORIES CRUD
// ─────────────────────────────────────────────────────────────────────────────
router.get('/categories', async (req, res) => {
  try {
    const schoolId = getSchoolId(req);
    await ensureDefaultCategories(schoolId, req.user);

    const includeInactive = req.query.includeInactive === 'true';
    const where = { schoolId };
    if (!includeInactive) where.isActive = true;

    const [categories, stats] = await Promise.all([
      prisma.expenseCategory.findMany({
        where,
        orderBy: { name: 'asc' }
      }),
      prisma.expense.groupBy({
        by: ['category'],
        where: { schoolId, isDeleted: false },
        _sum: { amountPaise: true },
        _count: { _all: true }
      })
    ]);

    const statsMap = {};
    stats.forEach((s) => {
      const catPaise = BigInt(s._sum?.amountPaise ?? 0n);
      statsMap[s.category] = {
        count: s._count?._all || 0,
        totalAmount: paiseToRupeesNumber(catPaise)
      };
    });

    const enriched = categories.map((cat) => ({
      ...serializeCategory(cat),
      expenseCount: statsMap[cat.name]?.count || 0,
      totalSpent: statsMap[cat.name]?.totalAmount || 0
    }));

    res.json({ success: true, data: enriched });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.post('/categories', async (req, res) => {
  try {
    const schoolId = getSchoolId(req);
    const { name, description, color } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ success: false, message: 'Category name is required' });
    }

    const trimmedName = name.trim();
    if (trimmedName.length > 100) {
      return res.status(400).json({ success: false, message: 'Category name cannot exceed 100 characters' });
    }

    const nameNormalized = normalizeCategoryName(trimmedName);
    const existing = await prisma.expenseCategory.findFirst({
      where: { schoolId, nameNormalized }
    });

    if (existing) {
      return res.status(400).json({ success: false, message: `Category "${trimmedName}" already exists` });
    }

    const category = await prisma.expenseCategory.create({
      data: {
        schoolId,
        name: trimmedName,
        nameNormalized,
        description: description?.trim() || '',
        color: color || '#3B82F6',
        isActive: true,
        isDefault: false,
        createdBy: { id: req.user.id || req.user._id, name: req.user.name, role: req.user.role }
      }
    });

    res.status(201).json({
      success: true,
      message: 'Category added successfully',
      data: serializeCategory(category)
    });
  } catch (err) {
    if (isUniqueConstraintOn(err, 'nameNormalized')) {
      return res.status(400).json({
        success: false,
        message: `Category "${String(req.body?.name || '').trim()}" already exists`
      });
    }
    res.status(500).json({ success: false, message: err.message });
  }
});

router.put('/categories/:id', async (req, res) => {
  try {
    const schoolId = getSchoolId(req);
    const { name, description, color, isActive } = req.body;

    const category = await findCategoryByAnyId(schoolId, req.params.id);
    if (!category) {
      return res.status(404).json({ success: false, message: 'Category not found' });
    }

    const oldName = category.name;
    const newName = name !== undefined && String(name).trim() ? String(name).trim() : oldName;
    if (newName.length > 100) {
      return res.status(400).json({ success: false, message: 'Category name cannot exceed 100 characters' });
    }

    const newNormalized = normalizeCategoryName(newName);
    if (newNormalized !== category.nameNormalized) {
      const duplicate = await prisma.expenseCategory.findFirst({
        where: {
          schoolId,
          nameNormalized: newNormalized,
          id: { not: category.id }
        }
      });
      if (duplicate) {
        return res.status(400).json({ success: false, message: `Category "${newName}" already exists` });
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (newName !== oldName) {
        await tx.expense.updateMany({
          where: {
            schoolId,
            OR: [{ categoryId: category.id }, { category: oldName }]
          },
          data: { category: newName, categoryId: category.id }
        });
      }

      return tx.expenseCategory.update({
        where: { id: category.id },
        data: {
          name: newName,
          nameNormalized: newNormalized,
          ...(description !== undefined ? { description: String(description).trim() } : {}),
          ...(color ? { color } : {}),
          ...(isActive !== undefined ? { isActive: Boolean(isActive) } : {}),
          updatedBy: { id: req.user.id || req.user._id, name: req.user.name, role: req.user.role }
        }
      });
    });

    res.json({
      success: true,
      message: 'Category updated successfully',
      data: serializeCategory(updated)
    });
  } catch (err) {
    if (isUniqueConstraintOn(err, 'nameNormalized')) {
      return res.status(400).json({
        success: false,
        message: `Category "${String(req.body?.name || '').trim()}" already exists`
      });
    }
    res.status(500).json({ success: false, message: err.message });
  }
});

router.delete('/categories/:id', async (req, res) => {
  try {
    const schoolId = getSchoolId(req);
    const category = await findCategoryByAnyId(schoolId, req.params.id);
    if (!category) {
      return res.status(404).json({ success: false, message: 'Category not found' });
    }

    const usedCount = await prisma.expense.count({
      where: {
        schoolId,
        isDeleted: false,
        OR: [{ categoryId: category.id }, { category: category.name }]
      }
    });
    if (usedCount > 0) {
      return res.status(400).json({
        success: false,
        message: `Cannot delete category "${category.name}" because it is linked to ${usedCount} expense(s). You can deactivate it instead.`
      });
    }

    await prisma.expenseCategory.delete({ where: { id: category.id } });
    res.json({ success: true, message: 'Category deleted successfully' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. EXPENSES CRUD (LIST, ADD, EDIT, DELETE)
// ─────────────────────────────────────────────────────────────────────────────

// List with search, filtering, sorting, and pagination
router.get('/', async (req, res) => {
  try {
    const schoolId = getSchoolId(req);
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(req.query.limit, 10) || 20));
    const skip = (page - 1) * limit;

    const {
      search,
      category,
      paymentMethod,
      startDate,
      endDate,
      date,
      sortBy = 'date',
      sortOrder = 'desc'
    } = req.query;

    const where = buildExpenseFilterWhere(schoolId, { search, category, paymentMethod, date, startDate, endDate });
    const dir = sortOrder === 'asc' ? 'asc' : 'desc';
    const orderBy = sortBy === 'amount'
      ? [{ amountPaise: dir }, { createdAt: dir }]
      : [{ date: dir }, { createdAt: dir }];

    const [expenses, total, summaryAgg] = await Promise.all([
      prisma.expense.findMany({
        where,
        orderBy,
        skip,
        take: limit
      }),
      prisma.expense.count({ where }),
      prisma.expense.aggregate({
        where,
        _sum: { amountPaise: true },
        _count: { _all: true }
      })
    ]);

    const filteredPaise = BigInt(summaryAgg._sum?.amountPaise ?? 0n);
    const filteredTotal = paiseToRupeesNumber(filteredPaise);

    res.json({
      success: true,
      data: {
        expenses: expenses.map(serializeExpense),
        pagination: {
          total,
          page,
          limit,
          pages: Math.ceil(total / limit) || 1
        },
        summary: {
          filteredTotal,
          count: total
        }
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Add new expense
router.post('/', upload.single('receipt'), async (req, res) => {
  try {
    const schoolId = getSchoolId(req);
    const {
      date,
      category,
      amount,
      paidTo,
      paymentMethod = 'Cash',
      description = '',
      referenceNumber = '',
      academicYear = '2026-2027'
    } = req.body;

    // Backend validation
    if (!category || !category.trim()) {
      cleanupUploadedFile(req.file);
      return res.status(400).json({ success: false, message: 'Expense category is required' });
    }

    const amountPaise = parseRupeesToPaise(amount);
    if (!amountPaise) {
      cleanupUploadedFile(req.file);
      return res.status(400).json({ success: false, message: 'Expense amount must be a positive number greater than 0' });
    }

    if (!paidTo || !paidTo.trim()) {
      cleanupUploadedFile(req.file);
      return res.status(400).json({ success: false, message: 'Paid To / Vendor Name is required' });
    }
    if (paidTo.trim().length > 150) {
      cleanupUploadedFile(req.file);
      return res.status(400).json({ success: false, message: 'Vendor name cannot exceed 150 characters' });
    }

    if (!VALID_PAYMENT_METHODS.includes(paymentMethod)) {
      cleanupUploadedFile(req.file);
      return res.status(400).json({
        success: false,
        message: `Invalid payment method. Must be one of: ${VALID_PAYMENT_METHODS.join(', ')}`
      });
    }

    let expDate = new Date();
    if (date) {
      const parsedDate = new Date(date);
      if (!isNaN(parsedDate.getTime())) {
        expDate = parsedDate;
      }
    }
    const dateString = expDate.toISOString().slice(0, 10);
    const normalizedAmountStr = paiseToDecimalString(amountPaise);
    const normalizedAmountNum = Number(normalizedAmountStr);

    let receiptUrl = '';
    let receiptFileName = '';
    if (req.file) {
      receiptUrl = `/uploads/expenses/${req.file.filename}`;
      receiptFileName = req.file.originalname;
    }

    const trimmedCategory = category.trim();
    const categoryDoc = await prisma.expenseCategory.findFirst({
      where: { schoolId, nameNormalized: normalizeCategoryName(trimmedCategory) },
      select: { id: true }
    });

    const currentUser = {
      id: req.user.id || req.user._id,
      name: req.user.name,
      role: req.user.role
    };

    const initialAudit = {
      action: 'CREATE',
      performedBy: currentUser,
      timestamp: new Date().toISOString(),
      changes: {
        amount: normalizedAmountNum,
        category: trimmedCategory,
        paidTo: paidTo.trim(),
        paymentMethod,
        date: dateString
      },
      notes: 'Expense recorded'
    };

    const yearMonthLock = `${schoolId}:EXP-${expDate.getFullYear()}${String(expDate.getMonth() + 1).padStart(2, '0')}`;
    let created = null;
    let expenseNumber = '';
    const MAX_ATTEMPTS = 12;

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      try {
        created = await prisma.$transaction(async (tx) => {
          // Serialize sequence allocation per school+YYYYMM across concurrent writers
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${yearMonthLock}))`;
          expenseNumber = await getNextExpenseNumber(schoolId, expDate, tx);
          return tx.expense.create({
            data: {
              schoolId,
              expenseNumber,
              date: expDate,
              dateString,
              category: trimmedCategory,
              categoryId: categoryDoc?.id || null,
              amount: normalizedAmountStr,
              amountPaise,
              paidTo: paidTo.trim(),
              paymentMethod,
              description: description?.trim() || '',
              referenceNumber: referenceNumber?.trim() || '',
              receiptUrl,
              receiptFileName,
              academicYear,
              createdBy: currentUser,
              updatedBy: currentUser,
              auditHistory: [initialAudit]
            }
          });
        });
        break;
      } catch (err) {
        if (isUniqueConstraintOn(err, 'expenseNumber') && attempt < MAX_ATTEMPTS - 1) {
          await new Promise((r) => setTimeout(r, 10 + Math.floor(Math.random() * 25)));
          continue;
        }
        throw err;
      }
    }

    res.status(201).json({
      success: true,
      message: `Expense ${expenseNumber} recorded successfully!`,
      data: serializeExpense(created)
    });
  } catch (err) {
    cleanupUploadedFile(req.file);
    console.error('Error adding expense:', err);
    res.status(500).json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. REPORTS: DAILY, WEEKLY, MONTHLY, CUSTOM (Defined before `/:id`)
// ─────────────────────────────────────────────────────────────────────────────

async function generateReportBreakdown(where) {
  const [expenses, categoryTotals, paymentMethodTotals, grandTotalAgg] = await Promise.all([
    prisma.expense.findMany({
      where,
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }]
    }),
    prisma.expense.groupBy({
      by: ['category'],
      where,
      _sum: { amountPaise: true },
      _count: { _all: true },
      orderBy: { _sum: { amountPaise: 'desc' } }
    }),
    prisma.expense.groupBy({
      by: ['paymentMethod'],
      where,
      _sum: { amountPaise: true },
      _count: { _all: true },
      orderBy: { _sum: { amountPaise: 'desc' } }
    }),
    prisma.expense.aggregate({
      where,
      _sum: { amountPaise: true },
      _count: { _all: true }
    })
  ]);

  const grandTotalPaise = BigInt(grandTotalAgg._sum?.amountPaise ?? 0n);
  const grandTotal = paiseToRupeesNumber(grandTotalPaise);

  const categories = categoryTotals.map((c) => {
    const cPaise = BigInt(c._sum?.amountPaise ?? 0n);
    return {
      category: c.category,
      amount: paiseToRupeesNumber(cPaise),
      count: c._count?._all || 0,
      percentage: paiseSharePercentage(cPaise, grandTotalPaise)
    };
  });

  const paymentMethods = paymentMethodTotals.map((p) => {
    const pPaise = BigInt(p._sum?.amountPaise ?? 0n);
    return {
      method: p.paymentMethod,
      amount: paiseToRupeesNumber(pPaise),
      count: p._count?._all || 0,
      percentage: paiseSharePercentage(pPaise, grandTotalPaise)
    };
  });

  return {
    expenses: expenses.map(serializeExpense),
    categories,
    paymentMethods,
    grandTotal,
    totalCount: expenses.length
  };
}

// Daily Report
router.get('/reports/daily', async (req, res) => {
  try {
    const schoolId = getSchoolId(req);
    const dateStr = req.query.date || new Date().toISOString().slice(0, 10);

    const where = {
      schoolId,
      isDeleted: false,
      dateString: dateStr
    };

    const [report, branding] = await Promise.all([
      generateReportBreakdown(where),
      getSchoolBranding()
    ]);

    res.json({
      success: true,
      data: {
        reportType: 'Daily Expense Report',
        date: dateStr,
        periodLabel: new Date(dateStr).toLocaleDateString('en-IN', {
          weekday: 'long',
          year: 'numeric',
          month: 'long',
          day: 'numeric'
        }),
        school: branding,
        ...report
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Weekly Report
router.get('/reports/weekly', async (req, res) => {
  try {
    const schoolId = getSchoolId(req);
    let startDate = req.query.startDate;
    let endDate = req.query.endDate;

    if (!startDate || !endDate) {
      const week = getWeekRange(req.query.date ? new Date(req.query.date) : new Date());
      startDate = week.start.toISOString().slice(0, 10);
      endDate = week.end.toISOString().slice(0, 10);
    }

    const where = {
      schoolId,
      isDeleted: false,
      date: {
        gte: new Date(`${startDate}T00:00:00.000Z`),
        lte: new Date(`${endDate}T23:59:59.999Z`)
      }
    };

    const [report, dailyTotalsAgg, branding] = await Promise.all([
      generateReportBreakdown(where),
      prisma.expense.groupBy({
        by: ['dateString'],
        where,
        _sum: { amountPaise: true },
        _count: { _all: true },
        orderBy: { dateString: 'asc' }
      }),
      getSchoolBranding()
    ]);

    const dailyBreakdown = dailyTotalsAgg.map((d) => ({
      date: d.dateString,
      amount: paiseToRupeesNumber(BigInt(d._sum?.amountPaise ?? 0n)),
      count: d._count?._all || 0,
      dayName: new Date(d.dateString).toLocaleDateString('en-IN', { weekday: 'short' })
    }));

    res.json({
      success: true,
      data: {
        reportType: 'Weekly Expense Report',
        startDate,
        endDate,
        periodLabel: `${new Date(startDate).toLocaleDateString('en-IN', { month: 'short', day: 'numeric' })} - ${new Date(endDate).toLocaleDateString('en-IN', { month: 'short', day: 'numeric', year: 'numeric' })}`,
        school: branding,
        dailyBreakdown,
        ...report
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Monthly Report
router.get('/reports/monthly', async (req, res) => {
  try {
    const schoolId = getSchoolId(req);
    const now = new Date();
    const year = parseInt(req.query.year, 10) || now.getFullYear();
    const month = parseInt(req.query.month, 10) || now.getMonth() + 1;

    const { start, end } = getMonthRange(year, month);

    const where = {
      schoolId,
      isDeleted: false,
      date: { gte: start, lte: end }
    };

    const [report, dailyTotalsAgg, branding] = await Promise.all([
      generateReportBreakdown(where),
      prisma.expense.groupBy({
        by: ['dateString'],
        where,
        _sum: { amountPaise: true },
        _count: { _all: true },
        orderBy: { dateString: 'asc' }
      }),
      getSchoolBranding()
    ]);

    const dailyBreakdown = dailyTotalsAgg.map((d) => ({
      date: d.dateString,
      amount: paiseToRupeesNumber(BigInt(d._sum?.amountPaise ?? 0n)),
      count: d._count?._all || 0
    }));

    const monthNames = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December'
    ];
    const monthLabel = `${monthNames[month - 1]} ${year}`;

    res.json({
      success: true,
      data: {
        reportType: 'Monthly Expense Report',
        year,
        month,
        periodLabel: monthLabel,
        school: branding,
        dailyBreakdown,
        ...report
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Custom Date Range Report
router.get('/reports/custom', async (req, res) => {
  try {
    const schoolId = getSchoolId(req);
    const { startDate, endDate, category, paymentMethod } = req.query;

    const where = buildExpenseFilterWhere(schoolId, { startDate, endDate, category, paymentMethod });
    const [report, branding] = await Promise.all([
      generateReportBreakdown(where),
      getSchoolBranding()
    ]);

    res.json({
      success: true,
      data: {
        reportType: 'Custom Expense Report',
        startDate: startDate || 'All Time',
        endDate: endDate || 'Present',
        periodLabel: `${startDate || 'All Time'} to ${endDate || 'Present'}`,
        school: branding,
        ...report
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 5. DOWNLOAD & EXPORT (EXCEL & PDF)
// ─────────────────────────────────────────────────────────────────────────────

// Export to Excel (.xlsx)
router.get('/export/excel', async (req, res) => {
  try {
    const schoolId = getSchoolId(req);
    const { date, startDate, endDate, month, year, category, paymentMethod } = req.query;

    const where = buildExpenseFilterWhere(schoolId, { date, startDate, endDate, month, year, category, paymentMethod });
    const [report, branding] = await Promise.all([
      generateReportBreakdown(where),
      getSchoolBranding()
    ]);

    const txRows = report.expenses.map((exp, idx) => ({
      'S.No': idx + 1,
      'Expense #': exp.expenseNumber,
      'Date': exp.dateString,
      'Category': exp.category,
      'Paid To / Vendor': exp.paidTo,
      'Payment Method': exp.paymentMethod,
      'Amount (₹)': exp.amount,
      'Ref / Bill No': exp.referenceNumber || '-',
      'Description / Purpose': exp.description || '-',
      'Recorded By': exp.createdBy?.name || '-'
    }));

    txRows.push({
      'S.No': '',
      'Expense #': '',
      'Date': '',
      'Category': '',
      'Paid To / Vendor': '',
      'Payment Method': 'GRAND TOTAL',
      'Amount (₹)': report.grandTotal,
      'Ref / Bill No': '',
      'Description / Purpose': '',
      'Recorded By': ''
    });

    const catRows = report.categories.map((c, idx) => ({
      'S.No': idx + 1,
      'Expense Category': c.category,
      'Transactions': c.count,
      'Total Amount (₹)': c.amount,
      'Share (%)': `${c.percentage}%`
    }));

    const pmRows = report.paymentMethods.map((p, idx) => ({
      'S.No': idx + 1,
      'Payment Method': p.method,
      'Transactions': p.count,
      'Total Amount (₹)': p.amount,
      'Share (%)': `${p.percentage}%`
    }));

    const workbook = XLSX.utils.book_new();
    const wsTx = XLSX.utils.json_to_sheet(txRows);
    const wsCat = XLSX.utils.json_to_sheet(catRows);
    const wsPm = XLSX.utils.json_to_sheet(pmRows);

    const setColWidths = (ws, rows) => {
      if (!rows.length) return;
      const keys = Object.keys(rows[0]);
      ws['!cols'] = keys.map((k) => ({
        wch: Math.max(k.length, ...rows.map((r) => String(r[k] || '').length)) + 4
      }));
    };

    setColWidths(wsTx, txRows);
    setColWidths(wsCat, catRows);
    setColWidths(wsPm, pmRows);

    XLSX.utils.book_append_sheet(workbook, wsTx, 'Expense Transactions');
    XLSX.utils.book_append_sheet(workbook, wsCat, 'Category Breakdown');
    XLSX.utils.book_append_sheet(workbook, wsPm, 'Payment Methods');

    const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
    const filename = `Expense_Report_${branding.schoolName.replace(/[^a-zA-Z0-9]/g, '_')}_${Date.now()}.xlsx`;

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  } catch (err) {
    console.error('Excel export error:', err);
    res.status(500).json({ success: false, message: err.message });
  }
});

// Download PDF Report
router.get('/export/pdf', async (req, res) => {
  try {
    const schoolId = getSchoolId(req);
    const { date, startDate, endDate, month, year, category, paymentMethod } = req.query;

    const where = buildExpenseFilterWhere(schoolId, { date, startDate, endDate, month, year, category, paymentMethod });
    let periodText = 'All Expenses';
    if (date) {
      periodText = `Date: ${date}`;
    } else if (startDate || endDate) {
      periodText = `Period: ${startDate || 'Start'} to ${endDate || 'End'}`;
    } else if (month && year) {
      const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
      periodText = `Month: ${monthNames[parseInt(month, 10) - 1]} ${year}`;
    }

    const [report, branding] = await Promise.all([
      generateReportBreakdown(where),
      getSchoolBranding()
    ]);

    const doc = new PDFDocument({ margin: 40, size: 'A4' });
    const filename = `Expense_Report_${Date.now()}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

    doc.pipe(res);

    doc.fillColor('#0F172A').fontSize(18).font('Helvetica-Bold').text(branding.schoolName, { align: 'center' });
    if (branding.logoSubtext) {
      doc.fillColor('#64748B').fontSize(10).font('Helvetica').text(branding.logoSubtext, { align: 'center' });
    }
    doc.moveDown(0.5);

    doc.fillColor('#1E293B').fontSize(14).font('Helvetica-Bold').text('SCHOOL EXPENSE MANAGEMENT REPORT', { align: 'center' });
    doc.fillColor('#475569').fontSize(10).font('Helvetica').text(periodText, { align: 'center' });
    doc.text(`Generated on: ${new Date().toLocaleString('en-IN')}`, { align: 'center' });
    doc.moveDown(1);

    doc.strokeColor('#E2E8F0').lineWidth(1).moveTo(40, doc.y).lineTo(555, doc.y).stroke();
    doc.moveDown(1);

    doc.rect(40, doc.y, 515, 50).fillAndStroke('#F8FAFC', '#E2E8F0');
    const boxY = doc.y + 12;
    doc.fillColor('#64748B').fontSize(9).font('Helvetica').text('TOTAL EXPENSES', 60, boxY);
    doc.fillColor('#0F172A').fontSize(16).font('Helvetica-Bold').text(`Rs. ${report.grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`, 60, boxY + 14);

    doc.fillColor('#64748B').fontSize(9).font('Helvetica').text('TRANSACTIONS', 240, boxY);
    doc.fillColor('#0F172A').fontSize(16).font('Helvetica-Bold').text(String(report.totalCount), 240, boxY + 14);

    doc.fillColor('#64748B').fontSize(9).font('Helvetica').text('CATEGORIES ACTIVE', 400, boxY);
    doc.fillColor('#0F172A').fontSize(16).font('Helvetica-Bold').text(String(report.categories.length), 400, boxY + 14);

    doc.y = boxY + 45;
    doc.moveDown(1);

    doc.fillColor('#0F172A').fontSize(11).font('Helvetica-Bold').text('Top Expense Categories Breakdown');
    doc.moveDown(0.5);

    report.categories.slice(0, 8).forEach((cat) => {
      doc.fillColor('#334155').fontSize(9).font('Helvetica').text(`${cat.category} (${cat.count} txns, ${cat.percentage}%): Rs. ${cat.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`);
    });

    doc.moveDown(1);
    doc.fillColor('#0F172A').fontSize(11).font('Helvetica-Bold').text('Recent Expense Records');
    doc.moveDown(0.5);

    const tableTop = doc.y;
    doc.rect(40, tableTop, 515, 20).fill('#F1F5F9');
    doc.fillColor('#0F172A').fontSize(8).font('Helvetica-Bold');
    doc.text('Date', 45, tableTop + 5);
    doc.text('Category', 110, tableTop + 5);
    doc.text('Paid To / Vendor', 210, tableTop + 5);
    doc.text('Payment', 350, tableTop + 5);
    doc.text('Amount (Rs.)', 470, tableTop + 5, { align: 'right', width: 80 });

    let rowY = tableTop + 22;
    doc.font('Helvetica').fontSize(8).fillColor('#334155');

    report.expenses.slice(0, 30).forEach((exp, i) => {
      if (rowY > 750) {
        doc.addPage();
        rowY = 40;
      }
      if (i % 2 === 1) {
        doc.rect(40, rowY - 2, 515, 16).fill('#F8FAFC');
      }
      doc.fillColor('#334155');
      doc.text(exp.dateString, 45, rowY);
      doc.text(exp.category.slice(0, 18), 110, rowY);
      doc.text((exp.paidTo || '').slice(0, 25), 210, rowY);
      doc.text(exp.paymentMethod, 350, rowY);
      doc.text(exp.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 }), 470, rowY, { align: 'right', width: 80 });
      rowY += 16;
    });

    doc.rect(40, rowY, 515, 20).fill('#E2E8F0');
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(9);
    doc.text('GRAND TOTAL', 45, rowY + 5);
    doc.text(`Rs. ${report.grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`, 470, rowY + 5, { align: 'right', width: 80 });

    doc.fontSize(8).fillColor('#94A3B8').text(
      'Qelvora School ERP — Simple, Accurate & Audit-Ready Expense Management System',
      40,
      800,
      { align: 'center', width: 515 }
    );

    doc.end();
  } catch (err) {
    console.error('PDF export error:', err);
    res.status(500).json({ success: false, message: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 6. SINGLE EXPENSE OPERATIONS (`/:id` kept after `/reports/*` & `/export/*`)
// ─────────────────────────────────────────────────────────────────────────────

// Single expense detail with full audit history
router.get('/:id', async (req, res) => {
  try {
    const schoolId = getSchoolId(req);
    const expense = await findExpenseByAnyId(schoolId, req.params.id, { includeDeleted: true });

    if (!expense) {
      return res.status(404).json({ success: false, message: 'Expense not found' });
    }

    res.json({ success: true, data: serializeExpense(expense) });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Edit expense with audit history
router.put('/:id', upload.single('receipt'), async (req, res) => {
  try {
    const schoolId = getSchoolId(req);
    const expense = await findExpenseByAnyId(schoolId, req.params.id, { includeDeleted: false });

    if (!expense) {
      cleanupUploadedFile(req.file);
      return res.status(404).json({ success: false, message: 'Expense not found or has been deleted' });
    }

    const {
      date,
      category,
      amount,
      paidTo,
      paymentMethod,
      description,
      referenceNumber,
      editReason
    } = req.body;

    const changes = {};
    const updateData = {};
    const oldPaise = BigInt(expense.amountPaise ?? 0n);

    if (amount !== undefined) {
      const newPaise = parseRupeesToPaise(amount);
      if (!newPaise) {
        cleanupUploadedFile(req.file);
        return res.status(400).json({ success: false, message: 'Expense amount must be a positive number greater than 0' });
      }
      if (newPaise !== oldPaise) {
        changes.amount = { from: paiseToRupeesNumber(oldPaise), to: paiseToRupeesNumber(newPaise) };
        updateData.amountPaise = newPaise;
        updateData.amount = paiseToDecimalString(newPaise);
      }
    }

    if (category && category.trim() !== expense.category) {
      const trimmedCategory = category.trim();
      changes.category = { from: expense.category, to: trimmedCategory };
      updateData.category = trimmedCategory;
      const catDoc = await prisma.expenseCategory.findFirst({
        where: { schoolId, nameNormalized: normalizeCategoryName(trimmedCategory) },
        select: { id: true }
      });
      updateData.categoryId = catDoc?.id || null;
    }

    if (paidTo !== undefined) {
      const trimmedPaidTo = String(paidTo).trim();
      if (!trimmedPaidTo) {
        cleanupUploadedFile(req.file);
        return res.status(400).json({ success: false, message: 'Paid To / Vendor Name is required' });
      }
      if (trimmedPaidTo.length > 150) {
        cleanupUploadedFile(req.file);
        return res.status(400).json({ success: false, message: 'Vendor name cannot exceed 150 characters' });
      }
      if (trimmedPaidTo !== expense.paidTo) {
        changes.paidTo = { from: expense.paidTo, to: trimmedPaidTo };
        updateData.paidTo = trimmedPaidTo;
      }
    }

    if (paymentMethod !== undefined) {
      if (!VALID_PAYMENT_METHODS.includes(paymentMethod)) {
        cleanupUploadedFile(req.file);
        return res.status(400).json({
          success: false,
          message: `Invalid payment method. Must be one of: ${VALID_PAYMENT_METHODS.join(', ')}`
        });
      }
      if (paymentMethod !== expense.paymentMethod) {
        changes.paymentMethod = { from: expense.paymentMethod, to: paymentMethod };
        updateData.paymentMethod = paymentMethod;
      }
    }

    if (description !== undefined && String(description).trim() !== expense.description) {
      const trimmedDesc = String(description).trim();
      changes.description = { from: expense.description, to: trimmedDesc };
      updateData.description = trimmedDesc;
    }

    if (referenceNumber !== undefined && String(referenceNumber).trim() !== expense.referenceNumber) {
      const trimmedRef = String(referenceNumber).trim();
      changes.referenceNumber = { from: expense.referenceNumber, to: trimmedRef };
      updateData.referenceNumber = trimmedRef;
    }

    if (date) {
      const parsedDate = new Date(date);
      if (!isNaN(parsedDate.getTime())) {
        const newDateStr = parsedDate.toISOString().slice(0, 10);
        if (newDateStr !== expense.dateString) {
          changes.date = { from: expense.dateString, to: newDateStr };
          updateData.date = parsedDate;
          updateData.dateString = newDateStr;
        }
      }
    }

    if (req.file) {
      const newUrl = `/uploads/expenses/${req.file.filename}`;
      changes.receipt = { from: expense.receiptFileName || 'None', to: req.file.originalname };
      updateData.receiptUrl = newUrl;
      updateData.receiptFileName = req.file.originalname;
    }

    const currentUser = {
      id: req.user.id || req.user._id,
      name: req.user.name,
      role: req.user.role
    };

    let resultRecord = expense;
    if (Object.keys(changes).length > 0) {
      const prevHistory = Array.isArray(expense.auditHistory) ? expense.auditHistory : [];
      updateData.updatedBy = currentUser;
      updateData.auditHistory = [
        ...prevHistory,
        {
          action: 'UPDATE',
          performedBy: currentUser,
          timestamp: new Date().toISOString(),
          changes,
          notes: editReason?.trim() || 'Expense details updated'
        }
      ];

      resultRecord = await prisma.expense.update({
        where: { id: expense.id },
        data: updateData
      });
    }

    res.json({
      success: true,
      message: 'Expense updated successfully',
      data: serializeExpense(resultRecord)
    });
  } catch (err) {
    cleanupUploadedFile(req.file);
    res.status(500).json({ success: false, message: err.message });
  }
});

// Soft delete with audit log
router.delete('/:id', async (req, res) => {
  try {
    const schoolId = getSchoolId(req);
    const expense = await findExpenseByAnyId(schoolId, req.params.id, { includeDeleted: false });

    if (!expense) {
      return res.status(404).json({ success: false, message: 'Expense not found' });
    }

    const currentUser = {
      id: req.user.id || req.user._id,
      name: req.user.name,
      role: req.user.role
    };

    const prevHistory = Array.isArray(expense.auditHistory) ? expense.auditHistory : [];

    await prisma.expense.update({
      where: { id: expense.id },
      data: {
        isDeleted: true,
        deletedAt: new Date(),
        deletedBy: currentUser,
        auditHistory: [
          ...prevHistory,
          {
            action: 'DELETE',
            performedBy: currentUser,
            timestamp: new Date().toISOString(),
            changes: { isDeleted: true },
            notes: req.body?.reason?.trim() || 'Expense deleted'
          }
        ]
      }
    });

    res.json({ success: true, message: `Expense ${expense.expenseNumber} deleted successfully` });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

export default router;
