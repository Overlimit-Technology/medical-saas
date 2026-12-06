-- XC13: esquema de campos por sede para los tipos de atención de fábrica, con versiones (aditiva).
CREATE TABLE "AttentionSchema" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "typeKey" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "blocks" JSONB NOT NULL,
    "noteFormat" TEXT,
    "durationMinutes" INTEGER,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AttentionSchema_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AttentionSchemaVersion" (
    "id" TEXT NOT NULL,
    "schemaId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "blocks" JSONB NOT NULL,
    "noteFormat" TEXT,
    "durationMinutes" INTEGER,
    "summary" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AttentionSchemaVersion_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AttentionSchema_clinicId_typeKey_key" ON "AttentionSchema"("clinicId", "typeKey");
CREATE UNIQUE INDEX "AttentionSchemaVersion_schemaId_version_key" ON "AttentionSchemaVersion"("schemaId", "version");

ALTER TABLE "AttentionSchemaVersion" ADD CONSTRAINT "AttentionSchemaVersion_schemaId_fkey" FOREIGN KEY ("schemaId") REFERENCES "AttentionSchema"("id") ON DELETE CASCADE ON UPDATE CASCADE;
