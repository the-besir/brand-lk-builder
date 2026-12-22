-- CreateTable
CREATE TABLE "Message" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "refId" TEXT NOT NULL,
    "projectId" TEXT,
    "toName" TEXT NOT NULL,
    "toEnc" TEXT,
    "toMask" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'REQUESTED',
    "manual" BOOLEAN NOT NULL DEFAULT false,
    "approvalId" TEXT,
    "providerId" TEXT,
    "sentAt" TIMESTAMP(3),
    "by" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Message_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Message_kind_refId_createdAt_idx" ON "Message"("kind", "refId", "createdAt");

-- CreateIndex
CREATE INDEX "Message_createdAt_idx" ON "Message"("createdAt");

