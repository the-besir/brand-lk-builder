-- AlterTable
ALTER TABLE "Expense" ADD COLUMN     "receipt" JSONB,
ADD COLUMN     "receiptIssue" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "Expense_receiptIssue_idx" ON "Expense"("receiptIssue");

