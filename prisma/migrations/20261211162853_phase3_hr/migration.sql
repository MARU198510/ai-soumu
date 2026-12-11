-- AlterTable
ALTER TABLE "Company" ADD COLUMN     "empInsKind" TEXT NOT NULL DEFAULT '一般',
ADD COLUMN     "healthRate" DECIMAL(5,3) NOT NULL DEFAULT 9.85,
ADD COLUMN     "kenpoPref" TEXT NOT NULL DEFAULT '東京都',
ADD COLUMN     "payDay" INTEGER NOT NULL DEFAULT 25,
ADD COLUMN     "scheduledHours" INTEGER NOT NULL DEFAULT 160;

-- AlterTable
ALTER TABLE "Employee" ADD COLUMN     "address" TEXT,
ADD COLUMN     "bankAccount" TEXT,
ADD COLUMN     "birthDate" TIMESTAMP(3),
ADD COLUMN     "dependents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "emergencyContact" TEXT,
ADD COLUMN     "employmentInsured" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "familyAllowance" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "fixedOvertimePay" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "gender" TEXT,
ADD COLUMN     "housingAllowance" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "jobTitle" TEXT,
ADD COLUMN     "leftOn" TIMESTAMP(3),
ADD COLUMN     "positionAllowance" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "residentTaxMonthly" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "socialIns" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "stdMonthly" INTEGER;

-- AlterTable
ALTER TABLE "Payslip" ADD COLUMN     "absenceDeduct" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "allowances" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "careIns" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "childSupport" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "holidayMin" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "lateNightMin" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "overtimeMin" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "stdMonthly" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "workDays" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "BonusRun" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "paidOn" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BonusRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BonusSlip" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "stdBonus" INTEGER NOT NULL,
    "healthIns" INTEGER NOT NULL,
    "careIns" INTEGER NOT NULL,
    "childSupport" INTEGER NOT NULL,
    "pension" INTEGER NOT NULL,
    "employmentIns" INTEGER NOT NULL,
    "incomeTax" INTEGER NOT NULL,
    "deductions" INTEGER NOT NULL,
    "net" INTEGER NOT NULL,

    CONSTRAINT "BonusSlip_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeaveGrant" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "grantedOn" TIMESTAMP(3) NOT NULL,
    "expiresOn" TIMESTAMP(3) NOT NULL,
    "days" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeaveGrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeaveRequest" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "days" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "reason" TEXT,
    "status" TEXT NOT NULL DEFAULT '申請中',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeaveRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "YearEndAdjustment" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "lifeInsurance" INTEGER NOT NULL DEFAULT 0,
    "earthquakeIns" INTEGER NOT NULL DEFAULT 0,
    "smallBizMutual" INTEGER NOT NULL DEFAULT 0,
    "hasSpouse" BOOLEAN NOT NULL DEFAULT false,
    "dependents" INTEGER NOT NULL DEFAULT 0,
    "otherSocialIns" INTEGER NOT NULL DEFAULT 0,
    "housingLoanCredit" INTEGER NOT NULL DEFAULT 0,
    "totalPay" INTEGER NOT NULL DEFAULT 0,
    "employmentIncome" INTEGER NOT NULL DEFAULT 0,
    "socialIns" INTEGER NOT NULL DEFAULT 0,
    "deductionsTotal" INTEGER NOT NULL DEFAULT 0,
    "taxable" INTEGER NOT NULL DEFAULT 0,
    "annualTax" INTEGER NOT NULL DEFAULT 0,
    "withheld" INTEGER NOT NULL DEFAULT 0,
    "difference" INTEGER NOT NULL DEFAULT 0,
    "finalizedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "YearEndAdjustment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BonusRun_companyId_idx" ON "BonusRun"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "LeaveGrant_employeeId_grantedOn_key" ON "LeaveGrant"("employeeId", "grantedOn");

-- CreateIndex
CREATE UNIQUE INDEX "YearEndAdjustment_employeeId_year_key" ON "YearEndAdjustment"("employeeId", "year");

-- AddForeignKey
ALTER TABLE "BonusSlip" ADD CONSTRAINT "BonusSlip_runId_fkey" FOREIGN KEY ("runId") REFERENCES "BonusRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BonusSlip" ADD CONSTRAINT "BonusSlip_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveGrant" ADD CONSTRAINT "LeaveGrant_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "YearEndAdjustment" ADD CONSTRAINT "YearEndAdjustment_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
