-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "notifyKinds" TEXT[] DEFAULT ARRAY['cust.task', 'cust.inspect', 'cust.punch', 'cust.completion']::TEXT[],
ADD COLUMN     "notifyOn" BOOLEAN NOT NULL DEFAULT false;

