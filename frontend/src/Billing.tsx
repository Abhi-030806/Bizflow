import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Barcode,
  CheckCircle2,
  Clock,
  Pause,
  Plus,
  Receipt,
  Search,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import {
  createBill,
  createCustomer,
  errorMessage,
  getBill,
  getShopSettings,
  listBills,
  listProducts,
  searchCustomers,
  type BillDetail,
  type CustomerSummary,
  type PaymentMethod,
  type ShopSettings,
  type StoreProduct,
} from "./api";
import ReceiptPrintView from "./ReceiptPrintView";
import UpiQrCard from "./UpiQrCard";
import {
  MAX_HELD_BILLS,
  defaultHeldLabel,
  isHeldOlderThan24h,
  loadHeldBills,
  saveHeldBills,
  type HeldBill,
} from "./heldBills";
import {
  computeBillTotals,
  formatGstRate,
  formatInrString,
  formatPaise,
  formatPaiseCompact,
  formatProductName,
  formatQty,
  gstBadgeInfo,
  isZeroGst,
  paiseToDecimalString,
  parsePaise,
  parseQtyMillis,
  pluralize,
} from "./gst";
import type { Role } from "./api";

const METHOD_LABEL: Record<PaymentMethod, string> = {
  CASH: "Cash",
  UPI: "UPI",
  DEBIT_CARD: "Debit Card",
  CREDIT_CARD: "Credit Card",
  UDHAAR: "Udhaar",
  STORE_CREDIT: "Store Credit",
};

const ALL_METHODS: PaymentMethod[] = [
  "CASH",
  "UPI",
  "DEBIT_CARD",
  "CREDIT_CARD",
  "UDHAAR",
];

interface CartLine {
  product: StoreProduct;
  qty: string;
}

interface PaymentDraftRow {
  key: string;
  method: PaymentMethod;
  amount: string;
  reference: string;
}

function makeRequestId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "req-" + Date.now() + "-" + Math.random().toString(36).slice(2, 12);
}

function formatPaymentSummary(
  payments: Array<{ method: PaymentMethod; amount: string }>,
) {
  const unique = Array.from(new Set(payments.map((p) => METHOD_LABEL[p.method])));
  return unique.join(" + ") || "—";
}

