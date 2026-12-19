import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Plus, Printer, Search, X } from "lucide-react";
import {
  collectBillPayment,
  dismissBillActionRequest,
  errorMessage,
  getBill,
  getInvoiceSummaryByStaff,
  getInvoiceSummaryByTime,
  getStaffHome,
  invoiceExportUrl,
  listBills,
  listCreditNotes,
  listMembers,
  type BillDetail,
  type BillPaymentStatus,
  type BillStatus,
  type CreditNoteDetail,
  type ExpenseMethod,
  type PaymentMethod,
  type Role,
} from "./api";
import {
  formatGstRate,
  formatInrCompact,
  formatInrString,
  formatPaise,
  formatQty,
  parsePaise,
} from "./gst";
import { ReceiptModal } from "./Billing";
import { QuickExpenseForm, RecentExpensesList } from "./InlineExpenses";
import {
  AskToCancelModal,
  CreditNotePrintModal,
  RETURN_REASON_LABEL,
  ReturnBillModal,
  VoidBillModal,
} from "./ReturnModals";

const STATUS_BADGE: Record<BillPaymentStatus, { label: string; cls: string }> = {
  PAID: { label: "Paid", cls: "Paid" },
  PARTIAL: { label: "Partial", cls: "Pending" },
  DUE: { label: "Due", cls: "Credit" },
};

const BILL_STATUS_BADGE: Partial<Record<BillStatus, { label: string; cls: string }>> = {
  VOIDED: { label: "Voided", cls: "pill-loss" },
  PARTIALLY_RETURNED: { label: "Part Return", cls: "pill-warn" },
  RETURNED: { label: "Returned", cls: "status-muted tax-badge" },
};

const METHOD_SHORT: Record<PaymentMethod, string> = {
  CASH: "Cash",
  UPI: "UPI",
  DEBIT_CARD: "Debit",
  CREDIT_CARD: "Credit",
  UDHAAR: "Udhaar",
  STORE_CREDIT: "Store Credit",
};

const COLLECT_METHODS: Array<[ExpenseMethod, string]> = [
  ["CASH", "Cash"],
  ["UPI", "UPI"],
  ["DEBIT_CARD", "Debit"],
  ["CREDIT_CARD", "Credit"],
];

const ROLE_LABEL: Record<Role, string> = {
  OWNER: "Owner",
  MANAGER: "Manager",
  EMPLOYEE: "Staff",
};

type PresetRange = "TODAY" | "YESTERDAY" | "WEEK" | "MONTH" | "CUSTOM";
type ActiveTab = "ALL" | "STAFF" | "TIME" | "CREDIT_NOTES";
type GroupBy = "day" | "week" | "month" | "slot";

function istDateString(offsetDays = 0) {
  const shifted = new Date(Date.now() + 5.5 * 3600000 + offsetDays * 86400000);
  return shifted.toISOString().slice(0, 10);
}

function istMonthStart() {
  const shifted = new Date(Date.now() + 5.5 * 3600000);
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

function makeRequestId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "col-" + Date.now() + "-" + Math.random().toString(36).slice(2, 12);
}

