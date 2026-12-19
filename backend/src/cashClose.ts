import { Router, type RequestHandler } from "express";
import {
  Prisma,
  type JournalSourceType,
  type PrismaClient,
  type Role,
} from "@prisma/client";
import { z } from "zod";
import { fail, send } from "./http.js";
import {
  ensureDefaultAccounts,
  postJournalEntry,
  reverseJournalEntry,
} from "./accounting.js";
import { formatIstDateKey, parseIstDateBound } from "./invoices.js";

const ZERO = new Prisma.Decimal(0);
const DAY_MS = 86400000;
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

export class CashCloseError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export function isCashCloseLockError(err: unknown): err is CashCloseError {
  return err instanceof CashCloseError;
}

export async function assertDateNotClosed(
  tx: Prisma.TransactionClient | PrismaClient,
  businessId: string,
  dateOrKey: Date | string,
): Promise<void> {
  const key =
    typeof dateOrKey === "string" && DATE_KEY_RE.test(dateOrKey)
      ? dateOrKey
      : formatIstDateKey(
          dateOrKey instanceof Date ? dateOrKey : new Date(dateOrKey),
        );
  const closed = await tx.dayClose.findFirst({
    where: {
      businessId,
      status: "CLOSED",
      closeDate: { gte: key },
    },
    orderBy: { closeDate: "desc" },
    select: { closeDate: true },
  });
  if (closed) {
    throw new CashCloseError(
      409,
      "DAY_CLOSED",
      `This day is closed. Ask the Owner to reopen ${closed.closeDate} before editing entries for it.`,
    );
  }
}

function previousDateKey(dateKey: string): string {
  const start = parseIstDateBound(dateKey, false)!;
  return formatIstDateKey(new Date(start.getTime() - DAY_MS));
}

export interface CashClosePreview {
  date: string;
  isClosed: boolean;
  closedRecord: {
    id: string;
    status: "CLOSED" | "REOPENED";
    expectedCash: string;
    countedCash: string;
    variance: string;
    varianceAdjusted: boolean;
    note: string | null;
    closedAt: Date;
    closedBy: { id: string; name: string };
    reopenedAt: Date | null;
    reopenedBy: { id: string; name: string } | null;
    reopenReason: string | null;
    denominationBreakdown: Record<string, number> | null;
  } | null;
  priorDayDate: string;
  priorDayUnclosed: boolean;
  drawer: {
    openingCash: string;
    cashSales: string;
    cashUdhaarCollected: string;
    cashCapitalAdded: string;
    cashExpenses: string;
    cashSupplierPayments: string;
    cashRefunds: string;
    cashDrawings: string;
    otherCashAdjustment: string;
    expectedCash: string;
  };
  reference: {
    upiCollected: string;
    cardCollected: string;
    udhaarIssued: string;
    billsCount: number;
    creditNotesCount: number;
  };
}