function CustomerPicker({
  businessId,
  selected,
  onSelect,
}: {
  businessId: string;
  selected: CustomerSummary | null;
  onSelect: (c: CustomerSummary | null) => void;
}) {
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [err, setErr] = useState("");

  const customersQuery = useQuery({
    queryKey: ["customers", businessId, query.trim()],
    queryFn: () => searchCustomers(businessId, query),
    enabled: !selected && !adding,
  });

  const createMutation = useMutation({
    mutationFn: () =>
      createCustomer(businessId, {
        name: name.trim(),
        phone: phone.trim() || null,
      }),
    onSuccess: async (created) => {
      setErr("");
      setName("");
      setPhone("");
      setAdding(false);
      onSelect(created);
      await queryClient.invalidateQueries({ queryKey: ["customers", businessId] });
    },
    onError: (error) => setErr(errorMessage(error)),
  });

  if (selected) {
    return (
      <div className="selected-banner">
        <div>
          <strong>{selected.name}</strong>
          <div className="meta-line">
            {selected.phone ? `${selected.phone} · ` : ""}
            Due {formatInrString(selected.currentBalance)}
          </div>
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => onSelect(null)}
        >
          Change
        </button>
      </div>
    );
  }

  if (adding) {
    return (
      <div className="sub-card">
        <div className="row mb-2">
          <strong className="text-xs">New customer</strong>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              setAdding(false);
              setErr("");
            }}
          >
            Cancel
          </button>
        </div>
        <div className="inv-form">
          <label className="field">
            <span>Name</span>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ramesh Verma"
            />
          </label>
          <label className="field">
            <span>Phone (optional)</span>
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="9876543210"
            />
          </label>
          {err && (
            <p className="alert alert-error field-full" role="alert">
              {err}
            </p>
          )}
          <div className="field-full">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!name.trim() || createMutation.isPending}
              onClick={() => createMutation.mutate()}
            >
              {createMutation.isPending ? "Saving…" : "Save & select"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="sub-card">
      <div className="row gap-2 mb-2">
        <div className="search-bar">
          <Search size={14} aria-hidden />
          <input
            type="search"
            aria-label="Search customer"
            placeholder="Search name or phone…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => setAdding(true)}
        >
          <UserPlus size={14} aria-hidden /> Quick Add
        </button>
      </div>
      {customersQuery.isLoading ? (
        <small>Loading customers…</small>
      ) : !customersQuery.data?.customers.length ? (
        <small>No matching customers yet.</small>
      ) : (
        <div className="customer-list">
          {customersQuery.data.customers.slice(0, 6).map((c) => (
            <button
              key={c.id}
              type="button"
              className="customer-option"
              onClick={() => onSelect(c)}
            >
              <span>
                <strong>{c.name}</strong>
                {c.phone ? ` · ${c.phone}` : ""}
              </span>
              <small>Due {formatInrString(c.currentBalance)}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function ReceiptModal({
  bill,
  onClose,
  onNewBill,
}: {
  bill: BillDetail;
  onClose: () => void;
  onNewBill?: () => void;
}) {
  return (
    <ReceiptPrintView
      doc={{ kind: "BILL", data: bill }}
      closeLabel={onNewBill ? "New Bill" : "Close"}
      onClose={onClose}
      onAfterClose={onNewBill}
    />
  );
}

function PaymentModal({
  businessId,
  businessName,
  role,
  shopSettings,
  grandTotalPaise,
  customer,
  onSelectCustomer,
  onSubmit,
  busy,
  error,
  onClose,
}: {
  businessId: string;
  businessName: string;
  role?: Role;
  shopSettings?: ShopSettings;
  grandTotalPaise: bigint;
  customer: CustomerSummary | null;
  onSelectCustomer: (c: CustomerSummary | null) => void;
  onSubmit: (payload: {
    payments: Array<{
      method: PaymentMethod;
      amount: string;
      reference: string | null;
    }>;
    cashTendered: string | null;
  }) => void;
  busy: boolean;
  error: string;
  onClose: () => void;
}) {
  const [rows, setRows] = useState<PaymentDraftRow[]>([
    {
      key: makeRequestId(),
      method: "CASH",
      amount: paiseToDecimalString(grandTotalPaise),
      reference: "",
    },
  ]);
  const [cashReceived, setCashReceived] = useState("");
  const [localError, setLocalError] = useState("");

  const allocatedPaise = useMemo(
    () =>
      rows.reduce((acc, r) => {
        const p = parsePaise(r.amount);
        return p !== null ? acc + p : acc;
      }, 0n),
    [rows],
  );
  const remainingPaise = grandTotalPaise - allocatedPaise;
  const cashTotalPaise = useMemo(
    () =>
      rows
        .filter((r) => r.method === "CASH")
        .reduce((acc, r) => {
          const p = parsePaise(r.amount);
          return p !== null ? acc + p : acc;
        }, 0n),
    [rows],
  );
  const upiTotalPaise = useMemo(
    () =>
      rows
        .filter((r) => r.method === "UPI")
        .reduce((acc, r) => {
          const p = parsePaise(r.amount);
          return p !== null && p > 0n ? acc + p : acc;
        }, 0n),
    [rows],
  );
  const hasUdhaar = rows.some((r) => {
    if (r.method !== "UDHAAR") return false;
    const p = parsePaise(r.amount);
    return p !== null && p > 0n;
  });
  const cashReceivedPaise = cashReceived.trim()
    ? parsePaise(cashReceived)
    : null;
  const changePaise =
    cashReceivedPaise !== null && cashTotalPaise > 0n
      ? cashReceivedPaise - cashTotalPaise
      : null;

  const progressPct =
    grandTotalPaise > 0n
      ? Math.min(100, Number((allocatedPaise * 100n) / grandTotalPaise))
      : 100;

  function setFullMethod(method: PaymentMethod) {
    setRows([
      {
        key: makeRequestId(),
        method,
        amount: paiseToDecimalString(grandTotalPaise),
        reference: "",
      },
    ]);
    setLocalError("");
  }

  function addSplitRow() {
    const used = new Set(rows.map((r) => r.method));
    const nextMethod = ALL_METHODS.find((m) => !used.has(m)) ?? "UPI";
    setRows([
      ...rows,
      {
        key: makeRequestId(),
        method: nextMethod,
        amount: remainingPaise > 0n ? paiseToDecimalString(remainingPaise) : "",
        reference: "",
      },
    ]);
  }

  function handleConfirm(e: FormEvent) {
    e.preventDefault();
    setLocalError("");
    if (grandTotalPaise > 0n && remainingPaise !== 0n) {
      return setLocalError("Payment total must match the bill total.");
    }
    if (hasUdhaar && !customer) {
      return setLocalError("Select a customer for the Udhaar amount.");
    }
    if (
      cashTotalPaise > 0n &&
      cashReceivedPaise !== null &&
      cashReceivedPaise < cashTotalPaise
    ) {
      return setLocalError("Cash received cannot be less than the Cash amount.");
    }
    const cleanPayments =
      grandTotalPaise === 0n
        ? []
        : rows.map((r) => ({
            method: r.method,
            amount: paiseToDecimalString(parsePaise(r.amount) ?? 0n),
            reference: r.reference.trim() || null,
          }));
    if (cleanPayments.some((p) => (parsePaise(p.amount) ?? 0n) <= 0n)) {
      return setLocalError("Every payment row must be greater than ₹0.00.");
    }
    onSubmit({
      payments: cleanPayments,
      cashTendered:
        cashTotalPaise > 0n && cashReceivedPaise !== null
          ? paiseToDecimalString(cashReceivedPaise)
          : null,
    });
  }

  const storeCreditPaise = customer?.storeCreditBalance
    ? (parsePaise(customer.storeCreditBalance) ?? 0n)
    : 0n;
  const quickMethods: PaymentMethod[] =
    storeCreditPaise > 0n ? [...ALL_METHODS, "STORE_CREDIT"] : ALL_METHODS;
  const canSubmit =
    !busy &&
    (grandTotalPaise === 0n || remainingPaise === 0n) &&
    (!hasUdhaar || Boolean(customer)) &&
    (cashReceivedPaise === null ||
      cashTotalPaise === 0n ||
      cashReceivedPaise >= cashTotalPaise);

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <section
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="payment-heading"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="row mb-3">
          <div>
            <h2 id="payment-heading">Payment</h2>
            <small>
              Total Payable: <strong>{formatPaise(grandTotalPaise)}</strong>
            </small>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleConfirm} className="auth-form">
          <div className="chip-group" role="group" aria-label="Quick full pay">
            {quickMethods.map((method) => (
              <button
                key={method}
                type="button"
                className={`chip ${rows.length === 1 && rows[0].method === method ? "chip-active" : ""}`}
                onClick={() => {
                  if (method === "STORE_CREDIT" && storeCreditPaise < grandTotalPaise) {
                    const rem = grandTotalPaise - storeCreditPaise;
                    setRows([
                      {
                        key: makeRequestId(),
                        method: "STORE_CREDIT",
                        amount: paiseToDecimalString(storeCreditPaise),
                        reference: "",
                      },
                      {
                        key: makeRequestId(),
                        method: "CASH",
                        amount: paiseToDecimalString(rem),
                        reference: "",
                      },
                    ]);
                  } else {
                    setFullMethod(method);
                  }
                }}
              >
                {method === "STORE_CREDIT"
                  ? `Use Store Credit (${formatPaiseCompact(storeCreditPaise)})`
                  : METHOD_LABEL[method]}
              </button>
            ))}
          </div>

          <div className="payment-rows">
            {rows.map((row) => {
              const otherPaise = rows
                .filter((r) => r.key !== row.key)
                .reduce((acc, r) => acc + (parsePaise(r.amount) ?? 0n), 0n);
              const fillPaise = grandTotalPaise - otherPaise;
              const showRef =
                row.method === "UPI" ||
                row.method === "DEBIT_CARD" ||
                row.method === "CREDIT_CARD";
              return (
                <div key={row.key} className="payment-row" style={rows.length === 1 ? { gridTemplateColumns: "minmax(90px, 1fr) auto" } : undefined}>
                  {rows.length > 1 && (
                    <select
                      aria-label="Payment method"
                      value={row.method}
                      onChange={(e) =>
                        setRows(
                          rows.map((r) =>
                            r.key === row.key
                              ? { ...r, method: e.target.value as PaymentMethod }
                              : r,
                          ),
                        )
                      }
                    >
                      {quickMethods.map((m) => (
                        <option key={m} value={m}>
                          {METHOD_LABEL[m]}
                        </option>
                      ))}
                    </select>
                  )}
                  <input
                    type="text"
                    inputMode="decimal"
                    aria-label={`${METHOD_LABEL[row.method]} amount`}
                    value={row.amount}
                    onChange={(e) =>
                      setRows(
                        rows.map((r) =>
                          r.key === row.key ? { ...r, amount: e.target.value } : r,
                        ),
                      )
                    }
                    placeholder="0.00"
                  />
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() =>
                      setRows(
                        rows.map((r) =>
                          r.key === row.key
                            ? {
                                ...r,
                                amount:
                                  fillPaise > 0n
                                    ? paiseToDecimalString(fillPaise)
                                    : "0.00",
                              }
                            : r,
                        ),
                      )
                    }
                  >
                    Fill remaining
                  </button>
                  {rows.length > 1 && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      aria-label="Remove payment row"
                      onClick={() =>
                        setRows(rows.filter((r) => r.key !== row.key))
                      }
                    >
                      <X size={14} />
                    </button>
                  )}
                  {showRef && (
                    <input
                      className="payment-ref"
                      type="text"
                      placeholder="Ref / UTR / Last 4 (optional)"
                      value={row.reference}
                      onChange={(e) =>
                        setRows(
                          rows.map((r) =>
                            r.key === row.key
                              ? { ...r, reference: e.target.value }
                              : r,
                          ),
                        )
                      }
                    />
                  )}
                </div>
              );
            })}
          </div>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={addSplitRow}
          >
            <Plus size={14} aria-hidden /> Split payment
          </button>

          <div className="alloc-box">
            <div className="alloc-bar">
              <div
                className={`alloc-fill ${remainingPaise === 0n ? "alloc-ok" : remainingPaise < 0n ? "alloc-over" : ""}`}
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <div className="row meta-line">
              <span>Allocated {formatPaise(allocatedPaise)}</span>
              <span
                className={
                  remainingPaise === 0n
                    ? "text-ok"
                    : "text-err"
                }
              >
                {remainingPaise === 0n ? (
                  <span className="inline-flex items-center gap-1">
                    <CheckCircle2 size={13} aria-hidden /> ₹0 left
                  </span>
                ) : remainingPaise > 0n ? (
                  `Remaining ${formatPaise(remainingPaise)}`
                ) : (
                  `Over by ${formatPaise(-remainingPaise)}`
                )}
              </span>
            </div>
          </div>

          {upiTotalPaise > 0n && (
            <UpiQrCard
              upiId={shopSettings?.upiId}
              payeeName={
                shopSettings?.upiPayeeName || shopSettings?.name || businessName
              }
              amountPaise={upiTotalPaise}
              note={`${businessName} Bill`}
              role={role}
              compact
            />
          )}

          {cashTotalPaise > 0n && (
            <div className="sub-card">
              <label className="field">
                <span>Cash received from customer (optional)</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={cashReceived}
                  onChange={(e) => setCashReceived(e.target.value)}
                  placeholder={paiseToDecimalString(cashTotalPaise)}
                />
              </label>
              {changePaise !== null && (
                <p className={`mt-2 text-xs ${changePaise >= 0n ? "text-ok" : "text-err"}`}>
                  {changePaise >= 0n
                    ? `Change to return: ${formatPaise(changePaise)}`
                    : `Short by ${formatPaise(-changePaise)}`}
                </p>
              )}
            </div>
          )}

          {hasUdhaar && (
            <div className="field">
              <span>Customer required for Udhaar</span>
              <CustomerPicker
                businessId={businessId}
                selected={customer}
                onSelect={onSelectCustomer}
              />
            </div>
          )}

          {(localError || error) && (
            <p className="alert alert-error" role="alert">
              {localError || error}
            </p>
          )}

          <div className="modal-actions">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={!canSubmit}
            >
              {busy ? "Completing…" : "Complete Bill"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

export default function Billing({
  businessId,
  businessName,
  role,
  userId = "",
}: {
  businessId: string;
  businessName: string;
  role?: Role;
  userId?: string;
}) {
  const isEmployee = role === "EMPLOYEE";
  const [searchParams] = useSearchParams();
  const exchangeCustomerId = searchParams.get("exchangeCustomerId");
  const queryClient = useQueryClient();
  const searchRef = useRef<HTMLInputElement>(null);
  const cartSectionRef = useRef<HTMLElement>(null);
  const [view, setView] = useState<"COUNTER" | "RECENT">("COUNTER");
  const [searchText, setSearchText] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [billSearch, setBillSearch] = useState("");

  const [cart, setCart] = useState<CartLine[]>([]);
  const [discount, setDiscount] = useState("");
  const [note, setNote] = useState("");
  const [customer, setCustomer] = useState<CustomerSummary | null>(null);
  const [showExtras, setShowExtras] = useState(false);

  const [clientRequestId, setClientRequestId] = useState(makeRequestId);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [billError, setBillError] = useState("");
  const [receipt, setReceipt] = useState<BillDetail | null>(null);
  const [notice, setNotice] = useState("");

  const [heldBills, setHeldBills] = useState<HeldBill[]>(() =>
    loadHeldBills(businessId, userId),
  );
  const [heldDrawerOpen, setHeldDrawerOpen] = useState(false);
  const [holdPromptOpen, setHoldPromptOpen] = useState(false);
  const [holdLabel, setHoldLabel] = useState("");
  const [replaceTarget, setReplaceTarget] = useState<HeldBill | null>(null);

  useEffect(() => {
    setHeldBills(loadHeldBills(businessId, userId));
  }, [businessId, userId]);

  const settingsQuery = useQuery({
    queryKey: ["shop-settings", businessId],
    queryFn: () => getShopSettings(businessId),
    staleTime: 60_000,
  });

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(searchText.trim()), 180);
    return () => clearTimeout(t);
  }, [searchText]);

  useEffect(() => {
    if (!exchangeCustomerId || customer) return;
    let active = true;
    searchCustomers(businessId, "")
      .then((res) => {
        if (!active) return;
        const found = res.customers.find((c) => c.id === exchangeCustomerId);
        if (found) {
          setCustomer(found);
          setShowExtras(true);
          setNotice(
            found.storeCreditBalance && Number(found.storeCreditBalance) > 0
              ? `Exchange ready for ${found.name} (Store Credit: ${formatInrString(found.storeCreditBalance)}).`
              : `Exchange ready for ${found.name}.`,
          );
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [businessId, customer, exchangeCustomerId]);

  const productsQuery = useQuery({
    queryKey: ["billing-products", businessId, debouncedQ],
    queryFn: () => listProducts(businessId, { q: debouncedQ || undefined }),
    enabled: view === "COUNTER",
  });

  const billsQuery = useQuery({
    queryKey: ["bills", businessId, billSearch.trim()],
    queryFn: () => listBills(businessId, { q: billSearch.trim(), limit: 30 }),
    enabled: view === "RECENT",
  });

  const totals = useMemo(
    () =>
      computeBillTotals(
        cart.map((line) => ({
          unitPrice: line.product.sellingPrice,
          qty: line.qty,
          gstRatePct: line.product.gstRatePct,
          priceIsTaxInclusive: line.product.priceIsTaxInclusive,
        })),
        discount,
      ),
    [cart, discount],
  );

  const stockIssues = useMemo(() => {
    const map = new Map<string, string>();
    for (const line of cart) {
      const want = parseQtyMillis(line.qty);
      const avail = parseQtyMillis(line.product.currentQty) ?? 0n;
      if (want === null || want <= 0n) {
        map.set(line.product.id, "Enter a valid quantity");
      } else if (want > avail) {
        map.set(
          line.product.id,
          `Only ${formatQty(line.product.currentQty, line.product.baseUnit)} left`,
        );
      }
    }
    return map;
  }, [cart]);

  function addProductToCart(product: StoreProduct) {
    const avail = parseQtyMillis(product.currentQty) ?? 0n;
    if (avail <= 0n) return;
    setNotice("");
    setCart((prev) => {
      const existing = prev.find((l) => l.product.id === product.id);
      if (!existing) {
        const defaultQty = product.baseUnit === "pcs" ? "1" : "1";
        return [...prev, { product, qty: defaultQty }];
      }
      const current = parseQtyMillis(existing.qty) ?? 0n;
      const step = product.baseUnit === "pcs" ? 1000n : 500n;
      const next = current + step;
      if (next > avail) return prev;
      const whole = next / 1000n;
      const frac = String(next % 1000n).padStart(3, "0").replace(/0+$/, "");
      const formatted = frac ? `${whole}.${frac}` : String(whole);
      return prev.map((l) =>
        l.product.id === product.id ? { ...l, qty: formatted } : l,
      );
    });
  }

  function updateQty(productId: string, nextQty: string) {
    setCart((prev) =>
      prev.map((l) => (l.product.id === productId ? { ...l, qty: nextQty } : l)),
    );
  }

  function stepQty(line: CartLine, deltaMillis: bigint) {
    const current = parseQtyMillis(line.qty) ?? 0n;
    const avail = parseQtyMillis(line.product.currentQty) ?? 0n;
    const next = current + deltaMillis;
    if (next <= 0n) return;
    const clamped = next > avail ? avail : next;
    const whole = clamped / 1000n;
    const frac = String(clamped % 1000n).padStart(3, "0").replace(/0+$/, "");
    updateQty(line.product.id, frac ? `${whole}.${frac}` : String(whole));
  }

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    const raw = searchText.trim();
    if (!raw || !productsQuery.data) return;
    const exact = productsQuery.data.find(
      (p) => p.barcode && p.barcode === raw,
    );
    if (exact) {
      addProductToCart(exact);
      setSearchText("");
    }
  }

  const createBillMutation = useMutation({
    mutationFn: (payload: {
      payments: Array<{
        method: PaymentMethod;
        amount: string;
        reference: string | null;
      }>;
      cashTendered: string | null;
    }) =>
      createBill(businessId, {
        clientRequestId,
        items: cart.map((line) => ({
          storeProductId: line.product.id,
          qty: line.qty.trim(),
        })),
        discountAmount: discount.trim() || "0",
        customerId: customer?.id ?? null,
        payments: payload.payments,
        cashTendered: payload.cashTendered,
        note: note.trim() || null,
      }),
    onSuccess: async (completed) => {
      setBillError("");
      setPaymentOpen(false);
      setReceipt(completed);
      await queryClient.invalidateQueries({ queryKey: ["billing-products", businessId] });
      await queryClient.invalidateQueries({ queryKey: ["products", businessId] });
      await queryClient.invalidateQueries({ queryKey: ["bills", businessId] });
      await queryClient.invalidateQueries({ queryKey: ["customers", businessId] });
    },
    onError: (err) => setBillError(errorMessage(err)),
  });

  function resetDraft() {
    setCart([]);
    setDiscount("");
    setNote("");
    setCustomer(null);
    setShowExtras(false);
    setBillError("");
    setReceipt(null);
    setClientRequestId(makeRequestId());
    setTimeout(() => searchRef.current?.focus(), 50);
  }

  function persistHeld(next: HeldBill[]) {
    setHeldBills(next);
    saveHeldBills(businessId, userId, next);
  }

  function saveCurrentBillToHeld(customLabel?: string) {
    if (!cart.length) return false;
    if (heldBills.length >= MAX_HELD_BILLS) {
      setNotice(`Maximum ${MAX_HELD_BILLS} held bills reached. Resume or discard one first.`);
      setHoldPromptOpen(false);
      return false;
    }
    const label =
      customLabel?.trim() || defaultHeldLabel(heldBills.length, customer?.name);
    const entry: HeldBill = {
      id: makeRequestId(),
      label,
      items: cart.map((line) => ({
        storeProductId: line.product.id,
        qty: line.qty,
        unit: line.product.baseUnit,
        barcode: line.product.barcode,
        brandSnapshot: line.product.brand,
        nameSnapshot: line.product.name,
        packLabelSnapshot: line.product.packLabel,
        priceSnapshot: line.product.sellingPrice,
        gstRatePctSnapshot: line.product.gstRatePct,
        priceIsTaxInclusiveSnapshot: line.product.priceIsTaxInclusive,
      })),
      customer: customer
        ? {
            id: customer.id,
            name: customer.name,
            phone: customer.phone,
            currentBalance: customer.currentBalance,
            storeCreditBalance: customer.storeCreditBalance,
          }
        : null,
      discount,
      note,
      createdAt: new Date().toISOString(),
    };
    persistHeld([entry, ...heldBills]);
    setHoldPromptOpen(false);
    setHoldLabel("");
    resetDraft();
    setNotice(`Parked "${label}". Tap Held (${heldBills.length + 1}) anytime to resume.`);
    return true;
  }

  async function applyHeldBill(target: HeldBill, alsoHoldCurrent: boolean) {
    let baseList = heldBills.filter((h) => h.id !== target.id);
    if (alsoHoldCurrent && cart.length > 0) {
      const currentEntry: HeldBill = {
        id: makeRequestId(),
        label: defaultHeldLabel(baseList.length, customer?.name),
        items: cart.map((line) => ({
          storeProductId: line.product.id,
          qty: line.qty,
          unit: line.product.baseUnit,
          barcode: line.product.barcode,
          brandSnapshot: line.product.brand,
          nameSnapshot: line.product.name,
          packLabelSnapshot: line.product.packLabel,
          priceSnapshot: line.product.sellingPrice,
          gstRatePctSnapshot: line.product.gstRatePct,
          priceIsTaxInclusiveSnapshot: line.product.priceIsTaxInclusive,
        })),
        customer: customer
          ? {
              id: customer.id,
              name: customer.name,
              phone: customer.phone,
              currentBalance: customer.currentBalance,
              storeCreditBalance: customer.storeCreditBalance,
            }
          : null,
        discount,
        note,
        createdAt: new Date().toISOString(),
      };
      baseList = [currentEntry, ...baseList].slice(0, MAX_HELD_BILLS);
    }

    let liveProducts: StoreProduct[] = productsQuery.data ?? [];
    try {
      liveProducts = await listProducts(businessId, { includeInactive: true });
    } catch {
      // Keep cached query results if refresh fails.
    }
    const byId = new Map(liveProducts.map((p) => [p.id, p]));
    const nextCart: CartLine[] = [];
    const alerts: string[] = [];

    for (const item of target.items) {
      const live = byId.get(item.storeProductId);
      const displayName = formatProductName(item.brandSnapshot, item.nameSnapshot);
      if (!live || !live.isActive) {
        alerts.push(`${displayName} is no longer available (removed).`);
        continue;
      }
      const availMillis = parseQtyMillis(live.currentQty) ?? 0n;
      if (availMillis <= 0n) {
        alerts.push(`${displayName} is out of stock (removed).`);
        continue;
      }
      let nextQty = item.qty;
      const wantMillis = parseQtyMillis(item.qty) ?? 0n;
      if (wantMillis > availMillis) {
        const whole = availMillis / 1000n;
        const frac = String(availMillis % 1000n).padStart(3, "0").replace(/0+$/, "");
        nextQty = frac ? `${whole}.${frac}` : String(whole);
        alerts.push(
          `${displayName} stock dropped: qty adjusted to ${formatQty(nextQty, live.baseUnit)}.`,
        );
      }
      const oldP = parsePaise(item.priceSnapshot) ?? 0n;
      const newP = parsePaise(live.sellingPrice) ?? 0n;
      if (oldP !== newP) {
        alerts.push(
          `${displayName} price changed: ${formatInrString(item.priceSnapshot)} → ${formatInrString(live.sellingPrice)}.`,
        );
      }
      nextCart.push({ product: live, qty: nextQty });
    }

    setCart(nextCart);
    setDiscount(target.discount || "");
    setNote(target.note || "");
    setCustomer(
      target.customer
        ? {
            id: target.customer.id,
            name: target.customer.name,
            phone: target.customer.phone,
            currentBalance: target.customer.currentBalance,
            storeCreditBalance: target.customer.storeCreditBalance,
          }
        : null,
    );
    setShowExtras(Boolean(target.customer || target.discount || target.note));
    setClientRequestId(makeRequestId());
    setReplaceTarget(null);
    setHeldDrawerOpen(false);
    persistHeld(baseList);
    setNotice(
      alerts.length > 0
        ? `Resumed "${target.label}". Updates: ${alerts.join(" ")}`
        : `Resumed "${target.label}".`,
    );
    setTimeout(() => searchRef.current?.focus(), 50);
  }

  function requestResumeHeld(target: HeldBill) {
    if (cart.length > 0) {
      setReplaceTarget(target);
      return;
    }
    void applyHeldBill(target, false);
  }

  const canProceed =
    cart.length > 0 &&
    stockIssues.size === 0 &&
    !totals.discountInvalid &&
    !totals.lines.some((l) => l.invalid);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const typing =
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        Boolean(target?.isContentEditable);

      if (e.key === "Escape") {
        if (receipt) {
          setReceipt(null);
          if (view === "COUNTER" && cart.length > 0) resetDraft();
        } else if (replaceTarget) {
          setReplaceTarget(null);
        } else if (holdPromptOpen) {
          setHoldPromptOpen(false);
        } else if (heldDrawerOpen) {
          setHeldDrawerOpen(false);
        } else if (paymentOpen) {
          setPaymentOpen(false);
        }
        return;
      }

      if (view !== "COUNTER") return;
      const modalOpen = Boolean(
        receipt || replaceTarget || holdPromptOpen || heldDrawerOpen || paymentOpen,
      );

      if (e.key === "F2" || (e.key === "/" && !typing && !modalOpen)) {
        e.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (e.key === "F4" && !modalOpen && cart.length > 0) {
        e.preventDefault();
        setHoldLabel("");
        setHoldPromptOpen(true);
        return;
      }
      if (e.key === "F8" && !modalOpen && canProceed) {
        e.preventDefault();
        setBillError("");
        setPaymentOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const heldPill =
    heldBills.length > 0 ? (
      <button
        type="button"
        className="held-pill"
        onClick={() => setHeldDrawerOpen(true)}
      >
        <Clock size={13} aria-hidden /> Held ({heldBills.length})
      </button>
    ) : null;

  return (
    <div className="stack">
      {(!isEmployee || heldPill) && (
        <div className="row flex-wrap" style={{ gap: 8 }}>
          <div className="row" style={{ gap: 10 }}>
            {!isEmployee && <small>Counter sales &amp; receipts</small>}
            {heldPill}
          </div>
          {!isEmployee && (
            <div className="chip-group" role="tablist" aria-label="Billing view">
              <button
                type="button"
                role="tab"
                aria-selected={view === "COUNTER"}
                className={`chip ${view === "COUNTER" ? "chip-active" : ""}`}
                onClick={() => setView("COUNTER")}
              >
                Counter
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={view === "RECENT"}
                className={`chip ${view === "RECENT" ? "chip-active" : ""}`}
                onClick={() => setView("RECENT")}
              >
                <Receipt size={14} aria-hidden /> Recent Bills
              </button>
            </div>
          )}
        </div>
      )}

      {notice && (
        <p className="alert alert-ok" role="status">
          {notice}
        </p>
      )}

      {view === "COUNTER" ? (
        <div className="pos-grid">
          <section className="pos-panel" aria-labelledby="pos-products-heading">
            <div className="row mb-3">
              <h3 id="pos-products-heading" className="pos-title">
                Products
              </h3>
              <small>Click to add</small>
            </div>
            <form className="search-bar mb-3" onSubmit={handleSearchSubmit}>
              <Barcode size={16} aria-hidden />
              <input
                ref={searchRef}
                type="search"
                aria-label="Search store products or scan barcode"
                placeholder="Search item or scan barcode + Enter…"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
              />
              <kbd className="kbd-hint" aria-hidden>F2</kbd>
            </form>

            {productsQuery.isLoading ? (
              <p>Loading products…</p>
            ) : productsQuery.isError ? (
              <p className="alert alert-error">Could not load store products.</p>
            ) : !productsQuery.data?.length ? (
              <p className="empty-box">No active products found.</p>
            ) : (
              <div className="pos-product-list">
                {productsQuery.data.map((product) => {
                  const avail = parseQtyMillis(product.currentQty) ?? 0n;
                  const out = avail <= 0n;
                  const badge = gstBadgeInfo(
                    product.gstRatePct,
                    product.priceIsTaxInclusive,
                  );
                  return (
                    <button
                      key={product.id}
                      type="button"
                      disabled={out}
                      className={`pos-product-row ${out ? "pos-disabled" : ""}`}
                      onClick={() => addProductToCart(product)}
                    >
                      <div className="pos-product-info">
                        <strong>
                          {formatProductName(product.brand, product.name)}
                        </strong>
                        <span className="meta-line">
                          {product.packLabel ?? product.baseUnit} ·{" "}
                          {out
                            ? "Out of stock"
                            : `${formatQty(product.currentQty, product.baseUnit)} left`}
                        </span>
                      </div>
                      <div className="pos-product-price">
                        <strong>{formatInrString(product.sellingPrice)}</strong>
                        <span className={`tax-badge ${badge.cls}`}>
                          {badge.text}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          <section
            ref={cartSectionRef}
            className="pos-panel"
            aria-labelledby="pos-cart-heading"
          >
            <div className="row mb-3">
              <h3 id="pos-cart-heading" className="pos-title">
                Current Bill
              </h3>
              {cart.length > 0 && (
                <div className="row" style={{ gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setHoldLabel("");
                      setHoldPromptOpen(true);
                    }}
                  >
                    <Pause size={13} aria-hidden /> Hold
                    <kbd className="kbd-hint" aria-hidden>F4</kbd>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={resetDraft}
                  >
                    Clear
                  </button>
                </div>
              )}
            </div>

            {!cart.length ? (
              <div className="empty-box">
                <p>Cart is empty. Tap a product or scan a barcode to start.</p>
              </div>
            ) : (
              <>
                <div className="cart-list">
                  {cart.map((line, idx) => {
                    const isLoose = line.product.baseUnit !== "pcs";
                    const issue = stockIssues.get(line.product.id);
                    const calc = totals.lines[idx];
                    return (
                      <div key={line.product.id} className="cart-row">
                        <div className="row">
                          <div>
                            <strong>
                              {formatProductName(line.product.brand, line.product.name)}
                            </strong>
                            <div className="meta-line">
                              {line.product.packLabel ?? line.product.baseUnit} ·{" "}
                              {formatInrString(line.product.sellingPrice)} ·{" "}
                              {isZeroGst(line.product.gstRatePct)
                                ? "No GST"
                                : `GST ${formatGstRate(line.product.gstRatePct)} ${line.product.priceIsTaxInclusive ? "Incl." : "+GST"}`}
                            </div>
                          </div>
                          <button
                            type="button"
                            className="icon-btn"
                            aria-label={`Remove ${line.product.name}`}
                            onClick={() =>
                              setCart(
                                cart.filter(
                                  (c) => c.product.id !== line.product.id,
                                ),
                              )
                            }
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>

                        <div className="cart-controls">
                          <div className="qty-box">
                            {!isLoose && (
                              <button
                                type="button"
                                className="qty-btn"
                                aria-label={`Decrease ${line.product.name}`}
                                onClick={() => stepQty(line, -1000n)}
                              >
                                −
                              </button>
                            )}
                            <input
                              type="text"
                              inputMode="decimal"
                              aria-label={`Quantity for ${line.product.name}`}
                              value={line.qty}
                              onChange={(e) =>
                                updateQty(line.product.id, e.target.value)
                              }
                            />
                            {!isLoose && (
                              <button
                                type="button"
                                className="qty-btn"
                                aria-label={`Increase ${line.product.name}`}
                                onClick={() => stepQty(line, 1000n)}
                              >
                                +
                              </button>
                            )}
                          </div>
                          <strong className="cart-line-total">
                            {calc && !calc.invalid ? formatPaise(calc.totalPaise) : "—"}
                          </strong>
                        </div>

                        {isLoose && (
                          <div className="chip-group mt-1">
                            {(line.product.baseUnit === "kg"
                              ? [
                                  ["0.1", "100g"],
                                  ["0.25", "250g"],
                                  ["0.5", "500g"],
                                  ["1", "1kg"],
                                ]
                              : [
                                  ["0.1", "100ml"],
                                  ["0.25", "250ml"],
                                  ["0.5", "500ml"],
                                  ["1", "1L"],
                                ]
                            ).map(([val, label]) => (
                              <button
                                key={val}
                                type="button"
                                className={`chip chip-sm ${line.qty === val ? "chip-active" : ""}`}
                                onClick={() => updateQty(line.product.id, val)}
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                        )}

                        {issue && (
                          <p className="cart-warning" role="alert">
                            {issue}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="mt-3">
                  <button
                    type="button"
                    className="link-toggle"
                    onClick={() => setShowExtras(!showExtras)}
                  >
                    {showExtras
                      ? "Hide customer, discount & note"
                      : "+ Customer, discount or note"}
                  </button>
                  {showExtras && (
                    <div className="extras-box mt-2">
                      <div className="field">
                        <span>Customer (optional)</span>
                        <CustomerPicker
                          businessId={businessId}
                          selected={customer}
                          onSelect={setCustomer}
                        />
                      </div>
                      <label className="field">
                        <span>Flat discount (₹)</span>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={discount}
                          onChange={(e) => setDiscount(e.target.value)}
                          placeholder="0.00"
                        />
                      </label>
                      <label className="field">
                        <span>Note (optional)</span>
                        <input
                          value={note}
                          onChange={(e) => setNote(e.target.value)}
                          placeholder="Optional bill note"
                        />
                      </label>
                    </div>
                  )}
                </div>

                <div className="totals-box mt-3">
                  <div className="row">
                    <span>Subtotal</span>
                    <span>{formatPaise(totals.subtotalPaise)}</span>
                  </div>
                  {totals.discountPaise > 0n && (
                    <div className="row">
                      <span>Discount</span>
                      <span>-{formatPaise(totals.discountPaise)}</span>
                    </div>
                  )}
                  <div className="row">
                    <span>Taxable Value</span>
                    <span>{formatPaise(totals.taxablePaise)}</span>
                  </div>
                  <div className="row">
                    <span>GST (CGST {formatPaise(totals.cgstPaise)} + SGST {formatPaise(totals.sgstPaise)})</span>
                    <span>{formatPaise(totals.gstPaise)}</span>
                  </div>
                  <div className="row grand-row">
                    <span>Grand Total</span>
                    <span>{formatPaise(totals.grandTotalPaise)}</span>
                  </div>
                </div>

                {totals.discountInvalid && (
                  <p className="alert alert-error mt-2" role="alert">
                    Discount must be between ₹0.00 and the subtotal.
                  </p>
                )}

                <button
                  type="button"
                  className="btn btn-primary w-full mt-3"
                  disabled={!canProceed}
                  onClick={() => {
                    setBillError("");
                    setPaymentOpen(true);
                  }}
                >
                  Proceed to Payment
                  <kbd className="kbd-hint" aria-hidden>F8</kbd>
                </button>
              </>
            )}
          </section>
          {cart.length > 0 && (
            <button
              type="button"
              className="mobile-cart-bar"
              onClick={() => {
                cartSectionRef.current?.scrollIntoView?.({
                  behavior: "smooth",
                  block: "start",
                });
              }}
            >
              <span>
                {pluralize(cart.length, "item")} ·{" "}
                {formatPaiseCompact(totals.grandTotalPaise)}
              </span>
              <span>Pay →</span>
            </button>
          )}
        </div>
      ) : (
        <section aria-labelledby="recent-bills-heading">
          <div className="row flex-wrap mb-3">
            <h3 id="recent-bills-heading" className="pos-title">
              Recent Bills
            </h3>
            <div className="search-bar" style={{ maxWidth: 320 }}>
              <Search size={15} aria-hidden />
              <input
                type="search"
                aria-label="Search recent bills"
                placeholder="Bill # or customer name…"
                value={billSearch}
                onChange={(e) => setBillSearch(e.target.value)}
              />
            </div>
          </div>
          {billsQuery.isLoading ? (
            <p>Loading bills…</p>
          ) : billsQuery.isError ? (
            <p className="alert alert-error">Could not load recent bills.</p>
          ) : !billsQuery.data?.bills.length ? (
            <p className="empty-box">No bills yet.</p>
          ) : (
            <div className="overflow-auto" tabIndex={0}>
              <table aria-label="Recent bills">
                <thead>
                  <tr>
                    <th>Bill #</th>
                    <th>Date</th>
                    <th>Customer</th>
                    <th>Payment</th>
                    <th>Cashier</th>
                    <th>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {billsQuery.data.bills.map((b) => (
                    <tr
                      key={b.id}
                      className="clickable-row"
                      onClick={async () => {
                        const detail = await getBill(businessId, b.id);
                        setReceipt(detail);
                      }}
                    >
                      <td>
                        <strong>{b.billNumber}</strong>
                      </td>
                      <td>{new Date(b.createdAt).toLocaleString("en-IN")}</td>
                      <td>{b.customer?.name ?? "Walk-in"}</td>
                      <td>
                        <span className="role-badge role-EMPLOYEE">
                          {formatPaymentSummary(b.payments)}
                        </span>
                      </td>
                      <td>{b.createdBy.name}</td>
                      <td>
                        <strong>{formatInrString(b.grandTotal)}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {paymentOpen && (
        <PaymentModal
          businessId={businessId}
          businessName={businessName}
          role={role}
          shopSettings={settingsQuery.data}
          grandTotalPaise={totals.grandTotalPaise}
          customer={customer}
          onSelectCustomer={setCustomer}
          busy={createBillMutation.isPending}
          error={billError}
          onClose={() => setPaymentOpen(false)}
          onSubmit={(payload) => createBillMutation.mutate(payload)}
        />
      )}

      {holdPromptOpen && (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={() => setHoldPromptOpen(false)}
        >
          <section
            className="modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="hold-bill-heading"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="row mb-3">
              <h2 id="hold-bill-heading">Hold Current Bill</h2>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                aria-label="Close"
                onClick={() => setHoldPromptOpen(false)}
              >
                <X size={15} />
              </button>
            </div>
            <form
              className="auth-form"
              style={{ marginTop: 0 }}
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                saveCurrentBillToHeld(holdLabel);
              }}
            >
              <label className="field">
                <span>Quick label (optional)</span>
                <input
                  autoFocus
                  value={holdLabel}
                  onChange={(e) => setHoldLabel(e.target.value)}
                  placeholder={defaultHeldLabel(heldBills.length, customer?.name)}
                />
              </label>
              <p className="meta-line">
                Stock is not locked while a bill is held. Prices &amp; stock are
                checked again when you resume.
              </p>
              <div className="modal-actions">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setHoldPromptOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  Save to Held
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {heldDrawerOpen && (
        <div
          className="drawer-backdrop"
          role="presentation"
          onClick={() => setHeldDrawerOpen(false)}
        >
          <aside
            className="side-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Held bills"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="row mb-3">
              <h2>Held Bills ({heldBills.length})</h2>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                aria-label="Close held bills"
                onClick={() => setHeldDrawerOpen(false)}
              >
                <X size={15} />
              </button>
            </div>
            {!heldBills.length ? (
              <p className="empty-box">No held bills right now.</p>
            ) : (
              <div className="timeline">
                {heldBills.map((h) => {
                  const snapTotals = computeBillTotals(
                    h.items.map((it) => ({
                      unitPrice: it.priceSnapshot,
                      qty: it.qty,
                      gstRatePct: it.gstRatePctSnapshot,
                      priceIsTaxInclusive: it.priceIsTaxInclusiveSnapshot,
                    })),
                    h.discount,
                  );
                  const old = isHeldOlderThan24h(h.createdAt);
                  return (
                    <div key={h.id} className="timeline-row">
                      <div style={{ minWidth: 0 }}>
                        <strong>{h.label}</strong>
                        <div className="meta-line">
                          {pluralize(h.items.length, "item")} ·{" "}
                          {formatPaise(snapTotals.grandTotalPaise)}
                          {h.customer ? ` · ${h.customer.name}` : ""}
                        </div>
                        <div className="meta-line">
                          {new Date(h.createdAt).toLocaleTimeString("en-IN", {
                            timeZone: "Asia/Kolkata",
                            hour: "numeric",
                            minute: "2-digit",
                          })}
                          {old && " · Parked over 24h ago"}
                        </div>
                      </div>
                      <div className="row" style={{ gap: 6, flex: "none" }}>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => requestResumeHeld(h)}
                        >
                          Resume
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          aria-label={`Discard ${h.label}`}
                          onClick={() =>
                            persistHeld(heldBills.filter((x) => x.id !== h.id))
                          }
                        >
                          Discard
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </aside>
        </div>
      )}

      {replaceTarget && (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={() => setReplaceTarget(null)}
        >
          <section
            className="modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="replace-cart-heading"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="replace-cart-heading" className="mb-2">
              Current cart is not empty
            </h2>
            <p className="meta-line mb-3">
              What should happen to the items currently in your bill before
              resuming <strong>{replaceTarget.label}</strong>?
            </p>
            <div className="modal-actions flex-wrap">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setReplaceTarget(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void applyHeldBill(replaceTarget, false)}
              >
                Replace cart
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void applyHeldBill(replaceTarget, true)}
              >
                Hold current bill first
              </button>
            </div>
          </section>
        </div>
      )}

      {receipt && (
        <ReceiptModal
          bill={{
            ...receipt,
            business: {
              ...receipt.business,
              upiId: receipt.business.upiId ?? settingsQuery.data?.upiId ?? null,
              upiPayeeName:
                receipt.business.upiPayeeName ??
                settingsQuery.data?.upiPayeeName ??
                null,
              receiptFooter:
                receipt.business.receiptFooter ??
                settingsQuery.data?.receiptFooter ??
                null,
              defaultPrintFormat:
                receipt.business.defaultPrintFormat ??
                settingsQuery.data?.defaultPrintFormat,
            },
          }}
          onClose={() => {
            setReceipt(null);
            if (view === "COUNTER" && cart.length > 0) resetDraft();
          }}
          onNewBill={view === "COUNTER" ? resetDraft : undefined}
        />
      )}
    </div>
  );
}
