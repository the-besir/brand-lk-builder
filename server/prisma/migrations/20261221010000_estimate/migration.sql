-- CreateEnum
CREATE TYPE "EstimateStatus" AS ENUM ('DRAFT', 'SENT', 'CONTRACTED');

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "estimateId" TEXT;

-- CreateTable
CREATE TABLE "Estimate" (
    "id" TEXT NOT NULL,
    "no" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "discountPct" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "status" "EstimateStatus" NOT NULL DEFAULT 'DRAFT',
    "memo" TEXT,
    "by" TEXT,
    "externalRef" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Estimate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EstimateItem" (
    "id" TEXT NOT NULL,
    "estimateId" TEXT NOT NULL,
    "sort" INTEGER NOT NULL,
    "space" TEXT NOT NULL DEFAULT '공통',
    "trade" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "spec" TEXT,
    "unit" TEXT NOT NULL DEFAULT '식',
    "qty" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "price" INTEGER NOT NULL DEFAULT 0,
    "cost" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "EstimateItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Estimate_no_key" ON "Estimate"("no");

-- CreateIndex
CREATE INDEX "Estimate_status_date_idx" ON "Estimate"("status", "date");

-- CreateIndex
CREATE UNIQUE INDEX "Estimate_leadId_version_key" ON "Estimate"("leadId", "version");

-- CreateIndex
CREATE INDEX "EstimateItem_estimateId_sort_idx" ON "EstimateItem"("estimateId", "sort");

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_estimateId_fkey" FOREIGN KEY ("estimateId") REFERENCES "Estimate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Estimate" ADD CONSTRAINT "Estimate_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EstimateItem" ADD CONSTRAINT "EstimateItem_estimateId_fkey" FOREIGN KEY ("estimateId") REFERENCES "Estimate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