function formatIstDateTime(iso: string) {
  return new Date(iso).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function InvoiceDetailDrawer({
  businessId,
  billId,
  isManager,
  onClose,
  onPrint,
  onCollected,
  onOpenVoid,
  onOpenReturn,
  onOpenAskCancel,
}: {
  businessId: string;
  billId: string;
  isManager: boolean;
  onClose: () => void;
  onPrint: (bill: BillDetail) => void;
  onCollected: (msg: string) => Promise<void>;
  onOpenVoid: (bill: BillDetail) => void;
  onOpenReturn: (bill: BillDetail) => void;
  onOpenAskCancel: (bill: BillDetail) => void;
}) {
  const queryClient = useQueryClient();
  const [collectOpen, setCollectOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<ExpenseMethod>("CASH");
  const [note, setNote] = useState("");
  const [requestId, setRequestId] = useState(makeRequestId);
  const [collectError, setCollectError] = useState("");

  const detailQuery = useQuery({
    queryKey: ["bill-detail", businessId, billId],
    queryFn: () => getBill(businessId, billId),
  });

  const bill = detailQuery.data;
  const duePaise = bill ? (parsePaise(bill.amountDue) ?? 0n) : 0n;

  const collectMutation = useMutation({
    mutationFn: () =>
      collectBillPayment(businessId, billId, {
        clientRequestId: requestId,
        amount: amount.trim(),
        paymentMethod: method,
        note: note.trim() || null,
      }),
    onSuccess: async (res) => {
      setCollectError("");
      setCollectOpen(false);
      setNote("");
      setRequestId(makeRequestId());
      await queryClient.invalidateQueries({
        queryKey: ["bill-detail", businessId, billId],
      });
      await onCollected(
        `Collected ${formatInrString(res.entry.amount)}. Remaining customer balance: ${formatInrString(res.customer.currentBalance)}.`,
      );
    },
    onError: (err) => setCollectError(errorMessage(err)),
  });

  return (
    <div className="drawer-backdrop" role="presentation" onClick={onClose}>
      <aside
        className="side-drawer side-drawer-wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="invoice-drawer-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="row mb-3">
          <div>
            <h2 id="invoice-drawer-title">{bill?.billNumber ?? "Invoice"}</h2>
            {bill && <small>{formatIstDateTime(bill.createdAt)} IST</small>}
          </div>
          <div className="row gap-2">
            {bill && (
              <span className={STATUS_BADGE[bill.paymentStatus].cls}>
                {STATUS_BADGE[bill.paymentStatus].label}
              </span>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              aria-label="Close drawer"
              onClick={onClose}
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {detailQuery.isLoading ? (
          <p>Loading invoice…</p>
        ) : detailQuery.isError || !bill ? (
          <p className="alert alert-error">Could not load invoice details.</p>
        ) : (
          <div className="drawer-body">
            <div className="sub-card">
              <div className="row">
                <div>
                  <small>Billed By</small>
                  <div>
                    <strong>{bill.billedBy.name}</strong> ({ROLE_LABEL[bill.billedBy.role]})
                  </div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <small>Billed To</small>
                  <div>
                    <strong>{bill.customer?.name ?? "Walk-in"}</strong>
                  </div>
                  {bill.customer?.phone && (
                    <div className="meta-line">{bill.customer.phone}</div>
                  )}
                </div>
              </div>
            </div>

            <div className="overflow-auto" tabIndex={0}>
              <table aria-label="Invoice items">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Qty</th>
                    <th>Rate</th>
                    <th>GST</th>
                    <th>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {bill.items.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <strong>
                          {item.brandSnapshot ? `${item.brandSnapshot} ` : ""}
                          {item.productNameSnapshot}
                        </strong>
                        {(parsePaise(item.lineDiscountAmount) ?? 0n) > 0n && (
                          <div className="meta-line">
                            Disc -{formatInrString(item.lineDiscountAmount)}
                          </div>
                        )}
                      </td>
                      <td>{formatQty(item.qty, item.baseUnitSnapshot)}</td>
                      <td>{formatInrString(item.unitPriceSnapshot)}</td>
                      <td>
                        {formatGstRate(item.gstRatePctSnapshot)}
                        <div className="meta-line">
                          {formatInrString(item.lineGstAmount)}
                        </div>
                      </td>
                      <td>
                        <strong>{formatInrString(item.lineTotal)}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="totals-box">
              <div className="row">
                <span>Subtotal</span>
                <span>{formatInrString(bill.subtotal)}</span>
              </div>
              {(parsePaise(bill.discountAmount) ?? 0n) > 0n && (
                <div className="row">
                  <span>Discount</span>
                  <span>-{formatInrString(bill.discountAmount)}</span>
                </div>
              )}
              <div className="row">
                <span>Total GST</span>
                <span>{formatInrString(bill.totalGst)}</span>
              </div>
              <div className="row grand-row">
                <span>Grand Total</span>
                <span>{formatInrString(bill.grandTotal)}</span>
              </div>
              <div className="row meta-line">
                <span>Paid {formatInrString(bill.amountPaid)}</span>
                <span>Due {formatInrString(bill.amountDue)}</span>
              </div>
              {isManager && bill.estimatedMargin !== undefined && (
                <div className="row meta-line">
                  <span>
                    Est. Margin{bill.marginPartial ? " (partial cost data)" : ""}
                  </span>
                  <strong>{formatInrString(bill.estimatedMargin)}</strong>
                </div>
              )}
            </div>

            <div>
              <h3 className="pos-title mb-2">Payments &amp; Settlements</h3>
              <div className="timeline">
                {bill.payments.map((p) => (
                  <div className="timeline-row" key={p.id}>
                    <div>
                      <strong>
                        Checkout · {METHOD_SHORT[p.method]}
                        {p.reference ? ` (${p.reference})` : ""}
                      </strong>
                      <div className="meta-line">
                        {formatIstDateTime(p.createdAt)} IST
                      </div>
                    </div>
                    <strong>{formatInrString(p.amount)}</strong>
                  </div>
                ))}
                {bill.settlements.map((s) => (
                  <div className="timeline-row" key={s.id}>
                    <div>
                      <strong>
                        Settled later ·{" "}
                        {s.paymentMethod ? METHOD_SHORT[s.paymentMethod] : "Payment"}
                      </strong>
                      <div className="meta-line">
                        {formatIstDateTime(s.collectedAt)} IST ·{" "}
                        {s.collectedBy.name}
                        {s.note ? ` · ${s.note}` : ""}
                      </div>
                    </div>
                    <strong className="text-ok">
                      +{formatInrString(s.amount)}
                    </strong>
                  </div>
                ))}
              </div>
            </div>

            <div className="modal-actions flex-wrap">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => onPrint(bill)}
              >
                <Printer size={15} aria-hidden /> Print Receipt
              </button>
              {isManager && bill.status === "COMPLETED" && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => onOpenVoid(bill)}
                >
                  Void Bill
                </button>
              )}
              {isManager &&
                (bill.status === "COMPLETED" ||
                  bill.status === "PARTIALLY_RETURNED") && (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => onOpenReturn(bill)}
                  >
                    Return / Exchange
                  </button>
                )}
              {!isManager &&
                (bill.status === "COMPLETED" ||
                  bill.status === "PARTIALLY_RETURNED") &&
                !bill.pendingRequest && (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => onOpenAskCancel(bill)}
                  >
                    Ask to cancel
                  </button>
                )}
              {duePaise > 0n && bill.customer && bill.status !== "VOIDED" && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    setAmount(bill.amountDue);
                    setCollectError("");
                    setCollectOpen(!collectOpen);
                  }}
                >
                  Collect Due
                </button>
              )}
            </div>

            {bill.pendingRequest && (
              <div className="helper-note-amber row flex-wrap mt-2">
                <span>
                  Cancel requested ({RETURN_REASON_LABEL[bill.pendingRequest.reason]})
                  {bill.pendingRequest.note ? ` · ${bill.pendingRequest.note}` : ""}
                </span>
                {isManager && (
                  <button
                    type="button"
                    className="chip chip-sm"
                    onClick={async () => {
                      await dismissBillActionRequest(businessId, bill.pendingRequest!.id);
                      await onCollected("Cancel request dismissed.");
                    }}
                  >
                    Dismiss
                  </button>
                )}
              </div>
            )}

            {bill.creditNotes && bill.creditNotes.length > 0 && (
              <div className="mt-2">
                <h3 className="pos-title mb-2">Credit Notes</h3>
                <div className="timeline">
                  {bill.creditNotes.map((cn) => (
                    <div key={cn.id} className="timeline-row">
                      <div>
                        <strong>{cn.creditNoteNumber}</strong>
                        <div className="meta-line">
                          {cn.type === "VOID" ? "Void" : "Return"} ·{" "}
                          {RETURN_REASON_LABEL[cn.reason]}
                        </div>
                      </div>
                      <strong className="text-err">
                        -{formatInrCompact(cn.grandTotal)}
                      </strong>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {collectOpen && (
              <form
                className="sub-card auth-form"
                onSubmit={(e: FormEvent) => {
                  e.preventDefault();
                  setCollectError("");
                  collectMutation.mutate();
                }}
              >
                <label className="field">
                  <span>Amount to collect (₹)</span>
                  <input
                    required
                    type="text"
                    inputMode="decimal"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                </label>
                <div className="chip-group">
                  {COLLECT_METHODS.map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      className={`chip ${method === k ? "chip-active" : ""}`}
                      onClick={() => setMethod(k)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <label className="field">
                  <span>Note (optional)</span>
                  <input
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Cash paid later"
                  />
                </label>
                {collectError && (
                  <p className="alert alert-error" role="alert">
                    {collectError}
                  </p>
                )}
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={collectMutation.isPending}
                >
                  {collectMutation.isPending ? "Saving…" : "Confirm Payment"}
                </button>
              </form>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}

export default function Invoices({
  businessId,
  role,
}: {
  businessId: string;
  businessName: string;
  role: Role;
}) {
  const isManager = role !== "EMPLOYEE";
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();

  const [tab, setTab] = useState<ActiveTab>("ALL");
  const [preset, setPreset] = useState<PresetRange>("TODAY");
  const [customFrom, setCustomFrom] = useState(() => istDateString(0));
  const [customTo, setCustomTo] = useState(() => istDateString(0));

  const [searchText, setSearchText] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [statusFilter, setStatusFilter] = useState<"" | BillPaymentStatus>("");
  const [methodFilter, setMethodFilter] = useState<"" | PaymentMethod>("");
  const [staffFilter, setStaffFilter] = useState("");
  const [groupBy, setGroupBy] = useState<GroupBy>("day");
  const [staffExpenseOpen, setStaffExpenseOpen] = useState(
    () => searchParams.get("addExpense") === "1",
  );
  const [staffExpensesListOpen, setStaffExpensesListOpen] = useState(false);
  const [staffToast, setStaffToast] = useState("");

  const [selectedBillId, setSelectedBillId] = useState<string | null>(null);
  const [receiptBill, setReceiptBill] = useState<BillDetail | null>(null);
  const [voidTarget, setVoidTarget] = useState<BillDetail | null>(null);
  const [returnTarget, setReturnTarget] = useState<BillDetail | null>(null);
  const [askCancelTarget, setAskCancelTarget] = useState<BillDetail | null>(null);
  const [printCreditNote, setPrintCreditNote] = useState<CreditNoteDetail | null>(null);
  const [notice, setNotice] = useState("");

  const creditNotesQuery = useQuery({
    queryKey: ["credit-notes", businessId, debouncedQ],
    queryFn: () => listCreditNotes(businessId, debouncedQ || undefined),
    enabled: isManager && tab === "CREDIT_NOTES",
  });

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(searchText.trim()), 180);
    return () => clearTimeout(t);
  }, [searchText]);

  const { from, to } = useMemo(() => {
    if (!isManager) return { from: undefined, to: undefined };
    if (preset === "TODAY") return { from: istDateString(0), to: istDateString(0) };
    if (preset === "YESTERDAY") {
      const y = istDateString(-1);
      return { from: y, to: y };
    }
    if (preset === "WEEK") return { from: istDateString(-6), to: istDateString(0) };
    if (preset === "MONTH") return { from: istMonthStart(), to: istDateString(0) };
    return { from: customFrom, to: customTo };
  }, [customFrom, customTo, isManager, preset]);

  const billsQuery = useQuery({
    queryKey: [
      "invoices",
      businessId,
      from,
      to,
      statusFilter,
      methodFilter,
      staffFilter,
      debouncedQ,
    ],
    queryFn: () =>
      listBills(businessId, {
        from,
        to,
        paymentStatus: statusFilter || undefined,
        method: methodFilter || undefined,
        staffId: isManager && staffFilter ? staffFilter : undefined,
        q: debouncedQ || undefined,
        limit: 100,
      }),
    enabled: !isManager || tab === "ALL",
  });

  const membersQuery = useQuery({
    queryKey: ["members", businessId],
    queryFn: () => listMembers(businessId, 1, 100),
    enabled: isManager,
  });

  const staffHomeQuery = useQuery({
    queryKey: ["staff-home", businessId],
    queryFn: () => getStaffHome(businessId),
    enabled: !isManager,
  });

  const byStaffQuery = useQuery({
    queryKey: ["invoices-by-staff", businessId, from, to, statusFilter],
    queryFn: () =>
      getInvoiceSummaryByStaff(businessId, {
        from,
        to,
        paymentStatus: statusFilter || undefined,
      }),
    enabled: isManager && tab === "STAFF",
  });

  const byTimeQuery = useQuery({
    queryKey: ["invoices-by-time", businessId, from, to, groupBy, staffFilter],
    queryFn: () =>
      getInvoiceSummaryByTime(businessId, {
        from,
        to,
        groupBy,
        staffId: staffFilter || undefined,
      }),
    enabled: isManager && tab === "TIME",
  });

  const maxBucketPaise = useMemo(() => {
    const rows = byTimeQuery.data?.rows ?? [];
    let max = 1n;
    for (const r of rows) {
      const p = parsePaise(r.totalBilled) ?? 0n;
      if (p > max) max = p;
    }
    return max;
  }, [byTimeQuery.data]);

  const refreshAll = async (msg: string) => {
    setNotice(msg);
    await queryClient.invalidateQueries({ queryKey: ["invoices", businessId] });
    await queryClient.invalidateQueries({
      queryKey: ["invoices-by-staff", businessId],
    });
    await queryClient.invalidateQueries({
      queryKey: ["invoices-by-time", businessId],
    });
    await queryClient.invalidateQueries({ queryKey: ["bills", businessId] });
  };

  const summary = billsQuery.data?.summary ?? {
    billCount: 0,
    totalBilled: "0.00",
    totalCollected: "0.00",
    totalDue: "0.00",
    totalGst: "0.00",
  };

  const exportHref = invoiceExportUrl(businessId, {
    from,
    to,
    staffId: staffFilter || undefined,
    paymentStatus: statusFilter || undefined,
    method: methodFilter || undefined,
    q: debouncedQ || undefined,
  });

  return (
    <div className="stack">
      <div className="row flex-wrap">
        <small>
          {isManager ? "Collection tracking (IST)" : "Today’s bills you created"}
        </small>
        {isManager && (
          <a className="btn btn-secondary btn-sm" href={exportHref} download>
            <Download size={14} aria-hidden /> Export CSV
          </a>
        )}
      </div>

      {isManager && (
        <div className="row flex-wrap gap-2">
          <div className="chip-group" role="group" aria-label="Date range">
            {(
              [
                ["TODAY", "Today"],
                ["YESTERDAY", "Yesterday"],
                ["WEEK", "7 Days"],
                ["MONTH", "This Month"],
                ["CUSTOM", "Custom"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                className={`chip ${preset === k ? "chip-active" : ""}`}
                onClick={() => setPreset(k)}
              >
                {label}
              </button>
            ))}
          </div>
          {preset === "CUSTOM" && (
            <div className="row gap-2">
              <input
                type="date"
                aria-label="From date"
                className="date-input"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
              />
              <input
                type="date"
                aria-label="To date"
                className="date-input"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
              />
            </div>
          )}
        </div>
      )}

      {isManager && (
        <div className="chip-group" role="tablist" aria-label="Invoice views">
          {(
            [
              ["ALL", "All Invoices"],
              ["STAFF", "By Staff"],
              ["TIME", "By Time"],
              ["CREDIT_NOTES", "Credit Notes"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              className={`chip ${tab === key ? "chip-active" : ""}`}
              onClick={() => setTab(key)}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {notice && (
        <p className="alert alert-ok" role="status">
          {notice}
        </p>
      )}

      {(!isManager || tab === "ALL") && (
        <section>
          {isManager ? (
            <div className="summary-strip mb-4" aria-live="polite">
              <span>
                Bills <strong>{summary.billCount}</strong>
              </span>
              <span>
                Total Billed <strong>{formatInrString(summary.totalBilled)}</strong>
              </span>
              <span>
                Collected{" "}
                <strong className="text-ok">
                  {formatInrString(summary.totalCollected)}
                </strong>
              </span>
              <span>
                Still Due{" "}
                <strong
                  className={
                    (parsePaise(summary.totalDue) ?? 0n) > 0n ? "text-err" : ""
                  }
                >
                  {formatInrString(summary.totalDue)}
                </strong>
              </span>
            </div>
          ) : (
            <div className="home-grid-3 mb-4" aria-live="polite">
              <div className="balance-card">
                <small>My Total Billing Today</small>
                <strong>
                  {formatInrString(
                    staffHomeQuery.data?.myBilledTodayTotal ?? summary.totalBilled,
                  )}
                </strong>
              </div>
              <div className="balance-card">
                <small>Bills Made Today</small>
                <strong>
                  {staffHomeQuery.data?.myBillsTodayCount ?? summary.billCount}
                </strong>
              </div>
              {(parsePaise(staffHomeQuery.data?.myExpensesTodayTotal ?? "0.00") ?? 0n) > 0n && (
                <div className="balance-card">
                  <small>My Expenses Today</small>
                  <strong>
                    {formatInrString(staffHomeQuery.data!.myExpensesTodayTotal)}
                  </strong>
                </div>
              )}
            </div>
          )}

          <div className="inv-toolbar mb-3">
            <div className="search-bar">
              <Search size={15} aria-hidden />
              <input
                type="search"
                aria-label="Search invoices"
                placeholder={
                  isManager
                    ? "Bill #, customer, phone, staff…"
                    : "Bill #, customer, phone…"
                }
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
              />
            </div>
            <select
              aria-label="Payment status filter"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as "" | BillPaymentStatus)
              }
            >
              <option value="">All statuses</option>
              <option value="PAID">Paid</option>
              <option value="PARTIAL">Partial</option>
              <option value="DUE">Due</option>
            </select>
            <select
              aria-label="Payment method filter"
              value={methodFilter}
              onChange={(e) =>
                setMethodFilter(e.target.value as "" | PaymentMethod)
              }
            >
              <option value="">All methods</option>
              <option value="CASH">Cash</option>
              <option value="UPI">UPI</option>
              <option value="DEBIT_CARD">Debit Card</option>
              <option value="CREDIT_CARD">Credit Card</option>
              <option value="UDHAAR">Udhaar</option>
            </select>
            {isManager && (
              <select
                aria-label="Staff filter"
                value={staffFilter}
                onChange={(e) => setStaffFilter(e.target.value)}
              >
                <option value="">All staff</option>
                {membersQuery.data?.map((m) => (
                  <option key={m.user.id} value={m.user.id}>
                    {m.user.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          {billsQuery.isLoading ? (
            <p>Loading invoices…</p>
          ) : billsQuery.isError ? (
            <p className="alert alert-error">Could not load invoices.</p>
          ) : !billsQuery.data?.bills.length ? (
            <p className="empty-box">No invoices found for this filter.</p>
          ) : (
            <div className="overflow-auto" tabIndex={0}>
              <table aria-label="Invoices">
                <thead>
                  <tr>
                    <th>Bill # &amp; Time</th>
                    {isManager && <th>Billed By</th>}
                    <th>Billed To</th>
                    <th>Amount</th>
                    <th>Mode</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {billsQuery.data.bills.map((b) => (
                    <tr
                      key={b.id}
                      className="clickable-row"
                      onClick={() => setSelectedBillId(b.id)}
                    >
                      <td>
                        <strong>{b.billNumber}</strong>
                        <div className="meta-line">
                          {formatIstDateTime(b.createdAt)}
                        </div>
                      </td>
                      {isManager && (
                        <td>
                          {b.billedBy.name}
                          <div className="meta-line">
                            {ROLE_LABEL[b.billedBy.role]}
                          </div>
                        </td>
                      )}
                      <td>{b.customer?.name ?? "Walk-in"}</td>
                      <td>
                        <strong>{formatInrString(b.grandTotal)}</strong>
                        {b.paymentStatus === "PARTIAL" && (
                          <div className="meta-line">
                            Paid {formatInrString(b.amountPaid)} · Due{" "}
                            {formatInrString(b.amountDue)}
                          </div>
                        )}
                      </td>
                      <td>
                        {b.paymentMethods.map((m) => METHOD_SHORT[m]).join(" + ")}
                      </td>
                      <td>
                        <div className="row" style={{ gap: 6, justifyContent: "flex-start", flexWrap: "wrap" }}>
                          {BILL_STATUS_BADGE[b.status] ? (
                            <span className={BILL_STATUS_BADGE[b.status]!.cls}>
                              {BILL_STATUS_BADGE[b.status]!.label}
                            </span>
                          ) : (
                            <span className={STATUS_BADGE[b.paymentStatus].cls}>
                              {STATUS_BADGE[b.paymentStatus].label}
                            </span>
                          )}
                          {b.pendingRequest && (
                            <span className="pill-warn">Cancel requested</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {isManager && tab === "STAFF" && (
        <section aria-labelledby="by-staff-heading">
          <h3 id="by-staff-heading" className="pos-title mb-3">
            By Staff
          </h3>
          {byStaffQuery.isLoading ? (
            <p>Loading staff breakdown…</p>
          ) : byStaffQuery.isError ? (
            <p className="alert alert-error">Could not load staff summary.</p>
          ) : !byStaffQuery.data?.rows.length ? (
            <p className="empty-box">No bills in this date range.</p>
          ) : (
            <div className="overflow-auto" tabIndex={0}>
              <table aria-label="Invoices by staff">
                <thead>
                  <tr>
                    <th>Staff</th>
                    <th>Bills</th>
                    <th>Total Billed</th>
                    <th>Collected</th>
                    <th>Still Due</th>
                  </tr>
                </thead>
                <tbody>
                  {byStaffQuery.data.rows.map((r) => {
                    const cardTotal =
                      (parsePaise(r.debitCardTotal) ?? 0n) +
                      (parsePaise(r.creditCardTotal) ?? 0n);
                    return (
                      <tr
                        key={r.staffId}
                        className="clickable-row"
                        onClick={() => {
                          setStaffFilter(r.staffId);
                          setTab("ALL");
                        }}
                      >
                        <td>
                          <strong>{r.name}</strong>{" "}
                          <small>({ROLE_LABEL[r.role]})</small>
                          <div className="meta-line">
                            Cash {formatInrString(r.cashTotal)} · UPI{" "}
                            {formatInrString(r.upiTotal)} · Card{" "}
                            {formatPaise(cardTotal)} · Udhaar{" "}
                            {formatInrString(r.udhaarIssued)}
                          </div>
                        </td>
                        <td>{r.billCount}</td>
                        <td>
                          <strong>{formatInrString(r.totalBilled)}</strong>
                        </td>
                        <td className="text-ok">
                          {formatInrString(r.totalCollected)}
                        </td>
                        <td
                          className={
                            (parsePaise(r.totalDue) ?? 0n) > 0n
                              ? "text-err"
                              : ""
                          }
                        >
                          {formatInrString(r.totalDue)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {isManager && tab === "TIME" && (
        <section aria-labelledby="by-time-heading">
          <div className="row flex-wrap mb-3">
            <h3 id="by-time-heading" className="pos-title">
              By Time
            </h3>
            <div className="chip-group" role="group" aria-label="Time grouping">
              {(
                [
                  ["day", "By Day"],
                  ["week", "By Week"],
                  ["month", "By Month"],
                  ["slot", "Time of Day"],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  className={`chip ${groupBy === k ? "chip-active" : ""}`}
                  onClick={() => setGroupBy(k)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {byTimeQuery.isLoading ? (
            <p>Loading time breakdown…</p>
          ) : byTimeQuery.isError ? (
            <p className="alert alert-error">Could not load time summary.</p>
          ) : !byTimeQuery.data?.rows.length ? (
            <p className="empty-box">No bills in this date range.</p>
          ) : (
            <div className="overflow-auto" tabIndex={0}>
              <table aria-label="Invoices by time">
                <thead>
                  <tr>
                    <th>Period / Slot</th>
                    <th>Bills</th>
                    <th>Total Billed</th>
                    <th>Collected</th>
                    <th>Still Due</th>
                  </tr>
                </thead>
                <tbody>
                  {byTimeQuery.data.rows.map((r) => {
                    const billed = parsePaise(r.totalBilled) ?? 0n;
                    const widthPct = Math.round(
                      Number((billed * 100n) / maxBucketPaise),
                    );
                    const drillable = groupBy === "day";
                    return (
                      <tr
                        key={r.bucketKey}
                        className={drillable ? "clickable-row" : ""}
                        onClick={
                          drillable
                            ? () => {
                                setPreset("CUSTOM");
                                setCustomFrom(r.bucketKey);
                                setCustomTo(r.bucketKey);
                                setTab("ALL");
                              }
                            : undefined
                        }
                      >
                        <td>
                          <strong>{r.label}</strong>
                          <div className="mini-bar">
                            <div
                              className="mini-bar-fill"
                              style={{ width: `${widthPct}%` }}
                            />
                          </div>
                        </td>
                        <td>{r.billCount}</td>
                        <td>
                          <strong>{formatInrString(r.totalBilled)}</strong>
                        </td>
                        <td className="text-ok">
                          {formatInrString(r.totalCollected)}
                        </td>
                        <td
                          className={
                            (parsePaise(r.totalDue) ?? 0n) > 0n
                              ? "text-err"
                              : ""
                          }
                        >
                          {formatInrString(r.totalDue)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {!isManager && (
        <section className="collapse-card" aria-labelledby="staff-expenses-heading">
          <div className="collapse-bar">
            <h3 id="staff-expenses-heading" className="pos-title">
              My Expenses Today
            </h3>
            {!staffExpenseOpen && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setStaffExpenseOpen(true)}
              >
                <Plus size={14} aria-hidden /> Add Small Expense
              </button>
            )}
          </div>
          {staffToast && (
            <div className="toast-banner mt-3" role="status">
              <span>{staffToast}</span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setStaffToast("")}
              >
                Dismiss
              </button>
            </div>
          )}
          {staffExpenseOpen && (
            <div className="mt-3">
              <QuickExpenseForm
                businessId={businessId}
                role="EMPLOYEE"
                heading="Add Small Expense"
                submitLabel="Save Expense"
                onSaved={(amt) => {
                  setStaffExpenseOpen(false);
                  setStaffToast(`₹${amt.replace(/\.00$/, "")} expense saved.`);
                }}
                onCancel={() => setStaffExpenseOpen(false)}
              />
            </div>
          )}
          <div className="mt-3">
            <button
              type="button"
              className="summary-toggle-btn"
              aria-expanded={staffExpensesListOpen}
              onClick={() => setStaffExpensesListOpen(!staffExpensesListOpen)}
            >
              {staffExpensesListOpen
                ? "Hide my logged expenses today"
                : "Show my logged expenses today"}
            </button>
            {staffExpensesListOpen && (
              <div className="mt-3">
                <RecentExpensesList
                  businessId={businessId}
                  role="EMPLOYEE"
                  title=""
                />
              </div>
            )}
          </div>
        </section>
      )}

      {isManager && tab === "CREDIT_NOTES" && (
        <section aria-labelledby="credit-notes-heading">
          <h3 id="credit-notes-heading" className="pos-title mb-3">
            Credit Notes
          </h3>
          {creditNotesQuery.isLoading ? (
            <p>Loading credit notes…</p>
          ) : creditNotesQuery.isError ? (
            <p className="alert alert-error">Could not load credit notes.</p>
          ) : !creditNotesQuery.data?.length ? (
            <p className="empty-box">No credit notes issued yet.</p>
          ) : (
            <div className="timeline">
              {creditNotesQuery.data.map((cn) => (
                <div key={cn.id} className="timeline-row">
                  <div>
                    <strong>{cn.creditNoteNumber}</strong>{" "}
                    <span className={cn.type === "VOID" ? "pill-loss" : "pill-warn"}>
                      {cn.type === "VOID" ? "Void" : "Return"}
                    </span>
                    <div className="meta-line">
                      Ref: {cn.originalInvoiceNumber} ·{" "}
                      {RETURN_REASON_LABEL[cn.reason]}
                      {cn.customer ? ` · ${cn.customer.name}` : ""}
                    </div>
                  </div>
                  <div className="row" style={{ gap: 8 }}>
                    <strong className="text-err">
                      -{formatInrCompact(cn.grandTotal)}
                    </strong>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setPrintCreditNote(cn)}
                    >
                      <Printer size={13} aria-hidden /> Print
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {selectedBillId && (
        <InvoiceDetailDrawer
          businessId={businessId}
          billId={selectedBillId}
          isManager={isManager}
          onClose={() => setSelectedBillId(null)}
          onPrint={(bill) => setReceiptBill(bill)}
          onCollected={refreshAll}
          onOpenVoid={(bill) => setVoidTarget(bill)}
          onOpenReturn={(bill) => setReturnTarget(bill)}
          onOpenAskCancel={(bill) => setAskCancelTarget(bill)}
        />
      )}

      {voidTarget && (
        <VoidBillModal
          businessId={businessId}
          bill={voidTarget}
          onClose={() => setVoidTarget(null)}
          onDone={async (cn) => {
            setVoidTarget(null);
            setSelectedBillId(null);
            setPrintCreditNote(cn);
            await Promise.all([
              refreshAll(`Voided ${cn.originalInvoiceNumber}. Credit Note ${cn.creditNoteNumber} issued.`),
              queryClient.invalidateQueries({ queryKey: ["credit-notes", businessId] }),
              queryClient.invalidateQueries({ queryKey: ["dashboard-home", businessId] }),
              queryClient.invalidateQueries({ queryKey: ["dashboard-ops", businessId] }),
              queryClient.invalidateQueries({ queryKey: ["products", businessId] }),
            ]);
          }}
        />
      )}

      {returnTarget && (
        <ReturnBillModal
          businessId={businessId}
          bill={returnTarget}
          onClose={() => setReturnTarget(null)}
          onDone={async (cn, exchangeCustomerId) => {
            setReturnTarget(null);
            setSelectedBillId(null);
            await Promise.all([
              refreshAll(`Return saved. Credit Note ${cn.creditNoteNumber} issued.`),
              queryClient.invalidateQueries({ queryKey: ["credit-notes", businessId] }),
              queryClient.invalidateQueries({ queryKey: ["dashboard-home", businessId] }),
              queryClient.invalidateQueries({ queryKey: ["dashboard-ops", businessId] }),
              queryClient.invalidateQueries({ queryKey: ["products", businessId] }),
              queryClient.invalidateQueries({ queryKey: ["customers", businessId] }),
            ]);
            if (exchangeCustomerId) {
              navigate(`/sales?exchangeCustomerId=${exchangeCustomerId}`);
            } else {
              setPrintCreditNote(cn);
            }
          }}
        />
      )}

      {askCancelTarget && (
        <AskToCancelModal
          businessId={businessId}
          billId={askCancelTarget.id}
          billNumber={askCancelTarget.billNumber}
          onClose={() => setAskCancelTarget(null)}
          onSent={async () => {
            setAskCancelTarget(null);
            await refreshAll("Cancel request sent to Manager/Owner.");
          }}
        />
      )}

      {printCreditNote && (
        <CreditNotePrintModal
          note={printCreditNote}
          onClose={() => setPrintCreditNote(null)}
        />
      )}

      {receiptBill && (
        <ReceiptModal
          bill={receiptBill}
          onClose={() => setReceiptBill(null)}
        />
      )}
    </div>
  );
}
