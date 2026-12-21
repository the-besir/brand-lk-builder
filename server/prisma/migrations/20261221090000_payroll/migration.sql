-- CreateEnum
CREATE TYPE "PayKind" AS ENUM ('MONTHLY', 'DAILY');

-- CreateEnum
CREATE TYPE "PayStubStatus" AS ENUM ('DRAFT', 'PAID');

-- CreateTable
CREATE TABLE "PayWorker" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "PayKind" NOT NULL DEFAULT 'DAILY',
    "trade" TEXT,
    "phoneEnc" TEXT,
    "bankAccountEnc" TEXT,
    "monthly" INTEGER,
    "daily" INTEGER,
    "taxMode" TEXT NOT NULL DEFAULT 'DAILY_TAX',
    "memo" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayWorker_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayDay" (
    "id" TEXT NOT NULL,
    "workerId" TEXT NOT NULL,
    "projectId" TEXT,
    "date" DATE NOT NULL,
    "units" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "rate" INTEGER NOT NULL,
    "memo" TEXT,
    "by" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayDay_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayStub" (
    "id" TEXT NOT NULL,
    "workerId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "base" INTEGER NOT NULL,
    "days" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "extra" INTEGER NOT NULL DEFAULT 0,
    "deduction" INTEGER NOT NULL DEFAULT 0,
    "deductionNote" TEXT,
    "net" INTEGER NOT NULL,
    "status" "PayStubStatus" NOT NULL DEFAULT 'DRAFT',
    "paidAt" DATE,
    "method" TEXT,
    "memo" TEXT,
    "by" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayStub_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PayWorker_active_kind_idx" ON "PayWorker"("active", "kind");

-- CreateIndex
CREATE INDEX "PayDay_date_idx" ON "PayDay"("date");

-- CreateIndex
CREATE INDEX "PayDay_projectId_idx" ON "PayDay"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "PayDay_workerId_date_key" ON "PayDay"("workerId", "date");

-- CreateIndex
CREATE INDEX "PayStub_month_idx" ON "PayStub"("month");

-- CreateIndex
CREATE INDEX "PayStub_paidAt_idx" ON "PayStub"("paidAt");

-- CreateIndex
CREATE UNIQUE INDEX "PayStub_workerId_month_key" ON "PayStub"("workerId", "month");

-- AddForeignKey
ALTER TABLE "PayDay" ADD CONSTRAINT "PayDay_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "PayWorker"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayDay" ADD CONSTRAINT "PayDay_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayStub" ADD CONSTRAINT "PayStub_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "PayWorker"("id") ON DELETE CASCADE ON UPDATE CASCADE;

