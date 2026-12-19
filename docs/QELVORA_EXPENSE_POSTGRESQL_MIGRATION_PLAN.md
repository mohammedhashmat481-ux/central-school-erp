# QELVORA School ERP — Expense Module MongoDB to PostgreSQL Migration Plan

**Date:** 2026-12-19
**Mode:** Strictly Planning Only (zero code edits, zero `schema.prisma` edits, zero migrations, zero DB writes, zero container/VPS actions)
**Workspace:** `d:\qelvora.in\nalanda pu college\dev_inkedu-main`

---

## 1. Existing Architecture (`VERIFIED` from Source)

### Data Storage Split Today
- **PostgreSQL + Prisma (`services/gateway/prisma/schema.prisma`, `@prisma/client` `5.14.0`):** Houses all `53` core ERP models (`User`, `Student`, `Teacher`, `Class`, `SchoolSettings`, `Paper`, `OnlineExam`, etc.) via singleton `prisma` in `services/gateway/src/db/prisma.js:3` (with `formatLegacyId` attaching `_id = id`).
- **MongoDB + Mongoose (`mongoose` `^8.3.1`):** Used **exclusively** by the Expense Management module introduced in commit `f22e83b` (`2026-11-19`):
  - Connection manager: `services/gateway/src/config/mongo.js` (`connectMongo()`, targeting `process.env.MONGODB_URL || process.env.MONGO_URL || 'mongodb://127.0.0.1:27017/qelvora_school_crm_db'`). Calls `setTimeout(connectMongo, 5000)` infinitely on failure (`L46`).
  - Startup invocation: `services/gateway/server.js:36,39,158,247` imports `expenseRoutes` & `connectMongo`, mounts `/api/expenses`, and awaits `connectMongo()` inside `server.listen`.
  - Mongoose models: `services/gateway/src/models/Expense.js` (`Expense`, `AuditHistorySchema`) and `services/gateway/src/models/ExpenseCategory.js` (`ExpenseCategory`).
  - Hybrid service helper: `services/gateway/src/services/expenseService.js` queries Mongoose (`ExpenseCategory`, `Expense`) AND PostgreSQL (`prisma.schoolSettings.findFirst()` at `L142`).
  - API router: `services/gateway/src/routes/expenseRoutes.js` (`16` endpoints, `multer` disk uploads under `resolveUploadSubdir('expenses')`).
  - Frontend: `apps/web/src/services/expenseService.js`, `apps/web/src/pages/ExpenseManagementPage.jsx`, `apps/web/src/App.jsx:29,213–215`, `apps/web/src/components/ui/Sidebar.jsx:1101–1140`. Note `ExpenseManagementPage.jsx` references `._id` across expense rows and category dropdowns/actions (`L323, 380, 404, 428, 440, 858, 991, 1208, 1359`), and renders receipt links via `getSecureUploadUrl(exp.receiptUrl)` (`L1389`).
- **Attachment Security (`services/gateway/src/middleware/uploadSecurity.js`):** `/uploads/expenses/*` is gated (`L7, L77–82`) to authenticated `admin`, `principal`, `accountant`, `bursar`, or permission `expense_management`.

### Data & Backup Inventory (`VERIFIED` vs `ASSUMPTION / UNVERIFIED`)
- **Local MongoDB Backup (`2026-12-19T10:03:10`):** `expenses.bson = 0 bytes`, `expensecategories.bson = 0 bytes` (`0` local Expense records).
- **Live VPS Status:** `NO_MONGO_PROCESS_FOUND`; gateway logs spam `ECONNREFUSED 127.0.0.1:27017` continuously. **Unverified Gap:** Whether a stopped/historical MongoDB data directory (`/var/lib/mongodb`) exists on the VPS host has **not** yet been inspected — must be verified read-only before assuming zero production historical Expense records exist.
- **Legacy Archive (`services/gateway/data/mongo_backup.json`, `2026-10-24`):** Contains pre-Nalanda collections (`users: 44`, `schoolsettings: 1`, `roles: 5`, `classes: 42`, `subjects: 7`, `teachers: 10`, `students: 133`, `studentattendances: 132`, `timetables: 2016`, `classroomvideos: 4`), and zero `expenses` / `expensecategories` collections (because Expense Management was created later in `f22e83b` on `2026-11-19`).

