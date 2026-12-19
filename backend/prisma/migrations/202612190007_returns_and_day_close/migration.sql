-- CreateEnum
CREATE TYPE "CreditNoteType" AS ENUM ('VOID', 'RETURN');

-- CreateEnum
CREATE TYPE "ReturnCondition" AS ENUM ('RESTOCK', 'DAMAGED');

-- CreateEnum
CREATE TYPE "ReturnReason" AS ENUM ('WRONG_ITEM', 'WRONG_QTY', 'CHANGED_MIND', 'DAMAGED', 'EXPIRED', 'PRICING_ERROR', 'OTHER');

-- CreateEnum
CREATE TYPE "RefundMethod" AS ENUM ('UDHAAR_ADJUST', 'CASH', 'UPI', 'CARD', 'STORE_CREDIT');

-- CreateEnum
CREATE TYPE "BillRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'DISMISSED');

-- CreateEnum
CREATE TYPE "DayCloseStatus" AS ENUM ('CLOSED', 'REOPENED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "BillStatus" ADD VALUE 'PARTIALLY_RETURNED';
ALTER TYPE "BillStatus" ADD VALUE 'RETURNED';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "CustomerLedgerType" ADD VALUE 'STORE_CREDIT_ISSUED';
ALTER TYPE "CustomerLedgerType" ADD VALUE 'STORE_CREDIT_USED';
ALTER TYPE "CustomerLedgerType" ADD VALUE 'RETURN_ADJUSTMENT';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "JournalSourceType" ADD VALUE 'SALES_RETURN';
ALTER TYPE "JournalSourceType" ADD VALUE 'SALES_RETURN_COGS';
ALTER TYPE "JournalSourceType" ADD VALUE 'CASH_CLOSE_VARIANCE';

-- AlterEnum
ALTER TYPE "PaymentMethod" ADD VALUE 'STORE_CREDIT';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "StockReason" ADD VALUE 'SALE_RETURN';
ALTER TYPE "StockReason" ADD VALUE 'SALE_RETURN_DAMAGED';

-- AlterTable
ALTER TABLE "Bill" ADD COLUMN     "voidReason" TEXT,
ADD COLUMN     "voidedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "BillItem" ADD COLUMN     "returnedQty" DECIMAL(12,3) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "storeCreditBalance" DECIMAL(12,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "StockMovement" ADD COLUMN     "creditNoteId" UUID;

-- CreateTable
CREATE TABLE "CreditNoteCounter" (
    "businessId" UUID NOT NULL,
    "fyCode" TEXT NOT NULL,
    "nextNumber" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "CreditNoteCounter_pkey" PRIMARY KEY ("businessId","fyCode")
);

-- CreateTable
CREATE TABLE "CreditNote" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "creditNoteNumber" TEXT NOT NULL,
    "fyCode" TEXT NOT NULL,
    "originalBillId" UUID NOT NULL,
    "originalInvoiceNumber" TEXT NOT NULL,
    "originalBillDate" TIMESTAMP(3) NOT NULL,
    "type" "CreditNoteType" NOT NULL,
    "reason" "ReturnReason" NOT NULL,
    "reasonNote" TEXT,
    "subtotal" DECIMAL(12,2) NOT NULL,
    "discountAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "taxableAmount" DECIMAL(12,2) NOT NULL,
    "cgstAmount" DECIMAL(12,2) NOT NULL,
    "sgstAmount" DECIMAL(12,2) NOT NULL,
    "totalGst" DECIMAL(12,2) NOT NULL,
    "grandTotal" DECIMAL(12,2) NOT NULL,
    "idempotencyKey" TEXT,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdByUserId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CreditNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CreditNoteItem" (
    "id" UUID NOT NULL,
    "creditNoteId" UUID NOT NULL,
    "billItemId" UUID NOT NULL,
    "storeProductId" UUID NOT NULL,
    "productNameSnapshot" TEXT NOT NULL,
    "brandSnapshot" TEXT,
    "packLabelSnapshot" TEXT,
    "baseUnitSnapshot" "BaseUnit" NOT NULL,
    "gstRatePctSnapshot" DECIMAL(5,2) NOT NULL,
    "qty" DECIMAL(12,3) NOT NULL,
    "condition" "ReturnCondition" NOT NULL,
    "unitPriceSnapshot" DECIMAL(12,2) NOT NULL,
    "unitCostSnapshot" DECIMAL(12,2),
    "discountShare" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "taxableAmount" DECIMAL(12,2) NOT NULL,
    "cgstAmount" DECIMAL(12,2) NOT NULL,
    "sgstAmount" DECIMAL(12,2) NOT NULL,
    "lineTotal" DECIMAL(12,2) NOT NULL,

    CONSTRAINT "CreditNoteItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CreditNoteRefund" (
    "id" UUID NOT NULL,
    "creditNoteId" UUID NOT NULL,
    "method" "RefundMethod" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CreditNoteRefund_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillActionRequest" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "billId" UUID NOT NULL,
    "requestedByUserId" UUID NOT NULL,
    "reason" "ReturnReason" NOT NULL,
    "note" TEXT,
    "status" "BillRequestStatus" NOT NULL DEFAULT 'PENDING',
    "resolvedByUserId" UUID,
    "resolvedAt" TIMESTAMP(3),
    "resolutionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BillActionRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DayClose" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "closeDate" TEXT NOT NULL,
    "status" "DayCloseStatus" NOT NULL DEFAULT 'CLOSED',
    "openingCash" DECIMAL(12,2) NOT NULL,
    "cashSales" DECIMAL(12,2) NOT NULL,
    "cashUdhaarCollected" DECIMAL(12,2) NOT NULL,
    "cashCapitalAdded" DECIMAL(12,2) NOT NULL,
    "cashExpenses" DECIMAL(12,2) NOT NULL,
    "cashSupplierPayments" DECIMAL(12,2) NOT NULL,
    "cashRefunds" DECIMAL(12,2) NOT NULL,
    "cashDrawings" DECIMAL(12,2) NOT NULL,
    "otherCashAdjustment" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "expectedCash" DECIMAL(12,2) NOT NULL,
    "countedCash" DECIMAL(12,2) NOT NULL,
    "variance" DECIMAL(12,2) NOT NULL,
    "denominationBreakdown" JSONB,
    "upiCollected" DECIMAL(12,2) NOT NULL,
    "cardCollected" DECIMAL(12,2) NOT NULL,
    "udhaarIssued" DECIMAL(12,2) NOT NULL,
    "billsCount" INTEGER NOT NULL,
    "creditNotesCount" INTEGER NOT NULL,
    "note" TEXT,
    "varianceAdjusted" BOOLEAN NOT NULL DEFAULT false,
    "varianceJournalEntryId" UUID,
    "closedByUserId" UUID NOT NULL,
    "closedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reopenedByUserId" UUID,
    "reopenedAt" TIMESTAMP(3),
    "reopenReason" TEXT,

    CONSTRAINT "DayClose_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CreditNote_businessId_issuedAt_idx" ON "CreditNote"("businessId", "issuedAt");

-- CreateIndex
CREATE INDEX "CreditNote_originalBillId_idx" ON "CreditNote"("originalBillId");

-- CreateIndex
CREATE UNIQUE INDEX "CreditNote_businessId_creditNoteNumber_key" ON "CreditNote"("businessId", "creditNoteNumber");

-- CreateIndex
CREATE UNIQUE INDEX "CreditNote_businessId_idempotencyKey_key" ON "CreditNote"("businessId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "CreditNoteItem_creditNoteId_idx" ON "CreditNoteItem"("creditNoteId");

-- CreateIndex
CREATE INDEX "CreditNoteItem_billItemId_idx" ON "CreditNoteItem"("billItemId");

-- CreateIndex
CREATE INDEX "CreditNoteRefund_creditNoteId_idx" ON "CreditNoteRefund"("creditNoteId");

-- CreateIndex
CREATE INDEX "BillActionRequest_businessId_status_createdAt_idx" ON "BillActionRequest"("businessId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "BillActionRequest_billId_idx" ON "BillActionRequest"("billId");

-- CreateIndex
CREATE INDEX "DayClose_businessId_status_closeDate_idx" ON "DayClose"("businessId", "status", "closeDate");

-- CreateIndex
CREATE UNIQUE INDEX "DayClose_businessId_closeDate_key" ON "DayClose"("businessId", "closeDate");

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_creditNoteId_fkey" FOREIGN KEY ("creditNoteId") REFERENCES "CreditNote"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditNoteCounter" ADD CONSTRAINT "CreditNoteCounter_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditNote" ADD CONSTRAINT "CreditNote_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditNote" ADD CONSTRAINT "CreditNote_originalBillId_fkey" FOREIGN KEY ("originalBillId") REFERENCES "Bill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditNote" ADD CONSTRAINT "CreditNote_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditNoteItem" ADD CONSTRAINT "CreditNoteItem_creditNoteId_fkey" FOREIGN KEY ("creditNoteId") REFERENCES "CreditNote"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditNoteItem" ADD CONSTRAINT "CreditNoteItem_billItemId_fkey" FOREIGN KEY ("billItemId") REFERENCES "BillItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditNoteItem" ADD CONSTRAINT "CreditNoteItem_storeProductId_fkey" FOREIGN KEY ("storeProductId") REFERENCES "StoreProduct"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditNoteRefund" ADD CONSTRAINT "CreditNoteRefund_creditNoteId_fkey" FOREIGN KEY ("creditNoteId") REFERENCES "CreditNote"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillActionRequest" ADD CONSTRAINT "BillActionRequest_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillActionRequest" ADD CONSTRAINT "BillActionRequest_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillActionRequest" ADD CONSTRAINT "BillActionRequest_requestedByUserId_fkey" FOREIGN KEY ("requestedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillActionRequest" ADD CONSTRAINT "BillActionRequest_resolvedByUserId_fkey" FOREIGN KEY ("resolvedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DayClose" ADD CONSTRAINT "DayClose_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DayClose" ADD CONSTRAINT "DayClose_closedByUserId_fkey" FOREIGN KEY ("closedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DayClose" ADD CONSTRAINT "DayClose_reopenedByUserId_fkey" FOREIGN KEY ("reopenedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

