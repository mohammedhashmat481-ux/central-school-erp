/**
 * QELVORA School ERP — Idempotent Expense (MongoDB Export JSON -> PostgreSQL) Migration & Reconciliation CLI
 *
 * Usage:
 *   node scripts/migrate_mongo_to_postgres.js --dir <export_dir> [--dry-run] [--apply] [--verify-only]
 *
 * Expects exported JSON arrays from MongoDB (e.g. via mongoexport --jsonArray):
 *   <export_dir>/expensecategories.json
 *   <export_dir>/expenses.json
 * Or a combined object file via --input <file.json> containing { expensecategories: [], expenses: [] }.
 *
 * Safe by default: runs in --dry-run mode unless --apply is explicitly passed.
 */

import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath, pathToFileURL } from 'url';
import prisma from '../src/db/prisma.js';
import {
  normalizeCategoryName,
  parseRupeesToPaise,
  paiseToDecimalString,
  VALID_PAYMENT_METHODS
} from '../src/services/expenseService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../.env') });

export function extractMongoId(val) {
  if (!val) return null;
  if (typeof val === 'string') return val.trim() || null;
  if (typeof val === 'object' && typeof val.$oid === 'string') return val.$oid.trim() || null;
  return String(val).trim() || null;
}

export function extractMongoDate(val, fallback = new Date()) {
  if (!val) return fallback;
  if (val instanceof Date) return isNaN(val.getTime()) ? fallback : val;
  if (typeof val === 'object' && val.$date) {
    const d = new Date(typeof val.$date === 'object' && val.$date.$numberLong ? Number(val.$date.$numberLong) : val.$date);
    return isNaN(d.getTime()) ? fallback : d;
  }
  const d = new Date(val);
  return isNaN(d.getTime()) ? fallback : d;
}

export function extractMongoNumber(val) {
  if (val === undefined || val === null) return null;
  if (typeof val === 'object' && val.$numberLong !== undefined) return val.$numberLong;
  if (typeof val === 'object' && val.$numberInt !== undefined) return val.$numberInt;
  if (typeof val === 'object' && val.$numberDecimal !== undefined) return val.$numberDecimal;
  return val;
}

export function resolveSourcePaise(doc) {
  const rawPaise = extractMongoNumber(doc.amountPaise);
  if (rawPaise !== null && rawPaise !== undefined && String(rawPaise).trim() !== '') {
    const str = String(rawPaise).trim();
    if (/^\d+$/.test(str) && BigInt(str) > 0n) {
      return BigInt(str);
    }
  }
  const rawAmount = extractMongoNumber(doc.amount);
  return parseRupeesToPaise(rawAmount);
}

/**
 * Validate and normalize exported MongoDB categories and expenses without touching the DB.
 */
