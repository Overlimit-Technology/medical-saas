-- GC05 · Convenios (aditiva): entidades con tarifas, convenios del paciente y cuentas por cobrar.

ALTER TABLE "Sale" ADD COLUMN "agreementId" TEXT;
ALTER TABLE "Sale" ADD COLUMN "agreementAmount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "SaleItem" ADD COLUMN "agreementAmount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "SaleItem" ADD COLUMN "agreementTariffId" TEXT;

CREATE TABLE "Agreement" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "taxId" TEXT,
    "contactName" TEXT,
    "contactEmail" TEXT,
    "contactPhone" TEXT,
    "paymentTermDays" INTEGER NOT NULL DEFAULT 30,
    "notes" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Agreement_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Agreement_clinicId_name_key" ON "Agreement"("clinicId", "name");
CREATE INDEX "Agreement_clinicId_active_idx" ON "Agreement"("clinicId", "active");

CREATE TABLE "AgreementTariff" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "agreementId" TEXT NOT NULL,
    "treatmentId" TEXT,
    "price" INTEGER,
    "coverageKind" TEXT NOT NULL DEFAULT 'PERCENT',
    "coverageValue" INTEGER NOT NULL DEFAULT 0,
    "copay" INTEGER,
    "validFrom" TEXT NOT NULL,
    "validTo" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AgreementTariff_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AgreementTariff_agreementId_treatmentId_idx" ON "AgreementTariff"("agreementId", "treatmentId");
CREATE INDEX "AgreementTariff_clinicId_idx" ON "AgreementTariff"("clinicId");
ALTER TABLE "AgreementTariff" ADD CONSTRAINT "AgreementTariff_agreementId_fkey" FOREIGN KEY ("agreementId") REFERENCES "Agreement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "PatientAgreement" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "agreementId" TEXT NOT NULL,
    "memberNumber" TEXT,
    "holderName" TEXT,
    "validTo" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PatientAgreement_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PatientAgreement_patientId_agreementId_key" ON "PatientAgreement"("patientId", "agreementId");
CREATE INDEX "PatientAgreement_clinicId_agreementId_idx" ON "PatientAgreement"("clinicId", "agreementId");
ALTER TABLE "PatientAgreement" ADD CONSTRAINT "PatientAgreement_agreementId_fkey" FOREIGN KEY ("agreementId") REFERENCES "Agreement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "AgreementReceivable" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "agreementId" TEXT NOT NULL,
    "saleId" TEXT NOT NULL,
    "patientId" TEXT,
    "memberNumber" TEXT,
    "amount" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "detail" JSONB NOT NULL,
    "invoiceRef" TEXT,
    "invoicedAt" TIMESTAMP(3),
    "dueDate" TEXT,
    "paidAt" TIMESTAMP(3),
    "paidAmount" INTEGER,
    "paymentRef" TEXT,
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AgreementReceivable_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AgreementReceivable_saleId_key" ON "AgreementReceivable"("saleId");
CREATE INDEX "AgreementReceivable_clinicId_agreementId_status_idx" ON "AgreementReceivable"("clinicId", "agreementId", "status");
CREATE INDEX "AgreementReceivable_clinicId_createdAt_idx" ON "AgreementReceivable"("clinicId", "createdAt");
ALTER TABLE "AgreementReceivable" ADD CONSTRAINT "AgreementReceivable_agreementId_fkey" FOREIGN KEY ("agreementId") REFERENCES "Agreement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
