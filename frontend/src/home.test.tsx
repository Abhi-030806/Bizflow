// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { OwnerHome, ManagerHome } from "./Home";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function wrap(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

function makeHomeData(overrides: { netProfit?: string; cogs?: string; opex?: string } = {}) {
  const netProfit = overrides.netProfit ?? "400.00";
  const cogs = overrides.cogs ?? "500.00";
  const opex = overrides.opex ?? "100.00";
  return {
    range: { from: "2026-12-01", to: "2026-12-19", daysInPeriod: 19, granularity: "day" },
    pulse: {
      netSales: "1000.00", totalRevenue: "1000.00", totalBilled: "1000.00", billCount: 1,
      paymentSplit: { cash: "400.00", upi: "300.00", debitCard: "0.00", creditCard: "0.00", udhaar: "300.00" },
      cogs, grossProfit: "500.00", operatingCost: opex, operatingExpensesOnly: "50.00",
      stockLoss: "50.00", netProfit, netCashFlow: "1670.00", operatingCashFlow: "-230.00",
      expectedDrawerCash: "2050.00", bankDigitalBalance: "1120.00",
    },
    profitAndLoss: {
      netSales: "1000.00", otherIncome: "0.00", revenue: "1000.00", cogs,
      grossProfit: "500.00", operatingCost: opex, operatingExpensesOnly: "50.00",
      stockLoss: "50.00", netProfit, unpricedSaleItemsCount: 0,
    },
    cashFlow: {
      from: "2026-12-01", to: "2026-12-19",
      openingLiquidCash: "1500.00", openingDrawerCash: "1000.00", openingBankCash: "500.00",
      operating: {
        cashAndDigitalSales: "700.00", udhaarCollected: "100.00", purchasesPaid: "-600.00",
        suppliersPaid: "-150.00", operatingExpensesPaid: "-50.00", staffAdvancesNet: "-200.00",
        gstTaxPaid: "-30.00", otherOperating: "0.00", netOperatingCashFlow: "-230.00",
      },
      financing: { ownerCapitalIn: "2000.00", ownerDrawingsOut: "-100.00", netFinancingCashFlow: "1900.00" },
      openingAdjustments: "0.00", drawerNetTransfer: "-500.00", bankNetTransfer: "500.00",
      netCashChange: "1670.00", expectedDrawerCash: "2050.00", closingLiquidCash: "3170.00",
      closingDrawerCash: "2050.00", closingBankCash: "1120.00", isReconciled: true, drawerReconciled: true,
    },
    operatingCostBreakdown: [
      { code: "5110", name: "Tea & Snacks", amount: "50.00", pctOfOpex: "50.0", pctOfNetSales: "5.0" },
      { code: "5020", name: "Stock Loss & Shrinkage", amount: "50.00", pctOfOpex: "50.0", pctOfNetSales: "5.0" },
    ],
    trend: [],
    ratios: {
      grossMarginPct: { value: "50.00", unit: "pct" },
      netProfitMarginPct: { value: "40.00", unit: "pct" },
      operatingCostRatioPct: { value: "10.00", unit: "pct" },
      dsoDays: { value: "0.7", unit: "days" },
      dioDays: { value: "0.9", unit: "days", usesFallback: true },
      currentRatio: { value: "18.27", unit: "ratio" },
      quickRatio: { value: "15.32", unit: "ratio" },
      cogsRatioPct: { value: "50.00", unit: "pct" },
      shrinkageRatioPct: { value: "5.00", unit: "pct" },
      cashRealizationPct: { value: "80.00", unit: "pct" },
      inventoryTurnoverAnnualized: { value: null, unit: "ratio", statusNote: "INSUFFICIENT_HISTORY" },
      dpoDays: { value: "0.6", unit: "days" },
      cashConversionCycleDays: { value: "1.0", unit: "days" },
      breakEvenSales: { value: "200.00", unit: "currency" },
      udhaarSharePct: { value: "30.00", unit: "pct" },
      avgBillValue: { value: "1000.00", unit: "currency" },
    },
    balanceSheetHealthy: { isBalanced: true, balanceDiff: "0.00", unpricedSaleItemsCount: 0 },
    alerts: {
      pendingUdhaarTotal: "200.00", pendingUdhaarCustomers: 1, overdueUdhaarTotal: "0.00",
      supplierPayableTotal: "250.00", supplierPayableCount: 1, lowStockCount: 2,
      deadStockCount: 0, deadStockValue: "0.00", unpricedSaleItemsCount: 0, unpricedStockCount: 0,
    },
  };
}

