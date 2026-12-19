// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import CashClose from "./CashClose";
import { AskToCancelModal, ReturnBillModal } from "./ReturnModals";
import Billing from "./Billing";
import type { BillDetail } from "./api";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function wrap(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const sampleBill: BillDetail = {
  idempotent: false,
  id: "bill-1",
  businessId: "b-1",
  business: { name: "Gupta Store", address: null, phone: null, gstin: null },
  billNumber: "INV-0001",
  clientRequestId: "req-1",
  status: "COMPLETED",
  subtotal: "200.00",
  discountType: "NONE",
  discountAmount: "0.00",
  taxableValue: "190.48",
  totalGst: "9.52",
  grandTotal: "200.00",
  amountPaid: "120.00",
  amountDue: "80.00",
  paymentStatus: "PARTIAL",
  cashTendered: null,
  changeReturned: null,
  note: null,
  createdAt: "2026-12-19T10:00:00Z",
  createdBy: { id: "u-1", name: "Ravi", loginId: "ravi" },
  billedBy: { id: "u-1", name: "Ravi", role: "EMPLOYEE" },
  customer: {
    id: "c-1",
    name: "Ramesh",
    phone: "9876543210",
    currentBalance: "80.00",
    storeCreditBalance: "50.00",
  },
  items: [
    {
      id: "bi-1",
      storeProductId: "p-1",
      productNameSnapshot: "Toor Dal",
      brandSnapshot: "Loose",
      packLabelSnapshot: "Loose (kg)",
      baseUnitSnapshot: "kg",
      hsnCodeSnapshot: null,
      gstRatePctSnapshot: "0",
      priceIsTaxInclusiveSnapshot: true,
      unitPriceSnapshot: "100.00",
      qty: "2",
      returnedQty: "0",
      lineDiscountAmount: "0.00",
      lineBaseAmount: "200.00",
      lineGstAmount: "0.00",
      lineTotal: "200.00",
    },
  ],
  payments: [
    { id: "pm-1", method: "CASH", amount: "120.00", reference: null, createdAt: "2026-12-19T10:00:00Z" },
    { id: "pm-2", method: "UDHAAR", amount: "80.00", reference: null, createdAt: "2026-12-19T10:00:00Z" },
  ],
  settlements: [],
};

describe("Sprint 1 UI", () => {
  it("ReturnBillModal shows Udhaar reduction first, Back to stock vs Damaged, and Return & Exchange", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      json({
        success: true,
        data: {
          id: "cn-1",
          creditNoteNumber: "CN-2627-0001",
          originalBillId: "bill-1",
          originalInvoiceNumber: "INV-0001",
          originalBillDate: "2026-12-19T10:00:00Z",
          type: "RETURN",
          reason: "CHANGED_MIND",
          grandTotal: "200.00",
          items: [],
          refunds: [],
          business: sampleBill.business,
          createdBy: { id: "u-1", name: "Owner" },
          issuedAt: "2026-12-19T11:00:00Z",
        },
      }, 201),
    );
    const onDone = vi.fn().mockResolvedValue(undefined);
    wrap(
      <ReturnBillModal
        businessId="b-1"
        bill={sampleBill}
        onClose={() => {}}
        onDone={onDone}
      />,
    );
    fireEvent.click(screen.getByRole("checkbox"));
    expect(await screen.findByText(/₹80 reduces Udhaar automatically/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Back to stock" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Damaged/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Return & Exchange/i })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Return & Exchange/i }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(onDone).toHaveBeenCalledWith(expect.anything(), "c-1");
    });
  });

  it("AskToCancelModal submits staff cancel request", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      json({
        success: true,
        data: { id: "req-1", billId: "bill-1", reason: "WRONG_ITEM", status: "PENDING" },
      }, 201),
    );
    const onSent = vi.fn().mockResolvedValue(undefined);
    wrap(
      <AskToCancelModal
        businessId="b-1"
        billId="bill-1"
        billNumber="INV-0001"
        onClose={() => {}}
        onSent={onSent}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Send Request" }));
    await waitFor(() => expect(onSent).toHaveBeenCalledTimes(1));
  });

  it("Billing shows Use Store Credit pill when exchange customer has balance", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/products")) {
        return json({
          success: true,
          data: [
            {
              id: "p-1",
              businessId: "b-1",
              catalogVariantId: null,
              itemType: "PACKAGED",
              brand: "Parle",
              name: "Parle-G",
              packLabel: "100 g",
              category: "Biscuits",
              barcode: null,
              hsnCode: null,
              baseUnit: "pcs",
              currentQty: "10",
              mrp: "10.00",
              sellingPrice: "10.00",
              gstRatePct: "5",
              priceIsTaxInclusive: true,
              lowStockThreshold: null,
              trackExpiry: false,
              isActive: true,
              createdAt: "2026-12-19T00:00:00Z",
              updatedAt: "2026-12-19T00:00:00Z",
            },
          ],
        });
      }
      if (url.includes("/customers")) {
        return json({
          success: true,
          data: {
            customers: [
              {
                id: "c-1",
                name: "Ramesh",
                phone: "9876543210",
                currentBalance: "0.00",
                storeCreditBalance: "50.00",
              },
            ],
            summary: { totalPending: "0.00", debtorsCount: 0 },
          },
        });
      }
      return json({ success: true, data: [] });
    });

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/sales?exchangeCustomerId=c-1"]}>
          <Billing businessId="b-1" businessName="Gupta Store" role="OWNER" />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText(/Store Credit: ₹50\.00/)).toBeTruthy();
    fireEvent.click(await screen.findByText(/Parle-G/));
    fireEvent.click(screen.getByRole("button", { name: "Proceed to Payment" }));
    expect(
      await screen.findByRole("button", { name: /Use Store Credit \(₹50\)/ }),
    ).toBeTruthy();
  });

  it("CashClose computes notes total, Short/Matched status, hides Reopen for MANAGER, shows Reopen for OWNER", async () => {
    const preview = (isClosed: boolean) => ({
      date: "2026-12-19",
      isClosed,
      closedRecord: isClosed
        ? {
            id: "dc-1",
            status: "CLOSED",
            expectedCash: "1000.00",
            countedCash: "950.00",
            variance: "-50.00",
            varianceAdjusted: true,
            note: "Missing 50 note",
            closedAt: "2026-12-19T16:00:00Z",
            closedBy: { id: "u-1", name: "Mgr" },
            reopenedAt: null,
            reopenedBy: null,
            reopenReason: null,
            denominationBreakdown: null,
          }
        : null,
      priorDayDate: "2026-12-18",
      priorDayUnclosed: false,
      drawer: {
        openingCash: "500.00",
        cashSales: "600.00",
        cashUdhaarCollected: "0.00",
        cashCapitalAdded: "0.00",
        cashExpenses: "100.00",
        cashSupplierPayments: "0.00",
        cashRefunds: "0.00",
        cashDrawings: "0.00",
        otherCashAdjustment: "0.00",
        expectedCash: "1000.00",
      },
      reference: {
        upiCollected: "250.00",
        cardCollected: "0.00",
        udhaarIssued: "0.00",
        billsCount: 3,
        creditNotesCount: 0,
      },
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/cash-close/preview")) {
        return json({ success: true, data: preview(false) });
      }
      return json({ success: true, data: [] });
    });

    const { unmount } = wrap(<CashClose businessId="b-1" role="MANAGER" />);
    expect(await screen.findByText("Expected Cash in Drawer")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Count notes/ }));
    fireEvent.change(screen.getByLabelText("₹500"), { target: { value: "2" } });
    expect(await screen.findByText("Matched!")).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Actual Cash Counted/), { target: { value: "950" } });
    expect(await screen.findByText("Short by ₹50")).toBeTruthy();
    unmount();

    // Closed state: MANAGER must NOT see Reopen Day; OWNER must see Reopen Day
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/cash-close/preview")) {
        return json({ success: true, data: preview(true) });
      }
      return json({ success: true, data: [] });
    });

    const mgrClosed = wrap(<CashClose businessId="b-1" role="MANAGER" />);
    expect(await screen.findByText("Short by ₹50")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Reopen Day/i })).toBeNull();
    mgrClosed.unmount();

    wrap(<CashClose businessId="b-1" role="OWNER" />);
    expect(await screen.findByRole("button", { name: /Reopen Day/i })).toBeTruthy();
  });
});
