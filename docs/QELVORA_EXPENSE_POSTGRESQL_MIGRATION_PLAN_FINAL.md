# QELVORA School ERP — Expense Module MongoDB to PostgreSQL Migration Plan (Final Technical Review)

**Date:** 2026-12-19
**Mode:** Strictly Planning Only (zero code edits, zero `schema.prisma` changes, zero migrations, zero DB writes, zero Docker state changes, zero VPS modifications)
**Workspace:** `d:\qelvora.in\nalanda pu college\dev_inkedu-main`
**Supersedes / Refines:** [QELVORA_EXPENSE_POSTGRESQL_MIGRATION_PLAN.md](file:///d:/qelvora.in/nalanda%20pu%20college/dev_inkedu-main/docs/QELVORA_EXPENSE_POSTGRESQL_MIGRATION_PLAN.md)

---

## 1. Executive Summary & Architectural Scope (`VERIFIED`)

- **Core ERP (`53` Prisma Models):** Runs on PostgreSQL + Prisma (`services/gateway/prisma/schema.prisma`, `src/db/prisma.js`), plus `4` runtime JSON stores in `services/gateway/src/db/`.
- **Expense Management (`f22e83b`, `2026-11-19`):** Currently the **only** module using MongoDB/Mongoose (`Expense.js`, `ExpenseCategory.js`, `expenseService.js`, `expenseRoutes.js`, `config/mongo.js`, `server.js:247`). Without MongoDB running on the live VPS, `connectMongo()` retries `127.0.0.1:27017` every `5000ms` endlessly (`mongo.js:46`).
- **Single-School Scope Preserved (`VERIFIED`):** Both `Expense.js:33–38`, `ExpenseCategory.js:5–10`, and `expenseRoutes.js:56–63` already scope records by `schoolId` (`'default_school'` fallback). Retaining `schoolId String @default("default_school")` preserves 1:1 schema/query parity with existing business logic without introducing multi-tenant SaaS architecture.
- **No Unverified Production Assumptions:** Local empty MongoDB BSON dumps (`0` bytes) and `NO_MONGO_PROCESS_FOUND` on the VPS **do not** prove the VPS host lacks dormant historical MongoDB storage under `/var/lib/mongodb`. Host storage + container upload verification remain mandatory pre-implementation prerequisites.

---

## 2. Mandatory Technical Review Resolutions

### 2.1 Case-Insensitive Category Uniqueness
- **Current Behavior (`expenseRoutes.js:314–321, 353–360`):**
  - `POST /api/expenses/categories` and `PUT /api/expenses/categories/:id` check uniqueness per `schoolId` case-insensitively and return HTTP `400` (`Category "${name}" already exists`).
  - Note: Existing `new RegExp('^' + trimmedName + '$', 'i')` can misbehave if a category name contains regex metacharacters (`(`, `)`, `+`).
- **PostgreSQL Enforcement Design:**
  - Prisma's `@@unique([schoolId, name])` alone is case-sensitive in PostgreSQL (`'Fuel'` != `'fuel'`).
  - Add a normalized column **`nameNormalized String`** (`name.trim().toLowerCase()`) enforced directly in Prisma via **`@@unique([schoolId, nameNormalized])`** (`@map` optional, plain column works cleanly with `prisma db push` without custom functional indexes being flagged for drift by Prisma).
  - Pre-check in application handlers using `where: { schoolId, nameNormalized: trimmed.toLowerCase() }` (or `{ equals: trimmed, mode: 'insensitive' }`), returning HTTP `400` consistently, **AND** catch Prisma `P2002` race-condition errors on `(schoolId, nameNormalized)` -> return HTTP `400`.
  - When `PUT /categories/:id` renames a category, execute the category update **and** linked `Expense` `category` updates inside a single `prisma.$transaction`.

### 2.2 Financial Precision (`amountPaise` Authoritative, `BIGINT` vs `INTEGER`, Zero Float Math)
- **`BIGINT` vs `INTEGER` Evaluation:**
  - PostgreSQL `INTEGER` (`Int4`) caps at `2,147,483,647` paise (**₹21,474,836.47 / ~₹2.14 Crore**). A large campus capital invoice or FY `SUM(amountPaise)` aggregation could risk overflow on `INTEGER`.
  - PostgreSQL **`BIGINT` (`BigInt` in Prisma)** supports up to `9,223,372,036,854,775,807` paise (~₹9.22 × 10^14), eliminating overflow risk for both individual transactions and multi-year `SUM(amountPaise)` totals.
- **Zero-Float Storage & Exact Conversion Rules:**
  - **`amountPaise BigInt` is the single authoritative numeric column** for all storage, `SUM()`, dashboard KPIs, percentages, and report aggregations.
  - **Input Conversion (`rupees -> paise`):** Never rely on raw `parseFloat(x) * 100` alone without decimal-string normalization (prevents binary IEEE-754 drift like `19.99 * 100`). Implement `parseRupeesToPaise(raw)`: validate decimal format (`> 0`), parse integer + up to 2 fractional digits cleanly using exact string/integer math (`BigInt`), rejecting `<= 0`, `NaN`, or invalid formats with HTTP `400`.
  - **Display Column & API Output Serialization (`paise -> rupees`):** Store `amount Decimal @db.Decimal(14, 2)` strictly derived from `amountPaise` (never summed in queries). In the API response serializer (`serializeExpense`):
    - Convert `amountPaise` safely via `Number(row.amountPaise)` (exact integer in JS up to `Number.MAX_SAFE_INTEGER` = ₹90 Trillion).
    - Compute `amount` strictly from integer paise (`Number(amountPaise) / 100` formatted to exact 2 decimals, e.g., `10050n -> 100.5`, `125075n -> 1250.75`).
    - Prevent native JS `BigInt` `JSON.stringify` TypeError cleanly in the single serializer helper.

### 2.3 Legacy Identifier Compatibility (`UUID`, `legacyMongoId`, `_id`, Categories & Receipts)
- **Dual-ID Lookup Contract:**
  - Every `Expense` and `ExpenseCategory` has PostgreSQL primary key `id String @id @default(uuid())` plus nullable unique `legacyMongoId String? @unique`.
  - All `:id` endpoints (`GET /api/expenses/:id`, `PUT /api/expenses/:id`, `DELETE /api/expenses/:id`, `PUT /api/expenses/categories/:id`, `DELETE /api/expenses/categories/:id`) use shared lookup helpers matching `{ schoolId, OR: [{ id: rawId }, { legacyMongoId: rawId }] }`, returning HTTP `404` when missing (avoiding invalid-UUID syntax crashes).
- **Frontend `_id` Preservation (`VERIFIED` in `ExpenseManagementPage.jsx`):**
  - `ExpenseManagementPage.jsx` relies on `._id` across tables, modals, edit/delete actions, and category `<option>` keys (`L323, 380, 404, 428, 440, 858, 991, 1208, 1359`).
  - Applying `formatLegacyId(...)` (`_id = id`) plus keeping `legacyMongoId` intact guarantees zero frontend regressions.
- **Category & Attachment Integrity:**
  - `Expense.categoryId` is a nullable FK referencing `ExpenseCategory.id` (`onDelete: SetNull`), preserving the denormalized `category` string even if a historical record had `categoryId: null`.
  - Receipt paths (`/uploads/expenses/<filename>`) remain unchanged relative URLs gated by `protectPrivateUploads` in `uploadSecurity.js:77–82`.

### 2.4 Concurrent Expense Number Generation (`EXP-YYYYMM-XXXX`)
- **Current Race Condition (`expenseService.js:59–81`):** `getNextExpenseNumber` reads the latest record and writes outside any lock or DB uniqueness guard, allowing duplicate numbers under concurrent `POST /api/expenses` requests.
- **Concurrency-Safe Design:**
  1. Enforce **`@@unique([schoolId, expenseNumber])`** in Prisma `Expense`.
  2. Query the highest existing numeric sequence for `EXP-YYYYMM-` using sequence-length-aware ordering (`ORDER BY length("expenseNumber") DESC, "expenseNumber" DESC LIMIT 1`, handling sequences past `9999` accurately without `'10000' < '9999'` string-sort bugs).
  3. Wrap `expenseNumber` generation + `prisma.expense.create(...)` in a **conflict retry loop (up to `5` attempts)**: if Prisma throws `P2002` on `(schoolId, expenseNumber)`, recompute next sequence and retry with brief jitter (`10–40ms`), failing with `409`/`500` only if all retries exhaust (while cleaning up any uploaded `req.file` if the request aborts).

### 2.5 Date and Time Accuracy (Preserving Historical Report Behavior)
- **Existing Date Semantics (`VERIFIED` in `expenseService.js` & `expenseRoutes.js`):**
  - `date` (`DateTime` / `TIMESTAMPTZ`): parsed UTC/ISO timestamp of the expense.
  - `dateString` (`String YYYY-MM-DD`): stored via `expDate.toISOString().slice(0, 10)` (`UTC` date string).
  - Range filters: `startDate` -> `${startDate}T00:00:00.000Z`, `endDate` -> `${endDate}T23:59:59.999Z`; `month` -> `Date.UTC(y, m, 1)`..month end; `fy` -> `Date.UTC(startYear, 3, 1)`..`Date.UTC(endYear, 2, 31, 23, 59, 59, 999)`.
  - MongoDB `$year` / `$month` in `GET /dashboard` (`L187–188`) extract year/month in **UTC**.
- **PostgreSQL Accuracy Rule:**
  - Preserve **both** `date DateTime @db.Timestamptz(3)` and `dateString String` identically.
  - When computing the 6-month trend (`$queryRaw`), **explicitly pin extraction to UTC** (`EXTRACT(YEAR FROM ("date" AT TIME ZONE 'UTC'))`, `EXTRACT(MONTH FROM ("date" AT TIME ZONE 'UTC'))`) so Windows (`IST`) and Docker (`UTC`) produce 100% identical buckets matching legacy MongoDB `$year`/`$month` behavior!
  - All daily (`dateString`) and range (`date >= start AND date <= end`) queries match existing MongoDB boundaries exactly.

---

## 3. All 16 Expense Endpoints Compatibility Matrix (`VERIFIED` in `expenseRoutes.js`)

**Auth & Permission (`L93`):** Every endpoint enforces `protect` + `checkExpensePermission` (`admin`, `super admin`, `principal`, `accountant`, or permissions `all` / `expense_management` / `admin_panel`; `401` unauthenticated, `403` unauthorized).

| # | Endpoint | Inputs | Validation & Behavior | PostgreSQL Implementation Strategy |
| :- | :--- | :--- | :--- | :--- |
| 1 | `GET /api/expenses/dashboard` | — | Seeds `20` default categories if `0`; today/week/month/FY totals, active count, FY category breakdown, 6-month UTC trend, recent `5` records | `prisma.expense.aggregate` / `groupBy` (`BIGINT` sums -> `paiseToRupees`) + `$queryRaw` `AT TIME ZONE 'UTC'` trend + `serializeExpense` (`_id`) |
| 2 | `GET /api/expenses/categories` | `includeInactive` | Seeds defaults if `0`; active/all list sorted `name ASC` + `expenseCount` & `totalSpent` | `prisma.expenseCategory.findMany` + `prisma.expense.groupBy` (`isDeleted: false`) + `formatLegacyId` |
| 3 | `POST /api/expenses/categories` | `{ name, description?, color? }` | Non-empty `name` (`400`); case-insensitive duplicate (`400`); `201` | Check `nameNormalized` + `prisma.expenseCategory.create` (`P2002 -> 400`) + `formatLegacyId` |
| 4 | `PUT /api/expenses/categories/:id` | `:id`, `{ name?, description?, color?, isActive? }` | `404` missing; case-insensitive duplicate (`400`); rename propagates to linked `Expense.category` | Resolve by `id`/`legacyMongoId`; **`prisma.$transaction`** updating category (`name`, `nameNormalized`) + matching `Expense` rows (`categoryId` or `schoolId + category`) |
| 5 | `DELETE /api/expenses/categories/:id` | `:id` | `404` missing; blocks (`400`) if active `Expense` count `> 0`; hard deletes unused | Check active count (`OR: [{ categoryId: cat.id }, { schoolId, category: cat.name }]`, `isDeleted: false`); delete inside `$transaction` |
| 6 | `GET /api/expenses` | `page`, `limit (1..100)`, `search`, `category`, `paymentMethod`, `date`, `startDate`, `endDate`, `sortBy`, `sortOrder` | Case-insensitive `search` (`paidTo`, `description`, `referenceNumber`, `expenseNumber`, `category`); pagination + `summary.filteredTotal` | `prisma.expense.findMany` (`contains` + `mode: 'insensitive'`), `count`, `aggregate` (`_sum.amountPaise`) + `serializeExpense` |
| 7 | `POST /api/expenses` | Multipart `receipt` (`.pdf,.jpg,.jpeg,.png,.webp`, `<=10MB`) + body | Validates `category`, `amount > 0`, `paidTo (<=150)`, `paymentMethod` enum (`400`); generates `EXP-YYYYMM-XXXX`; initial `CREATE` audit entry; `201` | Exact `parseRupeesToPaise`; retry loop (`<=5` on `P2002` `expenseNumber`); resolve `categoryId` via `nameNormalized`; `serializeExpense` |
| 8 | `GET /api/expenses/:id` | `:id` | Returns single record including soft-deleted detail view; `404` missing | `findExpenseByAnyId(schoolId, id, true)` + `serializeExpense` |
| 9 | `PUT /api/expenses/:id` | Multipart `receipt` + partial body | Active only (`404`); validates `amount > 0` & `paymentMethod` (`400`); updates `categoryId`; field diff -> `UPDATE` audit entry | Exact `parseRupeesToPaise`; diff against existing fields; `prisma.expense.update` + `auditHistory` append |
| 10 | `DELETE /api/expenses/:id` | `:id`, `{ reason? }` | Soft-delete (`isDeleted: true`, `deletedAt`, `deletedBy`, `DELETE` audit); `404` if missing/deleted | `findExpenseByAnyId(schoolId, id, false)` + atomic `prisma.expense.update` |
| 11 | `GET /api/expenses/reports/daily` | `date?` | Daily breakdown + `prisma.schoolSettings` branding | Shared `generateReportBreakdown` via Prisma (`findMany` + `groupBy` on `amountPaise`) |
| 12 | `GET /api/expenses/reports/weekly` | `startDate?`, `endDate?`, `date?` | Mon–Sun breakdown + `dailyBreakdown` sorted asc | Shared `generateReportBreakdown` + `groupBy(['dateString'])` |
| 13 | `GET /api/expenses/reports/monthly` | `year?`, `month?` | Month breakdown + `dailyBreakdown` | Shared `generateReportBreakdown` + `groupBy(['dateString'])` |
| 14 | `GET /api/expenses/reports/custom` | `startDate?`, `endDate?`, `category?`, `paymentMethod?` | Filtered custom breakdown | Shared `generateReportBreakdown` |
| 15 | `GET /api/expenses/export/excel` | Filters | 3-sheet `.xlsx` (`Transactions`, `Category Breakdown`, `Payment Methods`) + `GRAND TOTAL` | Uses `generateReportBreakdown` + `XLSX` |
| 16 | `GET /api/expenses/export/pdf` | Filters | A4 `PDFDocument` (`Rs.` KPI box, top-8 categories, up to 30 rows) | Uses `generateReportBreakdown` + `PDFDocument` |

---

## 4. Complete Field Mapping (`MongoDB` -> `PostgreSQL / Prisma`)

### `ExpenseCategory`
| Mongo Field | PG Column | Type / Constraint | Notes |
| :--- | :--- | :--- | :--- |
| `_id` | `id`, `legacyMongoId` | `String @id @default(uuid())`, `String? @unique` | `_id` populated in responses via `formatLegacyId` |
| `schoolId` | `schoolId` | `String @default("default_school")` | Matches existing `getSchoolId(req)` |
| `name` | `name` | `String` (trimmed, max `100` validated) | Original casing preserved for display |
| *(derived)* | `nameNormalized` | `String` (`@@unique([schoolId, nameNormalized])`) | Lowercased `name.trim()`; enforces case-insensitive DB uniqueness |
| `description`, `color` | `description`, `color` | `String @default("")`, `String @default("#3B82F6")` | Exact parity |
| `isActive`, `isDefault` | `isActive`, `isDefault` | `Boolean @default(true)`, `Boolean @default(false)` | Indexed with `schoolId` |
| `createdBy`, `updatedBy` | `createdBy`, `updatedBy` | `Json?` | `{ id, name, role }` preserved verbatim |
| `createdAt`, `updatedAt` | `createdAt`, `updatedAt` | `DateTime @default(now()) @db.Timestamptz(3)`, `@updatedAt` | Preserved on import |

### `Expense`
| Mongo Field | PG Column | Type / Constraint | Notes |
| :--- | :--- | :--- | :--- |
| `_id` | `id`, `legacyMongoId` | `String @id @default(uuid())`, `String? @unique` | `_id` populated via `formatLegacyId` |
| `schoolId` | `schoolId` | `String @default("default_school")` | Matches existing `getSchoolId(req)` |
| `expenseNumber` | `expenseNumber` | `String` (`@@unique([schoolId, expenseNumber])`) | Format `EXP-YYYYMM-XXXX` |
| `date`, `dateString` | `date`, `dateString` | `DateTime @db.Timestamptz(3)`, `String` (`YYYY-MM-DD`) | Preserves exact instant & UTC `YYYY-MM-DD` |
| `category`, `categoryId` | `category`, `categoryId` | `String`, `String?` (`onDelete: SetNull`) | Nullable FK preserves legacy/orphan category strings |
| `amountPaise` | `amountPaise` | `BigInt` | **Authoritative** integer paise (`> 0`) |
| `amount` | `amount` | `Decimal @db.Decimal(14, 2)` | Derived solely from `amountPaise`; serialized as `Number` in JSON |
| `paidTo`, `paymentMethod`, `description`, `referenceNumber` | Same names | `String` | Max length / enum checks enforced cleanly |
| `receiptUrl`, `receiptFileName`, `academicYear` | Same names | `String @default("")`, `@default("2026-2027")` | Attachment paths preserved verbatim |
| `createdBy`, `updatedBy`, `deletedBy` | Same names | `Json?` | `{ id, name, role }` preserved |
| `isDeleted`, `deletedAt` | Same names | `Boolean @default(false)`, `DateTime? @db.Timestamptz(3)` | Soft-delete preserved |
| `auditHistory` | `auditHistory` | `Json @default("[]")` | Array of `{ action, performedBy, timestamp, changes, notes }` |
| `createdAt`, `updatedAt` | `createdAt`, `updatedAt` | `DateTime @default(now()) @db.Timestamptz(3)`, `@updatedAt` | Preserved on import |

---

## 5. Proposed Prisma Schema Additions (`PLANNING ONLY — Do Not Apply Yet`)

```prisma
model ExpenseCategory {
  id             String    @id @default(uuid())
  legacyMongoId  String?   @unique
  schoolId       String    @default("default_school")
  name           String
  nameNormalized String
  description    String    @default("")
  color          String    @default("#3B82F6")
  isActive       Boolean   @default(true)
  isDefault      Boolean   @default(false)
  createdBy      Json?
  updatedBy      Json?
  createdAt      DateTime  @default(now()) @db.Timestamptz(3)
  updatedAt      DateTime  @updatedAt @db.Timestamptz(3)

  expenses       Expense[]

  @@unique([schoolId, nameNormalized])
  @@index([schoolId, isActive])
}

model Expense {
  id              String           @id @default(uuid())
  legacyMongoId   String?          @unique
  schoolId        String           @default("default_school")
  expenseNumber   String
  date            DateTime         @db.Timestamptz(3)
  dateString      String
  category        String
  categoryId      String?
  categoryRel     ExpenseCategory? @relation(fields: [categoryId], references: [id], onDelete: SetNull)
  amount          Decimal          @db.Decimal(14, 2)
  amountPaise     BigInt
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
  deletedAt       DateTime?        @db.Timestamptz(3)
  deletedBy       Json?
  auditHistory    Json             @default("[]")
  createdAt       DateTime         @default(now()) @db.Timestamptz(3)
  updatedAt       DateTime         @updatedAt @db.Timestamptz(3)

  @@unique([schoolId, expenseNumber])
  @@index([schoolId, isDeleted, date(sort: Desc)])
  @@index([schoolId, isDeleted, dateString])
  @@index([schoolId, isDeleted, category])
  @@index([schoolId, isDeleted, paymentMethod])
}
```

---

## 6. Production Data Prerequisite, Migration & Rollback Separation

### Stage 0 — Mandatory Read-Only Production MongoDB & Volume Verification
Do **not** treat local empty BSON dumps (`0` bytes) or `NO_MONGO_PROCESS_FOUND` as proof that zero historical VPS Expense records or files exist:
```bash
# Strictly read-only host & container checks before implementation cutover:
ls -lah /var/lib/mongodb /var/log/mongodb 2>/dev/null || echo "NO_HOST_MONGODB_DIRS"
docker ps -a --format '{{.Names}} {{.Image}} {{.Status}}'
docker volume ls
docker exec nalanda_gateway sh -c 'ls -lahR /app/uploads/expenses 2>/dev/null || echo "NO_UPLOADED_EXPENSES"'
```
*(Do not delete `/var/lib/mongodb` or any volume if found; extract and preserve it read-only first.)*

### Stage A — Additive Schema Migration (Separated from Data Import)
1. Take native PostgreSQL binary backup **first** (`pg_dump -U postgres -F c -Z 6 -d qelvora_school_crm` without `-t`) + SHA-256 checksum.
2. Apply **only** the additive schema additions (`ExpenseCategory`, `Expense`) via `npx prisma db push --skip-generate` (strictly **without** `--accept-data-loss`; abort if Prisma prints any warning affecting existing `53` models).
3. Verify all `53` pre-existing PostgreSQL tables and row counts remain identical (`58` students, `64` users, `16` classes, `1` teacher, `Paper`, `SchoolSettings`, etc.).

### Stage B — Dry-Run & Idempotent Data Import (Separated from Schema Migration)
1. **If Stage 0 finds historical MongoDB collections (`expensecategories`, `expenses`):**
   - **Export & Freeze:** Export collections cleanly (`mongoexport` / BSON backup + SHA-256).
   - **Dry-Run Validation:** Verify every record's `schoolId`, non-empty `name`, case-insensitive category collisions, `amountPaise` (prefer existing integer `doc.amountPaise`; fallback to exact decimal string conversion of `doc.amount`), `date`/`dateString`, `(schoolId, expenseNumber)` uniqueness, and `categoryId -> ExpenseCategory` resolution.
   - **Idempotent Upsert (`prisma.$transaction`):** Key `ExpenseCategory` & `Expense` by `legacyMongoId` (preserving original `createdAt`, `updatedAt`, `auditHistory`, `deletedAt`, and `/uploads/expenses/...` links). Re-running the script must produce `0` duplicates.
   - **Reconciliation Gate:** Assert exact equality across source vs PostgreSQL for: total categories, active categories, total expenses, active (`isDeleted: false`) expenses, soft-deleted count, `SUM(amountPaise)` (`0` paise variance), and `SUM(amountPaise)` by `category`, `paymentMethod`, and `dateString`.
2. **If Stage 0 confirms zero historical MongoDB Expense documents:**
   - Skip backfill (`0` rows to import); first call to `/expenses/dashboard` or `/expenses/categories` safely seeds `20` default `ExpenseCategory` records idempotently.

### Stage C — Attachment Preservation (`/uploads/expenses`)
- Before container recreation on VPS, copy `/app/uploads` (including `/app/uploads/expenses`) out of `nalanda_gateway` (`docker cp`), seed `nalanda_nalanda_gateway_uploads:/app/uploads`, verify every non-empty `Expense.receiptUrl` resolves on disk with matching SHA-256 hashes, and verify `uploadSecurity.js` blocks unauthenticated (`401`) and non-finance (`403`) access.

### Rollback Plan (Stage-Specific)
- **Schema Rollback (Stage A):** Because Stage A adds only 2 isolated tables (`ExpenseCategory`, `Expense`), roll back cleanly via `pre_deploy_pg.dump` restore (`pg_restore`) or dropping only those 2 new empty tables if needed prior to cutover.
- **Data Import Rollback (Stage B):** Transactional `$transaction` fails atomically on any validation error; if reconciliation fails post-commit before traffic cutover, restore `pre_deploy_pg.dump` without touching source MongoDB archive. Retain any historical MongoDB dump read-only for 14 days post-cutover.
- **Code / Container Rollback:** Re-deploy previous container image (`c42b348` + `pre_deploy_pg.dump`) keeping `/app/uploads` volume intact.

---

## 7. Testing Plan (Pre-Merge & Isolated Local Staging)

1. `npx prisma validate`, `npx prisma generate`, `node --check`, `npm --prefix apps/web run build`.
2. **Ported Expense Integration & E2E Tests (PostgreSQL Only, Zero MongoDB):**
   - `ExpenseCategory`: default `20` seeding; case-insensitive duplicate blocked (`400`, including names with special characters like `R&D (Lab)` and `r&d (lab)`); category rename atomically updates `Expense.category` & keeps `categoryId`; category delete blocked while active expenses exist (`400`), allowed when unused (`200`).
   - `Expense`: `parseRupeesToPaise` accuracy (`100.50 -> 10050`, `1250.75 -> 125075`, no float drift); `BigInt` single bill > `Int4` max (`25000000.50` = `2500000050n` paise) & `SUM` aggregation serialized cleanly as JSON `Number`; parallel `Promise.all` burst (`10+` simultaneous `POST /api/expenses` creating unique `EXP-YYYYMM-XXXX` via `P2002` retry with zero failures).
   - Dual-ID lookup (`GET/PUT/DELETE` using both UUID `id` and `legacyMongoId`), `_id` presence on all responses, multipart receipt upload & RBAC ACLs (`401`/`403`/`200`).
   - Date/timezone parity (`UTC` trend extraction under non-UTC local TZ matching `dateString`), daily/weekly/monthly/custom reports, `.xlsx`/`.pdf` export downloads.
3. **Log & Regression Verification:** Confirm gateway logs contain zero `MongoDB` / `27017` warnings and all existing security, storage, customer-blocker, online-exam, pre-handover, and 11-workflow suites pass.

---

## 8. MongoDB Retirement Checklist (After Verification Only)

- [ ] Stage 0 VPS host/volume check completed and any historical Expense data reconciled.
- [ ] All `16` `/api/expenses/*` endpoints passing via PostgreSQL/Prisma with zero frontend `_id` errors.
- [ ] Remove `"mongoose"` from `services/gateway/package.json`.
- [ ] Delete `services/gateway/src/config/mongo.js`, `src/models/Expense.js`, `src/models/ExpenseCategory.js`.
- [ ] Remove `import connectMongo` & `await connectMongo()` from `services/gateway/server.js`.
- [ ] Retire/archive `services/gateway/scripts/migrate_mongo_to_postgres.js` and `services/gateway/data/mongo_backup.json`.
- [ ] Port `testExpenseE2E.js` and `testExpenseModule.js` from Mongoose to Prisma.
- [ ] Verify clean gateway startup logs with zero `MongoDB` / `27017` messages.

---

## 9. Files Planned for Modification / Deletion During Implementation

| File | Planned Change | Action |
| :--- | :--- | :--- |
| `services/gateway/prisma/schema.prisma` | Add `ExpenseCategory` (`nameNormalized`) and `Expense` (`BigInt amountPaise`, `Decimal amount`) | Modify |
| `services/gateway/src/services/expenseService.js` | Port category seeding & length-aware `EXP-YYYYMM-XXXX` generation to Prisma | Modify |
| `services/gateway/src/routes/expenseRoutes.js` | Port all `16` routes to Prisma (`$transaction`, `P2002` retry, UTC trend SQL, exact paise helpers, `findByAnyId`, `formatLegacyId`) | Modify |
| `services/gateway/server.js` | Remove `connectMongo` import (`L39`) & startup call (`L247`) | Modify |
| `services/gateway/package.json` | Remove `"mongoose"` (`L29`) | Modify |
| `services/gateway/scripts/testExpenseE2E.js`, `testExpenseModule.js` | Port setup/assertions from Mongoose to Prisma + add concurrency/BigInt/case-uniqueness tests | Modify |
| `services/gateway/src/config/mongo.js`, `src/models/Expense.js`, `src/models/ExpenseCategory.js` | Delete MongoDB connection loop & Mongoose schemas | Delete |
| `services/gateway/scripts/migrate_mongo_to_postgres.js` | Replace with idempotent Expense verification/import utility or retire | Modify / Retire |
| `apps/web/src/services/expenseService.js`, `ExpenseManagementPage.jsx` | Verify `_id`, receipt links, and exports cleanly (zero breaking changes required if backend preserves API contract) | Verify Only |
