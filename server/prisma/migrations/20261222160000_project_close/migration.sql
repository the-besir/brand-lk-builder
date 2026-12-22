-- CreateTable
CREATE TABLE "ProjectClose" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "closedOn" DATE NOT NULL,
    "snapshot" JSONB NOT NULL,
    "note" TEXT,
    "closedBy" TEXT,
    "closedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reopenedAt" TIMESTAMP(3),
    "reopenedBy" TEXT,
    "reopenNote" TEXT,

    CONSTRAINT "ProjectClose_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProjectClose_status_closedOn_idx" ON "ProjectClose"("status", "closedOn");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectClose_projectId_version_key" ON "ProjectClose"("projectId", "version");

-- AddForeignKey
ALTER TABLE "ProjectClose" ADD CONSTRAINT "ProjectClose_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

