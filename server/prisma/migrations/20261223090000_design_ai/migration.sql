-- AlterTable
ALTER TABLE "Design" ADD COLUMN     "source" JSONB;

-- AlterTable
ALTER TABLE "DesignShot" ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'capture';

-- CreateTable
CREATE TABLE "DesignTask" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "designId" TEXT,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'running',
    "input" JSONB NOT NULL,
    "error" TEXT,
    "shotId" TEXT,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "DesignTask_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DesignTask_leadId_createdAt_idx" ON "DesignTask"("leadId", "createdAt");

-- CreateIndex
CREATE INDEX "DesignTask_kind_createdAt_idx" ON "DesignTask"("kind", "createdAt");

-- AddForeignKey
ALTER TABLE "DesignTask" ADD CONSTRAINT "DesignTask_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DesignTask" ADD CONSTRAINT "DesignTask_designId_fkey" FOREIGN KEY ("designId") REFERENCES "Design"("id") ON DELETE SET NULL ON UPDATE CASCADE;

