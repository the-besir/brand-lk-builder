-- CreateTable
CREATE TABLE "PunchItem" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "no" INTEGER NOT NULL,
    "location" TEXT NOT NULL DEFAULT '',
    "trade" TEXT,
    "vendorId" TEXT,
    "content" TEXT NOT NULL,
    "dueDate" DATE,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "source" TEXT NOT NULL DEFAULT 'staff',
    "doneAt" TIMESTAMP(3),
    "doneBy" TEXT,
    "doneNote" TEXT,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PunchItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PunchPhoto" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "fileId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT '전',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PunchPhoto_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PunchItem_projectId_status_idx" ON "PunchItem"("projectId", "status");

-- CreateIndex
CREATE INDEX "PunchItem_vendorId_status_idx" ON "PunchItem"("vendorId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "PunchItem_projectId_no_key" ON "PunchItem"("projectId", "no");

-- CreateIndex
CREATE UNIQUE INDEX "PunchPhoto_fileId_key" ON "PunchPhoto"("fileId");

-- CreateIndex
CREATE INDEX "PunchPhoto_itemId_idx" ON "PunchPhoto"("itemId");

-- AddForeignKey
ALTER TABLE "PunchItem" ADD CONSTRAINT "PunchItem_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PunchItem" ADD CONSTRAINT "PunchItem_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PunchPhoto" ADD CONSTRAINT "PunchPhoto_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "PunchItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PunchPhoto" ADD CONSTRAINT "PunchPhoto_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "FileObject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

