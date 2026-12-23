-- 문자(솔라피) 발송 기능 제거: 손님 자동 안내 칸과 문자 기록 표를 지운다
-- AlterTable
ALTER TABLE "Project" DROP COLUMN "notifyKinds",
DROP COLUMN "notifyOn";

-- DropTable
DROP TABLE "Message";

-- 남은 문자 승인 대기는 반려로 닫는다 (실행기가 없어짐)
UPDATE "Approval" SET "status" = 'REJECTED', "reason" = '문자 기능 제거', "decidedAt" = NOW()
WHERE "kind" = 'message.send' AND "status" IN ('PENDING', 'APPROVED');