export function validateExportPayload(rawCategories = [], rawExpenses = []) {
  const errors = [];
  const warnings = [];
  const normalizedCategories = [];
  const seenCatKeys = new Set();

  for (let i = 0; i < rawCategories.length; i++) {
    const c = rawCategories[i] || {};
    const legacyMongoId = extractMongoId(c._id);
    const schoolId = String(c.schoolId || 'default_school').trim() || 'default_school';
    const name = String(c.name || '').trim();
    if (!name) {
      errors.push(`Category[${i}] (${legacyMongoId || 'no-id'}): missing category name`);
      continue;
    }
    const nameNormalized = normalizeCategoryName(name);
    const catKey = `${schoolId}::${nameNormalized}`;
    if (seenCatKeys.has(catKey)) {
      errors.push(`Category[${i}] (${legacyMongoId || name}): duplicate case-insensitive category "${name}" for school "${schoolId}"`);
      continue;
    }
    seenCatKeys.add(catKey);
    normalizedCategories.push({
      legacyMongoId,
      schoolId,
      name,
      nameNormalized,
      description: String(c.description || '').trim(),
      color: String(c.color || '#3B82F6').trim(),
      isActive: c.isActive !== undefined ? Boolean(c.isActive) : true,
      isDefault: Boolean(c.isDefault),
      createdBy: c.createdBy || null,
      updatedBy: c.updatedBy || null,
      createdAt: extractMongoDate(c.createdAt),
      updatedAt: extractMongoDate(c.updatedAt)
    });
  }

  const normalizedExpenses = [];
  const seenExpenseNumbers = new Set();
  let sourceActiveCount = 0;
  let sourceDeletedCount = 0;
  let sourceActivePaiseSum = 0n;

  for (let i = 0; i < rawExpenses.length; i++) {
    const e = rawExpenses[i] || {};
    const legacyMongoId = extractMongoId(e._id);
    const schoolId = String(e.schoolId || 'default_school').trim() || 'default_school';
    const expenseNumber = String(e.expenseNumber || '').trim();
    const category = String(e.category || '').trim();
    const paidTo = String(e.paidTo || '').trim();
    const paymentMethod = VALID_PAYMENT_METHODS.includes(e.paymentMethod) ? e.paymentMethod : 'Other';

    if (!expenseNumber) {
      errors.push(`Expense[${i}] (${legacyMongoId || 'no-id'}): missing expenseNumber`);
      continue;
    }
    const expKey = `${schoolId}::${expenseNumber}`;
    if (seenExpenseNumbers.has(expKey)) {
      errors.push(`Expense[${i}] (${legacyMongoId || expenseNumber}): duplicate expenseNumber "${expenseNumber}"`);
      continue;
    }
    seenExpenseNumbers.add(expKey);

    if (!category) {
      errors.push(`Expense[${i}] (${expenseNumber}): missing category`);
      continue;
    }
    if (!paidTo) {
      errors.push(`Expense[${i}] (${expenseNumber}): missing paidTo`);
      continue;
    }

    const amountPaise = resolveSourcePaise(e);
    if (!amountPaise || amountPaise <= 0n) {
      errors.push(`Expense[${i}] (${expenseNumber}): invalid amount/amountPaise`);
      continue;
    }

    const date = extractMongoDate(e.date);
    const dateString = String(e.dateString || '').trim() || date.toISOString().slice(0, 10);
    const isDeleted = Boolean(e.isDeleted);

    if (e.paymentMethod && !VALID_PAYMENT_METHODS.includes(e.paymentMethod)) {
      warnings.push(`Expense ${expenseNumber}: unknown paymentMethod "${e.paymentMethod}" mapped to "Other"`);
    }

    if (isDeleted) {
      sourceDeletedCount++;
    } else {
      sourceActiveCount++;
      sourceActivePaiseSum += amountPaise;
    }

    normalizedExpenses.push({
      legacyMongoId,
      legacyCategoryId: extractMongoId(e.categoryId),
      schoolId,
      expenseNumber,
      date,
      dateString,
      category,
      categoryNormalized: normalizeCategoryName(category),
      amountPaise,
      amount: paiseToDecimalString(amountPaise),
      paidTo,
      paymentMethod,
      description: String(e.description || '').trim(),
      referenceNumber: String(e.referenceNumber || '').trim(),
      receiptUrl: String(e.receiptUrl || '').trim(),
      receiptFileName: String(e.receiptFileName || '').trim(),
      academicYear: String(e.academicYear || '2026-2027').trim(),
      createdBy: e.createdBy || null,
      updatedBy: e.updatedBy || null,
      isDeleted,
      deletedAt: e.deletedAt ? extractMongoDate(e.deletedAt, null) : null,
      deletedBy: e.deletedBy || null,
      auditHistory: Array.isArray(e.auditHistory) ? e.auditHistory : [],
      createdAt: extractMongoDate(e.createdAt),
      updatedAt: extractMongoDate(e.updatedAt)
    });
  }

  return {
    errors,
    warnings,
    normalizedCategories,
    normalizedExpenses,
    sourceStats: {
      totalCategories: normalizedCategories.length,
      totalExpenses: normalizedExpenses.length,
      activeExpenses: sourceActiveCount,
      deletedExpenses: sourceDeletedCount,
      activePaiseSum: sourceActivePaiseSum
    }
  };
}

