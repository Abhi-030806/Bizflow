// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { amountToIndianWords } from "./amountToWords";
import { buildUpiLink, isValidUpiId } from "./upi";
import {
  buildBillShareText,
  buildCreditNoteShareText,
  buildWhatsAppUrl,
  normalizeIndianPhone,
} from "./shareBill";
import { loadHeldBills, saveHeldBills } from "./heldBills";
import UpiQrCard from "./UpiQrCard";
import ReceiptPrintView from "./ReceiptPrintView";
import Billing from "./Billing";
import type { BillDetail, CreditNoteDetail, StoreProduct } from "./api";

beforeEach(() => {
  window.localStorage.clear();
});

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

const sampleProduct: StoreProduct = {
  id: "p-1",
  businessId: "b-1",
  catalogVariantId: null,
  itemType: "PACKAGED",
  brand: "Parle",
  name: "Parle-G Gold",
  packLabel: "100 g",
  category: "Biscuits",
  barcode: "2000000000015",
  hsnCode: "1905",
  baseUnit: "pcs",
  currentQty: "10",
  mrp: "10.00",
  sellingPrice: "10.00",
  gstRatePct: "5",
  priceIsTaxInclusive: true,
  lowStockThreshold: "2",
  trackExpiry: false,
  isActive: true,
  isLowStock: false,
  createdAt: "2026-12-19T10:00:00Z",
  updatedAt: "2026-12-19T10:00:00Z",
};

const sampleBill: BillDetail = {
  idempotent: false,
  id: "bill-1",
  businessId: "b-1",
  business: {
    name: "Gupta Kirana Store",
    address: "12 Main Market",
    phone: "9876543210",
    gstin: "08ABCDE1234F1Z5",
    upiId: "gupta@upi",
    upiPayeeName: "Gupta Kirana",
    receiptFooter: "Visit again!",
    defaultPrintFormat: "THERMAL_80",
  },
  billNumber: "INV-0001",
  clientRequestId: "req-1",
  status: "COMPLETED",
  subtotal: "100.00",
  discountType: "NONE",
  discountAmount: "0.00",
  taxableValue: "95.24",
  totalGst: "4.76",
  grandTotal: "100.00",
  amountPaid: "60.00",
  amountDue: "40.00",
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
    currentBalance: "40.00",
  },
  items: [
    {
      id: "bi-1",
      storeProductId: "p-1",
      productNameSnapshot: "Parle-G Gold",
      brandSnapshot: "Parle",
      packLabelSnapshot: "100 g",
      baseUnitSnapshot: "pcs",
      hsnCodeSnapshot: "1905",
      gstRatePctSnapshot: "5",
      priceIsTaxInclusiveSnapshot: true,
      unitPriceSnapshot: "10.00",
      unitCostSnapshot: "7.00",
      qty: "10",
      lineDiscountAmount: "0.00",
      lineBaseAmount: "95.24",
      lineGstAmount: "4.76",
      lineTotal: "100.00",
    },
  ],
  payments: [
    { id: "pm-1", method: "UPI", amount: "60.00", reference: null, createdAt: "2026-12-19T10:00:00Z" },
    { id: "pm-2", method: "UDHAAR", amount: "40.00", reference: null, createdAt: "2026-12-19T10:00:00Z" },
  ],
  settlements: [],
};

