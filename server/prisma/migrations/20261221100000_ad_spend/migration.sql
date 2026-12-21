-- CreateTable
CREATE TABLE "AdSpend" (
    "id" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "memo" TEXT,
    "by" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdSpend_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AdSpend_month_idx" ON "AdSpend"("month");

-- CreateIndex
CREATE UNIQUE INDEX "AdSpend_month_channel_key" ON "AdSpend"("month", "channel");

