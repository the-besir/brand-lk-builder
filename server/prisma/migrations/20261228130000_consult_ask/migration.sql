-- AlterTable
ALTER TABLE "Project" ALTER COLUMN "shareSections" SET DEFAULT ARRAY['sched', 'photos', 'finish', 'pay', 'as', 'ask']::TEXT[];

-- CreateTable
CREATE TABLE "ConsultAsk" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "who" TEXT NOT NULL DEFAULT '',
    "question" TEXT NOT NULL,
    "quote" TEXT,
    "askedOn" DATE,
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "reply" TEXT,
    "memo" TEXT,
    "managerId" TEXT,
    "open" BOOLEAN NOT NULL DEFAULT true,
    "fileIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "by" TEXT,
    "doneAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConsultAsk_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ConsultAsk_projectId_createdAt_idx" ON "ConsultAsk"("projectId", "createdAt");

-- AddForeignKey
ALTER TABLE "ConsultAsk" ADD CONSTRAINT "ConsultAsk_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- 이미 있는 현장도 고객 페이지에 '요청 처리 현황'을 켠다 (공개한 요청이 있을 때만 화면에 나온다)
UPDATE "Project" SET "shareSections" = array_append("shareSections", 'ask') WHERE NOT ('ask' = ANY("shareSections"));