export async function computeCashClosePreview(
  db: PrismaClient | Prisma.TransactionClient,
  businessId: string,
  rawDate?: string,
): Promise<CashClosePreview> {
  const dateKey = rawDate?.trim() || formatIstDateKey(new Date());
  if (!DATE_KEY_RE.test(dateKey)) {
    throw new CashCloseError(400, "INVALID_INPUT", "Date must be YYYY-MM-DD.");
  }
  const startUtc = parseIstDateBound(dateKey, false);
  const endUtc = parseIstDateBound(dateKey, true);
  if (!startUtc || !endUtc) {
    throw new CashCloseError(400, "INVALID_INPUT", "Invalid date.");
  }

  await ensureDefaultAccounts(db, businessId);
  const priorDate = previousDateKey(dateKey);
  const priorStart = parseIstDateBound(priorDate, false)!;
  const priorEnd = parseIstDateBound(priorDate, true)!;

  const [
    existingClose,
    priorClose,
    priorBillsCount,
    priorExpensesCount,
    openingLines,
    dayEntries,
    dayBills,
    dayCreditNotesCount,
    dayUdhaarCashRows,
  ] = await Promise.all([
    db.dayClose.findUnique({
      where: { businessId_closeDate: { businessId, closeDate: dateKey } },
      include: {
        closedBy: { select: { id: true, name: true } },
        reopenedBy: { select: { id: true, name: true } },
      },
    }),
    db.dayClose.findUnique({
      where: { businessId_closeDate: { businessId, closeDate: priorDate } },
      select: { status: true },
    }),
    db.bill.count({
      where: { businessId, createdAt: { gte: priorStart, lt: priorEnd } },
    }),
    db.expense.count({
      where: { businessId, incurredAt: { gte: priorStart, lt: priorEnd } },
    }),
    db.journalLine.findMany({
      where: {
        journalEntry: { businessId, entryDate: { lt: startUtc } },
        account: { code: "1010" },
      },
      select: { debit: true, credit: true },
    }),
    db.journalEntry.findMany({
      where: {
        businessId,
        entryDate: { gte: startUtc, lt: endUtc },
        lines: { some: { account: { code: "1010" } } },
      },
      include: {
        lines: {
          where: { account: { code: "1010" } },
          select: { debit: true, credit: true },
        },
      },
      orderBy: [{ entryDate: "asc" }, { createdAt: "asc" }],
    }),
    db.bill.findMany({
      where: {
        businessId,
        createdAt: { gte: startUtc, lt: endUtc },
      },
      include: {
        payments: { select: { method: true, amount: true } },
      },
    }),
    db.creditNote.count({
      where: { businessId, issuedAt: { gte: startUtc, lt: endUtc } },
    }),
    db.customerLedgerEntry.findMany({
      where: {
        businessId,
        entryType: "PAYMENT_RECEIVED",
        createdAt: { gte: startUtc, lt: endUtc },
      },
      select: { paymentMethod: true, amount: true },
    }),
  ]);

  let openingCash = ZERO;
  for (const l of openingLines) {
    openingCash = openingCash.plus(l.debit.minus(l.credit));
  }

  // Batch-resolve reversals to their original sourceType.
  const reversalIds = Array.from(
    new Set(
      dayEntries
        .filter((e) => e.reversalOfId)
        .map((e) => e.reversalOfId as string),
    ),
  );
  const origTypeMap = new Map<string, JournalSourceType>();
  if (reversalIds.length > 0) {
    const originals = await db.journalEntry.findMany({
      where: { businessId, id: { in: reversalIds } },
      select: { id: true, sourceType: true },
    });
    for (const o of originals) origTypeMap.set(o.id, o.sourceType);
  }

  let cashSales = ZERO;
  let cashUdhaarCollected = ZERO;
  let cashCapitalAdded = ZERO;
  let cashExpenses = ZERO; // stored as positive outflow for display clarity
  let cashSupplierPayments = ZERO; // positive outflow
  let cashRefunds = ZERO; // positive outflow
  let cashDrawings = ZERO; // positive outflow
  let otherCashAdjustment = ZERO; // signed (in - out)
  let totalDelta = ZERO;

  for (const entry of dayEntries) {
    let delta = ZERO;
    for (const l of entry.lines) delta = delta.plus(l.debit.minus(l.credit));
    if (delta.isZero()) continue;
    totalDelta = totalDelta.plus(delta);

    let effectiveType: JournalSourceType = entry.sourceType;
    if (
      (entry.sourceType === "REVERSAL" || entry.sourceType === "EXPENSE_VOID") &&
      entry.reversalOfId
    ) {
      const orig = origTypeMap.get(entry.reversalOfId);
      if (orig) effectiveType = orig;
      else if (entry.sourceType === "EXPENSE_VOID") effectiveType = "EXPENSE";
    }

    switch (effectiveType) {
      case "SALE":
        cashSales = cashSales.plus(delta);
        break;
      case "CUSTOMER_PAYMENT":
        cashUdhaarCollected = cashUdhaarCollected.plus(delta);
        break;
      case "OWNER_CAPITAL":
      case "OPENING_BALANCE":
        cashCapitalAdded = cashCapitalAdded.plus(delta);
        break;
      case "EXPENSE":
        cashExpenses = cashExpenses.minus(delta);
        break;
      case "PURCHASE":
      case "SUPPLIER_PAYMENT":
        cashSupplierPayments = cashSupplierPayments.minus(delta);
        break;
      case "SALES_RETURN":
        cashRefunds = cashRefunds.minus(delta);
        break;
      case "OWNER_DRAWING":
        cashDrawings = cashDrawings.minus(delta);
        break;
      default:
        otherCashAdjustment = otherCashAdjustment.plus(delta);
        break;
    }
  }

  const expectedCash = openingCash.plus(totalDelta);

  // Reference-only non-cash figures
  let upiCollected = ZERO;
  let cardCollected = ZERO;
  let udhaarIssued = ZERO;
  for (const b of dayBills) {
    for (const p of b.payments) {
      if (p.method === "UPI") upiCollected = upiCollected.plus(p.amount);
      else if (p.method === "DEBIT_CARD" || p.method === "CREDIT_CARD") {
        cardCollected = cardCollected.plus(p.amount);
      } else if (p.method === "UDHAAR") {
        udhaarIssued = udhaarIssued.plus(p.amount);
      }
    }
  }
  for (const u of dayUdhaarCashRows) {
    if (u.paymentMethod === "UPI") upiCollected = upiCollected.plus(u.amount);
    else if (
      u.paymentMethod === "DEBIT_CARD" ||
      u.paymentMethod === "CREDIT_CARD"
    ) {
      cardCollected = cardCollected.plus(u.amount);
    }
  }

  const priorDayUnclosed =
    (!priorClose || priorClose.status !== "CLOSED") &&
    (priorBillsCount > 0 || priorExpensesCount > 0);

  return {
    date: dateKey,
    isClosed: existingClose?.status === "CLOSED",
    closedRecord: existingClose
      ? {
          id: existingClose.id,
          status: existingClose.status,
          expectedCash: existingClose.expectedCash.toFixed(2),
          countedCash: existingClose.countedCash.toFixed(2),
          variance: existingClose.variance.toFixed(2),
          varianceAdjusted: existingClose.varianceAdjusted,
          note: existingClose.note,
          closedAt: existingClose.closedAt,
          closedBy: existingClose.closedBy,
          reopenedAt: existingClose.reopenedAt,
          reopenedBy: existingClose.reopenedBy,
          reopenReason: existingClose.reopenReason,
          denominationBreakdown:
            (existingClose.denominationBreakdown as Record<string, number> | null) ??
            null,
        }
      : null,
    priorDayDate: priorDate,
    priorDayUnclosed,
    drawer: {
      openingCash: openingCash.toFixed(2),
      cashSales: cashSales.toFixed(2),
      cashUdhaarCollected: cashUdhaarCollected.toFixed(2),
      cashCapitalAdded: cashCapitalAdded.toFixed(2),
      cashExpenses: cashExpenses.toFixed(2),
      cashSupplierPayments: cashSupplierPayments.toFixed(2),
      cashRefunds: cashRefunds.toFixed(2),
      cashDrawings: cashDrawings.toFixed(2),
      otherCashAdjustment: otherCashAdjustment.toFixed(2),
      expectedCash: expectedCash.toFixed(2),
    },
    reference: {
      upiCollected: upiCollected.toFixed(2),
      cardCollected: cardCollected.toFixed(2),
      udhaarIssued: udhaarIssued.toFixed(2),
      billsCount: dayBills.length,
      creditNotesCount: dayCreditNotesCount,
    },
  };
}

