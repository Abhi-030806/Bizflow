import { Router, type RequestHandler } from "express";
import {
  Prisma,
  type PrismaClient,
  type RefundMethod,
  type ReturnCondition,
  type ReturnReason,
  type Role,
} from "@prisma/client";
import { z } from "zod";
import { fail, send } from "./http.js";
import {
  mapPaymentMethodToAccountCode,
  postJournalEntry,
  type JournalLineInput,
} from "./accounting.js";
import { assertDateNotClosed, isCashCloseLockError } from "./cashClose.js";
import { formatIstDateKey, istDayStart } from "./invoices.js";

const ZERO = new Prisma.Decimal(0);
const HALF_UP = Prisma.Decimal.ROUND_HALF_UP;
const ROUND_DOWN = Prisma.Decimal.ROUND_DOWN;
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export class ReturnError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export function getIndianFyCode(date = new Date()): string {
  const shifted = new Date(date.getTime() + IST_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth(); // 0=Jan .. 3=Apr
  const startYear = month >= 3 ? year : year - 1;
  const endYear = startYear + 1;
  return `${String(startYear % 100).padStart(2, "0")}${String(endYear % 100).padStart(2, "0")}`;
}

async function nextCreditNoteNumber(
  tx: Prisma.TransactionClient,
  businessId: string,
  issuedAt: Date,
): Promise<{ creditNoteNumber: string; fyCode: string }> {
  const fyCode = getIndianFyCode(issuedAt);
  const counter = await tx.creditNoteCounter.upsert({
    where: { businessId_fyCode: { businessId, fyCode } },
    create: { businessId, fyCode, nextNumber: 2 },
    update: { nextNumber: { increment: 1 } },
    select: { nextNumber: true },
  });
  const seq = counter.nextNumber - 1;
  return {
    creditNoteNumber: `CN-${fyCode}-${String(seq).padStart(4, "0")}`,
    fyCode,
  };
}

function toDecStr(v: string | number): string | null {
  const s =
    typeof v === "number" ? (Number.isFinite(v) ? String(v) : "") : v.trim();
  return /^\d+(\.\d+)?$/.test(s) ? s : null;
}

const qtyPos = z.union([z.string(), z.number()]).transform((v, ctx) => {
  const s = toDecStr(v);
  if (!s) {
    ctx.addIssue({ code: "custom", message: "Invalid quantity" });
    return z.NEVER;
  }
  const frac = s.split(".")[1];
  if (frac && frac.length > 3) {
    ctx.addIssue({ code: "custom", message: "Max 3 decimal places" });
    return z.NEVER;
  }
  const d = new Prisma.Decimal(s);
  if (!d.gt(ZERO) || d.gt(999999999)) {
    ctx.addIssue({ code: "custom", message: "Quantity must be positive" });
    return z.NEVER;
  }
  return d;
});

const moneyPos = z.union([z.string(), z.number()]).transform((v, ctx) => {
  const s = toDecStr(v);
  if (!s) {
    ctx.addIssue({ code: "custom", message: "Invalid amount" });
    return z.NEVER;
  }
  const frac = s.split(".")[1];
  if (frac && frac.length > 2) {
    ctx.addIssue({ code: "custom", message: "Max 2 decimal places" });
    return z.NEVER;
  }
  const d = new Prisma.Decimal(s);
  if (!d.gt(ZERO) || d.gt(9999999999)) {
    ctx.addIssue({ code: "custom", message: "Amount must be positive" });
    return z.NEVER;
  }
  return d;
});

const reasonSchema = z.enum([
  "WRONG_ITEM",
  "WRONG_QTY",
  "CHANGED_MIND",
  "DAMAGED",
  "EXPIRED",
  "PRICING_ERROR",
  "OTHER",
]);

const paidRefundMethodSchema = z.enum(["CASH", "UPI", "CARD", "STORE_CREDIT"]);

const optionalNote = z
  .string()
  .trim()
  .max(500)
  .transform((s) => (s === "" ? null : s))
  .nullable()
  .optional();

const voidBillSchema = z.strictObject({
  reason: reasonSchema.default("OTHER"),
  reasonNote: optionalNote,
  refundMethod: paidRefundMethodSchema.optional(),
  refunds: z
    .array(
      z.strictObject({
        method: paidRefundMethodSchema,
        amount: moneyPos,
      }),
    )
    .max(10)
    .optional(),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
});

const returnBillSchema = z.strictObject({
  reason: reasonSchema.default("CHANGED_MIND"),
  reasonNote: optionalNote,
  items: z
    .array(
      z.strictObject({
        billItemId: z.uuid(),
        qty: qtyPos,
        condition: z.enum(["RESTOCK", "DAMAGED"]).default("RESTOCK"),
      }),
    )
    .min(1)
    .max(200),
  refundMethod: paidRefundMethodSchema.optional(),
  refunds: z
    .array(
      z.strictObject({
        method: paidRefundMethodSchema,
        amount: moneyPos,
      }),
    )
    .max(10)
    .optional(),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
});

const actionRequestSchema = z.strictObject({
  reason: reasonSchema,
  note: optionalNote,
});

const dismissRequestSchema = z.strictObject({
  resolutionNote: optionalNote,
});

const creditNoteInclude = {
  business: {
    select: {
      name: true,
      address: true,
      phone: true,
      gstin: true,
      upiId: true,
      upiPayeeName: true,
      receiptFooter: true,
      defaultPrintFormat: true,
    },
  },
  originalBill: {
    select: {
      id: true,
      billNumber: true,
      createdAt: true,
      customer: { select: { id: true, name: true, phone: true } },
    },
  },
  createdBy: { select: { id: true, name: true } },
  items: { orderBy: { id: "asc" as const } },
  refunds: { orderBy: { createdAt: "asc" as const } },
};

type FullCreditNote = Prisma.CreditNoteGetPayload<{
  include: typeof creditNoteInclude;
}>;

function formatTrimmed(d: Prisma.Decimal): string {
  const s = d.toString();
  if (!s.includes(".")) return s;
  return s.replace(/\.?0+$/, "");
}

function formatCreditNote(cn: FullCreditNote, role: Role, idempotent = false) {
  return {
    idempotent,
    id: cn.id,
    creditNoteNumber: cn.creditNoteNumber,
    fyCode: cn.fyCode,
    originalBillId: cn.originalBillId,
    originalInvoiceNumber: cn.originalInvoiceNumber,
    originalBillDate: cn.originalBillDate,
    type: cn.type,
    reason: cn.reason,
    reasonNote: cn.reasonNote,
    subtotal: cn.subtotal.toFixed(2),
    discountAmount: cn.discountAmount.toFixed(2),
    taxableAmount: cn.taxableAmount.toFixed(2),
    cgstAmount: cn.cgstAmount.toFixed(2),
    sgstAmount: cn.sgstAmount.toFixed(2),
    totalGst: cn.totalGst.toFixed(2),
    grandTotal: cn.grandTotal.toFixed(2),
    issuedAt: cn.issuedAt,
    createdBy: cn.createdBy,
    business: cn.business,
    customer: cn.originalBill.customer,
    items: cn.items.map((item) => {
      const base = {
        id: item.id,
        billItemId: item.billItemId,
        storeProductId: item.storeProductId,
        productNameSnapshot: item.productNameSnapshot,
        brandSnapshot: item.brandSnapshot,
        packLabelSnapshot: item.packLabelSnapshot,
        baseUnitSnapshot: item.baseUnitSnapshot,
        gstRatePctSnapshot: formatTrimmed(item.gstRatePctSnapshot),
        qty: formatTrimmed(item.qty),
        condition: item.condition,
        unitPriceSnapshot: item.unitPriceSnapshot.toFixed(2),
        discountShare: item.discountShare.toFixed(2),
        taxableAmount: item.taxableAmount.toFixed(2),
        cgstAmount: item.cgstAmount.toFixed(2),
        sgstAmount: item.sgstAmount.toFixed(2),
        lineTotal: item.lineTotal.toFixed(2),
      };
      // Strip cost snapshot for MANAGER (and never send to EMPLOYEE).
      if (role !== "OWNER") return base;
      return {
        ...base,
        unitCostSnapshot: item.unitCostSnapshot?.toFixed(2) ?? null,
      };
    }),
    refunds: cn.refunds.map((r) => ({
      id: r.id,
      method: r.method,
      amount: r.amount.toFixed(2),
    })),
  };
}

interface RequestedLine {
  billItemId: string;
  qty: Prisma.Decimal;
  condition: ReturnCondition;
}

async function executeVoidOrReturn(
  tx: Prisma.TransactionClient,
  params: {
    businessId: string;
    billId: string;
    actorId: string;
    type: "VOID" | "RETURN";
    reason: ReturnReason;
    reasonNote: string | null;
    lines: RequestedLine[] | null; // null = full void of all items
    refundMethod?: "CASH" | "UPI" | "CARD" | "STORE_CREDIT";
    refunds?: Array<{
      method: "CASH" | "UPI" | "CARD" | "STORE_CREDIT";
      amount: Prisma.Decimal;
    }>;
    idempotencyKey?: string;
  },
): Promise<{ creditNote: FullCreditNote; idempotent: boolean }> {
  const {
    businessId,
    billId,
    actorId,
    type,
    reason,
    reasonNote,
    refundMethod,
    refunds: explicitRefunds,
    idempotencyKey,
  } = params;

  // 1. Idempotency check
  if (idempotencyKey) {
    const existing = await tx.creditNote.findUnique({
      where: {
        businessId_idempotencyKey: { businessId, idempotencyKey },
      },
      include: creditNoteInclude,
    });
    if (existing) return { creditNote: existing, idempotent: true };
  }

  // 2. Date-lock guard: Credit Note posts on today's IST date.
  const now = new Date();
  await assertDateNotClosed(tx, businessId, now);

  // 3. Load bill scoped to businessId
  const bill = await tx.bill.findFirst({
    where: { id: billId, businessId },
    include: {
      items: { orderBy: { id: "asc" } },
      payments: true,
      customer: {
        select: {
          id: true,
          currentBalance: true,
          storeCreditBalance: true,
          isActive: true,
        },
      },
    },
  });
  if (!bill) throw new ReturnError(404, "NOT_FOUND", "Bill not found.");

  if (bill.status === "VOIDED") {
    throw new ReturnError(409, "ALREADY_VOIDED", "This bill is already voided.");
  }
  if (bill.status === "RETURNED") {
    throw new ReturnError(
      409,
      "ALREADY_RETURNED",
      "All items on this bill have already been returned.",
    );
  }
  if (type === "VOID" && bill.status === "PARTIALLY_RETURNED") {
    throw new ReturnError(
      409,
      "PARTIAL_RETURN_EXISTS",
      "This bill already has partial returns. Use Return to send back the remaining items.",
    );
  }

  const itemMap = new Map(bill.items.map((i) => [i.id, i]));
  const requestedLines: RequestedLine[] =
    type === "VOID"
      ? bill.items.map((i) => ({
          billItemId: i.id,
          qty: i.qty.minus(i.returnedQty),
          condition: "RESTOCK" as const,
        }))
      : params.lines!;

  // Reject duplicate billItemId lines
  const seen = new Set<string>();
  for (const rl of requestedLines) {
    if (seen.has(rl.billItemId)) {
      throw new ReturnError(400, "INVALID_INPUT", "Duplicate return item line.");
    }
    seen.add(rl.billItemId);
  }

  // Load prior CreditNoteItem sums for exact remainder math
  const priorCnItems = await tx.creditNoteItem.findMany({
    where: { billItemId: { in: requestedLines.map((l) => l.billItemId) } },
    select: {
      billItemId: true,
      discountShare: true,
      taxableAmount: true,
      cgstAmount: true,
      sgstAmount: true,
      lineTotal: true,
    },
  });
  const priorSums = new Map<
    string,
    {
      discount: Prisma.Decimal;
      taxable: Prisma.Decimal;
      cgst: Prisma.Decimal;
      sgst: Prisma.Decimal;
      total: Prisma.Decimal;
    }
  >();
  for (const p of priorCnItems) {
    const cur = priorSums.get(p.billItemId) ?? {
      discount: ZERO,
      taxable: ZERO,
      cgst: ZERO,
      sgst: ZERO,
      total: ZERO,
    };
    cur.discount = cur.discount.plus(p.discountShare);
    cur.taxable = cur.taxable.plus(p.taxableAmount);
    cur.cgst = cur.cgst.plus(p.cgstAmount);
    cur.sgst = cur.sgst.plus(p.sgstAmount);
    cur.total = cur.total.plus(p.lineTotal);
    priorSums.set(p.billItemId, cur);
  }

  // 4. Validate quantities & compute exact pro-rated amounts
  let totalSubtotal = ZERO;
  let totalDiscount = ZERO;
  let totalTaxable = ZERO;
  let totalCgst = ZERO;
  let totalSgst = ZERO;
  let totalGrand = ZERO;

  const preparedLines = requestedLines.map((rl) => {
    const bi = itemMap.get(rl.billItemId);
    if (!bi) {
      throw new ReturnError(
        404,
        "NOT_FOUND",
        "One or more selected bill items do not belong to this bill.",
      );
    }
    const remainingQty = bi.qty.minus(bi.returnedQty);
    if (rl.qty.lte(ZERO) || rl.qty.gt(remainingQty)) {
      throw new ReturnError(
        409,
        "OVER_RETURN",
        `Cannot return ${formatTrimmed(rl.qty)} of ${bi.productNameSnapshot}. Only ${formatTrimmed(remainingQty)} left to return.`,
      );
    }

    const prev = priorSums.get(bi.id) ?? {
      discount: ZERO,
      taxable: ZERO,
      cgst: ZERO,
      sgst: ZERO,
      total: ZERO,
    };
    const isFinal = rl.qty.equals(remainingQty);
    const ratio = rl.qty.div(bi.qty);

    let discountShare: Prisma.Decimal;
    let taxableAmount: Prisma.Decimal;
    let lineGst: Prisma.Decimal;
    let lineTotal: Prisma.Decimal;

    if (isFinal) {
      discountShare = bi.lineDiscountAmount.minus(prev.discount);
      taxableAmount = bi.lineBaseAmount.minus(prev.taxable);
      lineGst = bi.lineGstAmount.minus(prev.cgst.plus(prev.sgst));
      lineTotal = bi.lineTotal.minus(prev.total);
    } else {
      discountShare = Prisma.Decimal.min(
        bi.lineDiscountAmount.mul(ratio).toDecimalPlaces(2, HALF_UP),
        bi.lineDiscountAmount.minus(prev.discount),
      );
      lineGst = Prisma.Decimal.min(
        bi.lineGstAmount.mul(ratio).toDecimalPlaces(2, HALF_UP),
        bi.lineGstAmount.minus(prev.cgst.plus(prev.sgst)),
      );
      lineTotal = Prisma.Decimal.min(
        bi.lineTotal.mul(ratio).toDecimalPlaces(2, HALF_UP),
        bi.lineTotal.minus(prev.total),
      );
      taxableAmount = lineTotal.minus(lineGst);
    }

    const cgstAmount = lineGst.div(2).toDecimalPlaces(2, ROUND_DOWN);
    const sgstAmount = lineGst.minus(cgstAmount);
    const rawLine = bi.unitPriceSnapshot
      .mul(rl.qty)
      .toDecimalPlaces(2, HALF_UP);

    totalSubtotal = totalSubtotal.plus(rawLine);
    totalDiscount = totalDiscount.plus(discountShare);
    totalTaxable = totalTaxable.plus(taxableAmount);
    totalCgst = totalCgst.plus(cgstAmount);
    totalSgst = totalSgst.plus(sgstAmount);
    totalGrand = totalGrand.plus(lineTotal);

    return {
      billItem: bi,
      qty: rl.qty,
      condition: rl.condition,
      discountShare,
      taxableAmount,
      cgstAmount,
      sgstAmount,
      lineTotal,
    };
  });

  const totalGst = totalCgst.plus(totalSgst);

  // 5. Smart refund allocation: reduce unpaid Udhaar on this bill FIRST!
  const udhaarAdjust = Prisma.Decimal.min(totalGrand, bill.amountDue);
  const remainingToRefund = totalGrand.minus(udhaarAdjust);

  const refundRows: Array<{ method: RefundMethod; amount: Prisma.Decimal }> = [];
  if (udhaarAdjust.gt(ZERO)) {
    refundRows.push({ method: "UDHAAR_ADJUST", amount: udhaarAdjust });
  }

  let storeCreditTotal = ZERO;
  if (remainingToRefund.gt(ZERO)) {
    if (explicitRefunds && explicitRefunds.length > 0) {
      const sumExplicit = explicitRefunds.reduce(
        (acc, r) => acc.plus(r.amount),
        ZERO,
      );
      if (!sumExplicit.equals(remainingToRefund)) {
        throw new ReturnError(
          400,
          "REFUND_MISMATCH",
          `Refund split (₹${sumExplicit.toFixed(2)}) must equal refundable paid amount (₹${remainingToRefund.toFixed(2)}).`,
        );
      }
      for (const r of explicitRefunds) {
        if (r.method === "STORE_CREDIT") {
          if (!bill.customerId) {
            throw new ReturnError(
              400,
              "CUSTOMER_REQUIRED",
              "Store credit requires a customer linked to this bill.",
            );
          }
          storeCreditTotal = storeCreditTotal.plus(r.amount);
        }
        refundRows.push({ method: r.method, amount: r.amount });
      }
    } else if (refundMethod) {
      if (refundMethod === "STORE_CREDIT") {
        if (!bill.customerId) {
          throw new ReturnError(
            400,
            "CUSTOMER_REQUIRED",
            "Store credit requires a customer linked to this bill.",
          );
        }
        storeCreditTotal = storeCreditTotal.plus(remainingToRefund);
      }
      refundRows.push({ method: refundMethod, amount: remainingToRefund });
    } else if (type === "VOID") {
      // Infer original paid method proportionally if not explicitly passed
      const paidNonUdhaar = bill.payments.filter(
        (p) => p.method !== "UDHAAR",
      );
      const totalPaidNonUdhaar = paidNonUdhaar.reduce(
        (acc, p) => acc.plus(p.amount),
        ZERO,
      );
      if (totalPaidNonUdhaar.equals(remainingToRefund) && paidNonUdhaar.length > 0) {
        for (const p of paidNonUdhaar) {
          const m: RefundMethod =
            p.method === "CASH"
              ? "CASH"
              : p.method === "UPI"
                ? "UPI"
                : p.method === "STORE_CREDIT"
                  ? "STORE_CREDIT"
                  : "CARD";
          if (m === "STORE_CREDIT") storeCreditTotal = storeCreditTotal.plus(p.amount);
          refundRows.push({ method: m, amount: p.amount });
        }
      } else {
        throw new ReturnError(
          400,
          "REFUND_METHOD_REQUIRED",
          `Select a refund method for ₹${remainingToRefund.toFixed(2)}.`,
        );
      }
    } else {
      throw new ReturnError(
        400,
        "REFUND_METHOD_REQUIRED",
        `Select a refund method for ₹${remainingToRefund.toFixed(2)}.`,
      );
    }
  }

  // 6. Generate sequential FY Credit Note number
  const { creditNoteNumber, fyCode } = await nextCreditNoteNumber(
    tx,
    businessId,
    now,
  );

  // 7. Create CreditNote + items + refunds
  const created = await tx.creditNote.create({
    data: {
      businessId,
      creditNoteNumber,
      fyCode,
      originalBillId: bill.id,
      originalInvoiceNumber: bill.billNumber,
      originalBillDate: bill.createdAt,
      type,
      reason,
      reasonNote,
      subtotal: totalSubtotal,
      discountAmount: totalDiscount,
      taxableAmount: totalTaxable,
      cgstAmount: totalCgst,
      sgstAmount: totalSgst,
      totalGst,
      grandTotal: totalGrand,
      idempotencyKey: idempotencyKey ?? null,
      issuedAt: now,
      createdByUserId: actorId,
      items: {
        create: preparedLines.map((pl) => ({
          billItemId: pl.billItem.id,
          storeProductId: pl.billItem.storeProductId,
          productNameSnapshot: pl.billItem.productNameSnapshot,
          brandSnapshot: pl.billItem.brandSnapshot,
          packLabelSnapshot: pl.billItem.packLabelSnapshot,
          baseUnitSnapshot: pl.billItem.baseUnitSnapshot,
          gstRatePctSnapshot: pl.billItem.gstRatePctSnapshot,
          qty: pl.qty,
          condition: pl.condition,
          unitPriceSnapshot: pl.billItem.unitPriceSnapshot,
          unitCostSnapshot: pl.billItem.unitCostSnapshot,
          discountShare: pl.discountShare,
          taxableAmount: pl.taxableAmount,
          cgstAmount: pl.cgstAmount,
          sgstAmount: pl.sgstAmount,
          lineTotal: pl.lineTotal,
        })),
      },
      refunds: {
        create: refundRows.map((r) => ({ method: r.method, amount: r.amount })),
      },
    },
  });

  // 8. Conditionally increment returnedQty on BillItem & update stock / COGS
  let restockCostTotal = ZERO;
  let damagedCostTotal = ZERO;

  for (const pl of preparedLines) {
    const upd = await tx.billItem.updateMany({
      where: {
        id: pl.billItem.id,
        returnedQty: { lte: pl.billItem.qty.minus(pl.qty) },
      },
      data: { returnedQty: { increment: pl.qty } },
    });
    if (upd.count === 0) {
      throw new ReturnError(
        409,
        "OVER_RETURN",
        `Concurrent return conflict on ${pl.billItem.productNameSnapshot}. Please retry.`,
      );
    }

    if (pl.condition === "RESTOCK") {
      await tx.storeProduct.update({
        where: { id: pl.billItem.storeProductId },
        data: { currentQty: { increment: pl.qty } },
      });
      await tx.stockMovement.create({
        data: {
          businessId,
          storeProductId: pl.billItem.storeProductId,
          deltaQty: pl.qty,
          unitCost: pl.billItem.unitCostSnapshot,
          costIsTaxInclusive: false,
          reason: "SALE_RETURN",
          note: `${type === "VOID" ? "Void" : "Return"} ${creditNoteNumber} (${bill.billNumber})`,
          creditNoteId: created.id,
          createdByUserId: actorId,
        },
      });
      if (pl.billItem.unitCostSnapshot && pl.billItem.unitCostSnapshot.gt(ZERO)) {
        restockCostTotal = restockCostTotal.plus(
          pl.billItem.unitCostSnapshot.mul(pl.qty).toDecimalPlaces(2, HALF_UP),
        );
      }
    } else {
      // DAMAGED: do NOT put back into sellable stock!
      await tx.stockMovement.create({
        data: {
          businessId,
          storeProductId: pl.billItem.storeProductId,
          deltaQty: ZERO,
          unitCost: pl.billItem.unitCostSnapshot,
          costIsTaxInclusive: false,
          reason: "SALE_RETURN_DAMAGED",
          note: `Damaged return ${formatTrimmed(pl.qty)} · ${creditNoteNumber} (${bill.billNumber})`,
          creditNoteId: created.id,
          createdByUserId: actorId,
        },
      });
      if (pl.billItem.unitCostSnapshot && pl.billItem.unitCostSnapshot.gt(ZERO)) {
        damagedCostTotal = damagedCostTotal.plus(
          pl.billItem.unitCostSnapshot.mul(pl.qty).toDecimalPlaces(2, HALF_UP),
        );
      }
    }
  }

  // 9. Update Bill status & Udhaar / Store Credit balances
  const refreshedItems = await tx.billItem.findMany({
    where: { billId: bill.id },
    select: { qty: true, returnedQty: true },
  });
  const allReturned = refreshedItems.every((i) => i.returnedQty.equals(i.qty));
  const nextStatus =
    type === "VOID"
      ? "VOIDED"
      : allReturned
        ? "RETURNED"
        : "PARTIALLY_RETURNED";

  const nextAmountDue = bill.amountDue.minus(udhaarAdjust);
  const nextPaymentStatus = nextAmountDue.isZero()
    ? "PAID"
    : bill.amountPaid.gt(ZERO)
      ? "PARTIAL"
      : "DUE";

  await tx.bill.update({
    where: { id: bill.id },
    data: {
      status: nextStatus,
      amountDue: nextAmountDue,
      paymentStatus: nextPaymentStatus,
      ...(type === "VOID"
        ? {
            voidedAt: now,
            voidReason: reasonNote ?? reason.replace(/_/g, " "),
          }
        : {}),
    },
  });

  if (udhaarAdjust.gt(ZERO) && bill.customerId) {
    await tx.customer.update({
      where: { id: bill.customerId },
      data: { currentBalance: { decrement: udhaarAdjust } },
    });
    await tx.customerLedgerEntry.create({
      data: {
        businessId,
        customerId: bill.customerId,
        billId: bill.id,
        entryType: "RETURN_ADJUSTMENT",
        amount: udhaarAdjust,
        note: `Reduced by ${creditNoteNumber} (${bill.billNumber})`,
        createdByUserId: actorId,
      },
    });
  }

  if (storeCreditTotal.gt(ZERO) && bill.customerId) {
    await tx.customer.update({
      where: { id: bill.customerId },
      data: { storeCreditBalance: { increment: storeCreditTotal } },
    });
    await tx.customerLedgerEntry.create({
      data: {
        businessId,
        customerId: bill.customerId,
        billId: bill.id,
        entryType: "STORE_CREDIT_ISSUED",
        amount: storeCreditTotal,
        note: `Store credit from ${creditNoteNumber} (${bill.billNumber})`,
        createdByUserId: actorId,
      },
    });
  }

  // 10. Post Double-Entry Reversal Journal (Sales Returns + GST + Refunds)
  const srLines: JournalLineInput[] = [];
  if (totalTaxable.gt(ZERO)) {
    srLines.push({
      accountCode: "4015",
      debit: totalTaxable,
      memo: `Return ${creditNoteNumber}`,
    });
  }
  if (totalGst.gt(ZERO)) {
    srLines.push({
      accountCode: "2100",
      debit: totalGst,
      memo: `GST reversal ${creditNoteNumber}`,
    });
  }
  for (const r of refundRows) {
    if (r.amount.gt(ZERO)) {
      srLines.push({
        accountCode: mapPaymentMethodToAccountCode(r.method),
        credit: r.amount,
        memo: `${r.method} refund ${creditNoteNumber}`,
      });
    }
  }
  if (totalGrand.gt(ZERO)) {
    await postJournalEntry(tx, {
      businessId,
      entryDate: now,
      sourceType: "SALES_RETURN",
      sourceId: created.id,
      description: `${type === "VOID" ? "Void" : "Return"} ${creditNoteNumber} (Ref ${bill.billNumber})`,
      createdByUserId: actorId,
      lines: srLines,
    });
  }

  // 11. Post Inventory / Stock Loss vs COGS journal
  const cogsLines: JournalLineInput[] = [];
  const totalCostReversal = restockCostTotal.plus(damagedCostTotal);
  if (restockCostTotal.gt(ZERO)) {
    cogsLines.push({
      accountCode: "1200",
      debit: restockCostTotal,
      memo: `Restock ${creditNoteNumber}`,
    });
  }
  if (damagedCostTotal.gt(ZERO)) {
    cogsLines.push({
      accountCode: "5020",
      debit: damagedCostTotal,
      memo: `Damaged return ${creditNoteNumber}`,
    });
  }
  if (totalCostReversal.gt(ZERO)) {
    cogsLines.push({
      accountCode: "5010",
      credit: totalCostReversal,
      memo: `COGS reversal ${creditNoteNumber}`,
    });
    await postJournalEntry(tx, {
      businessId,
      entryDate: now,
      sourceType: "SALES_RETURN_COGS",
      sourceId: created.id,
      description: `Inventory/COGS ${creditNoteNumber} (${bill.billNumber})`,
      createdByUserId: actorId,
      lines: cogsLines,
    });
  }

  // 12. Auto-approve any pending staff cancel/return requests on this bill
  await tx.billActionRequest.updateMany({
    where: { businessId, billId: bill.id, status: "PENDING" },
    data: {
      status: "APPROVED",
      resolvedByUserId: actorId,
      resolvedAt: now,
      resolutionNote: `Issued ${creditNoteNumber}`,
    },
  });

  await tx.auditLog.create({
    data: {
      businessId,
      actorId,
      targetId: bill.id,
      action: type === "VOID" ? "bill.voided" : "bill.returned",
    },
  });

  const full = await tx.creditNote.findUniqueOrThrow({
    where: { id: created.id },
    include: creditNoteInclude,
  });
  return { creditNote: full, idempotent: false };
}

export function attachReturnRoutes(
  router: Router,
  db: PrismaClient,
  manager: RequestHandler,
) {
  // --- Full Void Bill (OWNER / MANAGER) ---
  router.post("/:id/bills/:billId/void", manager, async (req, res) => {
    const billId = z.uuid().parse(req.params.billId);
    const input = voidBillSchema.parse(req.body ?? {});
    const businessId = res.locals.member.businessId as string;
    const actorId = res.locals.userId as string;
    const role = res.locals.member.role as Role;

    try {
      const outcome = await db.$transaction((tx) =>
        executeVoidOrReturn(tx, {
          businessId,
          billId,
          actorId,
          type: "VOID",
          reason: input.reason,
          reasonNote: input.reasonNote ?? null,
          lines: null,
          refundMethod: input.refundMethod,
          refunds: input.refunds,
          idempotencyKey: input.idempotencyKey,
        }),
      );
      send(
        res,
        formatCreditNote(outcome.creditNote, role, outcome.idempotent),
        outcome.idempotent ? 200 : 201,
      );
    } catch (err) {
      if (err instanceof ReturnError || isCashCloseLockError(err)) {
        return fail(res, err.status, err.code, err.message);
      }
      throw err;
    }
  });

  // --- Partial / Full Sales Return (OWNER / MANAGER) ---
  router.post("/:id/bills/:billId/returns", manager, async (req, res) => {
    const billId = z.uuid().parse(req.params.billId);
    const input = returnBillSchema.parse(req.body);
    const businessId = res.locals.member.businessId as string;
    const actorId = res.locals.userId as string;
    const role = res.locals.member.role as Role;

    try {
      const outcome = await db.$transaction((tx) =>
        executeVoidOrReturn(tx, {
          businessId,
          billId,
          actorId,
          type: "RETURN",
          reason: input.reason,
          reasonNote: input.reasonNote ?? null,
          lines: input.items,
          refundMethod: input.refundMethod,
          refunds: input.refunds,
          idempotencyKey: input.idempotencyKey,
        }),
      );
      send(
        res,
        formatCreditNote(outcome.creditNote, role, outcome.idempotent),
        outcome.idempotent ? 200 : 201,
      );
    } catch (err) {
      if (err instanceof ReturnError || isCashCloseLockError(err)) {
        return fail(res, err.status, err.code, err.message);
      }
      throw err;
    }
  });

  // --- Credit Notes list & detail (OWNER / MANAGER) ---
  router.get("/:id/credit-notes", manager, async (req, res) => {
    const businessId = res.locals.member.businessId as string;
    const role = res.locals.member.role as Role;
    const q = z.string().trim().max(100).optional().parse(req.query.q);

    const where: Prisma.CreditNoteWhereInput = { businessId };
    if (q) {
      where.OR = [
        { creditNoteNumber: { contains: q, mode: "insensitive" } },
        { originalInvoiceNumber: { contains: q, mode: "insensitive" } },
        {
          originalBill: {
            customer: { name: { contains: q, mode: "insensitive" } },
          },
        },
      ];
    }

    const rows = await db.creditNote.findMany({
      where,
      include: creditNoteInclude,
      orderBy: { issuedAt: "desc" },
      take: 100,
    });
    send(
      res,
      rows.map((cn) => formatCreditNote(cn, role)),
    );
  });

  router.get("/:id/credit-notes/:creditNoteId", manager, async (req, res) => {
    const creditNoteId = z.uuid().parse(req.params.creditNoteId);
    const businessId = res.locals.member.businessId as string;
    const role = res.locals.member.role as Role;
    const cn = await db.creditNote.findFirst({
      where: { id: creditNoteId, businessId },
      include: creditNoteInclude,
    });
    if (!cn) return fail(res, 404, "NOT_FOUND");
    send(res, formatCreditNote(cn, role));
  });

  // --- Staff "Ask to Cancel / Return" Request ---
  router.post("/:id/bills/:billId/action-request", async (req, res) => {
    const billId = z.uuid().parse(req.params.billId);
    const input = actionRequestSchema.parse(req.body);
    const businessId = res.locals.member.businessId as string;
    const actorId = res.locals.userId as string;
    const role = res.locals.member.role as Role;

    const bill = await db.bill.findFirst({
      where: { id: billId, businessId },
      select: {
        id: true,
        status: true,
        createdByUserId: true,
        createdAt: true,
        billNumber: true,
      },
    });
    if (!bill) return fail(res, 404, "NOT_FOUND", "Bill not found.");

    if (role === "EMPLOYEE") {
      if (bill.createdByUserId !== actorId) {
        return fail(
          res,
          403,
          "FORBIDDEN",
          "You can only request changes for your own bills.",
        );
      }
      const todayKey = formatIstDateKey(istDayStart());
      if (formatIstDateKey(bill.createdAt) !== todayKey) {
        return fail(
          res,
          403,
          "FORBIDDEN",
          "Staff can only request cancellation for today's bills.",
        );
      }
    }

    if (bill.status === "VOIDED" || bill.status === "RETURNED") {
      return fail(
        res,
        409,
        "BILL_ALREADY_CLOSED",
        "This bill is already voided or returned.",
      );
    }

    const existingPending = await db.billActionRequest.findFirst({
      where: { businessId, billId, status: "PENDING" },
    });
    if (existingPending) {
      return send(res, {
        id: existingPending.id,
        billId: existingPending.billId,
        reason: existingPending.reason,
        note: existingPending.note,
        status: existingPending.status,
        createdAt: existingPending.createdAt,
        duplicate: true,
      });
    }

    const created = await db.billActionRequest.create({
      data: {
        businessId,
        billId,
        requestedByUserId: actorId,
        reason: input.reason,
        note: input.note ?? null,
        status: "PENDING",
      },
    });
    send(
      res,
      {
        id: created.id,
        billId: created.billId,
        reason: created.reason,
        note: created.note,
        status: created.status,
        createdAt: created.createdAt,
      },
      201,
    );
  });

  // --- List & Dismiss Staff Requests (OWNER / MANAGER) ---
  router.get("/:id/bill-action-requests", manager, async (req, res) => {
    const businessId = res.locals.member.businessId as string;
    const status = z
      .enum(["PENDING", "APPROVED", "DISMISSED"])
      .optional()
      .parse(req.query.status);

    const rows = await db.billActionRequest.findMany({
      where: { businessId, ...(status ? { status } : {}) },
      include: {
        bill: {
          select: { id: true, billNumber: true, grandTotal: true, status: true },
        },
        requestedBy: { select: { id: true, name: true } },
        resolvedBy: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    send(
      res,
      rows.map((r) => ({
        id: r.id,
        billId: r.billId,
        billNumber: r.bill.billNumber,
        billTotal: r.bill.grandTotal.toFixed(2),
        billStatus: r.bill.status,
        reason: r.reason,
        note: r.note,
        status: r.status,
        requestedBy: r.requestedBy,
        resolvedBy: r.resolvedBy,
        resolvedAt: r.resolvedAt,
        resolutionNote: r.resolutionNote,
        createdAt: r.createdAt,
      })),
    );
  });

  router.post(
    "/:id/bill-action-requests/:requestId/dismiss",
    manager,
    async (req, res) => {
      const requestId = z.uuid().parse(req.params.requestId);
      const input = dismissRequestSchema.parse(req.body ?? {});
      const businessId = res.locals.member.businessId as string;
      const actorId = res.locals.userId as string;

      const updated = await db.billActionRequest.updateMany({
        where: { id: requestId, businessId, status: "PENDING" },
        data: {
          status: "DISMISSED",
          resolvedByUserId: actorId,
          resolvedAt: new Date(),
          resolutionNote: input.resolutionNote ?? null,
        },
      });
      if (updated.count === 0) {
        return fail(res, 404, "NOT_FOUND", "Pending request not found.");
      }
      send(res, { id: requestId, status: "DISMISSED" });
    },
  );
}
