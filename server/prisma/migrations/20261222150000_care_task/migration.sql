-- CreateTable
CREATE TABLE "CareTask" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "dueOn" DATE NOT NULL,
    "until" DATE,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "notifiedAt" TIMESTAMP(3),
    "doneAt" TIMESTAMP(3),
    "doneBy" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CareTask_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CareTask_status_dueOn_idx" ON "CareTask"("status", "dueOn");

-- CreateIndex
CREATE UNIQUE INDEX "CareTask_projectId_kind_key" ON "CareTask"("projectId", "kind");

-- AddForeignKey
ALTER TABLE "CareTask" ADD CONSTRAINT "CareTask_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

