import { useState } from "react";
import {
  BarChart,
  Bar,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { series, reports, money, type Period } from "./data";
export default function Report() {
  const [period, change] = useState<Period>("Weekly");
  const data = series(period);
  return (
    <section>
      <div className="row">
        <h2>Sales Report</h2>
        <select
          aria-label="Sales report period"
          value={period}
          onChange={(e) => change(e.target.value as Period)}
        >
          {Object.keys(reports).map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
      </div>
      <div className="row flex-wrap mb-4">
        <strong className="text-2xl">
          {money(data.reduce((sum, d) => sum + d.Sales, 0))}
        </strong>
        <small>
          <i />
          Sales　
          <i className="green" />
          Gross profit
        </small>
      </div>
      {!data.length ? (
        <p>No sales this period</p>
      ) : (
        <ResponsiveContainer width="100%" height={210} minWidth={0}>
          <BarChart data={data} barGap={3}>
            <CartesianGrid
              vertical={false}
              strokeDasharray="4 4"
              stroke="#dfe5d7"
            />
            <XAxis
              dataKey="day"
              axisLine={false}
              tickLine={false}
              fontSize={11}
            />
            <YAxis
              width={50}
              axisLine={false}
              tickLine={false}
              fontSize={11}
              tickFormatter={(n) => (n ? "₹" + n / 1000 + "k" : "₹0")}
            />
            <Tooltip
              formatter={(n) => money(Number(n))}
              cursor={{ fill: "#f3f5ed" }}
            />
            <Bar dataKey="Sales" fill="#9294ce" radius={[6, 6, 2, 2]} />
            <Bar
              dataKey="Profit"
              name="Gross profit"
              fill="#a5c961"
              radius={[6, 6, 2, 2]}
            />
          </BarChart>
        </ResponsiveContainer>
      )}
    </section>
  );
}
