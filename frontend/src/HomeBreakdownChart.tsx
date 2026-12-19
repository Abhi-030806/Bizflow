import { useMemo, useState } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { formatInrCompact, formatPaiseCompact, parseSignedPaise } from "./gst";

const ACCOUNT_CODE_LABEL: Record<string, string> = {
  "5110": "Tea & Snacks",
  "5120": "Utilities",
  "5130": "Delivery",
  "5140": "Supplies",
  "5150": "Maintenance",
  "5190": "Other",
  "5020": "Stock Loss",
};

function friendlyExpenseName(code: string, fallback: string): string {
  return ACCOUNT_CODE_LABEL[code] ?? fallback;
}

type ChartMode = "SALES" | "EXPENSES";

interface SliceDatum {
  name: string;
  valuePaise: bigint;
  value: number;
  pct: string;
  color: string;
}

const EXPENSE_COLORS = [
  "#c97a5b",
  "#d4a259",
  "#7b9e89",
  "#8ea4c8",
  "#a393b0",
  "#8eb34c",
  "#9aa392",
];

function pctOf(part: bigint, whole: bigint): string {
  if (whole <= 0n) return "0.0";
  const tenths = (part * 1000n + whole / 2n) / whole;
  return `${tenths / 10n}.${tenths % 10n}`;
}

