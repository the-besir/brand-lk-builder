-- 협력팀 보고 (일정 모아보기 링크에서 보낸 작업 완료 · 사진 · 메모)
CREATE TABLE "VendorReport" (
    "id" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "by" TEXT NOT NULL,
    "text" TEXT,
    "done" BOOLEAN NOT NULL DEFAULT false,
    "photoIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "VendorReport_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "VendorReport_taskId_createdAt_idx" ON "VendorReport"("taskId", "createdAt");
CREATE INDEX "VendorReport_projectId_createdAt_idx" ON "VendorReport"("projectId", "createdAt");
CREATE INDEX "VendorReport_vendorId_createdAt_idx" ON "VendorReport"("vendorId", "createdAt");
