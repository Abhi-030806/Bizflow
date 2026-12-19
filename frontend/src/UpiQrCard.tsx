import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import QRCode from "qrcode";
import { Check, Copy } from "lucide-react";
import { formatPaise } from "./gst";
import { buildUpiLink, isValidUpiId } from "./upi";
import type { Role } from "./api";

export default function UpiQrCard({
  upiId,
  payeeName,
  amountPaise,
  note,
  role,
  compact = false,
}: {
  upiId: string | null | undefined;
  payeeName: string;
  amountPaise: bigint;
  note?: string;
  role?: Role;
  compact?: boolean;
}) {
  const [svgSrc, setSvgSrc] = useState<string>("");
  const [copied, setCopied] = useState(false);

  const link = buildUpiLink({ upiId, payeeName, amountPaise, note });

  useEffect(() => {
    let active = true;
    if (!link) {
      setSvgSrc("");
      return;
    }
    QRCode.toString(link, {
      type: "svg",
      width: compact ? 156 : 196,
      margin: 2,
      color: { dark: "#000000", light: "#ffffff" },
    })
      .then((svg) => {
        if (!active) return;
        setSvgSrc(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
      })
      .catch(() => {
        if (active) setSvgSrc("");
      });
    return () => {
      active = false;
    };
  }, [compact, link]);

  if (amountPaise <= 0n) return null;

  if (!isValidUpiId(upiId)) {
    return (
      <div className="helper-note" role="status">
        {role === "OWNER" ? (
          <>
            Add store UPI ID in{" "}
            <Link to="/settings" style={{ textDecoration: "underline", fontWeight: 700 }}>
              Shop Settings
            </Link>{" "}
            to display a payment QR.
          </>
        ) : (
          "Ask the Owner to add a store UPI ID in Shop Settings to show a payment QR."
        )}
      </div>
    );
  }

  return (
    <div
      className="upi-qr-card"
      data-upi-link={link ?? undefined}
      aria-label="Dynamic UPI Payment QR"
    >
      <div className="upi-qr-box">
        {svgSrc ? (
          <img
            src={svgSrc}
            alt={`UPI QR for ${formatPaise(amountPaise)}`}
            width={compact ? 156 : 196}
            height={compact ? 156 : 196}
          />
        ) : (
          <span className="meta-line">Generating QR…</span>
        )}
      </div>
      <div className="upi-qr-meta">
        <strong>{payeeName}</strong>
        <div className="meta-line">{upiId}</div>
        <div className="upi-qr-amount">{formatPaise(amountPaise)}</div>
        {link && (
          <button
            type="button"
            className="btn btn-secondary btn-sm mt-1"
            onClick={() => {
              void navigator.clipboard?.writeText(link).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
              });
            }}
          >
            {copied ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}
            {copied ? "Copied" : "Copy UPI Link"}
          </button>
        )}
        <p className="meta-line mt-1">
          Confirm payment received in your UPI app before completing the bill.
        </p>
      </div>
    </div>
  );
}