describe("Sprint 2 pure helpers", () => {
  it("converts Indian currency amounts to words accurately", () => {
    expect(amountToIndianWords(0n)).toBe("Rupees Zero Only");
    expect(amountToIndianWords(14000n)).toBe("Rupees One Hundred Forty Only");
    expect(amountToIndianWords(1250050n)).toBe(
      "Rupees Twelve Thousand Five Hundred and Fifty Paise Only",
    );
    expect(amountToIndianWords(15000000n)).toBe("Rupees One Lakh Fifty Thousand Only");
    expect(amountToIndianWords(1000000000n)).toBe("Rupees One Crore Only");
  });

  it("builds NPCI UPI links with %20 encoding and exact 2 decimals", () => {
    expect(isValidUpiId("gupta@upi")).toBe(true);
    expect(isValidUpiId("bad-id")).toBe(false);
    const link = buildUpiLink({
      upiId: "gupta@upi",
      payeeName: "Gupta Kirana Store",
      amountPaise: 6000n,
      note: "Bill 1",
    });
    expect(link).toBe(
      "upi://pay?pa=gupta%40upi&pn=Gupta%20Kirana%20Store&am=60.00&cu=INR&tn=Bill%201",
    );
    expect(link).not.toContain("+");
    expect(buildUpiLink({ upiId: "gupta@upi", payeeName: "X", amountPaise: 0n })).toBeNull();
  });

  it("normalizes Indian phone numbers and builds WhatsApp share text", () => {
    expect(normalizeIndianPhone("9876543210")).toBe("919876543210");
    expect(normalizeIndianPhone("+91 98765-43210")).toBe("919876543210");
    expect(normalizeIndianPhone("09876543210")).toBe("919876543210");
    expect(normalizeIndianPhone("12345")).toBeNull();

    const dueText = buildBillShareText(sampleBill, sampleBill.business);
    expect(dueText).toContain("Udhaar Due: ₹40.00");
    expect(dueText).toContain("Pay via UPI: gupta@upi");

    const paidBill: BillDetail = { ...sampleBill, amountDue: "0.00", amountPaid: "100.00" };
    const paidText = buildBillShareText(paidBill, sampleBill.business);
    expect(paidText).not.toContain("Udhaar Due");
    expect(paidText).not.toContain("Pay via UPI");

    const manyItemsBill: BillDetail = {
      ...sampleBill,
      items: Array.from({ length: 22 }, (_, i) => ({
        ...sampleBill.items[0],
        id: `item-${i}`,
        productNameSnapshot: `Item ${i + 1}`,
      })),
    };
    expect(buildBillShareText(manyItemsBill, sampleBill.business)).toContain(
      "...and 4 more items",
    );

    expect(buildWhatsAppUrl("Hello", "123")).toBe("https://wa.me/?text=Hello");
    expect(buildWhatsAppUrl("Hello", "9876543210")).toBe(
      "https://wa.me/919876543210?text=Hello",
    );

    const cn: CreditNoteDetail = {
      idempotent: false,
      id: "cn-1",
      fyCode: "2627",
      business: sampleBill.business,
      creditNoteNumber: "CN-2627-0001",
      originalBillId: "bill-1",
      originalInvoiceNumber: "INV-0001",
      originalBillDate: "2026-12-19T10:00:00Z",
      type: "RETURN",
      reason: "WRONG_ITEM",
      reasonNote: null,
      subtotal: "10.00",
      discountAmount: "0.00",
      taxableAmount: "9.52",
      cgstAmount: "0.24",
      sgstAmount: "0.24",
      totalGst: "0.48",
      grandTotal: "10.00",
      issuedAt: "2026-12-19T11:00:00Z",
      customer: sampleBill.customer,
      createdBy: { id: "u-1", name: "Owner" },
      items: [
        {
          id: "cni-1",
          billItemId: "bi-1",
          storeProductId: "p-1",
          productNameSnapshot: "Parle-G Gold",
          brandSnapshot: "Parle",
          packLabelSnapshot: "100 g",
          baseUnitSnapshot: "pcs",
          gstRatePctSnapshot: "5",
          condition: "RESTOCK",
          unitPriceSnapshot: "10.00",
          qty: "1",
          taxableAmount: "9.52",
          cgstAmount: "0.24",
          sgstAmount: "0.24",
          discountShare: "0.00",
          lineTotal: "10.00",
        },
      ],
      refunds: [{ id: "rf-1", method: "CASH", amount: "10.00" }],
    };
    const cnText = buildCreditNoteShareText(cn, sampleBill.business);
    expect(cnText).toContain("CREDIT NOTE: CN-2627-0001");
    expect(cnText).toContain("Ref Bill: INV-0001");
  });

  it("scopes held bills strictly per businessId and userId", () => {
    saveHeldBills("b-1", "u-1", [
      {
        id: "h-1",
        label: "Ravi draft",
        items: [],
        customer: null,
        discount: "",
        note: "",
        createdAt: new Date().toISOString(),
      },
    ]);
    expect(loadHeldBills("b-1", "u-1")).toHaveLength(1);
    expect(loadHeldBills("b-1", "u-2")).toHaveLength(0);
    expect(loadHeldBills("b-2", "u-1")).toHaveLength(0);
  });
});