---

## 2. All 16 Expense API Endpoints (`VERIFIED` in `expenseRoutes.js`)

**Global Middleware on All 16 Endpoints (`L93`):**
- `protect` (`authMiddleware.js`) + `checkExpensePermission` (`L66–90`): allows `admin`, `super admin`, `principal`, `accountant`, or `permissions` containing `'all'`, `'expense_management'`, or `'admin_panel'`; returns `401` if unauthenticated, `403` otherwise.
- **`schoolId` Scoping (`L56–63`):** Derived strictly from `req.user?.schoolId || req.user?.school_id || req.user?.school?.id || 'default_school'`. *(Single-school runtime resolves `'default_school'`; preserve derivation without hardcoding changes.)*

| # | Method & Path | Query / Body / Upload Inputs | Validation & Business Rules | Response Contract |
| :- | :--- | :--- | :--- | :--- |
| 1 | `GET /api/expenses/dashboard` (`L98`) | None | Calls `ensureDefaultCategories(schoolId, req.user)` (seeds `20` defaults if count `0`); aggregates `today`, `week` (Mon–Sun), `month`, `fy` (Apr 1–Mar 31), total active count, FY category breakdown, past-6-month trend, recent `5` records (`isDeleted: false`) | `{ success: true, data: { todayTotal, todayCount, weekTotal, weekCount, monthTotal, monthCount, fyTotal, fyLabel, totalTransactions, highestCategory, categoryBreakdown, trendData, recentExpenses } }` |
| 2 | `GET /api/expenses/categories` (`L267`) | Query: `includeInactive=true\|false` | Calls `ensureDefaultCategories`; filters `isActive: true` unless `includeInactive === 'true'`; joins active `Expense` counts & sum by category name sorted `name ASC` | `{ success: true, data: [{ ...category, _id, expenseCount, totalSpent }] }` |
| 3 | `POST /api/expenses/categories` (`L304`) | Body: `{ name, description?, color? }` | Requires non-empty `name`; case-insensitive duplicate check within `schoolId` (`400` if duplicate); defaults `color='#3B82F6'`, `isActive=true`, `isDefault=false` | `201`: `{ success: true, message, data: category }` |
| 4 | `PUT /api/expenses/categories/:id` (`L339`) | Param: `:id`; Body: `{ name?, description?, color?, isActive? }` | `404` if not found for `schoolId`; case-insensitive duplicate check excluding self (`400`); **if `name` changed, updates `category` string on matching `Expense` records** | `{ success: true, message, data: category }` |
| 5 | `DELETE /api/expenses/categories/:id` (`L383`) | Param: `:id` | `404` if missing; blocks deletion (`400`) if `Expense` (`isDeleted: false`) count using `category.name` `> 0`; hard-deletes unused category | `{ success: true, message }` |
| 6 | `GET /api/expenses` (`L412`) | Query: `page=1`, `limit=20` (clamped `1..100`), `search`, `category`, `paymentMethod`, `date`, `startDate`, `endDate`, `sortBy=date\|amount`, `sortOrder=asc\|desc` | Filters `schoolId`, `isDeleted: false`; case-insensitive `search` across `paidTo`, `description`, `referenceNumber`, `expenseNumber`, `category`; date exact (`dateString`) or range (`startDate..endDate`); returns paginated list + filtered sum | `{ success: true, data: { expenses, pagination: { total, page, limit, pages }, summary: { filteredTotal, count } } }` |
| 7 | `POST /api/expenses` (`L513`) | Multipart `receipt` (`.pdf,.jpg,.jpeg,.png,.webp`, max 10MB) + `{ date?, category, amount, paidTo, paymentMethod='Cash', description='', referenceNumber='', academicYear='2026-2027' }` | Validates non-empty `category` (`400`), `amount > 0` (`400`), non-empty `paidTo` (`400`), `paymentMethod` in `['Cash','UPI','Bank Transfer','Cheque','Other']` (`400`); computes `amountPaise = Math.round(parsedAmount * 100)`; auto-generates `EXP-YYYYMM-XXXX`; resolves `categoryId`; appends `CREATE` entry to `auditHistory` | `201`: `{ success: true, message, data: expense }` |
| 8 | `GET /api/expenses/:id` (`L627`) | Param: `:id` | Fetches single expense by `id`/`_id` + `schoolId` (includes soft-deleted detail audit view) (`404` if missing) | `{ success: true, data: expense }` |
| 9 | `PUT /api/expenses/:id` (`L643`) | Multipart `receipt` + `{ date?, category?, amount?, paidTo?, paymentMethod?, description?, referenceNumber?, editReason? }` | Only active (`isDeleted: false`) for `schoolId` (`404`); validates `amount > 0` if supplied (`400`); validates `paymentMethod` if supplied (align with `POST`); updates `categoryId` when `category` changes; computes field diff `{ from, to }`; appends `UPDATE` audit entry if changed | `{ success: true, message, data: expense }` |
| 10 | `DELETE /api/expenses/:id` (`L752`) | Param: `:id`; Body: `{ reason? }` | Soft-delete only (`isDeleted: true`, `deletedAt`, `deletedBy`); appends `DELETE` audit entry; `404` if missing or already deleted | `{ success: true, message }` |
| 11 | `GET /api/expenses/reports/daily` (`L830`) | Query: `date` (default today `YYYY-MM-DD`) | Breakdown (`expenses`, `categories`, `paymentMethods`, `grandTotal`, `totalCount`) + `school` branding from `prisma.schoolSettings` | `{ success: true, data: { reportType, date, periodLabel, school, expenses, categories, paymentMethods, grandTotal, totalCount } }` |
| 12 | `GET /api/expenses/reports/weekly` (`L865`) | Query: `startDate`, `endDate`, `date` | Defaults to Mon–Sun of `date`/today; breakdown + `dailyBreakdown` sorted by date asc | `{ success: true, data: { reportType, startDate, endDate, periodLabel, school, dailyBreakdown, ... } }` |
| 13 | `GET /api/expenses/reports/monthly` (`L928`) | Query: `year`, `month` (default current UTC month/year) | Breakdown + `dailyBreakdown` sorted by date asc | `{ success: true, data: { reportType, year, month, periodLabel, school, dailyBreakdown, ... } }` |
| 14 | `GET /api/expenses/reports/custom` (`L990`) | Query: `startDate`, `endDate`, `category`, `paymentMethod` | Filtered breakdown for custom range/category/payment method | `{ success: true, data: { reportType, startDate, endDate, periodLabel, school, ... } }` |
| 15 | `GET /api/expenses/export/excel` (`L1035`) | Query: `type`, `date`, `startDate`, `endDate`, `month`, `year`, `category`, `paymentMethod` | Generates `.xlsx` workbook with 3 sheets (`Expense Transactions`, `Category Breakdown`, `Payment Methods`) + `GRAND TOTAL` row | Binary `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` |
| 16 | `GET /api/expenses/export/pdf` (`L1142`) | Same filter params as Excel export | Generates A4 PDF (`PDFDocument`) with school branding, summary KPI box, top-8 categories, and up to `30` recent records | Binary `application/pdf` stream |

