-- CreateEnum
CREATE TYPE "FinishStatus" AS ENUM ('CANDIDATE', 'CONFIRMED', 'ORDERED');

-- CreateTable
CREATE TABLE "Material" (
    "id" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "brand" TEXT,
    "name" TEXT NOT NULL,
    "spec" TEXT,
    "unit" TEXT NOT NULL DEFAULT '개',
    "price" INTEGER NOT NULL DEFAULT 0,
    "cost" INTEGER,
    "vendorId" TEXT,
    "photoId" TEXT,
    "memo" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Material_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinishSelection" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "space" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "materialId" TEXT,
    "name" TEXT NOT NULL,
    "spec" TEXT,
    "qty" DOUBLE PRECISION,
    "unit" TEXT,
    "note" TEXT,
    "status" "FinishStatus" NOT NULL DEFAULT 'CANDIDATE',
    "confirmedAt" TIMESTAMP(3),
    "expenseId" TEXT,
    "by" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FinishSelection_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Material_photoId_key" ON "Material"("photoId");

-- CreateIndex
CREATE INDEX "Material_category_active_idx" ON "Material"("category", "active");

-- CreateIndex
CREATE UNIQUE INDEX "FinishSelection_expenseId_key" ON "FinishSelection"("expenseId");

-- CreateIndex
CREATE INDEX "FinishSelection_projectId_sort_idx" ON "FinishSelection"("projectId", "sort");

-- AddForeignKey
ALTER TABLE "Material" ADD CONSTRAINT "Material_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Material" ADD CONSTRAINT "Material_photoId_fkey" FOREIGN KEY ("photoId") REFERENCES "FileObject"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinishSelection" ADD CONSTRAINT "FinishSelection_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinishSelection" ADD CONSTRAINT "FinishSelection_materialId_fkey" FOREIGN KEY ("materialId") REFERENCES "Material"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinishSelection" ADD CONSTRAINT "FinishSelection_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "Expense"("id") ON DELETE SET NULL ON UPDATE CASCADE;

