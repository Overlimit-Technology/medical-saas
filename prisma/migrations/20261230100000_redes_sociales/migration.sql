-- F-047: calendario de publicaciones para las redes de la clínica. Solo agrega una tabla.
CREATE TABLE "SocialPost" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "text" TEXT NOT NULL DEFAULT '',
    "networks" TEXT[],
    "imageUrl" TEXT,
    "scheduledAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "publishedById" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SocialPost_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SocialPost_clinicId_scheduledAt_idx" ON "SocialPost"("clinicId", "scheduledAt");
ALTER TABLE "SocialPost" ADD CONSTRAINT "SocialPost_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;
