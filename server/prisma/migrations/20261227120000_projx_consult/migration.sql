-- 프로젝트 화면 3단계: 상담 기록 · 안 정해진 것 · 견적상담 · 출퇴근 QR · A/S 추가 항목
-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "consultQuote" JSONB,
ADD COLUMN     "qrLabel" TEXT,
ADD COLUMN     "qrOn" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "qrTokenEnc" TEXT,
ADD COLUMN     "qrTokenHash" TEXT;

-- AlterTable
ALTER TABLE "AsTicket" ADD COLUMN     "extra" JSONB;

-- CreateTable
CREATE TABLE "ConsultLog" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "who" TEXT NOT NULL DEFAULT '',
    "content" TEXT NOT NULL,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "fileIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "summary" JSONB,
    "confirmed" BOOLEAN NOT NULL DEFAULT false,
    "open" BOOLEAN NOT NULL DEFAULT false,
    "openText" TEXT,
    "openFileIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "by" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConsultLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConsultTodo" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "logId" TEXT,
    "text" TEXT NOT NULL,
    "date" DATE,
    "done" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConsultTodo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SiteStamp" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "name" TEXT NOT NULL,
    "trade" TEXT,
    "inAt" TIMESTAMP(3),
    "outAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SiteStamp_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ConsultLog_projectId_createdAt_idx" ON "ConsultLog"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "ConsultTodo_projectId_createdAt_idx" ON "ConsultTodo"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "SiteStamp_projectId_status_idx" ON "SiteStamp"("projectId", "status");

-- CreateIndex
CREATE INDEX "SiteStamp_projectId_date_name_idx" ON "SiteStamp"("projectId", "date", "name");

-- CreateIndex
CREATE UNIQUE INDEX "Project_qrTokenHash_key" ON "Project"("qrTokenHash");

-- AddForeignKey
ALTER TABLE "ConsultLog" ADD CONSTRAINT "ConsultLog_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsultTodo" ADD CONSTRAINT "ConsultTodo_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteStamp" ADD CONSTRAINT "SiteStamp_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

