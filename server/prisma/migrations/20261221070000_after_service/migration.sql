-- CreateEnum
CREATE TYPE "AsStatus" AS ENUM ('RECEIVED', 'SCHEDULED', 'DONE', 'CANCELED');

-- AlterTable
ALTER TABLE "Project" ALTER COLUMN "shareSections" SET DEFAULT ARRAY['sched', 'photos', 'finish', 'pay', 'as']::TEXT[];

-- CreateTable
CREATE TABLE "AsTicket" (
    "id" TEXT NOT NULL,
    "no" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "trade" TEXT,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL DEFAULT '',
    "source" TEXT NOT NULL DEFAULT '전화',
    "reporterName" TEXT,
    "reporterPhoneEnc" TEXT,
    "status" "AsStatus" NOT NULL DEFAULT 'RECEIVED',
    "visitAt" TIMESTAMP(3),
    "vendorId" TEXT,
    "assigneeId" TEXT,
    "charged" BOOLEAN NOT NULL DEFAULT false,
    "cost" INTEGER,
    "resolution" TEXT,
    "doneAt" TIMESTAMP(3),
    "by" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AsTicket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AsPhoto" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "fileId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT '접수',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AsPhoto_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AsTicket_no_key" ON "AsTicket"("no");

-- CreateIndex
CREATE INDEX "AsTicket_projectId_createdAt_idx" ON "AsTicket"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "AsTicket_status_visitAt_idx" ON "AsTicket"("status", "visitAt");

-- CreateIndex
CREATE UNIQUE INDEX "AsPhoto_fileId_key" ON "AsPhoto"("fileId");

-- CreateIndex
CREATE INDEX "AsPhoto_ticketId_idx" ON "AsPhoto"("ticketId");

-- AddForeignKey
ALTER TABLE "AsTicket" ADD CONSTRAINT "AsTicket_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AsTicket" ADD CONSTRAINT "AsTicket_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AsPhoto" ADD CONSTRAINT "AsPhoto_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "AsTicket"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AsPhoto" ADD CONSTRAINT "AsPhoto_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "FileObject"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- 이미 고객 페이지 묶음을 정해 둔 현장에도 A/S 접수를 켠다
UPDATE "Project" SET "shareSections" = array_append("shareSections", 'as') WHERE NOT ('as' = ANY("shareSections"));
