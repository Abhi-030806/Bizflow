import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronUp, Lock, RotateCcw } from "lucide-react";
import {
  closeDay,
  errorMessage,
  getCashCloseHistory,
  getCashClosePreview,
  reopenDay,
  type Role,
} from "./api";
import {
  formatInrCompact,
  formatPaiseCompact,
  parsePaise,
  parseSignedPaise,
} from "./gst";

function istToday() {
  return new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
}

function isNonZero(raw: string): boolean {
  const p = parseSignedPaise(raw);
  return p !== null && p !== 0n;
}

const DENOMS = ["500", "200", "100", "50", "20", "10", "1"] as const;
const DENOM_LABEL: Record<string, string> = {
  "500": "₹500",
  "200": "₹200",
  "100": "₹100",
  "50": "₹50",
  "20": "₹20",
  "10": "₹10",
  "1": "Coins (₹)",
};

export function CashCloseHistoryList({ businessId }: { businessId: string }) {
  const historyQuery = useQuery({
    queryKey: ["cash-close-history", businessId],
    queryFn: () => getCashCloseHistory(businessId),
  });
  const rows = historyQuery.data ?? [];
  if (historyQuery.isLoading) return <p className="meta-line">Loading past closes…</p>;
  if (historyQuery.isError) {
    return <p className="alert alert-error">Could not load day-close history.</p>;
  }
  if (!rows.length) return <p className="empty-box">No closed days yet.</p>;

  return (
    <div className="timeline">
      {rows.map((r) => {
        const varP = parseSignedPaise(r.variance) ?? 0n;
        const statusCls =
          r.status === "REOPENED"
            ? "status-muted tax-badge"
            : varP === 0n
              ? "pill-balanced"
              : varP < 0n
                ? "pill-loss"
                : "pill-warn";
        const statusText =
          r.status === "REOPENED"
            ? "Reopened"
            : varP === 0n
              ? "Matched"
              : varP < 0n
                ? `Short ${formatPaiseCompact(-varP)}`
                : `Extra ${formatPaiseCompact(varP)}`;
        return (
          <div key={r.id} className="timeline-row">
            <div>
              <strong>{r.closeDate}</strong>
              <div className="meta-line">
                Counted {formatInrCompact(r.countedCash)} · Expected{" "}
                {formatInrCompact(r.expectedCash)} · Closed by {r.closedBy.name}
              </div>
              {r.note && <div className="meta-line">Note: {r.note}</div>}
              {r.status === "REOPENED" && r.reopenReason && (
                <div className="meta-line">
                  Reopened by {r.reopenedBy?.name ?? "Owner"}: {r.reopenReason}
                </div>
              )}
            </div>
            <span className={statusCls}>{statusText}</span>
          </div>
        );
      })}
    </div>
  );
}

