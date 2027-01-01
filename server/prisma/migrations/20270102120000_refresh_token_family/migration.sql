-- AlterTable
ALTER TABLE "RefreshToken" ADD COLUMN "family" TEXT,
ADD COLUMN "replacedById" TEXT;

-- CreateIndex
CREATE INDEX "RefreshToken_family_idx" ON "RefreshToken"("family");
