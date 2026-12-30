-- CreateTable
CREATE TABLE "LicenseState" (
    "id" TEXT NOT NULL DEFAULT 'main',
    "key" TEXT,
    "checkedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "latest" JSONB,
    "notices" JSONB,
    "contact" JSONB,

    CONSTRAINT "LicenseState_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiUsage" (
    "companyId" TEXT NOT NULL,
    "ym" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "AiUsage_pkey" PRIMARY KEY ("companyId","ym")
);

-- AddForeignKey
ALTER TABLE "AiUsage" ADD CONSTRAINT "AiUsage_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

