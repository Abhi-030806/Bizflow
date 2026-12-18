import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { money, records, selectRows, type Column } from "./data";
export default function Transactions({ query }: { query: string }) {
  const [status, filter] = useState("All"),
    [column, sort] = useState<Column>("Date"),
    [order, setOrder] = useState(-1),
    [page, go] = useState(0);
  const [previous, remember] = useState(query);
  if (previous !== query) {
    remember(query);
    go(0);
  }
  const { data, isError, refetch } = useQuery({
    queryKey: ["transactions"],
    queryFn: async () => records,
  });
  const rows = selectRows(data ?? [], query, status, column, order);
  return (
    <section id="transactions">
      <div className="row">
        <h2>Recent Transactions</h2>
        <select
          aria-label="Payment status"
          value={status}
          onChange={(e) => {
            filter(e.target.value);
            go(0);
          }}
        >
          {["All", "Paid", "Pending", "Credit"].map((s) => (
            <option key={s} value={s}>
              {s === "All" ? "All statuses" : s}
            </option>
          ))}
        </select>
      </div>
      {isError ? (
        <button onClick={() => refetch()}>
          Couldn’t load transactions. Retry
        </button>
      ) : !data ? (
        <p>Loading transactions…</p>
      ) : !rows.length ? (
        <p role="status">
          No matching transactions. Try another search or status.
        </p>
      ) : (
        <>
          <div className="overflow-auto" tabIndex={0}>
            <table aria-label="Recent transactions">
              <thead>
                <tr>
                  {(Object.keys(records[0]) as Column[]).map((k) => (
                    <th
                      key={k}
                      aria-sort={
                        column === k
                          ? order === 1
                            ? "ascending"
                            : "descending"
                          : "none"
                      }
                    >
                      <button
                        onClick={() => {
                          setOrder(column === k ? -order : 1);
                          sort(k);
                          go(0);
                        }}
                      >
                        {k}
                        {column === k ? (order === 1 ? " ↑" : " ↓") : ""}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.slice(page * 4, page * 4 + 4).map((r) => (
                  <tr key={r.Invoice}>
                    {Object.entries(r).map(([k, v]) => (
                      <td key={k}>
                        {k === "Price" || k === "Total" ? (
                          money(+v)
                        ) : k === "Status" ? (
                          <span className={r.Status}>{v}</span>
                        ) : (
                          v
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="row mt-2 text-xs">
            <span aria-live="polite">
              {page * 4 + 1}–{Math.min(rows.length, page * 4 + 4)} of{" "}
              {rows.length}
            </span>
            <div className="flex gap-4">
              <button disabled={!page} onClick={() => go(page - 1)}>
                Previous
              </button>
              <button
                disabled={(page + 1) * 4 >= rows.length}
                onClick={() => go(page + 1)}
              >
                Next
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
