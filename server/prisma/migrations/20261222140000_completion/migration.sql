-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "completedOn" DATE;

-- CreateTable
CREATE TABLE "Completion" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'REQUESTED',
    "completedOn" DATE NOT NULL,
    "snapshot" JSONB NOT NULL,
    "hash" TEXT NOT NULL,
    "requestedBy" TEXT,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "signerName" TEXT,
    "signImage" TEXT,
    "signedAt" TIMESTAMP(3),
    "signIp" TEXT,
    "signUa" TEXT,
    "recordNote" TEXT,
    "recordedBy" TEXT,
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "Completion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Completion_projectId_requestedAt_idx" ON "Completion"("projectId", "requestedAt");

-- AddForeignKey
ALTER TABLE "Completion" ADD CONSTRAINT "Completion_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

