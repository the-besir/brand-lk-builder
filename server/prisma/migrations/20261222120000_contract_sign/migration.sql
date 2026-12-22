-- CreateTable
CREATE TABLE "ContractSign" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'REQUESTED',
    "snapshot" JSONB NOT NULL,
    "hash" TEXT NOT NULL,
    "requestedBy" TEXT,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "signerName" TEXT,
    "signImage" TEXT,
    "signedAt" TIMESTAMP(3),
    "signIp" TEXT,
    "signUa" TEXT,
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "ContractSign_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ContractSign_projectId_requestedAt_idx" ON "ContractSign"("projectId", "requestedAt");

-- AddForeignKey
ALTER TABLE "ContractSign" ADD CONSTRAINT "ContractSign_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

