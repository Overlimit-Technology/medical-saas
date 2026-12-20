-- 1.1: vistas únicas de formularios de captación (visitante anónimo por día). Solo crea una tabla nueva.
CREATE TABLE "CrmFormView" (
    "id" TEXT NOT NULL,
    "formId" TEXT NOT NULL,
    "visitorId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CrmFormView_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CrmFormView_formId_visitorId_day_key" ON "CrmFormView"("formId", "visitorId", "day");
CREATE INDEX "CrmFormView_formId_day_idx" ON "CrmFormView"("formId", "day");

ALTER TABLE "CrmFormView" ADD CONSTRAINT "CrmFormView_formId_fkey" FOREIGN KEY ("formId") REFERENCES "CrmForm"("id") ON DELETE CASCADE ON UPDATE CASCADE;
