import { useEffect, useMemo, useState } from "react";
import { Check, Copy, MessageCircle, Printer } from "lucide-react";
import type {
  BillDetail,
  CreditNoteDetail,
  PaymentMethod,
  PrintFormat,
} from "./api";
import {
  formatGstRate,
  formatInrString,
  formatPaise,
  formatProductName,
  formatQty,
  parsePaise,
} from "./gst";
import { amountToIndianWords } from "./amountToWords";
import {
  buildBillShareText,
  buildCreditNoteShareText,
  buildWhatsAppUrl,
  normalizeIndianPhone,
} from "./shareBill";

const PRINT_FORMAT_KEY = "bizflow:print-format:v1";

const METHOD_LABEL: Record<PaymentMethod, string> = {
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

function readStoredFormat(fallback: PrintFormat): PrintFormat {
  if (typeof window === "undefined") return fallback;
  try {
    const v = window.localStorage.getItem(PRINT_FORMAT_KEY);
    if (v === "THERMAL_58" || v === "THERMAL_80" || v === "A4") return v;
  } catch {
    // ignore
  }
  return fallback;
}

function storeFormat(fmt: PrintFormat) {
  try {
    window.localStorage.setItem(PRINT_FORMAT_KEY, fmt);
  } catch {
    // ignore
  }
}

function applyPageStyle(fmt: PrintFormat) {
  if (typeof document === "undefined") return;
  const id = "bizflow-print-page";
  let el = document.getElementById(id) as HTMLStyleElement | null;
  if (!el) {
    el = document.createElement("style");
    el.id = id;
    document.head.appendChild(el);
  }
  if (fmt === "THERMAL_58") {
    el.textContent = "@media print { @page { size: 58mm auto; margin: 2mm; } }";
  } else if (fmt === "A4") {
    el.textContent = "@media print { @page { size: A4 portrait; margin: 12mm; } }";
  } else {
    el.textContent = "@media print { @page { size: 80mm auto; margin: 3mm; } }";
  }
}

export type PrintDoc =
  | { kind: "BILL"; data: BillDetail }
  | { kind: "CREDIT_NOTE"; data: CreditNoteDetail };

interface NormalizedLine {
  id: string;
  name: string;
  pack: string | null;
  hsn: string | null;
  qtyText: string;
  unitPrice: string;
  gstRate: string;
  base: string;
  gst: string;
  cgst: string;
  sgst: string;
  total: string;
  damaged?: boolean;
}

export default function ReceiptPrintView({
  doc,
  onClose,
  closeLabel = "New Bill",
  onAfterClose,
}: {
  doc: PrintDoc;
  onClose: () => void;
  closeLabel?: string;
  onAfterClose?: () => void;
}) {
  const business = doc.data.business;
  const defaultFmt: PrintFormat = business.defaultPrintFormat ?? "THERMAL_80";
  const [format, setFormat] = useState<PrintFormat>(() =>
    readStoredFormat(defaultFmt),
  );
  const [copied, setCopied] = useState(false);
  const [waOpen, setWaOpen] = useState(false);
  const [waPhone, setWaPhone] = useState(doc.data.customer?.phone ?? "");

  useEffect(() => {
    applyPageStyle(format);
  }, [format]);

  const changeFormat = (fmt: PrintFormat) => {
    setFormat(fmt);
    storeFormat(fmt);
    applyPageStyle(fmt);
  };

  const isBill = doc.kind === "BILL";
  const totalGstPaise = parsePaise(doc.data.totalGst) ?? 0n;
  const grandTotalPaise = parsePaise(doc.data.grandTotal) ?? 0n;
  const hasGstinAndTax = Boolean(business.gstin) && totalGstPaise > 0n;
  const docTitle = !isBill
    ? "CREDIT NOTE"
    : hasGstinAndTax
      ? "TAX INVOICE"
      : "CASH MEMO";

  const docNumber = isBill ? doc.data.billNumber : doc.data.creditNoteNumber;
  const docDate = isBill ? doc.data.createdAt : doc.data.issuedAt;
  const footer = business.receiptFooter || "Thank you! Visit again.";

  const lines: NormalizedLine[] = useMemo(() => {
    if (doc.kind === "BILL") {
      return doc.data.items.map((item) => {
        const gP = parsePaise(item.lineGstAmount) ?? 0n;
        const cP = gP / 2n;
        const sP = gP - cP;
        return {
          id: item.id,
          name: formatProductName(item.brandSnapshot, item.productNameSnapshot),
          pack: item.packLabelSnapshot,
          hsn: item.hsnCodeSnapshot,
          qtyText: formatQty(item.qty, item.baseUnitSnapshot),
          unitPrice: item.unitPriceSnapshot,
          gstRate: item.gstRatePctSnapshot,
          base: item.lineBaseAmount,
          gst: item.lineGstAmount,
          cgst: formatPaise(cP),
          sgst: formatPaise(sP),
          total: item.lineTotal,
        };
      });
    }
    return doc.data.items.map((item) => ({
      id: item.id,
      name: formatProductName(item.brandSnapshot, item.productNameSnapshot),
      pack: item.packLabelSnapshot,
      hsn: null,
      qtyText: formatQty(item.qty, item.baseUnitSnapshot),
      unitPrice: item.unitPriceSnapshot,
      gstRate: item.gstRatePctSnapshot,
      base: item.taxableAmount,
      gst: formatPaise((parsePaise(item.cgstAmount) ?? 0n) + (parsePaise(item.sgstAmount) ?? 0n)),
      cgst: formatInrString(item.cgstAmount),
      sgst: formatInrString(item.sgstAmount),
      total: item.lineTotal,
      damaged: item.condition === "DAMAGED",
    }));
  }, [doc]);

  const taxSlabs = useMemo(() => {
    const map = new Map<string, { taxable: bigint; cgst: bigint; sgst: bigint }>();
    for (const l of lines) {
      const rateKey = formatGstRate(l.gstRate);
      const cur = map.get(rateKey) ?? { taxable: 0n, cgst: 0n, sgst: 0n };
      cur.taxable += parsePaise(l.base) ?? 0n;
      cur.cgst += parsePaise(l.cgst.replace(/[^0-9.-]/g, "")) ?? 0n;
      cur.sgst += parsePaise(l.sgst.replace(/[^0-9.-]/g, "")) ?? 0n;
      map.set(rateKey, cur);
    }
    return Array.from(map.entries()).sort((a, b) => Number.parseFloat(a[0]) - Number.parseFloat(b[0]));
  }, [lines]);

  const shareText = useMemo(
    () =>
      doc.kind === "BILL"
        ? buildBillShareText(doc.data, business)
        : buildCreditNoteShareText(doc.data, business),
    [business, doc],
  );

  const handlePrint = () => {
    applyPageStyle(format);
    window.print();
  };

  const handleWhatsAppClick = () => {
    const phone = doc.data.customer?.phone;
    if (normalizeIndianPhone(phone)) {
      window.open(buildWhatsAppUrl(shareText, phone), "_blank", "noopener,noreferrer");
    } else {
      setWaOpen(!waOpen);
    }
  };

  const handleCopy = () => {
    void navigator.clipboard?.writeText(shareText).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  };

  const formatClass =
    format === "THERMAL_58"
      ? "print-58"
      : format === "A4"
        ? "print-a4"
        : "print-80";

  return (
    <div
      className="modal-backdrop receipt-backdrop"
      role="presentation"
      onClick={() => {
        onClose();
        onAfterClose?.();
      }}
    >
      <section
        className={`modal-card ${format === "A4" ? "receipt-modal-a4" : "receipt-modal"}`}
        role="dialog"
        aria-modal="true"
        aria-label={`${docTitle} ${docNumber}`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Format switcher (hidden on print) */}
        <div className="row flex-wrap no-print mb-3" style={{ gap: 8 }}>
          <div className="chip-group" role="group" aria-label="Print paper size">
            {(
              [
                ["THERMAL_58", "58mm"],
                ["THERMAL_80", "80mm"],
                ["A4", "A4"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                className={`chip chip-sm ${format === k ? "chip-active" : ""}`}
                onClick={() => changeFormat(k)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Printable Document */}
        <div id="printable-receipt" className={`receipt-sheet ${formatClass}`}>
          <div className="receipt-head">
            <h2>{business.name}</h2>
            {business.address && <div>{business.address}</div>}
            {business.phone && <div>Ph: {business.phone}</div>}
            {business.gstin && <div>GSTIN: {business.gstin}</div>}
            <div className="receipt-doc-title">{docTitle}</div>
          </div>

          <div className="receipt-meta">
            <div className="row">
              <span>{isBill ? "Bill #" : "Credit Note #"}</span>
              <strong>{docNumber}</strong>
            </div>
            {!isBill && (
              <div className="row">
                <span>Ref Bill</span>
                <span>
                  {doc.data.originalInvoiceNumber} ·{" "}
                  {new Date(doc.data.originalBillDate).toLocaleDateString("en-IN", {
                    timeZone: "Asia/Kolkata",
                    day: "2-digit",
                    month: "short",
                    year: "numeric",
                  })}
                </span>
              </div>
            )}
            <div className="row">
              <span>Date</span>
              <span>
                {new Date(docDate).toLocaleString("en-IN", {
                  timeZone: "Asia/Kolkata",
                  day: "2-digit",
                  month: "short",
                  year: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </span>
            </div>
            {doc.data.customer && (
              <div className="row">
                <span>{format === "A4" ? "Bill To" : "Customer"}</span>
                <span>
                  {doc.data.customer.name}
                  {doc.data.customer.phone ? ` (${doc.data.customer.phone})` : ""}
                </span>
              </div>
            )}
          </div>

          {/* 58mm Stacked Layout */}
          {format === "THERMAL_58" ? (
            <div className="receipt-58-items">
              {lines.map((l) => (
                <div key={l.id} className="receipt-58-row">
                  <div>
                    <strong>{l.name}</strong>
                    {l.damaged && " (Damaged)"}
                  </div>
                  <div className="row">
                    <span>
                      {l.qtyText} × {formatInrString(l.unitPrice)}
                    </span>
                    <strong>{formatInrString(l.total)}</strong>
                  </div>
                </div>
              ))}
            </div>
          ) : format === "A4" ? (
            /* A4 Bordered Table */
            <table className="receipt-table receipt-a4-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Item</th>
                  <th>HSN</th>
                  <th className="num">Qty</th>
                  <th className="num">Rate</th>
                  <th className="num">GST%</th>
                  <th className="num">Tax</th>
                  <th className="num">Amount</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l, idx) => (
                  <tr key={l.id}>
                    <td>{idx + 1}</td>
                    <td>
                      {l.name}
                      {l.pack ? ` (${l.pack})` : ""}
                      {l.damaged ? " (Damaged)" : ""}
                    </td>
                    <td>{l.hsn ?? "—"}</td>
                    <td className="num">{l.qtyText}</td>
                    <td className="num">{formatInrString(l.unitPrice)}</td>
                    <td className="num">{formatGstRate(l.gstRate)}</td>
                    <td className="num">{formatInrString(l.gst)}</td>
                    <td className="num">{formatInrString(l.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            /* 80mm Table */
            <table className="receipt-table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="num">Qty</th>
                  <th className="num">Rate</th>
                  <th className="num">GST</th>
                  <th className="num">Amt</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.id}>
                    <td>
                      {l.name}
                      {l.hsn ? ` [${l.hsn}]` : ""}
                      {l.damaged ? " (Dmg)" : ""}
                    </td>
                    <td className="num">{l.qtyText}</td>
                    <td className="num">{formatInrString(l.unitPrice)}</td>
                    <td className="num">{formatGstRate(l.gstRate)}</td>
                    <td className="num">{formatInrString(l.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {/* Totals */}
          <div className="receipt-totals">
            <div className="row">
              <span>Subtotal</span>
              <span>{formatInrString(doc.data.subtotal)}</span>
            </div>
            {(parsePaise(doc.data.discountAmount) ?? 0n) > 0n && (
              <div className="row">
                <span>Discount</span>
                <span>-{formatInrString(doc.data.discountAmount)}</span>
              </div>
            )}
            {totalGstPaise > 0n && (
              <>
                <div className="row">
                  <span>CGST</span>
                  <span>
                    {isBill
                      ? formatPaise(totalGstPaise / 2n)
                      : formatInrString(doc.data.cgstAmount)}
                  </span>
                </div>
                <div className="row">
                  <span>SGST</span>
                  <span>
                    {isBill
                      ? formatPaise(totalGstPaise - totalGstPaise / 2n)
                      : formatInrString(doc.data.sgstAmount)}
                  </span>
                </div>
              </>
            )}
            <div className="row receipt-grand">
              <span>{isBill ? "Grand Total" : "Total Returned"}</span>
              <span>{formatInrString(doc.data.grandTotal)}</span>
            </div>
          </div>

          {/* GST Slab Breakup (80mm & A4 when GST > 0) */}
          {format !== "THERMAL_58" && totalGstPaise > 0n && (
            <table className="receipt-table receipt-tax-table">
              <thead>
                <tr>
                  <th>Rate</th>
                  <th className="num">Taxable</th>
                  <th className="num">CGST</th>
                  <th className="num">SGST</th>
                </tr>
              </thead>
              <tbody>
                {taxSlabs.map(([rate, vals]) => (
                  <tr key={rate}>
                    <td>{rate}</td>
                    <td className="num">{formatPaise(vals.taxable)}</td>
                    <td className="num">{formatPaise(vals.cgst)}</td>
                    <td className="num">{formatPaise(vals.sgst)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {/* Amount in Words (A4) */}
          {format === "A4" && (
            <div className="receipt-words">
              <strong>Amount in words:</strong> {amountToIndianWords(grandTotalPaise)}
            </div>
          )}

          {/* Payments / Refunds */}
          <div className="receipt-payments">
            {doc.kind === "BILL" ? (
              <>
                {doc.data.payments.map((p) => (
                  <div key={p.id} className="row">
                    <span>{METHOD_LABEL[p.method]}</span>
                    <strong>{formatInrString(p.amount)}</strong>
                  </div>
                ))}
                {doc.data.cashTendered && (
                  <div className="row">
                    <span>Cash Received</span>
                    <span>{formatInrString(doc.data.cashTendered)}</span>
                  </div>
                )}
                {doc.data.changeReturned && (
                  <div className="row">
                    <span>Change Returned</span>
                    <span>{formatInrString(doc.data.changeReturned)}</span>
                  </div>
                )}
                {(parsePaise(doc.data.amountDue) ?? 0n) > 0n && (
                  <div className="receipt-udhaar-bw">
                    Udhaar Due: {formatInrString(doc.data.amountDue)}
                  </div>
                )}
              </>
            ) : (
              doc.data.refunds.map((r) => (
                <div key={r.id} className="row">
                  <span>{REFUND_LABEL[r.method] ?? r.method}</span>
                  <strong>{formatInrString(r.amount)}</strong>
                </div>
              ))
            )}
          </div>

          {format === "A4" && (
            <div className="receipt-sign">
              <div>For {business.name}</div>
              <div className="receipt-sign-line">Authorized Signatory</div>
            </div>
          )}

          <div className="receipt-foot">{footer}</div>
        </div>

        {/* Optional phone prompt for WhatsApp when customer has no saved phone */}
        {waOpen && (
          <div className="sub-card no-print mt-3">
            <div className="row flex-wrap" style={{ gap: 8 }}>
              <input
                type="tel"
                aria-label="Customer WhatsApp number"
                className="date-input"
                style={{ flex: "1 1 160px" }}
                value={waPhone}
                onChange={(e) => setWaPhone(e.target.value)}
                placeholder="10-digit mobile (optional)"
              />
              <a
                className="btn btn-primary btn-sm"
                href={buildWhatsAppUrl(shareText, waPhone)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setWaOpen(false)}
              >
                Open WhatsApp
              </a>
            </div>
          </div>
        )}

        {/* Action buttons (hidden on print) */}
        <div className="modal-actions flex-wrap no-print mt-3">
          <button type="button" className="btn btn-secondary btn-sm" onClick={handlePrint}>
            <Printer size={14} aria-hidden /> Print
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleWhatsAppClick}
          >
            <MessageCircle size={14} aria-hidden /> WhatsApp
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleCopy}>
            {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
            {copied ? "Copied" : "Copy Text"}
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => {
              onClose();
              onAfterClose?.();
            }}
          >
            {closeLabel}
          </button>
        </div>
      </section>
    </div>
  );
}
