-- 인스타 · 스레드를 더비서 라이트와 같은 모양으로: 게시물 + 사진 · 영상(SnsMedia) + 채널별 결과(SnsTarget) + 댓글(SnsComment).
-- 승인함(sns.post)을 거치지 않고 바로 · 예약 게시한다. 예전 게시물은 사진 · 결과를 새 표로 옮긴다.

-- 새 칸
ALTER TABLE "SnsPost"
ADD COLUMN "channels" TEXT[],
ADD COLUMN "hashtags" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "memo" TEXT NOT NULL DEFAULT '',
ADD COLUMN "publishedAt" TIMESTAMP(3),
ADD COLUMN "scheduledAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "SnsMedia" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "fileId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "photoId" TEXT,
    CONSTRAINT "SnsMedia_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SnsTarget" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "caption" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "url" TEXT,
    "externalId" TEXT,
    "error" TEXT,
    "doneAt" TIMESTAMP(3),
    CONSTRAINT "SnsTarget_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SnsComment" (
    "id" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "author" TEXT,
    "body" TEXT NOT NULL,
    "writtenAt" TIMESTAMP(3) NOT NULL,
    "postExternalId" TEXT NOT NULL,
    "postCaption" TEXT NOT NULL DEFAULT '',
    "postThumb" TEXT,
    "postUrl" TEXT,
    "draft" TEXT,
    "replyStatus" TEXT NOT NULL DEFAULT 'none',
    "replyBody" TEXT,
    "replyAt" TIMESTAMP(3),
    "replyError" TEXT,
    "replyExternalId" TEXT,
    "replyBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SnsComment_pkey" PRIMARY KEY ("id")
);

-- 예전 게시물 옮기기: instagram → ig(피드), threads → th
UPDATE "SnsPost" SET "channels" = ARRAY(
  SELECT CASE x WHEN 'instagram' THEN 'ig' WHEN 'threads' THEN 'th' ELSE x END FROM unnest("platforms") AS x
);
-- 사진: 고른 현장 사진의 파일을 같이 쓴다 (지워진 사진은 뺀다)
INSERT INTO "SnsMedia" ("id", "postId", "fileId", "kind", "order", "photoId")
SELECT gen_random_uuid()::text, p."id", sp."fileId", 'image', (t.ord - 1)::int, sp."id"
FROM "SnsPost" p
CROSS JOIN LATERAL unnest(p."photoIds") WITH ORDINALITY AS t(pid, ord)
JOIN "SitePhoto" sp ON sp."id" = t.pid;
-- 채널별 결과: 올린 게시물은 done(링크), 아니면 아직 안 올린 것
INSERT INTO "SnsTarget" ("id", "postId", "channel", "caption", "status", "url", "doneAt")
SELECT gen_random_uuid()::text, p."id",
  CASE x WHEN 'instagram' THEN 'ig' ELSE 'th' END,
  CASE x WHEN 'threads' THEN left(p."caption", 500) ELSE p."caption" END,
  CASE WHEN p."status" = 'POSTED' THEN 'done' ELSE 'pending' END,
  CASE WHEN p."status" = 'POSTED' THEN p."links" ->> x END,
  CASE WHEN p."status" = 'POSTED' THEN p."postedAt" END
FROM "SnsPost" p CROSS JOIN LATERAL unnest(p."platforms") AS x;
UPDATE "SnsPost" SET "publishedAt" = "postedAt" WHERE "status" = 'POSTED';
-- 상태: 올림 → done, 그 밖(작성 중 · 승인 대기 · 예약 · 실패 · 반려) → draft
UPDATE "SnsPost" SET "status" = CASE WHEN "status" = 'POSTED' THEN 'done' ELSE 'draft' END;
-- 승인함에 남은 게시 요청은 거둔다 (이제 승인함을 거치지 않는다)
UPDATE "Approval" SET "status" = 'REJECTED', "reason" = '인스타 · 스레드는 이제 승인 없이 바로 · 예약 게시해요', "decidedAt" = NOW()
WHERE "kind" = 'sns.post' AND "status" IN ('PENDING', 'APPROVED');

-- 옛 칸 지우기
ALTER TABLE "SnsPost" DROP COLUMN "approvalId",
DROP COLUMN "links",
DROP COLUMN "manual",
DROP COLUMN "photoIds",
DROP COLUMN "platforms",
DROP COLUMN "postedAt",
ALTER COLUMN "status" SET DEFAULT 'draft';

-- CreateIndex
CREATE INDEX "SnsMedia_postId_idx" ON "SnsMedia"("postId");
CREATE INDEX "SnsMedia_fileId_idx" ON "SnsMedia"("fileId");
CREATE UNIQUE INDEX "SnsTarget_postId_channel_key" ON "SnsTarget"("postId", "channel");
CREATE UNIQUE INDEX "SnsComment_externalId_key" ON "SnsComment"("externalId");
CREATE INDEX "SnsComment_replyStatus_writtenAt_idx" ON "SnsComment"("replyStatus", "writtenAt");
CREATE INDEX "SnsComment_writtenAt_idx" ON "SnsComment"("writtenAt");
CREATE INDEX "SnsPost_status_scheduledAt_idx" ON "SnsPost"("status", "scheduledAt");

-- AddForeignKey
ALTER TABLE "SnsMedia" ADD CONSTRAINT "SnsMedia_postId_fkey" FOREIGN KEY ("postId") REFERENCES "SnsPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SnsMedia" ADD CONSTRAINT "SnsMedia_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "FileObject"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SnsTarget" ADD CONSTRAINT "SnsTarget_postId_fkey" FOREIGN KEY ("postId") REFERENCES "SnsPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;
