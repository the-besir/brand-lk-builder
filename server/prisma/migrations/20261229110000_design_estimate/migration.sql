-- 시안에서 마지막으로 '견적에 넣기' 한 견적 (시안 목록 · 편집 화면의 '견적 있음' 표시)
ALTER TABLE "Design" ADD COLUMN "estimateId" TEXT;
ALTER TABLE "Design" ADD CONSTRAINT "Design_estimateId_fkey" FOREIGN KEY ("estimateId") REFERENCES "Estimate"("id") ON DELETE SET NULL ON UPDATE CASCADE;
