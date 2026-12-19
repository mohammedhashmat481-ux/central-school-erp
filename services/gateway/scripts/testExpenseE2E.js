import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
import axios from 'axios';
import fs from 'fs';
import path from 'path';
import prisma from '../src/db/prisma.js';
import { getJwtSecret } from '../src/config/jwt.js';

const PORT = Number(process.env.PORT || 8099);

async function runE2ETests() {
  console.log('🚀 Starting PostgreSQL Expense Management E2E Test Suite...');
  const ts = Date.now();
  const schoolA = `school_alpha_${ts}`;
  const schoolB = `school_beta_${ts}`;

  const createdUserIds = [];
  const createdCategoryIds = [];
  const createdExpenseIds = [];
  let standaloneServer = null;
  let importedServer = null;

  try {
    const hash = await bcrypt.hash('TestExpense#2026', 10);
    const adminA = await prisma.user.create({
      data: {
        name: 'Expense Admin A',
        email: `exp_admin_a_${ts}@qelvora.local`,
        password_hash: hash,
        role: 'admin',
        isActive: true
      }
    });
    const accA = await prisma.user.create({
      data: {
        name: 'Expense Accountant A',
        email: `exp_acc_a_${ts}@qelvora.local`,
        password_hash: hash,
        role: 'accountant',
        isActive: true
      }
    });
    const teacherUser = await prisma.user.create({
      data: {
        name: 'Expense Teacher Blocked',
        email: `exp_tch_${ts}@qelvora.local`,
        password_hash: hash,
        role: 'teacher',
        isActive: true
      }
    });
    createdUserIds.push(adminA.id, accA.id, teacherUser.id);

    const secret = getJwtSecret();
    const tokenSchoolA = jwt.sign(
      { id: adminA.id, role: 'admin', name: adminA.name, schoolId: schoolA, permissions: ['all'], tokenVersion: 0 },
      secret,
      { expiresIn: '1h' }
    );
    const tokenAccountantA = jwt.sign(
      { id: accA.id, role: 'accountant', name: accA.name, schoolId: schoolA, permissions: ['expense_management'], tokenVersion: 0 },
      secret,
      { expiresIn: '1h' }
    );
    const tokenTeacher = jwt.sign(
      { id: teacherUser.id, role: 'teacher', name: teacherUser.name, schoolId: schoolA, permissions: [], tokenVersion: 0 },
      secret,
      { expiresIn: '1h' }
    );

    let baseRoot = process.env.TEST_BASE_URL;
    if (!baseRoot) {
      const mod = await import('../server.js');
      importedServer = mod.server;
      standaloneServer = mod.app.listen(PORT);
      baseRoot = `http://127.0.0.1:${PORT}`;
    }
    const clientA = axios.create({ baseURL: `${baseRoot}/api/expenses`, headers: { Authorization: `Bearer ${tokenSchoolA}` } });
    const clientAccA = axios.create({ baseURL: `${baseRoot}/api/expenses`, headers: { Authorization: `Bearer ${tokenAccountantA}` } });
    const clientTch = axios.create({ baseURL: `${baseRoot}/api/expenses`, headers: { Authorization: `Bearer ${tokenTeacher}` } });
    const clientAnon = axios.create({ baseURL: `${baseRoot}/api/expenses` });

    const preExistingCats = await prisma.expenseCategory.count({ where: { schoolId: 'default_school' } });

    // 1. Default Categories + Case-Insensitive Duplicate Prevention (including regex chars)
    const catRes = await clientA.get('/categories');
    if (!catRes.data.success || catRes.data.data.length !== 20 || !catRes.data.data[0]._id) {
      throw new Error(`Expected 20 categories with _id, got: ${catRes.data.data?.length}`);
    }

    const addCat = await clientA.post('/categories', { name: `R&D (Lab) Equipment ${ts}`, color: '#8B5CF6' });
    const catId = addCat.data.data._id;
    createdCategoryIds.push(catId);
    if (addCat.status !== 201 || !catId) throw new Error('Failed custom category creation');

    let dupFailed = false;
    try {
      await clientA.post('/categories', { name: `  r&d (lab) equipment ${ts}  ` });
    } catch (e) {
      if (e.response?.status === 400) dupFailed = true;
    }
    if (!dupFailed) throw new Error('Case-insensitive duplicate category should return 400');
    console.log('✅ 1. Categories CRUD seeding (20) & case-insensitive duplicate block (400) passed');

    // 2. Amount validations
    for (const badAmt of [-500, 0, 'not-a-number']) {
      let failed = false;
      try {
        await clientA.post('/', { date: '2026-11-19', category: 'Electricity Bill', amount: badAmt, paidTo: 'Power Corp' });
      } catch (e) {
        if (e.response?.status === 400) failed = true;
      }
      if (!failed) throw new Error(`Amount ${badAmt} should return 400`);
    }
    console.log('✅ 2. Rejected negative, zero & invalid amounts with 400');

    // 3. Financial precision (100.50, 1250.75) + multipart receipt upload + ACL checks
    const form = new FormData();
    form.append('date', '2026-11-19');
    form.append('category', 'Electricity Bill');
    form.append('amount', '100.50');
    form.append('paidTo', 'BESCOM Power');
    form.append('paymentMethod', 'Bank Transfer');
    form.append('description', 'Campus electricity');
    form.append('referenceNumber', 'NEFT-10050');
    const receiptPdf = Buffer.from('%PDF-1.4\n% Expense Receipt Sample\n', 'utf8');
    form.append('receipt', new Blob([receiptPdf], { type: 'application/pdf' }), `receipt_${ts}.pdf`);

    const expRes1 = await fetch(`${baseRoot}/api/expenses`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenSchoolA}` },
      body: form
    });
    const exp1Json = await expRes1.json();
    if (expRes1.status !== 201 || exp1Json.data.amount !== 100.5 || exp1Json.data.amountPaise !== 10050 || !exp1Json.data._id) {
      throw new Error(`Expense 1 creation/precision mismatch: ${JSON.stringify(exp1Json)}`);
    }
    const exp1Id = exp1Json.data.id;
    createdExpenseIds.push(exp1Id);
    const receiptUrl = exp1Json.data.receiptUrl;

    const expRes2 = await clientAccA.post('/', {
      date: '2026-11-19',
      category: `R&D (Lab) Equipment ${ts}`,
      amount: 1250.75,
      paidTo: 'Lab Supplies Ltd',
      paymentMethod: 'UPI'
    });
    if (expRes2.data.data.amount !== 1250.75 || expRes2.data.data.amountPaise !== 125075) {
      throw new Error('Expense 2 paise conversion mismatch');
    }
    const exp2Id = expRes2.data.data._id;
    createdExpenseIds.push(exp2Id);

    // Receipt upload download authorization (200 accountant, 401 unauth, 403 teacher)
    const dlOk = await fetch(`${baseRoot}${receiptUrl}`, { headers: { Authorization: `Bearer ${tokenAccountantA}` } });
    const dlAnon = await fetch(`${baseRoot}${receiptUrl}`);
    const dlTch = await fetch(`${baseRoot}${receiptUrl}`, { headers: { Authorization: `Bearer ${tokenTeacher}` } });
    if (dlOk.status !== 200 || dlAnon.status !== 401 || dlTch.status !== 403) {
      throw new Error(`Receipt ACL mismatch: acc=${dlOk.status}, anon=${dlAnon.status}, tch=${dlTch.status}`);
    }
    console.log('✅ 3. Exact paise (10050 + 125075), receipt upload & ACLs (200/401/403) passed');

    // 4. Category rename transaction + delete restriction
    await clientA.put(`/categories/${catId}`, { name: `STEM Lab Equipment ${ts}` });
    const exp2AfterRename = await clientA.get(`/${exp2Id}`);
    if (exp2AfterRename.data.data.category !== `STEM Lab Equipment ${ts}`) {
      throw new Error('Category rename did not propagate to linked Expense');
    }
    let catDelBlocked = false;
    try {
      await clientA.delete(`/categories/${catId}`);
    } catch (e) {
      if (e.response?.status === 400) catDelBlocked = true;
    }
    if (!catDelBlocked) throw new Error('Deleting category linked to active expense should return 400');

    const unusedCat = await clientA.post('/categories', { name: `Temp Unused Category ${ts}` });
    const delUnused = await clientA.delete(`/categories/${unusedCat.data.data._id}`);
    if (!delUnused.data.success) throw new Error('Deleting unused category failed');
    console.log('✅ 4. Category rename atomicity & delete-in-use guard passed');

    // 5. RBAC enforcement & single-school ID spoofing protection
    let anon401 = false;
    let tch403 = false;
    let tchPost403 = false;
    let missing404 = false;
    try { await clientAnon.get('/dashboard'); } catch (e) { if (e.response?.status === 401) anon401 = true; }
    try { await clientTch.get('/dashboard'); } catch (e) { if (e.response?.status === 403) tch403 = true; }
    try {
      await clientTch.post('/', { category: 'Water Bill', amount: 500, paidTo: 'Blocked' });
    } catch (e) {
      if (e.response?.status === 403) tchPost403 = true;
    }
    try { await clientA.put('/nonexistent-expense-id-check', { amount: 999 }); } catch (e) { if (e.response?.status === 404) missing404 = true; }
    if (!anon401 || !tch403 || !tchPost403 || !missing404 || expRes2.data.data.schoolId !== 'default_school') {
      throw new Error(`RBAC/security failed: anon401=${anon401}, tch403=${tch403}, tchPost403=${tchPost403}, missing404=${missing404}`);
    }
    console.log('✅ 5. RBAC (401 unauth, 403 teacher, 200 accountant/admin) & 404 validation passed');

    // 6. Reports (Daily, Weekly, Monthly, Custom) & Exports (Excel, PDF) + exact sum 1351.25
    const daily = await clientA.get('/reports/daily?date=2026-11-19');
    const weekly = await clientA.get('/reports/weekly?startDate=2026-11-16&endDate=2026-11-22');
    const monthly = await clientA.get('/reports/monthly?month=11&year=2026');
    const custom = await clientA.get('/reports/custom?startDate=2026-11-01&endDate=2026-11-30');
    if (daily.data.data.grandTotal !== 1351.25 || weekly.data.data.grandTotal !== 1351.25 ||
        monthly.data.data.grandTotal !== 1351.25 || custom.data.data.grandTotal !== 1351.25) {
      throw new Error(`Report total mismatch: daily=${daily.data.data.grandTotal}`);
    }

    const xlsxRes = await clientAccA.get('/export/excel?date=2026-11-19', { responseType: 'arraybuffer' });
    const pdfRes = await clientAccA.get('/export/pdf?date=2026-11-19', { responseType: 'arraybuffer' });
    if (xlsxRes.status !== 200 || !xlsxRes.headers['content-type'].includes('spreadsheetml') ||
        !String(xlsxRes.headers['content-disposition'] || '').includes('.xlsx') ||
        pdfRes.status !== 200 || !pdfRes.headers['content-type'].includes('pdf') ||
        !String(pdfRes.headers['content-disposition'] || '').includes('.pdf')) {
      throw new Error('Authorized Excel or PDF export failed');
    }
    const expUnauthXlsx = await fetch(`${baseRoot}/api/expenses/export/excel?date=2026-11-19`);
    const expQueryTokenPdf = await fetch(`${baseRoot}/api/expenses/export/pdf?date=2026-11-19&token=${encodeURIComponent(tokenAccountantA)}`);
    const expTchXlsx = await fetch(`${baseRoot}/api/expenses/export/excel?date=2026-11-19`, {
      headers: { Authorization: `Bearer ${tokenTeacher}` }
    });
    if (expUnauthXlsx.status !== 401 || expQueryTokenPdf.status !== 401 || expTchXlsx.status !== 403) {
      throw new Error(`Export ACL failure: unauth=${expUnauthXlsx.status}, queryToken=${expQueryTokenPdf.status}, tch=${expTchXlsx.status}`);
    }
    console.log('✅ 6. Daily, Weekly, Monthly, Custom reports (₹1351.25) & authenticated Excel/PDF exports (200/401/403) passed');

    // 7. Concurrent EXP-YYYYMM-XXXX burst test (10 parallel POST requests)
    const burst = await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        clientA.post('/', {
          date: '2026-12-19',
          category: 'Stationery',
          amount: 10.25 + idx,
          paidTo: `Concurrent Vendor ${idx}`,
          paymentMethod: 'Cash'
        })
      )
    );
    const numbers = burst.map((r) => {
      createdExpenseIds.push(r.data.data.id);
      return r.data.data.expenseNumber;
    });
    if (new Set(numbers).size !== 10) {
      throw new Error(`Concurrent expense numbers collided: ${numbers.join(', ')}`);
    }
    console.log(`✅ 7. Concurrent 10-request burst generated 10 unique numbers (${numbers[0]}..${numbers[9]})`);

    // 8. Legacy MongoDB ID compatibility + Edit audit + Soft delete + BigInt dashboard total
    const legacyId = `674f00000000000000${String(ts).slice(-6)}`;
    const legacyCat = await prisma.expenseCategory.findFirst({ where: { id: catId } });
    const legacyExp = await prisma.expense.create({
      data: {
        legacyMongoId: legacyId,
        schoolId: 'default_school',
        expenseNumber: `EXP-202612-9999`,
        date: new Date(),
        dateString: new Date().toISOString().slice(0, 10),
        category: legacyCat.name,
        categoryId: legacyCat.id,
        amount: '25000000.50',
        amountPaise: 2500000050n,
        paidTo: 'Legacy BigInt Vendor',
        paymentMethod: 'Bank Transfer',
        auditHistory: [{ action: 'CREATE', performedBy: { id: adminA.id, name: adminA.name, role: 'admin' }, timestamp: new Date().toISOString(), changes: {}, notes: 'Legacy' }]
      }
    });

    const legacyExpId = legacyExp.id;
    createdExpenseIds.push(legacyExpId);

    const getByLegacy = await clientA.get(`/${legacyId}`);
    const editByLegacy = await clientA.put(`/${legacyId}`, { amount: 25000001.25, editReason: 'BigInt precision check' });
    if (getByLegacy.data.data.id !== legacyExp.id || getByLegacy.data.data._id !== legacyExp.id ||
        editByLegacy.data.data.amount !== 25000001.25 || editByLegacy.data.data.amountPaise !== 2500000125) {
      throw new Error('Legacy MongoDB ID or BigInt serialization failed');
    }

    const dash = await clientA.get('/dashboard');
    if (!dash.data.success || dash.data.data.totalTransactions < 12) {
      throw new Error('Dashboard aggregation failed after BigInt insertion');
    }

    const delLegacy = await clientA.delete(`/${legacyId}`, { data: { reason: 'Legacy cleanup' } });
    if (!delLegacy.data.success) throw new Error('Delete via legacyMongoId failed');

    // Also test pagination/search/filter/sort
    const listFiltered = await clientA.get('/?search=BESCOM&sortBy=amount&sortOrder=desc&page=1&limit=5');
    if (listFiltered.data.data.expenses.length !== 1 || listFiltered.data.data.summary.filteredTotal !== 100.5) {
      throw new Error('Filtered search / summary mismatch');
    }
    console.log('✅ 8. Dual-ID lookup (UUID + legacyMongoId), BigInt dashboard, soft delete & filter/pagination passed');

    console.log('\n🎉 ALL POSTGRESQL EXPENSE E2E TESTS PASSED WITH 100% SUCCESS!\n');
  } finally {
    if (standaloneServer) standaloneServer.close();
    if (importedServer) importedServer.close();
    if (createdExpenseIds.length) {
      await prisma.expense.deleteMany({ where: { id: { in: createdExpenseIds } } }).catch(() => {});
    }
    if (createdCategoryIds.length) {
      await prisma.expenseCategory.deleteMany({ where: { id: { in: createdCategoryIds } } }).catch(() => {});
    }
    if (createdUserIds.length) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } }).catch(() => {});
    }
    // Remove temporary uploaded test receipt from UPLOADS_DIR if present
    const uploadsBase = process.env.UPLOADS_DIR
      ? path.resolve(process.env.UPLOADS_DIR)
      : path.resolve(process.cwd(), 'uploads');
    const expUploads = path.join(uploadsBase, 'expenses');
    if (fs.existsSync(expUploads)) {
      for (const f of fs.readdirSync(expUploads)) {
        if (f.includes(`_${ts}.pdf`)) {
          try { fs.unlinkSync(path.join(expUploads, f)); } catch (_) {}
        }
      }
    }
    await prisma.$disconnect();
  }
}

runE2ETests().catch((err) => {
  console.error('❌ E2E test failed:', err?.response?.data || err);
  process.exit(1);
});
