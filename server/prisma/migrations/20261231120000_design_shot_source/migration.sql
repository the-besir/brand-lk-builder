-- AI 실사가 원본 3D 캡처를 대신: 실사(render)에 원본 캡처를 적어 둔다
ALTER TABLE "DesignShot" ADD COLUMN "sourceId" TEXT;
CREATE INDEX "DesignShot_sourceId_idx" ON "DesignShot"("sourceId");
ALTER TABLE "DesignShot" ADD CONSTRAINT "DesignShot_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "DesignShot"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 예전 실사: 다 끝난 실사화 기록의 원본 캡처로 짝짓고, 원본 자리(순서)로 옮긴다
UPDATE "DesignShot" r
SET "sourceId" = c."id", "sort" = c."sort"
FROM "DesignTask" t, "DesignShot" c
WHERE t."kind" = 'render'
  AND t."status" = 'done'
  AND t."shotId" = r."id"
  AND r."kind" = 'render'
  AND c."id" = t."input"->>'shotId'
  AND c."designId" = r."designId"
  AND c."kind" = 'capture';
