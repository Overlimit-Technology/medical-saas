-- PS09: registro de control del cifrado clínico (aditiva).
CREATE TABLE IF NOT EXISTS "CryptoCanary" (
    "id" TEXT NOT NULL,
    "keyVersion" TEXT NOT NULL,
    "ciphertext" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CryptoCanary_pkey" PRIMARY KEY ("id")
);
