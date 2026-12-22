-- CreateTable
CREATE TABLE "Survey" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "score" INTEGER,
    "trades" JSONB,
    "good" TEXT,
    "improve" TEXT,
    "answeredAt" TIMESTAMP(3),
    "reviewAt" TIMESTAMP(3),
    "followNeeded" BOOLEAN NOT NULL DEFAULT false,
    "followAt" TIMESTAMP(3),
    "followBy" TEXT,
    "followNote" TEXT,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Survey_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Survey_projectId_key" ON "Survey"("projectId");

-- CreateIndex
CREATE INDEX "Survey_status_idx" ON "Survey"("status");

-- CreateIndex
CREATE INDEX "Survey_followNeeded_idx" ON "Survey"("followNeeded");

-- AddForeignKey
ALTER TABLE "Survey" ADD CONSTRAINT "Survey_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

