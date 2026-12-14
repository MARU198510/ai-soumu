-- AlterTable
ALTER TABLE "PosSale" ADD COLUMN     "extId" TEXT,
ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'AI総務';

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "smaregiHash" TEXT,
ADD COLUMN     "smaregiId" TEXT;

-- AlterTable
ALTER TABLE "StockMovement" ADD COLUMN     "fromSmaregi" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "smaregiPushedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "SmaregiLink" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "importSales" BOOLEAN NOT NULL DEFAULT true,
    "pushProducts" BOOLEAN NOT NULL DEFAULT true,
    "pushStock" BOOLEAN NOT NULL DEFAULT true,
    "categoryId" TEXT,
    "importFrom" TIMESTAMP(3) NOT NULL,
    "txCursor" TIMESTAMP(3),
    "stockFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSyncAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SmaregiLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SmaregiStore" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "storeName" TEXT NOT NULL,
    "warehouseId" TEXT,

    CONSTRAINT "SmaregiStore_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SmaregiSyncLog" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ok" BOOLEAN NOT NULL,
    "summary" TEXT NOT NULL,
    "detail" TEXT,

    CONSTRAINT "SmaregiSyncLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SmaregiLink_companyId_key" ON "SmaregiLink"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "SmaregiStore_companyId_storeId_key" ON "SmaregiStore"("companyId", "storeId");

-- CreateIndex
CREATE INDEX "SmaregiSyncLog_companyId_at_idx" ON "SmaregiSyncLog"("companyId", "at");

-- CreateIndex
CREATE UNIQUE INDEX "PosSale_companyId_extId_key" ON "PosSale"("companyId", "extId");

-- CreateIndex
CREATE UNIQUE INDEX "Product_companyId_smaregiId_key" ON "Product"("companyId", "smaregiId");

-- CreateIndex
CREATE INDEX "StockMovement_warehouseId_smaregiPushedAt_idx" ON "StockMovement"("warehouseId", "smaregiPushedAt");

-- AddForeignKey
ALTER TABLE "SmaregiLink" ADD CONSTRAINT "SmaregiLink_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SmaregiStore" ADD CONSTRAINT "SmaregiStore_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SmaregiStore" ADD CONSTRAINT "SmaregiStore_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "Warehouse"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SmaregiSyncLog" ADD CONSTRAINT "SmaregiSyncLog_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

