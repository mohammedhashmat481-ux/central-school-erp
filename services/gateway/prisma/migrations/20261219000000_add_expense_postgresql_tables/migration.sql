-- CreateTable
CREATE TABLE "ExpenseCategory" (
    "id" TEXT NOT NULL,
    "legacyMongoId" TEXT,
    "schoolId" TEXT NOT NULL DEFAULT 'default_school',
    "name" TEXT NOT NULL,
    "nameNormalized" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "color" TEXT NOT NULL DEFAULT '#3B82F6',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdBy" JSONB,
    "updatedBy" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ExpenseCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Expense" (
    "id" TEXT NOT NULL,
    "legacyMongoId" TEXT,
    "schoolId" TEXT NOT NULL DEFAULT 'default_school',
    "expenseNumber" TEXT NOT NULL,
    "date" TIMESTAMPTZ(3) NOT NULL,
    "dateString" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "categoryId" TEXT,
    "amount" DECIMAL(14,2) NOT NULL,
    "amountPaise" BIGINT NOT NULL,
    "paidTo" TEXT NOT NULL,
    "paymentMethod" TEXT NOT NULL DEFAULT 'Cash',
    "description" TEXT NOT NULL DEFAULT '',
    "referenceNumber" TEXT NOT NULL DEFAULT '',
    "receiptUrl" TEXT NOT NULL DEFAULT '',
    "receiptFileName" TEXT NOT NULL DEFAULT '',
    "academicYear" TEXT NOT NULL DEFAULT '2026-2027',
    "createdBy" JSONB,
    "updatedBy" JSONB,
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "deletedAt" TIMESTAMPTZ(3),
    "deletedBy" JSONB,
    "auditHistory" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Expense_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseCategory_legacyMongoId_key" ON "ExpenseCategory"("legacyMongoId");

-- CreateIndex
CREATE INDEX "ExpenseCategory_schoolId_isActive_idx" ON "ExpenseCategory"("schoolId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseCategory_schoolId_nameNormalized_key" ON "ExpenseCategory"("schoolId", "nameNormalized");

-- CreateIndex
CREATE UNIQUE INDEX "Expense_legacyMongoId_key" ON "Expense"("legacyMongoId");

-- CreateIndex
CREATE INDEX "Expense_schoolId_isDeleted_date_idx" ON "Expense"("schoolId", "isDeleted", "date" DESC);

-- CreateIndex
CREATE INDEX "Expense_schoolId_isDeleted_dateString_idx" ON "Expense"("schoolId", "isDeleted", "dateString");

-- CreateIndex
CREATE INDEX "Expense_schoolId_isDeleted_category_idx" ON "Expense"("schoolId", "isDeleted", "category");

-- CreateIndex
CREATE INDEX "Expense_schoolId_isDeleted_paymentMethod_idx" ON "Expense"("schoolId", "isDeleted", "paymentMethod");

-- CreateIndex
CREATE UNIQUE INDEX "Expense_schoolId_expenseNumber_key" ON "Expense"("schoolId", "expenseNumber");

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "ExpenseCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

