-- 프로젝트 화면 2단계: 메모 · 드라이브 자료 · 현장일지 공정 · 고객 공개
-- AlterTable
ALTER TABLE "SiteLog" ADD COLUMN     "open" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "trades" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "ProjectMemo" (
    "id" TEXT NOT NULL,
    "projectId" TEXT,
    "tag" TEXT NOT NULL DEFAULT '기타',
    "title" TEXT,
    "content" TEXT NOT NULL,
    "fileIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "folder" TEXT,
    "homePinned" BOOLEAN NOT NULL DEFAULT false,
    "by" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProjectMemo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DriveDoc" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "fileId" TEXT NOT NULL,
    "folder" TEXT NOT NULL,
    "sub" TEXT,
    "title" TEXT NOT NULL,
    "shared" BOOLEAN NOT NULL DEFAULT false,
    "root" TEXT,
    "no" INTEGER NOT NULL DEFAULT 1,
    "by" TEXT,
    "deletedAt" TIMESTAMP(3),
    "deletedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DriveDoc_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProjectMemo_projectId_createdAt_idx" ON "ProjectMemo"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "DriveDoc_projectId_folder_idx" ON "DriveDoc"("projectId", "folder");

-- CreateIndex
CREATE INDEX "DriveDoc_root_idx" ON "DriveDoc"("root");

-- CreateIndex
CREATE INDEX "DriveDoc_fileId_idx" ON "DriveDoc"("fileId");

-- AddForeignKey
ALTER TABLE "ProjectMemo" ADD CONSTRAINT "ProjectMemo_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DriveDoc" ADD CONSTRAINT "DriveDoc_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DriveDoc" ADD CONSTRAINT "DriveDoc_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "FileObject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