export default function CashClose({
  businessId,
  role,
}: {
  businessId: string;
  role: Role;
}) {
  const isOwner = role === "OWNER";
  const queryClient = useQueryClient();
  const [date, setDate] = useState(istToday);
  const [countedCash, setCountedCash] = useState("");
  const [note, setNote] = useState("");
  const [adjustDrawer, setAdjustDrawer] = useState(true);
  const [notesOpen, setNotesOpen] = useState(false);
  const [denoms, setDenoms] = useState<Record<string, string>>({});
  const [reopenOpen, setReopenOpen] = useState(false);
  const [reopenReason, setReopenReason] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const previewQuery = useQuery({
    queryKey: ["cash-close-preview", businessId, date],
    queryFn: () => getCashClosePreview(businessId, date),
    enabled: Boolean(date),
  });

  const data = previewQuery.data;
  const expectedPaise = data ? (parseSignedPaise(data.drawer.expectedCash) ?? 0n) : 0n;
  const countedPaise = countedCash.trim() === "" ? null : parsePaise(countedCash);
  const variancePaise = countedPaise === null ? null : countedPaise - expectedPaise;

  const denomTotalPaise = useMemo(() => {
    let total = 0n;
    for (const d of DENOMS) {
      const cnt = Number(denoms[d] || "0");
      if (Number.isFinite(cnt) && cnt > 0) {
        total += BigInt(Math.floor(cnt)) * BigInt(d) * 100n;
      }
    }
    return total;
  }, [denoms]);

  const applyDenoms = (next: Record<string, string>) => {
    setDenoms(next);
    let total = 0;
    for (const d of DENOMS) {
      const cnt = Number(next[d] || "0");
      if (Number.isFinite(cnt) && cnt > 0) {
        total += Math.floor(cnt) * Number(d);
      }
    }
    setCountedCash(total > 0 ? String(total) : "");
  };

  const invalidateAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["cash-close-preview", businessId] }),
      queryClient.invalidateQueries({ queryKey: ["cash-close-history", businessId] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard-home", businessId] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard-ops", businessId] }),
      queryClient.invalidateQueries({ queryKey: ["books", businessId] }),
    ]);
  };

  const closeMutation = useMutation({
    mutationFn: () => {
      const cleanDenoms: Record<string, number> = {};
      let hasDenoms = false;
      for (const d of DENOMS) {
        const cnt = Math.floor(Number(denoms[d] || "0"));
        if (cnt > 0) {
          cleanDenoms[d] = cnt;
          hasDenoms = true;
        }
      }
      return closeDay(businessId, {
        date,
        countedCash: countedCash.trim(),
        note: note.trim() || null,
        adjustDrawer,
        denominationBreakdown: hasDenoms ? cleanDenoms : null,
      });
    },
    onSuccess: async () => {
      setError("");
      setNotice(`Day ${date} closed.`);
      setCountedCash("");
      setNote("");
      setDenoms({});
      await invalidateAll();
    },
    onError: (err) => {
      setNotice("");
      setError(errorMessage(err));
    },
  });

  const reopenMutation = useMutation({
    mutationFn: () => reopenDay(businessId, date, reopenReason.trim()),
    onSuccess: async () => {
      setError("");
      setNotice(`Day ${date} reopened.`);
      setReopenOpen(false);
      setReopenReason("");
      await invalidateAll();
    },
    onError: (err) => {
      setNotice("");
      setError(errorMessage(err));
    },
  });

  const handleCloseSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setNotice("");
    if (countedPaise === null) {
      setError("Enter the actual cash counted in your drawer.");
      return;
    }
    if (variancePaise !== null && variancePaise !== 0n && !note.trim()) {
      setError("Please add a short note explaining why the cash is short or extra.");
      return;
    }
    closeMutation.mutate();
  };

  const closed = data?.isClosed ? data.closedRecord : null;
  const closedVarPaise = closed ? (parseSignedPaise(closed.variance) ?? 0n) : 0n;

  return (
    <div className="stack">
      <div className="row flex-wrap">
        <small>Match physical cash in your drawer (Galla)</small>
        <label className="row gap-2" style={{ fontSize: 13 }}>
          <span>Date</span>
          <input
            type="date"
            aria-label="Close date"
            className="date-input"
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              setError("");
              setNotice("");
              setReopenOpen(false);
            }}
          />
        </label>
      </div>

      {data?.priorDayUnclosed && !closed && (
        <div className="helper-note-amber row flex-wrap">
          <span>
            Yesterday ({data.priorDayDate}) has not been closed yet.
          </span>
          <button
            type="button"
            className="chip chip-sm"
            onClick={() => setDate(data.priorDayDate)}
          >
            Close {data.priorDayDate}
          </button>
        </div>
      )}

      {notice && (
        <p className="alert alert-ok" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="alert alert-error" role="alert">
          {error}
        </p>
      )}

      {previewQuery.isLoading ? (
        <section>Loading drawer balance…</section>
      ) : previewQuery.isError || !data ? (
        <section className="alert alert-error">
          Could not load cash-close details.
        </section>
      ) : (
        <>
          <div className="home-grid-2">
            {/* Card 1: Cash in Drawer (Galla) */}
            <section aria-labelledby="galla-heading">
              <div className="row mb-3">
                <h2 id="galla-heading">Cash in Drawer (Galla)</h2>
                {closed && (
                  <span className="pill-balanced inline-flex items-center gap-1">
                    <Lock size={12} aria-hidden /> Closed
                  </span>
                )}
              </div>
              <div className="bs-row">
                <span>Opening Cash</span>
                <strong className="num-col">
                  {formatInrCompact(data.drawer.openingCash)}
                </strong>
              </div>
              <div className="bs-row">
                <span>+ Cash Sales</span>
                <strong className="num-col text-ok">
                  {formatInrCompact(data.drawer.cashSales)}
                </strong>
              </div>
              {isNonZero(data.drawer.cashUdhaarCollected) && (
                <div className="bs-row">
                  <span>+ Cash Udhaar Received</span>
                  <strong className="num-col text-ok">
                    {formatInrCompact(data.drawer.cashUdhaarCollected)}
                  </strong>
                </div>
              )}
              {isNonZero(data.drawer.cashCapitalAdded) && (
                <div className="bs-row">
                  <span>+ Owner Cash Added</span>
                  <strong className="num-col text-ok">
                    {formatInrCompact(data.drawer.cashCapitalAdded)}
                  </strong>
                </div>
              )}
              <div className="bs-row">
                <span>− Cash Expenses</span>
                <strong className="num-col">
                  {formatInrCompact(data.drawer.cashExpenses)}
                </strong>
              </div>
              {isNonZero(data.drawer.cashSupplierPayments) && (
                <div className="bs-row">
                  <span>− Stock Paid in Cash</span>
                  <strong className="num-col">
                    {formatInrCompact(data.drawer.cashSupplierPayments)}
                  </strong>
                </div>
              )}
              {isNonZero(data.drawer.cashRefunds) && (
                <div className="bs-row">
                  <span>− Cash Refunds</span>
                  <strong className="num-col">
                    {formatInrCompact(data.drawer.cashRefunds)}
                  </strong>
                </div>
              )}
              {isNonZero(data.drawer.cashDrawings) && (
                <div className="bs-row">
                  <span>− Owner Cash Taken</span>
                  <strong className="num-col">
                    {formatInrCompact(data.drawer.cashDrawings)}
                  </strong>
                </div>
              )}
              {isNonZero(data.drawer.otherCashAdjustment) && (
                <div className="bs-row">
                  <span>Other cash adjustment</span>
                  <strong className="num-col">
                    {formatInrCompact(data.drawer.otherCashAdjustment)}
                  </strong>
                </div>
              )}
              <div className="bs-total">
                <span>Expected Cash in Drawer</span>
                <span className="num-col">
                  {formatInrCompact(
                    closed ? closed.expectedCash : data.drawer.expectedCash,
                  )}
                </span>
              </div>
            </section>

            {/* Card 2: Count Your Cash (or Closed Summary) */}
            {closed ? (
              <section aria-labelledby="closed-summary-heading">
                <h2 id="closed-summary-heading" className="mb-3">
                  Day Closed
                </h2>
                <div className="balance-card mb-3">
                  <small>Actual Cash Counted</small>
                  <strong>{formatInrCompact(closed.countedCash)}</strong>
                  <span
                    className={
                      closedVarPaise === 0n
                        ? "pill-balanced"
                        : closedVarPaise < 0n
                          ? "pill-loss"
                          : "pill-warn"
                    }
                  >
                    {closedVarPaise === 0n
                      ? "Matched!"
                      : closedVarPaise < 0n
                        ? `Short by ${formatPaiseCompact(-closedVarPaise)}`
                        : `Extra ${formatPaiseCompact(closedVarPaise)}`}
                  </span>
                </div>
                <p className="meta-line">
                  Closed by {closed.closedBy.name} at{" "}
                  {new Date(closed.closedAt).toLocaleString("en-IN", {
                    timeZone: "Asia/Kolkata",
                    day: "2-digit",
                    month: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </p>
                {closed.note && (
                  <p className="helper-note mt-2">Note: {closed.note}</p>
                )}
                {closed.varianceAdjusted && (
                  <p className="meta-line mt-2">
                    Cash balance was adjusted to match counted cash.
                  </p>
                )}

                {isOwner && !reopenOpen && (
                  <button
                    type="button"
                    className="btn btn-secondary mt-4"
                    onClick={() => setReopenOpen(true)}
                  >
                    <RotateCcw size={15} aria-hidden /> Reopen Day
                  </button>
                )}
                {isOwner && reopenOpen && (
                  <form
                    className="reset-panel"
                    onSubmit={(e) => {
                      e.preventDefault();
                      reopenMutation.mutate();
                    }}
                  >
                    <h3>Reopen {date}</h3>
                    <label className="field">
                      <span>Reason (required)</span>
                      <input
                        required
                        value={reopenReason}
                        onChange={(e) => setReopenReason(e.target.value)}
                        placeholder="Forgot to enter evening expense"
                      />
                    </label>
                    <div className="modal-actions mt-3">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setReopenOpen(false)}
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="btn btn-primary btn-sm"
                        disabled={reopenMutation.isPending || !reopenReason.trim()}
                      >
                        {reopenMutation.isPending ? "Reopening…" : "Confirm Reopen"}
                      </button>
                    </div>
                  </form>
                )}
              </section>
            ) : (
              <section aria-labelledby="count-cash-heading">
                <h2 id="count-cash-heading" className="mb-3">
                  Count Your Cash
                </h2>
                <form className="auth-form" style={{ marginTop: 0 }} onSubmit={handleCloseSubmit}>
                  <label className="field">
                    <span>Actual Cash Counted (₹)</span>
                    <input
                      autoFocus
                      required
                      type="text"
                      inputMode="decimal"
                      style={{ fontSize: 22, fontWeight: 800, padding: "12px 14px" }}
                      value={countedCash}
                      onChange={(e) => setCountedCash(e.target.value)}
                      placeholder="0"
                    />
                  </label>

                  <div>
                    <button
                      type="button"
                      className="summary-toggle-btn"
                      aria-expanded={notesOpen}
                      onClick={() => setNotesOpen(!notesOpen)}
                    >
                      Count notes (₹500, ₹200…)
                      {notesOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                    </button>
                    {notesOpen && (
                      <div className="sub-card mt-2">
                        <div className="inv-form">
                          {DENOMS.map((d) => (
                            <label key={d} className="field">
                              <span>{DENOM_LABEL[d]}</span>
                              <input
                                type="number"
                                min={0}
                                step={1}
                                value={denoms[d] ?? ""}
                                onChange={(e) =>
                                  applyDenoms({ ...denoms, [d]: e.target.value })
                                }
                                placeholder="0"
                              />
                            </label>
                          ))}
                        </div>
                        <p className="meta-line mt-2">
                          Notes total: <strong>{formatPaiseCompact(denomTotalPaise)}</strong>
                        </p>
                      </div>
                    )}
                  </div>

                  {variancePaise !== null && (
                    <div>
                      <span
                        className={
                          variancePaise === 0n
                            ? "pill-balanced"
                            : variancePaise < 0n
                              ? "pill-loss"
                              : "pill-warn"
                        }
                        role="status"
                      >
                        {variancePaise === 0n
                          ? "Matched!"
                          : variancePaise < 0n
                            ? `Short by ${formatPaiseCompact(-variancePaise)}`
                            : `Extra ${formatPaiseCompact(variancePaise)}`}
                      </span>
                    </div>
                  )}

                  <label className="field">
                    <span>
                      Note{" "}
                      {variancePaise !== null && variancePaise !== 0n
                        ? "(required)"
                        : "(optional)"}
                    </span>
                    <input
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="Explain any short or extra cash"
                    />
                  </label>

                  {variancePaise !== null && variancePaise !== 0n && (
                    <label className="toggle-row">
                      <input
                        type="checkbox"
                        checked={adjustDrawer}
                        onChange={(e) => setAdjustDrawer(e.target.checked)}
                      />
                      <span>Adjust cash balance to match counted cash</span>
                    </label>
                  )}

                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={closeMutation.isPending}
                  >
                    {closeMutation.isPending ? "Closing…" : "Close Day"}
                  </button>
                </form>
              </section>
            )}
          </div>

          {/* Card 3: Quiet non-cash reference */}
          <section aria-labelledby="non-cash-ref-heading">
            <h3 id="non-cash-ref-heading" className="pos-title mb-2">
              UPI &amp; Card (Not in drawer)
            </h3>
            <div className="summary-strip">
              <span>
                UPI received: <strong>{formatInrCompact(data.reference.upiCollected)}</strong>
              </span>
              <span>
                Card received: <strong>{formatInrCompact(data.reference.cardCollected)}</strong>
              </span>
              <span>
                New Udhaar: <strong>{formatInrCompact(data.reference.udhaarIssued)}</strong>
              </span>
              <span>
                Bills: <strong>{data.reference.billsCount}</strong>
              </span>
              <span>
                Returns: <strong>{data.reference.creditNotesCount}</strong>
              </span>
            </div>
          </section>

          <section aria-labelledby="past-closes-heading">
            <h3 id="past-closes-heading" className="pos-title mb-3">
              Past Closes
            </h3>
            <CashCloseHistoryList businessId={businessId} />
          </section>
        </>
      )}
    </div>
  );
}
