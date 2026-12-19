import prisma, { formatLegacyId } from '../db/prisma.js';

export const DEFAULT_EXPENSE_CATEGORIES = [
  { name: 'Staff Salary', color: '#4F46E5', description: 'Salaries and wages for teaching and non-teaching staff' },
  { name: 'Electricity Bill', color: '#EAB308', description: 'Monthly electricity and power utility bills' },
  { name: 'Water Bill', color: '#06B6D4', description: 'Water supply, tankers, and utility charges' },
  { name: 'Internet Bill', color: '#3B82F6', description: 'Broadband, Wi-Fi, and telecommunications' },
  { name: 'School Rent', color: '#8B5CF6', description: 'Building and campus rental or lease expenses' },
  { name: 'Transport', color: '#F97316', description: 'School bus leases, route charges, and vehicle permits' },
  { name: 'Fuel', color: '#EF4444', description: 'Diesel and petrol for school buses and generator' },
  { name: 'Stationery', color: '#10B981', description: 'Paper, registers, pens, markers, and office supplies' },
  { name: 'Books', color: '#6366F1', description: 'Library books, textbooks, syllabus materials, and journals' },
  { name: 'Classroom Materials', color: '#14B8A6', description: 'Blackboards, charts, science kits, and classroom aids' },
  { name: 'Building Maintenance', color: '#F59E0B', description: 'Painting, masonry, plumbing, and structural upkeep' },
  { name: 'Cleaning', color: '#0D9488', description: 'Sanitization, cleaning supplies, and housekeeping' },
  { name: 'Security', color: '#475569', description: 'Security guards, surveillance, and safety services' },
  { name: 'Food and Canteen', color: '#EC4899', description: 'Midday meals, staff refreshments, and canteen inventory' },
  { name: 'Printing', color: '#64748B', description: 'Exam question papers, circulars, ID cards, and diary printing' },
  { name: 'Software and Technology', color: '#2563EB', description: 'Software subscriptions, computer lab, domain, and IT maintenance' },
  { name: 'Marketing', color: '#D97706', description: 'Banners, pamphlets, digital ads, and admission promotions' },
  { name: 'Events and Functions', color: '#9333EA', description: 'Annual day, sports day, celebrations, and certificates' },
  { name: 'Repairs', color: '#DC2626', description: 'Furniture, electrical repairs, and equipment servicing' },
  { name: 'Other Expenses', color: '#6B7280', description: 'Miscellaneous and daily contingency expenses' }
];

export const VALID_PAYMENT_METHODS = ['Cash', 'UPI', 'Bank Transfer', 'Cheque', 'Other'];

/**
 * Normalize category name for case-insensitive uniqueness inside a school.
 */
export function normalizeCategoryName(name) {
  return String(name || '').trim().toLowerCase();
}

/**
 * Convert a rupee string or number into exact integer BigInt paise without binary float drift.
 * Returns null if input is missing, malformed, or <= 0.
 */
export function parseRupeesToPaise(raw) {
  if (raw === undefined || raw === null) return null;
  let str = typeof raw === 'number'
    ? (Number.isFinite(raw) ? raw.toString() : '')
    : String(raw).trim();

  if (!str) return null;
  // Normalize scientific notation if produced by large JS numbers
  if (/^[+-]?\d+(\.\d+)?[eE][+-]?\d+$/.test(str)) {
    const num = Number(str);
    if (!Number.isFinite(num) || num <= 0) return null;
    str = num.toFixed(2);
  }

  if (str.startsWith('-')) return null;
  if (str.startsWith('+')) str = str.slice(1);
  if (!/^\d+(\.\d+)?$/.test(str)) return null;

  const [wholeRaw, fracRaw = ''] = str.split('.');
  const padded = fracRaw.padEnd(3, '0');
  const twoDigits = padded.slice(0, 2);
  const thirdDigit = padded.charCodeAt(2) - 48;

  let paise = BigInt(wholeRaw) * 100n + BigInt(twoDigits);
  if (thirdDigit >= 5) {
    paise += 1n;
  }

  return paise > 0n ? paise : null;
}

