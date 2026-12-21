-- CreateEnum
CREATE TYPE "LeadStatus" AS ENUM ('NEW', 'APPOINTMENT', 'SURVEY', 'QUOTED', 'CONTRACTED', 'ON_HOLD');

-- CreateEnum
CREATE TYPE "ProjectStatus" AS ENUM ('CONTRACTED', 'STARTED', 'IN_PROGRESS', 'COMPLETED', 'AFTER_SERVICE');

-- CreateEnum
CREATE TYPE "LeadLogKind" AS ENUM ('NOTE', 'CALL', 'VISIT', 'SURVEY', 'MESSAGE', 'SCHEDULE');

-- CreateTable
CREATE TABLE "Lead" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phoneEnc" TEXT,
    "phoneHash" TEXT,
    "address" TEXT NOT NULL DEFAULT '',
    "siteName" TEXT,
    "areaPyeong" INTEGER,
    "budget" INTEGER,
    "source" TEXT NOT NULL DEFAULT '기타',
    "status" "LeadStatus" NOT NULL DEFAULT 'NEW',
    "receivedAt" DATE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "appointmentAt" TIMESTAMP(3),
    "managerId" TEXT,
    "memo" TEXT,
    "preferredStyle" TEXT,
    "desiredTiming" TEXT,
    "consentAt" TIMESTAMP(3),
    "externalRef" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Lead_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeadEvent" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "from" TEXT,
    "to" TEXT,
    "by" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeadEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeadLog" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "kind" "LeadLogKind" NOT NULL DEFAULT 'NOTE',
    "content" TEXT NOT NULL,
    "scheduledAt" TIMESTAMP(3),
    "done" BOOLEAN NOT NULL DEFAULT false,
    "by" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeadLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Project" (
    "id" TEXT NOT NULL,
    "leadId" TEXT,
    "name" TEXT NOT NULL,
    "address" TEXT NOT NULL DEFAULT '',
    "areaPyeong" INTEGER,
    "contractAmount" INTEGER NOT NULL DEFAULT 0,
    "contractDate" DATE,
    "startDate" DATE,
    "endDate" DATE,
    "status" "ProjectStatus" NOT NULL DEFAULT 'CONTRACTED',
    "managerId" TEXT,
    "memo" TEXT,
    "externalRef" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Project_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Lead_status_receivedAt_idx" ON "Lead"("status", "receivedAt");

-- CreateIndex
CREATE INDEX "Lead_phoneHash_idx" ON "Lead"("phoneHash");

-- CreateIndex
CREATE INDEX "LeadEvent_leadId_at_idx" ON "LeadEvent"("leadId", "at");

-- CreateIndex
CREATE INDEX "LeadLog_leadId_createdAt_idx" ON "LeadLog"("leadId", "createdAt");

-- CreateIndex
CREATE INDEX "LeadLog_scheduledAt_idx" ON "LeadLog"("scheduledAt");

-- CreateIndex
CREATE INDEX "Project_status_idx" ON "Project"("status");

-- CreateIndex
CREATE INDEX "Project_leadId_idx" ON "Project"("leadId");

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadEvent" ADD CONSTRAINT "LeadEvent_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadLog" ADD CONSTRAINT "LeadLog_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