---

## 3. Complete Field Mapping (`MongoDB` -> `PostgreSQL / Prisma`)

### A. `ExpenseCategory` (`ExpenseCategory.js` -> Prisma `ExpenseCategory`)
| Mongo Field | Mongo Type / Constraint | Proposed PostgreSQL Column | Constraints / Mapping Notes |
| :--- | :--- | :--- | :--- |
| `_id` | `ObjectId` | `id` (`String @id @default(uuid())`) + `legacyMongoId` (`String? @unique`) | `formatLegacyId` sets `_id = id`; lookup helpers can accept UUID `id` OR `legacyMongoId` for bookmark/link compatibility |
| `schoolId` | `String` (required, indexed) | `schoolId String @default("default_school")` | Matches `getSchoolId(req)` |
| `name` | `String` (required, max 100, unique per `schoolId`) | `name String` (and enforce case-insensitive check in app + `@@unique([schoolId, name])`) | Application checks case-insensitive uniqueness identically to current regex check |
| `description` | `String` (default `""`) | `description String @default("")` | Preserved |
| `color` | `String` (default `'#3B82F6'`) | `color String @default("#3B82F6")` | Preserved |
| `isActive` | `Boolean` (default `true`) | `isActive Boolean @default(true)` | Preserved |
| `isDefault` | `Boolean` (default `false`) | `isDefault Boolean @default(false)` | Preserved |
| `createdBy` / `updatedBy` | `{ id, name, role }` | `createdBy Json?`, `updatedBy Json?` (plus optional `createdByUserId String?`) | `Json` preserves exact `{ id, name, role }` shape expected by API without breaking legacy non-UUID system/test IDs |
| `createdAt` / `updatedAt` | `Date` (`timestamps: true`) | `createdAt DateTime @default(now())`, `updatedAt DateTime @updatedAt` | Preserved from historical record during migration |

