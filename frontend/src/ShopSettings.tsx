import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  errorMessage,
  getShopSettings,
  updateShopSettings,
  type PrintFormat,
} from "./api";
import UpiQrCard from "./UpiQrCard";
import { isValidUpiId } from "./upi";

export default function ShopSettings({ businessId }: { businessId: string }) {
  const queryClient = useQueryClient();
  const settingsQuery = useQuery({
    queryKey: ["shop-settings", businessId],
    queryFn: () => getShopSettings(businessId),
  });

  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [phone, setPhone] = useState("");
  const [gstin, setGstin] = useState("");
  const [upiId, setUpiId] = useState("");
  const [upiPayeeName, setUpiPayeeName] = useState("");
  const [receiptFooter, setReceiptFooter] = useState("Thank you! Visit again.");
  const [defaultPrintFormat, setDefaultPrintFormat] =
    useState<PrintFormat>("THERMAL_80");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const s = settingsQuery.data;
    if (!s) return;
    setName(s.name);
    setAddress(s.address ?? "");
    setPhone(s.phone ?? "");
    setGstin(s.gstin ?? "");
    setUpiId(s.upiId ?? "");
    setUpiPayeeName(s.upiPayeeName ?? s.name);
    setReceiptFooter(s.receiptFooter ?? "Thank you! Visit again.");
    setDefaultPrintFormat(s.defaultPrintFormat);
  }, [settingsQuery.data]);

  const mutation = useMutation({
    mutationFn: () =>
      updateShopSettings(businessId, {
        name: name.trim(),
        address: address.trim() || null,
        phone: phone.trim() || null,
        gstin: gstin.trim().toUpperCase() || null,
        upiId: upiId.trim() || null,
        upiPayeeName: upiPayeeName.trim() || null,
        receiptFooter: receiptFooter.trim() || null,
        defaultPrintFormat,
      }),
    onSuccess: async () => {
      setError("");
      setNotice("Shop & receipt settings saved.");
      await queryClient.invalidateQueries({
        queryKey: ["shop-settings", businessId],
      });
    },
    onError: (err) => {
      setNotice("");
      setError(errorMessage(err));
    },
  });

  if (settingsQuery.isLoading) return <section>Loading shop settings…</section>;
  if (settingsQuery.isError) {
    return (
      <section className="alert alert-error">Could not load shop settings.</section>
    );
  }

  return (
    <div className="home-grid-2">
      <section aria-labelledby="shop-settings-heading">
        <h2 id="shop-settings-heading" className="mb-3">
          Shop &amp; Receipt Details
        </h2>
        <form
          className="auth-form"
          style={{ marginTop: 0 }}
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            setError("");
            setNotice("");
            mutation.mutate();
          }}
        >
          <label className="field">
            <span>Shop Name</span>
            <input required value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="field">
            <span>Address (printed on receipts)</span>
            <input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Shop 12, Main Market"
            />
          </label>
          <div className="inv-form">
            <label className="field">
              <span>Phone</span>
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="9876543210"
              />
            </label>
            <label className="field">
              <span>GSTIN (optional, 15 chars)</span>
              <input
                value={gstin}
                onChange={(e) => setGstin(e.target.value.toUpperCase())}
                maxLength={15}
                placeholder="27ABCDE1234F1Z5"
              />
            </label>
          </div>

          <div className="inv-form">
            <label className="field">
              <span>Store UPI ID</span>
              <input
                value={upiId}
                onChange={(e) => setUpiId(e.target.value)}
                placeholder="myshop@upi"
              />
            </label>
            <label className="field">
              <span>UPI Payee Name</span>
              <input
                value={upiPayeeName}
                onChange={(e) => setUpiPayeeName(e.target.value)}
                placeholder={name || "Shop Name"}
              />
            </label>
          </div>

          <label className="field">
            <span>Receipt Footer Note</span>
            <input
              value={receiptFooter}
              onChange={(e) => setReceiptFooter(e.target.value)}
              placeholder="Thank you! Visit again."
            />
          </label>

          <div className="field">
            <span>Default Print Paper Size</span>
            <div className="chip-group">
              {(
                [
                  ["THERMAL_58", "58mm Thermal"],
                  ["THERMAL_80", "80mm Thermal"],
                  ["A4", "A4 Invoice"],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  className={`chip chip-sm ${defaultPrintFormat === k ? "chip-active" : ""}`}
                  onClick={() => setDefaultPrintFormat(k)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {error && (
            <p className="alert alert-error" role="alert">
              {error}
            </p>
          )}
          {notice && (
            <p className="alert alert-ok" role="status">
              {notice}
            </p>
          )}

          <button type="submit" className="btn btn-primary" disabled={mutation.isPending}>
            {mutation.isPending ? "Saving…" : "Save Settings"}
          </button>
        </form>
      </section>

      <section aria-labelledby="upi-preview-heading">
        <h2 id="upi-preview-heading" className="mb-3">
          Live UPI QR Preview (₹1.00 Test)
        </h2>
        {isValidUpiId(upiId) ? (
          <UpiQrCard
            upiId={upiId.trim()}
            payeeName={upiPayeeName.trim() || name || "Shop"}
            amountPaise={100n}
            note="Test QR"
            role="OWNER"
          />
        ) : (
          <p className="empty-box">
            Enter a valid store UPI ID (like <code>myshop@upi</code>) to preview
            and scan-test your QR right here.
          </p>
        )}
      </section>
    </div>
  );
}
