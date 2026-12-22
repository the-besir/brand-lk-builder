-- CreateTable
CREATE TABLE "ChangeOrder" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "reason" TEXT,
    "items" JSONB NOT NULL,
    "supply" INTEGER NOT NULL DEFAULT 0,
    "vat" INTEGER NOT NULL DEFAULT 0,
    "total" INTEGER NOT NULL DEFAULT 0,
    "cost" INTEGER NOT NULL DEFAULT 0,
    "payMode" TEXT NOT NULL DEFAULT 'SEPARATE',
    "dueRule" TEXT DEFAULT 'END_PLUS_3',
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "hash" TEXT,
    "by" TEXT,
    "requestedAt" TIMESTAMP(3),
    "requestedBy" TEXT,
    "approvedVia" TEXT,
    "approvedAt" TIMESTAMP(3),
    "approvedBy" TEXT,
    "approveNote" TEXT,
    "signerName" TEXT,
    "signImage" TEXT,
    "signIp" TEXT,
    "signUa" TEXT,
    "prevAmount" INTEGER,
    "nextAmount" INTEGER,
    "applied" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChangeOrder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ChangeOrder_projectId_status_idx" ON "ChangeOrder"("projectId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ChangeOrder_projectId_seq_key" ON "ChangeOrder"("projectId", "seq");

-- AddForeignKey
ALTER TABLE "ChangeOrder" ADD CONSTRAINT "ChangeOrder_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

