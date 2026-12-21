-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "shareOn" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "shareSections" TEXT[] DEFAULT ARRAY['sched', 'photos', 'finish', 'pay']::TEXT[],
ADD COLUMN     "shareTokenEnc" TEXT,
ADD COLUMN     "shareTokenHash" TEXT,
ADD COLUMN     "shareViewedAt" TIMESTAMP(3),
ADD COLUMN     "shareViews" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "SitePhoto" ADD COLUMN     "hidden" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE UNIQUE INDEX "Project_shareTokenHash_key" ON "Project"("shareTokenHash");

