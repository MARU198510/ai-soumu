-- CreateEnum
CREATE TYPE "CardTxnStatus" AS ENUM ('NEW', 'POSTED', 'IGNORED');

-- CreateTable
CREATE TABLE "CardAccount" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "issuer" TEXT NOT NULL DEFAULT 'other',
    "last4" TEXT,
    "payDay" INTEGER,
    "bankKeyword" TEXT,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CardAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CardTxn" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "cardId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "amount" INTEGER NOT NULL,
    "payAmount" INTEGER NOT NULL,
    "payDate" TIMESTAMP(3),
    "merchant" TEXT NOT NULL,
    "userName" TEXT,
    "overseas" BOOLEAN NOT NULL DEFAULT false,
    "baseKey" TEXT NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "status" "CardTxnStatus" NOT NULL DEFAULT 'NEW',
    "journalId" TEXT,
    "note" TEXT,
    "settledBy" TEXT,
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CardTxn_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CardTxn_companyId_status_date_idx" ON "CardTxn"("companyId", "status", "date");

-- CreateIndex
CREATE INDEX "CardTxn_cardId_payDate_idx" ON "CardTxn"("cardId", "payDate");

-- CreateIndex
CREATE UNIQUE INDEX "CardTxn_cardId_dedupeKey_key" ON "CardTxn"("cardId", "dedupeKey");

-- AddForeignKey
ALTER TABLE "CardAccount" ADD CONSTRAINT "CardAccount_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardTxn" ADD CONSTRAINT "CardTxn_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardTxn" ADD CONSTRAINT "CardTxn_cardId_fkey" FOREIGN KEY ("cardId") REFERENCES "CardAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

