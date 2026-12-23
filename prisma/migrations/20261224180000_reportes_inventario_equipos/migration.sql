-- Rediseño fase 5. Solo agrega: conteo mensual, pedidos y avisos de insumos, y foto y certificado de equipos.
-- AlterTable
ALTER TABLE "ClinicSettings" ADD COLUMN     "inventoryCountDay" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "inventoryOwnerId" TEXT;

-- AlterTable
ALTER TABLE "InventoryProduct" ADD COLUMN     "supplierId" TEXT,
ADD COLUMN     "tracking" TEXT NOT NULL DEFAULT 'DAILY';

-- AlterTable
ALTER TABLE "InventoryMovement" ADD COLUMN     "patientId" TEXT;

-- CreateIndex
CREATE INDEX "InventoryMovement_patientId_idx" ON "InventoryMovement"("patientId");

-- AlterTable
ALTER TABLE "Resource" ADD COLUMN     "photoFileId" TEXT,
ADD COLUMN     "photoKey" TEXT,
ADD COLUMN     "photoMime" TEXT,
ADD COLUMN     "photoProvider" TEXT;

-- AlterTable
ALTER TABLE "ResourceMaintenance" ADD COLUMN     "certFileId" TEXT,
ADD COLUMN     "certKey" TEXT,
ADD COLUMN     "certMime" TEXT,
ADD COLUMN     "certProvider" TEXT;

-- CreateTable
CREATE TABLE "InventoryCount" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "startedById" TEXT NOT NULL,
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InventoryCount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryCountLine" (
    "id" TEXT NOT NULL,
    "countId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "expected" INTEGER NOT NULL,
    "counted" INTEGER NOT NULL,
    "actorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InventoryCountLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryOrder" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "supplierId" TEXT,
    "supplierName" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SENT',
    "channel" TEXT,
    "expenseId" TEXT,
    "createdById" TEXT NOT NULL,
    "receivedById" TEXT,
    "receivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InventoryOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryOrderLine" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "received" INTEGER,
    "unitCost" INTEGER,

    CONSTRAINT "InventoryOrderLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryNotice" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'AUTO',
    "reportedById" TEXT,
    "escalatedAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InventoryNotice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "InventoryCount_clinicId_month_key" ON "InventoryCount"("clinicId", "month");

-- CreateIndex
CREATE INDEX "InventoryCountLine_productId_idx" ON "InventoryCountLine"("productId");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryCountLine_countId_productId_warehouseId_key" ON "InventoryCountLine"("countId", "productId", "warehouseId");

-- CreateIndex
CREATE INDEX "InventoryOrder_clinicId_status_createdAt_idx" ON "InventoryOrder"("clinicId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "InventoryOrderLine_productId_idx" ON "InventoryOrderLine"("productId");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryOrderLine_orderId_productId_key" ON "InventoryOrderLine"("orderId", "productId");

-- CreateIndex
CREATE INDEX "InventoryNotice_clinicId_resolvedAt_idx" ON "InventoryNotice"("clinicId", "resolvedAt");

-- AddForeignKey
ALTER TABLE "InventoryProduct" ADD CONSTRAINT "InventoryProduct_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryCountLine" ADD CONSTRAINT "InventoryCountLine_countId_fkey" FOREIGN KEY ("countId") REFERENCES "InventoryCount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryCountLine" ADD CONSTRAINT "InventoryCountLine_productId_fkey" FOREIGN KEY ("productId") REFERENCES "InventoryProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryOrder" ADD CONSTRAINT "InventoryOrder_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryOrderLine" ADD CONSTRAINT "InventoryOrderLine_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "InventoryOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryOrderLine" ADD CONSTRAINT "InventoryOrderLine_productId_fkey" FOREIGN KEY ("productId") REFERENCES "InventoryProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryNotice" ADD CONSTRAINT "InventoryNotice_productId_fkey" FOREIGN KEY ("productId") REFERENCES "InventoryProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Un solo aviso abierto por insumo.
CREATE UNIQUE INDEX "InventoryNotice_open_key" ON "InventoryNotice"("productId") WHERE "resolvedAt" IS NULL;

-- Lo que ya se descuenta por atención o se lleva por lote sigue así; el resto pasa a contarse una vez al mes.
UPDATE "InventoryProduct" p SET "tracking" = 'CONTROLLED'
WHERE EXISTS (SELECT 1 FROM "TreatmentSupply" t WHERE t."productId" = p."id")
   OR EXISTS (SELECT 1 FROM "InventoryStock" s WHERE s."productId" = p."id" AND s."lotCode" <> '');