export default function HomeBreakdownChart({
  netSales,
  otherIncome = "0.00",
  cogs,
  operatingCost,
  netProfit,
  operatingCostBreakdown,
}: {
  netSales: string;
  otherIncome?: string;
  cogs: string;
  operatingCost: string;
  netProfit: string;
  operatingCostBreakdown: Array<{
    code: string;
    name: string;
    amount: string;
    pctOfOpex: string;
    pctOfNetSales: string | null;
  }>;
}) {
  const [mode, setMode] = useState<ChartMode>("SALES");

  const netSalesPaise = parseSignedPaise(netSales) ?? 0n;
  const otherIncomePaise = parseSignedPaise(otherIncome) ?? 0n;
  const cogsPaise = parseSignedPaise(cogs) ?? 0n;
  const opexPaise = parseSignedPaise(operatingCost) ?? 0n;
  const profitPaise = parseSignedPaise(netProfit) ?? 0n;
  const isLoss = profitPaise < 0n;

  const salesBase = isLoss
    ? cogsPaise + opexPaise
    : netSalesPaise > 0n
      ? netSalesPaise
      : cogsPaise + opexPaise;

  const salesSlices = useMemo<SliceDatum[]>(() => {
    const out: SliceDatum[] = [];
    if (cogsPaise > 0n) {
      out.push({
        name: "Cost of Items",
        valuePaise: cogsPaise,
        value: Number(cogsPaise) / 100,
        pct: pctOf(cogsPaise, salesBase),
        color: "#d4a259",
      });
    }
    if (opexPaise > 0n) {
      out.push({
        name: "Shop Expenses",
        valuePaise: opexPaise,
        value: Number(opexPaise) / 100,
        pct: pctOf(opexPaise, salesBase),
        color: "#c97a5b",
      });
    }
    // Never draw a negative slice when business is at a loss.
    if (profitPaise > 0n) {
      out.push({
        name: "Your Profit",
        valuePaise: profitPaise,
        value: Number(profitPaise) / 100,
        pct: pctOf(profitPaise, salesBase),
        color: "#6f9d45",
      });
    }
    return out;
  }, [cogsPaise, opexPaise, profitPaise, salesBase]);

  const expenseSlices = useMemo<SliceDatum[]>(() => {
    const totalOpex = operatingCostBreakdown.reduce(
      (acc, i) => acc + (parseSignedPaise(i.amount) ?? 0n),
      0n,
    );
    return operatingCostBreakdown
      .map((i, idx) => {
        const p = parseSignedPaise(i.amount) ?? 0n;
        return {
          name: friendlyExpenseName(i.code, i.name),
          valuePaise: p,
          value: Number(p) / 100,
          pct: pctOf(p, totalOpex),
          color: EXPENSE_COLORS[idx % EXPENSE_COLORS.length],
        };
      })
      .filter((s) => s.valuePaise > 0n);
  }, [operatingCostBreakdown]);

  const totalCostPaise = cogsPaise + opexPaise;
  const activeSlices = mode === "SALES" ? salesSlices : expenseSlices;
  const centerLabel =
    mode === "SALES"
      ? isLoss
        ? "Total Cost"
        : "Sales"
      : "Shop Expenses";
  const centerValue =
    mode === "SALES"
      ? isLoss
        ? formatPaiseCompact(totalCostPaise)
        : formatInrCompact(netSales)
      : formatInrCompact(operatingCost);

  const legendItems =
    mode === "SALES"
      ? [
          {
            name: "Cost of Items",
            amount: formatInrCompact(cogs),
            pct: salesBase > 0n ? pctOf(cogsPaise, salesBase) : "0.0",
            color: "#d4a259",
          },
          {
            name: "Shop Expenses",
            amount: formatInrCompact(operatingCost),
            pct: salesBase > 0n ? pctOf(opexPaise, salesBase) : "0.0",
            color: "#c97a5b",
          },
          ...(isLoss
            ? []
            : [
                {
                  name: "Your Profit",
                  amount: formatInrCompact(netProfit),
                  pct:
                    salesBase > 0n && profitPaise > 0n
                      ? pctOf(profitPaise, salesBase)
                      : "0.0",
                  color: "#6f9d45",
                },
              ]),
        ]
      : expenseSlices.map((s) => ({
          name: s.name,
          amount: formatPaiseCompact(s.valuePaise),
          pct: s.pct,
          color: s.color,
        }));

  return (
    <section aria-labelledby="breakdown-chart-heading">
      <div className="row flex-wrap mb-3" style={{ gap: 8 }}>
        <div className="row flex-wrap" style={{ gap: 8 }}>
          <h2 id="breakdown-chart-heading">
            {mode === "SALES" ? "Where Sales Went" : "Expense Split"}
          </h2>
          {mode === "SALES" && isLoss && (
            <span className="pill-loss" role="status">
              Loss: {formatInrCompact(netProfit)} (Sales {formatInrCompact(netSales)})
            </span>
          )}
        </div>
        <div className="chip-group" role="tablist" aria-label="Breakdown chart mode">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "SALES"}
            className={`chip chip-sm ${mode === "SALES" ? "chip-active" : ""}`}
            onClick={() => setMode("SALES")}
          >
            Where Sales Went
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "EXPENSES"}
            className={`chip chip-sm ${mode === "EXPENSES" ? "chip-active" : ""}`}
            onClick={() => setMode("EXPENSES")}
          >
            Expense Split
          </button>
        </div>
      </div>

      <div className="donut-layout">
        <div
          className={`donut-box ${activeSlices.length === 0 ? "donut-box-empty" : ""}`}
          aria-label={centerLabel}
        >
          {activeSlices.length === 0 ? (
            <div className="donut-empty">
              <small>{centerLabel}</small>
              <strong>₹0</strong>
            </div>
          ) : (
            <>
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={activeSlices}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={56}
                    outerRadius={80}
                    paddingAngle={2}
                    isAnimationActive={false}
                  >
                    {activeSlices.map((s) => (
                      <Cell key={s.name} fill={s.color} stroke="none" />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(value, name) => {
                      const slice = activeSlices.find((x) => x.name === name);
                      const amt = formatInrCompact(Number(value ?? 0).toFixed(2));
                      return [
                        `${amt} (${slice?.pct ?? "0.0"}%)`,
                        String(name),
                      ];
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
              <div className="donut-center" aria-hidden>
                <small>{centerLabel}</small>
                <strong>{centerValue}</strong>
              </div>
            </>
          )}
        </div>

        <div className="donut-legend">
          {legendItems.length === 0 ? (
            <p className="meta-line">No expenses recorded in this period.</p>
          ) : (
            legendItems.map((item) => (
              <div className="bs-row" key={item.name}>
                <span className="row" style={{ gap: 8 }}>
                  <span
                    aria-hidden
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: 999,
                      background: item.color,
                      display: "inline-block",
                      flex: "none",
                    }}
                  />
                  <span>{item.name}</span>
                </span>
                <span>
                  <strong className="num-col">{item.amount}</strong>{" "}
                  <small>({item.pct}%)</small>
                </span>
              </div>
            ))
          )}
          {mode === "SALES" && isLoss && (
            <p className="meta-line mt-2">
              % of total cost ({formatPaiseCompact(totalCostPaise)})
            </p>
          )}
          {mode === "SALES" && otherIncomePaise !== 0n && (
            <p className="meta-line mt-2">
              Includes other income of {formatInrCompact(otherIncome)} (stock gain)
              in Profit.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
