-- CreateTable
CREATE TABLE "OfficeAlarmSent" (
    "eventId" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    "on" DATE NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OfficeAlarmSent_pkey" PRIMARY KEY ("eventId","at")
);

-- CreateIndex
CREATE INDEX "OfficeAlarmSent_at_idx" ON "OfficeAlarmSent"("at");