/**
 * Format exact BigInt paise to canonical 2-decimal rupee string (for Prisma Decimal storage).
 */
export function paiseToDecimalString(paiseBigInt) {
  const p = BigInt(paiseBigInt ?? 0n);
  const sign = p < 0n ? '-' : '';
  const abs = p < 0n ? -p : p;
  const whole = abs / 100n;
  const frac = String(abs % 100n).padStart(2, '0');
  return `${sign}${whole}.${frac}`;
}

/**
 * Convert BigInt paise to exact JS rupee number (for API response parity).
 */
export function paiseToRupeesNumber(paiseBigInt) {
  return Number(paiseToDecimalString(paiseBigInt));
}

/**
 * Safely convert BigInt paise to JSON-safe integer (or string if > MAX_SAFE_INTEGER).
 */
export function bigIntToJsonSafe(val) {
  if (val === null || val === undefined) return 0;
  const b = BigInt(val);
  if (b <= BigInt(Number.MAX_SAFE_INTEGER) && b >= BigInt(Number.MIN_SAFE_INTEGER)) {
    return Number(b);
  }
  return b.toString();
}

/**
 * Compute integer-safe percentage with 1 decimal place using paise only.
 */
export function paiseSharePercentage(partPaise, totalPaise) {
  const part = BigInt(partPaise ?? 0n);
  const total = BigInt(totalPaise ?? 0n);
  if (total <= 0n || part <= 0n) return 0;
  const tenths = (part * 2000n + total) / (2n * total);
  return Number(tenths) / 10;
}

/**
 * Serialize a Prisma Expense record for API responses (attaching `_id` and converting BigInt/Decimal).
 */
export function serializeExpense(row) {
  if (!row) return row;
  const paise = BigInt(row.amountPaise ?? 0n);
  const formatted = formatLegacyId({
    ...row,
    amountPaise: bigIntToJsonSafe(paise),
    amount: paiseToRupeesNumber(paise),
    auditHistory: Array.isArray(row.auditHistory) ? row.auditHistory : []
  });
  return formatted;
}

/**
 * Serialize a Prisma ExpenseCategory record for API responses (attaching `_id`).
 */
export function serializeCategory(cat) {
  if (!cat) return cat;
  return formatLegacyId({ ...cat });
}

/**
 * Lookup ExpenseCategory by either PostgreSQL UUID `id` or `legacyMongoId`.
 */
export async function findCategoryByAnyId(schoolId, rawId, db = prisma) {
  if (!rawId) return null;
  return db.expenseCategory.findFirst({
    where: {
      schoolId,
      OR: [{ id: rawId }, { legacyMongoId: rawId }]
    }
  });
}

/**
 * Lookup Expense by either PostgreSQL UUID `id` or `legacyMongoId`.
 */
export async function findExpenseByAnyId(schoolId, rawId, { includeDeleted = true, db = prisma } = {}) {
  if (!rawId) return null;
  return db.expense.findFirst({
    where: {
      schoolId,
      ...(includeDeleted ? {} : { isDeleted: false }),
      OR: [{ id: rawId }, { legacyMongoId: rawId }]
    }
  });
}

/**
 * Ensures default categories are seeded for the school if none exist.
 */
export async function ensureDefaultCategories(schoolId, user = null, db = prisma) {
  try {
    const count = await db.expenseCategory.count({ where: { schoolId } });
    if (count === 0) {
      const actor = user
        ? { id: user.id || user._id, name: user.name, role: user.role }
        : { id: 'system', name: 'System', role: 'system' };
      const docs = DEFAULT_EXPENSE_CATEGORIES.map((cat) => ({
        schoolId,
        name: cat.name,
        nameNormalized: normalizeCategoryName(cat.name),
        color: cat.color,
        description: cat.description,
        isDefault: true,
        isActive: true,
        createdBy: actor
      }));
      await db.expenseCategory.createMany({ data: docs, skipDuplicates: true });
      console.log(`✅ Seeded ${docs.length} default expense categories for school [${schoolId}]`);
    }
  } catch (err) {
    console.warn(`Category seed notice for [${schoolId}]:`, err.message);
  }
}