describe("Sprint 2 UI components", () => {
  it("renders local SVG QR code and role-aware missing UPI guidance", async () => {
    wrap(
      <UpiQrCard
        upiId="gupta@upi"
        payeeName="Gupta Kirana"
        amountPaise={6000n}
        role="EMPLOYEE"
      />,
    );
    await waitFor(() => {
      const img = screen.getByRole("img", { name: /UPI QR for ₹60.00/i });
      expect(img.getAttribute("src")).toContain("data:image/svg+xml");
    });

    cleanup();
    wrap(<UpiQrCard upiId={null} payeeName="Shop" amountPaise={6000n} role="OWNER" />);
    expect(screen.getByRole("link", { name: /Shop Settings/i })).toBeTruthy();

    cleanup();
    wrap(<UpiQrCard upiId={null} payeeName="Shop" amountPaise={6000n} role="EMPLOYEE" />);
    expect(screen.queryByRole("link", { name: /Shop Settings/i })).toBeNull();
    expect(screen.getByText(/Ask the Owner/i)).toBeTruthy();
  });

  it("ReceiptPrintView switches 58mm/80mm/A4, persists choice, shows words on A4, and hides cost", () => {
    wrap(<ReceiptPrintView doc={{ kind: "BILL", data: sampleBill }} onClose={() => {}} />);
    expect(screen.getByText("TAX INVOICE")).toBeTruthy();
    expect(screen.queryByText("7.00")).toBeNull(); // no cost leak

    fireEvent.click(screen.getByRole("button", { name: "A4" }));
    expect(screen.getByText(/Amount in words:/i)).toBeTruthy();
    expect(screen.getByText(/Rupees One Hundred Only/i)).toBeTruthy();
    expect(window.localStorage.getItem("bizflow:print-format:v1")).toBe("A4");

    fireEvent.click(screen.getByRole("button", { name: "58mm" }));
    expect(window.localStorage.getItem("bizflow:print-format:v1")).toBe("THERMAL_58");
  });

  it("Billing supports Hold/Resume reconciliation, split UPI QR amount, and F2/F4/F8/Esc shortcuts", async () => {
    let price = "10.00";
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/settings")) {
        return json({
          success: true,
          data: {
            id: "b-1",
            name: "Gupta Kirana",
            address: null,
            phone: null,
            gstin: null,
            upiId: "gupta@upi",
            upiPayeeName: "Gupta Kirana",
            receiptFooter: "Visit again!",
            defaultPrintFormat: "THERMAL_80",
          },
        });
      }
      if (url.includes("/products")) {
        return json({
          success: true,
          data: [{ ...sampleProduct, sellingPrice: price }],
        });
      }
      return json({ success: true, data: { customers: [], summary: { totalPending: "0.00", debtorsCount: 0 } } });
    });

    wrap(
      <Billing
        businessId="b-1"
        businessName="Gupta Kirana"
        role="EMPLOYEE"
        userId="u-emp-1"
      />,
    );

    const productBtn = await screen.findByRole("button", { name: /Parle-G Gold/i });
    fireEvent.click(productBtn);
    fireEvent.click(productBtn); // qty 2 -> ₹20

    // F4 opens Hold modal
    fireEvent.keyDown(window, { key: "F4" });
    const labelInput = await screen.findByPlaceholderText(/Bill #1/i);
    fireEvent.change(labelInput, { target: { value: "Uncle in blue" } });
    fireEvent.click(screen.getByRole("button", { name: "Save to Held" }));

    expect(await screen.findByRole("button", { name: /Held \(1\)/i })).toBeTruthy();
    expect(loadHeldBills("b-1", "u-emp-1")).toHaveLength(1);

    // Simulate price change while parked, then Resume
    price = "12.00";
    fireEvent.click(screen.getByRole("button", { name: /Held \(1\)/i }));
    fireEvent.click(screen.getByRole("button", { name: "Resume" }));

    await waitFor(() => {
      expect(screen.getByText(/price changed: ₹10.00 → ₹12.00/i)).toBeTruthy();
    });

    // F8 opens Payment modal
    fireEvent.keyDown(window, { key: "F8" });
    expect(await screen.findByRole("dialog", { name: "Payment" })).toBeTruthy();

    // Switch to UPI and verify dynamic QR link uses ₹24.00
    fireEvent.click(screen.getByRole("button", { name: "UPI" }));
    await waitFor(() => {
      const qr = screen.getByLabelText("Dynamic UPI Payment QR");
      expect(qr.getAttribute("data-upi-link")).toContain("am=24.00");
    });

    // Split payment: UPI 10.00 -> QR updates live to am=10.00
    const upiInput = screen.getByLabelText("UPI amount");
    fireEvent.change(upiInput, { target: { value: "10.00" } });
    await waitFor(() => {
      const qr = screen.getByLabelText("Dynamic UPI Payment QR");
      expect(qr.getAttribute("data-upi-link")).toContain("am=10.00");
    });

    // Esc closes Payment modal
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Payment" })).toBeNull();
    });

    // F2 focuses search
    fireEvent.keyDown(window, { key: "F2" });
    expect(document.activeElement).toBe(
      screen.getByLabelText("Search store products or scan barcode"),
    );
  });
});
