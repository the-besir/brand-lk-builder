-- CreateTable
CREATE TABLE "WeekReport" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "weekStart" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "data" JSONB NOT NULL,
    "text" TEXT NOT NULL,
    "photoIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "publishedAt" TIMESTAMP(3),
    "publishedBy" TEXT,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WeekReport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "WeekReport_status_idx" ON "WeekReport"("status");

-- CreateIndex
CREATE UNIQUE INDEX "WeekReport_projectId_weekStart_key" ON "WeekReport"("projectId", "weekStart");

-- AddForeignKey
ALTER TABLE "WeekReport" ADD CONSTRAINT "WeekReport_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

