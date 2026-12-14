-- F-048: landings armadas con el editor. Solo crea una tabla y agrega una columna opcional (no toca datos).
CREATE TABLE "ClinicLandingPage" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "blocks" JSONB NOT NULL DEFAULT '[]',
    "published" BOOLEAN NOT NULL DEFAULT false,
    "publishedAt" TIMESTAMP(3),
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClinicLandingPage_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ClinicLandingPage_slug_key" ON "ClinicLandingPage"("slug");
CREATE INDEX "ClinicLandingPage_clinicId_archived_createdAt_idx" ON "ClinicLandingPage"("clinicId", "archived", "createdAt");

ALTER TABLE "ClinicLandingPage" ADD CONSTRAINT "ClinicLandingPage_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ClinicLandingPage" ADD CONSTRAINT "ClinicLandingPage_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ClinicPageView" ADD COLUMN "landingId" TEXT;
CREATE INDEX "ClinicPageView_landingId_kind_idx" ON "ClinicPageView"("landingId", "kind");
ALTER TABLE "ClinicPageView" ADD CONSTRAINT "ClinicPageView_landingId_fkey" FOREIGN KEY ("landingId") REFERENCES "ClinicLandingPage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
