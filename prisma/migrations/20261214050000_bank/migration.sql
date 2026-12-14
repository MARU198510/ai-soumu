-- CreateEnum
CREATE TYPE "BankTxnStatus" AS ENUM ('NEW', 'MATCHED', 'POSTED', 'LINKED', 'IGNORED');

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "payerName" TEXT;

-- AlterTable
ALTER TABLE "Supplier" ADD COLUMN     "payeeName" TEXT;

-- CreateTable
CREATE TABLE "BankAccount" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "bankName" TEXT,
    "branchName" TEXT,
    "kind" TEXT,
    "number" TEXT,
    "provider" TEXT NOT NULL DEFAULT 'file',
    "externalId" TEXT,
    "balance" INTEGER,
    "balanceAt" TIMESTAMP(3),
    "syncedTo" TIMESTAMP(3),
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BankAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BankTxn" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "amount" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "balance" INTEGER,
    "dedupeKey" TEXT NOT NULL,
    "status" "BankTxnStatus" NOT NULL DEFAULT 'NEW',
    "invoiceId" TEXT,
    "journalId" TEXT,
    "note" TEXT,
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BankTxn_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BankRule" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "keyword" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "accountCode" TEXT NOT NULL,
    "taxIncluded" BOOLEAN NOT NULL DEFAULT false,
    "hits" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BankRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BankApiLink" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'gmo',
    "accessToken" TEXT NOT NULL,
    "refreshToken" TEXT,
    "expiresAt" TIMESTAMP(3),
    "state" TEXT,
    "lastSyncAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BankApiLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BankAccount_companyId_provider_externalId_key" ON "BankAccount"("companyId", "provider", "externalId");

-- CreateIndex
CREATE INDEX "BankTxn_companyId_status_date_idx" ON "BankTxn"("companyId", "status", "date");

-- CreateIndex
CREATE UNIQUE INDEX "BankTxn_accountId_dedupeKey_key" ON "BankTxn"("accountId", "dedupeKey");

-- CreateIndex
CREATE UNIQUE INDEX "BankRule_companyId_keyword_direction_key" ON "BankRule"("companyId", "keyword", "direction");

-- CreateIndex
CREATE UNIQUE INDEX "BankApiLink_companyId_key" ON "BankApiLink"("companyId");

-- AddForeignKey
ALTER TABLE "BankAccount" ADD CONSTRAINT "BankAccount_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankTxn" ADD CONSTRAINT "BankTxn_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankTxn" ADD CONSTRAINT "BankTxn_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "BankAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankRule" ADD CONSTRAINT "BankRule_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankApiLink" ADD CONSTRAINT "BankApiLink_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 振込手数料などの勘定科目
INSERT INTO "Account" ("id", "companyId", "code", "name", "type")
SELECT 'acc661_' || c."id", c."id", '661', '支払手数料', 'EXPENSE' FROM "Company" c
ON CONFLICT DO NOTHING;