/**
 * Generate sequential human-readable expense number per school: EXP-YYYYMM-0001
 * Uses length-aware descending sort so sequences > 9999 never sort incorrectly.
 */
export async function getNextExpenseNumber(schoolId, date, db = prisma) {
  const d = date ? new Date(date) : new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const prefix = `EXP-${year}${month}`;
  const likePattern = `${prefix}-%`;

  const rows = await db.$queryRaw`
    SELECT "expenseNumber"
    FROM "Expense"
    WHERE "schoolId" = ${schoolId}
      AND "expenseNumber" LIKE ${likePattern}
    ORDER BY length("expenseNumber") DESC, "expenseNumber" DESC
    LIMIT 1
  `;

  let seq = 1;
  const latest = rows?.[0];
  if (latest && latest.expenseNumber) {
    const parts = String(latest.expenseNumber).split('-');
    if (parts.length === 3) {
      const parsedSeq = parseInt(parts[2], 10);
      if (!isNaN(parsedSeq)) seq = parsedSeq + 1;
    }
  }

  return `${prefix}-${String(seq).padStart(4, '0')}`;
}

/**
 * Calculate Indian Financial Year boundaries (April 1 to March 31)
 */
export function getFinancialYearRange(currentDate = new Date()) {
  const d = new Date(currentDate);
  const currentYear = d.getFullYear();
  const currentMonth = d.getMonth(); // 0-indexed (0 = Jan, 3 = April)

  let startYear = currentYear;
  let endYear = currentYear + 1;

  if (currentMonth < 3) {
    startYear = currentYear - 1;
    endYear = currentYear;
  }

  const start = new Date(Date.UTC(startYear, 3, 1, 0, 0, 0));
  const end = new Date(Date.UTC(endYear, 2, 31, 23, 59, 59, 999));
  const label = `FY ${startYear}-${endYear.toString().slice(-2)}`;

  return { start, end, label, startYear, endYear };
}

/**
 * Calculate Week Range (Monday to Sunday)
 */
export function getWeekRange(dateInput = new Date()) {
  const d = new Date(dateInput);
  const day = d.getDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;

  const monday = new Date(d);
  monday.setDate(d.getDate() + diffToMonday);
  monday.setHours(0, 0, 0, 0);

  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  sunday.setHours(23, 59, 59, 999);

  return { start: monday, end: sunday };
}

/**
 * Calculate Month Range
 */
export function getMonthRange(year, month) {
  const y = parseInt(year, 10);
  const m = parseInt(month, 10) - 1;
  const start = new Date(Date.UTC(y, m, 1, 0, 0, 0));
  const end = new Date(Date.UTC(y, m + 1, 0, 23, 59, 59, 999));
  return { start, end };
}

/**
 * Retrieve School Profile / Branding
 */
export async function getSchoolBranding() {
  try {
    const settings = await prisma.schoolSettings.findFirst();
    return {
      schoolName: settings?.schoolName || 'Qelvora School CRM',
      schoolLogo: settings?.schoolLogo || '',
      logoSubtext: settings?.logoSubtext || 'Empowering Educational Excellence',
      schoolAddress: settings?.address || settings?.city || '',
      schoolPhone: settings?.phone || '',
      schoolEmail: settings?.email || ''
    };
  } catch (_) {
    return {
      schoolName: 'Qelvora School CRM',
      schoolLogo: '',
      logoSubtext: 'Empowering Educational Excellence'
    };
  }
}
