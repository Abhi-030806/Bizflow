export const UPI_ID_REGEX = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/;

export function isValidUpiId(raw: string | null | undefined): boolean {
  if (!raw) return false;
  return UPI_ID_REGEX.test(raw.trim());
}

/**
 * Builds an NPCI-compliant UPI deep link using encodeURIComponent (spaces as %20, never +).
 * Returns null if UPI ID is missing/invalid or amountPaise <= 0.
 */
export function buildUpiLink(params: {
  upiId: string | null | undefined;
  payeeName: string;
  amountPaise: bigint;
  note?: string;
}): string | null {
  const pa = params.upiId?.trim() ?? "";
  if (!isValidUpiId(pa)) return null;
  if (params.amountPaise <= 0n) return null;

  const rupees = params.amountPaise / 100n;
  const cents = String(params.amountPaise % 100n).padStart(2, "0");
  const am = `${rupees}.${cents}`;
  const pn = (params.payeeName || "Shop").trim().slice(0, 60);
  const tn = (params.note || "Shop Bill").trim().slice(0, 60);

  return `upi://pay?pa=${encodeURIComponent(pa)}&pn=${encodeURIComponent(pn)}&am=${am}&cu=INR&tn=${encodeURIComponent(tn)}`;
}
