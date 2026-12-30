-- AI 사용량 메뉴: 캐시 쓰기 토큰 · 호출당 달러 비용
ALTER TABLE "AiUsage" ADD COLUMN "cacheWriteTokens" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "AiUsage" ADD COLUMN "costUsd" DOUBLE PRECISION;
