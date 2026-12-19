import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createExpense,
  errorMessage,
  listExpenses,
  voidExpense,
  type ExpenseCategory,
  type ExpenseMethod,
  type Role,
} from "./api";
import { formatInrCompact } from "./gst";

export const OWNER_CATEGORIES: Array<[ExpenseCategory, string]> = [
  ["TEA_SNACKS", "Tea & Snacks"],
  ["UTILITIES", "Utilities"],
  ["DELIVERY", "Delivery"],
  ["SUPPLIES", "Supplies"],
  ["MAINTENANCE", "Maintenance"],
  ["STAFF_ADVANCE", "Staff Advance"],
  ["OTHER", "Other"],
];

// Staff see only plain petty expense categories (no Staff Advance).
const STAFF_CATEGORIES: Array<[ExpenseCategory, string]> = [
  ["TEA_SNACKS", "Tea & Snacks"],
  ["DELIVERY", "Delivery"],
  ["SUPPLIES", "Supplies"],
  ["MAINTENANCE", "Maintenance"],
  ["OTHER", "Other"],
];

export const CATEGORY_LABEL = Object.fromEntries(OWNER_CATEGORIES) as Record<
  ExpenseCategory,
  string
>;

const METHODS: Array<[ExpenseMethod, string]> = [
  ["CASH", "Cash"],
  ["UPI", "UPI"],
  ["DEBIT_CARD", "Card"],
];

const METHOD_LABEL: Record<ExpenseMethod, string> = {
  CASH: "Cash",
  UPI: "UPI",
  DEBIT_CARD: "Card",
  CREDIT_CARD: "Card",
};

function istToday() {
  return new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
}

function makeRequestId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "exp-" + Date.now() + "-" + Math.random().toString(36).slice(2, 12);
}

