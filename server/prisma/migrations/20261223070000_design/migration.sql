-- CreateTable
CREATE TABLE "Design" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "shared" BOOLEAN NOT NULL DEFAULT false,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Design_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DesignShot" (
    "id" TEXT NOT NULL,
    "designId" TEXT NOT NULL,
    "fileId" TEXT NOT NULL,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "caption" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DesignShot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Design_leadId_idx" ON "Design"("leadId");

-- CreateIndex
CREATE UNIQUE INDEX "DesignShot_fileId_key" ON "DesignShot"("fileId");

-- CreateIndex
CREATE INDEX "DesignShot_designId_sort_idx" ON "DesignShot"("designId", "sort");

-- AddForeignKey
ALTER TABLE "Design" ADD CONSTRAINT "Design_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DesignShot" ADD CONSTRAINT "DesignShot_designId_fkey" FOREIGN KEY ("designId") REFERENCES "Design"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DesignShot" ADD CONSTRAINT "DesignShot_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "FileObject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