### B. `Expense` (`Expense.js` -> Prisma `Expense`)
| Mongo Field | Mongo Type / Constraint | Proposed PostgreSQL Column | Constraints / Mapping Notes |
| :--- | :--- | :--- | :--- |
| `_id` | `ObjectId` | `id` (`String @id @default(uuid())`) + `legacyMongoId` (`String? @unique`) | UUID primary key; `formatLegacyId` attaches `_id` |
| `schoolId` | `String` (required, indexed) | `schoolId String @default("default_school")` | Indexed in compound indexes |
| `expenseNumber` | `String` (required, `EXP-YYYYMM-XXXX`) | `expenseNumber String` + `@@unique([schoolId, expenseNumber])` | Prevents race-condition duplicates |
| `date` | `Date` | `date DateTime` | Preserved exact timestamp |
| `dateString` | `String` (`YYYY-MM-DD`) | `dateString String` | Preserved for daily grouping & fast filtering |
| `category` | `String` (denormalized category name) | `category String` | Preserved + synced inside `$transaction` on category rename |
| `categoryId` | `ObjectId?` (`ref: 'ExpenseCategory'`) | `categoryId String?` -> `@relation(..., onDelete: SetNull)` | Nullable FK to `ExpenseCategory.id`; preserves orphan category string if historical record had null |
| `amount` | `Number` (min `0.01`) | `amount Float` | `Number((amountPaise / 100).toFixed(2))` |
| `amountPaise` | `Number` (integer paise, min `1`) | `amountPaise Int` (or `BigInt` -> converted to `Number`; note `Int` holds up to ₹21,474,836.47 cleanly, whereas `BigInt` or `Int` — wait: **`BigInt` avoids overflow for large annual campus bills if converted safely via `Number(...)` in JS, OR `Int` works up to ₹2.14 Crore; plan recommends `Int` or `BigInt` mapped to `Number` in serializer**) | Exact integer-paise math prevents IEEE-754 drift! |
| `paidTo` | `String` (max 150) | `paidTo String` | Length `<= 150` validated in route |
| `paymentMethod` | `Enum ['Cash','UPI','Bank Transfer','Cheque','Other']` | `paymentMethod String @default("Cash")` | Validated against same 5 allowed values |
| `description` | `String` (default `""`) | `description String @default("")` | Preserved |
| `referenceNumber` | `String` (default `""`) | `referenceNumber String @default("")` | Preserved |
| `receiptUrl` | `String` (default `""`) | `receiptUrl String @default("")` | Preserved `/uploads/expenses/...` path |
| `receiptFileName` | `String` (default `""`) | `receiptFileName String @default("")` | Preserved |
| `academicYear` | `String` (default `'2026-2027'`) | `academicYear String @default("2026-2027")` | Preserved |
| `createdBy`, `updatedBy`, `deletedBy` | `{ id, name, role }` | `createdBy Json?`, `updatedBy Json?`, `deletedBy Json?` | Exact frontend-compatible shape |
| `isDeleted` / `deletedAt` | `Boolean` / `Date?` | `isDeleted Boolean @default(false)`, `deletedAt DateTime?` | Soft-delete preserved |
| `auditHistory` | `[AuditHistorySchema]` | `auditHistory Json @default("[]")` **(plus optional normalized `ExpenseAuditLog` table if reporting needs grow, returning `auditHistory` array identically in API responses)** | Storing `auditHistory Json @default("[]")` directly preserves 1:1 `GET /api/expenses/:id` payload, atomic single-row updates, and zero extra joins |
| `createdAt` / `updatedAt` | `Date` | `createdAt DateTime @default(now())`, `updatedAt DateTime @updatedAt` | Preserved on import |