export function QuickExpenseForm({
  businessId,
  role,
  onSaved,
  onCancel,
  heading = "Quick Expense",
  submitLabel = "Save Expense",
}: {
  businessId: string;
  role: Role;
  onSaved?: (savedAmount: string) => Promise<void> | void;
  onCancel?: () => void;
  heading?: string;
  submitLabel?: string;
}) {
  const queryClient = useQueryClient();
  const isStaff = role === "EMPLOYEE";
  const categories = isStaff ? STAFF_CATEGORIES : OWNER_CATEGORIES;
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState<ExpenseCategory>("TEA_SNACKS");
  const [paymentMethod, setPaymentMethod] = useState<ExpenseMethod>("CASH");
  const [note, setNote] = useState("");
  const [expenseDate, setExpenseDate] = useState(istToday);
  const [requestId, setRequestId] = useState(makeRequestId);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const createMutation = useMutation({
    mutationFn: () => {
      const amt = amount.trim();
      const today = istToday();
      return createExpense(businessId, {
        clientRequestId: requestId,
        amount: amt,
        category,
        paymentMethod,
        note: note.trim() || null,
        incurredAt:
          !isStaff && expenseDate && expenseDate !== today
            ? `${expenseDate}T12:00:00+05:30`
            : undefined,
      });
    },
    onSuccess: async (created) => {
      const savedAmount = created?.amount ?? amount.trim();
      setAmount("");
      setNote("");
      setExpenseDate(istToday());
      setError("");
      setRequestId(makeRequestId());
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["expenses", businessId] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-home", businessId] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-ops", businessId] }),
        queryClient.invalidateQueries({ queryKey: ["staff-home", businessId] }),
        queryClient.invalidateQueries({ queryKey: ["books", businessId] }),
      ]);
      if (onSaved) {
        await onSaved(savedAmount);
      } else {
        setNotice(`${formatInrCompact(savedAmount)} expense saved.`);
      }
    },
    onError: (err) => {
      setNotice("");
      setError(errorMessage(err));
    },
  });

  return (
    <form
      className="sub-card inv-form"
      aria-label={heading}
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        setError("");
        setNotice("");
        createMutation.mutate();
      }}
    >
      <div className="row field-full">
        <strong style={{ fontSize: 14 }}>{heading}</strong>
        {onCancel && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={onCancel}>
            Close
          </button>
        )}
      </div>
      <label className="field">
        <span>Amount (₹)</span>
        <input
          required
          autoFocus
          type="text"
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="50"
        />
      </label>
      <label className="field">
        <span>Category</span>
        <select
          aria-label="Expense category"
          value={category}
          onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
        >
          {categories.map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <div className="field field-full">
        <span>Paid via</span>
        <div className="chip-group">
          {METHODS.map(([k, label]) => (
            <button
              key={k}
              type="button"
              className={`chip chip-sm ${paymentMethod === k ? "chip-active" : ""}`}
              onClick={() => setPaymentMethod(k)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {!isStaff && (
        <label className="field">
          <span>Date</span>
          <input
            type="date"
            aria-label="Expense date"
            value={expenseDate}
            onChange={(e) => setExpenseDate(e.target.value)}
          />
        </label>
      )}
      <label className={`field ${isStaff ? "field-full" : ""}`}>
        <span>Note (optional)</span>
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Tea for counter / delivery"
        />
      </label>
      {error && (
        <p className="alert alert-error field-full" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="alert alert-ok field-full" role="status">
          {notice}
        </p>
      )}
      <div className="field-full">
        <button
          type="submit"
          className="btn btn-primary btn-sm"
          disabled={createMutation.isPending}
        >
          {createMutation.isPending ? "Saving…" : submitLabel}
        </button>
      </div>
    </form>
  );
}

export function RecentExpensesList({
  businessId,
  role,
  from,
  to,
  title = "Recent Expenses",
}: {
  businessId: string;
  role: Role;
  from?: string;
  to?: string;
  title?: string;
}) {
  const isManager = role !== "EMPLOYEE";
  const queryClient = useQueryClient();
  const [voidTargetId, setVoidTargetId] = useState<string | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [voidError, setVoidError] = useState("");

  const expensesQuery = useQuery({
    queryKey: ["expenses", businessId, isManager ? from : "me-today", isManager ? to : "me-today"],
    queryFn: () =>
      listExpenses(businessId, {
        from: isManager ? from : undefined,
        to: isManager ? to : undefined,
        includeVoided: isManager,
      }),
  });

  const voidMutation = useMutation({
    mutationFn: (vars: { id: string; reason: string }) =>
      voidExpense(businessId, vars.id, vars.reason),
    onSuccess: async () => {
      setVoidTargetId(null);
      setVoidReason("");
      setVoidError("");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["expenses", businessId] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-home", businessId] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-ops", businessId] }),
        queryClient.invalidateQueries({ queryKey: ["books", businessId] }),
      ]);
    },
    onError: (err) => setVoidError(errorMessage(err)),
  });

  const rows = expensesQuery.data?.expenses ?? [];

  return (
    <div className="stack" style={{ gap: 10 }}>
      {title && <h3 className="pos-title">{title}</h3>}
      {expensesQuery.isLoading ? (
        <p className="meta-line">Loading expenses…</p>
      ) : expensesQuery.isError ? (
        <p className="alert alert-error">Could not load expenses.</p>
      ) : rows.length === 0 ? (
        <p className="empty-box">No expenses recorded yet.</p>
      ) : (
        <>
          <div className="overflow-auto expense-desktop-table" tabIndex={0}>
            <table aria-label={title || "Expenses"}>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Category</th>
                  <th>Method</th>
                  {isManager && <th>Added by</th>}
                  <th className="num-col">Amount</th>
                  {isManager && <th />}
                </tr>
              </thead>
              <tbody>
                {rows.map((exp) => (
                  <tr key={exp.id} className={exp.isVoided ? "row-voided" : ""}>
                    <td>
                      {new Date(exp.incurredAt).toLocaleString("en-IN", {
                        timeZone: "Asia/Kolkata",
                        day: "2-digit",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </td>
                    <td>
                      <strong>{CATEGORY_LABEL[exp.category]}</strong>
                      {exp.note && <div className="meta-line">{exp.note}</div>}
                      {exp.isVoided && (
                        <div className="meta-line">Voided: {exp.voidReason}</div>
                      )}
                    </td>
                    <td>
                      <span className="role-badge role-EMPLOYEE">
                        {METHOD_LABEL[exp.paymentMethod] ?? exp.paymentMethod}
                      </span>
                    </td>
                    {isManager && <td>{exp.createdBy.name}</td>}
                    <td className="num-col">
                      <strong className={exp.isVoided ? "strike" : ""}>
                        {formatInrCompact(exp.amount)}
                      </strong>
                      {exp.isVoided && (
                        <span className="status-muted tax-badge ml-2">Voided</span>
                      )}
                    </td>
                    {isManager && (
                      <td style={{ textAlign: "right" }}>
                        {!exp.isVoided && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => {
                              setVoidError("");
                              setVoidReason("");
                              setVoidTargetId(
                                voidTargetId === exp.id ? null : exp.id,
                              );
                            }}
                          >
                            Void
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="expense-mobile-cards" aria-label={title || "Expenses list"}>
            {rows.map((exp) => (
              <div
                key={exp.id}
                className={`expense-mobile-card ${exp.isVoided ? "row-voided" : ""}`}
              >
                <div style={{ minWidth: 0 }}>
                  <strong>{CATEGORY_LABEL[exp.category]}</strong>
                  {exp.note && <div className="meta-line">{exp.note}</div>}
                  <div className="meta-line">
                    {new Date(exp.incurredAt).toLocaleString("en-IN", {
                      timeZone: "Asia/Kolkata",
                      day: "2-digit",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                    {" · "}
                    {METHOD_LABEL[exp.paymentMethod] ?? exp.paymentMethod}
                    {isManager ? ` · ${exp.createdBy.name}` : ""}
                  </div>
                  {exp.isVoided && (
                    <div className="meta-line">Voided: {exp.voidReason}</div>
                  )}
                </div>
                <div style={{ textAlign: "right", flex: "none" }}>
                  <div>
                    <strong className={exp.isVoided ? "strike" : ""}>
                      {formatInrCompact(exp.amount)}
                    </strong>
                  </div>
                  {exp.isVoided ? (
                    <span className="status-muted tax-badge">Voided</span>
                  ) : (
                    isManager && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm mt-1"
                        onClick={() => {
                          setVoidError("");
                          setVoidReason("");
                          setVoidTargetId(
                            voidTargetId === exp.id ? null : exp.id,
                          );
                        }}
                      >
                        Void
                      </button>
                    )
                  )}
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {isManager && voidTargetId && (
        <form
          className="reset-panel"
          onSubmit={(e) => {
            e.preventDefault();
            setVoidError("");
            voidMutation.mutate({
              id: voidTargetId,
              reason: voidReason.trim(),
            });
          }}
        >
          <h3>Void expense entry</h3>
          <div className="reset-row">
            <label className="field">
              <span>Reason (required)</span>
              <input
                required
                maxLength={500}
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                placeholder="Entered twice by mistake"
              />
            </label>
            <button
              type="submit"
              className="btn btn-primary btn-sm"
              disabled={voidMutation.isPending}
            >
              Confirm Void
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setVoidTargetId(null)}
            >
              Cancel
            </button>
          </div>
          {voidError && (
            <p className="alert alert-error mt-2" role="alert">
              {voidError}
            </p>
          )}
        </form>
      )}
    </div>
  );
}