describe("Ultra-simple Owner & Manager Home", () => {
  it("renders 4 pulse cards, donut + P&L, collapsed Cash Flow & Recent Expenses, zero ratios/line chart, and inline Add Expense refresh", async () => {
    let homeCalls = 0;
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/dashboard/home")) {
        homeCalls++;
        return new Response(
          JSON.stringify({ success: true, data: makeHomeData() }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.includes("/expenses") && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              id: "e-new", businessId: "b1", amount: "40.00", category: "TEA_SNACKS",
              paymentMethod: "CASH", note: "Biscuits", incurredAt: "2026-12-19T05:00:00Z",
              isVoided: false, voidReason: null, voidedAt: null,
              createdBy: { id: "u1", name: "Owner", loginId: null }, voidedBy: null,
              createdAt: "2026-12-19T05:00:00Z",
            },
          }),
          { status: 201, headers: { "content-type": "application/json" } },
        );
      }
      if (url.includes("/expenses")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              expenses: [],
              summary: { totalAmount: "0.00", cashTotal: "0.00", digitalTotal: "0.00", count: 0 },
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      throw new Error("Unexpected URL: " + url);
    });

    wrap(<OwnerHome businessId="b1" businessName="Test Shop" />);
    expect(await screen.findByText("Balanced")).toBeTruthy();
    expect(screen.getByText("Cash + Bank")).toBeTruthy();
    expect(screen.getByText("₹3,170")).toBeTruthy();
    expect(screen.getByText(/1 bill ·/)).toBeTruthy();
    expect(screen.getByText("Matched")).toBeTruthy();
    expect(screen.getByText(/Opening ₹1,500 → Closing ₹3,170/)).toBeTruthy();

    // Zero line chart and zero Financial Ratios on Home
    expect(screen.queryByText(/Sales vs\. Cost & Cash Flow/i)).toBeNull();
    expect(screen.queryByText(/ratios/i)).toBeNull();

    // Both strips collapsed by default
    expect(screen.queryByText("Money Received (Sales & Udhaar)")).toBeNull();
    expect(screen.queryByText("No expenses recorded yet.")).toBeNull();

    // Expand Cash Flow strip
    fireEvent.click(screen.getByRole("button", { name: /Show details/i }));
    expect(screen.getByText("Money Received (Sales & Udhaar)")).toBeTruthy();
    expect(screen.getByText("Stock & suppliers paid")).toBeTruthy();
    expect(screen.getByText("Shop expenses paid")).toBeTruthy();

    // Donut Expense Split toggle
    fireEvent.click(screen.getByRole("tab", { name: "Expense Split" }));
    expect(await screen.findByText("Tea & Snacks")).toBeTruthy();

    // Inline Add Expense opens form immediately while list stays collapsed, saves, refreshes Home
    const callsBefore = homeCalls;
    fireEvent.click(screen.getAllByRole("button", { name: /Add Expense/i })[0]);
    fireEvent.change(await screen.findByLabelText("Amount (₹)"), {
      target: { value: "40" },
    });
    fireEvent.submit(screen.getByRole("form", { name: "Quick Expense" }));
    await waitFor(() => {
      expect(fetchMock.mock.calls.some(([, init]) => init?.method === "POST")).toBe(true);
      expect(homeCalls).toBeGreaterThan(callsBefore);
    });
  });

  it("shows Loss badge when netProfit is negative without drawing negative slice", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/expenses")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: { expenses: [], summary: { totalAmount: "0.00", cashTotal: "0.00", digitalTotal: "0.00", count: 0 } },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          success: true,
          data: makeHomeData({ netProfit: "-150.00", cogs: "800.00", opex: "350.00" }),
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });

    wrap(<OwnerHome businessId="b1" businessName="Test Shop" />);
    expect(await screen.findByText(/Loss: -₹150/)).toBeTruthy();
    expect(screen.getByText(/% of total cost \(₹1,150\)/)).toBeTruthy();
    expect(screen.getByText("Total Cost")).toBeTruthy();
  });

  it("renders ManagerHome operational metrics + collapsed Recent Expenses without profit or donut chart", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/dashboard/operations")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              date: "2026-12-19", todayBilled: "1000.00", billCount: 3,
              paymentSplit: { cash: "400.00", upi: "300.00", debitCard: "0.00", creditCard: "0.00", udhaar: "300.00" },
              expectedDrawerCash: "2050.00", todayExpensesTotal: "50.00",
              lowStockCount: 2, pendingUdhaarTotal: "200.00", pendingUdhaarCustomers: 1, supplierPayableCount: 1,
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            expenses: [],
            summary: { totalAmount: "0.00", cashTotal: "0.00", digitalTotal: "0.00", count: 0 },
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });

    wrap(<ManagerHome businessId="b1" businessName="Test Shop" />);
    expect(await screen.findByText("Today's counter snapshot")).toBeTruthy();
    expect(await screen.findByText("Expected Drawer Cash")).toBeTruthy();
    expect(screen.queryByText("Your Profit")).toBeNull();
    expect(screen.queryByText("Where Sales Went")).toBeNull();
    expect(screen.queryByText(/ratios/i)).toBeNull();
    expect(screen.queryByText("No expenses recorded yet.")).toBeNull();
  });
});