---

## 4. Proposed Prisma Schema Additions (`PLANNING ONLY — Do Not Edit `schema.prisma` Yet`)

```prisma
model ExpenseCategory {
  id            String    @id @default(uuid())
  legacyMongoId String?   @unique
  schoolId      String    @default("default_school")
  name          String
  description   String    @default("")
  color         String    @default("#3B82F6")
  isActive      Boolean   @default(true)
  isDefault     Boolean   @default(false)
  createdBy     Json?
  updatedBy     Json?
  createdAt     DateTime  @default(now())
  updatedAt     DateTime  @updatedAt

  expenses      Expense[]

  @@unique([schoolId, name])
  @@index([schoolId, isActive])
}

model Expense {
  id              String           @id @default(uuid())
  legacyMongoId   String?          @unique
  schoolId        String           @default("default_school")
  expenseNumber   String
  date            DateTime
  dateString      String
  category        String
  categoryId      String?
  categoryRel     ExpenseCategory? @relation(fields: [categoryId], references: [id], onDelete: SetNull)
  amount          Float
  amountPaise     Int
  paidTo          String
  paymentMethod   String           @default("Cash")
  description     String           @default("")
  referenceNumber String           @default("")
  receiptUrl      String           @default("")
  receiptFileName String           @default("")
  academicYear    String           @default("2026-2027")
  createdBy       Json?
  updatedBy       Json?
  isDeleted       Boolean          @default(false)
  deletedAt       DateTime?
  deletedBy       Json?
  auditHistory    Json             @default("[]")
  createdAt       DateTime         @default(now())
  updatedAt       DateTime         @updatedAt

  @@unique([schoolId, expenseNumber])
  @@index([schoolId, isDeleted, date(sort: Desc)])
  @@index([schoolId, isDeleted, dateString])
  @@index([schoolId, isDeleted, category])
  @@index([schoolId, isDeleted, paymentMethod])
}
```
*(Note: If any institution records single transactions exceeding ₹2.14 Crore, swap `amountPaise Int` to `BigInt` and serialize `Number(amountPaise)` in a single helper.)*

---

## 5. Data Migration Procedure (Zero-Data-Loss Sequence)

1. **Step 0 — Verify Dormant Host MongoDB (Read-Only Check First):**
   Check once on the VPS host whether `/var/lib/mongodb` or any stopped Mongo backup archive exists.
   - If **zero** MongoDB data exists (`0` documents in both local BSON and VPS host): schema sync activates PostgreSQL Expense Management cleanly with `0` historical rows to backfill (`ensureDefaultCategories` seeds `20` defaults on first dashboard/category load).
   - If historical `expenses` / `expensecategories` documents **do** exist: proceed with Steps 1–6 below.
2. **Pre-Migration Backups:**
   - Native `pg_dump -F c -Z 6` of PostgreSQL + SHA-256 checksum.
   - `mongodump` / JSON export of `expensecategories` and `expenses` (preserving `_id`, `createdAt`, `updatedAt`, `auditHistory`) + `docker cp` backup of `/app/uploads/expenses`.
3. **Dry-Run Validation Script (Staging / Read-Only Check First):**
   - Inspect every source category and expense for: missing `schoolId` (`default_school` fallback), `amountPaise <= 0`, malformed `date`, duplicate `(schoolId, expenseNumber)`, case-insensitive category collisions (`trimmed`), and invalid `categoryId` links (resolve via `(schoolId, categoryName)` map -> `ExpenseCategory.id`).
   - Output an explicit discrepancy report without writing to PostgreSQL.
