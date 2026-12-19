import prisma from '../src/db/prisma.js';
import {
  parseRupeesToPaise,
  paiseToDecimalString,
  paiseToRupeesNumber,
  paiseSharePercentage,
  normalizeCategoryName,
  ensureDefaultCategories,
  getNextExpenseNumber,
  getFinancialYearRange,
  getWeekRange,
  getMonthRange
} from '../src/services/expenseService.js';
import { runExpenseMigration } from './migrate_mongo_to_postgres.js';

async function runTests() {
  console.log('🧪 Starting PostgreSQL Expense Unit, Precision & Migration Checks...');

  const testSchoolId = `test_school_pg_${Date.now()}`;
  const testUser = { id: 'test-admin-1', name: 'Test Accountant', role: 'admin' };

  try {
    await prisma.expense.deleteMany({ where: { schoolId: testSchoolId } });
    await prisma.expenseCategory.deleteMany({ where: { schoolId: testSchoolId } });

    // 1. Monetary precision helpers (zero float drift + > Int4 support)
    const p1 = parseRupeesToPaise('100.50');
    const p2 = parseRupeesToPaise(1250.75);
    const p3 = parseRupeesToPaise('19.99'); // classic IEEE-754 hazard
    const pBig = parseRupeesToPaise('25000000.50'); // > Int4 max (21,474,836.47)
    if (p1 !== 10050n || p2 !== 125075n || p3 !== 1999n || pBig !== 2500000050n) {
      throw new Error(`Paise conversion mismatch: ${p1}, ${p2}, ${p3}, ${pBig}`);
    }
    if (paiseToRupeesNumber(p1) !== 100.5 || paiseToRupeesNumber(p2) !== 1250.75 || paiseSharePercentage(2500n, 10000n) !== 25) {
      throw new Error('Reverse rupees/percentage formatting mismatch');
    }
    if (parseRupeesToPaise('-10') !== null || parseRupeesToPaise('0') !== null || parseRupeesToPaise('abc') !== null) {
      throw new Error('Failed to reject invalid monetary strings');
    }
    console.log('✅ 1. Monetary BigInt paise precision verified (100.50 -> 10050, 1250.75 -> 125075, BigInt > Int4 max)');

    // 2. Category seeding & case-insensitive DB unique enforcement
    await ensureDefaultCategories(testSchoolId, testUser);
    const categories = await prisma.expenseCategory.findMany({ where: { schoolId: testSchoolId } });
    if (categories.length !== 20) {
      throw new Error(`Expected 20 default categories, got ${categories.length}`);
    }
    let dupBlocked = false;
    try {
      await prisma.expenseCategory.create({
        data: {
          schoolId: testSchoolId,
          name: 'ELECTRICITY BILL',
          nameNormalized: normalizeCategoryName('ELECTRICITY BILL')
        }
      });
    } catch (e) {
      if (e.code === 'P2002') dupBlocked = true;
    }
    if (!dupBlocked) throw new Error('Case-insensitive duplicate category was NOT blocked at DB level');
    console.log('✅ 2. Seeded 20 categories and verified case-insensitive DB unique constraint (P2002)');

    // 3. Expense creation with BigInt + sequential EXP-YYYYMM-XXXX numbering
    const dateNow = new Date('2026-12-19T06:00:00.000Z');
    const dateStr = dateNow.toISOString().slice(0, 10);
    const expNum1 = await getNextExpenseNumber(testSchoolId, dateNow);
    const elecCat = categories.find((c) => c.name === 'Electricity Bill');

    const exp1 = await prisma.expense.create({
      data: {
        schoolId: testSchoolId,
        expenseNumber: expNum1,
        date: dateNow,
        dateString: dateStr,
        category: 'Electricity Bill',
        categoryId: elecCat?.id || null,
        amount: paiseToDecimalString(pBig),
        amountPaise: pBig,
        paidTo: 'Campus Infra Builders',
        paymentMethod: 'Bank Transfer',
        description: 'Large BigInt infrastructure invoice',
        referenceNumber: 'INFRA-BIG-01',
        createdBy: testUser,
        updatedBy: testUser,
        auditHistory: [{ action: 'CREATE', performedBy: testUser, timestamp: dateNow.toISOString(), changes: { amount: 25000000.5 }, notes: 'Initial' }]
      }
    });
    const expNum2 = await getNextExpenseNumber(testSchoolId, dateNow);
    if (expNum1 !== 'EXP-202612-0001' || expNum2 !== 'EXP-202612-0002' || exp1.amountPaise !== 2500000050n) {
      throw new Error(`Sequence or BigInt storage mismatch: ${expNum1}, ${expNum2}`);
    }
    console.log(`✅ 3. Generated sequential ${expNum1} -> ${expNum2} and stored BigInt ${exp1.amountPaise} paise cleanly`);

    // 4. Date helper checks
    const fy = getFinancialYearRange(new Date('2026-11-19'));
    const wk = getWeekRange(new Date('2026-11-19'));
    const mo = getMonthRange(2026, 2);
    if (fy.label !== 'FY 2026-27' || !wk.start || !wk.end || mo.end.getUTCDate() !== 28) {
      throw new Error('Date helper range mismatch');
    }
    console.log('✅ 4. Financial year, week, and month boundaries verified');

    // 5. Idempotent Mongo-export migration & reconciliation test (isolated schoolId)
    const migSchool = `test_mig_${Date.now()}`;
    const rawCats = [
      { _id: { $oid: '674000000000000000000101' }, schoolId: migSchool, name: 'Lab Consumables', color: '#10B981', isActive: true, createdAt: '2026-11-19T10:00:00Z' }
    ];
    const rawExps = [
      {
        _id: { $oid: '674000000000000000000201' },
        schoolId: migSchool,
        expenseNumber: 'EXP-202611-0001',
        date: '2026-11-19T08:30:00Z',
        dateString: '2026-11-19',
        category: 'Lab Consumables',
        categoryId: { $oid: '674000000000000000000101' },
        amount: 100.50,
        amountPaise: 10050,
        paidTo: 'Science Supply Co',
        paymentMethod: 'UPI',
        receiptUrl: '/uploads/expenses/receipt_legacy_01.pdf',
        receiptFileName: 'legacy_01.pdf',
        auditHistory: [{ action: 'CREATE', performedBy: testUser, timestamp: '2026-11-19T08:30:00Z', changes: { amount: 100.5 }, notes: 'Imported' }]
      },
      {
        _id: { $oid: '674000000000000000000202' },
        schoolId: migSchool,
        expenseNumber: 'EXP-202611-0002',
        date: '2026-11-19T09:00:00Z',
        dateString: '2026-11-19',
        category: 'Lab Consumables',
        amount: 1250.75,
        paidTo: 'Glassware Vendor',
        paymentMethod: 'Cash',
        isDeleted: false
      }
    ];

    const dryRes = await runExpenseMigration({ rawCategories: rawCats, rawExpenses: rawExps, apply: false });
    if (!dryRes.ok || dryRes.sourceStats.activePaiseSum !== 135125n) {
      throw new Error(`Migration dry-run failed: ${JSON.stringify(dryRes.errors)}`);
    }
    const apply1 = await runExpenseMigration({ rawCategories: rawCats, rawExpenses: rawExps, apply: true });
    const apply2 = await runExpenseMigration({ rawCategories: rawCats, rawExpenses: rawExps, apply: true }); // idempotent repeat
    const migCountAfterTwice = await prisma.expense.count({ where: { schoolId: migSchool } });
    if (!apply1.ok || !apply2.ok || !apply2.reconciliation.exactSumMatches || migCountAfterTwice !== 2) {
      throw new Error(`Idempotent migration reconciliation failed: count=${migCountAfterTwice}`);
    }
    await prisma.expense.deleteMany({ where: { schoolId: migSchool } });
    await prisma.expenseCategory.deleteMany({ where: { schoolId: migSchool } });
    console.log('✅ 5. Idempotent migration script verified (dry-run + double-apply = 2 rows, exact 135125 paise reconciliation)');

    console.log('\n🎉 ALL POSTGRESQL EXPENSE UNIT, PRECISION & MIGRATION TESTS PASSED!\n');
  } finally {
    await prisma.expense.deleteMany({ where: { schoolId: testSchoolId } }).catch(() => {});
    await prisma.expenseCategory.deleteMany({ where: { schoolId: testSchoolId } }).catch(() => {});
    await prisma.$disconnect();
  }
}

runTests().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
