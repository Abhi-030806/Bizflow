-- CreateEnum
CREATE TYPE "PrintFormat" AS ENUM ('THERMAL_58', 'THERMAL_80', 'A4');

-- AlterTable
ALTER TABLE "Business" ADD COLUMN     "defaultPrintFormat" "PrintFormat" NOT NULL DEFAULT 'THERMAL_80',
ADD COLUMN     "receiptFooter" TEXT DEFAULT 'Thank you! Visit again.',
ADD COLUMN     "upiId" TEXT,
ADD COLUMN     "upiPayeeName" TEXT;

