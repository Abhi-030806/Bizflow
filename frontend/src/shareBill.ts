import type { BillDetail, CreditNoteDetail, PaymentMethod } from "./api";
import { formatInrString, formatProductName, formatQty, parsePaise } from "./gst";

const METHOD_SHORT: Record<PaymentMethod, string> = {
  CASH: "Cash",
  UPI: "UPI",
  DEBIT_CARD: "Card",
  CREDIT_CARD: "Card",
  UDHAAR: "Udhaar",
  STORE_CREDIT: "Store Credit",
};

const REFUND_LABEL: Record<string, string> = {
  UDHAAR_ADJUST: "Udhaar Reduced",
  CASH: "Cash",
  UPI: "UPI",
  CARD: "Card",
  STORE_CREDIT: "Store Credit",
};

const MAX_ITEMS = 18;

export function normalizeIndianPhone(input: string | null | undefined): string | null {
  if (!input) return null;
  const digits = input.replace(/\D/g, "");
  if (digits.length === 10 && /^[6-9]/.test(digits)) {
    return `91${digits}`;
  }
  if (digits.length === 11 && digits.startsWith("0") && /^[6-9]/.test(digits.slice(1))) {
    return `91${digits.slice(1)}`;
  }
  if (digits.length === 12 && digits.startsWith("91") && /^[6-9]/.test(digits.slice(2))) {
    return digits;
  }
  return null;
}

export interface ShareBusinessInfo {
  name: string;
  upiId?: string | null;
  receiptFooter?: string | null;
}

export function buildBillShareText(
  bill: BillDetail,
  business?: ShareBusinessInfo | null,
): string {
  const shopName = business?.name || bill.business.name;
  const footer =
    business?.receiptFooter ||
    bill.business.receiptFooter ||
    "Thank you! Visit again.";
  const upiId = business?.upiId ?? bill.business.upiId ?? null;

  const lines: string[] = [
    `*${shopName}*`,
    `Bill: ${bill.billNumber} · ${new Date(bill.createdAt).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    })}`,
  ];
  if (bill.customer) lines.push(`Customer: ${bill.customer.name}`);
  lines.push("");

  const shown = bill.items.slice(0, MAX_ITEMS);
  for (const item of shown) {
    const label = formatProductName(item.brandSnapshot, item.productNameSnapshot);
    const pack = item.packLabelSnapshot ? ` (${item.packLabelSnapshot})` : "";
    const qty = formatQty(item.qty, item.baseUnitSnapshot);
    lines.push(`${qty} ${label}${pack} — ${formatInrString(item.lineTotal)}`);
  }
  if (bill.items.length > MAX_ITEMS) {
    lines.push(`...and ${bill.items.length - MAX_ITEMS} more items (see full bill)`);
  }

  lines.push("");
  if ((parsePaise(bill.discountAmount) ?? 0n) > 0n) {
    lines.push(`Subtotal: ${formatInrString(bill.subtotal)}`);
    lines.push(`Discount: -${formatInrString(bill.discountAmount)}`);
  }
  if ((parsePaise(bill.totalGst) ?? 0n) > 0n) {
    lines.push(`GST: ${formatInrString(bill.totalGst)}`);
  }
  lines.push(`*Total: ${formatInrString(bill.grandTotal)}*`);

  const paidParts = bill.payments
    .filter((p) => p.method !== "UDHAAR")
    .map((p) => `${METHOD_SHORT[p.method]} ${formatInrString(p.amount)}`);
  if (paidParts.length > 0) {
    lines.push(`Paid: ${paidParts.join(" · ")}`);
  }

  const duePaise = parsePaise(bill.amountDue) ?? 0n;
  if (duePaise > 0n) {
    lines.push(`*Udhaar Due: ${formatInrString(bill.amountDue)}*`);
    if (upiId) lines.push(`Pay via UPI: ${upiId}`);
  }

  lines.push("", footer);
  return lines.join("\n");
}

export function buildCreditNoteShareText(
  cn: CreditNoteDetail,
  business?: ShareBusinessInfo | null,
): string {
  const shopName = business?.name || cn.business.name;
  const footer =
    business?.receiptFooter ||
    cn.business.receiptFooter ||
    "Thank you! Visit again.";

  const lines: string[] = [
    `*${shopName}*`,
    `CREDIT NOTE: ${cn.creditNoteNumber}`,
    `Ref Bill: ${cn.originalInvoiceNumber}`,
    `Date: ${new Date(cn.issuedAt).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    })}`,
  ];
  if (cn.customer) lines.push(`Customer: ${cn.customer.name}`);
  lines.push("");

  const shown = cn.items.slice(0, MAX_ITEMS);
  for (const item of shown) {
    const label = formatProductName(item.brandSnapshot, item.productNameSnapshot);
    const qty = formatQty(item.qty, item.baseUnitSnapshot);
    lines.push(`${qty} ${label} — ${formatInrString(item.lineTotal)}`);
  }
  if (cn.items.length > MAX_ITEMS) {
    lines.push(`...and ${cn.items.length - MAX_ITEMS} more items (see full note)`);
  }

  lines.push("");
  if ((parsePaise(cn.totalGst) ?? 0n) > 0n) {
    lines.push(`Taxable: ${formatInrString(cn.taxableAmount)}`);
    lines.push(
      `GST: CGST ${formatInrString(cn.cgstAmount)} + SGST ${formatInrString(cn.sgstAmount)}`,
    );
  }
  lines.push(`*Total Returned: ${formatInrString(cn.grandTotal)}*`);
  for (const r of cn.refunds) {
    lines.push(`${REFUND_LABEL[r.method] ?? r.method}: ${formatInrString(r.amount)}`);
  }
  lines.push("", footer);
  return lines.join("\n");
}

export function buildWhatsAppUrl(
  text: string,
  phone?: string | null,
): string {
  const normalized = normalizeIndianPhone(phone);
  const encoded = encodeURIComponent(text);
  return normalized
    ? `https://wa.me/${normalized}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
}
