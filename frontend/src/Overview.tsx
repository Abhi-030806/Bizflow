import { Link } from "react-router-dom";
import {
  Wallet,
  ChartNoAxesCombined,
  HandCoins,
  ArrowUpRight,
  ArrowDownRight,
} from "lucide-react";
import { money } from "./data";
const stock = [
  ["In stock", 128, "#a5c961"],
  ["Low stock", 12, "#e7b95f"],
  ["Out of stock", 3, "#e98585"],
] as const;
export function Stats() {
  return (
    <div className="stats">
      {(
        [
          [Wallet, "Total Sales", 85400, 12.8],
          [ChartNoAxesCombined, "Gross Profit", 18250, 8.2],
          [HandCoins, "Pending Customer Credit", 6500, -3.4],
        ] as const
      ).map(([Icon, title, value, change]) => {
        const Trend = change > 0 ? ArrowUpRight : ArrowDownRight;
        return (
          <section key={title}>
            <Icon size={21} />
            <h3>{title}</h3>
            <strong>{money(value)}</strong>
            <div>
              <b>
                <Trend size={14} />
                {change > 0 ? "+" : ""}
                {change}%
              </b>{" "}
              vs last week
            </div>
          </section>
        );
      })}
    </div>
  );
}
export function Overview() {
  return (
    <div className="rail">
      <section>
        <h2>Top Categories</h2>
        <ul className="bubbles">
          {(
            [
              ["Grocery", 42000],
              ["Snacks", 28000],
              ["Other", 15400],
            ] as const
          ).map(([name, n]) => (
            <li key={name}>
              <strong>{money(n)}</strong>
              {name}
            </li>
          ))}
        </ul>
      </section>
      <section>
        <div className="row">
          <h2>Business Health</h2>
          <small>Sample</small>
        </div>
        <div className="gauge">
          <svg viewBox="0 0 200 104" aria-hidden>
            <path
              d="M10 100 A90 90 0 0 1 190 100"
              stroke="#e5e9df"
              strokeWidth="20"
              fill="none"
            />
            <path
              d="M10 100 A90 90 0 0 1 190 100"
              stroke="#a5c961"
              strokeWidth="20"
              fill="none"
              pathLength="100"
              strokeDasharray="78 100"
            />
          </svg>
          <div>
            <strong>78</strong>Healthy
          </div>
        </div>
        <div className="row">
          <small>
            This month
            <br />
            <b>78 / 100</b>
          </small>
          <small>
            Last month
            <br />
            <b>70 / 100</b>
          </small>
        </div>
      </section>
      <section>
        <Link className="row" to="/inventory">
          <h2>Inventory Status</h2>
          <ArrowUpRight size={18} />
        </Link>
        <div className="my-4 flex rounded-full overflow-hidden">
          {stock.map(([name, count, color]) => (
            <div
              key={name}
              style={{ flex: count, background: color, height: 10 }}
            />
          ))}
        </div>
        {stock.map(([name, count, color]) => (
          <div className="row my-2" key={name}>
            <span>
              <i style={{ background: color }} />
              {name}
            </span>
            <b>{count}</b>
          </div>
        ))}
      </section>
    </div>
  );
}