const previewQuerySchema = z.strictObject({
  date: z
    .string()
    .trim()
    .regex(DATE_KEY_RE)
    .optional(),
});

const moneyNonNegative = z.union([z.string(), z.number()]).transform((v, ctx) => {
  const s =
    typeof v === "number" ? (Number.isFinite(v) ? String(v) : "") : v.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(s)) {
    ctx.addIssue({ code: "custom", message: "Invalid amount" });
    return z.NEVER;
  }
  const d = new Prisma.Decimal(s);
  if (d.isNegative() || d.greaterThan(9999999999)) {
    ctx.addIssue({ code: "custom", message: "Amount out of range" });
    return z.NEVER;
  }
  return d;
});

const closeDaySchema = z.strictObject({
  date: z.string().trim().regex(DATE_KEY_RE).optional(),
  countedCash: moneyNonNegative,
  note: z
    .string()
    .trim()
    .max(500)
    .transform((s) => (s === "" ? null : s))
    .nullable()
    .optional(),
  adjustDrawer: z.boolean().default(true),
  denominationBreakdown: z
    .record(z.string().max(10), z.number().int().min(0).max(100000))
    .nullable()
    .optional(),
});

const reopenSchema = z.strictObject({
  reason: z.string().trim().min(1).max(500),
});