/**
 * Execute idempotent migration and strict count + SUM(amountPaise) reconciliation in PostgreSQL.
 */
export async function runExpenseMigration({ rawCategories = [], rawExpenses = [], apply = false, db = prisma } = {}) {
  const validation = validateExportPayload(rawCategories, rawExpenses);
  if (validation.errors.length > 0) {
    return {
      ok: false,
      mode: apply ? 'apply' : 'dry-run',
      ...validation,
      reconciliation: null
    };
  }

  if (!apply) {
    return {
      ok: true,
      mode: 'dry-run',
      ...validation,
      reconciliation: null
    };
  }

  const migratedCounts = await db.$transaction(async (tx) => {
    const legacyCatMap = new Map();
    const nameCatMap = new Map();

    for (const c of validation.normalizedCategories) {
      let existing = null;
      if (c.legacyMongoId) {
        existing = await tx.expenseCategory.findFirst({
          where: { OR: [{ legacyMongoId: c.legacyMongoId }, { schoolId: c.schoolId, nameNormalized: c.nameNormalized }] }
        });
      } else {
        existing = await tx.expenseCategory.findFirst({
          where: { schoolId: c.schoolId, nameNormalized: c.nameNormalized }
        });
      }

      const saved = existing
        ? await tx.expenseCategory.update({
            where: { id: existing.id },
            data: {
              legacyMongoId: existing.legacyMongoId || c.legacyMongoId,
              name: c.name,
              nameNormalized: c.nameNormalized,
              description: c.description,
              color: c.color,
              isActive: c.isActive,
              isDefault: c.isDefault,
              createdBy: c.createdBy,
              updatedBy: c.updatedBy
            }
          })
        : await tx.expenseCategory.create({
            data: {
              legacyMongoId: c.legacyMongoId,
              schoolId: c.schoolId,
              name: c.name,
              nameNormalized: c.nameNormalized,
              description: c.description,
              color: c.color,
              isActive: c.isActive,
              isDefault: c.isDefault,
              createdBy: c.createdBy,
              updatedBy: c.updatedBy,
              createdAt: c.createdAt,
              updatedAt: c.updatedAt
            }
          });

      if (c.legacyMongoId) legacyCatMap.set(c.legacyMongoId, saved.id);
      nameCatMap.set(`${c.schoolId}::${c.nameNormalized}`, saved.id);
    }

    let upsertedExpenses = 0;
    for (const e of validation.normalizedExpenses) {
      let resolvedCategoryId = (e.legacyCategoryId && legacyCatMap.get(e.legacyCategoryId)) ||
        nameCatMap.get(`${e.schoolId}::${e.categoryNormalized}`) ||
        null;

      if (!resolvedCategoryId) {
        const dbCat = await tx.expenseCategory.findFirst({
          where: { schoolId: e.schoolId, nameNormalized: e.categoryNormalized },
          select: { id: true }
        });
        resolvedCategoryId = dbCat?.id || null;
      }

      const existingExp = await tx.expense.findFirst({
        where: e.legacyMongoId
          ? { OR: [{ legacyMongoId: e.legacyMongoId }, { schoolId: e.schoolId, expenseNumber: e.expenseNumber }] }
          : { schoolId: e.schoolId, expenseNumber: e.expenseNumber }
      });

      const payload = {
        legacyMongoId: existingExp?.legacyMongoId || e.legacyMongoId,
        schoolId: e.schoolId,
        expenseNumber: e.expenseNumber,
        date: e.date,
        dateString: e.dateString,
        category: e.category,
        categoryId: resolvedCategoryId,
        amount: e.amount,
        amountPaise: e.amountPaise,
        paidTo: e.paidTo,
        paymentMethod: e.paymentMethod,
        description: e.description,
        referenceNumber: e.referenceNumber,
        receiptUrl: e.receiptUrl,
        receiptFileName: e.receiptFileName,
        academicYear: e.academicYear,
        createdBy: e.createdBy,
        updatedBy: e.updatedBy,
        isDeleted: e.isDeleted,
        deletedAt: e.deletedAt,
        deletedBy: e.deletedBy,
        auditHistory: e.auditHistory
      };

      if (existingExp) {
        await tx.expense.update({ where: { id: existingExp.id }, data: payload });
      } else {
        await tx.expense.create({
          data: {
            ...payload,
            createdAt: e.createdAt,
            updatedAt: e.updatedAt
          }
        });
      }
      upsertedExpenses++;
    }

    return { categoriesProcessed: validation.normalizedCategories.length, expensesProcessed: upsertedExpenses };
  });

  // Reconciliation per schoolId covered in export
  const schoolIds = [...new Set([
    ...validation.normalizedCategories.map((c) => c.schoolId),
    ...validation.normalizedExpenses.map((e) => e.schoolId)
  ])];

  const targetActiveCount = schoolIds.length
    ? await db.expense.count({ where: { schoolId: { in: schoolIds }, isDeleted: false } })
    : 0;
  const targetDeletedCount = schoolIds.length
    ? await db.expense.count({ where: { schoolId: { in: schoolIds }, isDeleted: true } })
    : 0;
  const targetAgg = schoolIds.length
    ? await db.expense.aggregate({
        where: { schoolId: { in: schoolIds }, isDeleted: false },
        _sum: { amountPaise: true }
      })
    : { _sum: { amountPaise: 0n } };
  const targetPaiseSum = BigInt(targetAgg._sum?.amountPaise ?? 0n);

  const countMatches = targetActiveCount >= validation.sourceStats.activeExpenses &&
    targetDeletedCount >= validation.sourceStats.deletedExpenses;
  const exactSumMatches = validation.normalizedExpenses.length === 0 ||
    targetPaiseSum === validation.sourceStats.activePaiseSum;

  return {
    ok: countMatches && exactSumMatches,
    mode: 'apply',
    ...validation,
    migratedCounts,
    reconciliation: {
      sourceActiveCount: validation.sourceStats.activeExpenses,
      targetActiveCount,
      sourceDeletedCount: validation.sourceStats.deletedExpenses,
      targetDeletedCount,
      sourceActivePaiseSum: validation.sourceStats.activePaiseSum.toString(),
      targetActivePaiseSum: targetPaiseSum.toString(),
      exactSumMatches
    }
  };
}

