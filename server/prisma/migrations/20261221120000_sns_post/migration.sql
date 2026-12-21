-- CreateTable
CREATE TABLE "SnsPost" (
    "id" TEXT NOT NULL,
    "projectId" TEXT,
    "platforms" TEXT[],
    "caption" TEXT NOT NULL,
    "photoIds" TEXT[],
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "approvalId" TEXT,
    "manual" BOOLEAN NOT NULL DEFAULT false,
    "links" JSONB,
    "postedAt" TIMESTAMP(3),
    "by" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SnsPost_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SnsPost_createdAt_idx" ON "SnsPost"("createdAt");

-- AddForeignKey
ALTER TABLE "SnsPost" ADD CONSTRAINT "SnsPost_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

