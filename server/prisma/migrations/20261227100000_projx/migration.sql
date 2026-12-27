-- 프로젝트 화면(projx): 상태 셋(견적중 · 상담중 · 중단)과 현장 칸(별칭 · 색 · 상황 · 고객 · 담당자 여럿 · 출입 번호 · A/S 기간 · 휴지통)
ALTER TYPE "ProjectStatus" ADD VALUE 'QUOTING';
ALTER TYPE "ProjectStatus" ADD VALUE 'ON_HOLD';
ALTER TYPE "ProjectStatus" ADD VALUE 'HALTED';

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "alias" TEXT,
ADD COLUMN     "asMonths" INTEGER NOT NULL DEFAULT 12,
ADD COLUMN     "colorKey" TEXT,
ADD COLUMN     "customerEmail" TEXT,
ADD COLUMN     "customerName" TEXT,
ADD COLUMN     "customerPhone" TEXT,
ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "deletedBy" TEXT,
ADD COLUMN     "doorCode" TEXT,
ADD COLUMN     "expectedAmount" INTEGER,
ADD COLUMN     "extraCustomers" TEXT,
ADD COLUMN     "managerIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "siteInfo" TEXT,
ADD COLUMN     "situationMemo" TEXT,
ADD COLUMN     "source" TEXT;

-- CreateIndex
CREATE INDEX "Project_deletedAt_idx" ON "Project"("deletedAt");


-- 지금 담당자 한 명을 담당자 목록으로
UPDATE "Project" SET "managerIds" = ARRAY["managerId"] WHERE "managerId" IS NOT NULL;
