import { useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ChevronDown, ChevronUp, Plus, X } from "lucide-react";
import {
  getDashboardHome,
  getDashboardOperations,
  listExpenses,
} from "./api";
import {
  formatInrCompact,
  formatPaiseCompact,
  parseSignedPaise,
  pluralize,
} from "./gst";
import HomeBreakdownChart from "./HomeBreakdownChart";
import { QuickExpenseForm, RecentExpensesList } from "./InlineExpenses";

type DatePreset = "TODAY" | "WEEK" | "DAYS_30" | "MONTH" | "CUSTOM";

function istDate(offsetDays = 0) {
  return new Date(Date.now() + 5.5 * 3600000 + offsetDays * 86400000)
    .toISOString()
    .slice(0, 10);
}

function istMonthStart() {
  const d = new Date(Date.now() + 5.5 * 3600000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

function isNonZero(moneyStr: string): boolean {
  const p = parseSignedPaise(moneyStr);
  return p !== null && p !== 0n;
}

function isPositive(moneyStr: string): boolean {
  const p = parseSignedPaise(moneyStr);
  return p !== null && p > 0n;
}

function billCountLabel(count: number): string {
  return pluralize(count, "bill");
}

function formatLessAmount(moneyStr: string): string {
  const p = parseSignedPaise(moneyStr) ?? 0n;
  if (p === 0n) return "₹0";
  return `-${formatPaiseCompact(p < 0n ? -p : p)}`;
}

export function OwnerHome({
  businessId,
  businessName,
}: {
  businessId: string;
  businessName: string;
}) {
  const [searchParams] = useSearchParams();
  const expenseFormRef = useRef<HTMLDivElement>(null);
  const [preset, setPreset] = useState<DatePreset>("MONTH");
  const [customFrom, setCustomFrom] = useState(() => istMonthStart());
  const [customTo, setCustomTo] = useState(() => istDate(0));

  const [cashFlowOpen, setCashFlowOpen] = useState(false);
  const [expenseListOpen, setExpenseListOpen] = useState(false);
  const [expenseFormOpen, setExpenseFormOpen] = useState(
    () => searchParams.get("addExpense") === "1",
  );
  const [toast, setToast] = useState("");

  const { from, to } = useMemo(() => {
    if (preset === "TODAY") return { from: istDate(0), to: istDate(0) };
    if (preset === "WEEK") return { from: istDate(-6), to: istDate(0) };
    if (preset === "DAYS_30") return { from: istDate(-29), to: istDate(0) };
    if (preset === "MONTH") return { from: istMonthStart(), to: istDate(0) };
    return { from: customFrom, to: customTo };
  }, [customFrom, customTo, preset]);

  const homeQuery = useQuery({
    queryKey: ["dashboard-home", businessId, from, to],
    queryFn: () => getDashboardHome(businessId, { from, to }),
    enabled: Boolean(from && to && from <= to),
  });

  const expensesSummaryQuery = useQuery({
    queryKey: ["expenses", businessId, from, to, "summary"],
    queryFn: () => listExpenses(businessId, { from, to, includeVoided: false }),
    enabled: Boolean(from && to && from <= to),
  });

  const data = homeQuery.data;
  const netProfitPaise = data ? (parseSignedPaise(data.pulse.netProfit) ?? 0n) : 0n;

  const isBrandNew =
    data &&
    data.pulse.billCount === 0 &&
    !isNonZero(data.pulse.netSales) &&
    !isNonZero(data.cashFlow.closingLiquidCash) &&
    !isNonZero(data.cashFlow.openingLiquidCash);

  const openQuickExpense = () => {
    setExpenseFormOpen(true);
    setTimeout(() => {
      expenseFormRef.current?.scrollIntoView?.({
        behavior: "smooth",
        block: "nearest",
      });
    }, 40);
  };

  const moneyReceived = data
    ? (parseSignedPaise(data.cashFlow.operating.cashAndDigitalSales) ?? 0n) +
      (parseSignedPaise(data.cashFlow.operating.udhaarCollected) ?? 0n)
    : 0n;
  const stockPaidOut = data
    ? (parseSignedPaise(data.cashFlow.operating.purchasesPaid) ?? 0n) +
      (parseSignedPaise(data.cashFlow.operating.suppliersPaid) ?? 0n)
    : 0n;
  const expensesPaidOut = data
    ? (parseSignedPaise(data.cashFlow.operating.operatingExpensesPaid) ?? 0n) +
      (parseSignedPaise(data.cashFlow.operating.staffAdvancesNet) ?? 0n) +
      (parseSignedPaise(data.cashFlow.operating.gstTaxPaid) ?? 0n) +
      (parseSignedPaise(data.cashFlow.operating.otherOperating) ?? 0n)
    : 0n;
  const gstDiffPaise = data
    ? (parseSignedPaise(data.pulse.totalBilled) ?? 0n) -
      (parseSignedPaise(data.pulse.netSales) ?? 0n)
    : 0n;

  const expCount = expensesSummaryQuery.data?.summary.count ?? 0;
  const expTotal = expensesSummaryQuery.data?.summary.totalAmount ?? "0.00";

  return (
    <div className="stack">
      {/* Compact date range bar + balance status */}
      <div className="row flex-wrap" style={{ gap: 8 }}>
        <div
          className="date-pills-scroll"
          role="group"
          aria-label="Home date range"
        >
          {(
            [
              ["TODAY", "Today"],
              ["WEEK", "7d"],
              ["DAYS_30", "30d"],
              ["MONTH", "Month"],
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
        {data && (
          <div className="row" style={{ gap: 8 }}>
            {data.dayCloseStatus?.yesterdayUnclosed && (
              <Link to="/cash-close" className="pill-warn" style={{ textDecoration: "none" }}>
                Yesterday not closed
              </Link>
            )}
            <Link to="/cash-close" className={data.dayCloseStatus?.todayClosed ? "pill-balanced" : "chip chip-sm"} style={{ textDecoration: "none" }}>
              {data.dayCloseStatus?.todayClosed ? "Day Closed" : "Close Day"}
            </Link>
            <Link
              to="/books"
              className={
                data.balanceSheetHealthy.isBalanced ? "pill-balanced" : "pill-warn"
              }
              style={{ textDecoration: "none" }}
            >
              {data.balanceSheetHealthy.isBalanced ? "Balanced" : "Alert"}
            </Link>
          </div>
        )}
      </div>

      {preset === "CUSTOM" && (
        <div className="row" style={{ gap: 8, justifyContent: "flex-start" }}>
          <input
            type="date"
            aria-label="From date"
            className="date-input"
            max={customTo || undefined}
            value={customFrom}
            onChange={(e) => {
              const v = e.target.value;
              setCustomFrom(v);
              if (v && customTo && v > customTo) setCustomTo(v);
            }}
          />
          <input
            type="date"
            aria-label="To date"
            className="date-input"
            min={customFrom || undefined}
            value={customTo}
            onChange={(e) => {
              const v = e.target.value;
              setCustomTo(v);
              if (v && customFrom && v < customFrom) setCustomFrom(v);
            }}
          />
        </div>
      )}

      {homeQuery.isLoading ? (
        <section>Loading live dashboard…</section>
      ) : homeQuery.isError || !data ? (
        <section className="alert alert-error">
          Could not load live dashboard data.
        </section>
      ) : (
        <>
          {isBrandNew && (
            <section aria-labelledby="setup-guide-heading">
              <h2 id="setup-guide-heading" className="mb-3">
                Get started with {businessName}
              </h2>
              <div className="setup-checklist">
                <Link className="alert-row" to="/inventory">
                  <span>1. Add your first products to stock</span>
                  <ArrowRight size={15} aria-hidden />
                </Link>
                <Link className="alert-row" to="/sales">
                  <span>2. Make a test bill at the counter</span>
                  <ArrowRight size={15} aria-hidden />
                </Link>
                <Link className="alert-row" to="/books">
                  <span>3. Add opening cash &amp; bank balance in Books</span>
                  <ArrowRight size={15} aria-hidden />
                </Link>
              </div>
            </section>
          )}

          {/* Zone 1: 4 Clean Pulse Cards (2x2 on desktop) */}
          <div className="home-grid-2-pulse">
            <section className="kpi-card">
              <small>Sales</small>
              <div className="kpi-value">{formatInrCompact(data.pulse.netSales)}</div>
              <div className="kpi-sub">
                {billCountLabel(data.pulse.billCount)} · Cash{" "}
                {formatInrCompact(data.pulse.paymentSplit.cash)} · UPI{" "}
                {formatInrCompact(data.pulse.paymentSplit.upi)} · Card{" "}
                {formatPaiseCompact(
                  (parseSignedPaise(data.pulse.paymentSplit.debitCard) ?? 0n) +
                    (parseSignedPaise(data.pulse.paymentSplit.creditCard) ?? 0n),
                )}{" "}
                · Udhaar {formatInrCompact(data.pulse.paymentSplit.udhaar)}
                {gstDiffPaise > 0n && (
                  <>
                    {" · "}Excl. {formatPaiseCompact(gstDiffPaise)} GST ·{" "}
                    {formatInrCompact(data.pulse.totalBilled)} billed
                  </>
                )}
              </div>
            </section>

            <section className="kpi-card">
              <small>Your Profit</small>
              <div
                className={`kpi-value ${
                  netProfitPaise < 0n ? "text-err" : "text-ok"
                }`}
              >
                {formatInrCompact(data.pulse.netProfit)}
              </div>
              <div className="kpi-sub">After item cost &amp; expenses</div>
            </section>

            <section className="kpi-card">
              <div className="row" style={{ gap: 6 }}>
                <small>Shop Expenses</small>
                <button
                  type="button"
                  className="chip chip-sm"
                  onClick={openQuickExpense}
                >
                  <Plus size={12} aria-hidden /> Add Expense
                </button>
              </div>
              <div className="kpi-value">
                {formatInrCompact(data.pulse.operatingCost)}
              </div>
              <div className="kpi-sub">
                Tea, rent, bills, delivery — excludes stock
              </div>
            </section>

            <section className="kpi-card">
              <small>Cash + Bank</small>
              <div className="kpi-value">
                {formatInrCompact(data.cashFlow.closingLiquidCash)}
              </div>
              <div className="kpi-sub">
                Cash box {formatInrCompact(data.cashFlow.closingDrawerCash)} · Bank{" "}
                {formatInrCompact(data.cashFlow.closingBankCash)}
              </div>
            </section>
          </div>

          {toast && (
            <div className="toast-banner" role="status">
              <span>{toast}</span>
              <button
                type="button"
                className="icon-btn"
                aria-label="Dismiss message"
                onClick={() => setToast("")}
              >
                <X size={14} aria-hidden />
              </button>
            </div>
          )}

          {/* Inline Quick Expense Form (opens immediately without expanding history list) */}
          {expenseFormOpen && (
            <div ref={expenseFormRef}>
              <QuickExpenseForm
                businessId={businessId}
                role="OWNER"
                heading="Quick Expense"
                submitLabel="Save Expense"
                onSaved={(savedAmount) => {
                  setExpenseFormOpen(false);
                  setToast(
                    `${formatInrCompact(savedAmount)} expense saved · Profit updated`,
                  );
                }}
                onCancel={() => setExpenseFormOpen(false)}
              />
            </div>
          )}

          {/* Zone 2: Donut Chart + Simple Profit & Loss (side-by-side) */}
          <div className="home-grid-2">
            <HomeBreakdownChart
              netSales={data.pulse.netSales}
              otherIncome={data.profitAndLoss.otherIncome}
              cogs={data.pulse.cogs}
              operatingCost={data.pulse.operatingCost}
              netProfit={data.pulse.netProfit}
              operatingCostBreakdown={data.operatingCostBreakdown}
            />

            <section aria-labelledby="home-pnl-heading">
              <div className="row mb-2">
                <h2 id="home-pnl-heading">Profit &amp; Loss</h2>
                <Link className="meta-line" to="/books">
                  Full Accounts →
                </Link>
              </div>
              {isNonZero(data.profitAndLoss.salesReturns ?? "0") ? (
                <>
                  <div className="bs-row">
                    <span>Gross Sales</span>
                    <strong className="num-col">
                      {formatInrCompact(data.profitAndLoss.grossSales ?? data.profitAndLoss.netSales)}
                    </strong>
                  </div>
                  <div className="bs-row">
                    <span>Less: Sales returns</span>
                    <strong className="num-col text-err">
                      -{formatInrCompact(data.profitAndLoss.salesReturns)}
                    </strong>
                  </div>
                  <div className="bs-row" style={{ fontWeight: 700 }}>
                    <span>Net Sales</span>
                    <span className="num-col">
                      {formatInrCompact(data.profitAndLoss.netSales)}
                    </span>
                  </div>
                </>
              ) : (
                <div className="bs-row">
                  <span>Sales</span>
                  <strong className="num-col">
                    {formatInrCompact(data.profitAndLoss.netSales)}
                  </strong>
                </div>
              )}
              {isNonZero(data.profitAndLoss.otherIncome) && (
                <div className="bs-row">
                  <span>Other Income (Stock Gain)</span>
                  <strong className="num-col">
                    {formatInrCompact(data.profitAndLoss.otherIncome)}
                  </strong>
                </div>
              )}
              <div className="bs-row">
                <span>Less: Cost of items</span>
                <strong className="num-col">
                  {formatLessAmount(data.profitAndLoss.cogs)}
                </strong>
              </div>
              <div className="bs-row" style={{ fontWeight: 700 }}>
                <span>Gross Profit</span>
                <span className="num-col">
                  {formatInrCompact(data.profitAndLoss.grossProfit)}
                </span>
              </div>
              <div className="bs-row">
                <span>Less: Shop expenses</span>
                <strong className="num-col">
                  {formatLessAmount(data.profitAndLoss.operatingCost)}
                </strong>
              </div>
              <div className="bs-total">
                <span>Your Profit</span>
                <span
                  className={`num-col ${
                    netProfitPaise < 0n ? "text-err" : "text-ok"
                  }`}
                >
                  {formatInrCompact(data.profitAndLoss.netProfit)}
                </span>
              </div>
              {data.profitAndLoss.unpricedSaleItemsCount > 0 && (
                <p className="helper-note-amber mt-3">
                  {data.profitAndLoss.unpricedSaleItemsCount === 1
                    ? "1 sold item lacks a cost price."
                    : `${data.profitAndLoss.unpricedSaleItemsCount} sold items lack a cost price.`}{" "}
                  <Link to="/inventory">Update costs →</Link>
                </p>
              )}
            </section>
          </div>

          {/* Zone 3: Two Compact Collapsed Strips (BOTH collapsed by default) */}
          <section className="collapse-card" aria-label="Cash Flow summary">
            <div className="collapse-bar">
              <div className="row flex-wrap" style={{ gap: 10 }}>
                <strong>Cash Flow</strong>
                <span className="meta-line" style={{ fontSize: 13 }}>
                  Opening {formatInrCompact(data.cashFlow.openingLiquidCash)} →
                  Closing {formatInrCompact(data.cashFlow.closingLiquidCash)}
                </span>
                <span
                  className={
                    data.cashFlow.isReconciled ? "pill-balanced" : "pill-warn"
                  }
                >
                  {data.cashFlow.isReconciled ? "Matched" : "Check diff"}
                </span>
              </div>
              <button
                type="button"
                className="chip chip-sm"
                aria-expanded={cashFlowOpen}
                onClick={() => setCashFlowOpen(!cashFlowOpen)}
              >
                {cashFlowOpen ? "Hide details" : "Show details"}
                {cashFlowOpen ? (
                  <ChevronUp size={13} aria-hidden />
                ) : (
                  <ChevronDown size={13} aria-hidden />
                )}
              </button>
            </div>
            {cashFlowOpen && (
              <div className="mt-3">
                <div className="bs-row">
                  <span>Money Received (Sales &amp; Udhaar)</span>
                  <strong className="num-col text-ok">
                    {formatPaiseCompact(moneyReceived)}
                  </strong>
                </div>
                {isNonZero(data.cashFlow.operating.refundsPaid ?? "0") && (
                  <div className="bs-row">
                    <span>Refunds paid</span>
                    <strong className="num-col">
                      {formatInrCompact(data.cashFlow.operating.refundsPaid)}
                    </strong>
                  </div>
                )}
                <div className="bs-row">
                  <span>Stock &amp; suppliers paid</span>
                  <strong className="num-col">
                    {formatPaiseCompact(stockPaidOut)}
                  </strong>
                </div>
                <div className="bs-row">
                  <span>Shop expenses paid</span>
                  <strong className="num-col">
                    {formatPaiseCompact(expensesPaidOut)}
                  </strong>
                </div>
                {(isNonZero(data.cashFlow.financing.ownerCapitalIn) ||
                  isNonZero(data.cashFlow.financing.ownerDrawingsOut)) && (
                  <div className="bs-row">
                    <span>Owner Capital / Drawings</span>
                    <strong className="num-col">
                      {formatInrCompact(data.cashFlow.financing.netFinancingCashFlow)}
                    </strong>
                  </div>
                )}
                <div className="bs-row" style={{ fontWeight: 700 }}>
                  <span>Cash Change</span>
                  <span className="num-col">
                    {formatInrCompact(data.cashFlow.netCashChange)}
                  </span>
                </div>
                <div className="bs-total">
                  <span>
                    Opening {formatInrCompact(data.cashFlow.openingLiquidCash)} →
                    Closing {formatInrCompact(data.cashFlow.closingLiquidCash)}
                  </span>
                </div>
              </div>
            )}
          </section>

          <section className="collapse-card" aria-label="Recent Expenses summary">
            <div className="collapse-bar">
              <div className="row flex-wrap" style={{ gap: 10 }}>
                <strong>Recent Expenses</strong>
                <span className="meta-line" style={{ fontSize: 13 }}>
                  {expCount} {expCount === 1 ? "entry" : "entries"} ·{" "}
                  {formatInrCompact(expTotal)}
                </span>
              </div>
              <button
                type="button"
                className="chip chip-sm"
                aria-expanded={expenseListOpen}
                onClick={() => setExpenseListOpen(!expenseListOpen)}
              >
                {expenseListOpen ? "Hide list" : "Show list"}
                {expenseListOpen ? (
                  <ChevronUp size={13} aria-hidden />
                ) : (
                  <ChevronDown size={13} aria-hidden />
                )}
              </button>
            </div>
            {expenseListOpen && (
              <div className="mt-3">
                <RecentExpensesList
                  businessId={businessId}
                  role="OWNER"
                  from={from}
                  to={to}
                  title=""
                />
              </div>
            )}
          </section>

          {/* Zone 4: Needs Attention */}
          <section aria-labelledby="needs-attention-heading">
            <h2 id="needs-attention-heading" className="mb-3">
              Needs Attention
            </h2>
            <div className="alert-list">
              {(data.alerts.pendingCancelRequestsCount ?? 0) > 0 && (
                <Link className="alert-row" to="/invoices">
                  <span>
                    {pluralize(data.alerts.pendingCancelRequestsCount!, "bill cancel request")}
                  </span>
                  <strong className="pill-warn">Review →</strong>
                </Link>
              )}

              {data.alerts.lowStockCount > 0 && (
                <Link className="alert-row" to="/inventory">
                  <span>Low-stock items</span>
                  <strong>{pluralize(data.alerts.lowStockCount, "item")}</strong>
                </Link>
              )}

              {data.alerts.pendingUdhaarCustomers > 0 && (
                <Link className="alert-row" to="/customers">
                  <span>
                    Pending Udhaar ({pluralize(data.alerts.pendingUdhaarCustomers, "customer")})
                    {isPositive(data.alerts.overdueUdhaarTotal)
                      ? ` · ${formatInrCompact(data.alerts.overdueUdhaarTotal)} over 30 days`
                      : ""}
                  </span>
                  <strong className="text-err">
                    {formatInrCompact(data.alerts.pendingUdhaarTotal)}
                  </strong>
                </Link>
              )}

              {data.alerts.supplierPayableCount > 0 && (
                <Link className="alert-row" to="/suppliers">
                  <span>
                    Supplier Dues ({pluralize(data.alerts.supplierPayableCount, "supplier")})
                  </span>
                  <strong className="text-err">
                    {formatInrCompact(data.alerts.supplierPayableTotal)}
                  </strong>
                </Link>
              )}

              {data.alerts.deadStockCount > 0 && (
                <Link className="alert-row" to="/inventory">
                  <span>
                    Dead stock (no sale in 60+ days ·{" "}
                    {pluralize(data.alerts.deadStockCount, "item")})
                  </span>
                  <strong>{formatInrCompact(data.alerts.deadStockValue)}</strong>
                </Link>
              )}

              {(data.alerts.unpricedSaleItemsCount > 0 ||
                data.alerts.unpricedStockCount > 0) && (
                <Link className="alert-row" to="/inventory">
                  <span>
                    Unpriced items ({data.alerts.unpricedStockCount} in stock ·{" "}
                    {data.alerts.unpricedSaleItemsCount} sold)
                  </span>
                  <strong>Update →</strong>
                </Link>
              )}

              {data.alerts.pendingUdhaarCustomers === 0 &&
                data.alerts.supplierPayableCount === 0 &&
                data.alerts.lowStockCount === 0 &&
                data.alerts.deadStockCount === 0 &&
                data.alerts.unpricedStockCount === 0 &&
                data.alerts.unpricedSaleItemsCount === 0 &&
                (data.alerts.pendingCancelRequestsCount ?? 0) === 0 && (
                  <p className="helper-note">All clear today</p>
                )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}

export function ManagerHome({
  businessId,
}: {
  businessId: string;
  businessName: string;
}) {
  const [searchParams] = useSearchParams();
  const [expenseFormOpen, setExpenseFormOpen] = useState(
    () => searchParams.get("addExpense") === "1",
  );
  const [expenseListOpen, setExpenseListOpen] = useState(false);
  const [toast, setToast] = useState("");
  const [expFrom, setExpFrom] = useState(() => istDate(0));
  const [expTo, setExpTo] = useState(() => istDate(0));

  const opsQuery = useQuery({
    queryKey: ["dashboard-ops", businessId],
    queryFn: () => getDashboardOperations(businessId),
  });
  const expensesSummaryQuery = useQuery({
    queryKey: ["expenses", businessId, expFrom, expTo, "summary"],
    queryFn: () =>
      listExpenses(businessId, { from: expFrom, to: expTo, includeVoided: false }),
  });

  const data = opsQuery.data;
  const expCount = expensesSummaryQuery.data?.summary.count ?? 0;
  const expTotal = expensesSummaryQuery.data?.summary.totalAmount ?? "0.00";

  return (
    <div className="stack">
      <div className="row flex-wrap">
        <small>Today&apos;s counter snapshot</small>
        <div className="row" style={{ gap: 8 }}>
          <Link
            to="/cash-close"
            className={data?.dayCloseStatus?.todayClosed ? "pill-balanced" : "btn btn-secondary btn-sm"}
            style={{ textDecoration: "none" }}
          >
            {data?.dayCloseStatus?.todayClosed ? "Day Closed" : "Close Day"}
          </Link>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => setExpenseFormOpen(!expenseFormOpen)}
          >
            <Plus size={14} aria-hidden /> Add Expense
          </button>
        </div>
      </div>

      {toast && (
        <div className="toast-banner" role="status">
          <span>{toast}</span>
          <button
            type="button"
            className="icon-btn"
            aria-label="Dismiss message"
            onClick={() => setToast("")}
          >
            <X size={14} aria-hidden />
          </button>
        </div>
      )}

      {expenseFormOpen && (
        <QuickExpenseForm
          businessId={businessId}
          role="MANAGER"
          heading="Quick Expense"
          submitLabel="Save Expense"
          onSaved={(savedAmount) => {
            setExpenseFormOpen(false);
            setToast(`${formatInrCompact(savedAmount)} expense saved.`);
          }}
          onCancel={() => setExpenseFormOpen(false)}
        />
      )}

      {opsQuery.isLoading ? (
        <section>Loading today&apos;s snapshot…</section>
      ) : opsQuery.isError || !data ? (
        <section className="alert alert-error">
          Could not load today&apos;s operations snapshot.
        </section>
      ) : (
        <>
          <div className="home-grid-2-pulse">
            <section className="kpi-card">
              <small>Today&apos;s Sales (incl. GST)</small>
              <div className="kpi-value">{formatInrCompact(data.todayBilled)}</div>
              <div className="kpi-sub">
                Cash {formatInrCompact(data.paymentSplit.cash)} · UPI{" "}
                {formatInrCompact(data.paymentSplit.upi)} · Udhaar{" "}
                {formatInrCompact(data.paymentSplit.udhaar)}
              </div>
            </section>
            <section className="kpi-card">
              <small>Bills</small>
              <div className="kpi-value">{data.billCount}</div>
              <div className="kpi-sub">Completed today</div>
            </section>
            <section className="kpi-card">
              <small>Expected Drawer Cash</small>
              <div className="kpi-value">
                {formatInrCompact(data.expectedDrawerCash)}
              </div>
              <div className="kpi-sub">Cash box balance</div>
            </section>
            <section className="kpi-card">
              <small>Today&apos;s Expenses</small>
              <div className="kpi-value">
                {formatInrCompact(data.todayExpensesTotal)}
              </div>
              <div className="kpi-sub">Excludes voided</div>
            </section>
          </div>

          <section className="collapse-card" aria-label="Recent Expenses summary">
            <div className="collapse-bar">
              <div className="row flex-wrap" style={{ gap: 10 }}>
                <strong>Recent Expenses</strong>
                <span className="meta-line" style={{ fontSize: 13 }}>
                  {expCount} {expCount === 1 ? "entry" : "entries"} ·{" "}
                  {formatInrCompact(expTotal)}
                </span>
              </div>
              <button
                type="button"
                className="chip chip-sm"
                aria-expanded={expenseListOpen}
                onClick={() => setExpenseListOpen(!expenseListOpen)}
              >
                {expenseListOpen ? "Hide list" : "Show list"}
                {expenseListOpen ? (
                  <ChevronUp size={13} aria-hidden />
                ) : (
                  <ChevronDown size={13} aria-hidden />
                )}
              </button>
            </div>
            {expenseListOpen && (
              <div className="stack mt-3" style={{ gap: 10 }}>
                <div className="row flex-wrap" style={{ gap: 8 }}>
                  <input
                    type="date"
                    aria-label="Expense from date"
                    className="date-input"
                    value={expFrom}
                    onChange={(e) => setExpFrom(e.target.value)}
                  />
                  <input
                    type="date"
                    aria-label="Expense to date"
                    className="date-input"
                    value={expTo}
                    onChange={(e) => setExpTo(e.target.value)}
                  />
                </div>
                <RecentExpensesList
                  businessId={businessId}
                  role="MANAGER"
                  from={expFrom}
                  to={expTo}
                  title=""
                />
              </div>
            )}
          </section>

          <section>
            <h2 className="mb-3">Needs Attention</h2>
            <div className="alert-list">
              {(data.pendingCancelRequestsCount ?? 0) > 0 && (
                <Link className="alert-row" to="/invoices">
                  <span>
                    {pluralize(data.pendingCancelRequestsCount!, "bill cancel request")}
                  </span>
                  <strong className="pill-warn">Review →</strong>
                </Link>
              )}
              <Link className="alert-row" to="/inventory">
                <span>Low-stock items</span>
                <strong>{pluralize(data.lowStockCount, "item")}</strong>
              </Link>
              <Link className="alert-row" to="/customers">
                <span>
                  Pending Udhaar ({pluralize(data.pendingUdhaarCustomers, "customer")})
                </span>
                <strong>{formatInrCompact(data.pendingUdhaarTotal)}</strong>
              </Link>
              {data.supplierPayableCount > 0 && (
                <Link className="alert-row" to="/suppliers">
                  <span>Suppliers with pending dues</span>
                  <strong>{pluralize(data.supplierPayableCount, "supplier")}</strong>
                </Link>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