export function attachCashCloseRoutes(
  router: Router,
  db: PrismaClient,
  owner: RequestHandler,
  manager: RequestHandler,
) {
  router.get("/:id/cash-close/preview", manager, async (req, res) => {
    const query = previewQuerySchema.parse(req.query);
    const businessId = res.locals.member.businessId as string;
    try {
      const preview = await computeCashClosePreview(db, businessId, query.date);
      send(res, preview);
    } catch (err) {
      if (isCashCloseLockError(err)) {
        return fail(res, err.status, err.code, err.message);
      }
      throw err;
    }
  });

  router.post("/:id/cash-close", manager, async (req, res) => {
    const input = closeDaySchema.parse(req.body);
    const businessId = res.locals.member.businessId as string;
    const actorId = res.locals.userId as string;
    const dateKey = input.date || formatIstDateKey(new Date());

    try {
      const outcome = await db.$transaction(async (tx) => {
        const existing = await tx.dayClose.findUnique({
          where: { businessId_closeDate: { businessId, closeDate: dateKey } },
        });
        if (existing && existing.status === "CLOSED") {
          throw new CashCloseError(
            409,
            "DAY_ALREADY_CLOSED",
            `${dateKey} is already closed. Ask the Owner to reopen it first.`,
          );
        }

        const preview = await computeCashClosePreview(tx, businessId, dateKey);
        const expectedCash = new Prisma.Decimal(preview.drawer.expectedCash);
        const variance = input.countedCash.minus(expectedCash);

        if (!variance.isZero() && !input.note) {
          throw new CashCloseError(
            400,
            "NOTE_REQUIRED",
            "Please add a short note explaining why the cash is short or extra.",
          );
        }

        let varianceJournalEntryId: string | null = null;
        let varianceAdjusted = false;

        if (!variance.isZero() && input.adjustDrawer) {
          const entryDate = new Date(
            parseIstDateBound(dateKey, true)!.getTime() - 1000,
          ); // 23:59:59 IST on closeDate
          const absVar = variance.abs();
          const je = await postJournalEntry(tx, {
            businessId,
            entryDate,
            sourceType: "CASH_CLOSE_VARIANCE",
            sourceId: dateKey,
            description:
              variance.isNegative()
                ? `Day-end cash short (${dateKey}): ${input.note}`
                : `Day-end cash extra (${dateKey}): ${input.note}`,
            createdByUserId: actorId,
            lines: variance.isNegative()
              ? [
                  { accountCode: "5030", debit: absVar, memo: "Cash short" },
                  { accountCode: "1010", credit: absVar, memo: "Drawer adjust" },
                ]
              : [
                  { accountCode: "1010", debit: absVar, memo: "Drawer adjust" },
                  { accountCode: "5030", credit: absVar, memo: "Cash extra" },
                ],
          });
          varianceJournalEntryId = je.id;
          varianceAdjusted = true;
        }

        const payload = {
          status: "CLOSED" as const,
          openingCash: new Prisma.Decimal(preview.drawer.openingCash),
          cashSales: new Prisma.Decimal(preview.drawer.cashSales),
          cashUdhaarCollected: new Prisma.Decimal(preview.drawer.cashUdhaarCollected),
          cashCapitalAdded: new Prisma.Decimal(preview.drawer.cashCapitalAdded),
          cashExpenses: new Prisma.Decimal(preview.drawer.cashExpenses),
          cashSupplierPayments: new Prisma.Decimal(preview.drawer.cashSupplierPayments),
          cashRefunds: new Prisma.Decimal(preview.drawer.cashRefunds),
          cashDrawings: new Prisma.Decimal(preview.drawer.cashDrawings),
          otherCashAdjustment: new Prisma.Decimal(preview.drawer.otherCashAdjustment),
          expectedCash,
          countedCash: input.countedCash,
          variance,
          denominationBreakdown:
            input.denominationBreakdown ?? Prisma.JsonNull,
          upiCollected: new Prisma.Decimal(preview.reference.upiCollected),
          cardCollected: new Prisma.Decimal(preview.reference.cardCollected),
          udhaarIssued: new Prisma.Decimal(preview.reference.udhaarIssued),
          billsCount: preview.reference.billsCount,
          creditNotesCount: preview.reference.creditNotesCount,
          note: input.note ?? null,
          varianceAdjusted,
          varianceJournalEntryId,
          closedByUserId: actorId,
          closedAt: new Date(),
          reopenedByUserId: null,
          reopenedAt: null,
          reopenReason: null,
        };

        const saved = existing
          ? await tx.dayClose.update({
              where: { id: existing.id },
              data: payload,
              include: { closedBy: { select: { id: true, name: true } } },
            })
          : await tx.dayClose.create({
              data: { businessId, closeDate: dateKey, ...payload },
              include: { closedBy: { select: { id: true, name: true } } },
            });

        await tx.auditLog.create({
          data: {
            businessId,
            actorId,
            targetId: saved.id,
            action: "day_close.closed",
          },
        });
        return saved;
      });

      const role = res.locals.member.role as Role;
      send(
        res,
        {
          id: outcome.id,
          closeDate: outcome.closeDate,
          status: outcome.status,
          expectedCash: outcome.expectedCash.toFixed(2),
          countedCash: outcome.countedCash.toFixed(2),
          variance: outcome.variance.toFixed(2),
          varianceAdjusted: outcome.varianceAdjusted,
          note: outcome.note,
          closedAt: outcome.closedAt,
          closedBy: outcome.closedBy,
          ...(role === "OWNER"
            ? { varianceJournalEntryId: outcome.varianceJournalEntryId }
            : {}),
        },
        201,
      );
    } catch (err) {
      if (isCashCloseLockError(err)) {
        return fail(res, err.status, err.code, err.message);
      }
      throw err;
    }
  });

  router.post("/:id/cash-close/:date/reopen", owner, async (req, res) => {
    const dateKey = z.string().trim().regex(DATE_KEY_RE).parse(req.params.date);
    const input = reopenSchema.parse(req.body);
    const businessId = res.locals.member.businessId as string;
    const actorId = res.locals.userId as string;

    try {
      const updated = await db.$transaction(async (tx) => {
        const record = await tx.dayClose.findUnique({
          where: { businessId_closeDate: { businessId, closeDate: dateKey } },
        });
        if (!record) {
          throw new CashCloseError(404, "NOT_FOUND", `No close found for ${dateKey}.`);
        }
        if (record.status !== "CLOSED") {
          throw new CashCloseError(409, "ALREADY_REOPENED", `${dateKey} is already open.`);
        }

        if (record.varianceJournalEntryId) {
          await reverseJournalEntry(tx, {
            businessId,
            journalEntryId: record.varianceJournalEntryId,
            entryDate: new Date(
              parseIstDateBound(dateKey, true)!.getTime() - 1000,
            ),
            reason: `Reopened day close (${dateKey}): ${input.reason}`,
            sourceType: "REVERSAL",
            sourceId: dateKey,
            createdByUserId: actorId,
          });
        }

        const reopened = await tx.dayClose.update({
          where: { id: record.id },
          data: {
            status: "REOPENED",
            reopenedByUserId: actorId,
            reopenedAt: new Date(),
            reopenReason: input.reason,
          },
          include: {
            closedBy: { select: { id: true, name: true } },
            reopenedBy: { select: { id: true, name: true } },
          },
        });
        await tx.auditLog.create({
          data: {
            businessId,
            actorId,
            targetId: reopened.id,
            action: "day_close.reopened",
          },
        });
        return reopened;
      });

      send(res, {
        id: updated.id,
        closeDate: updated.closeDate,
        status: updated.status,
        reopenedAt: updated.reopenedAt,
        reopenedBy: updated.reopenedBy,
        reopenReason: updated.reopenReason,
      });
    } catch (err) {
      if (isCashCloseLockError(err)) {
        return fail(res, err.status, err.code, err.message);
      }
      throw err;
    }
  });

  router.get("/:id/cash-close/history", manager, async (_req, res) => {
    const businessId = res.locals.member.businessId as string;
    const role = res.locals.member.role as Role;
    const rows = await db.dayClose.findMany({
      where: { businessId },
      include: {
        closedBy: { select: { id: true, name: true } },
        reopenedBy: { select: { id: true, name: true } },
      },
      orderBy: { closeDate: "desc" },
      take: 90,
    });
    send(
      res,
      rows.map((r) => ({
        id: r.id,
        closeDate: r.closeDate,
        status: r.status,
        expectedCash: r.expectedCash.toFixed(2),
        countedCash: r.countedCash.toFixed(2),
        variance: r.variance.toFixed(2),
        varianceAdjusted: r.varianceAdjusted,
        note: r.note,
        closedAt: r.closedAt,
        closedBy: r.closedBy,
        reopenedAt: r.reopenedAt,
        reopenedBy: r.reopenedBy,
        reopenReason: r.reopenReason,
        upiCollected: r.upiCollected.toFixed(2),
        cardCollected: r.cardCollected.toFixed(2),
        udhaarIssued: r.udhaarIssued.toFixed(2),
        billsCount: r.billsCount,
        creditNotesCount: r.creditNotesCount,
        ...(role === "OWNER"
          ? { varianceJournalEntryId: r.varianceJournalEntryId }
          : {}),
      })),
    );
  });
}
