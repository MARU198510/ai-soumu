-- CreateEnum
CREATE TYPE "OnlinePaymentStatus" AS ENUM ('OPEN', 'WAITING', 'PAID', 'REFUNDED', 'CLOSED');

-- CreateTable
CREATE TABLE "PayGateway" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "livemode" BOOLEAN NOT NULL,
    "startAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "konbini" BOOLEAN NOT NULL DEFAULT false,
    "paypay" BOOLEAN NOT NULL DEFAULT false,
    "lastSyncAt" TIMESTAMP(3),
    "lastError" TEXT,

    CONSTRAINT "PayGateway_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OnlinePayment" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "invoiceId" TEXT,
    "posSaleId" TEXT,
    "linkId" TEXT,
    "url" TEXT,
    "amount" INTEGER NOT NULL,
    "livemode" BOOLEAN NOT NULL,
    "status" "OnlinePaymentStatus" NOT NULL DEFAULT 'OPEN',
    "method" TEXT,
    "paymentIntentId" TEXT,
    "paidAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "excess" INTEGER NOT NULL DEFAULT 0,
    "refunded" INTEGER NOT NULL DEFAULT 0,
    "cart" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OnlinePayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayTxn" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "extId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "sourceId" TEXT,
    "amount" INTEGER NOT NULL,
    "fee" INTEGER NOT NULL DEFAULT 0,
    "feeTax" INTEGER NOT NULL DEFAULT 0,
    "at" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL,
    "paymentId" TEXT,
    "journalId" TEXT,
    "note" TEXT,

    CONSTRAINT "PayTxn_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PayGateway_companyId_key" ON "PayGateway"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "OnlinePayment_linkId_key" ON "OnlinePayment"("linkId");

-- CreateIndex
CREATE UNIQUE INDEX "OnlinePayment_paymentIntentId_key" ON "OnlinePayment"("paymentIntentId");

-- CreateIndex
CREATE INDEX "OnlinePayment_companyId_status_idx" ON "OnlinePayment"("companyId", "status");

-- CreateIndex
CREATE INDEX "OnlinePayment_invoiceId_idx" ON "OnlinePayment"("invoiceId");

-- CreateIndex
CREATE INDEX "PayTxn_companyId_status_at_idx" ON "PayTxn"("companyId", "status", "at");

-- CreateIndex
CREATE UNIQUE INDEX "PayTxn_companyId_extId_key" ON "PayTxn"("companyId", "extId");

-- AddForeignKey
ALTER TABLE "PayGateway" ADD CONSTRAINT "PayGateway_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnlinePayment" ADD CONSTRAINT "OnlinePayment_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayTxn" ADD CONSTRAINT "PayTxn_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

