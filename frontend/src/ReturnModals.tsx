import { useMemo, useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { X } from "lucide-react";
import ReceiptPrintView from "./ReceiptPrintView";
import {
  createBillReturn,
  errorMessage,
  requestBillAction,
  voidBill,
  type BillDetail,
  type CreditNoteDetail,
  type PaidRefundMethod,
  type ReturnCondition,
  type ReturnReason,
} from "./api";
import {
  formatInrCompact,
  formatProductName,
  parsePaise,
  parseQtyMillis,
} from "./gst";

export const RETURN_REASONS: Array<[ReturnReason, string]> = [
  ["WRONG_ITEM", "Wrong item"],
  ["WRONG_QTY", "Wrong qty"],
  ["CHANGED_MIND", "Customer changed mind"],
  ["DAMAGED", "Damaged"],
  ["EXPIRED", "Expired"],
  ["PRICING_ERROR", "Pricing error"],
  ["OTHER", "Other"],
];

export const RETURN_REASON_LABEL = Object.fromEntries(RETURN_REASONS) as Record<
  ReturnReason,
  string
>;

const REFUND_LABELS: Record<string, string> = {
  UDHAAR_ADJUST: "Udhaar reduced",
  CASH: "Cash",
  UPI: "UPI",
  CARD: "Card",
  STORE_CREDIT: "Store Credit",
};

function makeKey(prefix: string) {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function CreditNotePrintModal({
  note,
  onClose,
}: {
  note: CreditNoteDetail;
  onClose: () => void;
}) {
  return (
    <ReceiptPrintView
      doc={{ kind: "CREDIT_NOTE", data: note }}
      closeLabel="Done"
      onClose={onClose}
    />
  );
}

export function VoidBillModal({
  businessId,
  bill,
  onClose,
  onDone,
}: {
  businessId: string;
  bill: BillDetail;
  onClose: () => void;
  onDone: (cn: CreditNoteDetail) => Promise<void>;
}) {
  const [reason, setReason] = useState<ReturnReason>("WRONG_ITEM");
  const [reasonNote, setReasonNote] = useState("");
  const [refundMethod, setRefundMethod] = useState<PaidRefundMethod>("CASH");
  const [idempotencyKey] = useState(() => makeKey("void"));
  const [error, setError] = useState("");

  const duePaise = parsePaise(bill.amountDue) ?? 0n;
  const grandPaise = parsePaise(bill.grandTotal) ?? 0n;
  const udhaarReduce = duePaise < grandPaise ? duePaise : grandPaise;
  const paidRefund = grandPaise - udhaarReduce;

  const methods: PaidRefundMethod[] = bill.customer
    ? ["CASH", "UPI", "CARD", "STORE_CREDIT"]
    : ["CASH", "UPI", "CARD"];

  const mutation = useMutation({
    mutationFn: () =>
      voidBill(businessId, bill.id, {
        reason,
        reasonNote: reasonNote.trim() || null,
        refundMethod: paidRefund > 0n ? refundMethod : undefined,
        idempotencyKey,
      }),
    onSuccess: async (cn) => onDone(cn),
    onError: (err) => setError(errorMessage(err)),
  });

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <section
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="void-bill-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="row mb-3">
          <h2 id="void-bill-title">Void {bill.billNumber}</h2>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            <X size={15} />
          </button>
        </div>
        <p className="helper-note-amber mb-3">
          All items will go back to stock and a Credit Note will be issued for{" "}
          <strong>{formatInrCompact(bill.grandTotal)}</strong>.
        </p>
        <form
          className="auth-form"
          style={{ marginTop: 0 }}
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            setError("");
            mutation.mutate();
          }}
        >
          <label className="field">
            <span>Reason</span>
            <select
              value={reason}
              onChange={(e) => setReason(e.target.value as ReturnReason)}
            >
              {RETURN_REASONS.map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Note (optional)</span>
            <input
              value={reasonNote}
              onChange={(e) => setReasonNote(e.target.value)}
              placeholder="Entered by mistake"
            />
          </label>

          {udhaarReduce > 0n && (
            <p className="helper-note">
              {formatInrCompact((Number(udhaarReduce) / 100).toFixed(2))} reduces Udhaar automatically.
            </p>
          )}
          {paidRefund > 0n && (
            <div className="field">
              <span>
                Refund {formatInrCompact((Number(paidRefund) / 100).toFixed(2))} via
              </span>
              <div className="chip-group">
                {methods.map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={`chip chip-sm ${refundMethod === m ? "chip-active" : ""}`}
                    onClick={() => setRefundMethod(m)}
                  >
                    {REFUND_LABELS[m]}
                  </button>
                ))}
              </div>
            </div>
          )}
          {error && (
            <p className="alert alert-error" role="alert">
              {error}
            </p>
          )}
          <div className="modal-actions">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={mutation.isPending}
            >
              {mutation.isPending ? "Voiding…" : "Confirm Void Bill"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

export function ReturnBillModal({
  businessId,
  bill,
  onClose,
  onDone,
}: {
  businessId: string;
  bill: BillDetail;
  onClose: () => void;
  onDone: (cn: CreditNoteDetail, exchangeCustomerId?: string) => Promise<void>;
}) {
  const [reason, setReason] = useState<ReturnReason>("CHANGED_MIND");
  const [reasonNote, setReasonNote] = useState("");
  const [refundMethod, setRefundMethod] = useState<PaidRefundMethod>("CASH");
  const [idempotencyKey] = useState(() => makeKey("ret"));
  const [error, setError] = useState("");

  const [selected, setSelected] = useState<
    Record<string, { checked: boolean; qty: string; condition: ReturnCondition }>
  >(() => {
    const init: Record<
      string,
      { checked: boolean; qty: string; condition: ReturnCondition }
    > = {};
    for (const item of bill.items) {
      const rem = (parseQtyMillis(item.qty) ?? 0n) - (parseQtyMillis(item.returnedQty ?? "0") ?? 0n);
      init[item.id] = {
        checked: false,
        qty: rem > 0n ? (Number(rem) / 1000).toString() : "0",
        condition: "RESTOCK",
      };
    }
    return init;
  });

  const estTotalPaise = useMemo(() => {
    let total = 0n;
    for (const item of bill.items) {
      const row = selected[item.id];
      if (!row?.checked) continue;
      const q = parseQtyMillis(row.qty) ?? 0n;
      const origQ = parseQtyMillis(item.qty) ?? 1n;
      const lineP = parsePaise(item.lineTotal) ?? 0n;
      if (q > 0n && origQ > 0n) {
        total += (lineP * q + origQ / 2n) / origQ;
      }
    }
    return total;
  }, [bill.items, selected]);

  const duePaise = parsePaise(bill.amountDue) ?? 0n;
  const udhaarReduce = estTotalPaise < duePaise ? estTotalPaise : duePaise;
  const paidRefund = estTotalPaise - udhaarReduce;
  const hasCustomer = Boolean(bill.customer);

  const methods: PaidRefundMethod[] = hasCustomer
    ? ["CASH", "UPI", "CARD", "STORE_CREDIT"]
    : ["CASH", "UPI", "CARD"];

  const submitReturn = async (exchange: boolean) => {
    setError("");
    const items = bill.items
      .filter((i) => selected[i.id]?.checked)
      .map((i) => ({
        billItemId: i.id,
        qty: selected[i.id].qty.trim(),
        condition: selected[i.id].condition,
      }));
    if (!items.length) {
      setError("Pick at least one item to return.");
      return;
    }
    if (exchange && !hasCustomer) {
      setError("Link a customer on this bill first to exchange with Store Credit.");
      return;
    }
    try {
      const chosenMethod: PaidRefundMethod = exchange ? "STORE_CREDIT" : refundMethod;
      const cn = await createBillReturn(businessId, bill.id, {
        reason,
        reasonNote: reasonNote.trim() || null,
        items,
        refundMethod: paidRefund > 0n ? chosenMethod : undefined,
        idempotencyKey,
      });
      await onDone(cn, exchange ? bill.customer?.id : undefined);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const mutation = useMutation({
    mutationFn: (exchange: boolean) => submitReturn(exchange),
  });

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <section
        className="modal-card modal-wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="return-bill-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="row mb-3">
          <h2 id="return-bill-title">Return / Exchange — {bill.billNumber}</h2>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="stack" style={{ gap: 10 }}>
          {bill.items.map((item) => {
            const soldM = parseQtyMillis(item.qty) ?? 0n;
            const retM = parseQtyMillis(item.returnedQty ?? "0") ?? 0n;
            const remM = soldM - retM;
            const row = selected[item.id];
            const disabled = remM <= 0n;
            return (
              <div key={item.id} className="sub-card">
                <div className="row flex-wrap" style={{ gap: 8 }}>
                  <label className="toggle-row">
                    <input
                      type="checkbox"
                      disabled={disabled}
                      checked={row.checked}
                      onChange={(e) =>
                        setSelected({
                          ...selected,
                          [item.id]: { ...row, checked: e.target.checked },
                        })
                      }
                    />
                    <span>
                      <strong>
                        {formatProductName(item.brandSnapshot, item.productNameSnapshot)}
                      </strong>{" "}
                      <span className="meta-line">
                        ({disabled ? "Already returned" : `${Number(remM) / 1000} ${item.baseUnitSnapshot} left`})
                      </span>
                    </span>
                  </label>
                  {row.checked && (
                    <div className="row flex-wrap" style={{ gap: 8 }}>
                      <input
                        type="text"
                        inputMode="decimal"
                        aria-label={`Return qty for ${item.productNameSnapshot}`}
                        className="date-input"
                        style={{ width: 72 }}
                        value={row.qty}
                        onChange={(e) =>
                          setSelected({
                            ...selected,
                            [item.id]: { ...row, qty: e.target.value },
                          })
                        }
                      />
                      <div className="chip-group">
                        <button
                          type="button"
                          className={`chip chip-sm ${row.condition === "RESTOCK" ? "chip-active" : ""}`}
                          onClick={() =>
                            setSelected({
                              ...selected,
                              [item.id]: { ...row, condition: "RESTOCK" },
                            })
                          }
                        >
                          Back to stock
                        </button>
                        <button
                          type="button"
                          className={`chip chip-sm ${row.condition === "DAMAGED" ? "chip-active" : ""}`}
                          onClick={() =>
                            setSelected({
                              ...selected,
                              [item.id]: { ...row, condition: "DAMAGED" },
                            })
                          }
                        >
                          Damaged (don&apos;t restock)
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          <div className="inv-form">
            <label className="field">
              <span>Reason</span>
              <select
                value={reason}
                onChange={(e) => setReason(e.target.value as ReturnReason)}
              >
                {RETURN_REASONS.map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Note (optional)</span>
              <input
                value={reasonNote}
                onChange={(e) => setReasonNote(e.target.value)}
                placeholder="Optional details"
              />
            </label>
          </div>

          {estTotalPaise > 0n && (
            <div className="sub-card">
              <div className="row">
                <span>Estimated Return Value</span>
                <strong>
                  {formatInrCompact((Number(estTotalPaise) / 100).toFixed(2))}
                </strong>
              </div>
              {udhaarReduce > 0n && (
                <p className="helper-note mt-2">
                  {formatInrCompact((Number(udhaarReduce) / 100).toFixed(2))} reduces Udhaar automatically.
                </p>
              )}
              {paidRefund > 0n && (
                <div className="field mt-2">
                  <span>
                    Refund {formatInrCompact((Number(paidRefund) / 100).toFixed(2))} via
                  </span>
                  <div className="chip-group">
                    {methods.map((m) => (
                      <button
                        key={m}
                        type="button"
                        className={`chip chip-sm ${refundMethod === m ? "chip-active" : ""}`}
                        onClick={() => setRefundMethod(m)}
                      >
                        {REFUND_LABELS[m]}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {error && (
            <p className="alert alert-error" role="alert">
              {error}
            </p>
          )}

          <div className="modal-actions flex-wrap">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={mutation.isPending}
              onClick={() => mutation.mutate(false)}
            >
              Save Return
            </button>
            {hasCustomer && (
              <button
                type="button"
                className="btn btn-secondary"
                disabled={mutation.isPending}
                onClick={() => mutation.mutate(true)}
              >
                Return &amp; Exchange →
              </button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

export function AskToCancelModal({
  businessId,
  billId,
  billNumber,
  onClose,
  onSent,
}: {
  businessId: string;
  billId: string;
  billNumber: string;
  onClose: () => void;
  onSent: () => Promise<void>;
}) {
  const [reason, setReason] = useState<ReturnReason>("WRONG_ITEM");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  const mutation = useMutation({
    mutationFn: () =>
      requestBillAction(businessId, billId, {
        reason,
        note: note.trim() || null,
      }),
    onSuccess: async () => onSent(),
    onError: (err) => setError(errorMessage(err)),
  });

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <section
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ask-cancel-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="row mb-3">
          <h2 id="ask-cancel-title">Ask to Cancel — {billNumber}</h2>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            <X size={15} />
          </button>
        </div>
        <form
          className="auth-form"
          style={{ marginTop: 0 }}
          onSubmit={(e) => {
            e.preventDefault();
            setError("");
            mutation.mutate();
          }}
        >
          <label className="field">
            <span>Reason</span>
            <select
              value={reason}
              onChange={(e) => setReason(e.target.value as ReturnReason)}
            >
              {RETURN_REASONS.slice(0, 4).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
              <option value="OTHER">Other</option>
            </select>
          </label>
          <label className="field">
            <span>Note (optional)</span>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Short explanation for Manager/Owner"
            />
          </label>
          {error && (
            <p className="alert alert-error" role="alert">
              {error}
            </p>
          )}
          <div className="modal-actions">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={mutation.isPending}
            >
              {mutation.isPending ? "Sending…" : "Send Request"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
