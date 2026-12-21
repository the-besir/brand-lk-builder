-- CreateTable
CREATE TABLE "PlaceStat" (
    "date" DATE NOT NULL,
    "visitorReviews" INTEGER,
    "blogReviews" INTEGER,
    "rating" DOUBLE PRECISION,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlaceStat_pkey" PRIMARY KEY ("date")
);