4. **Transactional Import Script (PostgreSQL Only, Idempotent via `legacyMongoId`):**
   - Inside `prisma.$transaction`:
     1. Upsert `ExpenseCategory` keyed by `legacyMongoId` (or existing `(schoolId, name)` match, storing `legacyMongoId`), capturing `mongoObjectId -> pgUuid` map.
     2. Upsert `Expense` keyed by `legacyMongoId` (and check `(schoolId, expenseNumber)` collision), remapping `categoryId` via the map (null-safe if category was deleted historically), preserving exact `amountPaise`, `amount`, `date`, `dateString`, `isDeleted`, `deletedAt`, `createdBy`, `updatedBy`, `deletedBy`, `auditHistory`, `createdAt`, `updatedAt`.
5. **Mathematical & Count Reconciliation Gate:**
   - Compare source vs target:
     - Total categories, active categories count.
     - Total expenses, active (`isDeleted: false`) expenses count, soft-deleted count.
     - `SUM(amountPaise)` across active records (`Mongo SUM === PostgreSQL SUM` exact paise equality, `0` paise variance).
     - `SUM(amountPaise)` grouped by `category`, `paymentMethod`, and `dateString`.
   - Abort cutover if any count or paise sum mismatches.

---

## 6. Attachment Migration Procedure (`/uploads/expenses`)

1. **Inventory Receipt References:** Query all migrated `Expense.receiptUrl` values matching `/uploads/expenses/...`.
2. **Pre-Deploy Container Copy (Critical on VPS):**
   - Existing `nalanda_gateway` has no volume mount on `/app/uploads`. Extract `/app/uploads` (including `expenses/`) into host backup and seed `nalanda_nalanda_gateway_uploads:/app/uploads` **before** restarting the updated gateway container.
3. **Byte & Existence Verification:** Confirm every non-empty `Expense.receiptUrl` resolves to a readable file under `resolveUploadSubdir('expenses')` and verify byte counts / SHA-256 checksums before and after volume migration.
4. **ACL Continuity:** Preserve `protectPrivateUploads` restriction in `uploadSecurity.js` so only Finance/Admin roles can download `/uploads/expenses/*`.

---

## 7. Testing Plan (Pre-Merge & Staging)

1. **Schema & Syntax Validation:** `npx prisma validate`, `npx prisma generate`, `node --check` across all gateway files, `npm --prefix apps/web run build`.
2. **Ported Expense Integration & E2E Tests (Zero MongoDB Running):**
   - Update/replace Mongo calls in `testExpenseModule.js` and `testExpenseE2E.js` (or new Prisma test suite) against isolated test data with cleanup:
     - Default `20` category auto-seeding + duplicate case-insensitive category blocking (`400`).
     - Sequential `EXP-YYYYMM-XXXX` numbering + concurrent creation uniqueness (`@@unique([schoolId, expenseNumber])`).
     - Exact `amountPaise` arithmetic (`4500.50 -> 450050`) and multi-month/week/FY dashboard KPIs.
     - Category rename propagating atomically inside `prisma.$transaction` to linked `Expense.category` rows; delete category blocked when active expenses exist (`400`), allowed when unused (`200`).
     - Pagination, `search`, `category`, `paymentMethod`, `date` / `startDate..endDate`, `sortBy=amount|date`, `sortOrder=asc|desc`.
     - Receipt `.pdf`/image multipart upload -> protected download (`200` for Accountant/Admin, `401` unauth, `403` Student/Teacher).
     - `PUT /:id` diff tracking in `auditHistory` and `DELETE /:id` soft-delete audit preservation + `GET /:id`.
     - Daily, Weekly, Monthly, Custom reports + `.xlsx` & `.pdf` stream exports (`200` + valid headers).
   - Multi-role RBAC checks (`admin`, `accountant`, `principal` allowed; `teacher`, `student`, `parent` `403`).
3. **Log Cleanliness & Boot Verification:** Verify `server.js` starts with **zero** MongoDB connection logs or `27017` retries and passes Phase 2, Phase 2.1, Phase 3B.2, Customer Blocker, Pre-Handover, and 11-Workflow regression suites.

