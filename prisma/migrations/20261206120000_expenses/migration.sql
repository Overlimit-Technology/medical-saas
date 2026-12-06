-- GC02 · Pagos y gastos (aditiva): proveedores, centros de costo y gastos (cuentas por pagar),
-- con vínculo opcional al egreso del turno de caja con que se pagaron.

CREATE TABLE "Supplier" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "taxId" TEXT,
    "contactName" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "notes" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Supplier_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Supplier_clinicId_name_key" ON "Supplier"("clinicId", "name");

CREATE TABLE "CostCenter" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CostCenter_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CostCenter_clinicId_name_key" ON "CostCenter"("clinicId", "name");

CREATE TABLE "Expense" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "supplierId" TEXT,
    "categoryId" TEXT,
    "costCenterId" TEXT,
    "description" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "date" TEXT NOT NULL,
    "dueDate" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "paidDate" TEXT,
    "method" TEXT,
    "documentRef" TEXT,
    "attachmentKey" TEXT,
    "attachmentProvider" TEXT,
    "attachmentMime" TEXT,
    "attachmentFileId" TEXT,
    "cashEntryId" TEXT,
    "dueAlertAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "updatedById" TEXT,
    "voidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Expense_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Expense_cashEntryId_key" ON "Expense"("cashEntryId");
CREATE INDEX "Expense_clinicId_status_dueDate_idx" ON "Expense"("clinicId", "status", "dueDate");
CREATE INDEX "Expense_clinicId_date_idx" ON "Expense"("clinicId", "date");
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "ExpenseCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_costCenterId_fkey" FOREIGN KEY ("costCenterId") REFERENCES "CostCenter"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Los egresos ya registrados en turnos de caja quedan también como gastos pagados (ligados a su movimiento).
INSERT INTO "Expense" ("id", "clinicId", "categoryId", "description", "amount", "date", "status", "paidDate", "method", "cashEntryId", "createdById", "createdAt", "updatedAt")
SELECT 'exp_' || e."id", e."clinicId", e."categoryId", e."description", e."amount",
       to_char(e."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'America/Santiago', 'YYYY-MM-DD'),
       CASE WHEN e."voidedAt" IS NULL THEN 'PAID' ELSE 'VOIDED' END,
       to_char(e."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'America/Santiago', 'YYYY-MM-DD'),
       e."method", e."id", e."createdById", e."createdAt", CURRENT_TIMESTAMP
FROM "CashEntry" e
WHERE e."type" = 'EXPENSE';