function loadExportFiles(dirPath, inputFile) {
  if (inputFile) {
    const parsed = JSON.parse(fs.readFileSync(inputFile, 'utf8'));
    return {
      rawCategories: Array.isArray(parsed.expensecategories) ? parsed.expensecategories : [],
      rawExpenses: Array.isArray(parsed.expenses) ? parsed.expenses : []
    };
  }
  const catPath = path.join(dirPath, 'expensecategories.json');
  const expPath = path.join(dirPath, 'expenses.json');
  const rawCategories = fs.existsSync(catPath) ? JSON.parse(fs.readFileSync(catPath, 'utf8')) : [];
  const rawExpenses = fs.existsSync(expPath) ? JSON.parse(fs.readFileSync(expPath, 'utf8')) : [];
  return { rawCategories, rawExpenses };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const args = process.argv.slice(2);
  const getArg = (flag) => {
    const idx = args.indexOf(flag);
    return idx !== -1 && args[idx + 1] ? args[idx + 1] : null;
  };
  const apply = args.includes('--apply');
  const dirArg = getArg('--dir') || path.resolve(__dirname, '../data');
  const inputFile = getArg('--input');

  try {
    const { rawCategories, rawExpenses } = loadExportFiles(dirArg, inputFile);
    const res = await runExpenseMigration({ rawCategories, rawExpenses, apply });
    console.log(JSON.stringify({
      ok: res.ok,
      mode: res.mode,
      errors: res.errors,
      warnings: res.warnings,
      sourceStats: {
        ...res.sourceStats,
        activePaiseSum: res.sourceStats.activePaiseSum.toString()
      },
      migratedCounts: res.migratedCounts || null,
      reconciliation: res.reconciliation
    }, null, 2));
    if (!res.ok) process.exitCode = 1;
  } catch (err) {
    console.error('Expense migration error:', err.message);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}