---

## 8. Rollback Plan

1. **Before Cutover:** Because live VPS has `NO_MONGO_PROCESS_FOUND` (`0` active Expense records) and we take a native `pg_dump` + `/app/uploads` backup prior to deploying:
   - If PostgreSQL migration/deployment encounters any issue, **restore PostgreSQL from `pre_deploy_pg.dump`** (`pg_restore`) and revert `git checkout` / redeploy previous verified container build (`docker compose -p nalanda ...`).
   - Do **not** drop historical MongoDB dump/files (if any are discovered on VPS) until PostgreSQL Expense Management is verified live for at least 7–14 days.
2. **Database Safety Rule:** Never use `prisma db push --accept-data-loss`; additive `Expense` & `ExpenseCategory` models only add new tables without modifying any existing `53` tables.

---

## 9. MongoDB Retirement Checklist (Execute Only After Phase 4 Migration + Phase 7 Verification)

- [ ] Read-only check confirmed zero dormant `/var/lib/mongodb` data left unmigrated on VPS host.
- [ ] All `16` `/api/expenses/*` endpoints verified running on Prisma/PostgreSQL with `_id` compatibility intact.
- [ ] `package.json`: remove `"mongoose"` dependency and regenerate lockfile cleanly.
- [ ] Remove `services/gateway/src/config/mongo.js`.
- [ ] Remove `services/gateway/src/models/Expense.js` and `services/gateway/src/models/ExpenseCategory.js` (and empty `models/` directory if unused).
- [ ] `services/gateway/server.js`: remove `import connectMongo` (`L39`) and `await connectMongo()` (`L247`).
- [ ] Archive/retire obsolete `services/gateway/scripts/migrate_mongo_to_postgres.js` and `services/gateway/data/mongo_backup.json` (only after confirming legacy `mongo_backup.json` archival externally).
- [ ] Update `services/gateway/scripts/testExpenseE2E.js` and `testExpenseModule.js` to use Prisma instead of `connectMongo` / Mongoose models.
- [ ] Verify `docker logs nalanda_gateway` shows **zero** `MongoDB` or `27017` lines.

---

## 10. Files That Would Be Modified / Removed During Implementation

| File Path | Planned Change | Action |
| :--- | :--- | :--- |
| `services/gateway/prisma/schema.prisma` | Add `ExpenseCategory` & `Expense` models (preserving all `53` existing models untouched) | Modify |
| `services/gateway/src/services/expenseService.js` | Replace `Expense`/`ExpenseCategory` Mongoose calls with `prisma.$transaction` & Prisma queries | Modify |
| `services/gateway/src/routes/expenseRoutes.js` | Port all `16` routes from Mongoose (`aggregate`/`find`/`create`/`save`) to Prisma (`findMany`, `aggregate`, `groupBy`, `$queryRaw` for monthly/daily rollups, `$transaction`, `formatLegacyId`) and accept `id` or `legacyMongoId` | Modify |
| `services/gateway/server.js` | Remove `import connectMongo` (`L39`) and `await connectMongo()` (`L247`) | Modify |
| `services/gateway/package.json` | Remove `"mongoose"` (`L29`) | Modify |
| `services/gateway/scripts/migrate_mongo_to_postgres.js` *(new/replaced or retired)* | Replace legacy `users`-only script with idempotent Expense backfill/verification or retire once done | Modify / Retire |
| `services/gateway/scripts/testExpenseE2E.js` & `testExpenseModule.js` | Port test setup/cleanup from Mongoose to Prisma | Modify |
| `services/gateway/src/config/mongo.js` | Delete Mongo connection & `5000ms` retry loop | Delete |
| `services/gateway/src/models/Expense.js` & `ExpenseCategory.js` | Delete obsolete Mongoose schemas | Delete |
| `apps/web/src/services/expenseService.js` & `ExpenseManagementPage.jsx` | **No API breakage required** if backend emits `_id` via `formatLegacyId` (verify exports & receipt previews end-to-end) | Verify Only (No breaking changes expected) |
