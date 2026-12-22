-- AlterTable
ALTER TABLE "Estimate" ADD COLUMN     "linkOn" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "linkTokenEnc" TEXT,
ADD COLUMN     "linkTokenHash" TEXT,
ADD COLUMN     "linkViewedAt" TIMESTAMP(3),
ADD COLUMN     "linkViews" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE UNIQUE INDEX "Estimate_linkTokenHash_key" ON "Estimate"("linkTokenHash");

