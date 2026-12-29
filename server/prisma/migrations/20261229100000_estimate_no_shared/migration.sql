-- 같은 문의의 견적 버전은 같은 번호(차수만 다름): 번호 유일 제약을 풀고 찾기용 색인으로
DROP INDEX "Estimate_no_key";
CREATE INDEX "Estimate_no_idx" ON "Estimate"("no");
