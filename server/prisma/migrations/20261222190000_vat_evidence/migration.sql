-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "evidence" TEXT,
ADD COLUMN     "evidenceNo" TEXT,
ADD COLUMN     "evidenceOn" DATE;

-- AlterTable
ALTER TABLE "Expense" ADD COLUMN     "evidence" TEXT;

