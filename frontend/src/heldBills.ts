export interface HeldBillItem {
  storeProductId: string;
  qty: string;
  unit: string;
  barcode: string | null;
  brandSnapshot: string | null;
  nameSnapshot: string;
  packLabelSnapshot: string | null;
  priceSnapshot: string;
  gstRatePctSnapshot: string;
  priceIsTaxInclusiveSnapshot: boolean;
}

export interface HeldBill {
  id: string;
  label: string;
  items: HeldBillItem[];
  customer: {
    id: string;
    name: string;
    phone: string | null;
    currentBalance: string;
    storeCreditBalance?: string;
  } | null;
  discount: string;
  note: string;
  createdAt: string;
}

export const MAX_HELD_BILLS = 10;

export function heldBillsStorageKey(businessId: string, userId: string): string {
  return `bizflow:held-bills:v1:${businessId}:${userId}`;
}

export function loadHeldBills(businessId: string, userId: string): HeldBill[] {
  if (typeof window === "undefined" || !businessId || !userId) return [];
  try {
    const raw = window.localStorage.getItem(heldBillsStorageKey(businessId, userId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (x): x is HeldBill =>
          Boolean(x) &&
          typeof x === "object" &&
          typeof (x as HeldBill).id === "string" &&
          typeof (x as HeldBill).label === "string" &&
          Array.isArray((x as HeldBill).items) &&
          typeof (x as HeldBill).createdAt === "string",
      )
      .slice(0, MAX_HELD_BILLS);
  } catch {
    return [];
  }
}

export function saveHeldBills(
  businessId: string,
  userId: string,
  bills: HeldBill[],
): void {
  if (typeof window === "undefined" || !businessId || !userId) return;
  try {
    window.localStorage.setItem(
      heldBillsStorageKey(businessId, userId),
      JSON.stringify(bills.slice(0, MAX_HELD_BILLS)),
    );
  } catch {
    // Ignore storage quota / privacy mode errors safely.
  }
}

export function defaultHeldLabel(
  existingCount: number,
  customerName?: string | null,
  now = new Date(),
): string {
  if (customerName?.trim()) return customerName.trim();
  const timeStr = now.toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  return `Bill #${existingCount + 1} · ${timeStr.toLowerCase()}`;
}

export function isHeldOlderThan24h(iso: string, nowMs = Date.now()): boolean {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return false;
  return nowMs - t > 24 * 60 * 60 * 1000;
}
